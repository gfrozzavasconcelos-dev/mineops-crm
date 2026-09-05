import { createFileRoute } from "@tanstack/react-router";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ActiveFiltersRow } from "@/components/ActiveFilters";
import { DuplicadosContatosView } from "@/components/duplicados/DuplicadosContatosView";
import { DuplicadosEmpresasView } from "@/components/duplicados/DuplicadosEmpresasView";
import type { NivelConfiancaDuplicado } from "@/lib/crm/duplicados";

type Aba = "contatos" | "empresas";
const ABAS: Aba[] = ["contatos", "empresas"];
const NIVEIS: NivelConfiancaDuplicado[] = ["confirmado", "possivel"];

type Search = { aba?: Aba; nivel?: NivelConfiancaDuplicado };

const LABEL_NIVEL: Record<NivelConfiancaDuplicado, string> = {
  confirmado: "Confirmados",
  possivel: "Possíveis (provável + possível)",
};

// Deep-link do BI (Indicadores Comerciais → Qualidade dos dados): o contador
// "Empresas duplicadas" precisa abrir direto na aba certa, não sempre em
// "contatos" — por isso a aba agora é query param (?aba=), não só useState.
// `nivel` (deep-link dos 4 cards "Contatos/Empresas duplicados(as)" e
// "Possíveis contatos/empresas duplicados(as)" do BI): abre já filtrado no
// nível de confiança exato que o usuário clicou, em vez de despejar todos os
// grupos (confirmados + prováveis + possíveis juntos) e obrigar a procurar de
// novo. Mesmo vocabulário "confirmado"/"possivel" para contatos e empresas —
// ver NIVEL_POR_CLASSIFICACAO_DUPLICADO/NIVEL_POR_CLASSIFICACAO_EMPRESA.
export const Route = createFileRoute("/duplicados")({
  component: DuplicadosPage,
  validateSearch: (search: Record<string, unknown>): Search => ({
    aba: ABAS.includes(search.aba as Aba) ? (search.aba as Aba) : undefined,
    nivel: NIVEIS.includes(search.nivel as NivelConfiancaDuplicado)
      ? (search.nivel as NivelConfiancaDuplicado)
      : undefined,
  }),
});

/**
 * Revisão de duplicados — REVISÃO E SIMULAÇÃO, nunca mesclagem.
 *
 * Duas abas, separadas de propósito:
 *
 *   Contatos   — régua de pessoa (duplicados.ts): LinkedIn, e-mail, telefone,
 *                nome+empresa. Nome sozinho nunca agrupa.
 *   Empresas   — régua de empresa (duplicadosEmpresas.ts): domínio, LinkedIn,
 *                sigla, sufixo societário. Colide de formas que pessoa não
 *                colide, e por isso NÃO reutiliza a régua de contato.
 *
 * ("Candidatos a alias" existiu aqui como terceira aba até 2026-08-22 —
 * removida a pedido explícito do usuário, "ficou ruim". O apelido de empresa
 * ainda pode ser confirmado manualmente onde já era feito antes dessa aba
 * existir; nenhuma capacidade foi perdida, só essa visão de candidatos.)
 *
 * Cada aba monta só quando selecionada: as duas leem a base inteira, e carregar
 * as duas de uma vez dobraria o custo de abrir a tela sem necessidade.
 *
 * Nada aqui exclui, arquiva, mescla ou grava decisão. Mesclagem depende da
 * proposta E; persistir "não são duplicados" depende da D — nenhuma das duas
 * está aplicada.
 */
function DuplicadosPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const aba = search.aba ?? "contatos";
  const setAba = (v: Aba) =>
    navigate({ search: (prev) => ({ ...prev, aba: v === "contatos" ? undefined : v }) });
  const limparNivel = () => navigate({ search: (prev) => ({ ...prev, nivel: undefined }) });

  return (
    <PageShell>
      <PageHeader
        title="Revisão de duplicados"
        description="Contatos e empresas que parecem estar cadastrados mais de uma vez. Esta tela é de REVISÃO e SIMULAÇÃO: nada é mesclado, excluído ou arquivado."
      />

      {/* Contatos|Empresas: SEGMENTED CONTROL (escolha mutuamente exclusiva de
          escopo), nunca navegação primária entre páginas (refatoração de
          hierarquia visual, 2026-09-04). */}
      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="mb-4">
        <TabsList variant="segmented">
          <TabsTrigger variant="segmented" value="contatos">
            Contatos
          </TabsTrigger>
          <TabsTrigger variant="segmented" value="empresas">
            Empresas
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {search.nivel && (
        <ActiveFiltersRow
          className="mb-3"
          filtros={[
            {
              key: "nivel",
              label: `Confiança: ${LABEL_NIVEL[search.nivel]}`,
              onRemove: limparNivel,
            },
          ]}
        />
      )}

      {aba === "contatos" && <DuplicadosContatosView nivelFiltro={search.nivel} />}
      {aba === "empresas" && <DuplicadosEmpresasView nivelFiltro={search.nivel} />}
    </PageShell>
  );
}
