/**
 * Normaliza a Etapa de TODAS as oportunidades já existentes no Supabase para as 9
 * etapas oficiais (ver ETAPAS_FUNIL em src/lib/crm/constants.ts e o normalizador em
 * src/lib/crm/oportunidades.ts). Corrige especificamente oportunidades importadas
 * sem coluna "Etapa" que ficaram com o valor antigo "Lead identificado" (removido
 * da régua oficial) — essas ficavam invisíveis no Kanban de /oportunidades, mas
 * ainda contavam no total do Pipeline exibido no cabeçalho.
 *
 * Só toca a coluna `etapa` — nunca mexe em empresa_id, contato_id, valor_estimado
 * ou qualquer outro campo.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npm run normalize:etapa
 *   npm run normalize:etapa -- --apply
 *
 * Requer VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env (mesma chave
 * anônima usada pelo frontend — a tabela oportunidades tem RLS aberta).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizarEtapaOportunidade } from "../src/lib/crm/oportunidades";

const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");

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
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY || fileEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(
    "Faltam variáveis de ambiente VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (verifique o .env).",
  );
  process.exit(1);
}

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

type OportunidadeEtapa = {
  id: string;
  etapa: string;
  empresa_id: string | null;
  contato_id: string | null;
};

async function supaGetAllOportunidades(): Promise<OportunidadeEtapa[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: OportunidadeEtapa[] = [];
  for (;;) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/oportunidades?select=id,etapa,empresa_id,contato_id&order=id`,
      {
        headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
      },
    );
    if (!res.ok) throw new Error(`GET oportunidades falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as OportunidadeEtapa[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function supaUpdateEtapa(id: string, etapa: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/oportunidades?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ etapa }),
  });
  if (!res.ok)
    throw new Error(`PATCH oportunidades/${id} falhou: ${res.status} ${await res.text()}`);
}

/**
 * GAP corrigido (2ª auditoria de histórico operacional, 2026-08-25/26): este
 * script fazia PATCH direto de oportunidades.etapa sem nunca gravar
 * historico_transicoes_oportunidade — a tabela não existia quando o script
 * foi escrito. Mesmo padrão já usado do lado Contato (normalize-status-
 * abordagem.ts): best-effort, uma falha aqui nunca desfaz o PATCH já
 * confirmado, só entra na lista de erros de histórico reportada ao final.
 */
async function supaInsertHistoricoEtapa(o: OportunidadeEtapa, etapaNova: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/historico_transicoes_oportunidade`, {
    method: "POST",
    headers: { ...restHeaders, Prefer: "return=minimal" },
    body: JSON.stringify({
      oportunidade_id: o.id,
      contato_id: o.contato_id,
      empresa_id: o.empresa_id,
      etapa_anterior: o.etapa,
      etapa_nova: etapaNova,
      origem_alteracao: "automacao",
      observacao:
        "normalize-etapa-oportunidades.ts: normalização de etapa legada/fora da régua oficial.",
    }),
  });
  if (!res.ok)
    throw new Error(
      `POST historico_transicoes_oportunidade (oportunidade ${o.id}) falhou: ${res.status} ${await res.text()}`,
    );
}

async function main() {
  console.log(
    `${APLICAR ? "[REAL] " : "[DRY-RUN] "}Normalizando Etapa de oportunidades existentes no Supabase…\n`,
  );

  const oportunidades = await supaGetAllOportunidades();
  console.log(`Oportunidades no banco: ${oportunidades.length}\n`);

  const contagemAtual = new Map<string, number>();
  for (const o of oportunidades) contagemAtual.set(o.etapa, (contagemAtual.get(o.etapa) ?? 0) + 1);
  console.log("Etapas distintas encontradas hoje:");
  Array.from(contagemAtual.entries())
    .sort((a, b) => b[1] - a[1])
    .forEach(([etapa, qtd]) => {
      console.log(`  - "${etapa}": ${qtd} oportunidade(s)`);
    });

  const mudancas: {
    id: string;
    de: string;
    para: string;
    empresa_id: string | null;
    contato_id: string | null;
  }[] = [];
  const semMudanca: string[] = [];
  for (const o of oportunidades) {
    const nova = normalizarEtapaOportunidade(o.etapa);
    if (nova !== o.etapa)
      mudancas.push({
        id: o.id,
        de: o.etapa,
        para: nova,
        empresa_id: o.empresa_id,
        contato_id: o.contato_id,
      });
    else semMudanca.push(o.id);
  }

  console.log("\n================ PRÉVIA DA NORMALIZAÇÃO ================");
  console.log(`Oportunidades que MUDARIAM de etapa: ${mudancas.length}`);
  console.log(`Oportunidades já em etapa oficial (sem mudança): ${semMudanca.length}`);
  if (mudancas.length > 0) {
    console.log("\nMudanças previstas:");
    mudancas.forEach((m) => console.log(`  - ${m.id}: "${m.de}" → "${m.para}"`));
  }

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/normalize-etapa-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        aplicado: APLICAR,
        totalOportunidades: oportunidades.length,
        contagemAtual: Object.fromEntries(contagemAtual),
        totalMudancas: mudancas.length,
        totalSemMudanca: semMudanca.length,
        mudancas,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (!APLICAR) {
    console.log(
      "\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para normalizar de verdade.",
    );
    return;
  }

  console.log(`\nGravando ${mudancas.length} atualizações de etapa no Supabase…`);
  let atualizados = 0;
  const erros: { id: string; motivo: string }[] = [];
  const errosHistorico: { id: string; motivo: string }[] = [];
  for (const m of mudancas) {
    try {
      await supaUpdateEtapa(m.id, m.para);
      atualizados++;
      try {
        await supaInsertHistoricoEtapa(
          { id: m.id, etapa: m.de, empresa_id: m.empresa_id, contato_id: m.contato_id },
          m.para,
        );
      } catch (eHistorico) {
        errosHistorico.push({
          id: m.id,
          motivo: eHistorico instanceof Error ? eHistorico.message : String(eHistorico),
        });
      }
    } catch (e) {
      erros.push({ id: m.id, motivo: e instanceof Error ? e.message : String(e) });
    }
  }
  if (errosHistorico.length > 0) {
    console.log(
      `\n[aviso] histórico não registrado para ${errosHistorico.length} oportunidade(s) (PATCH já confirmado, não bloqueante):`,
    );
    errosHistorico.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  console.log("\n================ RESULTADO ================");
  console.log(`Oportunidades atualizadas: ${atualizados}`);
  console.log(`Erros de gravação:         ${erros.length}`);
  if (erros.length > 0) {
    console.log("Erros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultPath = `${logDir}/normalize-etapa-real-result-${stamp}.json`;
  writeFileSync(resultPath, JSON.stringify({ atualizados, erros }, null, 2), "utf8");
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha na normalização:", e);
  process.exit(1);
});
