// ---------------------------------------------------------------------------
// Filtro puro (busca + Área + Status, lógica AND) usado pelas seções de
// contato da página da empresa (src/routes/empresas/$id.tsx: ContatoSection).
// Extraído para ser testável sem DOM/React — o componente só chama
// `filtrarContatosSecao` e `statusPresentesNaSecao`.
// ---------------------------------------------------------------------------
import { normalizeNomeChave } from "./dedupe";
import { STATUS_CONTATO } from "./constants";

/** Valor especial do filtro de Área que representa "sem área preenchida" (null/vazio/só espaços) — nunca colide com um valor real de AREAS. */
export const OPCAO_SEM_AREA = "__sem_area__";

export type ContatoFiltravel = { nome: string; area: string | null; status: string };

export type FiltrosSecaoContato = {
  busca?: string;
  areas?: string[];
  status?: string[];
};

/**
 * Filtra os contatos de UMA seção por busca (nome, normalizado — trim/caixa/
 * acento) + Área + Status. As três dimensões combinam como AND; dentro da
 * MESMA dimensão, várias opções marcadas combinam como OU (ex.: Área =
 * Operações OU Planejamento). Nenhuma seleção numa dimensão = essa dimensão
 * não filtra nada (todas as opções passam). "Sem área" (`OPCAO_SEM_AREA`)
 * cobre `area` nulo, vazio ou só espaços.
 */
export function filtrarContatosSecao<T extends ContatoFiltravel>(
  contatos: T[],
  filtros: FiltrosSecaoContato,
): T[] {
  const buscaChave = normalizeNomeChave(filtros.busca ?? "") ?? "";
  const areas = filtros.areas ?? [];
  const status = filtros.status ?? [];

  return contatos.filter((c) => {
    if (buscaChave) {
      const nomeChave = normalizeNomeChave(c.nome) ?? "";
      if (!nomeChave.includes(buscaChave)) return false;
    }
    if (areas.length > 0) {
      const bateArea = areas.some((sel) =>
        sel === OPCAO_SEM_AREA ? !c.area || !c.area.trim() : c.area === sel,
      );
      if (!bateArea) return false;
    }
    if (status.length > 0 && !status.includes(c.status)) return false;
    return true;
  });
}

/**
 * Status oficiais (ordem de `STATUS_CONTATO`) realmente presentes nesta
 * seção — cada seção já vem pré-filtrada por status via
 * `agruparContatosEmpresa`; oferecer a lista oficial inteira no seletor
 * mostraria opções que nunca aparecem ali.
 */
export function statusPresentesNaSecao<T extends { status: string }>(contatos: T[]): string[] {
  const presentes = new Set(contatos.map((c) => c.status));
  return STATUS_CONTATO.filter((s) => presentes.has(s));
}
