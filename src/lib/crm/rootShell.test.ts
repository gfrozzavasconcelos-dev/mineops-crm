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

/**
 * Fonte SEM comentários. Vários testes deste arquivo afirmam "X não aparece no
 * código" — e X quase sempre aparece no COMENTÁRIO que explica por que ele foi
 * removido. Comparar contra o código puro evita que documentar uma decisão
 * quebre o teste que a protege (achado da auditoria de saneamento, 2026-09-04).
 */
function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
}

const rootCodigo = semComentarios(rootSource);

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

// INVERTIDO na auditoria de saneamento (2026-09-04). Até aqui o teste exigia
// `suppressHydrationWarning` em <html>/<head>/<body>, porque o
// componentTagger/devtools do wrapper Lovable carimbava `data-tsd-source` com
// valores diferentes no servidor e no cliente. Esses plugins não existem mais
// (vite.config.ts passou a ser explícito e não instala instrumentação em modo
// nenhum), então a causa sumiu — e manter a supressão passaria a ESCONDER um
// mismatch real. O teste agora trava o oposto: nenhuma supressão no shell SSR.
test("__root.tsx: RootShell NÃO usa suppressHydrationWarning — sem o plugin de dev que carimbava data-tsd-source, não existe divergência legítima a suprimir", () => {
  const match = rootSource.match(/function RootShell[\s\S]*?\n}/);
  assert.ok(match);
  assert.doesNotMatch(match[0], /suppressHydrationWarning/);
});

test("__root.tsx: lang do <html> é um literal fixo ('pt-BR'), nunca calculado a partir de navigator/locale do navegador", () => {
  assert.match(rootSource, /<html lang="pt-BR"/);
});

test("__root.tsx: suppressHydrationWarning não é usado em NENHUM ponto do arquivo — nunca como solução genérica para um mismatch real", () => {
  assert.doesNotMatch(rootCodigo, /suppressHydrationWarning/);
});

// Guarda anti-reintrodução: o CRM não pode voltar a depender de nada do
// Lovable em runtime (auditoria de saneamento, 2026-09-04 — `reportLovableError`
// enviava todo erro de boundary para `window.__lovableEvents`, um sink do
// Lovable Cloud que nunca esteve confirmado no ambiente real de produção).
test("__root.tsx: nenhuma referência ao Lovable em runtime (sem reportLovableError/__lovableEvents)", () => {
  assert.doesNotMatch(rootCodigo, /reportLovableError|__lovableEvents|lovable-error-reporting/);
});

// ---------------------------------------------------------------------------
// Dashboard — `proxima_acao_empresa` (migration 20260712170000) continua sem
// nenhum consumidor real no Dashboard, então continua proibida aqui. Já
// `historico_transicoes_status` passou a ter um consumo real e DELIBERADO
// desde 2026-08-22 ("Convites enviados"/"Perdidos após agendamento" — estoque
// acumulado, mesma régua de Indicadores Comerciais). Uma primeira versão
// escopava a consulta só aos contatos "encerrados" para evitar buscar a
// tabela inteira — mas isso já divergia em 1 do card canônico (status
// intermediários sem cobertura em ESTAGIOS_GARANTIDOS, ex.: "Não aceitou",
// também precisam do histórico real). Conferido ao vivo: a tabela inteira
// cabe numa única página de 1000 linhas (nunca as "dezenas de milhares"
// temidas quando a tabela era nova) — buscar por completo, como Indicadores
// Comerciais já faz, é seguro e nunca diverge do card canônico.
// ---------------------------------------------------------------------------

test("Dashboard (routes/index.tsx) nunca consulta proxima_acao_empresa — tabela sem consumidor real não pode bloqueá-lo", () => {
  assert.doesNotMatch(dashboardSource, /proxima_acao_empresa/);
});

test("Dashboard: a consulta a historico_transicoes_status busca a tabela por completo (fetchAllRows, sem .in/.eq de escopo) — nunca uma segunda régua que possa divergir do card canônico de Indicadores Comerciais", () => {
  const idx = dashboardSource.indexOf("historico_transicoes_status");
  assert.ok(idx >= 0, "deveria encontrar a consulta a historico_transicoes_status");
  const janela = dashboardSource.slice(idx, idx + 200);
  assert.doesNotMatch(janela, /\.in\(|\.eq\(/);
});

test("useDashboardData: 2 consultas INDEPENDENTES (useQuery), nunca Promise.all/useQueries combinando-as (uma falha não pode derrubar a outra)", () => {
  // Reduzido de 5 para 2 na agregação server-side (2026-08-26, fecha o P1
  // "Dashboard carrega tabelas inteiras e agrega no cliente"): contatosQ (só
  // id+status, para Convites/Perdidos) e agregadosQ (1 RPC combinando o resto
  // — empresas/tarefas/oportunidades/negocios/maioria de contatos, que antes
  // eram 4 fetchAllRows próprios). historicoQ continua existindo, mas fora
  // desta função (dentro do componente Dashboard).
  const match = dashboardSource.match(/function useDashboardData\(\)[\s\S]*?\n}/);
  assert.ok(match, "deveria encontrar a função useDashboardData");
  const corpo = match[0];
  const ocorrenciasUseQuery = (corpo.match(/useQuery\(/g) || []).length;
  assert.equal(
    ocorrenciasUseQuery,
    2,
    "deveria haver exatamente 2 chamadas useQuery independentes (contatosQ, agregadosQ)",
  );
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
  // Reduzido de 5 para 2 na agregação server-side (2026-08-26) — 1 log por
  // consulta que realmente existe hoje (contatosQ, agregadosQ).
  const ocorrencias = (dashboardSource.match(/console\.error\("\[Dashboard\]/g) || []).length;
  assert.equal(ocorrencias, 2, "deveria haver 1 console.error por consulta (contatos, agregados)");
});
