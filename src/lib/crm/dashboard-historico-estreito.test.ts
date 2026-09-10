// ---------------------------------------------------------------------------
// O Dashboard NUNCA volta a varrer `historico_transicoes_status` inteiro.
//
// ACHADO (auditoria técnica, 2026-09-10, medido no banco vivo): a tela de
// entrada usava `useHistoricoTransicoes()` — varredura COMPLETA da tabela,
// 2.444 linhas / ~760 KB em 3 requisições — para calcular UM indicador
// ("Perdidos após agendamento") que, por definição, só olha os contatos hoje
// em "Perdido": 29 de 3.449 (0,84% da base). 96% do payload ia para o lixo, e
// o custo crescia com o tamanho da tabela em vez de com a pergunta.
//
// A correção foi estreitar a CONSULTA (`useHistoricoTransicoesDeContatos`,
// filtrando `contato_id`), NUNCA mover a REGRA para SQL: a régua do indicador
// (`agruparHistoricoPorContato` + `filtrarContatosQueAlcancaramEtapa`)
// envolve resolução recursiva de anulação e o rank linear das etapas
// oficiais — reimplementá-la numa RPC criaria uma segunda fonte da mesma
// regra comercial, o que a convenção de RPC deste projeto proíbe
// explicitamente (ver 20260904130000_leads_contagem_status_prioridade.sql).
//
// Estes testes travam as duas pontas da correção:
//
//   1. PARIDADE POR CONSTRUÇÃO — rodar a régua real sobre o histórico INTEIRO
//      e sobre o histórico estreitado (só os contatos "Perdido") produz
//      exatamente o mesmo número. É o que garante que estreitar a consulta
//      não é uma mudança de semântica: as linhas removidas pertencem a
//      contatos que a função nunca consulta.
//   2. AMARRAÇÃO ESTÁTICA — o Dashboard realmente usa a variante estreita.
//      Sem isso, alguém troca de volta para a varredura completa, o teste de
//      paridade continua passando (a régua não mudou) e a regressão de
//      performance volta em silêncio.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-historico-estreito.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
  type TransicaoStatus,
} from "./indicadores.ts";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

/**
 * Fonte SEM comentários — mesma técnica de `rootShell.test.ts`. Os testes de
 * amarração abaixo afirmam "X não aparece no código", e X aparece justamente
 * no COMENTÁRIO que explica por que X foi trocado: documentar a decisão não
 * pode quebrar o teste que a protege.
 */
function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

/** Mesma conta do card "Perdidos após agendamento" (routes/index.tsx). */
function kpiPerdidosAposAgendamento(
  contatos: { id: string; status: string }[],
  historico: TransicaoStatus[],
): number {
  const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
  const sequencias = new Map(
    agruparHistoricoPorContato(historico, statusAtualReal).map((s) => [s.contatoId, s]),
  );
  const perdidos = contatos.filter((c) => c.status === "Perdido");
  return filtrarContatosQueAlcancaramEtapa(perdidos, sequencias, "Em agendamento").filter(
    (i) => i.comprovado,
  ).length;
}

/** Só o histórico dos contatos "Perdido" — o que a consulta estreitada traz. */
function estreitar(
  contatos: { id: string; status: string }[],
  historico: TransicaoStatus[],
): TransicaoStatus[] {
  const ids = new Set(contatos.filter((c) => c.status === "Perdido").map((c) => c.id));
  return historico.filter((t) => t.contato_id && ids.has(t.contato_id));
}

function transicao(
  contatoId: string,
  de: string | null,
  para: string,
  data: string,
  extra: Partial<TransicaoStatus> = {},
): TransicaoStatus {
  return {
    contato_id: contatoId,
    status_anterior: de,
    status_novo: para,
    data_transicao: data,
    origem_alteracao: "teste",
    ...extra,
  } as TransicaoStatus;
}

// ---------------------------------------------------------------------------
// 1. PARIDADE: histórico inteiro × histórico estreitado
// ---------------------------------------------------------------------------

test("paridade: contato Perdido que passou por 'Em agendamento' conta igual nas duas formas", () => {
  const contatos = [
    { id: "c1", status: "Perdido" },
    { id: "c2", status: "Conectado" },
  ];
  const historico = [
    transicao("c1", "Conectado", "Em agendamento", "2026-08-01"),
    transicao("c1", "Em agendamento", "Perdido", "2026-08-10"),
    // Ruído: contato que NÃO está perdido — a consulta estreitada nem traz.
    transicao("c2", "Convite enviado", "Conectado", "2026-08-02"),
  ];
  assert.equal(kpiPerdidosAposAgendamento(contatos, historico), 1);
  assert.equal(
    kpiPerdidosAposAgendamento(contatos, estreitar(contatos, historico)),
    kpiPerdidosAposAgendamento(contatos, historico),
  );
});

test("paridade: contato Perdido que NUNCA agendou não conta em nenhuma das formas", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    transicao("c1", "Não conectado", "Convite enviado", "2026-08-01"),
    transicao("c1", "Convite enviado", "Perdido", "2026-08-05"),
  ];
  assert.equal(kpiPerdidosAposAgendamento(contatos, historico), 0);
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreitar(contatos, historico)), 0);
});

test("paridade: etapa POSTERIOR ('Em proposta') também comprova 'Em agendamento' nas duas formas", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    transicao("c1", "Agendado", "Em proposta", "2026-08-03"),
    transicao("c1", "Em proposta", "Perdido", "2026-08-09"),
  ];
  const inteiro = kpiPerdidosAposAgendamento(contatos, historico);
  assert.equal(inteiro, 1);
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreitar(contatos, historico)), inteiro);
});

test("paridade: transição ANULADA não conta — e estreitar preserva a cadeia de anulação do contato", () => {
  // A resolução de anulação (`resolverTransicoesEfetivas`) é por contato, e a
  // consulta estreitada traz TODAS as linhas de cada contato selecionado —
  // então a cadeia nunca é cortada pelo meio.
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    transicao("c1", "Conectado", "Em agendamento", "2026-08-01", { id: "t1" }),
    transicao("c1", "Em agendamento", "Conectado", "2026-08-02", {
      id: "t2",
      anula_transicao_id: "t1",
    }),
    transicao("c1", "Conectado", "Perdido", "2026-08-08", { id: "t3" }),
  ];
  const inteiro = kpiPerdidosAposAgendamento(contatos, historico);
  assert.equal(inteiro, 0, "o agendamento foi anulado — nunca pode contar");
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreitar(contatos, historico)), inteiro);
});

test("paridade: base sem nenhum contato Perdido — indicador 0 e consulta estreitada vazia", () => {
  const contatos = [
    { id: "c1", status: "Conectado" },
    { id: "c2", status: "Em agendamento" },
  ];
  const historico = [transicao("c1", "Convite enviado", "Conectado", "2026-08-01")];
  assert.equal(kpiPerdidosAposAgendamento(contatos, historico), 0);
  assert.deepEqual(estreitar(contatos, historico), [], "nada a buscar quando ninguém está Perdido");
  assert.equal(kpiPerdidosAposAgendamento(contatos, []), 0);
});

test("paridade: histórico vazio nunca lança e devolve 0 nas duas formas", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  assert.equal(kpiPerdidosAposAgendamento(contatos, []), 0);
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreitar(contatos, [])), 0);
});

test("paridade: linha ÓRFÃ (contato_id nulo) é ignorada pelas duas formas (nunca vira contato fantasma)", () => {
  const contatos = [{ id: "c1", status: "Perdido" }];
  const historico = [
    transicao("c1", "Conectado", "Em agendamento", "2026-08-01"),
    transicao("c1", "Em agendamento", "Perdido", "2026-08-06"),
    { ...transicao("x", null, "Em agendamento", "2026-08-02"), contato_id: null },
  ] as TransicaoStatus[];
  assert.equal(kpiPerdidosAposAgendamento(contatos, historico), 1);
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreitar(contatos, historico)), 1);
});

test("paridade: população maior e mista — o número é idêntico com e sem as linhas descartáveis", () => {
  const contatos: { id: string; status: string }[] = [];
  const historico: TransicaoStatus[] = [];
  // 20 perdidos que agendaram, 15 perdidos que não, 200 não-perdidos (ruído).
  for (let i = 0; i < 20; i++) {
    contatos.push({ id: `p${i}`, status: "Perdido" });
    historico.push(transicao(`p${i}`, "Conectado", "Em agendamento", "2026-08-01"));
    historico.push(transicao(`p${i}`, "Em agendamento", "Perdido", "2026-08-10"));
  }
  for (let i = 0; i < 15; i++) {
    contatos.push({ id: `q${i}`, status: "Perdido" });
    historico.push(transicao(`q${i}`, "Não conectado", "Convite enviado", "2026-08-01"));
    historico.push(transicao(`q${i}`, "Convite enviado", "Perdido", "2026-08-10"));
  }
  for (let i = 0; i < 200; i++) {
    contatos.push({ id: `r${i}`, status: "Conectado" });
    historico.push(transicao(`r${i}`, "Convite enviado", "Conectado", "2026-08-02"));
  }

  const inteiro = kpiPerdidosAposAgendamento(contatos, historico);
  const estreito = estreitar(contatos, historico);
  assert.equal(inteiro, 20);
  assert.equal(kpiPerdidosAposAgendamento(contatos, estreito), inteiro);
  assert.ok(
    estreito.length < historico.length,
    `estreitar precisa reduzir de fato (${historico.length} -> ${estreito.length})`,
  );
});

// ---------------------------------------------------------------------------
// 2. AMARRAÇÃO ESTÁTICA — o Dashboard usa a variante estreita
// ---------------------------------------------------------------------------

test("routes/index.tsx usa useHistoricoTransicoesDeContatos, nunca a varredura completa", () => {
  const fonte = semComentarios(ler("src", "routes", "index.tsx"));
  assert.match(
    fonte,
    /useHistoricoTransicoesDeContatos\(/,
    "o Dashboard precisa consumir a variante estreitada por contato",
  );
  assert.doesNotMatch(
    fonte,
    /useHistoricoTransicoes\(\)/,
    "varredura COMPLETA do histórico no Dashboard é a regressão de performance que esta correção eliminou",
  );
});

test("a variante estreita filtra por contato_id e tem chave de cache PRÓPRIA (nunca colide com a varredura completa)", () => {
  const fonte = ler("src", "hooks", "useHistoricoTransicoes.ts");
  assert.match(fonte, /\.in\("contato_id", idsOrdenados\)/, "precisa filtrar no servidor");
  assert.match(
    fonte,
    /queryKey: \["historico-transicoes", "contatos", idsKey\]/,
    "chave própria — dois shapes sob a mesma chave é colisão silenciosa de cache",
  );
  assert.match(
    fonte,
    /enabled: idsOrdenados\.length > 0/,
    "sem ids não há nada a buscar (o indicador é 0 por definição)",
  );
});

test("Indicadores Comerciais e Estágio do funil CONTINUAM na varredura completa (coorte datada precisa da tabela inteira)", () => {
  const indicadores = ler("src", "routes", "indicadores-comerciais.tsx");
  const etapa = ler("src", "components", "indicadores", "HistoricoEtapaView.tsx");
  assert.match(indicadores, /useHistoricoTransicoes\(\)/);
  assert.match(etapa, /useHistoricoTransicoes\(\)/);
});
