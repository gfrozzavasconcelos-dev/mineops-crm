/**
 * Backup emergencial dos dados comerciais acessíveis no Supabase atual.
 *
 * Contexto: o projeto Supabase em uso não tem hoje um dono com acesso administrativo
 * confirmado (dashboard/CLI). Este script existe para reduzir o risco de perda de dados
 * enquanto o acesso não é recuperado — usa SOMENTE a chave anônima já usada pelo app
 * (a mesma do .env), nunca a service role key, e faz apenas leitura (GET). Não cria,
 * atualiza, apaga ou altera nada no Supabase.
 *
 * Exporta cada tabela conhecida (ver TABELAS abaixo, inferidas do código/types.ts) em
 * lotes de 1000 linhas via .range(), contornando o limite padrão do PostgREST, e salva
 * CSV + JSON por tabela em backups/supabase-current/<timestamp>/ (pasta no .gitignore).
 * Gera também um relatório (backup-report.json) com contagens, erros e tabelas
 * inacessíveis — não altera nada em caso de erro numa tabela, apenas registra e segue
 * para a próxima.
 *
 * Uso:
 *   npm run backup:supabase
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { toCSV } from "../src/lib/crm/csv";

// ---------------------------------------------------------------------------
// Env — só lê para conectar, nunca imprime valores (Escopo: não expor credenciais)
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
// OLD_SUPABASE_URL/OLD_SUPABASE_KEY (variável de ambiente pura, sem precisar de
// .env) têm prioridade — convenção da migração para o Supabase da empresa (EC
// Data). VITE_SUPABASE_URL/VITE_SUPABASE_PUBLISHABLE_KEY continuam funcionando
// como antes, para não quebrar o uso local já estabelecido deste script.
const SUPABASE_URL =
  process.env.OLD_SUPABASE_URL || process.env.VITE_SUPABASE_URL || fileEnv.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.OLD_SUPABASE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  fileEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error(
    "Faltam variáveis de ambiente OLD_SUPABASE_URL / OLD_SUPABASE_KEY (ou VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY). Nenhum valor será impresso.",
  );
  process.exit(1);
}

// Confirma que estamos exportando do projeto que o CRM usa hoje (CRM EC
// Projetos, desde a troca de projeto Supabase) — não bloqueia (backup é só
// leitura), mas avisa alto se a URL resolvida não bater, para não gerar um
// backup do projeto errado por engano.
const PROJETO_ESPERADO_HOJE = "biwzcyeziuggvnsvyyks";
if (!SUPABASE_URL.includes(PROJETO_ESPERADO_HOJE)) {
  console.warn(
    `AVISO: a URL resolvida não contém o project ref esperado hoje (${PROJETO_ESPERADO_HOJE} / CRM EC Projetos). ` +
      "Confirme que OLD_SUPABASE_URL (ou VITE_SUPABASE_URL) está correta antes de confiar neste backup.",
  );
}

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
};

// ---------------------------------------------------------------------------
// Tabelas comerciais conhecidas — inferidas de src/integrations/supabase/types.ts
// e das chamadas supabase.from() no código (ver docs/supabase-schema-inferido.md).
// Somente leitura: select=* paginado, sem insert/update/delete/upsert.
// ---------------------------------------------------------------------------
const TABELAS = [
  "empresas",
  "contatos",
  "responsaveis",
  "interacoes",
  "tarefas",
  "oportunidades",
  "negocios",
  "negocios_contatos",
  "modelos_mensagem",
  "config_listas",
] as const;

type ResultadoTabela = {
  tabela: string;
  acessivel: boolean;
  totalRegistros: number;
  erro: string | null;
  observacao: string | null;
};

/** Busca todas as linhas de uma tabela em lotes de 1000 via Range, só leitura (GET). */
async function fetchAllRows(table: string): Promise<Record<string, unknown>[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: Record<string, unknown>[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=*`, {
      headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    const page = (await res.json()) as Record<string, unknown>[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function main() {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = `backups/supabase-current/${stamp}`;
  mkdirSync(outDir, { recursive: true });

  console.log(`Backup emergencial (somente leitura) — saída em: ${outDir}\n`);

  const resultados: ResultadoTabela[] = [];

  for (const tabela of TABELAS) {
    process.stdout.write(`Exportando "${tabela}"… `);
    try {
      const rows = await fetchAllRows(tabela);
      writeFileSync(`${outDir}/${tabela}.json`, JSON.stringify(rows, null, 2), "utf8");
      writeFileSync(`${outDir}/${tabela}.csv`, toCSV(rows), "utf8");
      console.log(`ok (${rows.length} registro${rows.length === 1 ? "" : "s"})`);
      resultados.push({
        tabela,
        acessivel: true,
        totalRegistros: rows.length,
        erro: null,
        observacao: null,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const semPermissao = /401|403/.test(msg);
      const naoExiste = /404|PGRST20[45]|does not exist|schema cache/i.test(msg);
      console.log(
        `FALHOU (${naoExiste ? "tabela não existe / não está no schema cache" : semPermissao ? "sem permissão" : "erro"})`,
      );
      resultados.push({
        tabela,
        acessivel: false,
        totalRegistros: 0,
        erro: msg,
        observacao: naoExiste
          ? "Tabela não encontrada no schema cache do PostgREST — provavelmente migration não aplicada no banco ao vivo."
          : semPermissao
            ? "Acesso negado com a chave anônima atual — possível policy de RLS bloqueando leitura."
            : null,
      });
    }
  }

  const relatorio = {
    geradoEm: new Date().toISOString(),
    pastaSaida: outDir,
    totalTabelasTentadas: TABELAS.length,
    totalTabelasAcessiveis: resultados.filter((r) => r.acessivel).length,
    totalTabelasInacessiveis: resultados.filter((r) => !r.acessivel).length,
    resultados,
  };
  writeFileSync(`${outDir}/backup-report.json`, JSON.stringify(relatorio, null, 2), "utf8");

  console.log("\n================ RESUMO DO BACKUP ================");
  resultados.forEach((r) => {
    console.log(
      r.acessivel
        ? `  ${r.tabela.padEnd(20)} ${String(r.totalRegistros).padStart(6)} registros`
        : `  ${r.tabela.padEnd(20)} INACESSÍVEL — ${r.observacao ?? r.erro}`,
    );
  });
  console.log(`\nRelatório salvo em: ${outDir}/backup-report.json`);
  console.log(`Arquivos CSV/JSON salvos em: ${outDir}/`);
  console.log("\nLembrete: esta pasta está no .gitignore (backups/) — nunca deve ser commitada.");
}

main().catch((e) => {
  console.error("Falha no backup:", e instanceof Error ? e.message : e);
  process.exit(1);
});
