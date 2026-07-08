/**
 * Importa o backup emergencial (gerado por scripts/backup-supabase-data.ts) para o
 * NOVO projeto Supabase (mineops-crm). É uma cópia estrutural 1:1: cada linha é
 * inserida com o mesmo `id` que tinha no banco antigo, então todos os relacionamentos
 * (empresa_id, responsavel_id, contato_id, negocio_id) continuam válidos sem precisar
 * de nenhum remapeamento — o destino está vazio (schema recém-criado pelas migrations),
 * então não há necessidade do matching por LinkedIn/e-mail usado nos scripts de CSV.
 *
 * Segurança:
 * - Dry-run é o padrão; só grava de verdade com --apply.
 * - Lê a conexão de .env.local (prioridade) com fallback para .env, e ABORTA se a URL
 *   resolvida for a do Supabase antigo — nunca escreve no projeto errado por engano.
 * - Usa apenas a chave anônima/publishable (mesma usada pelo app), nunca service role.
 * - Insere com on_conflict=id + resolution=ignore-duplicates: rodar de novo não duplica
 *   nada, apenas ignora linhas cujo id já existe no destino.
 * - Nunca lê nem cita imports/notion (CSV do Notion) — fonte aqui é só o backup do
 *   Supabase antigo.
 *
 * Uso:
 *   npm run migrate:new-supabase                          (dry-run, usa o backup mais recente)
 *   npm run migrate:new-supabase -- --backup <pasta>       (dry-run, backup específico)
 *   npm run migrate:new-supabase -- --apply                (grava de verdade)
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalizarStatusAbordagem } from "../src/lib/crm/situacao";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const APLICAR = args.includes("--apply");
const DRY_RUN = !APLICAR;
const backupArgIdx = args.indexOf("--backup");
const backupOverride = backupArgIdx >= 0 ? args[backupArgIdx + 1] : null;

// ---------------------------------------------------------------------------
// Env — .env.local tem prioridade sobre .env (mesma convenção do Vite). Nunca
// imprime valores. Aborta se resolver para o projeto antigo por engano.
// ---------------------------------------------------------------------------
const OLD_PROJECT_REF = "kiokoitfuruyzlmshkza";

function loadDotEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const env = { ...loadDotEnvFile(".env"), ...loadDotEnvFile(".env.local") };
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL;
const SUPABASE_KEY = process.env.VITE_SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Faltam VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (verifique .env.local).");
  process.exit(1);
}
if (SUPABASE_URL.includes(OLD_PROJECT_REF)) {
  console.error(
    `ABORTADO: a conexão resolvida aponta para o Supabase ANTIGO (${OLD_PROJECT_REF}). ` +
    `Crie/edite .env.local com a URL do novo projeto (mineops-crm) antes de rodar este script.`,
  );
  process.exit(1);
}

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

// ---------------------------------------------------------------------------
// Localizar backup mais recente em backups/supabase-current/
// ---------------------------------------------------------------------------
function localizarBackupMaisRecente(): string {
  const base = "backups/supabase-current";
  if (!existsSync(base)) throw new Error(`Pasta de backup não encontrada: ${base}. Rode "npm run backup:supabase" primeiro.`);
  const pastas = readdirSync(base, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
  if (pastas.length === 0) throw new Error(`Nenhum backup encontrado em ${base}. Rode "npm run backup:supabase" primeiro.`);
  return `${base}/${pastas[pastas.length - 1]}`;
}

const backupDir = backupOverride ?? localizarBackupMaisRecente();

// ---------------------------------------------------------------------------
// Ordem segura de importação (respeita dependências de chave estrangeira)
// ---------------------------------------------------------------------------
const ORDEM_TABELAS = [
  "responsaveis",
  "empresas",
  "config_listas",
  "modelos_mensagem",
  "contatos",
  "oportunidades",
  "negocios",
  "negocios_contatos",
  "interacoes",
  "tarefas",
] as const;

// Campos obrigatórios mínimos por tabela — linhas sem eles são inválidas e não
// devem ser importadas (mesma régua de NOT NULL das migrations).
const CAMPOS_OBRIGATORIOS: Record<string, string[]> = {
  responsaveis: ["id", "nome"],
  empresas: ["id", "nome"],
  config_listas: ["id", "tipo", "valor"],
  modelos_mensagem: ["id", "nome", "texto"],
  contatos: ["id", "nome", "cargo"],
  oportunidades: ["id", "nome"],
  negocios: ["id", "nome"],
  negocios_contatos: ["id", "negocio_id", "contato_id"],
  interacoes: ["id"],
  tarefas: ["id", "titulo"],
};

type Row = Record<string, unknown>;

// Colunas geradas pelo Postgres (GENERATED ALWAYS AS ... STORED) — nunca podem ser
// enviadas num INSERT, o valor é sempre recalculado a partir de outra coluna da mesma
// linha. Ver supabase/migrations/20260706225833_*.sql (empresas.nome_normalizado).
const COLUNAS_GERADAS: Record<string, string[]> = {
  empresas: ["nome_normalizado"],
};

function removerColunasGeradas(tabela: string, row: Row): Row {
  const geradas = COLUNAS_GERADAS[tabela];
  if (!geradas) return row;
  const copia = { ...row };
  for (const col of geradas) delete copia[col];
  return copia;
}

type ResultadoTabela = {
  tabela: string;
  presenteNoBackup: boolean;
  totalNoBackup: number;
  validos: number;
  invalidos: number;
  inseridos: number;
  jaExistiam: number;
  erros: { motivo: string; amostraId?: unknown }[];
};

function lerTabelaDoBackup(tabela: string): Row[] | null {
  const caminho = `${backupDir}/${tabela}.json`;
  if (!existsSync(caminho)) return null;
  const raw = readFileSync(caminho, "utf8");
  return JSON.parse(raw) as Row[];
}

function validarLinha(tabela: string, row: Row): string | null {
  const obrigatorios = CAMPOS_OBRIGATORIOS[tabela] ?? [];
  for (const campo of obrigatorios) {
    const v = row[campo];
    if (v === null || v === undefined || v === "") return `Campo obrigatório ausente: ${campo}`;
  }
  return null;
}

/** contatos: reforça a régua oficial de status e zera canais_conversa (não existia no backup). */
function normalizarContato(row: Row): Row {
  return {
    ...row,
    status: normalizarStatusAbordagem(row.status as string | null),
    canais_conversa: [],
  };
}

async function inserirLote(tabela: string, rows: Row[]): Promise<{ inseridos: number; jaExistiam: number; erros: { motivo: string; amostraId?: unknown }[] }> {
  if (rows.length === 0) return { inseridos: 0, jaExistiam: 0, erros: [] };
  const BATCH = 500;
  let inseridos = 0;
  let linhasEmLotesComErro = 0;
  const erros: { motivo: string; amostraId?: unknown }[] = [];

  for (let i = 0; i < rows.length; i += BATCH) {
    const lote = rows.slice(i, i + BATCH).map((r) => removerColunasGeradas(tabela, r));
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${tabela}?on_conflict=id`, {
      method: "POST",
      headers: { ...restHeaders, Prefer: "resolution=ignore-duplicates,return=representation" },
      body: JSON.stringify(lote),
    });
    if (!res.ok) {
      const body = await res.text();
      erros.push({ motivo: `HTTP ${res.status}: ${body.slice(0, 500)}`, amostraId: lote[0]?.id });
      linhasEmLotesComErro += lote.length;
      continue;
    }
    const inseridosNoLote = (await res.json()) as Row[];
    inseridos += inseridosNoLote.length;
  }
  // "resolution=ignore-duplicates" não informa quantos foram ignorados por já existir —
  // deduzimos pela diferença entre enviados, efetivamente inseridos e linhas em lotes com erro.
  const jaExistiam = rows.length - inseridos - linhasEmLotesComErro;
  return { inseridos, jaExistiam: Math.max(0, jaExistiam), erros };
}

async function main() {
  console.log(`${DRY_RUN ? "[DRY-RUN] " : ""}Importando backup de: ${backupDir}`);
  console.log(`Destino: ${SUPABASE_URL}\n`);

  const resultados: ResultadoTabela[] = [];

  for (const tabela of ORDEM_TABELAS) {
    const rowsBrutas = lerTabelaDoBackup(tabela);
    if (rowsBrutas === null) {
      console.log(`"${tabela}": não presente no backup — ignorando (aceitável).`);
      resultados.push({ tabela, presenteNoBackup: false, totalNoBackup: 0, validos: 0, invalidos: 0, inseridos: 0, jaExistiam: 0, erros: [] });
      continue;
    }

    const validas: Row[] = [];
    const invalidasMotivos: { motivo: string; amostraId?: unknown }[] = [];
    for (const row of rowsBrutas) {
      const erro = validarLinha(tabela, row);
      if (erro) {
        invalidasMotivos.push({ motivo: erro, amostraId: row.id });
        continue;
      }
      validas.push(tabela === "contatos" ? normalizarContato(row) : row);
    }

    console.log(`"${tabela}": ${rowsBrutas.length} no backup, ${validas.length} válidas, ${invalidasMotivos.length} inválidas`);

    if (DRY_RUN) {
      resultados.push({
        tabela, presenteNoBackup: true, totalNoBackup: rowsBrutas.length,
        validos: validas.length, invalidos: invalidasMotivos.length,
        inseridos: 0, jaExistiam: 0, erros: invalidasMotivos,
      });
      continue;
    }

    const { inseridos, jaExistiam, erros } = await inserirLote(tabela, validas);
    console.log(`  → gravados: ${inseridos}, já existiam: ${jaExistiam}, erros: ${erros.length}`);
    resultados.push({
      tabela, presenteNoBackup: true, totalNoBackup: rowsBrutas.length,
      validos: validas.length, invalidos: invalidasMotivos.length,
      inseridos, jaExistiam, erros: [...invalidasMotivos, ...erros],
    });
  }

  // --- Relatório (pasta ignorada pelo git — dentro de backups/) ----------------
  const logDir = "backups/import-logs";
  mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/import-${DRY_RUN ? "dryrun" : "real"}-${stamp}.json`;
  writeFileSync(logPath, JSON.stringify({ backupDir, destino: SUPABASE_URL, dryRun: DRY_RUN, resultados }, null, 2), "utf8");

  console.log("\n================ RESUMO ================");
  resultados.forEach((r) => {
    if (!r.presenteNoBackup) { console.log(`  ${r.tabela.padEnd(20)} ausente no backup`); return; }
    console.log(
      DRY_RUN
        ? `  ${r.tabela.padEnd(20)} ${String(r.validos).padStart(6)} seriam importados (${r.invalidos} inválidos)`
        : `  ${r.tabela.padEnd(20)} ${String(r.inseridos).padStart(6)} importados, ${r.jaExistiam} já existiam, ${r.erros.length} erros`,
    );
  });
  console.log(`\nRelatório salvo em: ${logPath}`);
  if (DRY_RUN) console.log("\n[DRY-RUN] Nenhum dado foi gravado. Rode com --apply para importar de verdade.");
}

main().catch((e) => {
  console.error("Falha na importação:", e instanceof Error ? e.message : e);
  process.exit(1);
});
