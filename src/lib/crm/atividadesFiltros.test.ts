// ---------------------------------------------------------------------------
// Testes de busca/filtros cumulativos/ordenação das páginas de Atividades
// (Hoje/Atrasadas — Seções 2-4 e 19 do pedido). Lógica pura de
// src/components/atividades/atividadesHelpers.tsx, testada aqui (junto do
// resto de src/lib/crm) para rodar sob `npm run test:crm` sem precisar
// alterar o script — nenhuma dependência de DOM/React, só as funções.
//
// Rodar: npx tsx --test src/lib/crm/atividadesFiltros.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarBusca,
  aplicarFiltrosComuns,
  FILTROS_COMUNS_VAZIO,
  aplicarFiltrosAbordagem,
  FILTROS_ABORDAGEM_VAZIO,
  buscaBateAbordagem,
  buscaBateTarefa,
  buscaBateOportunidade,
  ordenarLinhas,
  type FiltrosComuns,
  type FiltrosAbordagem,
} from "../../components/atividades/atividadesHelpers";
import type { AbordagemLinha, TarefaLinha, OportunidadeLinha } from "../../hooks/useAtividadesData";

function abordagem(over: Partial<AbordagemLinha> = {}): AbordagemLinha {
  return {
    contatoId: "c1",
    contatoNome: "Daniel Souza",
    cargo: "Gerente de Compras",
    area: "Suprimentos",
    statusCadencia: "Convite enviado",
    tipo: "enviar_convite",
    acaoRecomendada: "Enviar convite de conexão",
    rotuloReagendar: null,
    linkedin: "https://www.linkedin.com/in/daniel-souza",
    dataPrimeiraAbordagem: null,
    verificacoesConvite: 0,
    dataPrevista: "2026-07-16",
    prioridade: "Média",
    responsavelNome: "Ana",
    empresaNome: "Anglo American — Quellaveco",
    tipoOrdem: "Enviar convite",
    responsavelId: "r1",
    empresaId: "e1",
    ...over,
  };
}

function tarefa(over: Partial<TarefaLinha> = {}): TarefaLinha {
  return {
    id: "t1",
    titulo: "Ligar para o contato",
    tipo: "Ligação",
    contatos: [
      { id: "c1", nome: "Daniel Souza", linkedin: "https://www.linkedin.com/in/daniel-souza" },
    ],
    status: "Aberta",
    dataPrevista: "2026-07-16",
    prioridade: "Média",
    responsavelNome: "Ana",
    empresaNome: "Anglo American — Quellaveco",
    tipoOrdem: "Ligação",
    responsavelId: "r1",
    empresaId: "e1",
    ...over,
  };
}

function oportunidade(over: Partial<OportunidadeLinha> = {}): OportunidadeLinha {
  return {
    id: "o1",
    origem: "oportunidade",
    nome: "Licença SIMUL8 — Quellaveco",
    etapaOuStatus: "Reunião agendada",
    valor: null,
    probabilidade: null,
    proximoPasso: "Confirmar reunião",
    dataPrevista: "2026-07-16",
    prioridade: "Média",
    responsavelNome: "Ana",
    empresaNome: "Anglo American — Quellaveco",
    tipoOrdem: "Reunião agendada",
    responsavelId: "r1",
    empresaId: "e1",
    ...over,
  };
}

// ---------------------------------------------------------------------------
// normalizarBusca — acento/caixa/espaço
// ---------------------------------------------------------------------------
test("normalizarBusca: remove acentos, baixa a caixa e colapsa espaços", () => {
  assert.equal(normalizarBusca("  São Paulo  "), "sao paulo");
  assert.equal(normalizarBusca("ANGLO américan"), "anglo american");
  assert.equal(normalizarBusca("Daniel   Souza"), "daniel souza");
});

// ---------------------------------------------------------------------------
// Busca — parcial, sem acento/caixa, por natureza
// ---------------------------------------------------------------------------
test("buscaBateAbordagem: encontra por nome, empresa, cargo, área, próxima ação ou responsável (parcial, sem acento/caixa)", () => {
  const a = abordagem();
  assert.equal(buscaBateAbordagem(a, normalizarBusca("daniel")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("ANGLO")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("compras")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("suprimentos")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("convite de conexao")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("ana")), true);
  assert.equal(buscaBateAbordagem(a, normalizarBusca("inexistente")), false);
  assert.equal(buscaBateAbordagem(a, ""), true, "busca vazia sempre bate (nenhum filtro de texto)");
});

test("buscaBateTarefa: também busca nos contatos vinculados (N:N)", () => {
  const t = tarefa();
  assert.equal(buscaBateTarefa(t, normalizarBusca("daniel souza")), true);
  assert.equal(buscaBateTarefa(t, normalizarBusca("ligar")), true);
  assert.equal(buscaBateTarefa(t, normalizarBusca("nada a ver")), false);
});

test("buscaBateOportunidade: nome, empresa, etapa e próximo passo", () => {
  const o = oportunidade();
  assert.equal(buscaBateOportunidade(o, normalizarBusca("simul8")), true);
  assert.equal(buscaBateOportunidade(o, normalizarBusca("reuniao agendada")), true);
  assert.equal(buscaBateOportunidade(o, normalizarBusca("confirmar reuniao")), true);
});

// ---------------------------------------------------------------------------
// Filtros comuns (Empresa/Responsável/Prioridade multi + Data prevista) —
// cumulativos (OU dentro do campo, AND entre campos), nunca apagam os demais.
// ---------------------------------------------------------------------------
test("aplicarFiltrosComuns: vazio não filtra nada", () => {
  const linhas = [abordagem(), abordagem({ contatoId: "c2" })];
  assert.equal(aplicarFiltrosComuns(linhas, FILTROS_COMUNS_VAZIO).length, 2);
});

test("aplicarFiltrosComuns: empresas[] cumulativo (OU) — 2 empresas selecionadas trazem as duas", () => {
  const linhas = [
    abordagem({ contatoId: "c1", empresaId: "e1" }),
    abordagem({ contatoId: "c2", empresaId: "e2" }),
    abordagem({ contatoId: "c3", empresaId: "e3" }),
  ];
  const f: FiltrosComuns = { ...FILTROS_COMUNS_VAZIO, empresas: ["e1", "e2"] };
  const resultado = aplicarFiltrosComuns(linhas, f);
  assert.deepEqual(
    resultado.map((l) => l.empresaId),
    ["e1", "e2"],
  );
});

test("aplicarFiltrosComuns: responsaveis[] com 'none' representa sem responsável", () => {
  const linhas = [
    abordagem({ contatoId: "c1", responsavelId: null }),
    abordagem({ contatoId: "c2", responsavelId: "r1" }),
  ];
  const f: FiltrosComuns = { ...FILTROS_COMUNS_VAZIO, responsaveis: ["none"] };
  const resultado = aplicarFiltrosComuns(linhas, f);
  assert.equal(resultado.length, 1);
  assert.equal(resultado[0].contatoId, "c1");
});

test("aplicarFiltrosComuns: prioridades[] multi-seleção coexiste com o toggle somentePrioridadeAlta (AND)", () => {
  const linhas = [
    abordagem({ contatoId: "c1", prioridade: "Alta" }),
    abordagem({ contatoId: "c2", prioridade: "Média" }),
  ];
  // toggle "somente alta" + também marcado "Média" na multi-seleção -> nada
  // pode satisfazer as duas condições ao mesmo tempo (AND real, não substitui).
  const f: FiltrosComuns = {
    ...FILTROS_COMUNS_VAZIO,
    somentePrioridadeAlta: true,
    prioridades: ["Média"],
  };
  assert.equal(aplicarFiltrosComuns(linhas, f).length, 0);
});

test("aplicarFiltrosComuns: intervalo de data (dataDe/dataAte) sobre dataPrevista", () => {
  const linhas = [
    abordagem({ contatoId: "c1", dataPrevista: "2026-07-10" }),
    abordagem({ contatoId: "c2", dataPrevista: "2026-07-16" }),
    abordagem({ contatoId: "c3", dataPrevista: "2026-07-20" }),
    abordagem({ contatoId: "c4", dataPrevista: null }),
  ];
  const f: FiltrosComuns = { ...FILTROS_COMUNS_VAZIO, dataDe: "2026-07-12", dataAte: "2026-07-18" };
  const resultado = aplicarFiltrosComuns(linhas, f);
  assert.deepEqual(
    resultado.map((l) => l.contatoId),
    ["c2"],
  );
});

// ---------------------------------------------------------------------------
// Filtros exclusivos de Abordagens (Contato texto, Cargo/Área, Status, Ação)
// ---------------------------------------------------------------------------
test("aplicarFiltrosAbordagem: contato (texto parcial, sem acento/caixa)", () => {
  const linhas = [
    abordagem({ contatoNome: "Daniel Souza" }),
    abordagem({ contatoId: "c2", contatoNome: "Marcos Lima" }),
  ];
  const f: FiltrosAbordagem = { ...FILTROS_ABORDAGEM_VAZIO, contato: "daniel" };
  assert.equal(aplicarFiltrosAbordagem(linhas, f).length, 1);
});

test("aplicarFiltrosAbordagem: cargoArea bate em cargo OU área", () => {
  const linhas = [
    abordagem({ contatoId: "c1", cargo: "Gerente de Compras", area: "Suprimentos" }),
    abordagem({ contatoId: "c2", cargo: "Analista", area: "Operações" }),
  ];
  assert.equal(
    aplicarFiltrosAbordagem(linhas, { ...FILTROS_ABORDAGEM_VAZIO, cargoArea: "compras" }).length,
    1,
  );
  assert.equal(
    aplicarFiltrosAbordagem(linhas, { ...FILTROS_ABORDAGEM_VAZIO, cargoArea: "operações" }).length,
    1,
  );
});

test("aplicarFiltrosAbordagem: status[] e acoes[] cumulativos (OU dentro do campo)", () => {
  const linhas = [
    abordagem({ contatoId: "c1", statusCadencia: "Convite enviado", tipo: "enviar_convite" }),
    abordagem({ contatoId: "c2", statusCadencia: "Não aceitou", tipo: "verificar_aceite" }),
    abordagem({
      contatoId: "c3",
      statusCadencia: "Em conversa",
      tipo: "verificar_resposta_apresentacao",
    }),
  ];
  const f: FiltrosAbordagem = {
    ...FILTROS_ABORDAGEM_VAZIO,
    status: ["Convite enviado", "Não aceitou"],
  };
  assert.deepEqual(
    aplicarFiltrosAbordagem(linhas, f).map((l) => l.contatoId),
    ["c1", "c2"],
  );
});

// ---------------------------------------------------------------------------
// Exemplo literal do pedido: busca=Daniel + empresa + status + prioridade —
// só o registro que bate em TODOS os critérios.
// ---------------------------------------------------------------------------
test("cenário do pedido: busca=Daniel + Empresa=Anglo American — Quellaveco + Status=Convite enviado + Prioridade=Média -> só o registro que bate em tudo", () => {
  const linhas = [
    abordagem({
      contatoId: "alvo",
      contatoNome: "Daniel Souza",
      empresaId: "e-anglo",
      empresaNome: "Anglo American — Quellaveco",
      statusCadencia: "Convite enviado",
      prioridade: "Média",
    }),
    abordagem({
      contatoId: "nome-diferente",
      contatoNome: "Marcos Lima",
      empresaId: "e-anglo",
      empresaNome: "Anglo American — Quellaveco",
      statusCadencia: "Convite enviado",
      prioridade: "Média",
    }),
    abordagem({
      contatoId: "empresa-diferente",
      contatoNome: "Daniel Souza",
      empresaId: "e-outra",
      empresaNome: "Outra Mineradora",
      statusCadencia: "Convite enviado",
      prioridade: "Média",
    }),
    abordagem({
      contatoId: "status-diferente",
      contatoNome: "Daniel Souza",
      empresaId: "e-anglo",
      empresaNome: "Anglo American — Quellaveco",
      statusCadencia: "Em conversa",
      prioridade: "Média",
    }),
    abordagem({
      contatoId: "prioridade-diferente",
      contatoNome: "Daniel Souza",
      empresaId: "e-anglo",
      empresaNome: "Anglo American — Quellaveco",
      statusCadencia: "Convite enviado",
      prioridade: "Alta",
    }),
  ];
  const buscaNorm = normalizarBusca("Daniel");
  const porBusca = linhas.filter((l) => buscaBateAbordagem(l, buscaNorm));
  const porComuns = aplicarFiltrosComuns(porBusca, {
    ...FILTROS_COMUNS_VAZIO,
    empresas: ["e-anglo"],
    prioridades: ["Média"],
  });
  const resultado = aplicarFiltrosAbordagem(porComuns, {
    ...FILTROS_ABORDAGEM_VAZIO,
    status: ["Convite enviado"],
  });
  assert.deepEqual(
    resultado.map((l) => l.contatoId),
    ["alvo"],
  );
});

// ---------------------------------------------------------------------------
// Ordenação clicável — crescente/decrescente para Contato/Empresa/Data
// prevista/Prioridade/Responsável.
// ---------------------------------------------------------------------------
test("ordenarLinhas: null (sem seleção) devolve as linhas sem reordenar", () => {
  const linhas = [abordagem({ contatoId: "b" }), abordagem({ contatoId: "a" })];
  assert.deepEqual(
    ordenarLinhas(linhas, null).map((l) => l.contatoId),
    ["b", "a"],
  );
});

test("ordenarLinhas: empresa asc/desc", () => {
  const linhas = [
    abordagem({ contatoId: "1", empresaNome: "Zeta" }),
    abordagem({ contatoId: "2", empresaNome: "Alfa" }),
  ];
  assert.deepEqual(
    ordenarLinhas(linhas, { campo: "empresa", direcao: "asc" }).map((l) => l.contatoId),
    ["2", "1"],
  );
  assert.deepEqual(
    ordenarLinhas(linhas, { campo: "empresa", direcao: "desc" }).map((l) => l.contatoId),
    ["1", "2"],
  );
});

test("ordenarLinhas: prioridade usa a régua oficial (Alta < Média < Baixa < Descartar), não ordem alfabética", () => {
  const linhas = [
    abordagem({ contatoId: "1", prioridade: "Baixa" }),
    abordagem({ contatoId: "2", prioridade: "Alta" }),
    abordagem({ contatoId: "3", prioridade: "Média" }),
  ];
  assert.deepEqual(
    ordenarLinhas(linhas, { campo: "prioridade", direcao: "asc" }).map((l) => l.contatoId),
    ["2", "3", "1"],
  );
});

test("ordenarLinhas: dataPrevista — nulo sempre por último, independente da direção", () => {
  const linhas = [
    abordagem({ contatoId: "1", dataPrevista: "2026-07-20" }),
    abordagem({ contatoId: "2", dataPrevista: null }),
    abordagem({ contatoId: "3", dataPrevista: "2026-07-10" }),
  ];
  assert.deepEqual(
    ordenarLinhas(linhas, { campo: "dataPrevista", direcao: "asc" }).map((l) => l.contatoId),
    ["3", "1", "2"],
  );
  assert.deepEqual(
    ordenarLinhas(linhas, { campo: "dataPrevista", direcao: "desc" }).map((l) => l.contatoId),
    ["1", "3", "2"],
  );
});

test("ordenarLinhas: contato exige contatoNomeDe (só existe na tabela de Abordagens)", () => {
  const linhas = [
    abordagem({ contatoId: "1", contatoNome: "Zeta" }),
    abordagem({ contatoId: "2", contatoNome: "Alfa" }),
  ];
  const resultado = ordenarLinhas(
    linhas,
    { campo: "contato", direcao: "asc" },
    (l) => l.contatoNome,
  );
  assert.deepEqual(
    resultado.map((l) => l.contatoId),
    ["2", "1"],
  );
});

// ---------------------------------------------------------------------------
// Volume — 500 registros sintéticos (Seção 17): filtros continuam corretos e
// terminam rápido (sem N+1 nem laço quadrático escondido).
// ---------------------------------------------------------------------------
test("filtros com 500 registros sintéticos: resultado correto e sem travar", () => {
  const linhas: AbordagemLinha[] = Array.from({ length: 500 }, (_, i) =>
    abordagem({
      contatoId: `c${i}`,
      contatoNome: i % 10 === 0 ? "Daniel Souza" : `Contato ${i}`,
      empresaId: `e${i % 20}`,
      prioridade: i % 4 === 0 ? "Alta" : "Média",
      statusCadencia: i % 3 === 0 ? "Convite enviado" : "Em conversa",
    }),
  );
  const inicio = performance.now();
  const buscaNorm = normalizarBusca("Daniel");
  const porBusca = linhas.filter((l) => buscaBateAbordagem(l, buscaNorm));
  const porComuns = aplicarFiltrosComuns(porBusca, {
    ...FILTROS_COMUNS_VAZIO,
    prioridades: ["Alta"],
  });
  const resultado = aplicarFiltrosAbordagem(porComuns, {
    ...FILTROS_ABORDAGEM_VAZIO,
    status: ["Convite enviado"],
  });
  const duracaoMs = performance.now() - inicio;

  // 50 contatos "Daniel Souza" (a cada 10), dos quais i%4===0 (Alta) e
  // i%3===0 (Convite enviado) -> i múltiplo de 10, 4 e 3 ao mesmo tempo (mcm 60): 0,60,...,480 -> 9 índices.
  const esperado = linhas.filter((_, i) => i % 10 === 0 && i % 4 === 0 && i % 3 === 0).length;
  assert.equal(resultado.length, esperado);
  assert.ok(
    duracaoMs < 200,
    `filtro de 500 registros levou ${duracaoMs}ms — muito lento para operação em memória`,
  );
});
