/**
 * Orquestração da extração — DOMÍNIO PURO (nenhum import de Playwright
 * aqui), opera só sobre a interface `PaginaExtracao` (adapter). Isso
 * permite testar toda a lógica de espera-por-condição, retry limitado,
 * detecção de login/authwall e resultado parcial sem abrir navegador
 * nenhum (ver paginaExtracaoPlaywright.ts para a implementação real, e
 * extractor.test.ts para os testes com uma página fake).
 *
 * Não é um port linha a linha de "LinkedIn Scr Extension/scraper-core.js" —
 * esse arquivo continua intacto e é o extrator do modo legado (aba do
 * navegador). Aqui os MESMOS princípios são reaplicados sobre Playwright:
 * fronteira de card por ancestral com um único link "/in/", espera por
 * condição (nunca sleep fixo), prova de fim de lista por confirmações
 * consecutivas, resultado parcial explícito em vez de falha silenciosa.
 */
import { normalizarUrlLinkedin } from "./identity";

export const EXTRACTOR_VERSION = "worker-playwright-1";

export type PerfilExtraido = {
  nome: string;
  cargo: string;
  linkedinUrl: string;
  slug: string;
  identidadeInstavel: boolean;
};

export type MotivoParcial =
  "TIMEOUT" | "CANCELADO" | "TETO_SEGURANCA" | "PAGINA_INVALIDA" | "LOGIN" | "AUTHWALL";

export type ResultadoExtracaoEmpresa = {
  empresaUrl: string;
  leads: PerfilExtraido[];
  parcial: boolean;
  motivoParcial: MotivoParcial | null;
  extractorVersion: string;
};

export type SinalCancelamento = { cancelado: boolean };

/** Subconjunto de operações de página realmente usado pela orquestração —
 * um Playwright Page real satisfaz isto através do adapter em
 * paginaExtracaoPlaywright.ts; os testes usam uma página fake em memória. */
export interface PaginaExtracao {
  url(): string;
  goto(url: string, opts?: { timeout?: number }): Promise<unknown>;
  waitForTimeout(ms: number): Promise<void>;
  clicarCarregarMais(): Promise<boolean>;
  contarPerfisRenderizados(): Promise<number>;
  tamanhoDoCorpo(): Promise<number>;
  extrairCartoesRenderizados(): Promise<Array<{ nome: string; cargo: string; href: string }>>;
}

const CONFIRMACOES_FIM = 6;
const INTERVALO_POLL_MS = 250;
const MAX_RODADAS_CARREGAMENTO = 400;

export async function validarPagina(
  pagina: PaginaExtracao,
): Promise<"ok" | "login" | "authwall" | "pagina_invalida"> {
  const url = pagina.url();
  if (/\/(login|uas\/login|checkpoint)\b/i.test(url)) return "login";
  if (/authwall/i.test(url)) return "authwall";
  const tamanho = await pagina.tamanhoDoCorpo();
  if (tamanho < 500) return "pagina_invalida";
  return "ok";
}

/** Espera a contagem de perfis ESTABILIZAR — nunca dorme um tempo fixo.
 * Só declara "carregamento concluído" depois de CONFIRMACOES_FIM checagens
 * seguidas sem crescimento (mesmo princípio do modo legado). */
export async function esperarCardsEstabilizar(
  pagina: PaginaExtracao,
  { timeoutMs, sinal }: { timeoutMs: number; sinal?: SinalCancelamento },
): Promise<{ estavel: boolean; total: number }> {
  const inicio = Date.now();
  let ultimaContagem = -1;
  let confirmacoesSeguidas = 0;

  for (let rodada = 0; rodada < MAX_RODADAS_CARREGAMENTO; rodada++) {
    if (sinal?.cancelado) return { estavel: false, total: Math.max(ultimaContagem, 0) };
    if (Date.now() - inicio > timeoutMs)
      return { estavel: false, total: Math.max(ultimaContagem, 0) };

    const total = await pagina.contarPerfisRenderizados();
    if (total === ultimaContagem) {
      confirmacoesSeguidas++;
      if (confirmacoesSeguidas >= CONFIRMACOES_FIM) return { estavel: true, total };
    } else {
      confirmacoesSeguidas = 0;
      ultimaContagem = total;
    }
    await pagina.waitForTimeout(INTERVALO_POLL_MS);
  }
  return { estavel: false, total: Math.max(ultimaContagem, 0) };
}

function montarUrlPessoas(empresaUrl: string, keyword: string | null): string {
  const base = empresaUrl.replace(/\/+$/, "");
  const alvo = /\/people$/.test(base) ? `${base}/` : `${base}/people/`;
  if (!keyword) return alvo;
  return `${alvo}?keywords=${encodeURIComponent(keyword)}`;
}

export type OpcoesColeta = {
  empresaUrl: string;
  keywords: string[];
  maxCliques?: number;
  timeoutPorEtapaMs?: number;
  sinal?: SinalCancelamento;
};

/**
 * Coleta uma empresa (todas as keywords configuradas, ou uma passada sem
 * filtro se a lista vier vazia) — cancelamento cooperativo checado entre
 * etapas (nunca no meio de uma chamada de página), timeout explícito por
 * etapa de espera, teto de segurança de cliques sempre aplicado, dedupe por
 * slug canônico (fundação compartilhada — identity.ts), login/authwall
 * interrompe a coleta inteira (nunca insiste), resultado parcial nunca
 * escondido (marcado explicitamente, nunca uma lista vazia sem explicação).
 */
export async function coletarEmpresa(
  pagina: PaginaExtracao,
  opts: OpcoesColeta,
): Promise<ResultadoExtracaoEmpresa> {
  const { empresaUrl, keywords, maxCliques = 1500, timeoutPorEtapaMs = 60_000, sinal } = opts;
  const leadsPorSlug = new Map<string, PerfilExtraido>();
  let parcial = false;
  let motivoParcial: MotivoParcial | null = null;
  const listaKeywords: Array<string | null> = keywords.length > 0 ? keywords : [null];

  for (const keyword of listaKeywords) {
    if (sinal?.cancelado) {
      parcial = true;
      motivoParcial = "CANCELADO";
      break;
    }

    await pagina.goto(montarUrlPessoas(empresaUrl, keyword), { timeout: 30_000 });
    const validacao = await validarPagina(pagina);
    if (validacao !== "ok") {
      parcial = true;
      motivoParcial =
        validacao === "login" ? "LOGIN" : validacao === "authwall" ? "AUTHWALL" : "PAGINA_INVALIDA";
      break;
    }

    let cliques = 0;
    while (cliques < maxCliques) {
      if (sinal?.cancelado) {
        parcial = true;
        motivoParcial = "CANCELADO";
        break;
      }
      const { estavel } = await esperarCardsEstabilizar(pagina, {
        timeoutMs: timeoutPorEtapaMs,
        sinal,
      });
      if (!estavel) {
        parcial = true;
        motivoParcial = "TIMEOUT";
        break;
      }
      const clicou = await pagina.clicarCarregarMais();
      if (!clicou) break; // fim real da lista — nunca um erro
      cliques++;
    }
    if (cliques >= maxCliques) {
      parcial = true;
      motivoParcial = "TETO_SEGURANCA";
    }

    const cartoes = await pagina.extrairCartoesRenderizados();
    for (const c of cartoes) {
      // Normaliza a URL BRUTA do card uma única vez — nunca reaproveitar a
      // chaveComparacao (agressiva, sem hífen/acento) como se fosse slug ou
      // URL: ela serve só para comparação/dedupe, nunca para exibição ou
      // persistência (bug real corrigido nesta auditoria — corrompia
      // `linkedinUrl`/`slug` para todo perfil com hífen no slug real).
      const { urlCanonica, slugCanonico } = normalizarUrlLinkedin(c.href);
      if (!urlCanonica || !slugCanonico || leadsPorSlug.has(slugCanonico)) continue;
      leadsPorSlug.set(slugCanonico, {
        nome: c.nome,
        cargo: c.cargo,
        linkedinUrl: urlCanonica,
        slug: slugCanonico,
        identidadeInstavel: /^ac[wq]aaa/i.test(slugCanonico),
      });
    }
    // Nota: login/authwall já saem do laço de keywords através do `break`
    // no bloco de validação acima (nunca chegam até aqui) — a coleta
    // inteira é interrompida assim que a página deixa de ser válida,
    // nunca insiste tentando a próxima keyword.
  }

  return {
    empresaUrl,
    leads: Array.from(leadsPorSlug.values()),
    parcial,
    motivoParcial,
    extractorVersion: EXTRACTOR_VERSION,
  };
}
