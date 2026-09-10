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
// isEmpresaSemAbordagem, isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva,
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
  isEmpresaSemAbordagem,
  isEmpresaEmConversaAtiva,
  isEmpresaSemConversaAtiva,
  isEmpresaComConexao,
  isEmpresaSemConexao,
  isEmpresaSemAgendamento,
  isContatoConectadoOuAbordado,
  isEmpresaNaoMapeada,
  isContatoComunicacaoEmAndamento,
  isEmAgendamento,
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
// 2. SEM ABORDAGEM (Seção 12 da reestruturação de status/abordagem/cadência —
//    antes "Sem abordagem em andamento") — card "Sem abordagem" (PriorityActionRow
//    + KpiCard) -> to="/empresas" search={{view:"sem-abordagem"}}
//    Total: isEmpresaSemAbordagem (binário canônico — empresa com contatos
//    mapeados e nenhum com evidência de comunicação ativa).
// ---------------------------------------------------------------------------

test("Dashboard.sem-abordagem === listagem /empresas?view=sem-abordagem (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(EMPRESAS, CONTATOS, isEmpresaSemAbordagem);
  const totalListagemView = totalListagem("sem-abordagem", EMPRESAS, CONTATOS);
  assert.equal(totalDashboard, totalListagemView);
  // e-nao-abordado, e-nao-mapeada-2 — e-sem-contatos NÃO entra (Seção 12:
  // exige contatos mapeados); e-conversa-1/e-conversa-multi/e-mista/
  // e-abordagem-1/e-abordagem-multi têm evidência de comunicação (binário
  // canônico inclui "Em conversa"/"Respondeu"/"Reunião agendada"/"Oportunidade
  // criada" como evidência, não só os status legados de mensagem). e-encerrada
  // (status "Perdido") DEIXOU de entrar em 2026-08-20: "Perdido" agora conta
  // sempre como já abordado (isContatoJaAbordado) — perder pressupõe
  // abordagem prévia, mesmo sem mensagem especificamente registrada.
  assert.equal(totalDashboard, 2);
});

test("empresa SEM NENHUM contato NUNCA entra em 'sem-abordagem' (Seção 12) — diferente da régua antiga, vacuamente verdadeira para lista vazia", () => {
  const ids = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  assert.ok(
    !ids.includes("e-sem-contatos"),
    "empresa sem contatos não deve mais constar em 'sem-abordagem'",
  );
});

test("empresa com QUALQUER evidência de comunicação (conversa ativa, mensagem, ou mista) NUNCA entra em 'sem-abordagem' — basta um único contato", () => {
  const ids = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  for (const id of [
    "e-conversa-1",
    "e-conversa-multi",
    "e-mista",
    "e-abordagem-1",
    "e-abordagem-multi",
  ]) {
    assert.ok(!ids.includes(id), `"${id}" não deveria constar em 'sem-abordagem'`);
  }
});

test("'sem-abordagem' (binário canônico) não é mais o complemento exato de (abordagem-em-andamento ∪ conversa-ativa) — indicadores independentes desde a reestruturação", () => {
  const emAndamento = resolverIdsListagem("abordagem-em-andamento", EMPRESAS, CONTATOS);
  const emConversa = resolverIdsListagem("conversa-ativa", EMPRESAS, CONTATOS);
  const semAbordagem = resolverIdsListagem("sem-abordagem", EMPRESAS, CONTATOS);
  const uniaoAndamentoOuConversa = new Set([...emAndamento, ...emConversa]);
  // e-sem-contatos fica de fora das três — não soma mais ao total de empresas.
  assert.ok(semAbordagem.length + uniaoAndamentoOuConversa.size < EMPRESAS.length);
  assert.deepEqual(
    emAndamento.filter((id) => semAbordagem.includes(id)),
    [],
    "nenhuma empresa pode pertencer a 'abordagem-em-andamento' e 'sem-abordagem' simultaneamente",
  );
  assert.deepEqual(
    emConversa.filter((id) => semAbordagem.includes(id)),
    [],
    "nenhuma empresa pode pertencer a 'conversa-ativa' e 'sem-abordagem' simultaneamente",
  );
});

// ---------------------------------------------------------------------------
// 3. EMPRESAS EM CONVERSA ATIVA — card removido do Dashboard na reestruturação
//    dos cards de Empresas (2026-08-19): "Empresas em conversa ativa" e
//    "Empresas sem conversa ativa" (seção 4) deixaram de existir como KpiCard.
//    A view "conversa-ativa" continua ativa na listagem /empresas (aba do
//    ViewSelector, EMPRESAS_VIEWS) e isEmpresaEmConversaAtiva continua sendo a
//    régua da coluna "Situação" (classificarSituacaoEmpresa) — por isso a
//    função e a view NÃO foram removidas, só o card do Dashboard que apontava
//    para elas. Os testes abaixo continuam protegendo a paridade entre a
//    régua e a listagem, mesmo sem card ligado a ela.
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
// 4. EMPRESAS SEM CONVERSA ATIVA — card removido do Dashboard (ver nota da
//    seção 3 acima); view "sem-conversa-ativa" preservada na listagem.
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
  // Cards atuais da seção "Empresas" do Dashboard (src/routes/index.tsx) que
  // dependem de agregação de contatos — "Empresas não mapeadas" fica de fora
  // de propósito (filtro direto por `empresas.mapeada`, sem agregação).
  const viewsUsadasPelosCards = ["sem-abordagem", "sem-conexao"];
  for (const view of viewsUsadasPelosCards) {
    assert.ok(
      VIEWS_EMPRESA_COM_AGREGACAO.has(view),
      `card do Dashboard aponta para "${view}", ausente de VIEWS_EMPRESA_COM_AGREGACAO`,
    );
  }
});

// ---------------------------------------------------------------------------
// 8. Fonte de verdade: a página individual da Empresa (agruparContatosEmpresa)
//    nunca pode divergir de isEmpresaComAbordagemEmAndamento (Dashboard) —
//    mesma verificação da tarefa anterior, repetida aqui sobre o dataset
//    completo desta suíte para blindar contra regressão futura em qualquer
//    um dos dois lados.
//
//    "conversaAtiva"/isEmpresaEmConversaAtiva NÃO faz mais parte desta
//    parity (2026-08-20, a pedido explícito do usuário): o grupo da página da
//    Empresa foi renomeado para "emAgendamento" e RESTRINGIDO ao literal
//    exato "Em agendamento" — isEmpresaEmConversaAtiva continua com a régua
//    AMPLA (STATUS_CONVERSA_ATIVA) para o Dashboard/listagem, agora um
//    indicador deliberadamente independente (nunca precisou ser igual).
// ---------------------------------------------------------------------------

test("agruparContatosEmpresa (página da Empresa) e isEmpresaComAbordagemEmAndamento (Dashboard) nunca divergem, empresa por empresa", () => {
  const contatosPorEmpresa: Record<string, ContatoFixture[]> = {};
  CONTATOS.forEach((c) => {
    (contatosPorEmpresa[c.empresa_id] ??= []).push(c);
  });

  for (const empresa of EMPRESAS) {
    const contatosDaEmpresa = contatosPorEmpresa[empresa.id] ?? [];
    const grupos = agruparContatosEmpresa(contatosDaEmpresa);

    // abordadosAtivos = isContatoComunicacaoEmAndamento OU isConversaAtiva
    // (ver comentário em agruparContatosEmpresa, 2026-08-20) — literais
    // legados de conversaAtiva (ex.: "Reunião agendada") continuam trabalho
    // ATIVO na página da Empresa mesmo sem satisfazer isContatoComunicacaoEmAndamento
    // sozinho, então a paridade correta com o Dashboard soma os dois indicadores
    // independentes, nunca só isEmpresaComAbordagemEmAndamento isolado.
    assert.equal(
      grupos.abordadosAtivos.length > 0,
      isEmpresaComAbordagemEmAndamento(contatosDaEmpresa) ||
        isEmpresaEmConversaAtiva(contatosDaEmpresa),
      `empresa "${empresa.id}": card "Contatos já abordados — em andamento" da página da Empresa diverge de isEmpresaComAbordagemEmAndamento || isEmpresaEmConversaAtiva`,
    );
  }
});

test("isContatoComunicacaoEmAndamento e isEmAgendamento (por contato) são as MESMAS funções usadas dentro de agruparContatosEmpresa — sem duplicação de regra", () => {
  for (const contato of CONTATOS) {
    const grupos = agruparContatosEmpresa([contato]);
    const deveriaSerAbordagemAtiva = isContatoComunicacaoEmAndamento(contato.status);
    const deveriaSerEmAgendamento = isEmAgendamento(contato.status);
    if (deveriaSerEmAgendamento) {
      assert.equal(
        grupos.emAgendamento.length,
        1,
        `"${contato.status}" deveria estar em emAgendamento`,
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

// ---------------------------------------------------------------------------
// 9. EMPRESAS SEM CONEXÃO (2026-08-19) — card "Empresas sem conexão" (KpiCard,
//    src/routes/index.tsx) -> to="/empresas" search={{view:"sem-conexao"}}
//    Total: isEmpresaSemConexao. Resolvedor: resolverIdsPorViewAgregada.
//
//    Fixture isolada (não reaproveita EMPRESAS/CONTATOS acima) para incluir o
//    caso central desta métrica sem alterar as contagens já fixadas nos testes
//    das seções 1-8: um contato no status LITERAL "Conectado" (conectado, mas
//    sem nenhuma comunicação ativa enviada ainda) — prova de que "sem conexão"
//    e "sem abordagem" são réguas independentes (isContatoConectadoOuAbordado
//    NUNCA é o mesmo predicado de isComunicacaoAtivaEnviada).
// ---------------------------------------------------------------------------

const EMPRESAS_CONEXAO: EmpresaFixture[] = [
  { id: "c-sem-contatos", mapeada: true },
  { id: "c-nao-conectado", mapeada: false }, // convite enviado, sem aceite
  { id: "c-conectado-literal", mapeada: true }, // só "Conectado", sem abordagem
  { id: "c-conectado-avancou", mapeada: true }, // avançou p/ status pós-conexão
  { id: "c-multi", mapeada: false }, // vários contatos, status diferentes
  { id: "c-perdido", mapeada: false }, // "Perdido" — limitação já documentada
];

const CONTATOS_CONEXAO: ContatoFixture[] = [
  // c-sem-contatos: nenhuma linha

  { empresa_id: "c-nao-conectado", status: "Convite enviado" },

  { empresa_id: "c-conectado-literal", status: "Conectado" },

  { empresa_id: "c-conectado-avancou", status: "1º MENSAGEM ENVIADA" },

  { empresa_id: "c-multi", status: "Não abordado" },
  { empresa_id: "c-multi", status: "Convite enviado" },
  { empresa_id: "c-multi", status: "Conectado" },

  { empresa_id: "c-perdido", status: "Perdido" },
];

test("Dashboard.sem-conexao === listagem /empresas?view=sem-conexao (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(
    EMPRESAS_CONEXAO,
    CONTATOS_CONEXAO,
    isEmpresaSemConexao,
  );
  const totalListagemView = totalListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.equal(totalDashboard, totalListagemView);
  // c-nao-conectado, c-perdido — c-sem-contatos não entra (exige contatos
  // mapeados); c-conectado-literal/c-conectado-avancou/c-multi têm ao menos um
  // contato conectado.
  assert.equal(totalDashboard, 2);
});

test("empresa SEM NENHUM contato NUNCA entra em 'sem-conexao' (mesma correção de vacuidade de 'sem-abordagem')", () => {
  const ids = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(!ids.includes("c-sem-contatos"));
  assert.equal(isEmpresaSemConexao([]), false);
});

test("contato no status literal 'Conectado' já basta para a empresa NÃO entrar em 'sem-conexao', mesmo sem nenhuma comunicação ativa enviada", () => {
  const ids = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(!ids.includes("c-conectado-literal"));
  assert.equal(isEmpresaComConexao([{ status: "Conectado" }]), true);
});

test("contato que avançou de 'Conectado' para um status posterior (ex.: '1º MENSAGEM ENVIADA') continua contando como conectado — não presume o literal 'Conectado'", () => {
  const ids = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(!ids.includes("c-conectado-avancou"));
  assert.equal(isContatoConectadoOuAbordado("1º MENSAGEM ENVIADA"), true);
});

test("empresa com múltiplos contatos em status diferentes (não conectado + convite enviado + conectado) sai de 'sem-conexao' por um único contato conectado — some(), não soma ocorrências", () => {
  const ids = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(!ids.includes("c-multi"));
  assert.equal(ids.filter((id) => id === "c-multi").length, 0);
});

test("DOCUMENTADO: empresa cujo único contato está 'Perdido' entra em 'sem-conexao' — limitação já conhecida e deliberada (Perdido é alcançável de qualquer etapa, inclusive sem nunca ter conectado), não uma regressão desta métrica", () => {
  const ids = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(ids.includes("c-perdido"));
  assert.equal(isContatoConectadoOuAbordado("Perdido"), false);
});

test("'sem-conexao' e 'sem-abordagem' são réguas independentes: contato só 'Conectado' conta para 'sem-abordagem' mas não para 'sem-conexao'", () => {
  const semAbordagem = resolverIdsListagem("sem-abordagem", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  const semConexao = resolverIdsListagem("sem-conexao", EMPRESAS_CONEXAO, CONTATOS_CONEXAO);
  assert.ok(semAbordagem.includes("c-conectado-literal"));
  assert.ok(!semConexao.includes("c-conectado-literal"));
});

// ---------------------------------------------------------------------------
// 10. EMPRESAS SEM AGENDAMENTO (2026-08-22) — card "Empresas sem agendamento"
//    (KpiCard, src/routes/index.tsx) -> to="/empresas" search={{view:"sem-agendamento"}}
//    Total: isEmpresaSemAgendamento. Resolvedor: resolverIdsPorViewAgregada.
//
//    Régua ESTRITA (mesma de isEmAgendamento/STATUS_EM_AGENDAMENTO): só o
//    status literal "Em agendamento" — "Agendado"/"Em proposta" NÃO contam
//    como agendamento para este card (restrição de 2026-08-20, já testada em
//    situacao.test.ts).
// ---------------------------------------------------------------------------

const EMPRESAS_AGENDAMENTO: EmpresaFixture[] = [
  { id: "a-sem-contatos", mapeada: true },
  { id: "a-nao-agendado", mapeada: false }, // conectado, nenhum em agendamento
  { id: "a-em-agendamento", mapeada: true }, // 1 contato "Em agendamento"
  { id: "a-agendado-nao-conta", mapeada: true }, // só "Agendado" — régua estrita, não conta
  { id: "a-multi", mapeada: false }, // vários contatos, um deles "Em agendamento"
];

const CONTATOS_AGENDAMENTO: ContatoFixture[] = [
  // a-sem-contatos: nenhuma linha

  { empresa_id: "a-nao-agendado", status: "Conectado" },

  { empresa_id: "a-em-agendamento", status: "Em agendamento" },

  { empresa_id: "a-agendado-nao-conta", status: "Agendado" },

  { empresa_id: "a-multi", status: "Não abordado" },
  { empresa_id: "a-multi", status: "Em agendamento" },
];

test("Dashboard.sem-agendamento === listagem /empresas?view=sem-agendamento (paridade total)", () => {
  const totalDashboard = calcularTotalDashboard(
    EMPRESAS_AGENDAMENTO,
    CONTATOS_AGENDAMENTO,
    isEmpresaSemAgendamento,
  );
  const totalListagemView = totalListagem(
    "sem-agendamento",
    EMPRESAS_AGENDAMENTO,
    CONTATOS_AGENDAMENTO,
  );
  assert.equal(totalDashboard, totalListagemView);
  // a-nao-agendado, a-agendado-nao-conta — a-sem-contatos não entra (vacuamente
  // fora, mesma regra de sem-conexao/sem-abordagem); a-em-agendamento/a-multi
  // têm ao menos um contato "Em agendamento".
  assert.equal(totalDashboard, 2);
});

test("empresa SEM NENHUM contato NUNCA entra em 'sem-agendamento' (mesma correção de vacuidade das demais views 'sem-X')", () => {
  const ids = resolverIdsListagem("sem-agendamento", EMPRESAS_AGENDAMENTO, CONTATOS_AGENDAMENTO);
  assert.ok(!ids.includes("a-sem-contatos"));
  assert.equal(isEmpresaSemAgendamento([]), false);
});

test("'Agendado' (status posterior) NÃO basta para tirar a empresa de 'sem-agendamento' — régua estrita, só o literal 'Em agendamento' conta", () => {
  const ids = resolverIdsListagem("sem-agendamento", EMPRESAS_AGENDAMENTO, CONTATOS_AGENDAMENTO);
  assert.ok(ids.includes("a-agendado-nao-conta"));
  assert.equal(isEmAgendamento("Agendado"), false);
});

test("empresa com múltiplos contatos sai de 'sem-agendamento' por um único contato 'Em agendamento' — some(), não soma ocorrências", () => {
  const ids = resolverIdsListagem("sem-agendamento", EMPRESAS_AGENDAMENTO, CONTATOS_AGENDAMENTO);
  assert.ok(!ids.includes("a-multi"));
});
