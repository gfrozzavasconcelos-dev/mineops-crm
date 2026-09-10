import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { FilaPersistente } from "./queue";

async function criarFilaTemporaria(): Promise<{
  fila: FilaPersistente;
  limpar: () => Promise<void>;
}> {
  const dir = await mkdtemp(path.join(os.tmpdir(), "mineops-worker-queue-"));
  const arquivo = path.join(dir, "fila.json");
  const fila = new FilaPersistente(arquivo);
  await fila.carregar();
  return { fila, limpar: () => rm(dir, { recursive: true, force: true }) };
}

test("enfileirar: cria um job novo com status 'queued' e contadores zerados", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  const job = await fila.enfileirar({
    id: "j1",
    idempotencyKey: "k1",
    empresaUrl: "https://linkedin.com/company/x",
    keywords: [],
  });
  assert.equal(job.status, "queued");
  assert.equal(job.tentativas, 0);
  await limpar();
});

test("enfileirar: mesma idempotencyKey enquanto ainda 'queued'/'running' nunca duplica — devolve o job existente", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  const a = await fila.enfileirar({
    id: "j1",
    idempotencyKey: "mesma-chave",
    empresaUrl: "https://x",
    keywords: [],
  });
  const b = await fila.enfileirar({
    id: "j2",
    idempotencyKey: "mesma-chave",
    empresaUrl: "https://x",
    keywords: [],
  });
  assert.equal(a.id, b.id);
  assert.equal(fila.todos().length, 1);
  await limpar();
});

test("proximo: FIFO, marca 'running' e nunca devolve o mesmo job duas vezes enquanto estiver rodando", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({ id: "j1", idempotencyKey: "k1", empresaUrl: "https://x", keywords: [] });
  await fila.enfileirar({ id: "j2", idempotencyKey: "k2", empresaUrl: "https://y", keywords: [] });
  const primeiro = await fila.proximo();
  assert.equal(primeiro?.id, "j1");
  assert.equal(primeiro?.status, "running");
  const segundo = await fila.proximo();
  assert.equal(segundo?.id, "j2", "j1 está 'running', não deveria ser devolvido de novo");
  await limpar();
});

test("marcarFalha: reenfileira (retry) enquanto tentativas < maxTentativas, falha definitivamente depois disso", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({
    id: "j1",
    idempotencyKey: "k1",
    empresaUrl: "https://x",
    keywords: [],
    maxTentativas: 2,
  });
  await fila.proximo();
  const primeiraFalha = await fila.marcarFalha("j1", "erro 1");
  assert.equal(
    primeiraFalha?.status,
    "queued",
    "1ª falha de 2 permitidas deveria voltar para 'queued'",
  );
  assert.equal(primeiraFalha?.tentativas, 1);

  await fila.proximo();
  const segundaFalha = await fila.marcarFalha("j1", "erro 2");
  assert.equal(
    segundaFalha?.status,
    "failed",
    "2ª falha (== maxTentativas) deveria ser definitiva",
  );
  assert.equal(segundaFalha?.ultimoErro, "erro 2");
  await limpar();
});

test("cancelar: só cancela jobs 'queued'/'running', nunca reabre um job já 'done'", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({ id: "j1", idempotencyKey: "k1", empresaUrl: "https://x", keywords: [] });
  await fila.proximo();
  await fila.marcarConcluido("j1", { ok: true });
  const resultado = await fila.cancelar("j1");
  assert.equal(resultado?.status, "done", "job já concluído não deveria virar 'cancelled'");
  await limpar();
});

test("persistência: uma 2ª instância apontando para o mesmo arquivo lê o estado gravado pela 1ª (sobrevive a reinício)", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({
    id: "j1",
    idempotencyKey: "k1",
    empresaUrl: "https://x",
    keywords: ["gerente"],
  });

  const arquivoPath = (fila as unknown as { caminhoArquivo: string }).caminhoArquivo;
  const filaNova = new FilaPersistente(arquivoPath);
  await filaNova.carregar();
  assert.equal(filaNova.todos().length, 1);
  assert.equal(filaNova.obter("j1")?.keywords[0], "gerente");
  await limpar();
});

test("requeueOrfaos: job 'running' de uma execução anterior (worker encerrado no meio) volta para 'queued' com tentativa contabilizada", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({ id: "j1", idempotencyKey: "k1", empresaUrl: "https://x", keywords: [] });
  await fila.proximo(); // simula: worker pegou o job e "morreu" antes de concluir

  const arquivoPath = (fila as unknown as { caminhoArquivo: string }).caminhoArquivo;
  const filaReiniciada = new FilaPersistente(arquivoPath);
  await filaReiniciada.carregar();
  const orfaos = await filaReiniciada.requeueOrfaos();
  assert.equal(orfaos, 1);
  assert.equal(filaReiniciada.obter("j1")?.status, "queued");
  assert.equal(filaReiniciada.obter("j1")?.tentativas, 1);
  await limpar();
});

test("requeueOrfaos: nunca reprocessa infinitamente — job órfão repetido o suficiente vira 'failed'", async () => {
  const { fila, limpar } = await criarFilaTemporaria();
  await fila.enfileirar({
    id: "j1",
    idempotencyKey: "k1",
    empresaUrl: "https://x",
    keywords: [],
    maxTentativas: 1,
  });
  await fila.proximo();
  await fila.requeueOrfaos();
  assert.equal(
    fila.obter("j1")?.status,
    "failed",
    "maxTentativas=1: a 1ª órfão já deveria esgotar as tentativas",
  );
  await limpar();
});
