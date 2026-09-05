import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mensagemErroRecuperacaoSenha,
  mensagemErroRedefinirSenha,
  validarNovaSenha,
  SENHA_MIN,
} from "./recuperacaoSenha.ts";

// --- mensagemErroRecuperacaoSenha (esqueci-senha.tsx) -----------------------

test("mensagemErroRecuperacaoSenha: sem erro devolve null — mostra a mensagem neutra de sucesso", () => {
  assert.equal(mensagemErroRecuperacaoSenha(null), null);
});

test("mensagemErroRecuperacaoSenha: rate limit tem mensagem específica, nunca genérica", () => {
  const msg = mensagemErroRecuperacaoSenha({ code: "over_email_send_rate_limit", message: "x" });
  assert.match(msg!, /minutos/i);
});

test("mensagemErroRecuperacaoSenha: erro desconhecido (rede etc.) NUNCA cai em null — nunca engolido em silêncio", () => {
  const msg = mensagemErroRecuperacaoSenha({ message: "network error" });
  assert.equal(typeof msg, "string");
  assert.ok(msg!.length > 0);
});

test("mensagemErroRecuperacaoSenha: resposta neutra nunca menciona se o e-mail existe ou não, em nenhum dos casos", () => {
  const casos = [
    null,
    { code: "over_email_send_rate_limit", message: "x" },
    { message: "erro qualquer" },
  ];
  for (const erro of casos) {
    const msg = mensagemErroRecuperacaoSenha(erro);
    if (msg) assert.doesNotMatch(msg, /cadastr|existe|não encontrad/i);
  }
});

// --- mensagemErroRedefinirSenha (redefinir-senha.tsx) ------------------------

test("mensagemErroRedefinirSenha: 'same_password' tem mensagem específica", () => {
  assert.match(mensagemErroRedefinirSenha({ code: "same_password", message: "x" }), /diferente/i);
});

test("mensagemErroRedefinirSenha: 'weak_password' tem mensagem específica", () => {
  assert.match(mensagemErroRedefinirSenha({ code: "weak_password", message: "x" }), /fraca/i);
});

test("mensagemErroRedefinirSenha: 'session_expired' orienta a solicitar novo link", () => {
  assert.match(mensagemErroRedefinirSenha({ code: "session_expired", message: "x" }), /novo link/i);
});

test("mensagemErroRedefinirSenha: código desconhecido nunca fica sem mensagem (catch-all, nunca silencioso)", () => {
  const msg = mensagemErroRedefinirSenha({ message: "algo inesperado" });
  assert.ok(msg.length > 0);
});

// --- validarNovaSenha ---------------------------------------------------

test("validarNovaSenha: senha curta é bloqueada", () => {
  const erro = validarNovaSenha("1234567", "1234567");
  assert.match(erro!, new RegExp(`${SENHA_MIN}`));
});

test("validarNovaSenha: senha no tamanho mínimo exato passa a validação de tamanho", () => {
  const senha = "a".repeat(SENHA_MIN);
  assert.equal(validarNovaSenha(senha, senha), null);
});

test("validarNovaSenha: confirmação divergente é bloqueada, mesmo com senha longa o suficiente", () => {
  const erro = validarNovaSenha("senhaForte123", "senhaDiferente123");
  assert.match(erro!, /não coincidem/i);
});

test("validarNovaSenha: senha curta E confirmação divergente — erro de tamanho vem primeiro (mensagem mais acionável)", () => {
  const erro = validarNovaSenha("123", "456");
  assert.match(erro!, new RegExp(`${SENHA_MIN}`));
});

test("validarNovaSenha: senha e confirmação iguais, tamanho válido — null (pode prosseguir)", () => {
  assert.equal(validarNovaSenha("senhaSegura123", "senhaSegura123"), null);
});
