import { readFileSync } from "node:fs";
import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

/**
 * Globais publicados por `LinkedIn Profile Extension/linkedin-utils.js`,
 * DERIVADOS do próprio arquivo (auditoria técnica, 2026-09-10).
 *
 * ACHADO: `background.js`/`content.js` consomem esses globais (script
 * clássico, sem bundler — o manifest carrega linkedin-utils.js antes deles), e
 * o ESLint só não acusa `no-undef` se cada nome estiver declarado aqui. A
 * lista era mantida À MÃO e tinha drifted: dos 140 nomes que o arquivo
 * publica, 117 não estavam declarados — 38 deles realmente consumidos, ou
 * seja 38 erros `no-undef` que impediam `npm run lint` de passar. Toda função
 * nova (ou todo bloco novo gerado por `sync:extension-*`) reabria o mesmo
 * buraco.
 *
 * Derivar do arquivo elimina a classe de problema: o config passa a
 * acompanhar a fonte automaticamente. Se o regex deixar algum nome de fora, o
 * resultado é um `no-undef` (falha ruidosa, nunca um falso "ok").
 */
function globaisDeLinkedinUtils() {
  const fonte = readFileSync(
    new URL("./LinkedIn Profile Extension/linkedin-utils.js", import.meta.url),
    "utf8",
  );
  const nomes = new Set();
  // Só declarações de TOPO (âncora no início da linha, coluna 0) — é
  // exatamente o que vira global num script clássico; nada aninhado em função.
  for (const m of fonte.matchAll(/^(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)/gm)) {
    nomes.add(m[1]);
  }
  return Object.fromEntries([...nomes].sort().map((n) => [n, "readonly"]));
}

export default tseslint.config(
  // `extensions/archive/` foi removida na auditoria de higiene de 2026-09-05:
  // era código congelado sem consumidor, preservado no histórico do Git. A
  // análise comparativa das três extensões (incluindo os 10 bugs a não
  // reintroduzir) continua em `docs/archive/extensoes-linkedin-pre-unificacao.md`.
  // Saídas de build e diretórios de ferramenta — o ESLint NÃO lê `.gitignore`,
  // então cada um precisa estar aqui explicitamente (é por isso que `.output`
  // e `.wrangler`, também gitignorados, já estavam listados).
  //
  // `.vercel` acrescentado na auditoria técnica de 2026-09-10: o diretório é
  // a saída do build da Vercel (310 arquivos `.mjs` de vendor bundlado/
  // minificado, 8,1 MB) e estava sendo LINTADO. Efeito medido num `eslint .`
  // local: 84.953 erros (quase todos `prettier/prettier` em código de
  // terceiros) afogando os erros reais de primeira mão, e ~40 min de
  // execução. Como `.vercel/` é gitignorado, um checkout limpo de CI nunca
  // teve o problema — ele só aparece para quem já rodou build/deploy local,
  // o que fazia o gate ser inutilizável justamente na máquina de quem
  // desenvolve. `.claude` é tooling do editor (scripts `.cjs` de skills),
  // nunca código da aplicação.
  {
    ignores: ["dist", ".output", ".vinxi", ".tanstack", ".wrangler", ".vercel", ".claude"],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ["**/*.{ts,tsx}"],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
      "react-refresh": reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "server-only",
              message:
                "TanStack Start does not use the Next.js `server-only` package. Rename the module to `*.server.ts` or mark it with `@tanstack/react-start/server-only`.",
            },
          ],
        },
      ],
      "react-refresh/only-export-components": ["warn", { allowConstantExport: true }],
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    // Extensão Chrome (MV3): scripts clássicos sem bundler, sem import/export
    // (content.js/background.js carregam linkedin-utils.js via <script>/
    // importScripts — ver comentário no topo de linkedin-utils.js). Cobertura
    // de lint própria, fora do bloco TanStack acima (que só olha **/*.{ts,tsx}).
    extends: [js.configs.recommended],
    files: ["LinkedIn Profile Extension/**/*.js"],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: "script",
      globals: { ...globals.browser, ...globals.webextensions, ...globals.serviceworker },
    },
    rules: {
      "no-unused-vars": ["warn", { args: "none" }],
    },
  },
  {
    // Extensão de scraping (MV3): também script clássico sem bundler.
    extends: [js.configs.recommended],
    files: ["LinkedIn Scr Extension/**/*.js"],
    languageOptions: {
      ecmaVersion: 2021,
      sourceType: "script",
      globals: {
        ...globals.browser,
        ...globals.webextensions,
        ...globals.serviceworker,
        // scraper-core.js exporta via module.exports quando `module` existe,
        // só para os testes em node — não é bundler.
        module: "readonly",
      },
    },
    rules: { "no-unused-vars": ["warn", { args: "none" }] },
  },
  {
    // scraper-core.js DEFINE os globais `scr*` consumidos por content.js e
    // background.js — por definição nada aqui tem uso "local". Os nomes NÃO
    // podem ser declarados como globals para este arquivo, senão cada definição
    // vira `no-redeclare` (mesma divisão usada para linkedin-utils.js).
    files: ["LinkedIn Scr Extension/scraper-core.js"],
    rules: { "no-unused-vars": "off" },
  },
  {
    // Consumidores dos globais definidos em scraper-core.js (carregado antes
    // deles via manifest/importScripts) — declarados aqui só para o ESLint não
    // acusar no-undef; nenhum deles é importado/exportado.
    files: ["LinkedIn Scr Extension/content.js", "LinkedIn Scr Extension/background.js"],
    languageOptions: {
      globals: {
        scrNormalizar: "readonly",
        scrLimpar: "readonly",
        scrRemoverGrauConexao: "readonly",
        scrCanonizarUrlPerfil: "readonly",
        scrSlugOpaco: "readonly",
        scrEscolherCargo: "readonly",
        scrEncontrarCartao: "readonly",
        scrLinhasDoCartao: "readonly",
        scrAvaliarPerfil: "readonly",
        scrExtrairPerfis: "readonly",
        scrDedupePorSlug: "readonly",
        scrUrlPessoasDaEmpresa: "readonly",
        scrUrlPessoasComKeyword: "readonly",
        scrUrlTemKeyword: "readonly",
        scrNomeEmpresaDaUrl: "readonly",
        scrNomeEmpresaDoTitulo: "readonly",
        scrNomeEmpresaDaPagina: "readonly",
        scrNovaProvaFimDeLista: "readonly",
        scrAvaliarProvaFimDeLista: "readonly",
        scrSlugEmpresaDaUrl: "readonly",
        scrMesmaEmpresa: "readonly",
        scrAcharListaDePessoas: "readonly",
        scrContarPerfisEm: "readonly",
        scrContarCartoesProntos: "readonly",
        scrNomeDoCartao: "readonly",
        scrCargoDoCartao: "readonly",
        scrPareceNaoSerNome: "readonly",
        scrValidarPagina: "readonly",
        scrGerarTextoLeads: "readonly",
        scrGerarTextoDescartes: "readonly",
        scrParsearKeywords: "readonly",
      },
    },
  },
  {
    // linkedin-utils.js só declara globais consumidos por background.js/content.js
    // (ver bloco acima) — nunca vai ter uso "local" nesse arquivo por definição.
    files: ["LinkedIn Profile Extension/linkedin-utils.js"],
    rules: { "no-unused-vars": "off" },
  },
  {
    // background.js e content.js consomem funções/constantes globais definidas em
    // linkedin-utils.js (carregado antes deles, sem módulos) — declaradas aqui só
    // para o ESLint não acusar no-undef; nenhuma delas deve ser importada/exportada.
    //
    // A lista é DERIVADA do próprio linkedin-utils.js (ver
    // `globaisDeLinkedinUtils` no topo): mantida à mão, ela ficava defasada a
    // cada função/bloco gerado novo — eram 38 `no-undef` acumulados quando esta
    // auditoria começou.
    files: ["LinkedIn Profile Extension/background.js", "LinkedIn Profile Extension/content.js"],
    languageOptions: {
      globals: globaisDeLinkedinUtils(),
    },
  },
  eslintPluginPrettier,
);
