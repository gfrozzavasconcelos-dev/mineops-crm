/**
 * Deduplicação para a importação via UI de Contatos e Empresas em /importar
 * (auditoria F-04), reutilizada também pela importação de contatos dentro da
 * página de uma empresa (empresa_id fixo pelo contexto da página). Mesma
 * prioridade de correspondência já usada em scripts/import-contatos.ts e
 * scripts/update-contact-status-from-csv.ts: LinkedIn > e-mail > Nome + Empresa
 * (só quando inequívoco). Puramente análise — nenhuma função aqui grava no
 * Supabase; o resultado decide o que é seguro importar antes de qualquer
 * escrita real.
 */
import { SERVICOS_PRODUTOS_CONTATO, type ServicoProdutoContato } from "./constants";
import { normalizarUrlLinkedin } from "./linkedinIdentity";
import {
  normalizarEmpresaChaveEstrita,
  normalizarEmpresaChaveComparacao,
  resolverAliasEmpresaConfirmado,
} from "./identidadeEmpresa";

/**
 * Chave de comparação de LinkedIn usada pela deduplicação da tela
 * `/importar` (`analisarContatosParaImportar` abaixo) — delega inteiramente
 * a `normalizarUrlLinkedin` (fonte única, `linkedinIdentity.ts`) em vez de
 * ter sua própria regra de normalização (dois normalizadores de LinkedIn
 * divergentes no mesmo arquivo era exatamente a causa-raiz do "não
 * reconhece contato já cadastrado" desta tarefa — ver
 * docs/claude/extensao-linkedin.md). Retorna a CHAVE AGRESSIVA (sem acento/
 * pontuação/hífen), não a URL — mais robusta contra encoding/hífen/acento
 * divergentes entre o valor do CSV e o já cadastrado no CRM.
 */
export function normalizeLinkedinUrl(raw: string | null | undefined): string | null {
  return normalizarUrlLinkedin(raw).chaveComparacao;
}

export function normalizeEmailChave(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  return v || null;
}

export function normalizeNomeChave(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const v = raw.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
  return v || null;
}

/**
 * Slug do perfil (ex.: "joao-silva") a partir de uma URL do LinkedIn — MESMA
 * regra de "LinkedIn Profile Extension/linkedin-utils.js" (normalizeLinkedinUrl +
 * extrairSlugLinkedin): só aceita https://<opcional-www.>linkedin.com/in/<slug>,
 * remove query string/hash/barra final, força minúsculas. Retorna null para
 * qualquer URL que não seja perfil de pessoa (empresa, feed, busca etc.) ou que
 * não seja uma URL válida.
 *
 * É a chave gravada em `contatos.linkedin_normalizado` — a extensão Chrome só
 * reconhece um contato já cadastrado através desta coluna (nunca da coluna
 * `linkedin`, que guarda a URL como foi digitada/importada, com variações de
 * protocolo/www/barra final). Um contato importado sem este valor preenchido
 * fica invisível para a extensão mesmo já tendo LinkedIn cadastrado — por isso
 * scripts/import-contatos.ts grava este valor no momento da importação, em vez
 * de depender só do backfill manual (scripts/backfill-linkedin-normalizado.ts).
 */
export function extrairSlugLinkedin(raw: string | null | undefined): string | null {
  return normalizarUrlLinkedin(raw).slugCanonico;
}

/**
 * Normaliza o valor bruto (multivalorado) da coluna "Serviço/Produto" do CSV
 * — aceita um ou mais valores separados por `;` ou `,` ("SIMUL8", "SIMUL8;
 * Consultoria", "Consultoria, SIMUL8", variações de caixa/espaço), sempre
 * devolvendo a grafia oficial na ORDEM OFICIAL de SERVICOS_PRODUTOS_CONTATO
 * (nunca a ordem em que apareceram no arquivo). Célula vazia é válida
 * (`valores: []`, "sem definição"); tokens não reconhecidos vão para
 * `invalidos` (nunca inventa um valor aproximado, nunca bloqueia os tokens
 * reconhecidos da mesma célula). Nunca duplica um valor já presente.
 */
export function normalizarServicosProduto(raw: string | null | undefined): {
  valores: ServicoProdutoContato[];
  invalidos: string[];
} {
  if (!raw) return { valores: [], invalidos: [] };
  const tokens = raw
    .split(/[;,]/)
    .map((t) => t.trim())
    .filter(Boolean);
  const reconhecidos = new Set<ServicoProdutoContato>();
  const invalidos: string[] = [];
  for (const t of tokens) {
    const encontrado = SERVICOS_PRODUTOS_CONTATO.find((s) => s.toLowerCase() === t.toLowerCase());
    if (encontrado) reconhecidos.add(encontrado);
    else invalidos.push(t);
  }
  const valores = SERVICOS_PRODUTOS_CONTATO.filter((s) => reconhecidos.has(s));
  return { valores, invalidos };
}

// ---------------------------------------------------------------------------
// Contatos
// ---------------------------------------------------------------------------

export type ContatoExistenteMin = {
  id: string;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresa_id: string | null;
};

export type LinhaContatoParaAnalise = {
  linha: number;
  nome: string;
  linkedin: string | null;
  email: string | null;
  empresaId: string | null;
};

export type AcaoContato = "novo" | "existente" | "ambiguo" | "invalido" | "conflito";

export type ResultadoAnaliseContato = {
  linha: number;
  nome: string;
  acao: AcaoContato;
  motivo?: string;
  contatoExistenteId?: string;
  metodo?: "linkedin" | "email" | "nome+empresa";
};

/**
 * Classifica cada linha de contato a importar como novo / já existente / ambíguo /
 * inválido, comparando contra os contatos já cadastrados. Nunca decide sozinho o
 * que fazer com "existente"/"ambíguo" — isso é responsabilidade de quem chama
 * (a importação real só deve gravar as linhas marcadas como "novo").
 */
export function analisarContatosParaImportar(
  linhas: LinhaContatoParaAnalise[],
  existentes: ContatoExistenteMin[],
): ResultadoAnaliseContato[] {
  const porLinkedin = new Map<string, ContatoExistenteMin[]>();
  const porEmail = new Map<string, ContatoExistenteMin[]>();
  const porNomeEmpresa = new Map<string, ContatoExistenteMin[]>();
  for (const c of existentes) {
    const lk = normalizeLinkedinUrl(c.linkedin);
    if (lk) (porLinkedin.get(lk) ?? porLinkedin.set(lk, []).get(lk)!).push(c);
    const em = normalizeEmailChave(c.email);
    if (em) (porEmail.get(em) ?? porEmail.set(em, []).get(em)!).push(c);
    const nm = normalizeNomeChave(c.nome);
    if (nm && c.empresa_id) {
      const key = `${nm}|${c.empresa_id}`;
      (porNomeEmpresa.get(key) ?? porNomeEmpresa.set(key, []).get(key)!).push(c);
    }
  }

  // Duplicidade DENTRO do próprio arquivo (duas linhas do mesmo CSV com o mesmo
  // LinkedIn/e-mail) também é detectada — a segunda ocorrência aponta pra primeira.
  const linkedinVistoNoLote = new Map<string, number>();
  const emailVistoNoLote = new Map<string, number>();

  const resultados: ResultadoAnaliseContato[] = [];
  for (const l of linhas) {
    if (!l.nome || l.nome.trim().length < 2) {
      resultados.push({
        linha: l.linha,
        nome: l.nome,
        acao: "invalido",
        motivo: "Nome vazio ou inválido",
      });
      continue;
    }

    const lk = normalizeLinkedinUrl(l.linkedin);
    const em = normalizeEmailChave(l.email);

    if (lk && linkedinVistoNoLote.has(lk)) {
      resultados.push({
        linha: l.linha,
        nome: l.nome,
        acao: "ambiguo",
        motivo: `Mesmo LinkedIn da linha ${linkedinVistoNoLote.get(lk)} deste arquivo`,
      });
      continue;
    }
    if (em && emailVistoNoLote.has(em)) {
      resultados.push({
        linha: l.linha,
        nome: l.nome,
        acao: "ambiguo",
        motivo: `Mesmo e-mail da linha ${emailVistoNoLote.get(em)} deste arquivo`,
      });
      continue;
    }

    let candidatos: ContatoExistenteMin[] = [];
    let metodo: ResultadoAnaliseContato["metodo"];
    if (lk) {
      candidatos = porLinkedin.get(lk) ?? [];
      if (candidatos.length > 0) metodo = "linkedin";
    }
    if (candidatos.length === 0 && em) {
      candidatos = porEmail.get(em) ?? [];
      if (candidatos.length > 0) metodo = "email";
    }
    if (candidatos.length === 0 && l.empresaId) {
      const nm = normalizeNomeChave(l.nome);
      if (nm) {
        const key = `${nm}|${l.empresaId}`;
        candidatos = porNomeEmpresa.get(key) ?? [];
        if (candidatos.length > 0) metodo = "nome+empresa";
      }
    }

    if (candidatos.length > 1) {
      resultados.push({
        linha: l.linha,
        nome: l.nome,
        acao: "ambiguo",
        motivo: `${candidatos.length} contatos já cadastrados correspondem (${metodo})`,
      });
      continue;
    }
    if (candidatos.length === 1) {
      const existente = candidatos[0];
      // Mesmo LinkedIn já cadastrado em OUTRA empresa — nunca troca a empresa
      // automaticamente nem decide sozinho qual é a correta; sinaliza como
      // conflito para revisão manual (Seção 17 do pedido). Só se aplica
      // quando a linha tem um destino conhecido (empresaId) — sem isso, não
      // há "outra empresa" para comparar.
      if (
        metodo === "linkedin" &&
        l.empresaId &&
        existente.empresa_id &&
        existente.empresa_id !== l.empresaId
      ) {
        resultados.push({
          linha: l.linha,
          nome: l.nome,
          acao: "conflito",
          contatoExistenteId: existente.id,
          metodo,
          motivo: "Este LinkedIn já está cadastrado em outro contato, em outra empresa",
        });
        continue;
      }
      resultados.push({
        linha: l.linha,
        nome: l.nome,
        acao: "existente",
        contatoExistenteId: existente.id,
        metodo,
      });
      continue;
    }

    if (lk) linkedinVistoNoLote.set(lk, l.linha);
    if (em) emailVistoNoLote.set(em, l.linha);
    resultados.push({ linha: l.linha, nome: l.nome, acao: "novo" });
  }
  return resultados;
}

// ---------------------------------------------------------------------------
// Empresas
// ---------------------------------------------------------------------------

export type EmpresaExistenteMin = { id: string; nome: string };
export type AcaoEmpresa = "nova" | "existente" | "invalida" | "ambigua";
export type ResultadoAnaliseEmpresa = {
  linha: number;
  nome: string;
  acao: AcaoEmpresa;
  empresaExistenteId?: string;
};

/** Classifica cada linha de empresa a importar como nova / já existente / inválida, por nome normalizado. */
export function analisarEmpresasParaImportar(
  linhas: { linha: number; nome: string }[],
  existentes: EmpresaExistenteMin[],
): ResultadoAnaliseEmpresa[] {
  const porNome = new Map<string, EmpresaExistenteMin>();
  for (const e of existentes) {
    const chave = normalizeNomeChave(e.nome);
    if (chave) porNome.set(chave, e);
  }

  const vistasNoLote = new Map<string, number>();
  const resultados: ResultadoAnaliseEmpresa[] = [];
  for (const { linha, nome } of linhas) {
    if (!nome || nome.trim().length < 2) {
      resultados.push({ linha, nome, acao: "invalida" });
      continue;
    }
    const chave = normalizeNomeChave(nome);
    if (chave && vistasNoLote.has(chave)) {
      resultados.push({ linha, nome, acao: "ambigua" });
      continue;
    }
    const existente = chave ? porNome.get(chave) : undefined;
    if (existente) {
      resultados.push({ linha, nome, acao: "existente", empresaExistenteId: existente.id });
      continue;
    }
    if (chave) vistasNoLote.set(chave, linha);
    resultados.push({ linha, nome, acao: "nova" });
  }
  return resultados;
}

// ---------------------------------------------------------------------------
// Resolução de empresas na importação GERAL de contatos (/importar) — fonte
// única, nunca espalhada em componente de UI. Diferente de
// analisarEmpresasParaImportar acima (fluxo dedicado "Importar empresas",
// chave própria): aqui uma empresa AUSENTE no CRM nunca invalida o contato —
// vira "new" (será criada na confirmação), nunca "invalida". Ver
// docs/claude/importacao-exportacao.md.
// ---------------------------------------------------------------------------

export type EmpresaExistenteParaResolucao = { id: string; nome: string };

export type StatusResolucaoEmpresaImportacao = "existing" | "new" | "ambiguous" | "invalid";

export type ResolucaoEmpresaImportacao = {
  /** Chave de comparação (normalizarEmpresaChaveComparacao) — indexa qualquer variação de grafia da mesma empresa no CSV. null só quando status === "invalid". */
  chave: string | null;
  /** Nome como apareceu na PRIMEIRA ocorrência no CSV — usado para exibição no preview e para criar a empresa nova. */
  nomeExibicao: string;
  status: StatusResolucaoEmpresaImportacao;
  /** Preenchido quando status === "existing". */
  empresaId: string | null;
  /** Preenchido quando status === "ambiguous" — nunca escolhe um sozinho. */
  candidatos?: EmpresaExistenteParaResolucao[];
  motivo: string;
};

/**
 * Resolve os nomes de empresa vindos do CSV (com duplicatas/variações de
 * grafia) contra as empresas já cadastradas — TUDO em memória, nenhuma
 * consulta por nome. Uma linha por CHAVE distinta (não por linha do CSV):
 * "Foundever"/"FOUNDEVER"/"Foundever " no mesmo arquivo produzem UMA única
 * entrada aqui.
 *
 * - existing: chave estrita (lower+trim, mesma regra de
 *   `empresas.nome_normalizado`) bate exatamente, OU chave solta (acento/
 *   pontuação/sufixo jurídico/espaço insensível) bate com EXATAMENTE uma
 *   empresa cadastrada, OU alias confirmado explicitamente. Nunca por
 *   semelhança aproximada.
 * - new: nenhuma correspondência segura — será criada na confirmação. A
 *   ausência da empresa no CRM NUNCA é motivo de invalidação.
 * - ambiguous: a chave solta bate com 2+ empresas cadastradas — nunca cria
 *   nem escolhe uma sozinha, exige revisão manual.
 * - invalid: nome não vazio mas sem nenhum conteúdo útil após normalização
 *   (só pontuação/símbolos).
 */
export function resolverEmpresasDaImportacao(
  nomesCsv: readonly (string | null | undefined)[],
  empresasExistentes: readonly EmpresaExistenteParaResolucao[],
): ResolucaoEmpresaImportacao[] {
  const porChaveEstrita = new Map<string, EmpresaExistenteParaResolucao>();
  const porChaveSolta = new Map<string, EmpresaExistenteParaResolucao[]>();
  for (const e of empresasExistentes) {
    const estrita = normalizarEmpresaChaveEstrita(e.nome);
    if (estrita) porChaveEstrita.set(estrita, e);
    const solta = normalizarEmpresaChaveComparacao(e.nome);
    if (solta) {
      const lista = porChaveSolta.get(solta) ?? [];
      lista.push(e);
      porChaveSolta.set(solta, lista);
    }
  }

  // Dedup dos nomes do CSV por chave (mesma empresa, grafias diferentes) —
  // guarda a PRIMEIRA ocorrência como nome de exibição. Nomes sem conteúdo
  // útil (chave vazia após normalização) usam uma chave interna própria para
  // não colidirem entre si nem com nomes válidos.
  const vistos = new Map<string, { primeiraOcorrencia: string; chave: string | null }>();
  let contadorInvalido = 0;
  for (const bruto of nomesCsv) {
    const nome = (bruto ?? "").trim();
    if (!nome) continue; // sem empresa informada — não é uma resolução de empresa (contato pode ficar sem empresa)
    const chave = normalizarEmpresaChaveComparacao(nome);
    const chaveMapa = chave ?? `__invalido__${contadorInvalido++}__`;
    if (!vistos.has(chaveMapa)) vistos.set(chaveMapa, { primeiraOcorrencia: nome, chave });
  }

  const resultados: ResolucaoEmpresaImportacao[] = [];
  for (const { primeiraOcorrencia, chave } of vistos.values()) {
    if (!chave) {
      resultados.push({
        chave: null,
        nomeExibicao: primeiraOcorrencia,
        status: "invalid",
        empresaId: null,
        motivo: "Nome de empresa sem conteúdo útil (só pontuação/símbolos)",
      });
      continue;
    }

    const estrita = normalizarEmpresaChaveEstrita(primeiraOcorrencia);
    const existenteExata = estrita ? porChaveEstrita.get(estrita) : undefined;
    if (existenteExata) {
      resultados.push({
        chave,
        nomeExibicao: primeiraOcorrencia,
        status: "existing",
        empresaId: existenteExata.id,
        motivo: "Nome já cadastrado (correspondência exata)",
      });
      continue;
    }

    const aliasId = resolverAliasEmpresaConfirmado(primeiraOcorrencia);
    const empresaAlias = aliasId ? empresasExistentes.find((e) => e.id === aliasId) : undefined;
    if (empresaAlias) {
      resultados.push({
        chave,
        nomeExibicao: primeiraOcorrencia,
        status: "existing",
        empresaId: empresaAlias.id,
        motivo: `Alias confirmado para "${empresaAlias.nome}"`,
      });
      continue;
    }

    const candidatosSoltos = porChaveSolta.get(chave) ?? [];
    if (candidatosSoltos.length === 1) {
      resultados.push({
        chave,
        nomeExibicao: primeiraOcorrencia,
        status: "existing",
        empresaId: candidatosSoltos[0].id,
        motivo: `Equivalente a "${candidatosSoltos[0].nome}" já cadastrada (variação segura de grafia — caixa/acento/pontuação/sufixo jurídico/espaço)`,
      });
      continue;
    }
    if (candidatosSoltos.length > 1) {
      resultados.push({
        chave,
        nomeExibicao: primeiraOcorrencia,
        status: "ambiguous",
        empresaId: null,
        candidatos: candidatosSoltos,
        motivo: `${candidatosSoltos.length} empresas cadastradas são parecidas — revisão manual necessária`,
      });
      continue;
    }

    resultados.push({
      chave,
      nomeExibicao: primeiraOcorrencia,
      status: "new",
      empresaId: null,
      motivo: "Empresa nova — será criada automaticamente",
    });
  }
  return resultados;
}
