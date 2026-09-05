import { AREAS, SEGMENTOS, SENIORIDADES, SERVICOS_PRODUTOS_CONTATO } from "./constants";
import { classificarAreaContato, classificarSenioridadeContato } from "./classify";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "./filtros";

/**
 * SEGMENTAÇÃO COMERCIAL DOS INDICADORES — fonte única da regra (2026-09-05).
 *
 * Quatro dimensões que restringem a POPULAÇÃO analisada no BI, sem nunca tocar
 * na janela temporal (isso é o Período) nem na perspectiva (Geral × Por
 * empresa). Nenhuma delas cria vocabulário novo: todas leem taxonomia que já
 * existe e é usada por outras telas.
 *
 *   Serviço/Produto -> `contatos.servicos_produtos` (text[]), vocabulário
 *                      `SERVICOS_PRODUTOS_CONTATO` (constants.ts). É o
 *                      INTERESSE do contato, o mesmo campo que /contatos e
 *                      /leads já filtram.
 *   Setor           -> `empresas.segmento` da empresa do contato, vocabulário
 *                      `SEGMENTOS` (constants.ts).
 *   Cargo / Função  -> `contatos.area`, vocabulário `AREAS` (constants.ts),
 *                      classificado por `areaClassifier.ts` quando ausente.
 *   Senioridade     -> NÍVEL hierárquico, vocabulário `SENIORIDADES`
 *                      (constants.ts), régua `classificarSenioridadeContato`.
 *
 * ---------------------------------------------------------------------------
 * POR QUE CARGO/FUNÇÃO E SENIORIDADE SÃO DUAS DIMENSÕES, E NÃO UMA
 * ---------------------------------------------------------------------------
 * Correção de semântica (2026-09-05): a primeira versão desta segmentação
 * expunha UMA dimensão rotulada "Cargo" que na verdade classificava
 * SENIORIDADE. Estava conceitualmente errado — cargo/função e senioridade são
 * eixos ortogonais, e um único texto de cargo carrega os dois ao mesmo tempo:
 *
 *   "Gerente de Engenharia"      -> Senioridade: Gerente   | Função: Engenharia
 *   "Analista de Planejamento"   -> Senioridade: Analista  | Função: Planejamento
 *   "Coordenador de Manutenção"  -> Senioridade: Coordenador | Função: Operações
 *
 * Medido no banco vivo (4.298 contatos, 2026-09-05), os tokens mais frequentes
 * de `cargo` se dividem exatamente nesses dois grupos: de um lado gerente
 * (1.263), manager (378), coordenador (317), especialista (289), analista
 * (223), supervisor (216) — hierarquia; do outro projetos (663), manutenção
 * (528), engenheiro/engenharia (891), produção (357), operações (342),
 * processos (331), logística (251) — função. Colapsar os dois num filtro só
 * fazia o usuário pedir "Engenharia" e receber uma régua de hierarquia.
 *
 * ---------------------------------------------------------------------------
 * POR QUE NENHUMA DAS DUAS É O TEXTO CRU DE `cargo`
 * ---------------------------------------------------------------------------
 * `contatos.cargo` é texto livre: 4.181 valores DISTINTOS para 4.280 contatos
 * preenchidos (4.148 mesmo ignorando caixa — normalizar quase não agrupa). Um
 * seletor com 4.181 opções, cada uma casando ~1 contato, não segmenta nada.
 * Por isso as duas dimensões são CLASSIFICAÇÕES canônicas derivadas do cargo,
 * ambas pré-existentes no CRM — nenhuma taxonomia foi inventada aqui:
 *
 *   `AREAS` (7 valores) + `areaClassifier.ts` já governam a Área comercial em
 *   cadastro, edição, extensão LinkedIn e no filtro de contatos da página da
 *   empresa. `contatos.area` está 100% preenchida (4.298/4.298).
 *
 *   `SENIORIDADES` (12 valores) + `classificarSenioridadeContato` já são a
 *   régua oficial de hierarquia. `contatos.senioridade` está preenchida em
 *   apenas 1.428 de 4.298 — por isso o classificador cobre o resto.
 *
 * SEMÂNTICA DE COMBINAÇÃO (a mesma de `filtros.ts`, que já vale em
 * Contatos/Empresas/Leads):
 *   - DENTRO da mesma dimensão: OU  (Setor = Mineração OU Celulose)
 *   - ENTRE dimensões:          E   (Setor E Função E Senioridade E Serviço)
 */

export type FiltrosSegmentacao = {
  /** Valores de `SERVICOS_PRODUTOS_CONTATO`. Vazio = dimensão não filtrada. */
  servicos: string[];
  /** Valores de `SEGMENTOS`. Vazio = dimensão não filtrada. */
  setores: string[];
  /** Valores de `AREAS` (cargo/função). Vazio = dimensão não filtrada. */
  areas: string[];
  /** Valores de `SENIORIDADES` (nível hierárquico). Vazio = dimensão não filtrada. */
  senioridades: string[];
};

export const SEGMENTACAO_VAZIA: FiltrosSegmentacao = {
  servicos: [],
  setores: [],
  areas: [],
  senioridades: [],
};

/** Contato mínimo que a segmentação precisa ler — nunca a linha inteira. */
export type ContatoSegmentavel = {
  empresa_id?: string | null;
  cargo?: string | null;
  area?: string | null;
  senioridade?: string | null;
  servicos_produtos?: string[] | null;
};

const AREAS_OFICIAIS: ReadonlySet<string> = new Set(AREAS);
const SENIORIDADES_OFICIAIS: ReadonlySet<string> = new Set(SENIORIDADES);

/**
 * Cargo/função de um contato, sempre dentro de `AREAS`.
 *
 * Ordem de decisão: (1) `area` gravada, se for um valor OFICIAL — respeita a
 * classificação já persistida (e hoje ela cobre 100% da base); (2) senão,
 * classifica o `cargo` pela régua canônica de `areaClassifier.ts`. Nunca
 * devolve valor fora da lista oficial ("Outro" é o resultado explícito de
 * "nenhum termo bateu com segurança", não um buraco).
 */
export function areaDoContato(contato: ContatoSegmentavel): string {
  const gravada = (contato.area ?? "").trim();
  if (gravada && AREAS_OFICIAIS.has(gravada)) return gravada;
  return classificarAreaContato({ cargo: contato.cargo });
}

/**
 * Nível hierárquico de um contato, sempre dentro de `SENIORIDADES`.
 *
 * Mesma ordem de decisão da área: `senioridade` gravada quando é um valor
 * OFICIAL (respeita a classificação humana), senão a régua canônica sobre o
 * `cargo` — é o que cobre os 2.870 contatos sem o campo preenchido e as
 * grafias legadas divergentes ("Gerência" × "Gerente", "Diretoria" ×
 * "Diretor"), exatamente como o cabeçalho de `SENIORIDADES` descreve.
 */
export function senioridadeDoContato(contato: ContatoSegmentavel): string {
  const gravada = (contato.senioridade ?? "").trim();
  if (gravada && SENIORIDADES_OFICIAIS.has(gravada)) return gravada;
  return classificarSenioridadeContato({ cargo: contato.cargo });
}

/**
 * O contato pertence ao universo filtrado?
 *
 * `setorPorEmpresa` mapeia `empresa_id -> segmento`. Contato SEM empresa (ou
 * cuja empresa não tem setor) NUNCA entra quando o filtro de Setor está ativo
 * — não se inventa setor para quem não tem empresa (regra explícita do pedido).
 */
export function contatoPassaNaSegmentacao(
  contato: ContatoSegmentavel,
  filtros: FiltrosSegmentacao,
  setorPorEmpresa: ReadonlyMap<string, string | null>,
): boolean {
  if (filtros.servicos.length > 0) {
    const doContato = contato.servicos_produtos ?? [];
    if (!filtros.servicos.some((s) => doContato.includes(s))) return false;
  }
  if (filtros.setores.length > 0) {
    const setor = contato.empresa_id ? (setorPorEmpresa.get(contato.empresa_id) ?? null) : null;
    if (!setor || !filtros.setores.includes(setor)) return false;
  }
  if (filtros.areas.length > 0) {
    if (!filtros.areas.includes(areaDoContato(contato))) return false;
  }
  if (filtros.senioridades.length > 0) {
    if (!filtros.senioridades.includes(senioridadeDoContato(contato))) return false;
  }
  return true;
}

/**
 * Aplica a segmentação a uma lista de contatos. Sem nenhum filtro ativo
 * devolve a MESMA referência recebida — o BI inteiro continua com o universo
 * de sempre, sem custo e sem invalidar memo nenhum.
 */
export function filtrarContatosPorSegmentacao<T extends ContatoSegmentavel>(
  contatos: T[],
  filtros: FiltrosSegmentacao,
  setorPorEmpresa: ReadonlyMap<string, string | null>,
): T[] {
  if (!haSegmentacaoAtiva(filtros)) return contatos;
  return contatos.filter((c) => contatoPassaNaSegmentacao(c, filtros, setorPorEmpresa));
}

/** Alguma dimensão está filtrada? */
export function haSegmentacaoAtiva(filtros: FiltrosSegmentacao): boolean {
  return (
    filtros.servicos.length > 0 ||
    filtros.setores.length > 0 ||
    filtros.areas.length > 0 ||
    filtros.senioridades.length > 0
  );
}

/**
 * Total de VALORES selecionados (não de dimensões) — é o número que o badge do
 * gatilho "Filtros" mostra, mesmo critério de /leads.
 */
export function contarFiltrosSegmentacaoAtivos(filtros: FiltrosSegmentacao): number {
  return (
    filtros.servicos.length +
    filtros.setores.length +
    filtros.areas.length +
    filtros.senioridades.length
  );
}

// ---------------------------------------------------------------------------
// Estado na URL — reaproveita os helpers de `filtros.ts` (mesmo formato de
// lista separada por vírgula já usado por Contatos/Empresas/Leads), nunca um
// serializador próprio.
//
// O parâmetro `senioridade` substituiu o antigo `cargo` (2026-09-05) — o nome
// velho descrevia errado o que ele sempre filtrou. Link antigo com `cargo=`
// simplesmente não filtra nada, em vez de filtrar a dimensão errada em
// silêncio; a tela nunca foi publicada com o nome antigo.
// ---------------------------------------------------------------------------

export type SearchSegmentacao = {
  servico?: string;
  setor?: string;
  area?: string;
  senioridade?: string;
};

export function lerSegmentacaoDaUrl(search: SearchSegmentacao): FiltrosSegmentacao {
  return {
    servicos: parseListaFiltro(search.servico),
    setores: parseListaFiltro(search.setor),
    areas: parseListaFiltro(search.area),
    senioridades: parseListaFiltro(search.senioridade),
  };
}

/** Patch de URL que alterna UM valor de UMA dimensão (marca/desmarca). */
export function alternarSegmentacao(
  filtros: FiltrosSegmentacao,
  dimensao: keyof FiltrosSegmentacao,
  valor: string,
): SearchSegmentacao {
  const proximo = alternarValorLista(filtros[dimensao], valor);
  const serializado = serializarListaFiltro(proximo);
  if (dimensao === "servicos") return { servico: serializado };
  if (dimensao === "setores") return { setor: serializado };
  if (dimensao === "areas") return { area: serializado };
  return { senioridade: serializado };
}

/** Patch de URL que limpa TODAS as dimensões de segmentação de uma vez. */
export const LIMPAR_SEGMENTACAO: SearchSegmentacao = {
  servico: undefined,
  setor: undefined,
  area: undefined,
  senioridade: undefined,
};

/** Opções oficiais de cada dimensão, na ordem canônica de cada vocabulário. */
export const OPCOES_SEGMENTACAO = {
  servicos: SERVICOS_PRODUTOS_CONTATO.map((v) => ({ value: v, label: v })),
  setores: SEGMENTOS.map((v) => ({ value: v, label: v })),
  areas: AREAS.map((v) => ({ value: v, label: v })),
  senioridades: SENIORIDADES.map((v) => ({ value: v, label: v })),
} as const;

/** Rótulo humano de cada dimensão — fonte única do texto usado em chips e no popover. */
export const ROTULO_DIMENSAO: Record<keyof FiltrosSegmentacao, string> = {
  servicos: "Serviço / Produto",
  setores: "Setor",
  areas: "Cargo / Função",
  senioridades: "Senioridade",
};

/** Ordem canônica das dimensões na UI (popover e chips). */
export const DIMENSOES_SEGMENTACAO = ["servicos", "setores", "areas", "senioridades"] as const;

/**
 * Chips de filtros ativos, na ordem das dimensões. O `key` é estável
 * (`dimensao:valor`) para o React não recriar o chip ao remover um vizinho.
 */
export function chipsSegmentacao(
  filtros: FiltrosSegmentacao,
): { key: string; label: string; dimensao: keyof FiltrosSegmentacao; valor: string }[] {
  const saida: { key: string; label: string; dimensao: keyof FiltrosSegmentacao; valor: string }[] =
    [];
  for (const dimensao of DIMENSOES_SEGMENTACAO) {
    for (const valor of filtros[dimensao]) {
      saida.push({
        key: `${dimensao}:${valor}`,
        label: `${ROTULO_DIMENSAO[dimensao]}: ${valor}`,
        dimensao,
        valor,
      });
    }
  }
  return saida;
}
