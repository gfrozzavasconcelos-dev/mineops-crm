/**
 * Importa contatos de um CSV exportado do Notion para o Supabase do CRM.
 *
 * Uso (padrão é SEMPRE dry-run — nenhum dado é gravado sem --apply explícito,
 * mesma convenção de todos os outros scripts de escrita do repositório, ex.:
 * update-contact-status-from-csv.ts, normalize-status-abordagem.ts,
 * import-to-new-supabase.ts, os backfill-*.ts — corrigido nesta auditoria,
 * antes era o inverso aqui: gravava por padrão, exigia --dry-run p/ simular):
 *   npm run import:contatos -- imports/notion/contatos_lovable.csv
 *   npm run import:contatos -- imports/notion/contatos_lovable.csv --apply
 *
 * Sem argumento de caminho, usa imports/notion/contatos_lovable.csv por padrão.
 * Requer VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY no .env (mesma chave
 * anônima usada pelo frontend — as tabelas contatos/empresas têm RLS aberta).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { parseCSV } from "../src/lib/crm/csv";
import { classificarAreaContato, normalizarCanaisConversa } from "../src/lib/crm/classify";
import { isValidUrl } from "../src/lib/crm/format";
import { extrairSlugLinkedin } from "../src/lib/crm/dedupe";
import { normalizarStatusAbordagem, isStatusAbordagemReconhecido } from "../src/lib/crm/situacao";
import {
  resolverResponsavelPorPrimeiroNome,
  RESPONSAVEL_PADRAO_IMPORTACAO_NOME,
} from "../src/lib/crm/responsaveis";
import {
  classificarLoteMinimo,
  resolverCabecalhosMinimo,
  type LinhaBrutaMinima,
  type ContatoExistenteMinimo,
  type EmpresaExistenteMinima,
  type ResultadoLinhaMinima,
} from "../src/lib/crm/importMinimo";

// ---------------------------------------------------------------------------
// CLI args
// ---------------------------------------------------------------------------
const args = process.argv.slice(2);
// Padrão SEMPRE dry-run — precisa de --apply explícito para gravar de verdade
// (bug real corrigido nesta auditoria: a lógica estava invertida em relação a
// todo o resto do repositório, gravando por padrão sem flag nenhuma).
const APLICAR = args.includes("--apply");
const DRY_RUN = !APLICAR;
// --minimo: importação mínima (nome/cargo/empresa/e-mail/telefone apenas — ver
// rodarImportacaoMinima). Aceita 1+ caminhos de CSV; sem --minimo, o
// comportamento é EXATAMENTE o de antes (só o primeiro caminho, ou o default).
const MODO_MINIMO = args.includes("--minimo");
const csvPathsArg = args.filter((a) => !a.startsWith("--"));
const csvPath = csvPathsArg[0] ?? "imports/notion/contatos_lovable.csv";
const csvPaths = MODO_MINIMO ? (csvPathsArg.length > 0 ? csvPathsArg : [csvPath]) : [csvPath];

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

async function supaInsertOne<T>(table: string, row: Record<string, unknown>): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}`, {
    method: "POST",
    headers: { ...restHeaders, Prefer: "return=representation" },
    body: JSON.stringify(row),
  });
  if (!res.ok) throw new Error(`POST ${table} falhou: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as T[];
  return data[0];
}

/** PATCH parcial por id — usado só pela importação mínima (--minimo) para completar campos vazios de um contato já existente, nunca para sobrescrever um valor já preenchido. */
async function supaPatchOne<T>(
  table: string,
  id: string,
  patch: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?id=eq.${encodeURIComponent(id)}`, {
    method: "PATCH",
    headers: { ...restHeaders, Prefer: "return=representation" },
    body: JSON.stringify(patch),
  });
  if (!res.ok) throw new Error(`PATCH ${table} falhou: ${res.status} ${await res.text()}`);
  const data = (await res.json()) as T[];
  return data[0];
}

// ---------------------------------------------------------------------------
// Regra obrigatória da importação (2026-08-25, pedido explícito do usuário):
// todo contato CRIADO por este script (modo padrão e --minimo) entra com
// produto de interesse SIMUL8, canal LinkedIn e responsável Guilherme —
// mesmo que o CSV traga outro valor. Guilherme é resolvido por nome contra
// `responsaveis` (nunca UUID hardcoded, ver src/lib/crm/responsaveis.ts,
// mesma regra do backfill scripts/backfill-simul8-responsavel-guilherme.ts);
// se não resolver de forma inequívoca, uma execução --apply é abortada ANTES
// de gravar qualquer coisa — nunca importa com responsável nulo/errado.
// ---------------------------------------------------------------------------
async function resolverResponsavelObrigatorio(): Promise<{ id: string; nome: string } | null> {
  const responsaveis = await supaGetAll<{ id: string; nome: string }>("responsaveis", "id,nome");
  return resolverResponsavelPorPrimeiroNome(responsaveis, RESPONSAVEL_PADRAO_IMPORTACAO_NOME);
}

// ---------------------------------------------------------------------------
// Reconhecimento de colunas (aceita variações de nome)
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
  cargo: ["Cargo", "Título", "Title", "Posição", "Position"],
  empresa: [
    "Empresa",
    "Empresa vinculada",
    "Empresa atual",
    "Nome da empresa",
    "Company",
    "Organização",
  ],
  linkedin: ["LinkedIn", "LinkedIn URL", "Link", "URL"],
  status: ["Status abordagem", "Status", "Status da abordagem"],
  dataAbordagem: [
    "1a abordagem",
    "1ª abordagem",
    "Primeira abordagem",
    "Data 1a abordagem",
    "Data primeira abordagem",
  ],
  canal: [
    "Canal",
    "Canal de conversa",
    "Canais",
    "Canais de conversa",
    "Meio de contato",
    "Canal principal",
  ],
};

// ---------------------------------------------------------------------------
// Normalização de campos — status usa a régua oficial centralizada em situacao.ts
// (normalizarStatusAbordagem), a mesma usada pela interface e pelo script de
// normalização de dados existentes.
// ---------------------------------------------------------------------------
function normalizeStatus(raw: string): { status: string; recognized: boolean; original: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { status: "Não conectado", recognized: true, original: raw };
  return {
    status: normalizarStatusAbordagem(raw),
    recognized: isStatusAbordagemReconhecido(raw),
    original: raw,
  };
}

function normalizeData(raw: string): { value: string | null; warning?: string } {
  const v = raw.trim();
  if (!v) return { value: null };
  let m = v.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return { value: `${m[1]}-${m[2]}-${m[3]}` };
  m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (m) {
    const [, d, mo, y] = m;
    return { value: `${y}-${mo.padStart(2, "0")}-${d.padStart(2, "0")}` };
  }
  const t = Date.parse(v);
  if (!Number.isNaN(t)) return { value: new Date(t).toISOString().slice(0, 10) };
  return { value: null, warning: `Data não reconhecida: "${v}"` };
}

function collapseSpaces(v: string): string {
  return v.replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------
type NormalizedContato = {
  linha: number;
  nome: string;
  cargo: string;
  empresaNome: string | null;
  linkedin: string | null;
  // Slug normalizado (contatos.linkedin_normalizado) — mesma regra de
  // chrome-extension/linkedin-utils.js (ver extrairSlugLinkedin em
  // src/lib/crm/dedupe.ts). Gravado no INSERT: sem isso, a extensão Chrome
  // (que só reconhece contatos já cadastrados por esta coluna, nunca por
  // `linkedin` cru) trata todo contato importado como "não cadastrado" até
  // alguém rodar o backfill manual (scripts/backfill-linkedin-normalizado.ts).
  linkedinSlug: string | null;
  status: string;
  data_primeira_abordagem: string | null;
  area: string;
  canaisConversa: string[];
};
type ExistenteContato = {
  id: string;
  nome: string;
  linkedin: string | null;
  linkedin_normalizado: string | null;
  empresa_id: string | null;
};
type ExistenteEmpresa = { id: string; nome: string };

/**
 * Aliases confirmados manualmente: nome como aparece no CSV → nome canônico já
 * cadastrado no CRM. Evita criar empresas duplicadas para a mesma empresa real
 * quando a grafia difere além de maiúsculas/espaços (acento, sigla, sufixo etc).
 * Revisado com o usuário antes da importação de imports/notion/contatos_lovable (1).csv.
 */
const EMPRESA_ALIASES: Record<string, string> = {
  "vale s.a.": "Vale",
  "samarco mineração": "Samarco",
  "cbmm metalurgia": "CBMM",
  "nexa resources brasil": "Nexa Resources",
  "aura minerals brasil": "Aura Minerals",
  "kinross brasil - paracatu": "Kinross Brasil",
  "ero copper brasil": "Ero Brasil",
  "bamin — bahia mineração": "BAMIN",
};

function resolveEmpresaAlias(nome: string): string {
  return EMPRESA_ALIASES[nome.toLowerCase().trim()] ?? nome;
}

// ---------------------------------------------------------------------------
// --minimo — importação mínima (nome, cargo, empresa, e-mail e/ou telefone
// apenas). NUNCA lê/grava status, área, prioridade, país, observações, fonte,
// tags — a classificação pura (classificarLoteMinimo, src/lib/crm/importMinimo.ts)
// nem aceita esses campos. Contatos já existentes só recebem PATCH dos campos
// que estavam vazios; nunca são sobrescritos. Modo completamente isolado do
// fluxo antigo (acima) — nada abaixo altera o comportamento de import:contatos
// sem --minimo.
// ---------------------------------------------------------------------------
async function rodarImportacaoMinima(
  caminhos: string[],
  guilherme: { id: string; nome: string } | null,
) {
  console.log(
    `${DRY_RUN ? "[DRY-RUN] " : ""}[MÍNIMO] Importando contatos (nome/cargo/empresa/e-mail/telefone) de: ${caminhos.join(", ")}\n`,
  );
  if (APLICAR && !guilherme) {
    console.error(
      `\nERRO: não foi possível resolver o responsável "${RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" de forma inequívoca em \`responsaveis\` — regra obrigatória da importação. Nada será gravado.`,
    );
    process.exit(1);
  }

  const linhas: LinhaBrutaMinima[] = [];
  const arquivosComErro: { caminho: string; motivo: string }[] = [];

  for (const caminho of caminhos) {
    if (!existsSync(caminho)) {
      arquivosComErro.push({ caminho, motivo: "arquivo_nao_encontrado" });
      console.error(`Arquivo não encontrado (pulado): ${caminho}`);
      continue;
    }
    const texto = readFileSync(caminho, "utf8");
    const rows = parseCSV(texto);
    if (rows.length === 0) continue;
    const headers = Object.keys(rows[0]);
    const cab = resolverCabecalhosMinimo(headers);
    if (!cab.nome) {
      arquivosComErro.push({
        caminho,
        motivo: `coluna_nome_nao_encontrada (colunas: ${headers.join(" | ")})`,
      });
      console.error(
        `Coluna "Nome" não encontrada em ${caminho}. Colunas disponíveis: ${headers.join(", ")}`,
      );
      continue;
    }
    console.log(`${caminho} — colunas reconhecidas:`, cab);
    rows.forEach((row, idx) => {
      linhas.push({
        linha: idx + 2,
        arquivoOrigem: caminho,
        nome: row[cab.nome as string] ?? "",
        cargo: cab.cargo ? (row[cab.cargo] ?? "") : "",
        empresa: cab.empresa ? (row[cab.empresa] ?? "") : "",
        email: cab.email ? (row[cab.email] ?? "") : "",
        telefone: cab.telefone ? (row[cab.telefone] ?? "") : "",
      });
    });
  }

  console.log(`\nLinhas lidas (todos os arquivos): ${linhas.length}`);
  if (linhas.length === 0) {
    console.log("Nenhuma linha para processar.");
    return;
  }

  console.log("\nConsultando contatos e empresas existentes no Supabase…");
  const existentesContatos = await supaGetAll<ContatoExistenteMinimo>(
    "contatos",
    "id,nome,email,telefone,cargo,empresa_id",
  );
  const existentesEmpresas = await supaGetAll<EmpresaExistenteMinima>("empresas", "id,nome");

  const { resultados, empresasNovas } = classificarLoteMinimo(
    linhas,
    existentesContatos,
    existentesEmpresas,
  );

  const bloqueados = resultados.filter(
    (r): r is ResultadoLinhaMinima & { tipo: "bloqueado" } => r.tipo === "bloqueado",
  );
  const novos = resultados.filter((r) => r.tipo === "novo");
  const atualizacoes = resultados.filter(
    (r): r is ResultadoLinhaMinima & { tipo: "atualizacao" } => r.tipo === "atualizacao",
  );
  const mesclados = resultados.filter((r) => r.tipo === "mesclado_no_lote");
  const atualizacoesComCampos = atualizacoes.filter(
    (r) => Object.keys(r.camposAPreencher).length > 0,
  );

  console.log("\n================ RESUMO (importação mínima) ================");
  console.log(`Linhas lidas:                    ${linhas.length}`);
  console.log(`Arquivos com erro:                ${arquivosComErro.length}`);
  console.log(`Bloqueados:                       ${bloqueados.length}`);
  console.log(`Contatos já existentes (match):   ${atualizacoes.length}`);
  console.log(`  — com campo vazio a preencher:  ${atualizacoesComCampos.length}`);
  console.log(`Contatos novos a criar:            ${novos.length}`);
  console.log(`Mesclados dentro do próprio lote:  ${mesclados.length}`);
  console.log(`Empresas novas a criar:            ${empresasNovas.length}`);
  if (arquivosComErro.length > 0) {
    console.log("\nArquivos com erro:");
    arquivosComErro.forEach((e) => console.log(`  - ${e.caminho}: ${e.motivo}`));
  }
  if (bloqueados.length > 0) {
    console.log("\nBloqueados (amostra):");
    bloqueados
      .slice(0, 15)
      .forEach((b) =>
        console.log(
          `  - Linha ${b.linha.linha} (${b.linha.arquivoOrigem}) "${b.linha.nome}": ${b.motivo}`,
        ),
      );
  }
  if (empresasNovas.length > 0) {
    console.log("\nEmpresas novas (amostra):");
    empresasNovas.slice(0, 15).forEach((n) => console.log(`  - ${n}`));
  }

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/import-minimo-${DRY_RUN ? "dryrun" : "real"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        caminhos,
        dryRun: DRY_RUN,
        linhasLidas: linhas.length,
        arquivosComErro,
        resumo: {
          bloqueados: bloqueados.length,
          existentes: atualizacoes.length,
          novos: novos.length,
          mesclados: mesclados.length,
          empresasNovas: empresasNovas.length,
        },
        resultados,
        empresasNovas,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (DRY_RUN) {
    console.log(
      "\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para importar de verdade.",
    );
    return;
  }

  // --- Importação real (--minimo, sem --dry-run) ----------------------------
  console.log("\nGravando no Supabase (importação mínima)…");
  const empresaIdCache = new Map<string, string>();
  let empresasCriadas = 0;
  let contatosCriados = 0;
  let contatosAtualizados = 0;
  const errosGravacao: { linha: number; arquivoOrigem: string; nome: string; motivo: string }[] =
    [];

  for (const r of resultados) {
    try {
      if (r.tipo === "novo") {
        let empresaId = r.empresaId;
        if (!empresaId && r.empresaNovaNome) {
          const chave = r.empresaNovaNome.toLowerCase().trim();
          if (empresaIdCache.has(chave)) {
            empresaId = empresaIdCache.get(chave)!;
          } else {
            const nova = await supaInsertOne<{ id: string }>("empresas", {
              nome: r.empresaNovaNome,
            });
            empresaId = nova.id;
            empresaIdCache.set(chave, empresaId);
            empresasCriadas++;
          }
        }
        // Só os 5 campos do CSV (Seção 6) — status/área/prioridade/fonte/tags
        // nunca entram aqui; ficam com o valor padrão já definido pelo schema.
        // servicos_produtos/canal_principal/responsavel_id SÃO fixados
        // (regra obrigatória da importação, 2026-08-25) — `guilherme` já
        // validado não-nulo no topo desta função quando APLICAR é true.
        await supaInsertOne("contatos", {
          nome: r.nome,
          cargo: r.cargo || "",
          empresa_id: empresaId,
          email: r.email,
          telefone: r.telefone,
          servicos_produtos: ["SIMUL8"],
          canal_principal: "LinkedIn",
          responsavel_id: guilherme!.id,
        });
        contatosCriados++;
      } else if (r.tipo === "atualizacao") {
        if (Object.keys(r.camposAPreencher).length === 0) continue; // nada vazio a preencher — não faz PATCH à toa
        await supaPatchOne("contatos", r.contatoExistenteId, r.camposAPreencher);
        contatosAtualizados++;
      }
      // "bloqueado" e "mesclado_no_lote" nunca geram gravação.
    } catch (e) {
      errosGravacao.push({
        linha: r.linha.linha,
        arquivoOrigem: r.linha.arquivoOrigem,
        nome: r.linha.nome,
        motivo: e instanceof Error ? e.message : String(e),
      });
    }
  }

  console.log("\n================ RESULTADO DA IMPORTAÇÃO MÍNIMA ================");
  console.log(`Contatos criados:      ${contatosCriados}`);
  console.log(`Contatos atualizados:  ${contatosAtualizados}`);
  console.log(`Empresas criadas:      ${empresasCriadas}`);
  console.log(`Bloqueados (não gravados): ${bloqueados.length}`);
  console.log(`Erros de gravação:     ${errosGravacao.length}`);
  if (errosGravacao.length > 0) {
    console.log("Erros de gravação (amostra):");
    errosGravacao
      .slice(0, 10)
      .forEach((e) =>
        console.log(`  - Linha ${e.linha} (${e.arquivoOrigem}, ${e.nome}): ${e.motivo}`),
      );
  }

  const resultPath = `${logDir}/import-minimo-real-result-${stamp}.json`;
  writeFileSync(
    resultPath,
    JSON.stringify(
      { contatosCriados, contatosAtualizados, empresasCriadas, errosGravacao },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultPath}`);
}

async function main() {
  if (MODO_MINIMO) {
    // Resolvido aqui (não dentro de rodarImportacaoMinima) para poder
    // continuar em dry-run mesmo sem responsável resolvido — só bloqueia de
    // fato quando --apply for usado (checagem no topo da função).
    const guilherme = await resolverResponsavelObrigatorio();
    await rodarImportacaoMinima(csvPaths, guilherme);
    return;
  }

  console.log(`${DRY_RUN ? "[DRY-RUN] " : ""}Importando contatos de: ${csvPath}\n`);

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
  const colCargo = resolveHeader(headers, COL_CANDIDATES.cargo);
  const colEmpresa = resolveHeader(headers, COL_CANDIDATES.empresa);
  const colLinkedin = resolveHeader(headers, COL_CANDIDATES.linkedin);
  const colStatus = resolveHeader(headers, COL_CANDIDATES.status);
  const colData = resolveHeader(headers, COL_CANDIDATES.dataAbordagem);
  const colCanal = resolveHeader(headers, COL_CANDIDATES.canal);

  if (!colNome) {
    console.error(
      `Coluna "Nome" não encontrada no CSV. Colunas disponíveis: ${headers.join(", ")}`,
    );
    process.exit(1);
  }
  console.log("Colunas reconhecidas:", {
    nome: colNome,
    cargo: colCargo,
    empresa: colEmpresa,
    linkedin: colLinkedin,
    status: colStatus,
    dataAbordagem: colData,
    canal: colCanal,
  });
  if (!colCanal) {
    console.log(
      "Nenhuma coluna de canal encontrada — canais_conversa ficará vazio para todos os contatos (não é inferido a partir de LinkedIn/telefone/e-mail).",
    );
  }

  // --- Normalização + validação -------------------------------------------------
  const validos: NormalizedContato[] = [];
  const erros: { linha: number; motivo: string }[] = [];
  const statusNaoReconhecidos = new Map<string, number>();
  const avisos: string[] = [];
  let semEmpresaCount = 0;
  let linkedinSuspeitoCount = 0;

  rows.forEach((row, idx) => {
    const linha = idx + 2; // +1 header, +1 base 1
    const nome = collapseSpaces(row[colNome] ?? "");
    if (!nome || nome.length < 2) {
      erros.push({ linha, motivo: "Nome vazio ou inválido" });
      return;
    }
    const cargo = colCargo ? collapseSpaces(row[colCargo] ?? "") : "";
    const empresaRaw = colEmpresa ? collapseSpaces(row[colEmpresa] ?? "") : "";
    const empresaNome = empresaRaw ? resolveEmpresaAlias(empresaRaw) : null;
    if (!empresaNome) semEmpresaCount++;

    const linkedin: string | null = colLinkedin ? row[colLinkedin]?.trim() || null : null;
    let linkedinSlug: string | null = null;
    if (linkedin) {
      const looksLikeLinkedin = /linkedin\.com/i.test(linkedin) || isValidUrl(linkedin);
      if (!looksLikeLinkedin) {
        linkedinSuspeitoCount++;
        avisos.push(`Linha ${linha}: LinkedIn com formato suspeito: "${linkedin}"`);
      }
      linkedinSlug = extrairSlugLinkedin(linkedin);
      if (!linkedinSlug) {
        avisos.push(
          `Linha ${linha}: LinkedIn não reconhecido como perfil de pessoa (/in/<slug>) — linkedin_normalizado ficará vazio: "${linkedin}"`,
        );
      }
    }

    const statusRaw = colStatus ? (row[colStatus] ?? "") : "";
    const { status, recognized, original } = normalizeStatus(statusRaw);
    if (!recognized) {
      statusNaoReconhecidos.set(original, (statusNaoReconhecidos.get(original) ?? 0) + 1);
    }

    const dataRaw = colData ? (row[colData] ?? "") : "";
    const { value: dataAbordagem, warning: dataWarning } = normalizeData(dataRaw);
    if (dataWarning) avisos.push(`Linha ${linha}: ${dataWarning}`);

    const area = classificarAreaContato({ cargo, areaOriginal: null });

    // Só marca canal quando o CSV tem uma coluna explícita para isso — nunca infere
    // a partir de LinkedIn/telefone/e-mail cadastrados (ver ESCOPO 10).
    const canaisConversa = colCanal ? normalizarCanaisConversa(row[colCanal] ?? "") : [];

    validos.push({
      linha,
      nome,
      cargo: cargo || "—",
      empresaNome,
      linkedin,
      linkedinSlug,
      status,
      data_primeira_abordagem: dataAbordagem,
      area,
      canaisConversa,
    });
  });

  // --- Dedupe ---------------------------------------------------------------
  console.log("\nConsultando contatos e empresas existentes no Supabase…");
  const existentesContatos = await supaGetAll<ExistenteContato>(
    "contatos",
    "id,nome,linkedin,linkedin_normalizado,empresa_id",
  );
  const existentesEmpresas = await supaGetAll<ExistenteEmpresa>("empresas", "id,nome");

  const linkedinExistente = new Set(
    existentesContatos.filter((c) => c.linkedin).map((c) => c.linkedin!.toLowerCase()),
  );
  // Slug normalizado (contatos.linkedin_normalizado) — pega variações de
  // protocolo/www/barra final/query string que o Set acima (comparação crua,
  // só lowercase) não detecta como o mesmo perfil.
  const linkedinSlugExistente = new Set(
    existentesContatos
      .filter((c) => c.linkedin_normalizado)
      .map((c) => c.linkedin_normalizado as string),
  );
  const nomeEmpresaExistente = new Set(
    existentesContatos.map((c) => `${c.nome.toLowerCase()}|${c.empresa_id ?? "sem-empresa"}`),
  );
  const empresaPorNomeNormalizado = new Map(
    existentesEmpresas.map((e) => [e.nome.toLowerCase().trim(), e]),
  );

  const duplicados: { linha: number; nome: string; motivo: string }[] = [];
  const paraImportar: NormalizedContato[] = [];
  const linkedinVistosNoBatch = new Set<string>();
  const linkedinSlugVistosNoBatch = new Set<string>();
  const nomeEmpresaVistosNoBatch = new Set<string>();
  const empresasNovasNomes = new Set<string>();
  const empresasExistentesUsadas = new Set<string>();

  for (const c of validos) {
    const empresaKeyNorm = c.empresaNome ? c.empresaNome.toLowerCase().trim() : null;
    const empresaExistente = empresaKeyNorm
      ? empresaPorNomeNormalizado.get(empresaKeyNorm)
      : undefined;
    const empresaJaMarcadaNova = empresaKeyNorm ? empresasNovasNomes.has(empresaKeyNorm) : false;

    // 1) Duplicidade por LinkedIn, quando houver — pelo slug normalizado
    // primeiro (pega variações de protocolo/www/barra final/query string que a
    // comparação crua abaixo não detectaria como o mesmo perfil) e, cumulativamente,
    // pela URL crua em minúsculas (mantido por segurança: cobre um LinkedIn com
    // formato inválido/fora de /in/<slug>, onde o slug normalizado é null).
    if (c.linkedinSlug) {
      if (
        linkedinSlugExistente.has(c.linkedinSlug) ||
        linkedinSlugVistosNoBatch.has(c.linkedinSlug)
      ) {
        duplicados.push({
          linha: c.linha,
          nome: c.nome,
          motivo: `LinkedIn já cadastrado (${c.linkedin})`,
        });
        continue;
      }
    }
    if (c.linkedin) {
      const key = c.linkedin.toLowerCase();
      if (linkedinExistente.has(key) || linkedinVistosNoBatch.has(key)) {
        duplicados.push({
          linha: c.linha,
          nome: c.nome,
          motivo: `LinkedIn já cadastrado (${c.linkedin})`,
        });
        continue;
      }
    }

    // 2) Duplicidade por Nome + Empresa — verificada sempre (não só quando falta LinkedIn),
    // pois o banco só proíbe duplicar nome+empresa quando há empresa vinculada, e duas linhas
    // do CSV podem trazer LinkedIn diferentes para a mesma pessoa/empresa (viu-se isso na prática).
    const empresaIdRef =
      empresaExistente?.id ?? (empresaKeyNorm ? `novo:${empresaKeyNorm}` : "sem-empresa");
    const nomeEmpresaKey = `${c.nome.toLowerCase()}|${empresaIdRef}`;
    const nomeEmpresaKeyDb = `${c.nome.toLowerCase()}|${empresaExistente?.id ?? "sem-empresa"}`;
    if (
      nomeEmpresaExistente.has(nomeEmpresaKeyDb) ||
      nomeEmpresaVistosNoBatch.has(nomeEmpresaKey)
    ) {
      duplicados.push({ linha: c.linha, nome: c.nome, motivo: "Nome + empresa já cadastrado" });
      continue;
    }

    if (c.linkedinSlug) linkedinSlugVistosNoBatch.add(c.linkedinSlug);
    if (c.linkedin) linkedinVistosNoBatch.add(c.linkedin.toLowerCase());
    nomeEmpresaVistosNoBatch.add(nomeEmpresaKey);

    if (empresaKeyNorm && !empresaExistente && !empresaJaMarcadaNova) {
      empresasNovasNomes.add(empresaKeyNorm);
    }
    if (empresaExistente) empresasExistentesUsadas.add(empresaKeyNorm!);
    paraImportar.push(c);
  }

  // --- Relatório --------------------------------------------------------------
  console.log("\n================ RESUMO ================");
  console.log(`Linhas lidas:            ${rows.length}`);
  console.log(`Contatos válidos:        ${validos.length}`);
  console.log(`Erros (linha inválida):  ${erros.length}`);
  console.log(`Duplicados ignorados:    ${duplicados.length}`);
  console.log(`Contatos a importar:     ${paraImportar.length}`);
  console.log(`Empresas novas:          ${empresasNovasNomes.size}`);
  console.log(`Empresas já existentes reaproveitadas: ${empresasExistentesUsadas.size}`);
  console.log(`Contatos sem empresa:    ${semEmpresaCount}`);
  console.log(`LinkedIn c/ formato suspeito: ${linkedinSuspeitoCount}`);
  console.log(`Status não reconhecidos: ${statusNaoReconhecidos.size} valor(es) distinto(s)`);
  if (statusNaoReconhecidos.size > 0) {
    for (const [valor, qtd] of statusNaoReconhecidos)
      console.log(`  - "${valor}": ${qtd} linha(s) → usará "Não conectado"`);
  }
  if (semEmpresaCount === rows.length && rows.length > 0) {
    console.log(
      '\n⚠ ATENÇÃO: a coluna "Empresa" está vazia em TODAS as linhas — nenhuma empresa será criada e todos os contatos ficarão sem empresa vinculada.',
    );
  }
  if (empresasNovasNomes.size > 0) {
    console.log("\nEmpresas novas que seriam criadas (amostra):");
    Array.from(empresasNovasNomes)
      .slice(0, 15)
      .forEach((n) => console.log(`  - ${n}`));
    if (empresasNovasNomes.size > 15) console.log(`  … e mais ${empresasNovasNomes.size - 15}`);
  }
  if (erros.length > 0) {
    console.log("\nErros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - Linha ${e.linha}: ${e.motivo}`));
    if (erros.length > 10) console.log(`  … e mais ${erros.length - 10}`);
  }
  if (duplicados.length > 0) {
    console.log("\nDuplicados (amostra):");
    duplicados
      .slice(0, 10)
      .forEach((d) => console.log(`  - Linha ${d.linha} (${d.nome}): ${d.motivo}`));
    if (duplicados.length > 10) console.log(`  … e mais ${duplicados.length - 10}`);
  }
  console.log("\nAmostra dos dados normalizados (5 primeiros a importar):");
  paraImportar.slice(0, 5).forEach((c) => {
    console.log(
      `  - ${c.nome} | ${c.cargo} | empresa=${c.empresaNome ?? "—"} | área=${c.area} | status=${c.status} | canais=${c.canaisConversa.join(",") || "—"} | 1ª abordagem=${c.data_primeira_abordagem ?? "—"}`,
    );
  });
  if (avisos.length > 0) {
    console.log(`\nAvisos: ${avisos.length} (amostra)`);
    avisos.slice(0, 10).forEach((a) => console.log(`  - ${a}`));
  }

  // --- Log em arquivo (pasta ignorada pelo git) --------------------------------
  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/import-${DRY_RUN ? "dryrun" : "real"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        csvPath,
        dryRun: DRY_RUN,
        linhasLidas: rows.length,
        contatosValidos: validos.length,
        erros,
        duplicados,
        statusNaoReconhecidos: Object.fromEntries(statusNaoReconhecidos),
        avisos,
        empresasNovas: Array.from(empresasNovasNomes),
        empresasExistentesReaproveitadas: Array.from(empresasExistentesUsadas),
        paraImportar,
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (DRY_RUN) {
    console.log(
      "\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply para importar de verdade.",
    );
    return;
  }

  // --- Importação real ----------------------------------------------------------
  // Regra obrigatória da importação (2026-08-25) — resolve o responsável ANTES
  // de gravar qualquer contato; sem ele, aborta (nunca grava com responsável
  // nulo/errado).
  const guilherme = await resolverResponsavelObrigatorio();
  if (!guilherme) {
    console.error(
      `\nERRO: não foi possível resolver o responsável "${RESPONSAVEL_PADRAO_IMPORTACAO_NOME}" de forma inequívoca em \`responsaveis\` — regra obrigatória da importação. Nada será gravado.`,
    );
    process.exit(1);
  }

  console.log("\nGravando no Supabase…");
  const empresaIdCache = new Map<string, string>();
  let empresasCriadas = 0;
  let contatosImportados = 0;
  const errosGravacao: { linha: number; nome: string; motivo: string }[] = [];

  for (let i = 0; i < paraImportar.length; i++) {
    const c = paraImportar[i];
    try {
      let empresaId: string | null = null;
      if (c.empresaNome) {
        const key = c.empresaNome.toLowerCase().trim();
        const existente = empresaPorNomeNormalizado.get(key);
        if (existente) {
          empresaId = existente.id;
        } else if (empresaIdCache.has(key)) {
          empresaId = empresaIdCache.get(key)!;
        } else {
          const nova = await supaInsertOne<{ id: string }>("empresas", { nome: c.empresaNome });
          empresaId = nova.id;
          empresaIdCache.set(key, empresaId);
          empresasCriadas++;
        }
      }
      const criado = await supaInsertOne<{ id: string; empresa_id: string | null }>("contatos", {
        nome: c.nome,
        cargo: c.cargo,
        empresa_id: empresaId,
        area: c.area,
        linkedin: c.linkedin,
        linkedin_normalizado: c.linkedinSlug,
        status: c.status,
        data_primeira_abordagem: c.data_primeira_abordagem,
        fonte: "LinkedIn",
        canais_conversa: c.canaisConversa,
        // Regra obrigatória da importação (2026-08-25) — nunca lida do CSV.
        servicos_produtos: ["SIMUL8"],
        canal_principal: "LinkedIn",
        responsavel_id: guilherme.id,
      });
      // GAP corrigido (2ª auditoria de histórico operacional, 2026-08-25/26):
      // este script nunca registrava a transição inicial (null -> status) em
      // historico_transicoes_status, ao contrário do cadastro manual/CSV via
      // /importar (registrarTransicoesStatusEmLote) e do cadastro pela
      // extensão (handleCreateContactPayload). Best-effort a partir do ID
      // REAL devolvido pelo INSERT (nunca de `c`, que pode não ter sido
      // gravado) — nunca bloqueia a importação já confirmada.
      try {
        await supaInsertOne("historico_transicoes_status", {
          contato_id: criado.id,
          empresa_id: criado.empresa_id,
          status_anterior: null,
          status_novo: c.status,
          responsavel_id: guilherme.id,
          origem_alteracao: "importacao",
        });
      } catch (eHistorico) {
        console.error(
          `  [aviso] histórico inicial não registrado para "${c.nome}" (linha ${c.linha}, não bloqueante): ${eHistorico instanceof Error ? eHistorico.message : String(eHistorico)}`,
        );
      }
      contatosImportados++;
    } catch (e) {
      errosGravacao.push({
        linha: c.linha,
        nome: c.nome,
        motivo: e instanceof Error ? e.message : String(e),
      });
    }
    if ((i + 1) % 100 === 0) console.log(`  … ${i + 1}/${paraImportar.length} processados`);
  }

  console.log("\n================ RESULTADO DA IMPORTAÇÃO ================");
  console.log(`Contatos importados: ${contatosImportados}`);
  console.log(`Empresas criadas:    ${empresasCriadas}`);
  console.log(`Duplicados ignorados: ${duplicados.length}`);
  console.log(`Linhas com erro (validação): ${erros.length}`);
  console.log(`Erros de gravação:   ${errosGravacao.length}`);
  if (errosGravacao.length > 0) {
    console.log("Erros de gravação (amostra):");
    errosGravacao
      .slice(0, 10)
      .forEach((e) => console.log(`  - Linha ${e.linha} (${e.nome}): ${e.motivo}`));
  }

  const resultPath = `${logDir}/import-real-result-${stamp}.json`;
  writeFileSync(
    resultPath,
    JSON.stringify({ contatosImportados, empresasCriadas, errosGravacao }, null, 2),
    "utf8",
  );
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha na importação:", e);
  process.exit(1);
});
