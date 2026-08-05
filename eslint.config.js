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
    files: [
      "LinkedIn Scr Extension/scraper-core.js",
      "LinkedIn Scr Extension/simul8-filtro.js",
      "LinkedIn Scr Extension/regra-crm.js",
    ],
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
        scrGerarCsvLeads: "readonly",
        scrGerarCsvDescartes: "readonly",
        scrGerarTextoParaCopiar: "readonly",
        scrParsearKeywords: "readonly",
        // simul8-filtro.js (carregado antes de content.js/background.js)
        SIMUL8_TERMOS_PADRAO: "readonly",
        SIMUL8_VEREDITOS: "readonly",
        SIMUL8_MODOS_EXPORTACAO: "readonly",
        simul8Normalizar: "readonly",
        simul8AchatarTermos: "readonly",
        simul8ContemTermo: "readonly",
        simul8TermosEncontrados: "readonly",
        simul8CargoIndeterminado: "readonly",
        simul8ClassificarCargo: "readonly",
        simul8ClassificarLote: "readonly",
        simul8OrdenarPorVeredito: "readonly",
        simul8FiltrarParaExportacao: "readonly",
        simul8ExpressaoCombinada: "readonly",
        // semantica.js — motor de expansão semântica dos termos do filtro.
        SEM_GRUPOS: "readonly",
        SEM_PRESET_SIMUL8_GRUPOS: "readonly",
        semNormalizar: "readonly",
        semGrupoDoTermo: "readonly",
        semExpandirTermo: "readonly",
        semExpandirLista: "readonly",
        semListarGrupos: "readonly",
        semTermosPresetSimul8: "readonly",
        // regra-crm.js — espelho GERADO da régua do CRM (npm run
        // sync:extension-simul8), carregado antes de content.js/background.js.
        CRM_AREAS_OFICIAIS: "readonly",
        CRM_AREA_TERMOS: "readonly",
        CRM_SENIORIDADE_PRECEDENCIA: "readonly",
        CRM_DESCARTAR: "readonly",
        CRM_TECNICO: "readonly",
        CRM_SENIORIDADES_LIDERANCA: "readonly",
        CRM_PRESIDENTE: "readonly",
        CRM_VICE_PRESIDENTE_REGEX_FONTE: "readonly",
        crmNormalizarTextoProfissional: "readonly",
        crmInferirAreaPorCargo: "readonly",
        crmClassificarSenioridade: "readonly",
        crmClassificarPrioridade: "readonly",
        crmClassificarCargoCompleto: "readonly",
        crmEnriquecerLote: "readonly",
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
