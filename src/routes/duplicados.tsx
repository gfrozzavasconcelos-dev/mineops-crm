import { createFileRoute } from "@tanstack/react-router";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DuplicadosContatosView } from "@/components/duplicados/DuplicadosContatosView";
import { DuplicadosEmpresasView } from "@/components/duplicados/DuplicadosEmpresasView";
import { CandidatosAliasView } from "@/components/duplicados/CandidatosAliasView";

type Aba = "contatos" | "empresas" | "aliases";
const ABAS: Aba[] = ["contatos", "empresas", "aliases"];

// Deep-link do BI (Indicadores Comerciais → Qualidade dos dados): o contador
// "Empresas duplicadas" precisa abrir direto na aba certa, não sempre em
// "contatos" — por isso a aba agora é query param (?aba=), não só useState.
export const Route = createFileRoute("/duplicados")({
  component: DuplicadosPage,
  validateSearch: (search: Record<string, unknown>): { aba?: Aba } => ({
    aba: ABAS.includes(search.aba as Aba) ? (search.aba as Aba) : undefined,
  }),
});

/**
 * Revisão de duplicados — REVISÃO E SIMULAÇÃO, nunca mesclagem.
 *
 * Três abas, separadas de propósito:
 *
 *   Contatos   — régua de pessoa (duplicados.ts): LinkedIn, e-mail, telefone,
 *                nome+empresa. Nome sozinho nunca agrupa.
 *   Empresas   — régua de empresa (duplicadosEmpresas.ts): domínio, LinkedIn,
 *                sigla, sufixo societário. Colide de formas que pessoa não
 *                colide, e por isso NÃO reutiliza a régua de contato.
 *   Aliases    — candidatos a apelido de empresa. Candidato não é alias: um é
 *                cálculo, o outro é afirmação humana.
 *
 * Cada aba monta só quando selecionada: as três leem a base inteira, e carregar
 * as três de uma vez triplicaria o custo de abrir a tela sem necessidade.
 *
 * Nada aqui exclui, arquiva, mescla ou grava decisão. Mesclagem depende da
 * proposta E; persistir "não são duplicados" depende da D; confirmar alias
 * depende da C. Nenhuma das três está aplicada.
 */
function DuplicadosPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const aba = search.aba ?? "contatos";
  const setAba = (v: Aba) => navigate({ search: (prev) => ({ ...prev, aba: v === "contatos" ? undefined : v }) });

  return (
    <PageShell>
      <PageHeader
        title="Revisão de duplicados"
        description="Contatos e empresas que parecem estar cadastrados mais de uma vez. Esta tela é de REVISÃO e SIMULAÇÃO: nada é mesclado, excluído ou arquivado."
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="mb-4">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          <TabsTrigger value="contatos">Contatos</TabsTrigger>
          <TabsTrigger value="empresas">Empresas</TabsTrigger>
          <TabsTrigger value="aliases">Candidatos a alias</TabsTrigger>
        </TabsList>
      </Tabs>

      {aba === "contatos" && <DuplicadosContatosView />}
      {aba === "empresas" && <DuplicadosEmpresasView />}
      {aba === "aliases" && <CandidatosAliasView />}
    </PageShell>
  );
}
