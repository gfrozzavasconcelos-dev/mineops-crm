// ---------------------------------------------------------------------------
// "Empresas sem conexão" (card do Dashboard + view "sem-conexao" da listagem
// de Empresas) — REESCRITO em 2026-09-16 (decisão de produto explícita do
// usuário, que substitui a versão de 2026-09-15 testada aqui antes).
//
// A versão de 2026-09-15 já tinha corrigido o BUG REAL da RPC
// `dashboard_kpis_agregados` (contava só o STATUS ATUAL — um contato que já
// esteve "Conectado" e depois foi "Perdido" contava como "nunca conectado"),
// mas calculava tudo inline em routes/index.tsx, sem função de domínio
// reutilizável, e sem destino de clique filtrado (a view "sem-conexao" da
// listagem de Empresas não existia). Esta tarefa:
//
//   1. Centraliza a régua em situacao.ts: `isEmpresaSemConexao` (fonte
//      canônica confirmada — `isContatoConectadoOuAbordado`, já usada em todo
//      o domínio para "status atual pressupõe conexão") + um booleano de
//      evidência histórica que o CHAMADOR calcula (nunca esta função —
//      evita import circular com indicadores.ts).
//   2. Reintroduz a view "sem-conexao" da listagem de Empresas (views.ts),
//      resolvida com a MESMA função — contador (Dashboard) e drill-down
//      (listagem) nunca divergem, por construção.
//
// Os cenários de "conexão é fato persistente, não só estado atual" (contato
// que conectou e depois foi perdido) estão testados a fundo em
// situacao.test.ts (isEmpresaSemConexao/resolverIdsEmpresasSemConexao) — este
// arquivo cobre a AMARRAÇÃO: que o Dashboard e a listagem de Empresas
// realmente chamam essas funções, com os mesmos dados, e que o número nunca
// mais vem da RPC.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-empresas-sem-conexao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  isEmpresaSemConexao,
  resolverIdsEmpresasSemConexao,
  isContatoConectadoOuAbordado,
} from "./situacao.ts";
import { agruparHistoricoPorContato, filtrarContatosQueAlcancaramEtapa } from "./indicadores.ts";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// ---------------------------------------------------------------------------
// 1. Reprodução do bug original (contraste fórmula ingênua vs. corrigida) —
//    agora em termos da API final (isEmpresaSemConexao).
// ---------------------------------------------------------------------------

test("BUG original: empresa cujo único contato conectou e depois foi perdido — status atual sozinho conta errado como 'sem conexão', isEmpresaSemConexao (com evidência histórica) não conta", () => {
  const contatosDaEmpresa = [{ status: "Perdido" }];
  const semEvidenciaHistorica = !contatosDaEmpresa.some((c) =>
    isContatoConectadoOuAbordado(c.status),
  );
  assert.equal(semEvidenciaHistorica, true, "status atual sozinho — este é o bug relatado");
  assert.equal(
    isEmpresaSemConexao(contatosDaEmpresa, true),
    false,
    "a empresa JÁ conectou — a evidência histórica (calculada pelo chamador) prova isso",
  );
});

test("empresa cujo único contato NUNCA conectou e foi perdido continua 'sem conexão' (nenhuma regressão da regra correta)", () => {
  assert.equal(isEmpresaSemConexao([{ status: "Perdido" }], false), true);
});

// ---------------------------------------------------------------------------
// 2. AMARRAÇÃO ESTÁTICA — Dashboard usa isEmpresaSemConexao/
//    resolverIdsEmpresasSemConexao (nunca a RPC), e a listagem de Empresas
//    usa a MESMA função para a view "sem-conexao".
// ---------------------------------------------------------------------------

test("routes/index.tsx: o card 'Empresas sem conexão' usa empresasSemConexao (resolverIdsEmpresasSemConexao, situacao.ts), nunca agregados?.empresas_sem_conexao (RPC)", () => {
  const fonte = ler("src", "routes", "index.tsx");
  const inicio = fonte.indexOf('label="Empresas sem conexão"');
  assert.notEqual(inicio, -1, 'card "Empresas sem conexão" não encontrado');
  const fimTag = fonte.indexOf("/>", inicio);
  const bloco = fonte.slice(inicio, fimTag);
  assert.match(bloco, /value=\{empresasSemConexao\}/);
  assert.doesNotMatch(
    bloco,
    /agregados\?\.empresas_sem_conexao/,
    "voltar a usar o valor da RPC reintroduziria o bug (só status atual, sem histórico)",
  );
});

test("routes/index.tsx: o clique do card 'Empresas sem conexão' filtra a listagem de Empresas (search view=sem-conexao) — decisão de 2026-09-16 que revoga o 'sem search' de 2026-09-12", () => {
  const fonte = ler("src", "routes", "index.tsx");
  const inicio = fonte.indexOf('label="Empresas sem conexão"');
  const fimTag = fonte.indexOf("/>", inicio);
  const bloco = fonte.slice(inicio, fimTag);
  assert.match(bloco, /search=\{\{\s*view:\s*"sem-conexao"\s*\}\}/);
});

test("routes/index.tsx: empresasSemConexao é o TAMANHO de resolverIdsEmpresasSemConexao — nunca um contador paralelo (paridade contador/drill-down por construção)", () => {
  const fonte = ler("src", "routes", "index.tsx");
  assert.match(
    fonte,
    /const empresasSemConexao = useMemo\(\s*\(\)\s*=>\s*\n?\s*resolverIdsEmpresasSemConexao\(contatosPorEmpresa, empresaIdsComEvidenciaHistoricaDeConexao\)\s*\n?\s*\.length/,
  );
});

test("routes/empresas/index.tsx: a view 'sem-conexao' resolve os ids via resolverIdsEmpresasSemConexao (situacao.ts) — MESMA função do Dashboard, nunca uma segunda regra", () => {
  const fonte = ler("src", "routes", "empresas", "index.tsx");
  assert.match(
    fonte,
    /import\s*\{[^}]*resolverIdsEmpresasSemConexao[^}]*\}\s*from\s*"@\/lib\/crm\/situacao"/,
  );
  assert.match(fonte, /view === "sem-conexao"/);
  assert.match(
    fonte,
    /resolverIdsEmpresasSemConexao\(\s*\n?\s*contatosPorEmpresa,\s*\n?\s*empresaIdsComEvidenciaHistoricaDeConexao,?\s*\n?\s*\)/,
  );
});

test("routes/empresas/index.tsx: o filtro server-side da view 'sem-conexao' usa exatamente os ids resolvidos (q.in('id', idsPorEstadoAtualEmpresa)) — nenhuma outra query decide essa população", () => {
  const fonte = ler("src", "routes", "empresas", "index.tsx");
  const inicioCase = fonte.indexOf('case "sem-conexao"');
  assert.notEqual(inicioCase, -1, 'case "sem-conexao" não encontrado no switch(view)');
  const bloco = fonte.slice(inicioCase, inicioCase + 400);
  assert.match(bloco, /q\.in\("id", idsPorEstadoAtualEmpresa as string\[\]\)/);
});

test("routes/empresas/index.tsx: a opção 'Não conectado' do filtro 'Status' (antiga 'Situação', renomeada em 2026-09-16) passa a MESMA evidência histórica (empresaIdsComEvidenciaHistoricaDeConexao) para resolverIdsPorStatusContato — invariante card === filtro depende disso, não só da função pura", () => {
  const fonte = ler("src", "routes", "empresas", "index.tsx");
  assert.match(
    fonte,
    /statusContatoIncluiNaoConectado\s*=\s*fStatusContatoList\.includes\("Não conectado"\)/,
  );
  assert.match(
    fonte,
    /resolverIdsPorStatusContato\(\s*\n?\s*fStatusContatoList,\s*\n?\s*contatosPorEmpresa,\s*\n?\s*empresaIdsComEvidenciaHistoricaDeConexao\s*\?\?\s*undefined,?\s*\n?\s*\)/,
  );
  // A busca de evidência histórica (perdidos + histórico) tem que disparar
  // também quando "Não conectado" está selecionado, não só na view "sem-conexao"
  // — senão o filtro usaria o default vazio (só estado atual) e divergiria do card.
  assert.match(
    fonte,
    /precisaEvidenciaHistoricaDeConexao\s*=\s*\n?\s*view === "sem-conexao" \|\| statusContatoIncluiNaoConectado/,
  );
});

// ---------------------------------------------------------------------------
// 3. PARIDADE contador/drill-down — mesma população calculada pelas duas
//    telas a partir da MESMA função, com dados equivalentes.
// ---------------------------------------------------------------------------

test("paridade: o número do card === o tamanho da lista de ids que a listagem de Empresas mostraria, para a mesma população de contatos", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-conectada": [{ status: "Conectado" }],
    "e-perdida-com-evidencia": [{ status: "Perdido" }],
    "e-perdida-sem-evidencia": [{ status: "Perdido" }],
    "e-nunca-conectou": [{ status: "Não conectado" }],
  };
  const idsComEvidenciaHistorica = new Set(["e-perdida-com-evidencia"]);
  const idsDrillDown = resolverIdsEmpresasSemConexao(contatosPorEmpresa, idsComEvidenciaHistorica);
  const contadorCard = idsDrillDown.length;
  assert.equal(contadorCard, 2);
  assert.deepEqual(new Set(idsDrillDown), new Set(["e-perdida-sem-evidencia", "e-nunca-conectou"]));
  // Nenhuma empresa de fora da população aparece, nenhuma contabilizada some.
  for (const id of idsDrillDown) assert.ok(id in contatosPorEmpresa);
  assert.ok(!idsDrillDown.includes("e-conectada"));
  assert.ok(!idsDrillDown.includes("e-perdida-com-evidencia"));
});

test("integração indicadores.ts: filtrarContatosQueAlcancaramEtapa(perdidos, sequencias, 'Conectado') é a técnica real usada para calcular a evidência histórica que isEmpresaSemConexao recebe — reproduzida aqui com dado real de histórico", () => {
  const historico = [
    {
      contato_id: "c1",
      status_anterior: "Convite enviado",
      status_novo: "Conectado",
      data_transicao: "2026-08-01",
      origem_alteracao: "teste",
    },
    {
      contato_id: "c1",
      status_anterior: "Conectado",
      status_novo: "Perdido",
      data_transicao: "2026-08-10",
      origem_alteracao: "teste",
    },
    // c2 nunca conectou antes de perder.
    {
      contato_id: "c2",
      status_anterior: "Não conectado",
      status_novo: "Convite enviado",
      data_transicao: "2026-08-01",
      origem_alteracao: "teste",
    },
    {
      contato_id: "c2",
      status_anterior: "Convite enviado",
      status_novo: "Perdido",
      data_transicao: "2026-08-05",
      origem_alteracao: "teste",
    },
  ] as Parameters<typeof agruparHistoricoPorContato>[0];
  const perdidos = [
    { id: "c1", status: "Perdido", empresa_id: "e1" },
    { id: "c2", status: "Perdido", empresa_id: "e2" },
  ];
  const statusAtualReal = new Map(perdidos.map((c) => [c.id, c.status]));
  const sequencias = new Map(
    agruparHistoricoPorContato(historico, statusAtualReal).map((s) => [s.contatoId, s]),
  );
  const idsContatoConectaram = new Set(
    filtrarContatosQueAlcancaramEtapa(perdidos, sequencias, "Conectado")
      .filter((item) => item.comprovado)
      .map((item) => item.contato.id),
  );
  const empresaIdsComEvidencia = new Set<string>();
  for (const c of perdidos) {
    if (c.empresa_id && idsContatoConectaram.has(c.id)) empresaIdsComEvidencia.add(c.empresa_id);
  }
  assert.deepEqual(empresaIdsComEvidencia, new Set(["e1"]));
  assert.equal(
    isEmpresaSemConexao([{ status: "Perdido" }], empresaIdsComEvidencia.has("e1")),
    false,
  );
  assert.equal(
    isEmpresaSemConexao([{ status: "Perdido" }], empresaIdsComEvidencia.has("e2")),
    true,
  );
});
