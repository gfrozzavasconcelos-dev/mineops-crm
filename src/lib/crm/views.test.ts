import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPRESAS_VIEWS, isEmpresaView, CONTATOS_VIEWS, isContatoView } from "./views.ts";

// Régua exata da listagem de Empresas — mesma ordem/rótulo de EMPRESAS_VIEWS.
// Qualquer alteração aqui é uma alteração de regra comercial, não só visual.
//
// "abordagem-em-andamento"/"conversa-ativa"/"sem-conversa-ativa" REMOVIDAS
// (2026-09-12, a pedido explícito do usuário) e continuam removidas: eram
// agrupamentos genéricos que misturavam vários status oficiais de Contato sob
// um rótulo próprio — substituídas por um filtro real de multisseleção sobre
// STATUS_ABORDAGEM_OFICIAIS (resolverIdsPorStatusContato, situacao.ts), nunca
// uma segunda lista de status hardcoded.
//
// "sem-abordagem"/"sem-conexao"/"sem-agendamento" também foram removidas em
// 2026-09-12 pelo mesmo motivo, mas REINTRODUZIDAS em 2026-09-16 (decisão de
// produto explícita do usuário, que substitui a de 2026-09-12 especificamente
// para estas 3 — ver views.ts). Agora com semântica precisa
// (isEmpresaSemAbordagemAtual/isEmpresaSemAgendamentoAtual/isEmpresaSemConexao,
// situacao.ts), nunca o agrupamento genérico antigo.
const EMPRESAS_ESPERADAS: [string, string][] = [
  ["geral", "Geral"],
  ["prioridade-alta", "Prioridade alta"],
  ["nao-mapeadas", "Não mapeadas"],
  ["em-mapeamento", "Em mapeamento"],
  ["abordagem-iniciada", "Abordagem iniciada"],
  ["em-relacionamento", "Em relacionamento"],
  ["oportunidade-aberta", "Oportunidade aberta"],
  ["cliente", "Cliente"],
  ["sem-fit", "Sem fit"],
  ["sem-contatos", "Sem contatos cadastrados"],
  ["sem-abordagem", "Sem abordagem"],
  ["sem-conexao", "Sem conexão"],
  ["sem-agendamento", "Sem agendamento"],
];

const CONTATOS_ESPERADAS: [string, string][] = [
  ["todos", "Geral"],
  ["atividades-hoje", "Atividades de hoje"],
  ["prioridade-alta", "Alta prioridade"],
  ["alta-prioridade-sem-abordagem", "Alta prioridade sem abordagem"],
  ["nao-abordados", "Não conectados"],
  ["convite-enviado", "Convite enviado"],
  ["abordados", "Abordados"],
  ["conversa-ativa", "Em conversa ativa"],
  // Adicionada na auditoria de Indicadores Comerciais (2026-08-31) como
  // drill-down exato de "Contatos sem próxima ação" — ver STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL.
  ["sem-proxima-acao", "Sem próxima ação"],
  ["encerrados", "Encerrados"],
  // "sem-interesse" foi substituída por "perdidos" nesta tarefa — "Sem interesse"
  // deixou de ser status de contato (agora é motivo estruturado de "Perdido").
  ["perdidos", "Perdidos"],
];

test("EMPRESAS_VIEWS: exatamente as visões esperadas (2026-09-16: sem-abordagem/sem-conexao/sem-agendamento reintroduzidas com semântica precisa)", () => {
  assert.equal(EMPRESAS_VIEWS.length, 13);
  for (const [key, label] of EMPRESAS_ESPERADAS) {
    const encontrada = EMPRESAS_VIEWS.find((v) => v.key === key);
    assert.ok(encontrada, `visão "${key}" (${label}) não existe mais em EMPRESAS_VIEWS`);
    assert.equal(encontrada!.label, label, `rótulo de "${key}" mudou`);
  }
});

test("EMPRESAS_VIEWS: os agrupamentos genéricos AINDA removidos não voltam a existir (abordagem-em-andamento/conversa-ativa/sem-conversa-ativa — sem-abordagem/sem-conexao/sem-agendamento foram reintroduzidas de propósito em 2026-09-16, não valem mais aqui)", () => {
  const chaves: string[] = EMPRESAS_VIEWS.map((v) => v.key);
  for (const removida of ["abordagem-em-andamento", "conversa-ativa", "sem-conversa-ativa"]) {
    assert.ok(!chaves.includes(removida), `"${removida}" não deveria ter voltado a EMPRESAS_VIEWS`);
  }
});

test("EMPRESAS_VIEWS: nenhuma chave duplicada", () => {
  const chaves = EMPRESAS_VIEWS.map((v) => v.key);
  assert.equal(new Set(chaves).size, chaves.length);
});

test("isEmpresaView: reconhece toda chave oficial e rejeita valor desconhecido/undefined", () => {
  for (const v of EMPRESAS_VIEWS) assert.ok(isEmpresaView(v.key), `deveria reconhecer "${v.key}"`);
  assert.equal(isEmpresaView("inexistente"), false);
  assert.equal(isEmpresaView(undefined), false);
});

test("CONTATOS_VIEWS: nenhuma das 11 visões esperadas foi perdida (4 removidas de propósito: oportunidade-criada/reuniao-agendada/followup-necessario em 2026-08-07; apresentacao-enviada em 2026-08-27, limpeza de legado — a tab só navegava o backlog de um status que deixou de ser oficial em 2026-08-11; 'sem-proxima-acao' adicionada em 2026-08-31 como drill-down de Indicadores Comerciais)", () => {
  assert.equal(CONTATOS_VIEWS.length, 11);
  for (const [key, label] of CONTATOS_ESPERADAS) {
    const encontrada = CONTATOS_VIEWS.find((v) => v.key === key);
    assert.ok(encontrada, `visão "${key}" (${label}) não existe mais em CONTATOS_VIEWS`);
    assert.equal(encontrada!.label, label, `rótulo de "${key}" mudou`);
  }
  const chaves: string[] = CONTATOS_VIEWS.map((v) => v.key);
  assert.ok(!chaves.includes("oportunidade-criada"));
  assert.ok(!chaves.includes("reuniao-agendada"));
  assert.ok(!chaves.includes("followup-necessario"));
  assert.ok(!chaves.includes("apresentacao-enviada"));
});

test("CONTATOS_VIEWS: nenhuma chave duplicada", () => {
  const chaves = CONTATOS_VIEWS.map((v) => v.key);
  assert.equal(new Set(chaves).size, chaves.length);
});

test("isContatoView: reconhece toda chave oficial e rejeita valor desconhecido/undefined", () => {
  for (const v of CONTATOS_VIEWS) assert.ok(isContatoView(v.key), `deveria reconhecer "${v.key}"`);
  assert.equal(isContatoView("inexistente"), false);
  assert.equal(isContatoView(undefined), false);
});
