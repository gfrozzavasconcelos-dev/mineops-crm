// ---------------------------------------------------------------------------
// Testes de src/lib/crm/mensagens.ts — detecção de idioma e geração de
// mensagens sugeridas (pedido de conexão / primeiro contato). Nenhum teste
// existia para este arquivo antes desta tarefa.
//
// Rodar: npx tsx --test src/lib/crm/mensagens.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectarIdiomaContato,
  gerarMensagensSugeridasContato,
  IDIOMAS_DISPONIVEIS,
} from "./mensagens";

test("IDIOMAS_DISPONIVEIS tem exatamente os 3 idiomas oferecidos no seletor", () => {
  assert.deepEqual(IDIOMAS_DISPONIVEIS, ["Português", "Espanhol", "Inglês"]);
});

test("detectarIdiomaContato: campo idioma do contato tem prioridade máxima", () => {
  assert.equal(detectarIdiomaContato({ idioma: "Inglês", pais: "Brasil" }), "Inglês");
});

test("detectarIdiomaContato: sem campo idioma, usa o país", () => {
  assert.equal(detectarIdiomaContato({ pais: "Chile" }), "Espanhol");
  assert.equal(detectarIdiomaContato({ pais: "Estados Unidos" }), "Inglês");
  assert.equal(detectarIdiomaContato({ pais: "Brasil" }), "Português");
});

test("detectarIdiomaContato: sem idioma/país, cai no fallback por empresa/observações/cargo", () => {
  assert.equal(detectarIdiomaContato({ empresa: "Mining Corp English Ltd" }), "Inglês");
});

test("detectarIdiomaContato: nenhum indício em nenhum campo cai no fallback final Português", () => {
  assert.equal(detectarIdiomaContato({}), "Português");
});

test("gerarMensagensSugeridasContato: sem idiomaForcado, detecta automaticamente a partir do contato", () => {
  const msg = gerarMensagensSugeridasContato({ nome: "João Silva", pais: "Brasil" });
  assert.equal(msg.idioma, "Português");
  assert.match(msg.mensagemConexao, /Olá, João!/);
});

test("gerarMensagensSugeridasContato: idiomaForcado sobrepõe a detecção automática", () => {
  const msg = gerarMensagensSugeridasContato({ nome: "João Silva", pais: "Brasil" }, "Inglês");
  assert.equal(msg.idioma, "Inglês");
  assert.match(msg.mensagemConexao, /^Hi João,/);
});

test("gerarMensagensSugeridasContato: sem nome, usa saudação genérica no idioma escolhido", () => {
  const msg = gerarMensagensSugeridasContato({ nome: null }, "Espanhol");
  assert.match(msg.mensagemConexao, /^Hola!/);
});

test("gerarMensagensSugeridasContato: mensagemPrimeiroContato nunca interpola nome (texto fixo por idioma)", () => {
  const comNome = gerarMensagensSugeridasContato({ nome: "Maria" }, "Português");
  const semNome = gerarMensagensSugeridasContato({ nome: null }, "Português");
  assert.equal(comNome.mensagemPrimeiroContato, semNome.mensagemPrimeiroContato);
});
