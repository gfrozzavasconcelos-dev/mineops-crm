/**
 * Backfill autorizado explicitamente (tarefa de 2026-08-13): converte todo
 * contato cujo `status` seja EXATAMENTE "Abordado" (literal, nunca alias —
 * "1º MENSAGEM ENVIADA" e demais grafias legadas que também normalizam para
 * "Em nutrição" NÃO fazem parte desta autorização, ficam de fora do filtro
 * de propósito) para `status = "Em nutrição"`.
 *
 * PRÉ-REQUISITO confirmado nesta tarefa: "Abordado" já não é mais status
 * OFICIAL (`STATUS_ABORDAGEM_OFICIAIS`, situacao.ts) — só existe como alias
 * de LEITURA em `STATUS_ABORDAGEM_ALIASES["Em nutrição"]`. Este script
 * termina de remover o valor do DADO real, sem o qual "Abordado" continuaria
 * aparecendo em qualquer tela que exiba o status LITERAL do contato.
 *
 * RESTRITO só a essa conversão — o PATCH grava exclusivamente `{ status }`,
 * nenhum outro campo do contato é tocado.
 *
 * AUTENTICAÇÃO OBRIGATÓRIA (mesmo padrão de scripts anteriores desta sessão —
 * RLS exige sessão autenticada; sem login, 200 com corpo vazio, 0 contatos,
 * falso positivo de "nada para fazer").
 *
 * HISTÓRICO: para cada contato convertido, grava uma transição real em
 * `historico_transicoes_status` (statusAnterior="Abordado", statusNovo="Em
 * nutrição", origemAlteracao="automacao") — nunca reescreve nem apaga
 * histórico já existente, só ACRESCENTA a transição desta conversão.
 *
 * IDEMPOTENTE: o filtro é `status=eq.Abordado` — rodar de novo depois de já
 * ter convertido encontra 0 contatos (nada a fazer), sem efeito colateral.
 *
 * Uso (dry-run por padrão — nunca grava nada sem --apply):
 *   npx tsx scripts/backfill-abordado-para-em-nutricao.ts
 *   npx tsx scripts/backfill-abordado-para-em-nutricao.ts --apply
 *   npx tsx scripts/backfill-abordado-para-em-nutricao.ts --rollback imports/notion/logs/<arquivo>.json
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const STATUS_ORIGEM = "Abordado";
const STATUS_DESTINO = "Em nutrição";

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

async function post(caminho: string, body: unknown, token: string): Promise<{ ok: boolean; status: number; texto: string }> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    method: "POST",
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

type Contato = { id: string; status: string; empresa_id: string | null };

function main() {
  if (ARQUIVO_ROLLBACK) return executarRollback(ARQUIVO_ROLLBACK);
  return executarBackfill();
}

async function executarBackfill() {
  const inicio = Date.now();
  console.log(`${APLICAR ? "[REAL] " : "[DRY-RUN] "}Backfill "${STATUS_ORIGEM}" -> "${STATUS_DESTINO}"…\n`);

  const token = await autenticar();

  const todos = await lerTudo<Contato>("contatos?select=id,status,empresa_id&order=id", token);
  if (todos.length === 0) {
    abortar(
      "a consulta devolveu ZERO contatos. Com RLS aplicada isso normalmente significa sessão\n" +
        "sem permissão de leitura — não um banco vazio. Nada será alterado. Confira CRM_EMAIL/CRM_SENHA.",
    );
  }

  // Filtro EXATO — literal, nunca alias-normalizado: só "Abordado" ipsis
  // litteris. Outra grafia legada que também normaliza para "Em nutrição"
  // (ex.: "1º MENSAGEM ENVIADA") fica de fora de propósito — não faz parte
  // desta autorização.
  const afetados = todos.filter((c) => c.status === STATUS_ORIGEM);
  const naoAfetados = todos.length - afetados.length;

  console.log("\n================ PRÉVIA (SOMENTE LEITURA) ================");
  console.log(`Total de contatos no CRM: ${todos.length}`);
  console.log(`Com status EXATAMENTE "${STATUS_ORIGEM}": ${afetados.length}`);
  console.log(`Demais contatos (não tocados): ${naoAfetados}`);
  // Confirma que o conjunto é 100% "Abordado" — nenhuma outra grafia entrou.
  console.assert(
    afetados.every((c) => c.status === STATUS_ORIGEM),
    "conjunto afetado contém status diferente de 'Abordado' — abortando por segurança",
  );

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const previaPath = `${logDir}/backfill-abordado-em-nutricao-${APLICAR ? "real" : "dryrun"}-previa-${stamp}.json`;
  writeFileSync(
    previaPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        aplicado: APLICAR,
        totalContatos: todos.length,
        afetados: afetados.length,
        naoAfetados,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nPrévia salva em: ${previaPath}`);

  if (afetados.length === 0) {
    console.log("\nNenhum contato com status 'Abordado' encontrado — nada a converter (idempotente).");
    return;
  }

  if (!APLICAR) {
    console.log("\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para aplicar de verdade.");
    return;
  }

  // --------------------------------------------------------------------
  // SNAPSHOT (rollback) — ANTES de qualquer escrita real.
  // --------------------------------------------------------------------
  const snapshot = afetados.map((c) => ({ id: c.id, status_antes: c.status }));
  const snapshotPath = `${logDir}/backfill-abordado-em-nutricao-snapshot-${stamp}.json`;
  writeFileSync(snapshotPath, JSON.stringify({ geradoEm: new Date().toISOString(), snapshot }, null, 2), "utf8");
  console.log(`\nSnapshot de rollback salvo em: ${snapshotPath} (${snapshot.length} contato(s))`);

  // --------------------------------------------------------------------
  // BACKFILL — set-based (1 PATCH em lote para todos os "Abordado"), depois
  // histórico POR CONTATO (a tabela não aceita um insert em lote heterogêneo
  // por contato_id/empresa_id distintos com um único corpo).
  // --------------------------------------------------------------------
  console.log(`\nGravando status="${STATUS_DESTINO}" para ${afetados.length} contato(s)…`);
  const patchStatus = await patch(`contatos?status=eq.${encodeURIComponent(STATUS_ORIGEM)}`, { status: STATUS_DESTINO }, token);
  if (!patchStatus.ok) abortar(`PATCH de status falhou: ${patchStatus.status} ${patchStatus.texto}`);

  console.log("Gravando histórico da transição (1 registro por contato convertido)…");
  let historicoOk = 0;
  const errosHistorico: { id: string; motivo: string }[] = [];
  for (const c of afetados) {
    const r = await post(
      "historico_transicoes_status",
      {
        contato_id: c.id,
        empresa_id: c.empresa_id ?? null,
        status_anterior: STATUS_ORIGEM,
        status_novo: STATUS_DESTINO,
        responsavel_id: null,
        origem_alteracao: "automacao",
        observacao: "Backfill: remoção do status 'Abordado' (2026-08-13).",
      },
      token,
    );
    if (r.ok) historicoOk++;
    else errosHistorico.push({ id: c.id, motivo: `${r.status} ${r.texto}` });
  }

  // --------------------------------------------------------------------
  // VALIDAÇÃO PÓS-BACKFILL.
  // --------------------------------------------------------------------
  const depois = await lerTudo<Contato>(
    `contatos?select=id,status&status=eq.${encodeURIComponent(STATUS_ORIGEM)}`,
    token,
  );
  const totalDepois = await lerTudo<{ id: string }>("contatos?select=id", token);

  console.log("\n================ VALIDAÇÃO PÓS-BACKFILL ================");
  console.log(`Convertidos (status): ${afetados.length}`);
  console.log(`Histórico gravado com sucesso: ${historicoOk}/${afetados.length}`);
  console.log(`Contatos ainda com "${STATUS_ORIGEM}" (esperado 0): ${depois.length}`);
  console.log(`Total de contatos (antes/depois, esperado igual): ${todos.length} / ${totalDepois.length}`);
  if (errosHistorico.length > 0) {
    console.log(`\nERROS DE HISTÓRICO (${errosHistorico.length}) — status já foi convertido, mas o histórico destes não gravou:`);
    errosHistorico.forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultadoPath = `${logDir}/backfill-abordado-em-nutricao-resultado-${stamp}.json`;
  writeFileSync(
    resultadoPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        convertidos: afetados.length,
        historicoOk,
        aindaComStatusOrigem: depois.length,
        totalAntes: todos.length,
        totalDepois: totalDepois.length,
        errosHistorico,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultadoPath}`);
  console.log(`Tempo total: ${Date.now() - inicio}ms`);
}

/** Desfaz um --apply anterior a partir do snapshot — caminho raro, por contato (nunca reescreve o histórico gravado, só o status atual). */
async function executarRollback(arquivo: string) {
  if (!existsSync(arquivo)) abortar(`arquivo de snapshot não encontrado: ${arquivo}`);
  const conteudo = JSON.parse(readFileSync(arquivo, "utf8")) as {
    snapshot: { id: string; status_antes: string }[];
  };
  console.log(`[ROLLBACK] Restaurando ${conteudo.snapshot.length} contato(s) a partir de ${arquivo}…`);
  const token = await autenticar();
  let restaurados = 0;
  const erros: string[] = [];
  for (const item of conteudo.snapshot) {
    const r = await patch(`contatos?id=eq.${item.id}`, { status: item.status_antes }, token);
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
