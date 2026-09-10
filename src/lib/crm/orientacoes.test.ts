// ---------------------------------------------------------------------------
// "Configurações" virou "Orientações" (2026-09-10) e depois foi reduzida a
// só quatro macroáreas (2026-09-10, 2ª rodada): Processo Comercial,
// Cadências, Dados/Classificações, Ferramentas de Apoio — Visão Geral,
// Segurança e Acesso, Contatos e Empresas e Administração saíram da página.
// A rota `/administracao` (destino temporário do CRUD de Responsáveis/Tags)
// foi removida do produto por pedido explícito (mesmo dia) — essa edição não
// tem mais tela nenhuma. Estes testes travam, por inspeção de código-fonte
// (mesma técnica de `taxonomiaCanonica.test.ts`), que a mudança é só de
// nomenclatura/organização/UX e que nenhuma regra comercial foi reescrita à
// mão dentro da tela — ela continua consumindo `src/lib/crm/constants.ts`,
// `situacao.ts` e `atividades.ts`.
//
// Rodar: npx tsx --test src/lib/crm/orientacoes.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const raiz = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(raiz, ...p), "utf8");

function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const sidebar = ler("src", "components", "AppSidebar.tsx");
const pagina = semComentarios(ler("src", "routes", "configuracoes.tsx"));

test("Orientações aparece no menu, no lugar do antigo rótulo 'Configurações'", () => {
  assert.match(sidebar, /tooltip="Orientações"/);
  assert.match(sidebar, /<span>Orientações<\/span>/);
  assert.doesNotMatch(sidebar, /tooltip="Configurações"/);
  assert.doesNotMatch(sidebar, /<span>Configurações<\/span>/);
});

test("PageHeader da tela usa o título 'Orientações'", () => {
  assert.match(pagina, /title="Orientações"/);
});

test("nenhum texto visível da tela ainda chama a página de 'Configurações'", () => {
  assert.doesNotMatch(pagina, />Configurações</);
  assert.doesNotMatch(pagina, /title="Configurações"/);
});

test("a página contém somente as quatro macroáreas autorizadas", () => {
  for (const titulo of [
    "Processo comercial",
    "Cadências",
    "Dados e classificações",
    "Ferramentas de apoio",
  ]) {
    assert.ok(pagina.includes(`titulo="${titulo}"`), `área obrigatória ausente: ${titulo}`);
  }
});

test("Visão Geral, Segurança e Acesso, Contatos e Empresas e Administração saíram da página", () => {
  for (const termo of [
    "Visão geral",
    "Segurança e acesso",
    "Contatos e empresas",
    "Contato sem empresa",
    "Empresa não encontrada",
    'titulo="Administração"',
    "Responsáveis comerciais",
    "Acesso e proteção",
  ]) {
    assert.ok(!pagina.includes(termo), `"${termo}" precisava ter sido removido da página`);
  }
});

test("a página não usa mais navegação por abas (virou página contínua, sem estado de seção)", () => {
  assert.doesNotMatch(pagina, /from "@\/components\/ui\/tabs"/);
});

test("o funil de Contatos usa a lista oficial de status, nunca uma lista redigitada", () => {
  assert.match(pagina, /from "@\/lib\/crm\/situacao"/);
  assert.ok(pagina.includes("STATUS_ABORDAGEM_OFICIAIS"));
});

test("Oportunidades e Negócios aparecem em blocos separados, cada um lendo sua própria constante", () => {
  const blocoOportunidades = pagina.match(/etapas=\{\[\.\.\.ETAPAS_FUNIL\]\}/);
  const blocoNegocios = pagina.match(/etapas=\{\[\.\.\.STATUS_NEGOCIO\]\}/);
  assert.ok(blocoOportunidades, "Oportunidades precisa ler ETAPAS_FUNIL, não uma lista própria");
  assert.ok(blocoNegocios, "Negócios precisa ler STATUS_NEGOCIO, não uma lista própria");
  assert.notEqual(
    blocoOportunidades![0],
    blocoNegocios![0],
    "Oportunidades e Negócios não podem compartilhar a mesma fonte de etapas",
  );
});

test("a tabela de cadências lê os prazos reais de atividades.ts, nunca números fixos redigitados", () => {
  assert.match(pagina, /from "@\/lib\/crm\/atividades"/);
  for (const constante of [
    "DIAS_1A_VERIFICACAO_ACEITE",
    "DIAS_2A_VERIFICACAO_ACEITE",
    "DIAS_CADENCIA_PRIMEIRA_MENSAGEM",
    "DIAS_CADENCIA_AGENDAMENTO",
  ]) {
    assert.ok(
      pagina.includes(constante),
      `CADENCIAS precisa usar ${constante}, não um número solto`,
    );
  }
});

test("'Revisar duplicados' aponta para a rota real existente", () => {
  assert.ok(fs.existsSync(path.join(raiz, "src", "routes", "duplicados.tsx")));
  assert.match(pagina, /to:\s*"\/duplicados"/);
});

test("a tela de Ferramentas de Apoio nunca expõe nome de componente técnico ao usuário", () => {
  for (const termo of [
    "linkedin-worker",
    "Supabase",
    "service_role",
    "Native Messaging",
    "Playwright",
    "RLS",
  ]) {
    assert.ok(
      !pagina.includes(termo),
      `"${termo}" é detalhe de implementação e não pode aparecer na tela de Orientações`,
    );
  }
});

test("elementos interativos-chave têm rótulo/estado acessível", () => {
  assert.ok(pagina.includes("aria-pressed={selecionada"));
  assert.ok(pagina.includes("aria-labelledby="));
});

test("o CRUD administrativo (Responsáveis e Tags) saiu de Orientações e não tem mais tela nenhuma", () => {
  assert.doesNotMatch(pagina, /from\("responsaveis"\)/);
  assert.doesNotMatch(pagina, /from\("config_listas"\)/);
});

test("/administracao foi removida — nem arquivo de rota, nem link no menu lateral", () => {
  assert.ok(
    !fs.existsSync(path.join(raiz, "src", "routes", "administracao.tsx")),
    "administracao.tsx precisava ter sido removido junto com a página",
  );
  assert.doesNotMatch(sidebar, /to="\/administracao"/);
  assert.doesNotMatch(sidebar, /<span>Administração<\/span>/);
});
