/**
 * Reclassifica `contatos.area` de TODOS os contatos a partir do cargo atual —
 * decisão do negócio: cargo é a única fonte da área; a área anterior é
 * sobrescrita mesmo quando já estava preenchida (não distinguimos manual de
 * inferida — ver decisão registrada no relatório desta tarefa). Só altera a
 * coluna `area`; nunca toca cargo, nome, empresa ou qualquer outro campo.
 *
 * Usa a MESMA função do CRM (src/lib/crm/areaClassifier.ts,
 * inferirAreaPorCargo) — nenhuma regra de classificação duplicada aqui.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npm run backfill:area
 *   npm run backfill:area -- --apply
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { inferirAreaPorCargo } from "../src/lib/crm/areaClassifier";
import { AREAS } from "../src/lib/crm/constants";

const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");

function loadDotEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const envDotEnv = loadDotEnvFile(".env");
const envDotEnvLocal = loadDotEnvFile(".env.local");
const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || envDotEnvLocal.VITE_SUPABASE_URL || envDotEnv.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  envDotEnvLocal.VITE_SUPABASE_PUBLISHABLE_KEY ||
  envDotEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(
    "Faltam variáveis VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (.env.local ou .env).",
  );
  process.exit(1);
}

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

type ContatoArea = { id: string; nome: string; cargo: string | null; area: string | null };

async function supaGetAllContatos(): Promise<ContatoArea[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: ContatoArea[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?select=id,nome,cargo,area&order=id`, {
      headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
    });
    if (!res.ok) throw new Error(`GET contatos falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as ContatoArea[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function supaPatchArea(id: string, area: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ area }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

async function pMap<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, idx: number) => Promise<R>,
): Promise<R[]> {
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
  const inicio = Date.now();
  console.log(
    `${APLICAR ? "[REAL] " : "[DRY-RUN] "}Reclassificando contatos.area a partir do cargo…\n`,
  );

  const contatos = await supaGetAllContatos();
  console.log(`Contatos no banco: ${contatos.length}\n`);

  const semCargo: ContatoArea[] = [];
  const mudancas: { contato: ContatoArea; areaAnterior: string; areaNova: string }[] = [];
  const semMudanca: ContatoArea[] = [];
  const porAreaAnterior = new Map<string, number>();
  const porAreaNova = new Map<string, number>();

  const tInicioClassificacao = Date.now();
  for (const c of contatos) {
    if (!c.cargo || !c.cargo.trim()) {
      semCargo.push(c);
      continue;
    }
    const areaAnterior = c.area?.trim() || "(vazio)";
    const areaNova = inferirAreaPorCargo(c.cargo);
    porAreaAnterior.set(areaAnterior, (porAreaAnterior.get(areaAnterior) ?? 0) + 1);
    porAreaNova.set(areaNova, (porAreaNova.get(areaNova) ?? 0) + 1);
    if (areaNova === c.area) {
      semMudanca.push(c);
    } else {
      mudancas.push({ contato: c, areaAnterior, areaNova });
    }
  }
  const duracaoClassificacaoMs = Date.now() - tInicioClassificacao;

  console.log("================ PRÉVIA DA RECLASSIFICAÇÃO ================");
  console.log(`Total de contatos analisados:      ${contatos.length}`);
  console.log(`Sem cargo (ignorados, área=Outro não aplicável): ${semCargo.length}`);
  console.log(`Permanecem na mesma área:           ${semMudanca.length}`);
  console.log(`Mudarão de área:                    ${mudancas.length}`);
  console.log(
    `Tempo de classificação: ${duracaoClassificacaoMs}ms (${(duracaoClassificacaoMs / Math.max(1, contatos.length)).toFixed(3)}ms/contato)`,
  );

  console.log("\nDistribuição por área ANTERIOR:");
  for (const [area, n] of Array.from(porAreaAnterior.entries()).sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${area}: ${n}`);
  }
  console.log("\nDistribuição por área NOVA:");
  for (const area of AREAS) {
    const n = porAreaNova.get(area) ?? 0;
    if (n > 0) console.log(`  - ${area}: ${n}`);
  }

  const outroCount = porAreaNova.get("Outro") ?? 0;
  console.log(`\nClassificados como "Outro" (nenhum termo bateu no cargo): ${outroCount}`);

  if (mudancas.length > 0) {
    console.log("\nAmostra de alterações propostas (até 20):");
    mudancas.slice(0, 20).forEach((m) => {
      console.log(
        `  - ${m.contato.nome} | cargo="${m.contato.cargo}" | ${m.areaAnterior} → ${m.areaNova}`,
      );
    });
  }
  if (semCargo.length > 0) {
    console.log("\nContatos sem cargo (amostra, até 10):");
    semCargo.slice(0, 10).forEach((c) => console.log(`  - ${c.nome} (${c.id})`));
  }

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/backfill-area-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        aplicado: APLICAR,
        totalContatos: contatos.length,
        semCargo: semCargo.length,
        semMudanca: semMudanca.length,
        mudancas: mudancas.length,
        porAreaAnterior: Object.fromEntries(porAreaAnterior),
        porAreaNova: Object.fromEntries(porAreaNova),
        duracaoClassificacaoMs,
        amostraMudancas: mudancas.slice(0, 200).map((m) => ({
          id: m.contato.id,
          nome: m.contato.nome,
          cargo: m.contato.cargo,
          areaAnterior: m.areaAnterior,
          areaNova: m.areaNova,
        })),
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (!APLICAR) {
    console.log(
      "\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para aplicar de verdade.",
    );
    return;
  }

  console.log(`\nGravando area em ${mudancas.length} contato(s) (só quem muda de área)…`);
  let atualizados = 0;
  const erros: { id: string; motivo: string }[] = [];
  const tInicioGravacao = Date.now();
  await pMap(mudancas, 8, async (m, i) => {
    try {
      await supaPatchArea(m.contato.id, m.areaNova);
      atualizados++;
    } catch (e) {
      erros.push({ id: m.contato.id, motivo: e instanceof Error ? e.message : String(e) });
    }
    if ((i + 1) % 200 === 0) console.log(`  … ${i + 1}/${mudancas.length} processados`);
  });
  const duracaoGravacaoMs = Date.now() - tInicioGravacao;

  console.log("\n================ RESULTADO ================");
  console.log(`Contatos atualizados: ${atualizados}`);
  console.log(`Erros de gravação:    ${erros.length}`);
  console.log(`Tempo de gravação:    ${duracaoGravacaoMs}ms`);
  if (erros.length > 0) {
    console.log("Erros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultPath = `${logDir}/backfill-area-real-result-${stamp}.json`;
  writeFileSync(
    resultPath,
    JSON.stringify({ atualizados, erros, duracaoGravacaoMs }, null, 2),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultPath}`);
  console.log(`\nTempo total: ${Date.now() - inicio}ms`);
}

main().catch((e) => {
  console.error("Falha na reclassificação de área:", e);
  process.exit(1);
});
