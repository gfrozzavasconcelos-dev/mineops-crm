/**
 * Diagnóstico do fluxo de escrita de `interacoes` — SOMENTE LEITURA, sempre.
 *
 * Responde, sem gravar nada, se as ações rápidas vão funcionar:
 *   - existe sessão autenticada?
 *   - o usuário tem responsável ATIVO correspondente em `responsaveis`?
 *   - a policy de `interacoes` permite ler (e, por simetria da policy
 *     `for all ... with check (auth.uid() is not null)`, inserir)?
 *   - o payload que as ações rápidas montariam passa na validação do domínio?
 *   - quantos contatos estão sem responsável, e como se distribuem?
 *
 * NÃO EXECUTA INSERT. Não existe caminho de escrita neste arquivo: só GET.
 * Um insert de teste alteraria dado real de produção, o que exige autorização
 * explícita e um contato descartável indicado pelo usuário.
 *
 * PRIVACIDADE: nenhum e-mail, nome de pessoa, telefone ou id de contato é
 * impresso. Só contagens e respostas sim/não.
 *
 * Uso:
 *   npx tsx scripts/diagnostico-interacoes.ts
 *   npx tsx scripts/diagnostico-interacoes.ts --json
 *
 * Variáveis (.env.local): VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY,
 * CRM_EMAIL, CRM_SENHA.
 */
import { existsSync, readFileSync } from "node:fs";

import {
  prepararRegistroInteracao,
  chaveIdempotenciaInteracao,
  ACOES_RAPIDAS,
} from "../src/lib/crm/registrarInteracao";

const SAIDA_JSON = process.argv.slice(2).includes("--json");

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
const pegar = (n: string) => process.env[n] || envLocal[n] || envBase[n];

const SUPABASE_URL = pegar("VITE_SUPABASE_URL");
const SUPABASE_KEY = pegar("VITE_SUPABASE_PUBLISHABLE_KEY");
const CRM_EMAIL = pegar("CRM_EMAIL");
const CRM_SENHA = pegar("CRM_SENHA");

function abortar(msg: string): never {
  console.error(`\nERRO: ${msg}`);
  process.exit(1);
}

if (!SUPABASE_URL || !SUPABASE_KEY)
  abortar("faltam VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY.");
if (!CRM_EMAIL || !CRM_SENHA) {
  abortar(
    "faltam CRM_EMAIL / CRM_SENHA em .env.local. A RLS exige sessão; sem login o Supabase\n" +
      "responde 200 com corpo vazio e o diagnóstico seria falso.",
  );
}

async function autenticar(): Promise<string> {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SUPABASE_KEY!, "Content-Type": "application/json" },
    body: JSON.stringify({ email: CRM_EMAIL, password: CRM_SENHA }),
  });
  if (!res.ok) abortar(`login falhou (${res.status}).`);
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) abortar("login não devolveu access_token.");
  return json.access_token;
}

/** GET. Único método HTTP usado neste arquivo. */
async function ler<T>(
  caminho: string,
  token: string,
): Promise<{ ok: boolean; status: number; dados: T[] }> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${caminho}`, {
    headers: { apikey: SUPABASE_KEY!, Authorization: `Bearer ${token}` },
  });
  if (!res.ok) return { ok: false, status: res.status, dados: [] };
  return { ok: true, status: res.status, dados: (await res.json()) as T[] };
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
    if (!res.ok) abortar(`GET ${caminho} falhou: ${res.status}`);
    const pagina = (await res.json()) as T[];
    todos.push(...pagina);
    if (pagina.length < pageSize) break;
    offset += pageSize;
  }
  return todos;
}

function contar<T>(itens: T[], chave: (i: T) => string): Record<string, number> {
  const o: Record<string, number> = {};
  for (const i of itens) {
    const k = chave(i);
    o[k] = (o[k] ?? 0) + 1;
  }
  return o;
}

async function main() {
  const token = await autenticar();
  const emailUsuario = String(CRM_EMAIL).toLowerCase().trim();

  // --- 1. Responsável do usuário autenticado -------------------------------
  const resps = await lerTudo<{ id: string; nome: string; email: string | null; ativo: boolean }>(
    "responsaveis?select=id,nome,email,ativo",
    token,
  );
  const meu = resps.find((r) => r.ativo && (r.email ?? "").toLowerCase().trim() === emailUsuario);
  const inativoComMesmoEmail = resps.find(
    (r) => !r.ativo && (r.email ?? "").toLowerCase().trim() === emailUsuario,
  );

  // --- 2. Leitura de interacoes (prova de que a policy deixa a sessão entrar)
  const leituraInteracoes = await ler<{ id: string }>("interacoes?select=id&limit=1", token);
  const totalInteracoes = await lerTudo<{ id: string }>("interacoes?select=id", token);

  // --- 3. Validação do payload SEM gravar ----------------------------------
  const agora = new Date().toISOString();
  const contatoFicticio = "00000000-0000-0000-0000-000000000000";
  const simulacoes = ACOES_RAPIDAS.map((tipo) => {
    const r = prepararRegistroInteracao({
      contatoId: contatoFicticio,
      tipo,
      data: agora,
      responsavelId: meu?.id ?? null,
    });
    return {
      tipo,
      valido: r.ok,
      motivo: r.ok ? null : r.erro,
      chave: r.ok ? r.chaveIdempotencia : null,
    };
  });
  const semResponsavelBloqueia = prepararRegistroInteracao({
    contatoId: contatoFicticio,
    tipo: "apresentacao_enviada",
    data: agora,
    responsavelId: null,
  });

  // --- 4. Contatos sem responsável (Fase 4: diagnóstico) -------------------
  const contatos = await lerTudo<{
    id: string;
    status: string;
    responsavel_id: string | null;
    empresa_id: string | null;
    prioridade: string;
    fonte: string | null;
    created_at: string;
  }>("contatos?select=id,status,responsavel_id,empresa_id,prioridade,fonte,created_at", token);

  const semResp = contatos.filter((c) => !c.responsavel_id);
  const semRespComEmpresa = semResp.filter((c) => c.empresa_id).length;

  const diagnostico = {
    responsavel_encontrado: Boolean(meu),
    responsavel_inativo_com_mesmo_email: Boolean(inativoComMesmoEmail),
    responsaveis_ativos_total: resps.filter((r) => r.ativo).length,
    leitura_interacoes_ok: leituraInteracoes.ok,
    leitura_interacoes_status: leituraInteracoes.status,
    interacoes_existentes: totalInteracoes.length,
    payload_valido_todas_acoes: simulacoes.every((s) => s.valido),
    acoes_simuladas: simulacoes.length,
    bloqueio_sem_responsavel_funciona: !semResponsavelBloqueia.ok,
    contatos_total: contatos.length,
    contatos_sem_responsavel: semResp.length,
    contatos_sem_responsavel_com_empresa: semRespComEmpresa,
    sem_responsavel_por_status: contar(semResp, (c) => c.status),
    sem_responsavel_por_prioridade: contar(semResp, (c) => c.prioridade),
    sem_responsavel_por_fonte: contar(semResp, (c) => c.fonte || "(sem fonte)"),
    sem_responsavel_por_ano_criacao: contar(semResp, (c) => String(c.created_at).slice(0, 7)),
  };

  if (SAIDA_JSON) {
    console.log(JSON.stringify(diagnostico, null, 2));
    return;
  }

  const sn = (b: boolean) => (b ? "SIM" : "NÃO");

  console.log("====== DIAGNÓSTICO DO FLUXO DE INTERAÇÕES (SOMENTE LEITURA) ======\n");
  console.log("--- Pré-requisitos da escrita ---");
  console.log(
    `  Responsável ATIVO para o usuário autenticado: ${sn(diagnostico.responsavel_encontrado)}`,
  );
  if (!diagnostico.responsavel_encontrado && diagnostico.responsavel_inativo_com_mesmo_email) {
    console.log("    ATENÇÃO: existe responsável com este e-mail, mas INATIVO — reative-o.");
  }
  console.log(
    `  Responsáveis ativos cadastrados:              ${diagnostico.responsaveis_ativos_total}`,
  );
  console.log(
    `  Policy de interacoes permite a sessão ler:    ${sn(diagnostico.leitura_interacoes_ok)} (HTTP ${diagnostico.leitura_interacoes_status})`,
  );
  console.log(
    `  Interações já existentes na base:             ${diagnostico.interacoes_existentes}`,
  );
  console.log(
    `  Payload válido para as ${diagnostico.acoes_simuladas} ações rápidas:      ${sn(diagnostico.payload_valido_todas_acoes)}`,
  );
  console.log(
    `  Bloqueio sem responsável funciona:            ${sn(diagnostico.bloqueio_sem_responsavel_funciona)}`,
  );

  console.log("\n--- Simulação de payload (NADA foi gravado) ---");
  for (const s of simulacoes) {
    console.log(`  ${s.valido ? "ok " : "BLOQ"} ${s.tipo}${s.motivo ? ` — ${s.motivo}` : ""}`);
  }
  console.log(
    `  Chave de idempotência de exemplo: ${chaveIdempotenciaInteracao("<contato>", "apresentacao_enviada", agora)}`,
  );

  console.log("\n--- Contatos sem responsável (Fase 4) ---");
  console.log(`  total de contatos:            ${diagnostico.contatos_total}`);
  console.log(`  sem responsável:              ${diagnostico.contatos_sem_responsavel}`);
  console.log(
    `  destes, com empresa vinculada:${String(diagnostico.contatos_sem_responsavel_com_empresa).padStart(6)}`,
  );
  console.log("  por status:");
  for (const [k, v] of Object.entries(diagnostico.sem_responsavel_por_status).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`    ${String(v).padStart(6)}  ${k}`);
  }
  console.log("  por prioridade:");
  for (const [k, v] of Object.entries(diagnostico.sem_responsavel_por_prioridade).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`    ${String(v).padStart(6)}  ${k}`);
  }
  console.log("  por origem:");
  for (const [k, v] of Object.entries(diagnostico.sem_responsavel_por_fonte)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)) {
    console.log(`    ${String(v).padStart(6)}  ${k}`);
  }

  console.log("\n--- Conclusão ---");
  const pronto =
    diagnostico.responsavel_encontrado &&
    diagnostico.leitura_interacoes_ok &&
    diagnostico.payload_valido_todas_acoes;
  console.log(
    pronto
      ? "  Pré-requisitos atendidos. Falta APENAS o teste de escrita real, que exige\n" +
          "  autorização explícita e um contato descartável indicado pelo usuário."
      : "  Há bloqueio nos pré-requisitos — ver acima. Escrita não deve ser tentada.",
  );
  console.log("\nNenhuma escrita foi feita. Este script não tem caminho de escrita.");
}

main().catch((err) => {
  console.error("\nFalha:", err instanceof Error ? err.message : err);
  process.exit(1);
});
