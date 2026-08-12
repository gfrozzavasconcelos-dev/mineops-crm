/**
 * Backfill autorizado explicitamente (pedido do usuário, 2026-08-12):
 * inclui "LinkedIn" em `contatos.canais_conversa` para todo contato cujo
 * status (via `normalizarStatusAbordagem`, mesma régua de alias que o resto
 * do CRM usa — cobre também grafias legadas como "Abordado", "Conexão
 * aceita" etc., não só o literal exato) seja "Conectado", "Em nutrição" ou
 * "Convite enviado".
 *
 * PRESERVA qualquer canal já marcado (WhatsApp/E-mail) — nunca substitui o
 * array inteiro, só garante que "LinkedIn" esteja presente. Idempotente:
 * rodar de novo não duplica nem altera contato que já tem "LinkedIn".
 *
 * `canais_conversa` não tem flag em schemaFlags.ts — coluna já em uso normal
 * na tela de Contato (`text[]`, sem gating de migration pendente).
 *
 * AUTENTICAÇÃO OBRIGATÓRIA (mesmo padrão de
 * backfill-simul8-responsavel-guilherme.ts / volumetria-status-contatos.ts):
 * RLS exige sessão autenticada — sem login, 200 com corpo vazio, 0 contatos
 * (falso positivo de "nada para fazer").
 *
 * SET-BASED, sem N+1: contatos agrupados em memória pelo valor ATUAL de
 * `canais_conversa` (poucos grupos distintos na prática); um PATCH em lote
 * por grupo, filtrado por `id=in.(...)` (em lotes de 200 UUIDs, para nunca
 * montar uma URL gigante) com a lista EXATA de ids já resolvida em memória —
 * nunca por `status.eq.<valor oficial>` no banco: o escopo real usa alias
 * (`normalizarStatusAbordagem`), e um filtro de status literal no banco
 * deixaria de fora grafia legada (ex.: "Abordado"), mesmo já contada
 * corretamente no cálculo em memória. Bug real encontrado e corrigido nesta
 * mesma tarefa (ver validação pós-backfill da 1ª execução).
 *
 * Uso (dry-run por padrão — nunca grava nada sem --apply):
 *   npx tsx scripts/backfill-canal-linkedin.ts
 *   npx tsx scripts/backfill-canal-linkedin.ts --apply
 *   npx tsx scripts/backfill-canal-linkedin.ts --rollback imports/notion/logs/<arquivo>.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizarStatusAbordagem } from "../src/lib/crm/situacao";
import { normalizarCanaisConversa } from "../src/lib/crm/classify";

const ESCOPO_STATUS = ["Conectado", "Em nutrição", "Convite enviado"] as const;

const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");
const ROLLBACK_IDX = args.indexOf("--rollback");
const ARQUIVO_ROLLBACK = ROLLBACK_IDX >= 0 ? args[ROLLBACK_IDX + 1] : null;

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
  abortar(
    "faltam CRM_EMAIL / CRM_SENHA. A RLS exige sessão autenticada — sem login, o Supabase\n" +
      "responde 200 com corpo vazio e este script relataria 0 contatos, o que seria falso.",
  );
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

async function lerTudo<T>(caminho: string, token: string): Promise<T[]> {
  const pageSize = 1000;
  let offset = 0;
  const todos: T[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
      headers: {
        apikey: SUPABASE_KEY!,
        Authorization: `Bearer ${token}`,
        Range: `${offset}-${offset + pageSize - 1}`,
      },
    });
    if (!res.ok) abortar(`GET ${caminho} falhou: ${res.status} ${await res.text()}`);
    const pagina = (await res.json()) as T[];
    todos.push(...pagina);
    if (pagina.length < pageSize) break;
    offset += pageSize;
  }
  return todos;
}

/** Divide um array em lotes de tamanho `n` — nunca monta uma URL `id=in.(...)` gigante. */
function emLotes<T>(itens: T[], n: number): T[][] {
  const lotes: T[][] = [];
  for (let i = 0; i < itens.length; i += n) lotes.push(itens.slice(i, i + n));
  return lotes;
}

async function patch(caminho: string, body: unknown, token: string): Promise<{ ok: boolean; status: number; texto: string }> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    method: "PATCH",
    headers: {
      apikey: SUPABASE_KEY!,
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      Prefer: "return=minimal",
    },
    body: JSON.stringify(body),
  });
  return { ok: res.ok, status: res.status, texto: res.ok ? "" : await res.text() };
}

type Contato = { id: string; status: string; canais_conversa: string[] | null };

function main() {
  if (ARQUIVO_ROLLBACK) return executarRollback(ARQUIVO_ROLLBACK);
  return executarBackfill();
}

async function executarBackfill() {
  const inicio = Date.now();
  console.log(
    `${APLICAR ? "[REAL] " : "[DRY-RUN] "}Backfill canal "LinkedIn" para contatos em ${ESCOPO_STATUS.join(" / ")}…\n`,
  );

  const token = await autenticar();

  // Lê TODOS os contatos (não só o filtro literal de status) porque o escopo
  // real usa `normalizarStatusAbordagem` — precisa do valor bruto em memória
  // para reconhecer grafias legadas (ex.: "Abordado" -> "Em nutrição").
  const todos = await lerTudo<Contato>("contatos?select=id,status,canais_conversa&order=id", token);
  if (todos.length === 0) {
    abortar(
      "a consulta devolveu ZERO contatos. Com RLS aplicada isso normalmente significa sessão\n" +
        "sem permissão de leitura — não um banco vazio. Nada será alterado. Confira CRM_EMAIL/CRM_SENHA.",
    );
  }

  const noEscopo = todos.filter((c) =>
    (ESCOPO_STATUS as readonly string[]).includes(normalizarStatusAbordagem(c.status)),
  );
  const jaTemLinkedin = noEscopo.filter((c) => (c.canais_conversa ?? []).includes("LinkedIn"));
  const semLinkedin = noEscopo.filter((c) => !(c.canais_conversa ?? []).includes("LinkedIn"));

  // Composição do escopo por status oficial (depois de resolver alias) — só para o relatório.
  const porStatus: Record<string, number> = {};
  for (const c of noEscopo) {
    const s = normalizarStatusAbordagem(c.status);
    porStatus[s] = (porStatus[s] ?? 0) + 1;
  }

  console.log("\n================ PRÉVIA (SOMENTE LEITURA) ================");
  console.log(`Total de contatos no CRM: ${todos.length}`);
  console.log(`No escopo (Conectado/Em nutrição/Convite enviado, com alias): ${noEscopo.length}`);
  for (const s of ESCOPO_STATUS) console.log(`  - ${s}: ${porStatus[s] ?? 0}`);
  console.log(`  já têm "LinkedIn" em canais_conversa: ${jaTemLinkedin.length}`);
  console.log(`  serão alterados (ganham "LinkedIn"):  ${semLinkedin.length}`);

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const previaPath = `${logDir}/backfill-canal-linkedin-${APLICAR ? "real" : "dryrun"}-previa-${stamp}.json`;
  writeFileSync(
    previaPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        aplicado: APLICAR,
        totalContatos: todos.length,
        noEscopo: noEscopo.length,
        porStatus,
        jaTemLinkedin: jaTemLinkedin.length,
        semLinkedin: semLinkedin.length,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nPrévia salva em: ${previaPath}`);

  if (!APLICAR) {
    console.log("\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para aplicar de verdade.");
    return;
  }

  // --------------------------------------------------------------------
  // SNAPSHOT (rollback) — ANTES de qualquer escrita real.
  // --------------------------------------------------------------------
  const snapshot = semLinkedin.map((c) => ({ id: c.id, canais_conversa_antes: c.canais_conversa ?? [] }));
  const snapshotPath = `${logDir}/backfill-canal-linkedin-snapshot-${stamp}.json`;
  writeFileSync(snapshotPath, JSON.stringify({ geradoEm: new Date().toISOString(), snapshot }, null, 2), "utf8");
  console.log(`\nSnapshot de rollback salvo em: ${snapshotPath} (${snapshot.length} contato(s))`);

  // --------------------------------------------------------------------
  // BACKFILL — agrupado pelo valor ATUAL de canais_conversa (set-based, sem
  // N+1); dentro de cada grupo, PATCH por `id=in.(...)` em lotes de 200 —
  // a lista de ids vem do escopo já resolvido em memória (nunca um filtro de
  // status literal no banco, que perderia grafia legada).
  // --------------------------------------------------------------------
  console.log('\nGravando "LinkedIn" em canais_conversa…');
  const grupos = new Map<string, { atual: string[]; ids: string[] }>();
  for (const c of semLinkedin) {
    const atual = c.canais_conversa ?? [];
    const chave = JSON.stringify(atual);
    const g = grupos.get(chave) ?? { atual, ids: [] };
    g.ids.push(c.id);
    grupos.set(chave, g);
  }
  let atualizados = 0;
  const erros: { escopo: string; motivo: string }[] = [];
  for (const [, grupo] of grupos) {
    const alvo = normalizarCanaisConversa([...grupo.atual, "LinkedIn"]);
    for (const lote of emLotes(grupo.ids, 200)) {
      const filtroIds = lote.join(",");
      const r = await patch(`contatos?id=in.(${filtroIds})`, { canais_conversa: alvo }, token);
      if (!r.ok) erros.push({ escopo: `id in (${lote.length} contato(s), canais_conversa=${JSON.stringify(grupo.atual)})`, motivo: `${r.status} ${r.texto}` });
      else atualizados += lote.length;
    }
  }

  // --------------------------------------------------------------------
  // VALIDAÇÃO PÓS-BACKFILL.
  // --------------------------------------------------------------------
  const depoisTodos = await lerTudo<Contato>("contatos?select=id,status,canais_conversa&order=id", token);
  const depoisNoEscopo = depoisTodos.filter((c) =>
    (ESCOPO_STATUS as readonly string[]).includes(normalizarStatusAbordagem(c.status)),
  );
  const semLinkedinDepois = depoisNoEscopo.filter((c) => !(c.canais_conversa ?? []).includes("LinkedIn")).length;
  const canalPerdido = noEscopo.filter((antes) => {
    const canaisAntes = antes.canais_conversa ?? [];
    const depois = depoisTodos.find((d) => d.id === antes.id);
    const canaisDepois = depois?.canais_conversa ?? [];
    return canaisAntes.some((canal) => canal !== "LinkedIn" && !canaisDepois.includes(canal));
  }).length;

  console.log("\n================ VALIDAÇÃO PÓS-BACKFILL ================");
  console.log(`No escopo (antes/depois): ${noEscopo.length} / ${depoisNoEscopo.length}`);
  console.log(`Atualizados nesta execução: ${atualizados}`);
  console.log(`Sem "LinkedIn" depois, no escopo (esperado 0): ${semLinkedinDepois}`);
  console.log(`Outro canal perdido (esperado 0):              ${canalPerdido}`);
  if (erros.length > 0) {
    console.log(`\nERROS (${erros.length}):`);
    erros.forEach((e) => console.log(`  - ${e.escopo}: ${e.motivo}`));
  }

  const resultadoPath = `${logDir}/backfill-canal-linkedin-resultado-${stamp}.json`;
  writeFileSync(
    resultadoPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        atualizados,
        semLinkedinDepois,
        canalPerdido,
        erros,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultadoPath}`);
  console.log(`Tempo total: ${Date.now() - inicio}ms`);
}

/** Desfaz um --apply anterior a partir do snapshot (id + valor ANTERIOR) — caminho raro, por contato. */
async function executarRollback(arquivo: string) {
  if (!existsSync(arquivo)) abortar(`arquivo de snapshot não encontrado: ${arquivo}`);
  const conteudo = JSON.parse(readFileSync(arquivo, "utf8")) as {
    snapshot: { id: string; canais_conversa_antes: string[] }[];
  };
  console.log(`[ROLLBACK] Restaurando ${conteudo.snapshot.length} contato(s) a partir de ${arquivo}…`);
  const token = await autenticar();
  let restaurados = 0;
  const erros: string[] = [];
  for (const item of conteudo.snapshot) {
    const r = await patch(`contatos?id=eq.${item.id}`, { canais_conversa: item.canais_conversa_antes }, token);
    if (r.ok) restaurados++;
    else erros.push(`${item.id}: ${r.status} ${r.texto}`);
  }
  console.log(`[ROLLBACK] Restaurados: ${restaurados}/${conteudo.snapshot.length}. Erros: ${erros.length}.`);
  if (erros.length > 0) erros.slice(0, 10).forEach((e) => console.log(`  - ${e}`));
}

main().catch((e) => {
  console.error("Falha no backfill:", e);
  process.exit(1);
});
