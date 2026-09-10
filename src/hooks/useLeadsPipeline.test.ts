// ---------------------------------------------------------------------------
// Guarda estrutural — fechamento server-side de /leads (auditoria de
// 2026-08-28, segunda rodada). A rodada anterior corrigiu o teto de 1000
// linhas trocando `await q` por `fetchAllRows`, mas isso ainda baixava a
// população inteira (ou a etapa inteira, para ordenar por Prioridade/
// Empresa) para o navegador — não escala. Esta rodada elimina
// `fetchAllRows` de resumo/atenção/ordenação por completo: só sobra em
// `useLeadsCardExtras`, um lote pequeno e EXPLICITAMENTE limitado a
// `.in("contato_id", ids)` dos cards já carregados na tela (informação de
// exibição, nunca cálculo global — ver comentário na própria função).
//
// Mesmo padrão de historico-integridade.test.ts: amarração ESTÁTICA (lê o
// código-fonte real), não um teste de comportamento via mock de rede.
//
// Rodar: npx tsx --test --experimental-test-module-mocks src/hooks/useLeadsPipeline.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const fonte = fs.readFileSync(path.join(ROOT, "src/hooks/useLeadsPipeline.ts"), "utf8");

function corpoDaFuncao(nomeExport: string): string {
  const inicio = fonte.indexOf(`export function ${nomeExport}`);
  assert.ok(inicio >= 0, `${nomeExport} precisa existir em useLeadsPipeline.ts`);
  const proximoExport = fonte.indexOf("\nexport ", inicio + 10);
  return fonte.slice(inicio, proximoExport === -1 ? undefined : proximoExport);
}

test('useLeadsResumoData: nunca usa fetchAllRows nem baixa linhas de contato — só count:"exact",head:true (causa-raiz da 2ª auditoria: fetchAllRows do resumo corrigia o teto de 1000, mas ainda escalava linearmente com a base)', () => {
  const corpo = corpoDaFuncao("useLeadsResumoData");
  assert.doesNotMatch(
    corpo,
    /fetchAllRows/,
    'resumo/total/percentuais/Atenção necessária agora são count:"exact",head:true — nunca mais um download da população, nem em lotes',
  );
});

test("contarContatosLeads (motor das contagens do resumo): usa head:true — nenhuma linha real de `contatos` é transferida para calcular um número", () => {
  const inicio = fonte.indexOf("async function contarContatosLeads");
  assert.ok(inicio >= 0, "contarContatosLeads precisa existir");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.match(corpo, /head:\s*true/, "count sem head:true ainda transferiria linhas");
  assert.match(corpo, /count:\s*"exact"/);
});

test("fetchColunaPorPrioridade (paginação por bucket): a contagem por bucket usa head:true (zero linhas) e a busca de linhas usa .range() real — nunca a etapa inteira de uma vez", () => {
  const inicio = fonte.indexOf("async function fetchColunaPorPrioridade");
  assert.ok(inicio >= 0, "fetchColunaPorPrioridade precisa existir");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio + 10));
  assert.doesNotMatch(corpo, /fetchAllRows/, "bucket de prioridade nunca busca a etapa inteira");
  assert.match(corpo, /head:\s*true/, "contagem por bucket precisa ser count-only");
  assert.match(corpo, /\.range\(/, "a busca real por bucket precisa paginar com .range()");
});

test('configColunaLead (regime ORDER BY real — cargo/prazo): usa count:"exact" + .range() — nunca .select() sem paginação nem fetchAllRows', () => {
  const inicio = fonte.indexOf("function configColunaLead");
  assert.ok(inicio >= 0);
  const fimAprox = fonte.indexOf("\nexport type ColunaLeadState", inicio);
  const corpo = fonte.slice(inicio, fimAprox === -1 ? undefined : fimAprox);
  assert.match(corpo, /count:\s*"exact"/, "total de cada coluna precisa vir de um COUNT(*) real");
  assert.match(corpo, /\.range\(/, "cada card carregado precisa vir de .range()");
  assert.doesNotMatch(corpo, /fetchAllRows/, "nenhum regime de coluna busca a etapa inteira");
});

test("aplicarFiltrosLeads é a ÚNICA função de filtro compartilhado usada tanto por contarContatosLeads (resumo) quanto por configColunaLead/fetchColunaPorPrioridade (colunas) — nunca duas réguas divergentes (requisito: mesma população em total/resumo/colunas)", () => {
  const corpoContar = fonte.slice(
    fonte.indexOf("async function contarContatosLeads"),
    fonte.indexOf("\n}\n", fonte.indexOf("async function contarContatosLeads")),
  );
  const corpoColuna = fonte.slice(
    fonte.indexOf("function configColunaLead"),
    fonte.indexOf("\nexport type ColunaLeadState"),
  );
  const corpoBucket = fonte.slice(
    fonte.indexOf("async function fetchColunaPorPrioridade"),
    fonte.indexOf("\n}\n", fonte.indexOf("async function fetchColunaPorPrioridade") + 10),
  );
  assert.match(corpoContar, /aplicarFiltrosLeads\(/);
  assert.match(corpoColuna, /aplicarFiltrosLeads\(/);
  assert.match(corpoBucket, /aplicarFiltrosLeads\(/);
});

test("aplicarFiltroCategoriaAtencao (Atenção necessária clicada) é aplicada tanto em contarContatosLeads (para os números da barra) quanto nas duas rotas de coluna — nunca uma lista de ids computada em memória", () => {
  const corpoContar = fonte.slice(
    fonte.indexOf("async function contarContatosLeads"),
    fonte.indexOf("\n}\n", fonte.indexOf("async function contarContatosLeads")),
  );
  const corpoColuna = fonte.slice(
    fonte.indexOf("function configColunaLead"),
    fonte.indexOf("\nexport type ColunaLeadState"),
  );
  const corpoBucket = fonte.slice(
    fonte.indexOf("async function fetchColunaPorPrioridade"),
    fonte.indexOf("\n}\n", fonte.indexOf("async function fetchColunaPorPrioridade") + 10),
  );
  assert.match(corpoContar, /aplicarFiltroCategoriaAtencao\(/);
  assert.match(corpoColuna, /aplicarFiltroCategoriaAtencao\(/);
  assert.match(corpoBucket, /aplicarFiltroCategoriaAtencao\(/);
});

test("as duas rotas de coluna (ORDER BY real e bucket de prioridade) incluem `ordenacao` na queryKey — trocar o critério nunca reaproveita cache de uma ordenação incompatível", () => {
  const inicio = fonte.indexOf("function configColunaLead");
  const fim = fonte.indexOf("\nexport type ColunaLeadState", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  const queryKeyMatch = corpo.match(/const queryKey = \[([\s\S]*?)\] as const;/);
  assert.ok(
    queryKeyMatch,
    "configColunaLead precisa montar UMA queryKey só, reaproveitada pelas 2 rotas",
  );
  assert.match(queryKeyMatch![1], /\bordenacao\b/);
});

test("useMoverStatusLead (otimista de DnD): casa por UMA família só de queryKey (['leads','coluna',status]) — nunca uma segunda família (a rodada anterior tinha 'coluna-etapa-inteira' só por causa do fetch de etapa inteira, que não existe mais)", () => {
  const inicio = fonte.indexOf("export function useMoverStatusLead");
  assert.ok(inicio >= 0, "useMoverStatusLead precisa existir");
  const corpo = fonte.slice(inicio, fonte.indexOf("\nexport ", inicio + 10));
  assert.doesNotMatch(
    corpo,
    /coluna-etapa-inteira/,
    "essa família de queryKey não existe mais nesta arquitetura — se reaparecer aqui sem existir em configColunaLead, é uma referência morta ou uma regressão para o fetch de etapa inteira",
  );
  assert.match(corpo, /"leads",\s*"coluna",\s*contato\.status/);
  assert.match(corpo, /"leads",\s*"coluna",\s*statusNovo/);
});

test("useLeadsCardExtras: interações e histórico continuam usando fetchAllRows — e nenhuma CHAMADA real (fetchAllRows<...>(...)) existe fora dessa função (menções em comentário/import não contam; só chamada de fato)", () => {
  const inicio = fonte.indexOf("export function useLeadsCardExtras");
  assert.ok(inicio >= 0, "useLeadsCardExtras precisa existir");
  const fim = fonte.indexOf("\n// ---", inicio);
  const corpo = fonte.slice(inicio, fim);
  const chamadasAqui = [...corpo.matchAll(/fetchAllRows</g)].length;
  assert.ok(chamadasAqui >= 2, "esperava fetchAllRows nas DUAS consultas (interações e histórico)");

  const fora = fonte.slice(0, inicio) + fonte.slice(fim);
  assert.doesNotMatch(
    fora,
    /fetchAllRows</,
    "uma CHAMADA real de fetchAllRows fora de useLeadsCardExtras seria uma regressão para download de população/etapa inteira",
  );
});

// ---------------------------------------------------------------------------
// leads.tsx (UI) — a ordem devolvida pelo hook precisa ser a ordem exibida,
// sem um sort() client-side por cima simulando globalidade (achado real da
// 1ª auditoria, proibido explicitamente na 2ª). E o clique numa categoria de
// Atenção necessária precisa passar a categoria adiante (nunca computar/
// carregar uma lista de ids no componente).
// ---------------------------------------------------------------------------

const fonteLeadsTsx = fs.readFileSync(path.join(ROOT, "src/routes/leads.tsx"), "utf8");

test("KanbanColumn (leads.tsx) nunca reordena coluna.linhas client-side — renderiza a ordem que já veio do servidor", () => {
  const inicio = fonteLeadsTsx.indexOf("function KanbanColumn");
  assert.ok(inicio >= 0, "KanbanColumn precisa existir em leads.tsx");
  const fim = fonteLeadsTsx.indexOf("\nfunction LeadCard", inicio);
  const corpo = fonteLeadsTsx.slice(inicio, fim === -1 ? undefined : fim);
  assert.doesNotMatch(
    corpo,
    /\.sort\(/,
    "um sort() aqui reordenaria só a página carregada, simulando uma ordenação global que não existe — exatamente o bug caçado por esta auditoria",
  );
  assert.match(corpo, /coluna\.linhas\.map\(/, "precisa renderizar coluna.linhas diretamente");
});

test("useColunasLeads (leads.tsx) é chamado com a categoria de Atenção selecionada diretamente — nunca uma lista de ids pré-computada (a categoria virou filtro real no servidor, não existe mais lista de ids no cliente)", () => {
  const inicio = fonteLeadsTsx.indexOf("const colunas = useColunasLeads(");
  assert.ok(inicio >= 0, "chamada a useColunasLeads precisa existir em leads.tsx");
  const corpo = fonteLeadsTsx.slice(inicio, fonteLeadsTsx.indexOf(");", inicio));
  assert.match(corpo, /atencaoSelecionada/);
  assert.doesNotMatch(
    corpo,
    /idsRestritos/,
    "idsRestritos pertence à arquitetura anterior (lista de ids computada sobre a população baixada) — não existe mais",
  );
});

// ---------------------------------------------------------------------------
// RPC leads_contagem_por_status_prioridade — auditoria de performance
// transversal (2026-09-04). Substitui, quando elegível, as ~45 chamadas HEAD
// de fetchColunaPorPrioridade (5 buckets × 9 colunas) por 1 única chamada
// agregada. Mesma convenção estática do resto do arquivo (lê o código-fonte
// real) — a paridade numérica RPC×HEAD foi validada à parte, contra o banco
// vivo (ver relatório da tarefa), não aqui.
// ---------------------------------------------------------------------------

test("elegivelAgregacaoPrioridade: false quando há categoria de Atenção necessária selecionada — nunca duplicada em SQL", () => {
  const inicio = fonte.indexOf("function elegivelAgregacaoPrioridade");
  assert.ok(inicio >= 0, "elegivelAgregacaoPrioridade precisa existir");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.match(corpo, /if\s*\(categoriaAtencao\)\s*return false/);
});

test("elegivelAgregacaoPrioridade: false quando filtro de servicos_produtos está ativo (schema disponível) — regra comercial não-trivial demais para duplicar em SQL", () => {
  const inicio = fonte.indexOf("function elegivelAgregacaoPrioridade");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.match(corpo, /SERVICOS_PRODUTOS_DISPONIVEL\s*&&\s*filtros\.produtos\.length\s*>\s*0/);
});

test("elegivelAgregacaoPrioridade: fora dos dois casos acima, elegível (true) — sem terceira condição escondida", () => {
  const inicio = fonte.indexOf("function elegivelAgregacaoPrioridade");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.match(corpo, /return true;\s*$/);
});

test("useColunasLeads: a RPC agregada só é elegível quando ordenacao === 'prioridade' — nas outras ordenações (cargo/prazo, já ORDER BY real) nunca dispara a RPC", () => {
  const inicio = fonte.indexOf("export function useColunasLeads");
  const fim = fonte.indexOf("\n// ---", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(
    corpo,
    // `\s+` em vez de espaço literal: o Prettier quebra esta atribuição em
    // duas linhas (a normalização de formatação de 2026-09-10 passou de 100
    // colunas aqui). O teste verifica a REGRA — "só agrega quando a ordenação
    // é prioridade" —, nunca em quantas linhas ela está escrita.
    /const usaAgregacao =\s+ordenacao === "prioridade" && elegivelAgregacaoPrioridade\(/,
  );
});

test("useColunasLeads: a query da RPC agregada usa `enabled: usaAgregacao` — fora do fast-path, useQuery nunca dispara a chamada de rede (mesmo padrão de useEmpresasParaRevisao/fast-path de Contatos)", () => {
  const inicio = fonte.indexOf("export function useColunasLeads");
  const fim = fonte.indexOf("\n// ---", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(corpo, /const agregacaoQuery = useQuery\(\{[\s\S]*?enabled:\s*usaAgregacao/);
});

test("useColunasLeads: enquanto a RPC ainda não respondeu (agregacaoPendente), a coluna de prioridade fica desabilitada — nunca cai no fallback de 5 HEAD counts por uma corrida entre as duas queries", () => {
  const inicio = fonte.indexOf("export function useColunasLeads");
  const fim = fonte.indexOf("\n// ---", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(
    corpo,
    /agregacaoPendente\s*=\s*usaAgregacao\s*&&\s*agregacaoQuery\.data\s*===\s*undefined/,
  );
  assert.match(
    corpo,
    /usaAgregacao\s*&&\s*agregacaoPendente/,
    "configColunaLead precisa receber o gate agregacaoPendente",
  );
});

test("configColunaLead: quando ordenacao === 'prioridade', `enabled` depende de `!agregacaoPendente` — a coluna espera a RPC, nunca dispara os dois caminhos (RPC + 5 HEAD counts) ao mesmo tempo", () => {
  const inicio = fonte.indexOf("function configColunaLead");
  const fim = fonte.indexOf("\nexport type ColunaLeadState", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(corpo, /enabled:\s*!agregacaoPendente/);
});

test("fetchColunaPorPrioridade: quando `contagemAgregada` (resultado da RPC) está presente, os 5 counts do bucket vêm do Map — nenhuma chamada HEAD extra é feita para essa coluna", () => {
  const inicio = fonte.indexOf("async function fetchColunaPorPrioridade");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio + 10));
  assert.match(
    corpo,
    /const counts = contagemAgregada\s*\n\s*\?\s*PRIORIDADE_BUCKETS\.map\(\(val\) => contagemAgregada\.get\(chaveContagemAgregada\(status, val\)\) \?\? 0\)/,
  );
});

test("fetchContagemAgregadaLeads: chama supabase.rpc('leads_contagem_por_status_prioridade', ...) exatamente 1 vez por invocação, nunca uma chamada por coluna", () => {
  const inicio = fonte.indexOf("async function fetchContagemAgregadaLeads");
  assert.ok(inicio >= 0, "fetchContagemAgregadaLeads precisa existir");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio + 10));
  const chamadas = [...corpo.matchAll(/supabase\.rpc\(/g)].length;
  assert.equal(
    chamadas,
    1,
    "fetchContagemAgregadaLeads precisa fazer exatamente 1 chamada RPC — é isso que elimina as ~45 HEAD counts",
  );
  assert.match(corpo, /"leads_contagem_por_status_prioridade"/);
});

test("fetchContagemAgregadaLeads: propaga os 7 parâmetros da RPC (status, busca, empresa_ids_busca, responsável, empresa, área, senioridade) — mesmos filtros de aplicarFiltrosLeads, sem terceiro filtro comercial escondido", () => {
  const inicio = fonte.indexOf("async function fetchContagemAgregadaLeads");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio + 10));
  for (const param of [
    "p_status_list",
    "p_busca_pattern",
    "p_empresa_ids_busca",
    "p_responsavel_ids",
    "p_empresa_ids",
    "p_areas",
    "p_senioridades",
  ]) {
    assert.match(corpo, new RegExp(param), `RPC precisa receber ${param}`);
  }
});

test("fetchContagemAgregadaLeads: erro da RPC é relançado (throw), nunca engolido — react-query trata como isError, mesmo padrão de contarContatosLeads/configColunaLead", () => {
  const inicio = fonte.indexOf("async function fetchContagemAgregadaLeads");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio + 10));
  assert.match(corpo, /if\s*\(error\)\s*throw error;/);
});

test("chaveContagemAgregada: usa ':::' como separador (nunca espaço) — vários status oficiais já têm espaço no nome ('Não conectado', 'Convite enviado'), que colidiria com um separador mais simples; prioridade null vira string vazia, nunca 'null' literal", () => {
  const inicio = fonte.indexOf("function chaveContagemAgregada");
  const corpo = fonte.slice(inicio, fonte.indexOf("\n}\n", inicio));
  assert.match(corpo, /`\$\{status\}:::\$\{prioridade\s*\?\?\s*""\}`/);
});
