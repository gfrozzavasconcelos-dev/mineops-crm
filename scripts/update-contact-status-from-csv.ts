/**
 * Atualiza a coluna "status" (Status abordagem) de contatos JÁ EXISTENTES no
 * Supabase a partir de um CSV exportado do Notion. Não cria contatos novos,
 * não cria empresas, não apaga dados, não sobrescreve com valores vazios.
 *
 * Por segurança, roda em modo dry-run por padrão — só grava no Supabase com
 * a flag --apply explícita.
 *
 * Uso:
 *   npm run update:contact-status -- imports/notion/status_abordagem_notion.csv
 *   npm run update:contact-status -- imports/notion/status_abordagem_notion.csv --apply
 *
 * Sem argumento de caminho, usa imports/notion/status_abordagem_notion.csv por padrão.
 * Requer VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env (mesma chave
 * anônima usada pelo frontend — a tabela contatos tem RLS aberta).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseCSV } from "../src/lib/crm/csv";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "../src/lib/crm/situacao";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");
const DRY_RUN = !APLICAR;
const csvPath =
  args.find((a) => !a.startsWith("--")) ?? "imports/notion/status_abordagem_notion.csv";

// ---------------------------------------------------------------------------
// Env / Supabase REST helpers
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

async function supaGetAll<T>(table: string, select: string): Promise<T[]> {
  const pageSize = 1000;
  let offset = 0;
  const all: T[] = [];
  for (;;) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?select=${select}&order=id`, {
      headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
    });
    if (!res.ok) throw new Error(`GET ${table} falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as T[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

/** Atualiza SOMENTE a coluna status de um contato existente, por id. */
async function supaUpdateStatus(id: string, status: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

/**
 * GAP 3 corrigido (auditoria de histórico operacional, 2026-08-25): este
 * script fazia PATCH direto de contatos.status sem nunca gravar
 * historico_transicoes_status — ao contrário de
 * scripts/backfill-abordado-para-em-nutricao.ts, o padrão correto já
 * existente no repositório. Best-effort: uma falha aqui nunca desfaz o PATCH
 * já confirmado, só entra na lista de erros de histórico reportada ao final.
 */
async function supaInsertHistorico(
  contatoId: string,
  empresaId: string | null,
  statusAnterior: string,
  statusNovo: string,
): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/historico_transicoes_status`, {
    method: "POST",
    headers: restHeaders,
    body: JSON.stringify({
      contato_id: contatoId,
      empresa_id: empresaId,
      status_anterior: statusAnterior,
      status_novo: statusNovo,
      responsavel_id: null,
      origem_alteracao: "importacao",
      observacao:
        "Atualização de status a partir de CSV do Notion (update-contact-status-from-csv.ts).",
    }),
  });
  if (!res.ok)
    throw new Error(
      `POST historico_transicoes_status (contato ${contatoId}) falhou: ${res.status} ${await res.text()}`,
    );
}

/** Roda até `limit` promessas simultâneas, preservando a ordem dos resultados. */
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

// ---------------------------------------------------------------------------
// Reconhecimento de colunas (aceita variações de nome, igual ao import-contatos.ts)
// ---------------------------------------------------------------------------
function normalizeKey(v: string): string {
  return v.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
}

function resolveHeader(headers: string[], candidates: string[]): string | null {
  const wanted = candidates.map(normalizeKey);
  return headers.find((h) => wanted.includes(normalizeKey(h))) ?? null;
}

const COL_CANDIDATES = {
  nome: ["Nome", "Name"],
  empresa: ["Empresa", "Empresa vinculada", "Empresa atual", "Nome da empresa", "Company"],
  cargo: ["Cargo", "Título", "Title", "Posição", "Position"],
  linkedin: ["LinkedIn", "linkedin_url", "LinkedIn URL", "Link", "URL"],
  email: ["Email", "E-mail", "email", "e-mail"],
  status: ["Status abordagem", "status_abordagem", "Status", "Status da abordagem"],
};

// ---------------------------------------------------------------------------
// Normalização de campos (Escopo 4)
// ---------------------------------------------------------------------------
function collapseSpaces(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}

/** Remove protocolo, subdomínio (www/br/...), barra final e query string do LinkedIn. */
function normalizeLinkedin(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let v = collapseSpaces(raw);
  if (!v) return null;
  try {
    v = decodeURIComponent(v);
  } catch {
    /* mantém como está se não for percent-encoding válido */
  }
  v = v.toLowerCase();
  v = v.replace(/^https?:\/\//, "");
  v = v.replace(/^[a-z0-9-]+\.linkedin\.com/, "linkedin.com");
  v = v.split("?")[0].split("#")[0];
  v = v.replace(/\/+$/, "");
  return v || null;
}

/** Minúsculas, sem acento, espaços colapsados — usado para nome/cargo/empresa. */
function normalizeTexto(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const semLinks = raw.replace(/https?:\/\/\S+/gi, " ");
  const v = semLinks.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return v || null;
}

/** Minúsculas + trim — usado para e-mail (2ª prioridade de correspondência, entre LinkedIn e Nome+Empresa). */
function normalizeEmail(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  return v || null;
}

// ---------------------------------------------------------------------------
// Padronização de Status abordagem — usa a régua oficial centralizada em
// situacao.ts (normalizarStatusAbordagem/isStatusAbordagemReconhecido), a mesma
// usada pela interface, pela importação e pelo script de normalização geral.
// SEM fallback para "Não conectado" aqui: status não reconhecido não
// atualiza o contato, só avisa (comportamento intencional deste script).
// ---------------------------------------------------------------------------
function mapStatus(raw: string): { status: string | null; recognized: boolean } {
  if (!raw.trim() || !isStatusAbordagemReconhecido(raw)) return { status: null, recognized: false };
  return { status: normalizarStatusAbordagem(raw), recognized: true };
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------
type LinhaCsv = {
  linha: number;
  nome: string;
  nomeNorm: string | null;
  empresaRaw: string | null;
  empresaNorm: string | null;
  cargoRaw: string | null;
  cargoNorm: string | null;
  linkedinRaw: string | null;
  linkedinNorm: string | null;
  emailRaw: string | null;
  emailNorm: string | null;
  statusRaw: string;
};
type ContatoDb = {
  id: string;
  nome: string;
  status: string;
  linkedin: string | null;
  email: string | null;
  cargo: string | null;
  empresa_id: string | null;
};
type EmpresaDb = { id: string; nome: string };

type MetodoMatch = "linkedin" | "email" | "nome+empresa" | "nome+cargo+empresa";
type Acao =
  | "atualizar"
  | "sem-alteracao"
  | "ambiguo"
  | "nao-encontrado"
  | "status-nao-reconhecido"
  | "dados-insuficientes";

type Resultado = {
  linha: number;
  nome: string;
  empresaCsv: string | null;
  linkedin: string | null;
  statusCsvRaw: string;
  statusCsvMapeado: string | null;
  statusAtual?: string | null;
  metodo: MetodoMatch | null;
  contatoId: string | null;
  contatoEmpresaId?: string | null;
  acao: Acao;
  detalhe?: string;
};

async function main() {
  console.log(
    `${DRY_RUN ? "[DRY-RUN] " : ""}Atualizando Status abordagem a partir de: ${csvPath}\n`,
  );

  if (!existsSync(csvPath)) {
    console.error(`Arquivo não encontrado: ${csvPath}`);
    process.exit(1);
  }
  const text = readFileSync(csvPath, "utf8");
  const rows = parseCSV(text);
  console.log(`Linhas lidas: ${rows.length}`);
  if (rows.length === 0) {
    console.log("Nenhuma linha para processar.");
    return;
  }

  const headers = Object.keys(rows[0]);
  const colNome = resolveHeader(headers, COL_CANDIDATES.nome);
  const colEmpresa = resolveHeader(headers, COL_CANDIDATES.empresa);
  const colCargo = resolveHeader(headers, COL_CANDIDATES.cargo);
  const colLinkedin = resolveHeader(headers, COL_CANDIDATES.linkedin);
  const colEmail = resolveHeader(headers, COL_CANDIDATES.email);
  const colStatus = resolveHeader(headers, COL_CANDIDATES.status);

  console.log("Colunas reconhecidas:", {
    nome: colNome,
    empresa: colEmpresa,
    cargo: colCargo,
    linkedin: colLinkedin,
    email: colEmail,
    status: colStatus,
  });

  if (!colNome || !colStatus) {
    console.error(
      `Colunas obrigatórias não encontradas (Nome / Status abordagem). Colunas disponíveis no CSV: ${headers.join(", ")}`,
    );
    process.exit(1);
  }
  if (!colLinkedin && !colEmpresa) {
    console.error(
      "Nem LinkedIn nem Empresa foram encontrados no CSV — não há como identificar contatos com segurança. Abortando.",
    );
    process.exit(1);
  }

  // --- Parse + normalização das linhas ---------------------------------------
  const linhas: LinhaCsv[] = rows.map((row, idx) => {
    const nome = collapseSpaces(row[colNome] ?? "");
    const empresaRaw = colEmpresa ? collapseSpaces(row[colEmpresa] ?? "") || null : null;
    const cargoRaw = colCargo ? collapseSpaces(row[colCargo] ?? "") || null : null;
    const linkedinRaw = colLinkedin ? collapseSpaces(row[colLinkedin] ?? "") || null : null;
    const emailRaw = colEmail ? collapseSpaces(row[colEmail] ?? "") || null : null;
    return {
      linha: idx + 2,
      nome,
      nomeNorm: normalizeTexto(nome),
      empresaRaw,
      empresaNorm: normalizeTexto(empresaRaw),
      cargoRaw,
      cargoNorm: normalizeTexto(cargoRaw),
      linkedinRaw,
      linkedinNorm: normalizeLinkedin(linkedinRaw),
      emailRaw,
      emailNorm: normalizeEmail(emailRaw),
      statusRaw: colStatus ? (row[colStatus] ?? "") : "",
    };
  });

  // --- Carrega contatos e empresas existentes ---------------------------------
  console.log("\nConsultando contatos existentes no Supabase…");
  const contatosDb = await supaGetAll<ContatoDb>(
    "contatos",
    "id,nome,status,linkedin,email,cargo,empresa_id",
  );
  const empresasDb = await supaGetAll<EmpresaDb>("empresas", "id,nome");
  const empresaNomeById = new Map(empresasDb.map((e) => [e.id, normalizeTexto(e.nome)]));
  console.log(`Contatos no banco: ${contatosDb.length} | Empresas no banco: ${empresasDb.length}`);

  const porLinkedin = new Map<string, ContatoDb[]>();
  const porEmail = new Map<string, ContatoDb[]>();
  const porNomeEmpresa = new Map<string, ContatoDb[]>();
  for (const c of contatosDb) {
    const linkNorm = normalizeLinkedin(c.linkedin);
    if (linkNorm) {
      (porLinkedin.get(linkNorm) ?? porLinkedin.set(linkNorm, []).get(linkNorm)!).push(c);
    }
    const emailNorm = normalizeEmail(c.email);
    if (emailNorm) {
      (porEmail.get(emailNorm) ?? porEmail.set(emailNorm, []).get(emailNorm)!).push(c);
    }
    const nomeNorm = normalizeTexto(c.nome);
    const empNorm = empresaNomeById.get(c.empresa_id ?? "") ?? null;
    if (nomeNorm && empNorm) {
      const key = `${nomeNorm}|${empNorm}`;
      (porNomeEmpresa.get(key) ?? porNomeEmpresa.set(key, []).get(key)!).push(c);
    }
  }

  // --- Matching + decisão por linha (Escopo 3, 5, 8) --------------------------
  const resultados: Resultado[] = [];
  for (const l of linhas) {
    const base = {
      linha: l.linha,
      nome: l.nome,
      empresaCsv: l.empresaRaw,
      linkedin: l.linkedinRaw,
      statusCsvRaw: l.statusRaw,
      statusCsvMapeado: null as string | null,
    };

    // Linha sem dado mínimo para identificar o contato com segurança (sem nome,
    // sem LinkedIn e sem e-mail) — ignorada antes de qualquer tentativa de match.
    if (!l.nome && !l.linkedinNorm && !l.emailNorm) {
      resultados.push({ ...base, metodo: null, contatoId: null, acao: "dados-insuficientes" });
      continue;
    }

    const { status: statusMapeado, recognized } = mapStatus(l.statusRaw);
    base.statusCsvMapeado = statusMapeado;

    let candidatos: ContatoDb[] = [];
    let metodo: MetodoMatch | null = null;

    if (l.linkedinNorm) {
      candidatos = porLinkedin.get(l.linkedinNorm) ?? [];
      if (candidatos.length >= 1) metodo = "linkedin";
    }
    // 2ª prioridade: e-mail, só quando LinkedIn não encontrou candidato.
    if (candidatos.length === 0 && l.emailNorm) {
      candidatos = porEmail.get(l.emailNorm) ?? [];
      if (candidatos.length >= 1) metodo = "email";
    }
    if (candidatos.length === 0 && l.nomeNorm && l.empresaNorm) {
      const key = `${l.nomeNorm}|${l.empresaNorm}`;
      const porNomeEmp = porNomeEmpresa.get(key) ?? [];
      if (porNomeEmp.length > 1 && l.cargoNorm) {
        const filtrados = porNomeEmp.filter((c) => normalizeTexto(c.cargo) === l.cargoNorm);
        if (filtrados.length >= 1) {
          candidatos = filtrados;
          metodo = "nome+cargo+empresa";
        } else {
          candidatos = porNomeEmp;
          metodo = "nome+empresa";
        }
      } else if (porNomeEmp.length >= 1) {
        candidatos = porNomeEmp;
        metodo = "nome+empresa";
      }
    }

    if (candidatos.length === 0) {
      resultados.push({ ...base, metodo: null, contatoId: null, acao: "nao-encontrado" });
      continue;
    }
    if (candidatos.length > 1) {
      resultados.push({
        ...base,
        metodo,
        contatoId: null,
        acao: "ambiguo",
        detalhe: `${candidatos.length} contatos candidatos`,
      });
      continue;
    }

    const contato = candidatos[0];
    if (!recognized) {
      resultados.push({
        ...base,
        statusAtual: contato.status,
        metodo,
        contatoId: contato.id,
        contatoEmpresaId: contato.empresa_id,
        acao: "status-nao-reconhecido",
      });
      continue;
    }
    if (statusMapeado === contato.status) {
      resultados.push({
        ...base,
        statusAtual: contato.status,
        metodo,
        contatoId: contato.id,
        contatoEmpresaId: contato.empresa_id,
        acao: "sem-alteracao",
      });
      continue;
    }
    resultados.push({
      ...base,
      statusAtual: contato.status,
      metodo,
      contatoId: contato.id,
      contatoEmpresaId: contato.empresa_id,
      acao: "atualizar",
    });
  }

  // --- Relatório (Escopo 6 / 9) ------------------------------------------------
  const porMetodo = (m: MetodoMatch) =>
    resultados.filter((r) => r.metodo === m && r.acao !== "nao-encontrado").length;
  const porAcao = (a: Acao) => resultados.filter((r) => r.acao === a).length;
  const statusNaoReconhecidos = new Map<string, number>();
  resultados
    .filter((r) => r.acao === "status-nao-reconhecido")
    .forEach((r) => {
      statusNaoReconhecidos.set(
        r.statusCsvRaw,
        (statusNaoReconhecidos.get(r.statusCsvRaw) ?? 0) + 1,
      );
    });
  const linhasValidas = rows.length - porAcao("dados-insuficientes");
  const totalEncontrados =
    porMetodo("linkedin") +
    porMetodo("email") +
    porMetodo("nome+empresa") +
    porMetodo("nome+cargo+empresa");

  console.log("\n================ RESUMO DO MATCHING ================");
  console.log(`Total de linhas lidas:                 ${rows.length}`);
  console.log(`Linhas válidas (com dado p/ identificar): ${linhasValidas}`);
  console.log(`Ignoradas por dados insuficientes:     ${porAcao("dados-insuficientes")}`);
  console.log(`Total de contatos encontrados:         ${totalEncontrados}`);
  console.log(`  - por LinkedIn:                      ${porMetodo("linkedin")}`);
  console.log(`  - por E-mail:                        ${porMetodo("email")}`);
  console.log(`  - por Nome + Empresa:                ${porMetodo("nome+empresa")}`);
  console.log(`  - por Nome + Cargo + Empresa:        ${porMetodo("nome+cargo+empresa")}`);
  console.log(`Não encontrados:                       ${porAcao("nao-encontrado")}`);
  console.log(`Ambíguos (não serão tocados):          ${porAcao("ambiguo")}`);
  console.log(`Status inválidos/não reconhecidos:     ${porAcao("status-nao-reconhecido")}`);
  console.log(`Seriam atualizados:                    ${porAcao("atualizar")}`);
  console.log(`Sem alteração (já estão corretos):     ${porAcao("sem-alteracao")}`);

  if (statusNaoReconhecidos.size > 0) {
    console.log("\nValores de status não reconhecidos (amostra, ordenados por frequência):");
    Array.from(statusNaoReconhecidos.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .forEach(([valor, qtd]) => console.log(`  - "${valor}": ${qtd} linha(s)`));
  }

  const ambiguos = resultados.filter((r) => r.acao === "ambiguo");
  if (ambiguos.length > 0) {
    console.log("\nAmbíguos (amostra):");
    ambiguos
      .slice(0, 10)
      .forEach((r) =>
        console.log(`  - Linha ${r.linha}: ${r.nome} | ${r.empresaCsv ?? "—"} | ${r.detalhe}`),
      );
  }

  const paraAtualizar = resultados.filter((r) => r.acao === "atualizar");
  console.log(
    `\nAmostra das alterações previstas (${Math.min(15, paraAtualizar.length)} de ${paraAtualizar.length}):`,
  );
  paraAtualizar.slice(0, 15).forEach((r) => {
    console.log(
      `  ${r.nome} | ${r.empresaCsv ?? "—"} | ${r.statusAtual} → ${r.statusCsvMapeado} | atualizar (${r.metodo})`,
    );
  });

  // --- Log em arquivo (pasta ignorada pelo git) --------------------------------
  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/update-status-${DRY_RUN ? "dryrun" : "real"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        csvPath,
        dryRun: DRY_RUN,
        linhasLidas: rows.length,
        linhasValidas,
        resumo: {
          totalEncontrados,
          porLinkedin: porMetodo("linkedin"),
          porEmail: porMetodo("email"),
          porNomeEmpresa: porMetodo("nome+empresa"),
          porNomeCargoEmpresa: porMetodo("nome+cargo+empresa"),
          dadosInsuficientes: porAcao("dados-insuficientes"),
          naoEncontrados: porAcao("nao-encontrado"),
          ambiguos: porAcao("ambiguo"),
          statusNaoReconhecido: porAcao("status-nao-reconhecido"),
          atualizar: porAcao("atualizar"),
          semAlteracao: porAcao("sem-alteracao"),
        },
        statusNaoReconhecidos: Object.fromEntries(statusNaoReconhecidos),
        resultados,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (DRY_RUN) {
    console.log(
      "\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para atualizar de verdade.",
    );
    return;
  }

  // --- Atualização real (Escopo 8) --------------------------------------------
  console.log(`\nGravando ${paraAtualizar.length} atualizações de status no Supabase…`);
  let atualizados = 0;
  let historicoOk = 0;
  const errosGravacao: { linha: number; nome: string; motivo: string }[] = [];
  const errosHistorico: { linha: number; nome: string; motivo: string }[] = [];

  await pMap(paraAtualizar, 8, async (r, i) => {
    try {
      await supaUpdateStatus(r.contatoId!, r.statusCsvMapeado!);
      atualizados++;
      // Best-effort (GAP 3 corrigido, 2026-08-25): falha aqui nunca desfaz o
      // PATCH já confirmado — só entra em errosHistorico, reportado ao final.
      try {
        await supaInsertHistorico(
          r.contatoId!,
          r.contatoEmpresaId ?? null,
          r.statusAtual!,
          r.statusCsvMapeado!,
        );
        historicoOk++;
      } catch (eHist) {
        errosHistorico.push({
          linha: r.linha,
          nome: r.nome,
          motivo: eHist instanceof Error ? eHist.message : String(eHist),
        });
      }
    } catch (e) {
      errosGravacao.push({
        linha: r.linha,
        nome: r.nome,
        motivo: e instanceof Error ? e.message : String(e),
      });
    }
    if ((i + 1) % 200 === 0) console.log(`  … ${i + 1}/${paraAtualizar.length} processados`);
  });

  console.log("\n================ RESULTADO DA ATUALIZAÇÃO ================");
  console.log(`Contatos atualizados:      ${atualizados}`);
  console.log(`Sem alteração:             ${porAcao("sem-alteracao")}`);
  console.log(`Não encontrados:           ${porAcao("nao-encontrado")}`);
  console.log(`Ambíguos (ignorados):      ${porAcao("ambiguo")}`);
  console.log(`Status não reconhecido:    ${porAcao("status-nao-reconhecido")}`);
  console.log(`Erros de gravação:         ${errosGravacao.length}`);
  console.log(`Histórico gravado:         ${historicoOk}`);
  console.log(`Erros de gravação (hist.): ${errosHistorico.length}`);
  if (errosGravacao.length > 0) {
    console.log("Erros de gravação (amostra):");
    errosGravacao
      .slice(0, 10)
      .forEach((e) => console.log(`  - Linha ${e.linha} (${e.nome}): ${e.motivo}`));
  }
  if (errosHistorico.length > 0) {
    console.log("Erros de histórico (amostra):");
    errosHistorico
      .slice(0, 10)
      .forEach((e) => console.log(`  - Linha ${e.linha} (${e.nome}): ${e.motivo}`));
  }

  const resultPath = `${logDir}/update-status-real-result-${stamp}.json`;
  writeFileSync(
    resultPath,
    JSON.stringify({ atualizados, errosGravacao, historicoOk, errosHistorico }, null, 2),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha na atualização:", e);
  process.exit(1);
});
