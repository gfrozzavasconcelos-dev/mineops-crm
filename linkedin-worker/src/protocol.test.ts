import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  COMANDOS,
  EVENTOS,
  PROTOCOL_VERSION,
  validarComando,
  validarEvento,
  montarMensagem,
} from "./protocol";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("montarMensagem/validarComando: round-trip de uma mensagem válida", () => {
  const msg = montarMensagem(COMANDOS.PING, "id-1");
  const resultado = validarComando(msg);
  assert.equal(resultado.ok, true);
});

test("validarComando: rejeita payload que não é objeto", () => {
  const r1 = validarComando(null);
  const r2 = validarComando("string qualquer");
  const r3 = validarComando(42);
  assert.equal(r1.ok, false);
  assert.equal(r2.ok, false);
  assert.equal(r3.ok, false);
});

test("validarComando: rejeita tipo de mensagem desconhecido/pertencente ao outro lado (evento, não comando)", () => {
  const resultado = validarComando({ v: PROTOCOL_VERSION, id: "x", type: EVENTOS.PONG });
  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.code, "UNKNOWN_TYPE");
});

test("validarEvento: rejeita tipo pertencente ao outro lado (comando, não evento)", () => {
  const resultado = validarEvento({ v: PROTOCOL_VERSION, id: "x", type: COMANDOS.PING });
  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.code, "UNKNOWN_TYPE");
});

test("validarComando: rejeita version mismatch explicitamente (nunca aceita silenciosamente uma versão diferente)", () => {
  const resultado = validarComando({ v: PROTOCOL_VERSION + 1, id: "x", type: COMANDOS.PING });
  assert.equal(resultado.ok, false);
  if (!resultado.ok) assert.equal(resultado.code, "VERSION_MISMATCH");
});

test("validarComando: rejeita mensagem sem id ou sem v", () => {
  assert.equal(validarComando({ type: COMANDOS.PING }).ok, false);
  assert.equal(validarComando({ v: PROTOCOL_VERSION, type: COMANDOS.PING }).ok, false);
});

test("validarComando: rejeita payload que não é objeto quando presente", () => {
  const resultado = validarComando({
    v: PROTOCOL_VERSION,
    id: "x",
    type: COMANDOS.PING,
    payload: "não é objeto",
  });
  assert.equal(resultado.ok, false);
});

test("paridade com a extensão: todo tipo de comando/evento existe também em 'LinkedIn Scr Extension/background.js' (nunca diverge em silêncio)", () => {
  const backgroundSource = readFileSync(
    path.join(__dirname, "..", "..", "LinkedIn Scr Extension", "background.js"),
    "utf8",
  );
  const todosOsTipos = [...Object.values(COMANDOS), ...Object.values(EVENTOS)];
  for (const tipo of todosOsTipos) {
    assert.ok(
      backgroundSource.includes(`"${tipo}"`),
      `background.js deveria referenciar o literal "${tipo}" (protocolo espelhado à mão — ver protocol.ts)`,
    );
  }
});
