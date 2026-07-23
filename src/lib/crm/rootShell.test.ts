// ---------------------------------------------------------------------------
// Auditoria "Dashboard preso em skeleton/hydration mismatch" — testes de
// código-fonte (mesmo padrão de "LinkedIn Profile Extension/manifest.test.mjs": lê o
// arquivo real via fs e verifica propriedades estáticas, sem precisar de
// jsdom/testing-library, que este projeto não usa).
//
// Rodar: npx tsx --test src/lib/crm/rootShell.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootSource = readFileSync(path.join(__dirname, "../../routes/__root.tsx"), "utf8");
const dashboardSource = readFileSync(path.join(__dirname, "../../routes/index.tsx"), "utf8");

test("__root.tsx: RootShell não usa window/document/localStorage durante a renderização (nenhuma divergência de conteúdo real entre servidor e cliente)", () => {
  const match = rootSource.match(/function RootShell[\s\S]*?\n}/);
  assert.ok(match, "deveria encontrar a função RootShell");
  const corpo = match[0];
  assert.doesNotMatch(corpo, /\bwindow\.|\bdocument\.|\blocalStorage\b/);
});

test("__root.tsx: RootShell não usa Date.now()/Math.random()/new Date() (nenhum valor não-determinístico no HTML inicial)", () => {
  const match = rootSource.match(/function RootShell[\s\S]*?\n}/);
  assert.ok(match);
  assert.doesNotMatch(match[0], /Date\.now\(\)|Math\.random\(\)|new Date\(/);
});

test("__root.tsx: <html>/<head>/<body> usam suppressHydrationWarning — única divergência real é data-tsd-source (plugin de dev, nunca lido pela aplicação)", () => {
  const match = rootSource.match(/function RootShell[\s\S]*?\n}/);
  assert.ok(match);
  const corpo = match[0];
  assert.match(corpo, /<html[^>]*suppressHydrationWarning/);
  assert.match(corpo, /<head[^>]*suppressHydrationWarning/);
  assert.match(corpo, /<body[^>]*suppressHydrationWarning/);
});

test("__root.tsx: lang do <html> é um literal fixo ('pt-BR'), nunca calculado a partir de navigator/locale do navegador", () => {
  assert.match(rootSource, /<html lang="pt-BR"/);
});

test("__root.tsx: suppressHydrationWarning não está espalhado pelo resto da árvore (só nos 3 elementos JSX do shell SSR) — não é usado como solução genérica", () => {
  const match = rootSource.match(/function RootShell[\s\S]*?\n}/);
  assert.ok(match);
  const ocorrenciasNoJsx = (match[0].match(/\ssuppressHydrationWarning/g) || []).length;
  assert.equal(ocorrenciasNoJsx, 3, "deveria haver exatamente 3 atributos suppressHydrationWarning no JSX: html, head e body");
});

// ---------------------------------------------------------------------------
// Dashboard — as 2 tabelas novas (histórico de transições / próxima ação por
// empresa, ver migrations 20260712160000/20260712170000) são OPCIONAIS e
// nunca podem bloquear o carregamento do Dashboard, que não depende delas.
// ---------------------------------------------------------------------------

test("Dashboard (routes/index.tsx) nunca consulta historico_transicoes_status nem proxima_acao_empresa — tabelas novas não podem bloqueá-lo", () => {
  assert.doesNotMatch(dashboardSource, /historico_transicoes_status/);
  assert.doesNotMatch(dashboardSource, /proxima_acao_empresa/);
});

test("useDashboardData: 5 consultas INDEPENDENTES (useQuery), nunca Promise.all/useQueries combinando-as (uma falha não pode derrubar as outras)", () => {
  const match = dashboardSource.match(/function useDashboardData\(\)[\s\S]*?\n}/);
  assert.ok(match, "deveria encontrar a função useDashboardData");
  const corpo = match[0];
  const ocorrenciasUseQuery = (corpo.match(/useQuery\(/g) || []).length;
  assert.equal(ocorrenciasUseQuery, 5, "deveria haver exatamente 5 chamadas useQuery independentes");
  assert.doesNotMatch(corpo, /Promise\.all/);
  assert.doesNotMatch(corpo, /useQueries\(/);
});

test("Dashboard: nenhuma query usa 'enabled' condicionado a algo que nunca se torna true (todas as 5 disparam incondicionalmente no mount)", () => {
  const match = dashboardSource.match(/function useDashboardData\(\)[\s\S]*?\n}/);
  assert.ok(match);
  assert.doesNotMatch(match[0], /enabled:/);
});

test("Dashboard: banner de erro oferece 'Tentar novamente' (retry visível, nunca só uma mensagem sem saída)", () => {
  assert.match(dashboardSource, /Tentar novamente/);
  assert.match(dashboardSource, /tentarNovamente/);
});

test("Dashboard: erro de cada consulta é logado no Console em DEV (nunca esconde a causa técnica)", () => {
  const ocorrencias = (dashboardSource.match(/console\.error\("\[Dashboard\]/g) || []).length;
  assert.equal(ocorrencias, 5, "deveria haver 1 console.error por consulta (empresas/contatos/tarefas/oportunidades/negocios)");
});
