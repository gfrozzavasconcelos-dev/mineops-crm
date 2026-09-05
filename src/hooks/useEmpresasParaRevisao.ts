import { useQuery } from "@tanstack/react-query";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import type { EmpresaDuplicavel } from "@/lib/crm/duplicadosEmpresas";

/**
 * Empresas para as abas de revisão de `/duplicados` — UMA consulta compartilhada.
 *
 * Achado da validação em navegador (2026-08-06): as abas "Empresas" e
 * "Candidatos a alias" liam a MESMA tabela com query keys diferentes
 * (`duplicados-empresas/empresas` e `candidatos-alias/empresas`). Alternar entre
 * as duas rebaixava a tabela inteira, na mesma tela, sem nenhum dado novo.
 *
 * O select é o SUPERSET: o de candidatos a alias usava
 * `id,nome,nome_normalizado,website,linkedin`, um subconjunto estrito do que a
 * revisão de duplicidade já pedia. Buscar as colunas extras não custa nada além
 * dos bytes que a outra aba já baixaria — e evita a segunda ida à rede.
 *
 * Fica em `src/hooks/` porque é infraestrutura de dados compartilhada entre
 * componentes, não regra de negócio (que vive em `src/lib/crm/`).
 */
/**
 * `enabled` (default `true`, opcional): Indicadores Comerciais só precisa
 * desta consulta quando a aba "Qualidade dos dados" está aberta — `/duplicados`
 * (que nunca passa este parâmetro) continua buscando sempre, sem mudança de
 * comportamento.
 */
export function useEmpresasParaRevisao(enabled = true) {
  return useQuery({
    queryKey: ["duplicados", "empresas-revisao"],
    enabled,
    queryFn: () =>
      fetchAllRows<EmpresaDuplicavel>(
        "empresas",
        "id,nome,nome_normalizado,website,linkedin,segmento,pais,estado,status,responsavel_id,created_at",
      ),
  });
}
