import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Orquestrador, type DependenciasOrquestrador } from "./orchestrator";
import { FilaPersistente } from "./queue";
import { criarLogger } from "./logger";
import type { ResultadoExtracaoEmpresa } from "./extractor";

async function montarAmbiente(overrides: Partial<DependenciasOrquestrador> = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mineops-worker-orch-"));
  const filaArquivo = path.join(dir, "fila.json");
  const eventos: Array<{ tipo: string; payload: Record<string, unknown> }> = [];
  const logger = criarLogger(() => {}); // descarta saída de log neste teste

  const deps: DependenciasOrquestrador = {
    userDataDir: path.join(dir, "perfil"),
    filaArquivo,
    logger,
    onEvento: (tipo, payload) => {
      eventos.push({ tipo, payload });
    },
    abrirSessaoFn: async () => ({
      context: { newPage: async () => ({ close: async () => {} }) as never },
      fechar: async () => {},
    }),
    abrirParaLoginFn: async () => ({
      context: { newPage: async () => ({ goto: async () => {} }) as never },
      fechar: async () => {},
    }),
    verificarEstadoSessaoFn: async () => "valida",
    coletarEmpresaFn: async (_pagina, opts): Promise<ResultadoExtracaoEmpresa> => ({
      empresaUrl: opts.empresaUrl,
      leads: [],
      parcial: false,
      motivoParcial: null,
      extractorVersion: "test-fake",
    }),
    criarAdaptadorFn: (() => ({})) as never,
    esperarFn: async () => {}, // sem espera real de backoff nos testes
    ...overrides,
  };

  const orquestrador = new Orquestrador(deps);
  await orquestrador.iniciar();
  return {
    orquestrador,
    eventos,
    filaArquivo,
    limpar: () => rm(dir, { recursive: true, force: true }),
  };
}

test("startJob: processa a fila e emite JOB_STARTED/JOB_RESULT/JOB_DONE, na ordem", async () => {
  const { orquestrador, eventos, limpar } = await montarAmbiente();
  await orquestrador.startJob({ empresas: ["https://linkedin.com/company/acme"], keywords: [] });
  await new Promise((r) => setTimeout(r, 50)); // deixa o loop assíncrono rodar

  const tipos = eventos.map((e) => e.tipo);
  assert.ok(tipos.includes("WORKER_JOB_STARTED"));
  assert.ok(tipos.includes("WORKER_JOB_RESULT"));
  assert.ok(tipos.includes("WORKER_JOB_DONE"));
  assert.ok(tipos.indexOf("WORKER_JOB_STARTED") < tipos.indexOf("WORKER_JOB_DONE"));
  await limpar();
});

test("startJob: falha retenta até maxTentativas, depois emite JOB_FAILED (nunca trava em loop infinito)", async () => {
  let chamadas = 0;
  const { orquestrador, eventos, limpar } = await montarAmbiente({
    coletarEmpresaFn: async () => {
      chamadas++;
      throw new Error("falha simulada de rede");
    },
  });
  await orquestrador.startJob({
    empresas: ["https://linkedin.com/company/acme"],
    keywords: [],
    maxTentativas: 2,
  });
  await new Promise((r) => setTimeout(r, 100));

  assert.equal(chamadas, 2, "deveria ter tentado exatamente maxTentativas vezes");
  const falhas = eventos.filter((e) => e.tipo === "WORKER_JOB_FAILED");
  assert.equal(falhas.length, 1);
  await limpar();
});

test("cancelJob: job cancelado no meio da execução emite JOB_CANCELLED, nunca JOB_DONE", async () => {
  const { orquestrador, eventos, limpar } = await montarAmbiente({
    coletarEmpresaFn: async (_pagina, opts): Promise<ResultadoExtracaoEmpresa> => {
      // Simula a extração detectando o cancelamento sozinha (mesma
      // referência de `sinal` que o orquestrador passou).
      if (opts.sinal) opts.sinal.cancelado = true;
      return {
        empresaUrl: opts.empresaUrl,
        leads: [],
        parcial: true,
        motivoParcial: "CANCELADO",
        extractorVersion: "test-fake",
      };
    },
  });
  await orquestrador.startJob({ empresas: ["https://linkedin.com/company/acme"], keywords: [] });
  orquestrador.cancelJob();
  await new Promise((r) => setTimeout(r, 50));

  const tipos = eventos.map((e) => e.tipo);
  assert.ok(tipos.includes("WORKER_JOB_CANCELLED"));
  assert.ok(!tipos.includes("WORKER_JOB_DONE"));
  await limpar();
});

test("startJob chamado duas vezes seguidas não inicia dois loops de processamento simultâneos", async () => {
  let jobsRodandoAoMesmoTempo = 0;
  let maximoObservado = 0;
  const { orquestrador, limpar } = await montarAmbiente({
    coletarEmpresaFn: async (_pagina, opts): Promise<ResultadoExtracaoEmpresa> => {
      jobsRodandoAoMesmoTempo++;
      maximoObservado = Math.max(maximoObservado, jobsRodandoAoMesmoTempo);
      await new Promise((r) => setTimeout(r, 10));
      jobsRodandoAoMesmoTempo--;
      return {
        empresaUrl: opts.empresaUrl,
        leads: [],
        parcial: false,
        motivoParcial: null,
        extractorVersion: "test-fake",
      };
    },
  });
  const p1 = orquestrador.startJob({ empresas: ["https://a", "https://b"], keywords: [] });
  const p2 = orquestrador.startJob({ empresas: ["https://c"], keywords: [] });
  await Promise.all([p1, p2]);
  await new Promise((r) => setTimeout(r, 100));

  assert.equal(
    maximoObservado,
    1,
    "nunca deveria haver 2 jobs sendo coletados ao mesmo tempo (processamento sequencial)",
  );
  await limpar();
});

test("getStatus: reflete o estado da sessão e a lista de jobs da fila", async () => {
  const { orquestrador, limpar } = await montarAmbiente({
    verificarEstadoSessaoFn: async () => "expirada",
  });
  await orquestrador.startJob({ empresas: ["https://linkedin.com/company/acme"], keywords: [] });
  await new Promise((r) => setTimeout(r, 50));

  const status = await orquestrador.getStatus();
  assert.equal(status.sessionState, "expirada");
  assert.equal(status.jobs.length, 1);
  await limpar();
});

test("iniciar(): recupera job 'running' de uma execução anterior (worker encerrado no meio) como órfão, antes de aceitar novos comandos", async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mineops-worker-orch-resume-"));
  const filaArquivo = path.join(dir, "fila.json");

  // Simula uma execução anterior que pegou um job e nunca voltou (crash).
  const filaAnterior = new FilaPersistente(filaArquivo);
  await filaAnterior.carregar();
  await filaAnterior.enfileirar({
    id: "j1",
    idempotencyKey: "k1",
    empresaUrl: "https://x",
    keywords: [],
  });
  await filaAnterior.proximo();

  const { orquestrador, limpar } = await montarAmbiente({ filaArquivo });
  const status = await orquestrador.getStatus();
  assert.equal(
    status.jobs[0].status,
    "queued",
    "job órfão deveria voltar para 'queued' na inicialização",
  );
  await orquestrador.startJob({ empresas: [], keywords: [] }); // não adiciona nada novo, só garante que o loop processa o órfão
  await new Promise((r) => setTimeout(r, 50));
  await limpar();
  await rm(dir, { recursive: true, force: true });
});

test("encerrar(): sinaliza cancelamento e espera a sessão do job em andamento fechar antes de resolver (evita Chrome órfão)", async () => {
  let sessaoFechada = false;
  let cancelamentoVistoPeloJob = false;
  const { orquestrador, limpar } = await montarAmbiente({
    // `esperarFn` real (não o stub instantâneo do ambiente padrão) — o teto
    // de 10s de `encerrar()` precisa competir de verdade contra o job fake
    // abaixo (que leva até 250ms para perceber o cancelamento), não vencer a
    // corrida por engano só porque o stub padrão ignora o `ms` pedido.
    esperarFn: (ms: number) => new Promise((r) => setTimeout(r, ms)),
    abrirSessaoFn: async () => ({
      context: { newPage: async () => ({ close: async () => {} }) as never },
      fechar: async () => {
        sessaoFechada = true;
      },
    }),
    coletarEmpresaFn: async (_pagina, opts): Promise<ResultadoExtracaoEmpresa> => {
      // Simula um job "lento" que só termina quando percebe o sinal de
      // cancelamento cooperativo — como a extração real faz entre etapas.
      for (let i = 0; i < 50 && !opts.sinal?.cancelado; i++) {
        await new Promise((r) => setTimeout(r, 5));
      }
      cancelamentoVistoPeloJob = opts.sinal?.cancelado ?? false;
      return {
        empresaUrl: opts.empresaUrl,
        leads: [],
        parcial: true,
        motivoParcial: "CANCELADO",
        extractorVersion: "test-fake",
      };
    },
  });
  await orquestrador.startJob({ empresas: ["https://linkedin.com/company/acme"], keywords: [] });
  await new Promise((r) => setTimeout(r, 20)); // garante que o job já começou antes de encerrar

  await orquestrador.encerrar();

  assert.equal(
    cancelamentoVistoPeloJob,
    true,
    "encerrar() deveria sinalizar cancelamento cooperativo ao job em andamento",
  );
  assert.equal(
    sessaoFechada,
    true,
    "encerrar() só deveria resolver depois que a sessão Playwright do job foi fechada",
  );
  await limpar();
});

test("encerrar(): nunca lança quando não há job nem janela de login em andamento", async () => {
  const { orquestrador, limpar } = await montarAmbiente();
  await assert.doesNotReject(() => orquestrador.encerrar());
  await limpar();
});

test("abrirParaLogin: nunca automatiza login/MFA — só abre a página de login e devolve o controle", async () => {
  let chamouAbrirLogin = false;
  const { orquestrador, limpar } = await montarAmbiente({
    abrirParaLoginFn: async () => {
      chamouAbrirLogin = true;
      return {
        context: { newPage: async () => ({ goto: async () => {} }) as never },
        fechar: async () => {},
      };
    },
  });
  await orquestrador.abrirParaLogin();
  assert.equal(chamouAbrirLogin, true);
  await limpar();
});
