/**
 * Normaliza o Status de abordagem de TODOS os contatos já existentes no Supabase
 * para os 8 status oficiais (ver STATUS_ABORDAGEM_OFICIAIS em src/lib/crm/situacao.ts).
 * Só toca a coluna `status` — nunca mexe em canais_conversa nem em qualquer outro campo.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npm run normalize:status
 *   npm run normalize:status -- --apply
 *
 * Requer VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env (mesma chave
 * anônima usada pelo frontend — a tabela contatos tem RLS aberta).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizarStatusAbordagem } from "../src/lib/crm/situacao";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");

// ---------------------------------------------------------------------------
// Env / Supabase REST helpers
// ---------------------------------------------------------------------------
function loadDotEnv(): Record<string, string> {
  if (!existsSync(".env")) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(".env", "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const fileEnv = loadDotEnv();
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || fileEnv.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || fileEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Faltam variáveis de ambiente VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (verifique o .env).");
  process.exit(1);
}

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

type ContatoStatus = { id: string; status: string };

async function supaGetAllContatos(): Promise<ContatoStatus[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: ContatoStatus[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?select=id,status&order=id`, {
      headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
    });
    if (!res.ok) throw new Error(`GET contatos falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as ContatoStatus[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function supaUpdateStatus(id: string, status: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

async function pMap<T, R>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function main() {
  console.log(`${APLICAR ? "[REAL] " : "[DRY-RUN] "}Normalizando Status de abordagem de contatos existentes no Supabase…\n`);

  const contatos = await supaGetAllContatos();
  console.log(`Contatos no banco: ${contatos.length}\n`);

  // 1. Status distintos encontrados hoje + contagem.
  const contagemAtual = new Map<string, number>();
  for (const c of contatos) contagemAtual.set(c.status, (contagemAtual.get(c.status) ?? 0) + 1);
  console.log("Status distintos encontrados hoje:");
  Array.from(contagemAtual.entries()).sort((a, b) => b[1] - a[1]).forEach(([status, qtd]) => {
    console.log(`  - "${status}": ${qtd} contato(s)`);
  });

  // 2/3. Aplica o mapeamento oficial e calcula quem mudaria.
  const mudancas: { id: string; de: string; para: string }[] = [];
  const semMudanca: string[] = [];
  for (const c of contatos) {
    const novo = normalizarStatusAbordagem(c.status);
    if (novo !== c.status) mudancas.push({ id: c.id, de: c.status, para: novo });
    else semMudanca.push(c.id);
  }

  const porTransicao = new Map<string, number>();
  mudancas.forEach((m) => {
    const chave = `${m.de} → ${m.para}`;
    porTransicao.set(chave, (porTransicao.get(chave) ?? 0) + 1);
  });

  console.log("\n================ PRÉVIA DA NORMALIZAÇÃO ================");
  console.log(`Contatos que MUDARIAM de status: ${mudancas.length}`);
  console.log(`Contatos já no status oficial (sem mudança): ${semMudanca.length}`);
  if (porTransicao.size > 0) {
    console.log("\nTransições previstas:");
    Array.from(porTransicao.entries()).sort((a, b) => b[1] - a[1]).forEach(([transicao, qtd]) => {
      console.log(`  - ${transicao}: ${qtd} contato(s)`);
    });
  }

  // Log em arquivo (pasta ignorada pelo git).
  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/normalize-status-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(logPath, JSON.stringify({
    aplicado: APLICAR,
    totalContatos: contatos.length,
    contagemAtual: Object.fromEntries(contagemAtual),
    totalMudancas: mudancas.length,
    totalSemMudanca: semMudanca.length,
    transicoes: Object.fromEntries(porTransicao),
    mudancas,
  }, null, 2), "utf8");
  console.log(`\nLog salvo em: ${logPath}`);

  if (!APLICAR) {
    console.log("\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para normalizar de verdade.");
    return;
  }

  console.log(`\nGravando ${mudancas.length} atualizações de status no Supabase…`);
  let atualizados = 0;
  const erros: { id: string; motivo: string }[] = [];
  await pMap(mudancas, 8, async (m, i) => {
    try {
      await supaUpdateStatus(m.id, m.para);
      atualizados++;
    } catch (e) {
      erros.push({ id: m.id, motivo: e instanceof Error ? e.message : String(e) });
    }
    if ((i + 1) % 200 === 0) console.log(`  … ${i + 1}/${mudancas.length} processados`);
  });

  console.log("\n================ RESULTADO ================");
  console.log(`Contatos atualizados: ${atualizados}`);
  console.log(`Erros de gravação:    ${erros.length}`);
  if (erros.length > 0) {
    console.log("Erros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultPath = `${logDir}/normalize-status-real-result-${stamp}.json`;
  writeFileSync(resultPath, JSON.stringify({ atualizados, erros }, null, 2), "utf8");
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha na normalização:", e);
  process.exit(1);
});
