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

export default defineConfig({
  tanstackStart: {
    // Redirect TanStack Start's bundled server entry to src/server.ts (our SSR error wrapper).
    // nitro/vite builds from this
    server: { entry: "server" },
  },
  ...(isVercelBuild ? { nitro: { preset: "vercel" } } : {}),
});
