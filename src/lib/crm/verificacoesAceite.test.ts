// ---------------------------------------------------------------------------
// Testes da regra pura "Verificações sem aceite" — ver
// src/lib/crm/verificacoesAceite.ts. Nenhuma dependência de rede/Supabase.
//
// Régua alterada em 2026-08-04: eram 3 verificações (+2/+2/+2 dias), passaram a
// 2 (+2 e +7). Os testes abaixo foram reescritos para a régua nova; os antigos
// afirmavam "MAX é 3" e "3ª verificação move para a categoria especial".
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
import {
  calcularProximoFollowupPorStatus,
  getRotuloReagendarCadencia,
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  somarDias,
} from "./atividades";

test("MAX_VERIFICACOES_ACEITE é 2 (era 3)", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE, 2);
});

test("1ª verificação: 0 -> 1, exige nova data, permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(0);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("2ª verificação: 1 -> 2, NÃO exige nova data, encerra a cadência", () => {
  const r = registrarVerificacaoAceite(1);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("NÃO EXISTE terceira verificação: já em 2, registrar de novo continua 2 e terminal", () => {
  const r = registrarVerificacaoAceite(2);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("nenhuma contagem nunca gera uma 3ª data de verificação", () => {
  // Trava conceitual: exigeNovaData só pode ser true na 1ª verificação.
  for (const atual of [0, 1, 2, 3, 4, 99]) {
    const r = registrarVerificacaoAceite(atual);
    if (r.exigeNovaData) {
      assert.equal(r.novaContagem, 1, `só a 1ª verificação agenda nova data (atual=${atual})`);
    }
    assert.ok(r.novaContagem <= MAX_VERIFICACOES_ACEITE);
  }
});

test("dado legado em 3 (régua antiga) continua terminal, sem escrita no banco", () => {
  // D10: contatos que ficaram em 2 ou 3 pela régua antiga são terminais agora.
  assert.equal(estaNaCategoriaEspecialVerificacao(2), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(3), true);
  assert.equal(registrarVerificacaoAceite(3).novaContagem, MAX_VERIFICACOES_ACEITE);
});

test("nunca lança e nunca devolve valor inválido para entrada corrompida", () => {
  assert.equal(registrarVerificacaoAceite(-5).novaContagem, 1);
  assert.equal(registrarVerificacaoAceite(999).novaContagem, 2);
  assert.equal(registrarVerificacaoAceite(Number.NaN).novaContagem, 1);
});

test("estaNaCategoriaEspecialVerificacao: só true a partir de 2", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(0), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(1), false);
  assert.equal(estaNaCategoriaEspecialVerificacao(2), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(3), true);
});

// ---------------------------------------------------------------------------
// Prazos das duas verificações (2 dias, depois 7)
// ---------------------------------------------------------------------------

test("1ª verificação é 2 dias após o convite", () => {
  assert.equal(DIAS_1A_VERIFICACAO_ACEITE, 2);
  assert.equal(
    calcularProximoFollowupPorStatus("Convite enviado", "2026-08-04"),
    somarDias("2026-08-04", 2),
  );
});

test("2ª verificação é 7 dias após a primeira (era 2)", () => {
  assert.equal(DIAS_2A_VERIFICACAO_ACEITE, 7);
  assert.equal(
    calcularProximoFollowupPorStatus("Não aceitou", "2026-08-06"),
    somarDias("2026-08-06", 7),
  );
});

test("os rótulos de reagendamento acompanham os prazos reais", () => {
  assert.match(getRotuloReagendarCadencia("Convite enviado") ?? "", /\+2 dias/);
  assert.match(getRotuloReagendarCadencia("Não aceitou") ?? "", /\+7 dias/);
});

test("'Conectado' continua sem prazo automático (nunca inventa data para a apresentação)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-08-04"), null);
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
