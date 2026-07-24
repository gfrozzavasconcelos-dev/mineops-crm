// @lovable.dev/vite-tanstack-config already includes the following — do NOT add them manually
// or the app will break with duplicate plugins:
//   - tanstackStart, viteReact, tailwindcss, tsConfigPaths, nitro (build-only using cloudflare as a default target),
//     componentTagger (dev-only), VITE_* env injection, @ path alias, React/TanStack dedupe,
//     error logger plugins, and sandbox detection (port/host/strictPort).
// You can pass additional config via defineConfig({ vite: { ... }, etc... }) if needed.
import { defineConfig } from "@lovable.dev/vite-tanstack-config";

// `process.env.VERCEL` é definida automaticamente pela Vercel durante o
// build — nunca precisa ser configurada manualmente. Sem isso, o preset
// padrão do wrapper (Cloudflare Workers) seria usado também na Vercel,
// gerando uma saída que a Vercel não sabe servir. Não afeta dev local nem
// o build para Cloudflare (permanecem no preset padrão).
const isVercelBuild = Boolean(process.env.VERCEL);

// URL pública do projeto Supabase (já embutida no bundle via VITE_SUPABASE_URL —
// não é segredo). Usada só para compor a CSP abaixo.
const SUPABASE_ORIGIN = "https://biwzcyeziuggvnsvyyks.supabase.co";
const SUPABASE_WS_ORIGIN = "wss://biwzcyeziuggvnsvyyks.supabase.co";

// CSP em Report-Only: só registra violação (via navegador, sem endpoint de
// coleta configurado ainda), nunca bloqueia nada — seguro para ativar sem
// testar ao vivo em produção primeiro (achado da auditoria de segurança:
// nenhum header de segurança existia antes). Promover para enforcing
// (Content-Security-Policy) só depois de confirmar, com o app real no ar,
// que nenhuma diretiva quebra um recurso legítimo.
const CSP_REPORT_ONLY = [
  "default-src 'self'",
  `connect-src 'self' ${SUPABASE_ORIGIN} ${SUPABASE_WS_ORIGIN}`,
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: https:",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Headers aplicados a toda rota do CRM — todos de baixo risco (não
// restringem script/style/connect, então não podem quebrar a aplicação),
// exceto a CSP acima, que está em Report-Only por segurança.
const SECURITY_HEADERS = {
  "Content-Security-Policy-Report-Only": CSP_REPORT_ONLY,
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  // O tipo de `nitro` do wrapper só expõe preset/output/cloudflare de propósito
  // ("option surface is narrow on purpose", ver .d.ts) — mas ele apenas repassa
  // este objeto para nitro/vite por baixo, que aceita `routeRules` normalmente
  // (confirmado: build padrão e build Vercel geram os headers corretamente em
  // .output/public/_headers e .vercel/output/config.json). Cast local só para
  // essa lacuna de tipo, sem alterar o comportamento real do wrapper.
  nitro: {
    routeRules: {
      "/**": { headers: SECURITY_HEADERS },
    },
    ...(isVercelBuild ? { preset: "vercel" } : {}),
  } as { preset?: string },
});
