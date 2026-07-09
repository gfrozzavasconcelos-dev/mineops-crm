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

  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  if (!url) {
    console.warn("[Supabase] VITE_SUPABASE_URL não definida — o app não deveria ter carregado.");
    return;
  }

  try {
    console.info(`[Supabase] Host conectado: ${new URL(url).hostname}`);
  } catch {
    console.warn("[Supabase] VITE_SUPABASE_URL definida, mas não é uma URL válida.");
  }
}
