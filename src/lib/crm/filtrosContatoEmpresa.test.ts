// ---------------------------------------------------------------------------
// Testes do filtro de contato por seção da página da empresa (busca + Área +
// Status, lógica AND) — ver src/routes/empresas/$id.tsx (ContatoSection).
//
// Rodar: npx tsx --test src/lib/crm/filtrosContatoEmpresa.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filtrarContatosSecao,
  statusPresentesNaSecao,
  OPCAO_SEM_AREA,
} from "./filtrosContatoEmpresa";

const CONTATOS = [
  { nome: "Carlos Souza", area: "Projetos", status: "Conectado" },
  { nome: "Carla Lima", area: "Operações", status: "Convite enviado" },
  { nome: "João Carlos", area: null, status: "Conectado" },
  { nome: "Maria Ação", area: "Projetos", status: "Não conectado" },
];

test("sem nenhum filtro, devolve todos os contatos da seção", () => {
  assert.equal(filtrarContatosSecao(CONTATOS, {}).length, 4);
});

test("busca por nome: normaliza acento/caixa/espaços, nunca compara texto cru", () => {
  const resultado = filtrarContatosSecao(CONTATOS, { busca: "  AÇÃO  " });
  assert.deepEqual(
    resultado.map((c) => c.nome),
    ["Maria Ação"],
  );
});

test("busca por nome: substring parcial funciona (não exige o nome completo)", () => {
  const resultado = filtrarContatosSecao(CONTATOS, { busca: "carl" });
  assert.deepEqual(resultado.map((c) => c.nome).sort(), [
    "Carla Lima",
    "Carlos Souza",
    "João Carlos",
  ]);
});

test("filtro de Área: uma seleção só", () => {
  const resultado = filtrarContatosSecao(CONTATOS, { areas: ["Operações"] });
  assert.deepEqual(
    resultado.map((c) => c.nome),
    ["Carla Lima"],
  );
});

test("filtro de Área: múltiplas seleções combinam como OU", () => {
  const resultado = filtrarContatosSecao(CONTATOS, { areas: ["Operações", "Projetos"] });
  assert.deepEqual(resultado.map((c) => c.nome).sort(), [
    "Carla Lima",
    "Carlos Souza",
    "Maria Ação",
  ]);
});

test("filtro de Área: 'Sem área' cobre null/vazio/só espaços", () => {
  const comVazios = [
    ...CONTATOS,
    { nome: "Sem Nada", area: "", status: "Conectado" },
    { nome: "Só Espaço", area: "   ", status: "Conectado" },
  ];
  const resultado = filtrarContatosSecao(comVazios, { areas: [OPCAO_SEM_AREA] });
  assert.deepEqual(resultado.map((c) => c.nome).sort(), ["João Carlos", "Sem Nada", "Só Espaço"]);
});

test("filtro de Área: nenhuma seleção = todas (dimensão não filtra nada)", () => {
  assert.equal(filtrarContatosSecao(CONTATOS, { areas: [] }).length, 4);
});

test("filtro de Status: uma ou várias seleções (OU dentro da mesma dimensão)", () => {
  const resultado = filtrarContatosSecao(CONTATOS, { status: ["Conectado"] });
  assert.deepEqual(resultado.map((c) => c.nome).sort(), ["Carlos Souza", "João Carlos"]);
});

test("busca + Área + Status combinam como AND — só passa quem atende às três dimensões marcadas", () => {
  const resultado = filtrarContatosSecao(CONTATOS, {
    busca: "carlos",
    areas: ["Projetos"],
    status: ["Conectado"],
  });
  assert.deepEqual(
    resultado.map((c) => c.nome),
    ["Carlos Souza"],
  );
});

test("AND real: um critério que ninguém atende devolve lista vazia, mesmo com os outros dois batendo", () => {
  const resultado = filtrarContatosSecao(CONTATOS, {
    areas: ["Projetos"],
    status: ["Convite enviado"], // ninguém em Projetos tem esse status
  });
  assert.equal(resultado.length, 0);
});

test("limpar um filtro não afeta os demais (chamando com só os campos restantes)", () => {
  const comTodos = filtrarContatosSecao(CONTATOS, {
    busca: "carl",
    areas: ["Projetos"],
    status: ["Conectado"],
  });
  const semArea = filtrarContatosSecao(CONTATOS, { busca: "carl", status: ["Conectado"] });
  assert.deepEqual(
    comTodos.map((c) => c.nome),
    ["Carlos Souza"],
  );
  assert.deepEqual(semArea.map((c) => c.nome).sort(), ["Carlos Souza", "João Carlos"]);
});

test("statusPresentesNaSecao: só devolve status realmente presentes na seção, na ordem oficial de STATUS_CONTATO", () => {
  const resultado = statusPresentesNaSecao(CONTATOS);
  assert.deepEqual(resultado, ["Não conectado", "Convite enviado", "Conectado"]);
});

test("statusPresentesNaSecao: seção com um único status devolve array de 1 item", () => {
  const soConectado = [{ status: "Conectado" }, { status: "Conectado" }];
  assert.deepEqual(statusPresentesNaSecao(soConectado), ["Conectado"]);
});

test("statusPresentesNaSecao: lista vazia devolve array vazio, nunca lança", () => {
  assert.deepEqual(statusPresentesNaSecao([]), []);
});
