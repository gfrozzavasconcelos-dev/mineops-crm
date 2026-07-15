// ---------------------------------------------------------------------------
// Testes da regra pura "3 verificações sem aceite" — ver
// src/lib/crm/verificacoesAceite.ts. Nenhuma dependência de rede/Supabase.
//
// Rodar: npx tsx --test src/lib/crm/verificacoesAceite.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  registrarVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  reiniciarVerificacaoAceite,
  podeRegistrarVerificacaoAceite,
  MAX_VERIFICACOES_ACEITE,
} from "./verificacoesAceite";

test("MAX_VERIFICACOES_ACEITE é 3", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE, 3);
});

test("1ª verificação: contagem 0 -> 1, exige nova data, permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(0);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("2ª verificação: contagem 1 -> 2, exige nova data, permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(1);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("3ª verificação: contagem 2 -> 3, NÃO exige nova data, move para a categoria especial", () => {
  const r = registrarVerificacaoAceite(2);
  assert.equal(r.novaContagem, 3);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("idempotência: já em 3, registrar de novo mantém em 3 (nunca incrementa acima do limite)", () => {
  const r = registrarVerificacaoAceite(3);
  assert.equal(r.novaContagem, 3);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("nunca lança e nunca devolve valor inválido para entrada corrompida (negativo, acima do limite, NaN)", () => {
  assert.equal(registrarVerificacaoAceite(-5).novaContagem, 1);
  assert.equal(registrarVerificacaoAceite(999).novaContagem, 3);
  assert.equal(registrarVerificacaoAceite(Number.NaN).novaContagem, 1);
});

test("estaNaCategoriaEspecialVerificacao: só true a partir de 3", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(0), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(1), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(2), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(3), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(4), true);
});

test("reiniciarVerificacaoAceite: sempre volta a 0 (nunca decrementa parcialmente)", () => {
  assert.equal(reiniciarVerificacaoAceite(), 0);
});

test("podeRegistrarVerificacaoAceite: só 'Convite enviado' e 'Não aceitou' são elegíveis", () => {
  assert.equal(podeRegistrarVerificacaoAceite("Convite enviado"), true);
  assert.equal(podeRegistrarVerificacaoAceite("Não aceitou"), true);
});

test("podeRegistrarVerificacaoAceite: status de mensagem (1º/2º MENSAGEM ENVIADA) nunca é elegível — reagendamento simples continua não contando", () => {
  assert.equal(podeRegistrarVerificacaoAceite("1º MENSAGEM ENVIADA"), false);
  assert.equal(podeRegistrarVerificacaoAceite("2º MENSAGEM ENVIADA"), false);
});

test("podeRegistrarVerificacaoAceite: qualquer outro status (Conectado, Em conversa, Não abordado) nunca é elegível", () => {
  assert.equal(podeRegistrarVerificacaoAceite("Conectado"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Em conversa"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Não abordado"), false);
});
