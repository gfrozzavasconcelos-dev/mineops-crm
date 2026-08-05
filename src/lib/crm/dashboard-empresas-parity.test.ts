// ---------------------------------------------------------------------------
// Paridade entre os cards de EMPRESA do Dashboard (src/routes/index.tsx) e as
// views agregadas correspondentes da listagem /empresas (resolverIdsPorViewAgregada,
// consumida por src/routes/empresas/index.tsx). Nasceu de uma divergência real
// encontrada em produção: o card "Sem abordagem em andamento" mostrava 24, mas
// a listagem filtrada mostrava 23 — a causa era uma empresa sem NENHUM contato
// (nunca aparece como chave em contatosPorEmpresa), corrigida em
// resolverIdsPorViewAgregada (checagem `predicado([])`).
//
// Estes testes NÃO reimplementam nenhuma regra de negócio — chamam exatamente
// as mesmas funções de domínio já usadas em produção (isEmpresaComAbordagemEmAndamento,
// isEmpresaSemAbordagemEmAndamento, isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva,
// isEmpresaNaoMapeada, resolverIdsPorViewAgregada, agruparContatosEmpresa). Os
// dois helpers abaixo (calcularTotalDashboard/calcularTotalListagem) só
// reproduzem a FORMA como cada consumidor agrega os dados (agrupar contatos por
// empresa_id, iterar) — a mesma forma usada em src/routes/index.tsx e
// src/routes/empresas/index.tsx, nunca uma régua nova.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-empresas-parity.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isEmpresaComAbordagemEmAndamento,
  isEmpresaSemAbordagemEmAndamento,
  isEmpresaEmConversaAtiva,
  isEmpresaSemConversaAtiva,
  isEmpresaNaoMapeada,
  isContatoComunicacaoEmAndamento,
  isConversaAtiva,
  agruparContatosEmpresa,
  resolverIdsPorViewAgregada,
  VIEWS_EMPRESA_COM_AGREGACAO,
} from "./situacao";

type EmpresaFixture = { id: string; mapeada: boolean };
type ContatoFixture = { empresa_id: string; status: string };

// ---------------------------------------------------------------------------
// Dataset único cobrindo todos os cenários obrigatórios do pedido:
// - empresa sem contatos                     -> e-sem-contatos
// - contatos ainda não abordados              -> e-nao-abordado
// - abordagem em andamento (1 contato)         -> e-abordagem-1
// - abordagem em andamento (múltiplos, MESMO grupo) -> e-abordagem-multi
// - conversa ativa (1 contato)                 -> e-conversa-1
// - conversa ativa (múltiplos, MESMO grupo, status diferentes) -> e-conversa-multi
// - contatos em GRUPOS DIFERENTES (mista)      -> e-mista
// - encerrada/fora dos grupos ativos           -> e-encerrada
// - mapeada / não mapeada                      -> flag `mapeada` de cada empresa
// ---------------------------------------------------------------------------
const EMPRESAS: EmpresaFixture[] = [
  { id: "e-sem-contatos", mapeada: true },
  { id: "e-nao-abordado", mapeada: false },
  { id: "e-abordagem-1", mapeada: true },
  { id: "e-abordagem-multi", mapeada: false },
  { id: "e-conversa-1", mapeada: true },
  { id: "e-conversa-multi", mapeada: false },
  { id: "e-mista", mapeada: true },
  { id: "e-encerrada", mapeada: false },
  { id: "e-nao-mapeada-2", mapeada: false },
];

const CONTATOS: ContatoFixture[] = [
  // e-sem-contatos: nenhuma linha (lista vazia de contatos)

  { empresa_id: "e-nao-abordado", status: "Não abordado" },

  { empresa_id: "e-abordagem-1", status: "1º MENSAGEM ENVIADA" },

  // múltiplos contatos no MESMO grupo (abordagem em andamento) -> dedup por empresa
  { empresa_id: "e-abordagem-multi", status: "1º MENSAGEM ENVIADA" },
  { empresa_id: "e-abordagem-multi", status: "2º MENSAGEM ENVIADA" },

  { empresa_id: "e-conversa-1", status: "Reunião agendada" },

  // múltiplos contatos no MESMO grupo (conversa ativa), status diferentes -> dedup por empresa
  { empresa_id: "e-conversa-multi", status: "Respondeu" },
  { empresa_id: "e-conversa-multi", status: "Em conversa" },
  { empresa_id: "e-conversa-multi", status: "Oportunidade criada" },

  // contatos em GRUPOS DIFERENTES na mesma empresa (não abordado + abordagem em
  // andamento + conversa ativa) -> conta como TRUE em ambas as métricas positivas
  { empresa_id: "e-mista", status: "Não abordado" },
  { empresa_id: "e-mista", status: "1º MENSAGEM ENVIADA" },
  { empresa_id: "e-mista", status: "Respondeu" },

  // encerrada / fora dos grupos ativos
  { empresa_id: "e-encerrada", status: "Perdido" },

  { empresa_id: "e-nao-mapeada-2", status: "Convite enviado" },
];

/**
 * Reproduz a FORMA como o Dashboard (src/routes/index.tsx) calcula o total de um
 * card: agrupa contatos por empresa_id e conta quantas empresas (não contatos)
 * satisfazem o predicado — mesma chamada `contatosPorEmpresa[e.id] ?? []` usada
 * em produção, garantindo empresa sem contato = lista vazia, nunca `undefined`.
 */
function calcularTotalDashboard(
  empresas: EmpresaFixture[],
  contatos: ContatoFixture[],
  predicado: (lista: { status: string }[]) => boolean,
): number {
  const contatosPorEmpresa: Record<string, ContatoFixture[]> = {};
  contatos.forEach((c) => {
    (contatosPorEmpresa[c.empresa_id] ??= []).push(c);
  });
  return empresas.filter((e) => predicado(contatosPorEmpresa[e.id] ?? [])).length;
}

/**
 * Reproduz a FORMA como a listagem /empresas resolve uma view agregada
 * (src/routes/empresas/index.tsx): monta o mesmo mapa contatosPorEmpresa e o
 * universo de ids, chama resolverIdsPorViewAgregada — a MESMA função usada em
 * produção — e devolve o total de ids ÚNICOS resolvidos (Set garante empresa
 * contada uma única vez, mesmo que o resolvedor devolvesse algo duplicado).
 */
function resolverIdsListagem(
  view: string,
  empresas: EmpresaFixture[],
  contatos: ContatoFixture[],
): string[] {
  const contatosPorEmpresa: Record<string, ContatoFixture[]> = {};
  contatos.forEach((c) => {
    (contatosPorEmpresa[c.empresa_id] ??= []).push(c);
  });
  const todosIds = empresas.map((e) => e.id);
  const ids = resolverIdsPorViewAgregada(view, contatosPorEmpresa, todosIds);
  assert.ok(ids !== null, `view "${view}" deveria ser uma view agregada válida`);
  return ids!;
}

function totalListagem(
  view: string,
  empresas: EmpresaFixture[],
  contatos: ContatoFixture[],
): number {
  return new Set(resolverIdsListagem(view, empresas, contatos)).size;
}

// ---------------------------------------------------------------------------
// 1. ABORDAGEM EM ANDAMENTO — card "Abordagem em andamento" (KpiCard,
//    src/routes/index.tsx) -> to="/empresas" search={{view:"abordagem-em-andamento"}}
//    Total: isEmpresaComAbordagemEmAndamento. Resolvedor: resolverIdsPorViewAgregada.
// ---------------------------------------------------------------------------

test("Dashboard.abordagem-em-andamento === listagem /empresas?view=abordagem-em-andamento (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(
    EMPRESAS,
    CONTATOS,
    isEmpresaComAbordagemEmAndamento,
  );
  const totalListagemView = totalListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  assert.equal(totalDashboard, totalListagemView);
  assert.equal(totalDashboard, 3); // e-abordagem-1, e-abordagem-multi, e-mista
});

test("abordagem-em-andamento: múltiplos contatos no MESMO grupo não duplicam a empresa na listagem", () => {
  const ids = resolverIdsListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  assert.equal(ids.filter((id) => id === "e-abordagem-multi").length, 1);
});

test("abordagem-em-andamento: empresa com contatos em grupos diferentes (mista) entra, contada uma vez", () => {
  const ids = resolverIdsListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  assert.equal(ids.filter((id) => id === "e-mista").length, 1);
});

test("abordagem-em-andamento: empresa sem contatos NUNCA entra (isEmpresaComAbordagemEmAndamento([]) é vacuamente falso)", () => {
  const ids = resolverIdsListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  assert.ok(!ids.includes("e-sem-contatos"));
  assert.equal(isEmpresaComAbordagemEmAndamento([]), false);
});

// ---------------------------------------------------------------------------
// 2. SEM ABORDAGEM EM ANDAMENTO — card "Sem abordagem em andamento"
//    (PriorityActionRow + KpiCard) -> to="/empresas" search={{view:"sem-abordagem"}}
//    Total: isEmpresaSemAbordagemEmAndamento. Este é o card da divergência
//    original corrigida (empresa sem contato ausente da listagem).
// ---------------------------------------------------------------------------

test("Dashboard.sem-abordagem-em-andamento === listagem /empresas?view=sem-abordagem (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(
    EMPRESAS,
    CONTATOS,
    isEmpresaSemAbordagemEmAndamento,
  );
  const totalListagemView = totalListagem("sem-abordagem", EMPRESAS, CONTATOS);
  assert.equal(totalDashboard, totalListagemView);
  // e-sem-contatos, e-nao-abordado, e-encerrada, e-nao-mapeada-2 — e-conversa-1 e
  // e-conversa-multi NÃO entram mais aqui (correção desta tarefa): sua Situação
  // real é EM CONVERSA, prioridade máxima sobre SEM ABORDAGEM.
  assert.equal(totalDashboard, 4);
});

test("REGRESSÃO (bug desta tarefa): empresa EM CONVERSA (sem contato em abordagem em andamento) NUNCA entra em 'sem-abordagem'", () => {
  const ids = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  assert.ok(
    !ids.includes("e-conversa-1"),
    "e-conversa-1 (só conversa ativa) não deveria constar em 'sem-abordagem'",
  );
  assert.ok(
    !ids.includes("e-conversa-multi"),
    "e-conversa-multi (só conversa ativa) não deveria constar em 'sem-abordagem'",
  );
});

test("REGRESSÃO (bug original): empresa sem NENHUM contato entra em 'sem-abordagem' — a listagem não pode mais ficar 1 empresa atrás do card", () => {
  const ids = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  assert.ok(
    ids.includes("e-sem-contatos"),
    "empresa sem contatos deveria constar em 'sem-abordagem'",
  );
});

test("sem-abordagem é exatamente o complemento de (abordagem-em-andamento ∪ conversa-ativa) — nenhuma sobreposição com 'sem-abordagem', mesmo quando uma empresa 'mista' pertence às duas outras views ao mesmo tempo", () => {
  const emAndamento = resolverIdsListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  const emConversa = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  const semAndamento = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  const uniaoAndamentoOuConversa = new Set([...emAndamento, ...emConversa]);
  // e-mista tem contato em abordagem em andamento E contato em conversa ativa —
  // as duas views são predicados independentes (some(...)), não mutuamente
  // exclusivos entre si; só 'sem-abordagem' exige ausência de AMBOS.
  assert.ok(emAndamento.includes("e-mista") && emConversa.includes("e-mista"));
  assert.equal(semAndamento.length + uniaoAndamentoOuConversa.size, EMPRESAS.length);
  assert.deepEqual(
    emAndamento.filter((id) => semAndamento.includes(id)),
    [],
    "nenhuma empresa pode pertencer a 'abordagem-em-andamento' e 'sem-abordagem' simultaneamente",
  );
  assert.deepEqual(
    emConversa.filter((id) => semAndamento.includes(id)),
    [],
    "nenhuma empresa pode pertencer a 'conversa-ativa' e 'sem-abordagem' simultaneamente",
  );
});

// ---------------------------------------------------------------------------
// 3. EMPRESAS EM CONVERSA ATIVA — card "Empresas em conversa ativa" (KpiCard)
//    -> to="/empresas" search={{view:"conversa-ativa"}}
//    Total: isEmpresaEmConversaAtiva. Resolvedor: resolverIdsPorViewAgregada.
// ---------------------------------------------------------------------------

test("Dashboard.empresas-conversa-ativa === listagem /empresas?view=conversa-ativa (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(EMPRESAS, CONTATOS, isEmpresaEmConversaAtiva);
  const totalListagemView = totalListagem("conversa-ativa", EMPRESAS, CONTATOS);
  assert.equal(totalDashboard, totalListagemView);
  assert.equal(totalDashboard, 3); // e-conversa-1, e-conversa-multi, e-mista
});

test("conversa-ativa: múltiplos contatos no MESMO grupo, com status DIFERENTES entre si, não duplicam a empresa", () => {
  const ids = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  assert.equal(ids.filter((id) => id === "e-conversa-multi").length, 1);
});

test("conversa-ativa: empresa sem contatos NUNCA entra (isEmpresaEmConversaAtiva([]) é vacuamente falso)", () => {
  const ids = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  assert.ok(!ids.includes("e-sem-contatos"));
  assert.equal(isEmpresaEmConversaAtiva([]), false);
});

// ---------------------------------------------------------------------------
// 4. EMPRESAS SEM CONVERSA ATIVA — card "Empresas sem conversa ativa" (KpiCard)
//    -> to="/empresas" search={{view:"sem-conversa-ativa"}}
//    Total: isEmpresaSemConversaAtiva — regra distinta de "sem-abordagem": exige
//    `length > 0`, então empresa sem contato fica de FORA das duas pontas
//    (nem conversa-ativa, nem sem-conversa-ativa). Comportamento preservado
//    deliberadamente (não é a mesma correção do bug original).
// ---------------------------------------------------------------------------

test("Dashboard.empresas-sem-conversa-ativa === listagem /empresas?view=sem-conversa-ativa (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(EMPRESAS, CONTATOS, isEmpresaSemConversaAtiva);
  const totalListagemView = totalListagem("sem-conversa-ativa", EMPRESAS, CONTATOS);
  assert.equal(totalDashboard, totalListagemView);
  assert.equal(totalDashboard, 5); // e-nao-abordado, e-abordagem-1, e-abordagem-multi, e-encerrada, e-nao-mapeada-2
});

test("DOCUMENTADO: empresa sem NENHUM contato não entra em 'sem-conversa-ativa' (diferente de 'sem-abordagem') nem em 'conversa-ativa' — fica de fora das duas, por decisão de produto (isEmpresaSemConversaAtiva exige length > 0)", () => {
  const semConversa = resolverIdsListagem("sem-conversa-ativa", EMPRESAS, CONTATOS);
  const comConversa = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  assert.ok(!semConversa.includes("e-sem-contatos"));
  assert.ok(!comConversa.includes("e-sem-contatos"));
  assert.equal(isEmpresaSemConversaAtiva([]), false);
});

test("conversa-ativa + sem-conversa-ativa não somam o total de empresas quando há empresa sem contato — diferença exata é o número de empresas sem nenhum contato", () => {
  const comConversa = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  const semConversa = resolverIdsListagem("sem-conversa-ativa", EMPRESAS, CONTATOS);
  const empresasSemContatoNoDataset = EMPRESAS.filter(
    (e) => !CONTATOS.some((c) => c.empresa_id === e.id),
  ).length;
  assert.equal(
    comConversa.length + semConversa.length,
    EMPRESAS.length - empresasSemContatoNoDataset,
  );
});

// ---------------------------------------------------------------------------
// 5. EMPRESAS NÃO MAPEADAS — card "Empresas não mapeadas" (KpiCard +
//    PriorityActionRow) -> to="/empresas" search={{view:"nao-mapeadas"}}
//    Esta view NÃO passa por resolverIdsPorViewAgregada/agregação de contatos —
//    é um filtro direto na coluna `empresas.mapeada`
//    (`q.or("mapeada.is.null,mapeada.eq.false")` em aplicarFiltrosEmpresas,
//    empresas/index.tsx). O teste de paridade aqui reproduz literalmente esse
//    filtro OR (não é uma regra de negócio nova — é a mesma condição SQL
//    traduzida para o equivalente em memória) e confirma que bate com
//    isEmpresaNaoMapeada, a função usada pelo Dashboard.
// ---------------------------------------------------------------------------

/** Espelha exatamente `mapeada.is.null,mapeada.eq.false` (aplicarFiltrosEmpresas). */
function casaFiltroNaoMapeadaSQL(e: EmpresaFixture): boolean {
  return e.mapeada === null || e.mapeada === false;
}

test("Dashboard.empresas-nao-mapeadas === filtro OR usado na listagem /empresas?view=nao-mapeadas (paridade total)", () => {
  const totalDashboard = EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).length;
  const totalListagemView = EMPRESAS.filter(casaFiltroNaoMapeadaSQL).length;
  assert.equal(totalDashboard, totalListagemView);
  assert.equal(totalDashboard, 5); // e-nao-abordado, e-abordagem-multi, e-conversa-multi, e-encerrada, e-nao-mapeada-2
});

test("empresa mapeada (mapeada=true) nunca entra em 'não mapeadas'", () => {
  assert.equal(isEmpresaNaoMapeada({ mapeada: true }), false);
  assert.ok(!EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).some((e) => e.mapeada === true));
});

test("empresa não mapeada (mapeada=false) entra em 'não mapeadas', mesmo com contatos em qualquer grupo", () => {
  const naoMapeadas = EMPRESAS.filter((e) => isEmpresaNaoMapeada(e)).map((e) => e.id);
  // e-abordagem-multi (abordagem em andamento) e e-conversa-multi (conversa ativa)
  // são mapeada=false e devem entrar aqui independentemente do seu status de abordagem/conversa.
  assert.ok(naoMapeadas.includes("e-abordagem-multi"));
  assert.ok(naoMapeadas.includes("e-conversa-multi"));
});

test("valor nulo/ausente de mapeada é tratado como não mapeada, igual no Dashboard e no filtro da listagem", () => {
  const empresaNula: EmpresaFixture = { id: "e-nula", mapeada: null as unknown as boolean };
  assert.equal(isEmpresaNaoMapeada(empresaNula), true);
  assert.equal(casaFiltroNaoMapeadaSQL(empresaNula), true);
});

// ---------------------------------------------------------------------------
// 6. "Alta prioridade sem abordagem" — verificado e documentado como FORA de
//    escopo: direciona para /alta-prioridade-sem-abordagem, uma view de
//    CONTATOS (não deduplicada por empresa — 2 contatos de uma mesma empresa
//    contam 2), não uma das views agregadas de Empresas. Não participa da
//    paridade Dashboard-card <-> listagem-de-empresas testada neste arquivo.
// ---------------------------------------------------------------------------

test("'alta-prioridade-sem-abordagem' não é uma view agregada de Empresas (fora do escopo desta paridade — é métrica de Contatos)", () => {
  assert.ok(!VIEWS_EMPRESA_COM_AGREGACAO.has("alta-prioridade-sem-abordagem"));
});

// ---------------------------------------------------------------------------
// 7. Todas as views agregadas de Empresas cobertas pelos cards do Dashboard
//    devem existir em VIEWS_EMPRESA_COM_AGREGACAO — nenhum card pode apontar
//    para uma view que a listagem não reconhece (link morto/filtro ignorado).
// ---------------------------------------------------------------------------

test("todas as views usadas pelos cards de Empresa do Dashboard existem em VIEWS_EMPRESA_COM_AGREGACAO", () => {
  const viewsUsadasPelosCards = [
    "abordagem-em-andamento",
    "sem-abordagem",
    "conversa-ativa",
    "sem-conversa-ativa",
  ];
  for (const view of viewsUsadasPelosCards) {
    assert.ok(
      VIEWS_EMPRESA_COM_AGREGACAO.has(view),
      `card do Dashboard aponta para "${view}", ausente de VIEWS_EMPRESA_COM_AGREGACAO`,
    );
  }
});

// ---------------------------------------------------------------------------
// 8. Fonte de verdade: a página individual da Empresa (agruparContatosEmpresa)
//    nunca pode divergir das funções usadas pelo Dashboard/listagem — mesma
//    verificação da tarefa anterior, repetida aqui sobre o dataset completo
//    desta suíte para blindar contra regressão futura em qualquer um dos dois lados.
// ---------------------------------------------------------------------------

test("agruparContatosEmpresa (página da Empresa) e isEmpresaComAbordagemEmAndamento/isEmpresaEmConversaAtiva (Dashboard) nunca divergem, empresa por empresa", () => {
  const contatosPorEmpresa: Record<string, ContatoFixture[]> = {};
  CONTATOS.forEach((c) => {
    (contatosPorEmpresa[c.empresa_id] ??= []).push(c);
  });

  for (const empresa of EMPRESAS) {
    const contatosDaEmpresa = contatosPorEmpresa[empresa.id] ?? [];
    const grupos = agruparContatosEmpresa(contatosDaEmpresa);

    assert.equal(
      grupos.abordadosAtivos.length > 0,
      isEmpresaComAbordagemEmAndamento(contatosDaEmpresa),
      `empresa "${empresa.id}": card "Contatos já abordados — em andamento" da página da Empresa diverge de isEmpresaComAbordagemEmAndamento`,
    );
    assert.equal(
      grupos.conversaAtiva.length > 0,
      isEmpresaEmConversaAtiva(contatosDaEmpresa),
      `empresa "${empresa.id}": card "Contatos em conversa ativa" da página da Empresa diverge de isEmpresaEmConversaAtiva`,
    );
  }
});

test("isContatoComunicacaoEmAndamento e isConversaAtiva (por contato) são as MESMAS funções usadas dentro de agruparContatosEmpresa — sem duplicação de regra", () => {
  for (const contato of CONTATOS) {
    const grupos = agruparContatosEmpresa([contato]);
    const deveriaSerAbordagemAtiva = isContatoComunicacaoEmAndamento(contato.status);
    const deveriaSerConversaAtiva = isConversaAtiva(contato.status);
    if (deveriaSerConversaAtiva) {
      assert.equal(
        grupos.conversaAtiva.length,
        1,
        `"${contato.status}" deveria estar em conversaAtiva`,
      );
    } else if (deveriaSerAbordagemAtiva) {
      assert.equal(
        grupos.abordadosAtivos.length,
        1,
        `"${contato.status}" deveria estar em abordadosAtivos`,
      );
    }
  }
});
