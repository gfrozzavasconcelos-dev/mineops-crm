import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPRESAS_VIEWS, isEmpresaView, CONTATOS_VIEWS, isContatoView } from "./views.ts";

// Régua exata pedida na limpeza de interface — 14 visões, mesma ordem/rótulo
// que a faixa de Tabs mostrava antes. Qualquer alteração aqui é uma alteração
// de regra comercial, não só visual.
const EMPRESAS_ESPERADAS: [string, string][] = [
  ["geral", "Geral"],
  ["prioridade-alta", "Prioridade alta"],
  ["abordagem-em-andamento", "Abordagem em andamento"],
  ["sem-abordagem", "Sem abordagem em andamento"],
  ["conversa-ativa", "Com conversa ativa"],
  ["sem-conversa-ativa", "Sem conversa ativa"],
  ["nao-mapeadas", "Não mapeadas"],
  ["em-mapeamento", "Em mapeamento"],
  ["abordagem-iniciada", "Abordagem iniciada"],
  ["em-relacionamento", "Em relacionamento"],
  ["oportunidade-aberta", "Oportunidade aberta"],
  ["cliente", "Cliente"],
  ["sem-fit", "Sem fit"],
  ["sem-contatos", "Sem contatos cadastrados"],
];

const CONTATOS_ESPERADAS: [string, string][] = [
  ["todos", "Geral"],
  ["atividades-hoje", "Atividades de hoje"],
  ["prioridade-alta", "Alta prioridade"],
  ["alta-prioridade-sem-abordagem", "Alta prioridade sem abordagem"],
  ["nao-abordados", "Não abordados"],
  ["convite-enviado", "Convite enviado"],
  ["abordados", "Abordados"],
  ["conversa-ativa", "Em conversa ativa"],
  ["oportunidade-criada", "Oportunidade criada"],
  ["reuniao-agendada", "Reunião agendada"],
  ["apresentacao-enviada", "Apresentação enviada"],
  ["followup-necessario", "Follow-up necessário"],
  ["encerrados", "Encerrados"],
  // "sem-interesse" foi substituída por "perdidos" nesta tarefa — "Sem interesse"
  // deixou de ser status de contato (agora é motivo estruturado de "Perdido").
  ["perdidos", "Perdidos"],
];

test("EMPRESAS_VIEWS: nenhuma das 14 visões da faixa antiga foi perdida na limpeza de interface", () => {
  assert.equal(EMPRESAS_VIEWS.length, 14);
  for (const [key, label] of EMPRESAS_ESPERADAS) {
    const encontrada = EMPRESAS_VIEWS.find((v) => v.key === key);
    assert.ok(encontrada, `visão "${key}" (${label}) não existe mais em EMPRESAS_VIEWS`);
    assert.equal(encontrada!.label, label, `rótulo de "${key}" mudou`);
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

test("CONTATOS_VIEWS: nenhuma das 14 visões da faixa antiga foi perdida na limpeza de interface", () => {
  assert.equal(CONTATOS_VIEWS.length, 14);
  for (const [key, label] of CONTATOS_ESPERADAS) {
    const encontrada = CONTATOS_VIEWS.find((v) => v.key === key);
    assert.ok(encontrada, `visão "${key}" (${label}) não existe mais em CONTATOS_VIEWS`);
    assert.equal(encontrada!.label, label, `rótulo de "${key}" mudou`);
  }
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
