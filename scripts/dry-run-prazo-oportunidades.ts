/**
 * Dry-run (somente leitura, nunca grava nada) para o diagnóstico de "Prazo de
 * oportunidades e negociações" — levanta, com dados reais, o que a Seção
 * "DADOS EXISTENTES" da tarefa pediu, ANTES de decidir aplicar a migration
 * supabase/migrations/20260713110000_prazo_oportunidades_negocios.sql.
 *
 * Nunca copia data_prevista_fechamento para proximo_followup — só conta.
 *
 * Uso: npx tsx scripts/dry-run-prazo-oportunidades.ts
 */
import { existsSync, readFileSync } from "node:fs";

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

const restHeaders = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` };

const ETAPAS_OPORTUNIDADE_ENCERRADAS = new Set(["Ganho", "Perdido"]);
const STATUS_NEGOCIO_ENCERRADO = new Set(["Ganha", "Perdida"]);

async function getAll<T>(tabela: string, select: string): Promise<T[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: T[] = [];
  for (;;) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/${tabela}?select=${encodeURIComponent(select)}&order=id`,
      {
        headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
      },
    );
    if (!res.ok) throw new Error(`GET ${tabela} falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as T[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

function hojeISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type Oportunidade = {
  id: string;
  etapa: string;
  proxima_acao: string | null;
  data_prevista_fechamento: string | null;
};
type Negocio = {
  id: string;
  status: string;
  proximo_followup: string | null;
  data_prevista_fechamento: string | null;
};

async function main() {
  const hoje = hojeISO();
  const oportunidades = await getAll<Oportunidade>(
    "oportunidades",
    "id,etapa,proxima_acao,data_prevista_fechamento",
  );
  const negocios = await getAll<Negocio>(
    "negocios",
    "id,status,proximo_followup,data_prevista_fechamento",
  );

  const opsAtivas = oportunidades.filter((o) => !ETAPAS_OPORTUNIDADE_ENCERRADAS.has(o.etapa));
  const opsEncerradas = oportunidades.length - opsAtivas.length;
  const negAtivos = negocios.filter((n) => !STATUS_NEGOCIO_ENCERRADO.has(n.status));
  const negEncerrados = negocios.length - negAtivos.length;

  console.log("================ DRY-RUN: PRAZO DE OPORTUNIDADES E NEGOCIAÇÕES ================\n");
  console.log(
    `Total de oportunidades: ${oportunidades.length} (ativas: ${opsAtivas.length}, encerradas: ${opsEncerradas})`,
  );
  console.log(
    `Total de negócios:      ${negocios.length} (ativos: ${negAtivos.length}, encerrados: ${negEncerrados})`,
  );

  console.log("\n--- Oportunidades ativas ---");
  console.log(
    `Com "proxima_acao" (texto) preenchido: ${opsAtivas.filter((o) => o.proxima_acao?.trim()).length}`,
  );
  console.log(
    `Com "data_prevista_fechamento" preenchida (data POTENCIALMENTE reutilizável, NÃO copiada automaticamente): ${opsAtivas.filter((o) => o.data_prevista_fechamento).length}`,
  );
  console.log(
    `Sem NENHUMA data operacional hoje (proximo_followup não existe ainda no schema — 100% cairiam em "sem próxima ação" até a migration ser aplicada e o campo preenchido): ${opsAtivas.length}`,
  );

  console.log("\n--- Negócios ativos ---");
  console.log(
    `Com "proximo_followup" (data) preenchido — já é a data operacional certa hoje: ${negAtivos.filter((n) => n.proximo_followup).length}`,
  );
  console.log(`Sem "proximo_followup": ${negAtivos.filter((n) => !n.proximo_followup).length}`);
  console.log(
    `Com "data_prevista_fechamento" preenchida (forecast, NUNCA usar como próxima ação): ${negAtivos.filter((n) => n.data_prevista_fechamento).length}`,
  );

  const negHoje = negAtivos.filter((n) => n.proximo_followup === hoje).length;
  const negAtrasados = negAtivos.filter(
    (n) => n.proximo_followup && n.proximo_followup < hoje,
  ).length;
  const negSemData = negAtivos.filter((n) => !n.proximo_followup).length;
  console.log("\n--- Projeção em Atividades de hoje/atrasadas (com o schema ATUAL) ---");
  console.log(`Negócios que ficariam em "Hoje":      ${negHoje}`);
  console.log(`Negócios que ficariam em "Atrasadas":  ${negAtrasados}`);
  console.log(`Negócios sem data (pendência a avisar, nunca escondida): ${negSemData}`);
  console.log(
    `Oportunidades que ficariam em "Hoje"/"Atrasadas": 0 de ${opsAtivas.length} (proximo_followup não existe ainda — todas cairiam em "sem próxima ação")`,
  );

  console.log("\n[DRY-RUN] Nenhum dado foi gravado. Nenhuma coluna nova existe ainda no banco.");
  console.log(
    "[DRY-RUN] Não copiar data_prevista_fechamento para proximo_followup — são conceitos diferentes (forecast vs. acompanhamento operacional).",
  );
}

main().catch((e) => {
  console.error("Falha no dry-run de prazo de oportunidades/negócios:", e);
  process.exit(1);
});
