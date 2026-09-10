import { test } from "node:test";
import assert from "node:assert/strict";
import { NativeHost, DecodificadorFrames, codificarMensagem, MAX_FRAME_BYTES } from "./nativeHost";
import { COMANDOS, EVENTOS, PROTOCOL_VERSION, montarMensagem } from "./protocol";
import { criarLogger } from "./logger";
import type { Orquestrador } from "./orchestrator";

function criarOrquestradorFake(overrides: Partial<Record<keyof Orquestrador, unknown>> = {}) {
  const base = {
    ping: () => ({ ok: true as const }),
    getStatus: async () => ({ sessionState: "valida" as const, jobs: [], jobAtual: null }),
    startJob: async () => ["job-1"],
    stopJob: () => {},
    cancelJob: () => {},
    abrirParaLogin: async () => {},
  };
  return { ...base, ...overrides } as unknown as Orquestrador;
}

function capturarEnvios() {
  const frames: Buffer[] = [];
  const escrever = (buf: Buffer) => frames.push(buf);
  const decod = new DecodificadorFrames();
  return {
    escrever,
    mensagensEnviadas: () => frames.flatMap((f) => decod.alimentar(f)),
  };
}

test("codificarMensagem + DecodificadorFrames: round-trip preserva a mensagem, mesmo com chunks fragmentados no meio do cabeçalho", () => {
  const msg = montarMensagem(COMANDOS.PING, "abc", { x: 1 });
  const buf = codificarMensagem(msg);
  const decod = new DecodificadorFrames();

  // Fragmenta em 3 pedaços arbitrários — nunca assume "1 chunk = 1 mensagem".
  const meio = Math.floor(buf.length / 2);
  const parte1 = buf.subarray(0, 2);
  const parte2 = buf.subarray(2, meio);
  const parte3 = buf.subarray(meio);

  assert.deepEqual(decod.alimentar(parte1), []);
  assert.deepEqual(decod.alimentar(parte2), []);
  const finais = decod.alimentar(parte3);
  assert.equal(finais.length, 1);
  assert.deepEqual(finais[0], msg);
});

test("DecodificadorFrames: duas mensagens no mesmo chunk são decodificadas as duas", () => {
  const m1 = montarMensagem(COMANDOS.PING, "1");
  const m2 = montarMensagem(COMANDOS.GET_STATUS, "2");
  const decod = new DecodificadorFrames();
  const mensagens = decod.alimentar(Buffer.concat([codificarMensagem(m1), codificarMensagem(m2)]));
  assert.equal(mensagens.length, 2);
});

test("DecodificadorFrames: cabeçalho declarando corpo acima do teto do protocolo nunca acumula o buffer indefinidamente (achado de auditoria — DoS local)", () => {
  const decod = new DecodificadorFrames();
  const header = Buffer.alloc(4);
  header.writeUInt32LE(MAX_FRAME_BYTES + 1, 0);
  // Nunca envia os 64MiB+1 reais de corpo — só o cabeçalho já deve ser
  // suficiente para o decodificador recusar e descartar, sem esperar o resto.
  const mensagens = decod.alimentar(header);
  assert.equal(mensagens.length, 1);
  assert.equal((mensagens[0] as { __erroParse?: boolean }).__erroParse, true);
  assert.equal((mensagens[0] as { __erroFrameGigante?: boolean }).__erroFrameGigante, true);
});

test("NativeHost: PING responde PONG com o mesmo id", async () => {
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    criarOrquestradorFake(),
    criarLogger(() => {}),
    escrever,
  );
  await host.tratarMensagemCrua(montarMensagem(COMANDOS.PING, "req-1"));
  const [resposta] = mensagensEnviadas() as Array<{ type: string; id: string }>;
  assert.equal(resposta.type, EVENTOS.PONG);
  assert.equal(resposta.id, "req-1");
});

test("NativeHost: nunca confia no payload cru — mensagem inválida gera WORKER_ERROR, nunca chama o orquestrador", async () => {
  let chamouOrquestrador = false;
  const orquestrador = criarOrquestradorFake({
    ping: () => {
      chamouOrquestrador = true;
      return { ok: true as const };
    },
  });
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    orquestrador,
    criarLogger(() => {}),
    escrever,
  );

  await host.tratarMensagemCrua({ tipo_errado: true });
  await host.tratarMensagemCrua("string qualquer");
  await host.tratarMensagemCrua(null);

  const respostas = mensagensEnviadas() as Array<{ type: string }>;
  assert.equal(respostas.length, 3);
  assert.ok(respostas.every((r) => r.type === EVENTOS.ERROR));
  assert.equal(chamouOrquestrador, false);
});

test("NativeHost: version mismatch nunca é aceito silenciosamente", async () => {
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    criarOrquestradorFake(),
    criarLogger(() => {}),
    escrever,
  );
  await host.tratarMensagemCrua({ v: PROTOCOL_VERSION + 5, id: "x", type: COMANDOS.PING });
  const [resposta] = mensagensEnviadas() as Array<{ type: string; payload?: { code?: string } }>;
  assert.equal(resposta.type, EVENTOS.ERROR);
  assert.equal(resposta.payload?.code, "VERSION_MISMATCH");
});

test("NativeHost: START_JOB sem nenhuma empresa é rejeitado (payload inválido), nunca inicia job vazio", async () => {
  let chamou = false;
  const orquestrador = criarOrquestradorFake({
    startJob: async () => {
      chamou = true;
      return [];
    },
  });
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    orquestrador,
    criarLogger(() => {}),
    escrever,
  );

  await host.tratarMensagemCrua(
    montarMensagem(COMANDOS.START_JOB, "x", { empresas: [], keywords: [] }),
  );
  const [resposta] = mensagensEnviadas() as Array<{ type: string; payload?: { code?: string } }>;
  assert.equal(resposta.type, EVENTOS.ERROR);
  assert.equal(resposta.payload?.code, "INVALID_PAYLOAD");
  assert.equal(chamou, false);
});

test("NativeHost: START_JOB válido delega ao orquestrador e devolve os ids iniciados", async () => {
  const orquestrador = criarOrquestradorFake({ startJob: async () => ["j1", "j2"] });
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    orquestrador,
    criarLogger(() => {}),
    escrever,
  );

  await host.tratarMensagemCrua(
    montarMensagem(COMANDOS.START_JOB, "x", { empresas: ["https://a"], keywords: [] }),
  );
  const [resposta] = mensagensEnviadas() as Array<{ payload?: { jobsIniciados?: string[] } }>;
  assert.deepEqual(resposta.payload?.jobsIniciados, ["j1", "j2"]);
});

test("NativeHost: uma exceção interna nunca derruba o host — vira WORKER_ERROR", async () => {
  const orquestrador = criarOrquestradorFake({
    getStatus: async () => {
      throw new Error("falha interna simulada");
    },
  });
  const { escrever, mensagensEnviadas } = capturarEnvios();
  const host = new NativeHost(
    orquestrador,
    criarLogger(() => {}),
    escrever,
  );

  await host.tratarMensagemCrua(montarMensagem(COMANDOS.GET_STATUS, "x"));
  const [resposta] = mensagensEnviadas() as Array<{ type: string; payload?: { code?: string } }>;
  assert.equal(resposta.type, EVENTOS.ERROR);
  assert.equal(resposta.payload?.code, "INTERNAL_ERROR");
});
