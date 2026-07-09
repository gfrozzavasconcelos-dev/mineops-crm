/**
 * Loga uma única vez, no console do navegador, a QUAL projeto Supabase o app
 * está conectado — só o host (ex.: "abcd1234.supabase.co"), nunca a chave.
 * O host já é público de qualquer forma (aparece em toda requisição na aba
 * Network do navegador); isso só evita ter que abrir a aba Network para
 * confirmar. Serve para diagnosticar rapidamente, no Lovable Preview ou no
 * Publish, se o app está no Supabase novo (mineops-crm) ou ainda no antigo —
 * ver docs/configuracao-ambiente-lovable.md.
 */

let logged = false;

export function logSupabaseConnectionOnce(): void {
  if (logged || typeof window === "undefined") return;
  logged = true;

  // Aceita as duas nomenclaturas suportadas por src/integrations/supabase/client.ts
  // (VITE_SUPABASE_URL e SUPABASE_URL) — o Lovable Cloud injeta uma ou outra
  // dependendo do ambiente (Preview/Publish), ver docs/configuracao-ambiente-lovable.md.
  const viteEnv = import.meta.env as Record<string, string | undefined>;
  const url = viteEnv.VITE_SUPABASE_URL || viteEnv.SUPABASE_URL;
  if (!url) {
    console.warn("[Supabase] Nem VITE_SUPABASE_URL nem SUPABASE_URL definidas — o app não deveria ter carregado.");
    return;
  }

  try {
    console.info(`[Supabase] Host conectado: ${new URL(url).hostname}`);
  } catch {
    console.warn("[Supabase] Variável de URL definida, mas não é uma URL válida.");
  }
}
