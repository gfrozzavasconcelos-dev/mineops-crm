/**
 * Normaliza o Status de abordagem de TODOS os contatos já existentes no Supabase
 * para a régua oficial (ver STATUS_ABORDAGEM_OFICIAIS em src/lib/crm/situacao.ts).
 * Só toca a coluna `status` — nunca mexe em canais_conversa nem em qualquer outro campo.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npm run normalize:status
 *   npm run normalize:status -- --apply
 *
 * AUTENTICAÇÃO OBRIGATÓRIA (corrigido — a versão anterior usava só a chave
 * anônima, que sob RLS responde 200 com corpo VAZIO, nunca um erro: o script
 * relataria "0 contatos" como se o banco estivesse vazio, e um --apply nessas
 * condições pareceria bem-sucedido sem gravar nada). Mesma conta do CRM web
 * (CRM_EMAIL/CRM_SENHA em .env.local), mesmo padrão de
 * scripts/volumetria-status-contatos.ts.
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
function loadDotEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const envLocal = loadDotEnvFile(".env.local");
const envBase = loadDotEnvFile(".env");
const pegar = (nome: string) => process.env[nome] || envLocal[nome] || envBase[nome];

const SUPABASE_URL = pegar("VITE_SUPABASE_URL");
const SUPABASE_KEY = pegar("VITE_SUPABASE_PUBLISHABLE_KEY");
const CRM_EMAIL = pegar("CRM_EMAIL");
const CRM_SENHA = pegar("CRM_SENHA");

function abortar(mensagem: string): never {
  console.error(`\nERRO: ${mensagem}`);
  process.exit(1);
}

if (!SUPABASE_URL || !SUPABASE_KEY) {
  abortar("faltam VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (.env.local ou .env).");
}
if (!CRM_EMAIL || !CRM_SENHA) {
  abortar("faltam CRM_EMAIL / CRM_SENHA (.env.local) — a RLS exige sessão autenticada.");
}

/** Login por senha (mesma conta do CRM web). Nunca imprime o token. */
async function autenticar(): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ email: CRM_EMAIL, password: CRM_SENHA }),
  });
  if (!res.ok) abortar(`login falhou (${res.status}). Confira CRM_EMAIL/CRM_SENHA.`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) abortar("login não devolveu access_token.");
  return json.access_token;
}

type ContatoStatus = { id: string; status: string; empresa_id: string | null };

async function supaGetAllContatos(token: string): Promise<ContatoStatus[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: ContatoStatus[] = [];
  const headers = { apikey: SUPABASE_KEY!, Authorization: `Bearer ${token}` };
  for (;;) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/contatos?select=id,status,empresa_id&order=id`,
      {
        headers: { ...headers, Range: `${offset}-${offset + pageSize - 1}` },
      },
    );
    if (!res.ok) throw new Error(`GET contatos falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as ContatoStatus[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  if (all.length === 0) {
    abortar(
      "a consulta devolveu ZERO contatos. Com RLS aplicada isso normalmente significa sessão\n" +
        "sem permissão — não um banco vazio. Nada será gravado para não afirmar um número falso.",
    );
  }
  return all;
}

async function supaUpdateStatus(id: string, status: string, token: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: {
      apikey: SUPABASE_KEY!,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

/**
 * GAP 3 corrigido (auditoria de histórico operacional, 2026-08-25): este
 * script fazia PATCH direto de contatos.status sem nunca gravar
 * historico_transicoes_status — ao contrário de
 * scripts/backfill-abordado-para-em-nutricao.ts, o padrão correto já
 * existente no repositório (mesmo formato de INSERT, origem_alteracao
 * "automacao"). Best-effort: uma falha aqui nunca desfaz o PATCH já
 * confirmado, só entra na lista de erros de histórico reportada ao final.
 */
async function supaInsertHistorico(
  contatoId: string,
  empresaId: string | null,
  statusAnterior: string,
  statusNovo: string,
  token: string,
): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/historico_transicoes_status`, {
    method: "POST",
    headers: {
      apikey: SUPABASE_KEY!,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify({
      contato_id: contatoId,
      empresa_id: empresaId,
      status_anterior: statusAnterior,
      status_novo: statusNovo,
      responsavel_id: null,
      origem_alteracao: "automacao",
      observacao:
        "Normalização de status legado para a régua oficial (normalize-status-abordagem.ts).",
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
  console.log(
    `${APLICAR ? "[REAL] " : "[DRY-RUN] "}Normalizando Status de abordagem de contatos existentes no Supabase…\n`,
  );

  const token = await autenticar();
  const contatos = await supaGetAllContatos(token);
  console.log(`Contatos no banco: ${contatos.length}\n`);

  // 1. Status distintos encontrados hoje + contagem.
  const contagemAtual = new Map<string, number>();
  for (const c of contatos) contagemAtual.set(c.status, (contagemAtual.get(c.status) ?? 0) + 1);
  console.log("Status distintos encontrados hoje:");
  Array.from(contagemAtual.entries())
    .sort((a, b) => b[1] - a[1])
    .forEach(([status, qtd]) => {
      console.log(`  - "${status}": ${qtd} contato(s)`);
    });

  // 2/3. Aplica o mapeamento oficial e calcula quem mudaria.
  const mudancas: { id: string; empresaId: string | null; de: string; para: string }[] = [];
  const semMudanca: string[] = [];
  for (const c of contatos) {
    const novo = normalizarStatusAbordagem(c.status);
    if (novo !== c.status)
      mudancas.push({ id: c.id, empresaId: c.empresa_id, de: c.status, para: novo });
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
    Array.from(porTransicao.entries())
      .sort((a, b) => b[1] - a[1])
      .forEach(([transicao, qtd]) => {
        console.log(`  - ${transicao}: ${qtd} contato(s)`);
      });
  }

  // Log em arquivo (pasta ignorada pelo git).
  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/normalize-status-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        aplicado: APLICAR,
        totalContatos: contatos.length,
        contagemAtual: Object.fromEntries(contagemAtual),
        totalMudancas: mudancas.length,
        totalSemMudanca: semMudanca.length,
        transicoes: Object.fromEntries(porTransicao),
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

  console.log(`\nGravando ${mudancas.length} atualizações de status no Supabase…`);
  let atualizados = 0;
  let historicoOk = 0;
  const erros: { id: string; motivo: string }[] = [];
  const errosHistorico: { id: string; motivo: string }[] = [];
  await pMap(mudancas, 8, async (m, i) => {
    try {
      await supaUpdateStatus(m.id, m.para, token);
      atualizados++;
      // Best-effort (GAP 3 corrigido, 2026-08-25): falha aqui nunca desfaz o
      // PATCH já confirmado — só entra em errosHistorico, reportado ao final.
      try {
        await supaInsertHistorico(m.id, m.empresaId, m.de, m.para, token);
        historicoOk++;
      } catch (eHist) {
        errosHistorico.push({
          id: m.id,
          motivo: eHist instanceof Error ? eHist.message : String(eHist),
        });
      }
    } catch (e) {
      erros.push({ id: m.id, motivo: e instanceof Error ? e.message : String(e) });
    }
    if ((i + 1) % 200 === 0) console.log(`  … ${i + 1}/${mudancas.length} processados`);
  });

  console.log("\n================ RESULTADO ================");
  console.log(`Contatos atualizados:        ${atualizados}`);
  console.log(`Erros de gravação (status):  ${erros.length}`);
  console.log(`Histórico gravado:           ${historicoOk}`);
  console.log(`Erros de gravação (hist.):   ${errosHistorico.length}`);
  if (erros.length > 0) {
    console.log("Erros de status (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }
  if (errosHistorico.length > 0) {
    console.log("Erros de histórico (amostra):");
    errosHistorico.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultPath = `${logDir}/normalize-status-real-result-${stamp}.json`;
  writeFileSync(
    resultPath,
    JSON.stringify({ atualizados, erros, historicoOk, errosHistorico }, null, 2),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha na normalização:", e);
  process.exit(1);
});
