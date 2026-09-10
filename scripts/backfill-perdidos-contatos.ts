/**
 * Migra contatos com o status ANTIGO "Sem fit"/"Sem interesse" (descontinuados
 * nesta tarefa — passam a ser MOTIVOS estruturados de "Perdido", não status)
 * para status="Perdido" + perda_motivos=["sem_fit"] ou ["sem_interesse"].
 *
 * PRÉ-REQUISITO: a migration supabase/migrations/20260713100000_perda_motivos.sql
 * (coluna `contatos.perda_motivos`) precisa estar APLICADA antes de rodar com
 * --apply — sem ela, o PATCH falha com "column perda_motivos does not exist".
 * O dry-run (padrão, sem --apply) funciona mesmo sem a migration aplicada,
 * porque só LÊ `status` (coluna já existente) — nunca escreve nada.
 *
 * Só altera `status` e `perda_motivos` dos contatos afetados — nunca toca
 * nome, cargo, empresa ou qualquer outro campo.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npx tsx scripts/backfill-perdidos-contatos.ts
 *   npx tsx scripts/backfill-perdidos-contatos.ts --apply
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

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

type ContatoStatusAntigo = { id: string; nome: string; status: string; empresa_id: string | null };

const MAPEAMENTO: Record<string, string> = {
  "Sem fit": "sem_fit",
  "Sem interesse": "sem_interesse",
};

async function supaGetContatosPorStatus(status: string): Promise<ContatoStatusAntigo[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: ContatoStatusAntigo[] = [];
  for (;;) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/contatos?select=id,nome,status,empresa_id&status=eq.${encodeURIComponent(status)}&order=id`,
      { headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` } },
    );
    if (!res.ok)
      throw new Error(`GET contatos (status=${status}) falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as ContatoStatusAntigo[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function supaPatchPerdido(id: string, motivo: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ status: "Perdido", perda_motivos: [motivo] }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

/**
 * GAP 3 corrigido (auditoria de histórico operacional, 2026-08-25): este
 * script fazia PATCH direto de contatos.status ("Sem fit"/"Sem interesse" ->
 * "Perdido") sem nunca gravar historico_transicoes_status — ao contrário de
 * scripts/backfill-abordado-para-em-nutricao.ts, o padrão correto já
 * existente no repositório. Best-effort: uma falha aqui nunca desfaz o PATCH
 * já confirmado, só entra na lista de erros de histórico reportada ao final.
 */
async function supaInsertHistorico(
  contatoId: string,
  empresaId: string | null,
  statusAnterior: string,
): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/historico_transicoes_status`, {
    method: "POST",
    headers: restHeaders,
    body: JSON.stringify({
      contato_id: contatoId,
      empresa_id: empresaId,
      status_anterior: statusAnterior,
      status_novo: "Perdido",
      responsavel_id: null,
      origem_alteracao: "automacao",
      observacao: `Backfill: migração do status legado "${statusAnterior}" para "Perdido" (backfill-perdidos-contatos.ts).`,
    }),
  });
  if (!res.ok)
    throw new Error(
      `POST historico_transicoes_status (contato ${contatoId}) falhou: ${res.status} ${await res.text()}`,
    );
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
    `${APLICAR ? "[REAL] " : "[DRY-RUN] "}Migrando contatos "Sem fit"/"Sem interesse" para "Perdido"…\n`,
  );

  const porStatusAntigo: Record<string, ContatoStatusAntigo[]> = {};
  for (const statusAntigo of Object.keys(MAPEAMENTO)) {
    porStatusAntigo[statusAntigo] = await supaGetContatosPorStatus(statusAntigo);
  }

  console.log("================ PRÉVIA DA MIGRAÇÃO ================");
  let totalAfetados = 0;
  for (const [statusAntigo, motivo] of Object.entries(MAPEAMENTO)) {
    const contatos = porStatusAntigo[statusAntigo];
    totalAfetados += contatos.length;
    console.log(`\n"${statusAntigo}" → status="Perdido", perda_motivos=["${motivo}"]`);
    console.log(`  Quantidade: ${contatos.length}`);
    if (contatos.length > 0) {
      console.log("  Amostra (até 10):");
      contatos.slice(0, 10).forEach((c) => console.log(`    - ${c.nome} (${c.id})`));
    }
  }
  console.log(`\nTotal de contatos afetados: ${totalAfetados}`);

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/backfill-perdidos-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        aplicado: APLICAR,
        totalAfetados,
        porStatusAntigo: Object.fromEntries(
          Object.entries(porStatusAntigo).map(([status, contatos]) => [
            status,
            {
              quantidade: contatos.length,
              motivoProposto: MAPEAMENTO[status],
              amostra: contatos.slice(0, 200),
            },
          ]),
        ),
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
    console.log("[DRY-RUN] Lembrete: --apply só funciona depois que a migration");
    console.log("          20260713100000_perda_motivos.sql for aplicada ao banco.");
    return;
  }

  console.log("\nGravando status=Perdido + perda_motivos…");
  let atualizados = 0;
  let historicoOk = 0;
  const erros: { id: string; motivo: string }[] = [];
  const errosHistorico: { id: string; motivo: string }[] = [];
  for (const [statusAntigo, motivo] of Object.entries(MAPEAMENTO)) {
    await pMap(porStatusAntigo[statusAntigo], 8, async (c) => {
      try {
        await supaPatchPerdido(c.id, motivo);
        atualizados++;
        // Best-effort (GAP 3 corrigido, 2026-08-25): falha aqui nunca desfaz
        // o PATCH já confirmado — só entra em errosHistorico.
        try {
          await supaInsertHistorico(c.id, c.empresa_id, statusAntigo);
          historicoOk++;
        } catch (eHist) {
          errosHistorico.push({
            id: c.id,
            motivo: eHist instanceof Error ? eHist.message : String(eHist),
          });
        }
      } catch (e) {
        erros.push({ id: c.id, motivo: e instanceof Error ? e.message : String(e) });
      }
    });
  }

  console.log("\n================ RESULTADO ================");
  console.log(`Contatos atualizados:      ${atualizados}`);
  console.log(`Erros de gravação:         ${erros.length}`);
  console.log(`Histórico gravado:         ${historicoOk}`);
  console.log(`Erros de gravação (hist.): ${errosHistorico.length}`);
  if (erros.length > 0) {
    console.log("Erros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }
  if (errosHistorico.length > 0) {
    console.log("Erros de histórico (amostra):");
    errosHistorico.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }
  console.log(`\nTempo total: ${Date.now() - inicio}ms`);
}

main().catch((e) => {
  console.error("Falha na migração de perdidos:", e);
  process.exit(1);
});
