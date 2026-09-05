// ---------------------------------------------------------------------------
// Integridade de navegação: cards/métricas clicáveis do Dashboard e de
// Indicadores Comerciais precisam cair EXATAMENTE na view/aba/etapa que
// prometem — nunca num destino genérico ou inexistente (achado real desta
// auditoria, 2026-09-04):
//
// 1. "Novas conexões"/barra "Conectado" do funil linkavam para
//    `/estagio-funil?etapa=Conectado`, mas essa rota NUNCA reconheceu a
//    etapa "Conectado" (só tinha CONFIG_POR_ETAPA para Em nutrição/Em
//    agendamento/Em proposta/Perdido) — o clique caía direto em
//    "Link incompleto.". `/prospeccao-aceites` já era o drill-down correto
//    e mais completo (cobre literais legados que /estagio-funil não
//    conhece), só não estava sendo usado por esses dois pontos.
// 2. O card "Negócios" do Dashboard linkava com `view: "valor-em-aberto"`,
//    um valor que NUNCA existiu em NEGOCIO_VIEWS (negocios.ts) — o filtro
//    era descartado silenciosamente (isNegocioView -> undefined) e o clique
//    sempre caía em "Todos", nunca nos negócios ativos que o card promete.
// 3. O card "Verificações sem aceite" do Dashboard linkava para
//    `/atividades-atrasadas` sem nenhuma forma de indicar a aba — o
//    `useState` local da página sempre defaultava para "Atividades
//    atrasadas" (categoria mutuamente exclusiva, ver verificacoesAceite.ts),
//    então o clique NUNCA mostrava o que o card promete.
//
// Este arquivo não reimplementa nenhuma regra de negócio: lê o código-fonte
// real das telas e falha se um desses três links regredir, ou se a mesma
// classe de erro (etapa/view/aba inexistente) aparecer de novo.
//
// Rodar: npx tsx --test src/lib/crm/navegacao-cards-destino.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { NEGOCIO_VIEWS } from "./negocios";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// Extrai o bloco de um <KpiCard label="X" ...> até o próximo "/>" que fecha o
// componente — mais robusto que um tamanho de janela fixo em caracteres.
function blocoDoCard(fonte: string, label: string): string {
  const inicio = fonte.indexOf(`label="${label}"`);
  assert.ok(inicio >= 0, `Card com label="${label}" não encontrado`);
  const fim = fonte.indexOf("/>", inicio);
  assert.ok(fim >= 0, `Fechamento do card "${label}" não encontrado`);
  return fonte.slice(inicio, fim);
}

test("card 'Negócios' do Dashboard nunca mais usa o view inexistente 'valor-em-aberto'", () => {
  const indexFonte = ler("src", "routes", "index.tsx");
  const bloco = blocoDoCard(indexFonte, "Negócios");
  assert.doesNotMatch(bloco, /view:\s*"valor-em-aberto"/);
});

test("card 'Negócios' do Dashboard linka para uma view REALMENTE existente em NEGOCIO_VIEWS", () => {
  const indexFonte = ler("src", "routes", "index.tsx");
  const bloco = blocoDoCard(indexFonte, "Negócios");
  const match = bloco.match(/view:\s*"([^"]+)"/);
  assert.ok(match, "card 'Negócios' deveria linkar com um search={{ view: ... }}");
  const viewUsada = match![1];
  const viewsValidas = new Set(NEGOCIO_VIEWS.map((v) => v.key));
  assert.ok(
    viewsValidas.has(viewUsada as never),
    `view "${viewUsada}" usada pelo card não existe em NEGOCIO_VIEWS (${[...viewsValidas].join(", ")})`,
  );
});

test("card 'Verificações sem aceite' do Dashboard abre direto na aba 'verificacoes' de /atividades-atrasadas", () => {
  const indexFonte = ler("src", "routes", "index.tsx");
  const bloco = blocoDoCard(indexFonte, "Verificações sem aceite");
  assert.match(bloco, /to="\/atividades-atrasadas"/);
  assert.match(bloco, /aba:\s*"verificacoes"/);
});

test("/atividades-atrasadas lê a aba ativa da URL, não de um useState local sem valor inicial", () => {
  // Guarda de regressão: um useState local sem inicializar a partir da URL
  // faz qualquer link com `?aba=verificacoes` cair sempre na aba default,
  // mesmo que o destino em si soubesse renderizar a aba certa.
  const rotaFonte = ler("src", "routes", "atividades-atrasadas.tsx");
  assert.match(rotaFonte, /Route\.useSearch\(\)/);
  assert.doesNotMatch(rotaFonte, /useState<"atrasadas"\s*\|\s*"verificacoes">\("atrasadas"\)/);
});

test("'Novas conexões' (Resumo Executivo) e a barra 'Conectado' do funil nunca linkam para /estagio-funil", () => {
  // /estagio-funil nunca reconheceu (nem precisa reconhecer) a etapa
  // "Conectado" — /prospeccao-aceites é o drill-down dedicado e mais
  // completo. Growth futuro do funil não deve reintroduzir esse link quebrado.
  const fonte = ler("src", "routes", "indicadores-comerciais.tsx");
  const semEspacos = fonte.replace(/\s+/g, " ");
  assert.doesNotMatch(
    semEspacos,
    /to="\/estagio-funil" search=\{\{ etapa: "Conectado"/,
    "nenhum link estático deve mandar etapa=Conectado para /estagio-funil",
  );
});

test("estagio-funil.tsx nunca aceita as etapas 'Convite enviado'/'Conectado' (têm rota dedicada própria)", () => {
  // Documenta a decisão arquitetural: se alguém adicionar essas etapas de
  // volta ao CONFIG_POR_ETAPA achando que "conserta" um link quebrado, na
  // verdade estaria duplicando /prospeccao-convites e /prospeccao-aceites
  // (que cobrem literais legados que este arquivo não conhece).
  const fonte = ler("src", "routes", "estagio-funil.tsx");
  const configMatch = fonte.match(/CONFIG_POR_ETAPA[\s\S]*?=\s*\{([\s\S]*?)\n\};/);
  assert.ok(configMatch, "CONFIG_POR_ETAPA não encontrado em estagio-funil.tsx");
  assert.doesNotMatch(configMatch![1], /"Convite enviado":/);
  assert.doesNotMatch(configMatch![1], /^\s*Conectado:/m);
});
