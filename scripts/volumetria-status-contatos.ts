/**
 * Volumetria dos status de contato — SOMENTE LEITURA, sempre.
 *
 * Insumo obrigatório do plano de migração do modelo comercial (Fase B/C): sem
 * saber quantos contatos existem em cada status, e quantos têm data confiável,
 * não há como estimar o backfill nem o impacto nos contadores.
 *
 * NÃO ESCREVE NADA. Não existe flag `--apply` neste arquivo, de propósito: ele
 * não tem nenhum caminho de código que faça POST/PATCH/DELETE. Autorizado pela
 * decisão D11 ("consulta somente leitura para levantar a volumetria real por
 * status. Não alterar nenhum dado").
 *
 * AUTENTICAÇÃO OBRIGATÓRIA. A RLS está aplicada em produção (ver
 * supabase/migrations/20260724100000_rls_exige_autenticacao.sql), então uma
 * requisição com apenas a chave publicável/anon responde HTTP 200 com corpo
 * VAZIO — nunca um erro. Um script que aceitasse isso relataria "0 contatos" e
 * pareceria bem-sucedido. Por isso aqui a ausência de sessão é ERRO FATAL, e
 * um resultado vazio também: nunca apresentar um zero suspeito como fato.
 *
 * Uso:
 *   npx tsx scripts/volumetria-status-contatos.ts
 *   npx tsx scripts/volumetria-status-contatos.ts --json > volumetria.json
 *
 * Variáveis (.env.local / .env / ambiente):
 *   VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY  (já usadas pelos outros scripts)
 *   CRM_EMAIL, CRM_SENHA                              (mesma conta do CRM web)
 */
import { existsSync, readFileSync } from "node:fs";

import {
  STATUS_ABORDAGEM_OFICIAIS,
  isStatusAbordagemReconhecido,
  normalizarStatusAbordagem,
  situacaoComercialPorStatus,
  isComunicacaoAtivaEnviada,
  isPropostaComercialObjetiva,
  isSemAbordagemComercial,
  isMensagemEnviadaOuAlem,
} from "../src/lib/crm/situacao";
import {
  estaNaCategoriaEspecialVerificacao,
  MAX_VERIFICACOES_ACEITE_CONVITE,
  MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
} from "../src/lib/crm/verificacoesAceite";
import { derivarModeloComercial, reconhecerEventoComercial } from "../src/lib/crm/modeloComercial";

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

type ContatoVolumetria = {
  id: string;
  status: string;
  responsavel_id: string | null;
  data_primeira_abordagem: string | null;
  verificacoes_convite: number | null;
};

/** GET paginado. Somente leitura — nenhuma outra função deste arquivo usa outro método HTTP. */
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

function contar<T>(itens: T[], chave: (i: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of itens) {
    const k = chave(i);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}

async function main() {
  const token = await autenticar();

  const contatos = await lerTudo<ContatoVolumetria>(
    "contatos?select=id,status,responsavel_id,data_primeira_abordagem,verificacoes_convite&order=id",
    token,
  );

  if (contatos.length === 0) {
    abortar(
      "a consulta devolveu ZERO contatos. Com RLS aplicada isso normalmente significa sessão\n" +
        "sem permissão de leitura — não um banco vazio. Nada será relatado para não afirmar um\n" +
        "número falso. Confira a conta usada em CRM_EMAIL.",
    );
  }

  // Só os contato_id que TÊM transição registrada — é a única fonte confiável de
  // data para o backfill (nunca inventar data).
  const transicoes = await lerTudo<{ contato_id: string }>(
    "historico_transicoes_status?select=contato_id",
    token,
  );
  const comHistorico = new Set(transicoes.map((t) => t.contato_id));

  // Interações COM os campos do modelo — permite derivar a evidência real e
  // comparar com o status legado. Nenhum dado pessoal é lido (sem nome, e-mail,
  // telefone, resumo): só tipo/data/canal/responsável/resultado.
  const interacoes = await lerTudo<{
    contato_id: string | null;
    tipo: string | null;
    data: string;
    canal: string | null;
    responsavel_id: string | null;
    resultado: string | null;
  }>("interacoes?select=contato_id,tipo,data,canal,responsavel_id,resultado", token);

  const porContato = new Map<string, typeof interacoes>();
  for (const i of interacoes) {
    if (!i.contato_id) continue;
    const lista = porContato.get(i.contato_id) ?? [];
    lista.push(i);
    porContato.set(i.contato_id, lista);
  }
  const comInteracao = new Set(porContato.keys());

  const total = contatos.length;
  const porStatus = contar(contatos, (c) => c.status);
  const desconhecidos = contatos.filter((c) => !isStatusAbordagemReconhecido(c.status));
  const porStatusDesconhecido = contar(desconhecidos, (c) => c.status || "(vazio)");

  const semDataConfiavel = contatos.filter(
    (c) => !comHistorico.has(c.id) && !c.data_primeira_abordagem,
  );

  const metricas = {
    total_analisado: total,
    por_status: porStatus,
    status_desconhecidos_total: desconhecidos.length,
    status_desconhecidos_detalhe: porStatusDesconhecido,
    com_historico_transicao: contatos.filter((c) => comHistorico.has(c.id)).length,
    sem_historico_transicao: contatos.filter((c) => !comHistorico.has(c.id)).length,
    sem_data_confiavel: semDataConfiavel.length,
    sem_responsavel: contatos.filter((c) => !c.responsavel_id).length,
    com_interacao_relacionada: contatos.filter((c) => comInteracao.has(c.id)).length,
    em_1a_mensagem: porStatus["1º MENSAGEM ENVIADA"] ?? 0,
    em_2a_mensagem: porStatus["2º MENSAGEM ENVIADA"] ?? 0,
    // Teto por família desde 2026-08-11 (convite=3, agendamento=2) — nunca
    // mais um `.gte` fixo (ver estaNaCategoriaEspecialVerificacao).
    verificacoes_convite_terminal: contatos.filter((c) =>
      estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status),
    ).length,
    verificacoes_convite_distribuicao: contar(contatos, (c) => String(c.verificacoes_convite ?? 0)),
  };

  // Impacto do binário canônico de abordagem (substitui a régua ternária D9).
  const antes_ja_abordados = contatos.filter((c) => isMensagemEnviadaOuAlem(c.status)).length;
  const impacto = {
    ja_abordados_antes: antes_ja_abordados,
    ja_abordados_depois: contatos.filter((c) => isComunicacaoAtivaEnviada(c.status)).length,
    sem_abordagem_comercial: contatos.filter((c) => isSemAbordagemComercial(c.status)).length,
    por_situacao_comercial: contar(contatos, (c) => situacaoComercialPorStatus(c.status)),
  };

  // ORIGEM DA EVIDÊNCIA e CONFLITOS — derivados pelo mesmo modelo que o CRM usa,
  // nunca por uma régua paralela deste script.
  const origens = { evento: 0, status: 0, ausente: 0 };
  const conflitos: {
    tipo: string;
    quantidade: number;
    exemplo_contato_id: string | null;
  }[] = [];
  let conflitoAbordagem = 0;
  let conflitoApresentacao = 0;
  let conflitoConexao = 0;
  let exemploAbordagem: string | null = null;
  let exemploApresentacao: string | null = null;
  let exemploConexao: string | null = null;
  let comEventoSemantico = 0;
  const porEventoCanonico: Record<string, number> = {};

  for (const c of contatos) {
    const inter = (porContato.get(c.id) ?? []).map((i) => ({
      tipo: i.tipo,
      data: i.data,
      canal: i.canal,
      responsavel_id: i.responsavel_id,
      resultado: i.resultado,
    }));
    for (const i of inter) {
      const evento = reconhecerEventoComercial(i.tipo);
      if (evento) {
        comEventoSemantico++;
        porEventoCanonico[evento] = (porEventoCanonico[evento] ?? 0) + 1;
      }
    }

    const m = derivarModeloComercial(
      {
        status: c.status,
        responsavel_id: c.responsavel_id,
        verificacoes_convite: c.verificacoes_convite,
      },
      inter,
    );
    origens[m.situacaoOrigem] += 1;

    // CONFLITO: a interação afirma abordagem DIRETA (proposta objetiva) e o
    // status legado nega (ou o contrário). Não é erro do dado nem do modelo —
    // é exatamente a lista que precisa de revisão manual antes de qualquer
    // backfill.
    const statusAfirmaAbordagem = isPropostaComercialObjetiva(c.status);
    if (m.abordagem.origem === "evento" && !statusAfirmaAbordagem) {
      conflitoAbordagem++;
      exemploAbordagem = exemploAbordagem ?? c.id;
    }
    if (statusAfirmaAbordagem && !m.abordagem.ocorreu) {
      conflitoAbordagem++;
      exemploAbordagem = exemploAbordagem ?? c.id;
    }
    if (m.apresentacao.origem === "evento" && c.status === "Não conectado") {
      conflitoApresentacao++;
      exemploApresentacao = exemploApresentacao ?? c.id;
    }
    if (m.conexao.aceite.origem === "evento" && c.status === "Não aceitou") {
      conflitoConexao++;
      exemploConexao = exemploConexao ?? c.id;
    }
  }
  if (conflitoAbordagem) {
    conflitos.push({
      tipo: "abordagem: interação e status discordam",
      quantidade: conflitoAbordagem,
      exemplo_contato_id: exemploAbordagem,
    });
  }
  if (conflitoApresentacao) {
    conflitos.push({
      tipo: 'apresentação registrada com status "Não conectado"',
      quantidade: conflitoApresentacao,
      exemplo_contato_id: exemploApresentacao,
    });
  }
  if (conflitoConexao) {
    conflitos.push({
      tipo: 'conexão aceita registrada com status "Não aceitou"',
      quantidade: conflitoConexao,
      exemplo_contato_id: exemploConexao,
    });
  }

  const evidencia = {
    por_origem: origens,
    interacoes_total: interacoes.length,
    interacoes_com_evento_semantico: comEventoSemantico,
    interacoes_por_evento_canonico: porEventoCanonico,
    conflitos,
  };

  if (SAIDA_JSON) {
    console.log(JSON.stringify({ metricas, impacto, evidencia }, null, 2));
    return;
  }

  console.log("=========== VOLUMETRIA DE STATUS (SOMENTE LEITURA) ===========\n");
  console.log(`Total de contatos analisados: ${total}\n`);

  console.log("--- Por status (ordem oficial) ---");
  for (const s of STATUS_ABORDAGEM_OFICIAIS) {
    const n = porStatus[s] ?? 0;
    const pct = total ? ((n / total) * 100).toFixed(1) : "0.0";
    console.log(`  ${String(n).padStart(6)}  ${pct.padStart(5)}%  ${s}`);
  }

  const fora = Object.keys(porStatus).filter(
    (s) => !(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes(s),
  );
  if (fora.length) {
    console.log(
      "\n--- Status FORA da régua oficial (hoje normalizam para o alias correspondente, ou 'Não conectado' em silêncio se desconhecido) ---",
    );
    for (const s of fora) {
      console.log(
        `  ${String(porStatus[s]).padStart(6)}  "${s}"  -> normalizaria para "${normalizarStatusAbordagem(s)}"` +
          (isStatusAbordagemReconhecido(s) ? " (alias conhecido)" : "  [DESCONHECIDO]"),
      );
    }
  } else {
    console.log("\nNenhum status fora da régua oficial.");
  }

  console.log("\n--- Insumos do backfill ---");
  console.log(`  com histórico de transição:      ${metricas.com_historico_transicao}`);
  console.log(`  SEM histórico de transição:      ${metricas.sem_historico_transicao}`);
  console.log(`  sem data confiável:              ${metricas.sem_data_confiavel}`);
  console.log(`  sem responsável:                 ${metricas.sem_responsavel}`);
  console.log(`  com interação relacionada:       ${metricas.com_interacao_relacionada}`);
  console.log(`  em "1º MENSAGEM ENVIADA":        ${metricas.em_1a_mensagem}`);
  console.log(
    `  em "2º MENSAGEM ENVIADA":        ${metricas.em_2a_mensagem}  [maioria vai para revisão manual]`,
  );
  console.log(
    `  verificacoes_convite terminal (>= ${MAX_VERIFICACOES_ACEITE_CONVITE} convite / >= ${MAX_VERIFICACOES_ACEITE_AGENDAMENTO} agendamento): ${metricas.verificacoes_convite_terminal}`,
  );
  console.log(
    `  distribuição de verificacoes_convite: ${JSON.stringify(metricas.verificacoes_convite_distribuicao)}`,
  );

  console.log("\n--- Impacto da correção conceitual de abordagem ---");
  console.log(`  "Já abordados" ANTES (mensagem ou além): ${impacto.ja_abordados_antes}`);
  console.log(`  "Já abordados" DEPOIS (binário canônico): ${impacto.ja_abordados_depois}`);
  const queda = impacto.ja_abordados_antes - impacto.ja_abordados_depois;
  console.log(
    `  queda:                                  ${queda}` +
      (impacto.ja_abordados_antes
        ? ` (${((queda / impacto.ja_abordados_antes) * 100).toFixed(1)}%)`
        : ""),
  );
  console.log(`  sem abordagem comercial:                ${impacto.sem_abordagem_comercial}`);

  console.log("\n--- Situação comercial (régua D9) ---");
  for (const [situacao, n] of Object.entries(impacto.por_situacao_comercial).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`  ${String(n).padStart(6)}  ${situacao}`);
  }

  console.log("\nNenhuma escrita foi feita. Este script não tem caminho de escrita.");
}

main().catch((err) => {
  console.error("\nFalha:", err instanceof Error ? err.message : err);
  process.exit(1);
});
