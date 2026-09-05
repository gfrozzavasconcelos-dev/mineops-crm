// ---------------------------------------------------------------------------
// Configuração Vite do MineOps CRM — explícita e própria.
//
// Até 2026-09-04 este arquivo importava `defineConfig` de
// `@lovable.dev/vite-tanstack-config`, um wrapper que montava a lista de
// plugins por conta própria e, entre outras coisas, injetava em TODO
// `npm run dev`:
//   - `componentTagger` (lovable-tagger), que envolve cada elemento JSX com um
//     `ref` NOVO a cada render para o editor visual do Lovable. Efeito
//     colateral medido: anula `React.memo` em todo componente memoizado (o
//     comparador raso vê `ref` mudar sempre) — era a causa principal da
//     lentidão de desenvolvimento em /contatos;
//   - `@tanstack/devtools-vite` com `injectSource: true`, que carimba
//     `data-tsd-source` em cada elemento (divergência servidor×cliente que
//     obrigava `suppressHydrationWarning` no shell SSR);
//   - dois plugins que faziam patch no código-fonte do
//     `@tanstack/start-server-core` para reenviar erros ao editor via WS;
//   - `awaitWriteFinish: { stabilityThreshold: 1000 }` no watcher, atrasando
//     todo HMR em 1s.
// Nenhum deles era desligável pela superfície de config do wrapper.
//
// O que o wrapper fazia e REALMENTE precisamos está replicado abaixo,
// explicitamente: tailwindcss, alias `@`, tanstackStart, nitro (só na build),
// plugin-react, dedupe de React/Query e pré-bundle das dependências de
// cliente. Tudo o mais era instrumentação de plataforma e saiu.
// ---------------------------------------------------------------------------
import { fileURLToPath } from "node:url";
import { defineConfig, type PluginOption } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import { nitro } from "nitro/vite";

const src = fileURLToPath(new URL("./src", import.meta.url));

// `process.env.VERCEL` é definida automaticamente pela Vercel durante o
// build — nunca precisa ser configurada manualmente. Sem isso, o preset
// padrão (Cloudflare Workers) seria usado também na Vercel, gerando uma saída
// que a Vercel não sabe servir. Não afeta dev local nem o build para
// Cloudflare (permanecem no preset padrão).
const isVercelBuild = Boolean(process.env.VERCEL);

// URL pública do projeto Supabase (já embutida no bundle via VITE_SUPABASE_URL —
// não é segredo). Usada só para compor a CSP abaixo.
const SUPABASE_ORIGIN = "https://biwzcyeziuggvnsvyyks.supabase.co";
const SUPABASE_WS_ORIGIN = "wss://biwzcyeziuggvnsvyyks.supabase.co";

// CSP dividida em duas políticas (achado da auditoria de segurança de
// 2026-08-28, confirmado ao vivo servindo o SSR real e inspecionando o HTML
// retornado): o próprio TanStack Start injeta um
// `<script class="$tsr" id="$tsr-stream-barrier">` inline no `<body>` de
// TODA página SSR, com o estado de hidratação do router — sem nonce, sem
// hash, gerado pelo framework, não pelo código deste projeto. Isso significa
// que QUALQUER `script-src`/`default-src` sem 'unsafe-inline' quebra a
// hidratação em toda página, sempre. Em vez de deixar a CSP inteira em
// Report-Only por causa de uma única diretiva, ela foi partida em duas:
//
// 1) CSP_ENFORCING (header `Content-Security-Policy`, bloqueia de verdade):
//    só as diretivas que NÃO dependem de script/hidratação — derivadas do
//    uso real confirmado no código (nunca genéricas):
//    - object-src 'none' — nenhum <object>/<embed>/<applet> existe no app.
//    - base-uri 'self' — nenhum <base> é necessário; trava document.baseURI.
//    - frame-ancestors 'none' — reforça X-Frame-Options: DENY já existente
//      (CSP é a forma moderna/mais flexível do mesmo controle).
//    - form-action 'self' — os 3 <form> do app (login.tsx, esqueci-senha.tsx,
//      redefinir-senha.tsx) já são 100% via onSubmit/JS, nenhum usa
//      action/method nativo — 'self' não muda nada hoje e barra um form
//      hijacking futuro que tentasse submeter para fora do domínio.
//    - img-src, font-src, style-src, connect-src — derivadas do uso real:
//      TODA fonte do app é self-hospedada via @fontsource (Inter no app,
//      Montserrat no /login — a Montserrat vinha do Google Fonts até
//      2026-09-04 e foi internalizada justamente para não precisar reabrir
//      fonts.googleapis.com/fonts.gstatic.com aqui); nenhum <img> aponta para
//      host externo; Supabase é o único destino de connect-src real.
//    Deliberadamente SEM `default-src`/`script-src`: omitir os dois deixa
//    execução de script sem restrição de CSP por enquanto (mesmo estado de
//    hoje, sem CSP nenhuma) — nenhuma diretiva aqui piora o que já existe,
//    só adiciona proteção nova em cima.
//
// 2) CSP_REPORT_ONLY (header `Content-Security-Policy-Report-Only`): a
//    política ESTRITA completa (com `default-src 'self'` e `script-src
//    'self'`), mantida só para monitorar via DevTools o que quebraria se um
//    dia a hidratação for resolvida com nonce por requisição (exigiria o
//    Nitro montar a resposta por request, não a `routeRules` estática
//    atual) — não é enforcing, nunca bloqueia nada.
const CSP_BASE_DIRECTIVES = [
  `connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS_ORIGIN}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
  "form-action 'self'",
];

const CSP_ENFORCING = CSP_BASE_DIRECTIVES.join("; ");

const CSP_REPORT_ONLY = ["default-src 'self'", "script-src 'self'", ...CSP_BASE_DIRECTIVES].join(
  "; ",
);

// Headers aplicados a toda rota do CRM.
const SECURITY_HEADERS = {
  "Content-Security-Policy": CSP_ENFORCING,
  "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

// `Document-Policy: js-profiling` habilita a JS Self-Profiling API
// (`new Profiler(...)`) no navegador — é o que permite tirar um perfil de CPU
// REAL (amostrado, com nomes de função) de uma interação lenta direto da
// página, sem DevTools aberto e sem extensão (auditoria de performance,
// 2026-09-05: foi assim que se mediu onde iam os ~9s de main thread ao
// aplicar um filtro em /contatos). Só no dev server: em produção quem define
// headers são as `routeRules` do Nitro acima.
const jsProfilingHeaderDev: PluginOption = {
  name: "mineops-dev-js-profiling-header",
  apply: "serve",
  configureServer(server) {
    server.middlewares.use((_req, res, next) => {
      res.setHeader("Document-Policy", "js-profiling");
      next();
    });
  },
};

export default defineConfig(({ command }) => ({
  server: { host: "::", port: 8080 },
  resolve: {
    alias: { "@": src },
    // Uma segunda cópia de React (ou do Query) em runtime quebra hooks e
    // contexto de forma silenciosa; travar a resolução é barato.
    dedupe: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "@tanstack/react-query",
      "@tanstack/query-core",
    ],
  },
  optimizeDeps: {
    // Re-otimização de dependência rotaciona o hash dos deps otimizados e faz
    // a aba aberta receber 504 no chunk antigo; pré-bundlar o núcleo de
    // cliente + tolerar requisições defasadas evita o reload forçado.
    include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime"],
    ignoreOutdatedRequests: true,
  },
  plugins: [
    tailwindcss(),
    tanstackStart({
      // Impede que um módulo de servidor seja importado por engano do cliente.
      importProtection: {
        behavior: "error",
        client: { files: ["**/server/**"], specifiers: ["server-only"] },
      },
      // Redireciona a entrada de servidor do TanStack Start para src/server.ts
      // (nosso wrapper de erro do SSR); é dela que a build do nitro/vite parte.
      server: { entry: "server" },
    }),
    // Nitro só participa da BUILD (é ele que gera .output e aplica routeRules).
    ...(command === "build"
      ? [
          nitro({
            defaultPreset: "cloudflare-module",
            routeRules: { "/**": { headers: SECURITY_HEADERS } },
            ...(isVercelBuild ? { preset: "vercel" } : {}),
          }),
        ]
      : []),
    react(),
    jsProfilingHeaderDev,
  ],
}));
