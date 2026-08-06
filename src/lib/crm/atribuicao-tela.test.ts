// ---------------------------------------------------------------------------
// Garantias da TELA de atribuição assistida (src/routes/atribuicao-assistida.tsx).
//
// atribuicaoAssistida.test.ts cobre a régua. O que falta provar é o que só
// existe na tela: que ela continua sem executar nada, que o universo do preview
// é a base INTEIRA (e não uma página), e que o motivo do bloqueio continua
// visível.
//
// O risco concreto: alguém habilita o botão "para testar" e 3.063 contatos
// recebem responsável de uma vez, sem lote, sem idempotência e sem reversão.
//
// Rodar: npx tsx --test src/lib/crm/atribuicao-tela.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  TAMANHO_LOTE_ATRIBUICAO,
  TAMANHO_AMOSTRA,
  CONDICAO_IDEMPOTENCIA_ATRIBUICAO,
} from "./atribuicaoAssistida";

const TELA = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "atribuicao-assistida.tsx"),
  "utf8",
);
const DOMINIO = fs.readFileSync(
  path.join(process.cwd(), "src", "lib", "crm", "atribuicaoAssistida.ts"),
  "utf8",
);

// ---------------------------------------------------------------------------
// Nada é executado
// ---------------------------------------------------------------------------

test("a tela NUNCA grava: nenhum insert, update, upsert, delete ou rpc", () => {
  for (const escrita of [".insert(", ".update(", ".upsert(", ".delete(", ".rpc("]) {
    assert.ok(
      !TELA.includes(escrita),
      `atribuicao-assistida.tsx passou a chamar ${escrita} — a execução não está autorizada`,
    );
  }
});

test("o domínio inteiro é puro: nem sequer importa o cliente do Supabase", () => {
  assert.ok(
    !DOMINIO.includes("supabase"),
    "atribuicaoAssistida.ts passou a conhecer o Supabase — deve continuar puro",
  );
});

test("o botão de executar continua desabilitado", () => {
  assert.match(TELA, /<Button disabled/);
  assert.match(TELA, /Executar atribuição/);
});

test("o motivo do bloqueio fica VISÍVEL, não escondido", () => {
  // Esconder a ação faria a tela parecer incompleta; mostrar sem explicar faria
  // parecer quebrada. O texto precisa dizer por que está desabilitada.
  assert.match(TELA.replace(/\s+/g, " "), /Desabilitado: atribuição em lote altera dados reais/);
  assert.match(TELA, /autorização/i);
});

test("o aviso de operação em lote aparece ANTES dos controles", () => {
  // Quem chega precisa saber o que a tela faz antes de montar filtros.
  const posAviso = TELA.indexOf("Operação em lote — nada é executado aqui");
  const posControles = TELA.indexOf("1. Quem receberia os contatos");
  assert.ok(posAviso > 0, "aviso de operação em lote sumiu");
  assert.ok(posAviso < posControles, "o aviso precisa vir antes dos controles");
});

// ---------------------------------------------------------------------------
// O número precisa ser global
// ---------------------------------------------------------------------------

test("o universo do preview é a base INTEIRA, nunca uma página", () => {
  // Um número que parece global sem ser vale menos que número nenhum: o
  // operador decidiria uma operação em 3.063 contatos olhando 20.
  assert.match(TELA, /fetchAllRows<ContatoBruto>/);
  assert.ok(
    !/\.range\(/.test(TELA),
    "a tela passou a paginar a consulta — o total deixaria de ser global",
  );
  assert.ok(
    !/\.limit\(/.test(TELA),
    "a tela passou a limitar a consulta — o total deixaria de ser global",
  );
});

test("todas as colunas dos filtros são buscadas", () => {
  // Faltar uma coluna faria o filtro correspondente excluir todo mundo em
  // silêncio (valor sempre undefined).
  for (const coluna of [
    "responsavel_id",
    "empresa_id",
    "fonte",
    "prioridade",
    "area",
    "senioridade",
  ]) {
    assert.ok(
      new RegExp(`\\b${coluna}\\b`).test(TELA),
      `a consulta não busca ${coluna} — o filtro por esse campo zeraria`,
    );
  }
});

// ---------------------------------------------------------------------------
// Nenhuma heurística escolhendo responsável
// ---------------------------------------------------------------------------

test("a tela NUNCA escolhe um responsável sozinha", () => {
  // Atribuir por heurística fraca (o primeiro da lista, o mais ocioso, o dono
  // da empresa) é pior que não atribuir: cria um dono nominal que ninguém
  // combinou.
  assert.ok(
    !/setResponsavelId\((?!\))/.test(TELA.replace(/onValueChange=\{setResponsavelId\}/g, "")),
    "algum caminho define o responsável sem o usuário escolher",
  );
  assert.match(TELA.replace(/\s+/g, " "), /Responsável genérico não é uma opção/);
});

test("sem responsável escolhido, a tela diz o que falta em vez de escolher", () => {
  // O texto quebra em linhas conforme o prettier — comparar sem depender disso.
  assert.match(TELA.replace(/\s+/g, " "), /Escolha um responsável acima/);
});

// ---------------------------------------------------------------------------
// O contrato de execução aparece na tela, com os números reais
// ---------------------------------------------------------------------------

test("a tela mostra o tamanho de lote REAL do domínio, não um número escrito à mão", () => {
  assert.match(TELA, /TAMANHO_LOTE_ATRIBUICAO/);
  assert.equal(TAMANHO_LOTE_ATRIBUICAO, 50);
});

test("a amostra exibida usa o tamanho do domínio", () => {
  assert.match(TELA, /TAMANHO_AMOSTRA/);
  assert.equal(TAMANHO_AMOSTRA, 25);
});

test("a idempotência prometida na tela é a mesma do domínio", () => {
  assert.equal(CONDICAO_IDEMPOTENCIA_ATRIBUICAO, "responsavel_id IS NULL");
  assert.match(TELA, /responsavel_id IS NULL/);
});

test("a tela promete retentativa só das falhas e reversão só do que atribuiu", () => {
  assert.match(TELA, /retentativa só dos\s*\n?\s*que falharem/);
  assert.match(TELA.replace(/\s+/g, " "), /reversão só do que esta execução atribuir/);
});

test("os motivos de exclusão aparecem com rótulo, nunca só um número", () => {
  assert.match(TELA, /LABEL_MOTIVO_EXCLUSAO\.ja_tem_responsavel/);
  assert.match(TELA, /LABEL_MOTIVO_EXCLUSAO\.fora_do_filtro/);
});

// ---------------------------------------------------------------------------
// Estados
// ---------------------------------------------------------------------------

test("carregando, erro e vazio são estados distintos", () => {
  assert.match(TELA, /isLoading=\{isLoading\}/);
  assert.match(TELA, /isError=\{isError\}/);
  assert.match(TELA, /Os números abaixo não refletem a base/);
  assert.match(TELA, /<EmptyState/);
});
