// ---------------------------------------------------------------------------
// Simplificação da tabela de Empresas (2026-09-16, decisão de produto
// explícita do usuário) — PURA APRESENTAÇÃO, nenhuma regra nova:
//
//   1. A antiga coluna "Status" (empresas.status/STATUS_EMPRESA, valores como
//      "Não iniciada" — não agregava informação operacional útil) SAIU da
//      tabela: header, célula editável (InlineBadgeSelect), filtro
//      (fStatusList/search.status) e chip. `empresas.status` continua
//      existindo no banco e editável em EmpresaFormDialog/$id.tsx — só
//      deixou de ter coluna própria NESTA tabela (nenhum schema/dado tocado).
//   2. A coluna "Situação" (statusComercialEmpresa/situacaoContatosPorEmpresa,
//      situacao.ts) passou a se chamar visualmente "Status" — mesma
//      implementação, mesmo filtro (fStatusContatoList/
//      resolverIdsPorStatusContato), nenhuma regra nova.
//
// Este arquivo trava a AMARRAÇÃO estática (fonte de routes/empresas/index.tsx)
// — a semântica em si (isEmpresaSemConexao, resolverIdsPorStatusContato, etc.)
// já é testada em situacao.test.ts/dashboard-empresas-sem-conexao.test.ts e
// NÃO é reproduzida aqui.
//
// Rodar: npx tsx --test src/lib/crm/empresas-tabela-status-situacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = process.cwd();
const FONTE = fs.readFileSync(path.join(RAIZ, "src", "routes", "empresas", "index.tsx"), "utf8");

test("a antiga coluna 'Status' (empresas.status/STATUS_EMPRESA, 'Não iniciada') não existe mais na tabela — nem header, nem célula editável", () => {
  assert.doesNotMatch(
    FONTE,
    /InlineBadgeSelect\s*\n\s*value=\{e\.status\}/,
    "célula editável do antigo Status (e.status) não deveria mais existir",
  );
  assert.doesNotMatch(
    FONTE,
    /STATUS_EMPRESA\.map/,
    "STATUS_EMPRESA não deveria mais alimentar nenhum filtro/select desta tabela",
  );
  assert.doesNotMatch(
    FONTE,
    /Alterar status de/,
    "aria-label do antigo campo editável não deveria mais existir",
  );
});

test("existe exatamente UM header visível 'Status' na tabela (nunca dois, nunca 'Situação' residual)", () => {
  const ocorrenciasStatus = (FONTE.match(/label="Status"/g) ?? []).length;
  assert.equal(
    ocorrenciasStatus,
    1,
    `esperava exatamente 1 header label="Status", achou ${ocorrenciasStatus}`,
  );
  assert.doesNotMatch(
    FONTE,
    /label="Situação"/,
    "'Situação' não deveria mais aparecer como label de header",
  );
});

test("o novo header 'Status' é exatamente a implementação antes chamada de 'Situação' — mesmo filtro (fStatusContatoList/resolverIdsPorStatusContato/STATUS_ABORDAGEM_OFICIAIS), nenhuma regra nova", () => {
  const inicio = FONTE.indexOf('label="Status"');
  assert.notEqual(inicio, -1, 'header label="Status" não encontrado');
  const fimTag = FONTE.indexOf("</TableHead>", inicio);
  const bloco = FONTE.slice(inicio, fimTag);
  assert.match(bloco, /active=\{fStatusContatoList\.length > 0\}/);
  assert.match(bloco, /onClear=\{\(\) => setFiltro\(\{ statusContato: undefined \}\)\}/);
  assert.match(bloco, /values=\{fStatusContatoList\}/);
  assert.match(bloco, /options=\{STATUS_ABORDAGEM_OFICIAIS\.map/);
  assert.match(
    bloco,
    /onToggle=\{\(v\) => toggleFiltroLista\("statusContato", fStatusContatoList, v\)\}/,
  );
});

test("a célula do novo 'Status' continua derivada de situacaoContatosPorEmpresa/statusComercialEmpresa (situacao.ts) — nenhuma regra de status duplicada no componente da tabela", () => {
  assert.match(FONTE, /situacaoContatosPorEmpresa\[e\.id\] \?\? "sem_contatos"/);
  assert.match(FONTE, /statusComercialEmpresa\(contatosPorEmpresa\[e\.id\] \?\? \[\]\)/);
});

test("o filtro do antigo 'Status' (search.status/fStatusList/EmpresasSearch.status) foi removido por completo — nenhum controle órfão", () => {
  assert.doesNotMatch(FONTE, /\bfStatusList\b/, "fStatusList não deveria mais existir no arquivo");
  assert.doesNotMatch(
    FONTE,
    /status\?:\s*string;/,
    "EmpresasSearch.status não deveria mais existir",
  );
  assert.doesNotMatch(
    FONTE,
    /q\.in\("status", fStatusList\)/,
    "filtro server-side do antigo Status não deveria mais existir",
  );
});

test("as views que já filtravam empresas.status pelo switch(view) (em-mapeamento, abordagem-iniciada, em-relacionamento, oportunidade-aberta, cliente, sem-fit) NÃO foram afetadas — consumidor legítimo preservado", () => {
  for (const [view, statusEsperado] of [
    ["em-mapeamento", "Em mapeamento"],
    ["abordagem-iniciada", "Abordagem iniciada"],
    ["em-relacionamento", "Em relacionamento"],
    ["oportunidade-aberta", "Oportunidade aberta"],
    ["cliente", "Cliente"],
    ["sem-fit", "Sem fit"],
  ] as const) {
    const inicioCase = FONTE.indexOf(`case "${view}"`);
    assert.notEqual(
      inicioCase,
      -1,
      `case "${view}" não encontrado — view deveria continuar existindo`,
    );
    const bloco = FONTE.slice(inicioCase, inicioCase + 120);
    assert.match(
      bloco,
      new RegExp(`q\\.eq\\("status", "${statusEsperado}"\\)`),
      `case "${view}" deveria continuar filtrando empresas.status="${statusEsperado}"`,
    );
  }
});

test("colSpan dos estados de loading/erro/vazio foi ajustado para 10 (11 colunas - 1 removida), nenhuma largura residual", () => {
  assert.doesNotMatch(FONTE, /colSpan=\{11\}/, "colSpan antigo (11 colunas) não deveria sobrar");
  const ocorrencias = (FONTE.match(/colSpan=\{10\}/g) ?? []).length;
  assert.equal(
    ocorrencias,
    3,
    `esperava 3 TableCell com colSpan={10} (loading/erro/vazio), achou ${ocorrencias}`,
  );
});

test("a ordem final das colunas é Empresa, Segmento, País/UF, Prioridade, Status, Negócios, Mapeada, Responsável — preferência conceitual do pedido", () => {
  const ordemEsperada = [
    ">Empresa<",
    'label="Segmento"',
    ">País/UF<",
    'label="Prioridade"',
    'label="Status"',
    ">Negócios<",
    ">Mapeada<",
    'label="Responsável"',
  ];
  const posicoes = ordemEsperada.map((marcador) => {
    const pos = FONTE.indexOf(marcador);
    assert.notEqual(pos, -1, `marcador "${marcador}" não encontrado`);
    return pos;
  });
  for (let i = 1; i < posicoes.length; i++) {
    assert.ok(
      posicoes[i] > posicoes[i - 1],
      `"${ordemEsperada[i]}" deveria vir depois de "${ordemEsperada[i - 1]}" no header da tabela`,
    );
  }
});
