/**
 * Amarra fila + sessão de navegador + extrator — é o módulo que
 * nativeHost.ts chama em resposta a cada comando do protocolo. Todas as
 * dependências que tocam Playwright/disco são injetáveis (com um default
 * real) para permitir testar toda a orquestração — retry, backoff,
 * cancelamento, recuperação após reinício, jobs simultâneos — sem abrir
 * navegador nenhum (Seção 14 do pedido).
 */
import { randomUUID } from "node:crypto";
import { FilaPersistente, type Job } from "./queue";
import { EVENTOS, type EstadoSessao } from "./protocol";
import {
  coletarEmpresa as coletarEmpresaReal,
  type ResultadoExtracaoEmpresa,
  type SinalCancelamento,
} from "./extractor";
import {
  abrirSessao as abrirSessaoReal,
  abrirParaLogin as abrirParaLoginReal,
  verificarEstadoSessao as verificarEstadoSessaoReal,
} from "./browserSession";
import { criarAdaptadorPlaywright } from "./paginaExtracaoPlaywright";
import type { Logger } from "./logger";

const BACKOFF_BASE_MS = 5_000;

export type EventoOrquestrador = (tipo: string, payload: Record<string, unknown>) => void;

type SessaoAberta = {
  context: { newPage: () => Promise<import("playwright").Page> };
  fechar: () => Promise<void>;
};

export type DependenciasOrquestrador = {
  userDataDir: string;
  filaArquivo: string;
  logger: Logger;
  onEvento: EventoOrquestrador;
  abrirSessaoFn?: (opts: { userDataDir: string; headless: boolean }) => Promise<SessaoAberta>;
  abrirParaLoginFn?: (userDataDir: string) => Promise<SessaoAberta>;
  verificarEstadoSessaoFn?: (userDataDir: string) => Promise<EstadoSessao>;
  coletarEmpresaFn?: typeof coletarEmpresaReal;
  criarAdaptadorFn?: typeof criarAdaptadorPlaywright;
  esperarFn?: (ms: number) => Promise<void>;
};

export type StatusJobResumo = {
  id: string;
  empresaUrl: string;
  status: Job["status"];
  tentativas: number;
  ultimoErro: string | null;
};

export class Orquestrador {
  private readonly fila: FilaPersistente;
  private readonly logger: Logger;
  private readonly onEvento: EventoOrquestrador;
  private readonly userDataDir: string;
  private readonly abrirSessaoFn: NonNullable<DependenciasOrquestrador["abrirSessaoFn"]>;
  private readonly abrirParaLoginFn: NonNullable<DependenciasOrquestrador["abrirParaLoginFn"]>;
  private readonly verificarEstadoSessaoFn: NonNullable<
    DependenciasOrquestrador["verificarEstadoSessaoFn"]
  >;
  private readonly coletarEmpresaFn: typeof coletarEmpresaReal;
  private readonly criarAdaptadorFn: typeof criarAdaptadorPlaywright;
  private readonly esperarFn: (ms: number) => Promise<void>;

  private rodando = false;
  private pausarSolicitado = false;
  private jobIdAtual: string | null = null;
  private sinal: SinalCancelamento = { cancelado: false };
  private sessaoAbertaParaLogin: SessaoAberta | null = null;
  private processarFilaPromise: Promise<void> | null = null;

  constructor(deps: DependenciasOrquestrador) {
    this.fila = new FilaPersistente(deps.filaArquivo);
    this.logger = deps.logger;
    this.onEvento = deps.onEvento;
    this.userDataDir = deps.userDataDir;
    this.abrirSessaoFn = deps.abrirSessaoFn ?? abrirSessaoReal;
    this.abrirParaLoginFn = deps.abrirParaLoginFn ?? abrirParaLoginReal;
    this.verificarEstadoSessaoFn = deps.verificarEstadoSessaoFn ?? verificarEstadoSessaoReal;
    this.coletarEmpresaFn = deps.coletarEmpresaFn ?? coletarEmpresaReal;
    this.criarAdaptadorFn = deps.criarAdaptadorFn ?? criarAdaptadorPlaywright;
    this.esperarFn = deps.esperarFn ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  /** Chamar uma única vez, antes de aceitar comandos — carrega a fila do
   * disco e recupera jobs órfãos de uma execução anterior interrompida. */
  async iniciar(): Promise<void> {
    await this.fila.carregar();
    const orfaos = await this.fila.requeueOrfaos();
    if (orfaos > 0) {
      this.logger.warn({
        componente: "orchestrator",
        acao: "recuperar_orfaos",
        status: "requeued",
        duracaoMs: null,
        tentativa: null,
        mensagem: `${orfaos} job(s)`,
      });
    }
  }

  ping(): { ok: true } {
    return { ok: true };
  }

  async getStatus(): Promise<{
    sessionState: EstadoSessao;
    jobs: StatusJobResumo[];
    jobAtual: string | null;
  }> {
    const sessionState = await this.verificarEstadoSessaoFn(this.userDataDir);
    const jobs = this.fila.todos().map((j) => ({
      id: j.id,
      empresaUrl: j.empresaUrl,
      status: j.status,
      tentativas: j.tentativas,
      ultimoErro: j.ultimoErro,
    }));
    return { sessionState, jobs, jobAtual: this.jobIdAtual };
  }

  /** Lança o navegador dedicado VISÍVEL para o usuário logar manualmente.
   * Nunca automatiza login/MFA — só abre a página inicial de login e
   * devolve o controle; o usuário autentica com as próprias mãos. */
  async abrirParaLogin(): Promise<void> {
    if (this.sessaoAbertaParaLogin) return; // já tem uma janela de login aberta
    const sessao = await this.abrirParaLoginFn(this.userDataDir);
    this.sessaoAbertaParaLogin = sessao;
    try {
      const page = await sessao.context.newPage();
      await page.goto("https://www.linkedin.com/login");
    } catch (err) {
      this.logger.warn({
        componente: "orchestrator",
        acao: "abrir_login",
        status: "erro",
        mensagem: err instanceof Error ? err.message : String(err),
      });
    }
    // Não aguarda o fechamento — o usuário fecha a janela quando terminar de
    // logar; a sessão persiste no perfil dedicado (userDataDir) de qualquer
    // forma, independente de quando este método retorna.
    this.sessaoAbertaParaLogin = null;
  }

  /** Enfileira uma empresa por combinação de keywords (idempotente por
   * empresaUrl+keywords — clicar "iniciar" duas vezes com a mesma lista
   * nunca duplica jobs) e garante que o processamento está rodando. */
  async startJob(input: {
    empresas: string[];
    keywords: string[];
    maxTentativas?: number;
  }): Promise<string[]> {
    this.pausarSolicitado = false;
    const ids: string[] = [];
    for (const empresaUrl of input.empresas) {
      const idempotencyKey = `${empresaUrl}::${input.keywords.join(",")}`;
      const job = await this.fila.enfileirar({
        id: randomUUID(),
        idempotencyKey,
        empresaUrl,
        keywords: input.keywords,
        maxTentativas: input.maxTentativas,
      });
      ids.push(job.id);
    }
    // Nunca inicia um 2º loop de processamento em paralelo — processarFila()
    // é auto-guardado por `this.rodando`; chamadas repetidas de startJob só
    // acrescentam mais jobs à mesma fila já em andamento.
    void this.processarFila();
    return ids;
  }

  /** Parada graciosa — termina o job em andamento normalmente, nunca pega
   * um novo job depois dele. */
  stopJob(): void {
    this.pausarSolicitado = true;
  }

  /** Cancela o job em andamento imediatamente (checado entre etapas, nunca
   * no meio de uma chamada de página) e também para de pegar novos jobs. */
  cancelJob(): void {
    this.pausarSolicitado = true;
    this.sinal.cancelado = true;
  }

  private async processarFila(): Promise<void> {
    if (this.rodando) return;
    this.rodando = true;
    const promise = this.executarLoopFila();
    this.processarFilaPromise = promise;
    return promise;
  }

  private async executarLoopFila(): Promise<void> {
    try {
      while (!this.pausarSolicitado) {
        const job = await this.fila.proximo();
        if (!job) break;

        this.jobIdAtual = job.id;
        this.sinal = { cancelado: false };
        this.onEvento(EVENTOS.JOB_STARTED, { jobId: job.id, empresaUrl: job.empresaUrl });

        try {
          const resultado = await this.executarJob(job);
          if (this.sinal.cancelado) {
            await this.fila.cancelar(job.id);
            this.onEvento(EVENTOS.JOB_CANCELLED, { jobId: job.id });
          } else {
            await this.fila.marcarConcluido(job.id, resultado);
            this.onEvento(EVENTOS.JOB_RESULT, {
              jobId: job.id,
              empresaUrl: job.empresaUrl,
              leads: resultado.leads,
              parcial: resultado.parcial,
              motivoParcial: resultado.motivoParcial,
              extractorVersion: resultado.extractorVersion,
            });
            this.onEvento(EVENTOS.JOB_DONE, { jobId: job.id });
          }
        } catch (err) {
          const mensagem = err instanceof Error ? err.message : String(err);
          this.logger.error({
            componente: "orchestrator",
            acao: "executar_job",
            jobId: job.id,
            status: "erro",
            mensagem,
          });
          const atualizado = await this.fila.marcarFalha(job.id, mensagem);
          if (atualizado && atualizado.status === "queued") {
            await this.esperarFn(BACKOFF_BASE_MS * atualizado.tentativas);
          } else {
            this.onEvento(EVENTOS.JOB_FAILED, { jobId: job.id, error: mensagem });
          }
        } finally {
          this.jobIdAtual = null;
        }
      }
    } finally {
      this.rodando = false;
      this.pausarSolicitado = false;
    }
  }

  /** Shutdown gracioso — chamar antes de derrubar o processo (SIGINT/SIGTERM
   * ou o Chrome fechando o pipe do Native Messaging). Sinaliza cancelamento
   * cooperativo, fecha uma janela de login pendente, se houver, e aguarda
   * (com teto de tempo) o job em andamento terminar seu `finally` — que já
   * fecha a sessão Playwright. Sem isso, matar o processo na hora deixa o
   * Chrome dedicado (`browserSession.ts`) órfão, ainda rodando headless. */
  async encerrar(): Promise<void> {
    this.cancelJob();
    if (this.sessaoAbertaParaLogin) {
      const sessaoLogin = this.sessaoAbertaParaLogin;
      this.sessaoAbertaParaLogin = null;
      try {
        await sessaoLogin.fechar();
      } catch (err) {
        this.logger.warn({
          componente: "orchestrator",
          acao: "encerrar",
          status: "erro_fechar_login",
          mensagem: err instanceof Error ? err.message : String(err),
        });
      }
    }
    if (this.processarFilaPromise) {
      await Promise.race([this.processarFilaPromise, this.esperarFn(10_000)]);
    }
  }

  private async executarJob(job: Job): Promise<ResultadoExtracaoEmpresa> {
    const sessao = await this.abrirSessaoFn({ userDataDir: this.userDataDir, headless: true });
    try {
      const page = await sessao.context.newPage();
      const pagina = this.criarAdaptadorFn(page as unknown as import("playwright").Page);
      const resultado = await this.coletarEmpresaFn(pagina, {
        empresaUrl: job.empresaUrl,
        keywords: job.keywords,
        sinal: this.sinal,
      });
      await (page as unknown as { close: () => Promise<void> }).close();
      return resultado;
    } finally {
      await sessao.fechar();
    }
  }
}
