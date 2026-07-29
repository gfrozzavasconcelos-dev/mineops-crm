import js from "@eslint/js";
import eslintPluginPrettier from "eslint-plugin-prettier/recommended";
import globals from "globals";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import tseslint from "typescript-eslint";

export default tseslint.config(
  // `extensions/archive/` guarda as extensões de scraping pré-unificação, só
  // para preservação e consulta durante o merge — código congelado, com bugs
  // conhecidos e documentados em `extensions/archive/README.md`. Não é produto
  // ativo e não deve ser corrigido no lugar; lintar só geraria ruído.
  { ignores: ["dist", ".output", ".vinxi", "extensions/archive"] },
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
    // linkedin-utils.js só declara globais consumidos por background.js/content.js
    // (ver bloco acima) — nunca vai ter uso "local" nesse arquivo por definição.
    files: ["LinkedIn Profile Extension/linkedin-utils.js"],
    rules: { "no-unused-vars": "off" },
  },
  {
    // background.js e content.js consomem funções/constantes globais definidas em
    // linkedin-utils.js (carregado antes deles, sem módulos) — declaradas aqui só
    // para o ESLint não acusar no-undef; nenhuma delas deve ser importada/exportada.
    files: ["LinkedIn Profile Extension/background.js", "LinkedIn Profile Extension/content.js"],
    languageOptions: {
      globals: {
        normalizeLinkedinUrl: "readonly",
        extrairSlugLinkedin: "readonly",
        extrairAncoraAsciiSlug: "readonly",
        normalizeNomeChaveExt: "readonly",
        normalizeEmpresaChaveExt: "readonly",
        nomesMuitoDiferentesExt: "readonly",
        STATUS_OFICIAIS: "readonly",
        STATUS_COM_CADENCIA_AUTOMATICA: "readonly",
        isStatusOficial: "readonly",
        normalizarStatusParaExibicao: "readonly",
        calcularProximoFollowupPorStatus: "readonly",
        aplicarRegraFollowupPorStatus: "readonly",
        statusIndicaAbordagem: "readonly",
        hojeISO: "readonly",
        somarDias: "readonly",
        PRIORIDADE_OFICIAIS: "readonly",
        isPrioridadeOficial: "readonly",
        getRotuloReagendarCadencia: "readonly",
        MOTIVOS_PERDA: "readonly",
        MOTIVO_PERDA_LABEL: "readonly",
        AREAS_OFICIAIS: "readonly",
        isAreaOficial: "readonly",
        sugerirAreaPorCargo: "readonly",
      },
    },
  },
  eslintPluginPrettier,
);
