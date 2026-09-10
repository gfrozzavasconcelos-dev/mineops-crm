/**
 * Fila persistente do worker — mesmo desenho conceitual já validado na
 * "LinkedIn Scr Extension" (chrome.storage.local + retomada após reinício),
 * só troca o armazenamento por um arquivo JSON local. Escolhido por ser
 * suficiente para o volume atual (fila de empresas × keywords de uma única
 * pessoa usando a extensão, não uma fila multiusuário) — SQLite ficaria
 * como opção futura só se surgir necessidade concreta de concorrência
 * multiprocesso ou volume que justifique índice/transação, nenhuma das duas
 * presente nesta primeira versão.
 *
 * Escrita sempre ATÔMICA (grava em arquivo temporário e renomeia) — nunca
 * deixa o arquivo de fila num estado parcialmente escrito se o processo for
 * encerrado no meio de uma gravação.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

export type JobStatus = "queued" | "running" | "done" | "failed" | "cancelled";

export type Job = {
  id: string;
  idempotencyKey: string;
  empresaUrl: string;
  keywords: string[];
  status: JobStatus;
  tentativas: number;
  maxTentativas: number;
  ultimoErro: string | null;
  criadoEm: string;
  atualizadoEm: string;
  resultado?: unknown;
};

export type NovoJob = {
  id: string;
  idempotencyKey: string;
  empresaUrl: string;
  keywords: string[];
  maxTentativas?: number;
};

type EstadoFila = { jobs: Job[] };

const ESTADO_VAZIO: EstadoFila = { jobs: [] };

export class FilaPersistente {
  private estado: EstadoFila = { jobs: [] };
  private carregada = false;

  constructor(private readonly caminhoArquivo: string) {}

  async carregar(): Promise<void> {
    try {
      const bruto = await readFile(this.caminhoArquivo, "utf8");
      const parsed = JSON.parse(bruto) as EstadoFila;
      this.estado = Array.isArray(parsed.jobs) ? parsed : ESTADO_VAZIO;
    } catch {
      // Arquivo ausente (primeira execução) ou corrompido — nunca lança;
      // começa de uma fila vazia em vez de travar o worker na inicialização.
      this.estado = { jobs: [] };
    }
    this.carregada = true;
  }

  private async salvar(): Promise<void> {
    await mkdir(path.dirname(this.caminhoArquivo), { recursive: true });
    // Sufixo aleatório (não só pid+timestamp) — duas chamadas concorrentes
    // de enfileirar()/marcarFalha() em instâncias diferentes apontando para
    // o mesmo processo podiam colidir no mesmo milissegundo e uma delas
    // perder a corrida no rename (achado real desta tarefa, pego pelos
    // testes de concorrência do orchestrator).
    const tmp = `${this.caminhoArquivo}.tmp-${process.pid}-${randomUUID()}`;
    await writeFile(tmp, JSON.stringify(this.estado, null, 2), "utf8");
    // Retry curto em EPERM/EBUSY — observado nesta tarefa: no Windows, um
    // rename imediatamente após o write pode colidir com antivírus/backup
    // fazendo varredura em tempo real do arquivo temporário. Transiente,
    // nunca lógico — 3 tentativas com backoff mínimo resolve sem mascarar
    // um erro real (se persistir nas 3, o erro original ainda sobe).
    for (let tentativa = 1; tentativa <= 3; tentativa++) {
      try {
        await rename(tmp, this.caminhoArquivo);
        return;
      } catch (err) {
        const transitorio =
          err instanceof Error && /^(EPERM|EBUSY)$/.test((err as NodeJS.ErrnoException).code ?? "");
        if (!transitorio || tentativa === 3) throw err;
        await new Promise((r) => setTimeout(r, 25 * tentativa));
      }
    }
  }

  private garantirCarregada(): void {
    if (!this.carregada) {
      throw new Error("FilaPersistente.carregar() precisa rodar antes de qualquer outra operação.");
    }
  }

  /** Nunca duplica por idempotencyKey — se já existe um job ativo
   * (queued/running) com a mesma chave, devolve ele em vez de criar outro. */
  async enfileirar(novo: NovoJob): Promise<Job> {
    this.garantirCarregada();
    const existente = this.estado.jobs.find(
      (j) =>
        j.idempotencyKey === novo.idempotencyKey &&
        (j.status === "queued" || j.status === "running"),
    );
    if (existente) return existente;

    const agora = new Date().toISOString();
    const job: Job = {
      id: novo.id,
      idempotencyKey: novo.idempotencyKey,
      empresaUrl: novo.empresaUrl,
      keywords: novo.keywords,
      status: "queued",
      tentativas: 0,
      maxTentativas: novo.maxTentativas ?? 3,
      ultimoErro: null,
      criadoEm: agora,
      atualizadoEm: agora,
    };
    this.estado.jobs.push(job);
    await this.salvar();
    return job;
  }

  /** Pega o próximo job elegível (FIFO) e já marca como "running" — nunca
   * devolve o mesmo job duas vezes enquanto ele estiver "running". */
  async proximo(): Promise<Job | null> {
    this.garantirCarregada();
    const job = this.estado.jobs.find((j) => j.status === "queued");
    if (!job) return null;
    job.status = "running";
    job.atualizadoEm = new Date().toISOString();
    await this.salvar();
    return job;
  }

  async marcarConcluido(id: string, resultado: unknown): Promise<void> {
    this.garantirCarregada();
    const job = this.obter(id);
    if (!job) return;
    job.status = "done";
    job.resultado = resultado;
    job.atualizadoEm = new Date().toISOString();
    await this.salvar();
  }

  /** Incrementa tentativas; volta para "queued" (retry) se ainda houver
   * tentativa disponível, senão marca "failed" definitivamente. O backoff em
   * si (quanto esperar antes da próxima tentativa) é responsabilidade de
   * quem chama (orchestrator.ts) — a fila só guarda o contador. */
  async marcarFalha(id: string, erro: string): Promise<Job | null> {
    this.garantirCarregada();
    const job = this.obter(id);
    if (!job) return null;
    job.tentativas += 1;
    job.ultimoErro = erro;
    job.status = job.tentativas < job.maxTentativas ? "queued" : "failed";
    job.atualizadoEm = new Date().toISOString();
    await this.salvar();
    return job;
  }

  async cancelar(id: string): Promise<Job | null> {
    this.garantirCarregada();
    const job = this.obter(id);
    if (!job) return null;
    if (job.status === "queued" || job.status === "running") {
      job.status = "cancelled";
      job.atualizadoEm = new Date().toISOString();
      await this.salvar();
    }
    return job;
  }

  obter(id: string): Job | null {
    this.garantirCarregada();
    return this.estado.jobs.find((j) => j.id === id) ?? null;
  }

  /**
   * Robustez contra "worker encerrado no meio do job" (browser crash,
   * processo matado, queda de energia): um job que ficou marcado "running"
   * de uma execução anterior nunca é retomado automaticamente de onde
   * parou (não sabemos até onde ele chegou) — em vez disso, volta para
   * "queued" com uma tentativa computada, para reprocessar do início.
   * Chamar sempre em `carregar()`/inicialização, antes de `proximo()`.
   * Devolve quantos jobs órfãos foram encontrados.
   */
  async requeueOrfaos(): Promise<number> {
    this.garantirCarregada();
    let total = 0;
    for (const job of this.estado.jobs) {
      if (job.status !== "running") continue;
      total++;
      job.tentativas += 1;
      job.ultimoErro = "Worker encerrado durante a execução deste job (retomado após reinício).";
      job.status = job.tentativas < job.maxTentativas ? "queued" : "failed";
      job.atualizadoEm = new Date().toISOString();
    }
    if (total > 0) await this.salvar();
    return total;
  }

  todos(): Job[] {
    this.garantirCarregada();
    return [...this.estado.jobs];
  }
}
