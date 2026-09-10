// ---------------------------------------------------------------------------
// "Configurações" virou "Orientações" (2026-09-10): a tela deixou de ser
// administração/config e passou a ensinar como operar o CRM. Estes testes
// travam, por inspeção de código-fonte (mesma técnica de
// `taxonomiaCanonica.test.ts`), que a mudança é só de nomenclatura/UX e que
// nenhuma regra comercial foi reescrita à mão dentro da tela — ela continua
// consumindo `src/lib/crm/constants.ts`, `situacao.ts` e `atividades.ts`.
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
  // Aceita "Configurações" só se NÃO for rótulo de tela (ex.: nenhuma ocorrência esperada aqui).
  assert.doesNotMatch(pagina, />Configurações</);
  assert.doesNotMatch(pagina, /title="Configurações"/);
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

test("atalhos administrativos apontam para rotas reais existentes no repositório", () => {
  for (const rota of [
    ["src", "routes", "importar.tsx"],
    ["src", "routes", "duplicados.tsx"],
    ["src", "routes", "indicadores-comerciais.tsx"],
  ]) {
    assert.ok(fs.existsSync(path.join(raiz, ...rota)), `rota ausente: ${rota.join("/")}`);
  }
  assert.match(pagina, /to="\/importar"/);
  assert.match(pagina, /to="\/duplicados"/);
  assert.match(pagina, /to="\/indicadores-comerciais"/);
});

test("a tela de Integrações nunca expõe nome de componente técnico ao usuário", () => {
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

test("CRUD administrativo (Responsáveis e Tags) continua operando sobre as tabelas reais", () => {
  assert.match(pagina, /from\("responsaveis"\)/);
  assert.match(pagina, /from\("config_listas"\)/);
});

test("elementos interativos-chave têm rótulo acessível", () => {
  assert.ok(pagina.includes("aria-label={`Remover"));
  assert.ok(pagina.includes("aria-pressed={selecionada"));
});
