/**
 * Backfill autorizado explicitamente (tarefa de 2026-08-12) em TODOS os
 * contatos existentes:
 *   1) SIMUL8 incluído em `servicos_produtos`, preservando qualquer outro
 *      valor já presente (nunca substitui o array inteiro).
 *   2) `responsavel_id` = Guilherme (resolvido por nome em `responsaveis`,
 *      nunca por UUID hardcoded).
 *
 * PRÉ-REQUISITO confirmado nesta tarefa por leitura direta do schema real
 * (`GET /rest/v1/contatos?select=id,servicos_produtos` -> HTTP 200): a coluna
 * `contatos.servicos_produtos` JÁ EXISTE no banco de produção — a migration
 * 20260717090000_contatos_servicos_produtos.sql já está aplicada, apesar de
 * `SERVICOS_PRODUTOS_DISPONIVEL` continuar `false` em schemaFlags.ts.
 *
 * AUTENTICAÇÃO OBRIGATÓRIA. RLS exige sessão autenticada — sem login, o
 * Supabase responde 200 com corpo vazio e este script relataria 0 contatos
 * (falso). Mesmo padrão de scripts/volumetria-status-contatos.ts.
 *
 * SET-BASED, sem N+1: os contatos são agrupados em memória pelo valor ATUAL
 * de `servicos_produtos` (poucos grupos distintos na prática) e cada grupo
 * recebe UM único PATCH em lote, filtrado pela igualdade exata do array —
 * nunca um UPDATE por contato. `responsavel_id` é OUTRO único PATCH em lote.
 *
 * Uso (dry-run por padrão — nunca grava nada sem --apply):
 *   npx tsx scripts/backfill-simul8-responsavel-guilherme.ts
 *   npx tsx scripts/backfill-simul8-responsavel-guilherme.ts --apply
 *   npx tsx scripts/backfill-simul8-responsavel-guilherme.ts --rollback imports/notion/logs/<arquivo>.json
 *
 * Rollback: toda execução --apply grava um snapshot (id + valores ANTERIORES)
 * em imports/notion/logs/ (fora do Git) ANTES de gravar qualquer alteração —
 * `--rollback <arquivo>` lê esse snapshot e devolve cada contato ao estado
 * anterior, contato por contato (caminho raro, não precisa ser set-based).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizarArrayServicosProduto } from "../src/lib/crm/constants";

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

/** Array literal Postgres a partir de um array JS de strings — escapa aspas, nunca usado com valores vindos do usuário final. */
function pgArrayLiteral(valores: string[]): string {
  const escapados = valores.map((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
  return `{${escapados.join(",")}}`;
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

type Responsavel = { id: string; nome: string; ativo: boolean };
type Contato = { id: string; servicos_produtos: string[] | null; responsavel_id: string | null };

/**
 * Resolve "Guilherme" por nome — nunca UUID hardcoded. Casa a PRIMEIRA
 * palavra do nome (case/acento-insensível) com "guilherme", para não casar
 * sobrenomes de terceiros que apenas contenham a substring em outro lugar.
 * Zero ou 2+ correspondências: devolve null (quem chama decide não seguir
 * com o backfill de responsável, sem tentar escolher sozinho).
 */
function resolverGuilherme(responsaveis: Responsavel[]): { id: string; nome: string } | null {
  const normalizar = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  const candidatos = responsaveis.filter((r) => normalizar(r.nome).split(/\s+/)[0] === "guilherme");
  if (candidatos.length !== 1) return null;
  return { id: candidatos[0].id, nome: candidatos[0].nome };
}

function main() {
  if (ARQUIVO_ROLLBACK) return executarRollback(ARQUIVO_ROLLBACK);
  return executarBackfill();
}

async function executarBackfill() {
  const inicio = Date.now();
  console.log(`${APLICAR ? "[REAL] " : "[DRY-RUN] "}Backfill SIMUL8 + responsável Guilherme em todos os contatos…\n`);

  const token = await autenticar();

  const responsaveis = await lerTudo<Responsavel>("responsaveis?select=id,nome,ativo&order=nome", token);
  const guilherme = resolverGuilherme(responsaveis);
  if (!guilherme) {
    const candidatosNomes = responsaveis
      .filter((r) => r.nome.toLowerCase().includes("guilherme"))
      .map((r) => r.nome);
    console.log(
      `AVISO: não foi possível resolver "Guilherme" de forma inequívoca em \`responsaveis\` ` +
        `(${candidatosNomes.length} candidato(s) encontrado(s): ${candidatosNomes.join(", ") || "nenhum"}). ` +
        `O backfill de responsável NÃO será executado — este é um bloqueio específico, reportado ao final.`,
    );
  } else {
    console.log(`Responsável resolvido: "${guilherme.nome}" (id confirmado, não impresso por padrão de log).`);
  }

  const contatos = await lerTudo<Contato>("contatos?select=id,servicos_produtos,responsavel_id&order=id", token);
  if (contatos.length === 0) {
    abortar(
      "a consulta devolveu ZERO contatos. Com RLS aplicada isso normalmente significa sessão\n" +
        "sem permissão de leitura — não um banco vazio. Nada será alterado. Confira CRM_EMAIL/CRM_SENHA.",
    );
  }

  // --------------------------------------------------------------------
  // PRÉVIA — Seção 7/14 do pedido. Só leitura até aqui.
  // --------------------------------------------------------------------
  const semServicoProduto = contatos.filter((c) => (c.servicos_produtos ?? []).length === 0);
  const jaSimul8 = contatos.filter((c) => (c.servicos_produtos ?? []).includes("SIMUL8"));
  const semSimul8 = contatos.filter((c) => !(c.servicos_produtos ?? []).includes("SIMUL8"));
  const comOutrosServicos = contatos.filter(
    (c) => (c.servicos_produtos ?? []).some((v) => v !== "SIMUL8"),
  );

  const jaGuilherme = guilherme ? contatos.filter((c) => c.responsavel_id === guilherme.id) : [];
  const semResponsavel = contatos.filter((c) => !c.responsavel_id);
  const comOutroResponsavel = guilherme
    ? contatos.filter((c) => c.responsavel_id && c.responsavel_id !== guilherme.id)
    : contatos.filter((c) => c.responsavel_id);

  console.log("\n================ PRÉVIA (SOMENTE LEITURA) ================");
  console.log(`Total de contatos: ${contatos.length}`);
  console.log("\nSIMUL8 (servicos_produtos):");
  console.log(`  já contêm SIMUL8:            ${jaSimul8.length}`);
  console.log(`  sem SIMUL8 (serão alterados): ${semSimul8.length}`);
  console.log(`  com outros serviços/produtos: ${comOutrosServicos.length}`);
  console.log(`  vazios/nulos:                 ${semServicoProduto.length}`);
  console.log("\nResponsável:");
  console.log(`  já Guilherme:                 ${jaGuilherme.length}`);
  console.log(`  sem responsável:              ${semResponsavel.length}`);
  console.log(`  com outro responsável:        ${comOutroResponsavel.length}`);
  console.log(
    `  serão alterados para Guilherme: ${guilherme ? semResponsavel.length + comOutroResponsavel.length : "BLOQUEADO (Guilherme não resolvido)"}`,
  );

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const previaPath = `${logDir}/backfill-simul8-guilherme-${APLICAR ? "real" : "dryrun"}-previa-${stamp}.json`;
  writeFileSync(
    previaPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        aplicado: APLICAR,
        totalContatos: contatos.length,
        guilhermeResolvido: guilherme ? { nome: guilherme.nome } : null,
        simul8: {
          jaSimul8: jaSimul8.length,
          semSimul8: semSimul8.length,
          comOutrosServicos: comOutrosServicos.length,
          vaziosNulos: semServicoProduto.length,
        },
        responsavel: {
          jaGuilherme: jaGuilherme.length,
          semResponsavel: semResponsavel.length,
          comOutroResponsavel: comOutroResponsavel.length,
        },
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
  const snapshot = contatos
    .filter((c) => semSimul8.includes(c) || (guilherme && (semResponsavel.includes(c) || comOutroResponsavel.includes(c))))
    .map((c) => ({
      id: c.id,
      servicos_produtos_antes: c.servicos_produtos ?? [],
      responsavel_id_antes: c.responsavel_id,
    }));
  const snapshotPath = `${logDir}/backfill-simul8-guilherme-snapshot-${stamp}.json`;
  writeFileSync(snapshotPath, JSON.stringify({ geradoEm: new Date().toISOString(), snapshot }, null, 2), "utf8");
  console.log(`\nSnapshot de rollback salvo em: ${snapshotPath} (${snapshot.length} contato(s))`);

  // --------------------------------------------------------------------
  // BACKFILL SIMUL8 — agrupado pelo valor ATUAL de servicos_produtos (set-based, sem N+1).
  // --------------------------------------------------------------------
  console.log("\nGravando SIMUL8 em servicos_produtos…");
  const grupos = new Map<string, { atual: string[]; count: number }>();
  for (const c of semSimul8) {
    const atual = c.servicos_produtos ?? [];
    const chave = JSON.stringify(atual);
    const g = grupos.get(chave) ?? { atual, count: 0 };
    g.count++;
    grupos.set(chave, g);
  }
  let simul8Atualizados = 0;
  const erros: { escopo: string; motivo: string }[] = [];
  for (const [, grupo] of grupos) {
    const alvo = normalizarArrayServicosProduto([...grupo.atual, "SIMUL8"]);
    const filtroAtual = encodeURIComponent(pgArrayLiteral(grupo.atual));
    const r = await patch(
      `contatos?servicos_produtos=eq.${filtroAtual}`,
      { servicos_produtos: alvo },
      token,
    );
    if (!r.ok) erros.push({ escopo: `servicos_produtos=${JSON.stringify(grupo.atual)}`, motivo: `${r.status} ${r.texto}` });
    else simul8Atualizados += grupo.count;
  }

  // --------------------------------------------------------------------
  // BACKFILL RESPONSÁVEL — um único PATCH em lote (nunca se Guilherme não foi resolvido).
  // --------------------------------------------------------------------
  let responsavelAtualizados = 0;
  if (guilherme) {
    console.log("Gravando responsável = Guilherme…");
    const filtro = `or=(responsavel_id.is.null,responsavel_id.neq.${guilherme.id})`;
    const r = await patch(`contatos?${filtro}`, { responsavel_id: guilherme.id }, token);
    if (!r.ok) erros.push({ escopo: "responsavel_id", motivo: `${r.status} ${r.texto}` });
    else responsavelAtualizados = semResponsavel.length + comOutroResponsavel.length;
  } else {
    console.log("Responsável NÃO alterado — Guilherme não pôde ser resolvido de forma inequívoca (ver aviso acima).");
  }

  // --------------------------------------------------------------------
  // VALIDAÇÃO PÓS-BACKFILL — Seção 14 do pedido.
  // --------------------------------------------------------------------
  const depois = await lerTudo<Contato>("contatos?select=id,servicos_produtos,responsavel_id&order=id", token);
  const semSimul8Depois = depois.filter((c) => !(c.servicos_produtos ?? []).includes("SIMUL8")).length;
  const consultoriaPerdida = contatos.filter(
    (antes) =>
      (antes.servicos_produtos ?? []).includes("Consultoria") &&
      !(depois.find((d) => d.id === antes.id)?.servicos_produtos ?? []).includes("Consultoria"),
  ).length;
  const comGuilhermeDepois = guilherme ? depois.filter((c) => c.responsavel_id === guilherme.id).length : 0;
  const semResponsavelDepois = depois.filter((c) => !c.responsavel_id).length;
  const comOutroResponsavelDepois = guilherme
    ? depois.filter((c) => c.responsavel_id && c.responsavel_id !== guilherme.id).length
    : depois.filter((c) => c.responsavel_id).length;

  console.log("\n================ VALIDAÇÃO PÓS-BACKFILL ================");
  console.log(`Total de contatos (antes/depois): ${contatos.length} / ${depois.length}`);
  console.log(`SIMUL8 atualizados nesta execução: ${simul8Atualizados}`);
  console.log(`Sem SIMUL8 depois (esperado 0):     ${semSimul8Depois}`);
  console.log(`Consultoria perdida (esperado 0):   ${consultoriaPerdida}`);
  if (guilherme) {
    console.log(`Responsável atualizados nesta execução: ${responsavelAtualizados}`);
    console.log(`Com Guilherme depois (esperado = total): ${comGuilhermeDepois}`);
    console.log(`Sem responsável depois (esperado 0):     ${semResponsavelDepois}`);
    console.log(`Com outro responsável depois (esperado 0): ${comOutroResponsavelDepois}`);
  }
  if (erros.length > 0) {
    console.log(`\nERROS (${erros.length}):`);
    erros.forEach((e) => console.log(`  - ${e.escopo}: ${e.motivo}`));
  }

  const resultadoPath = `${logDir}/backfill-simul8-guilherme-resultado-${stamp}.json`;
  writeFileSync(
    resultadoPath,
    JSON.stringify(
      {
        geradoEm: new Date().toISOString(),
        simul8Atualizados,
        responsavelAtualizados,
        semSimul8Depois,
        consultoriaPerdida,
        comGuilhermeDepois,
        semResponsavelDepois,
        comOutroResponsavelDepois,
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

/** Desfaz um --apply anterior a partir do snapshot (id + valores ANTERIORES) — caminho raro, por contato. */
async function executarRollback(arquivo: string) {
  if (!existsSync(arquivo)) abortar(`arquivo de snapshot não encontrado: ${arquivo}`);
  const conteudo = JSON.parse(readFileSync(arquivo, "utf8")) as {
    snapshot: { id: string; servicos_produtos_antes: string[]; responsavel_id_antes: string | null }[];
  };
  console.log(`[ROLLBACK] Restaurando ${conteudo.snapshot.length} contato(s) a partir de ${arquivo}…`);
  const token = await autenticar();
  let restaurados = 0;
  const erros: string[] = [];
  for (const item of conteudo.snapshot) {
    const r = await patch(
      `contatos?id=eq.${item.id}`,
      { servicos_produtos: item.servicos_produtos_antes, responsavel_id: item.responsavel_id_antes },
      token,
    );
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
