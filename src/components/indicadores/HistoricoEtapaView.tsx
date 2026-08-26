import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { ListPagination } from "@/components/ListPagination";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { Users } from "lucide-react";
import { formatDateBR, sanitizeSearchText } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
  filtrarContatosQueAlcancaramEtapaNoPeriodo,
  type ContatoComOrigemEtapa,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";

const PAGE_SIZE = 50;

type ContatoHistoricoEtapa = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string | null;
  status: string;
  linkedin: string | null;
  fonte: string | null;
  responsavel_id: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

/**
 * Drill-down por trás dos cards "Convites enviados"/"Aceites" (Controle BI,
 * Funil & Conversão) — mostra EXATAMENTE os contatos que
 * `filtrarContatosQueAlcancaramEtapa` conta, nunca uma segunda régua/consulta
 * que possa divergir do número do card. `etapa` decide o que "alcançar"
 * significa aqui (ver indicadores.ts para os 3 níveis de evidência:
 * comprovado por histórico real, comprovado por status atual que garante
 * deterministicamente a passagem, ou — só para "Conectado" — por um literal
 * LEGADO que só existe pós-conexão). `empresaId` (opcional) restringe ao
 * mesmo escopo "Por empresa" que o usuário estava vendo no card.
 *
 * `periodo` (opcional) troca a régua de "sempre estoque atual" para a mesma
 * coorte DATADA de `calcularEntradasEtapaNoPeriodo` — drill-down por trás dos
 * cards "Em nutrição"/"Em agendamento"/"Em proposta"/"Contatos perdidos" (aba
 * Funil & Conversão, sempre "no período selecionado", nunca estoque total).
 * Nível C (inferido, sem data) nunca aparece neste modo — mesma régua do
 * card, nunca uma segunda.
 *
 * `filtroAdicional` (opcional) refina a lista JÁ resolvida por `etapa`/
 * `periodo` com um predicado extra do chamador (ex.: "e o status atual é
 * 'Perdido'", ver /perdidos-apos-agendamento) — nunca uma segunda régua de
 * passagem: a comprovação de `etapa` continua sendo feita só por
 * `filtrarContatosQueAlcancaramEtapa`/`etapaAindaValida`, este filtro só
 * restringe QUAIS dos que já alcançaram a etapa aparecem aqui.
 */
export function HistoricoEtapaView({
  titulo,
  descricao,
  etapa,
  colunaData,
  emptyDescription,
  empresaId,
  periodo,
  filtroAdicional,
}: {
  titulo: string;
  descricao: string;
  etapa: string;
  colunaData: string;
  emptyDescription: string;
  empresaId?: string;
  periodo?: { desde: Date; ate: Date };
  filtroAdicional?: (item: ContatoComOrigemEtapa<ContatoHistoricoEtapa>) => boolean;
}) {
  const [busca, setBusca] = useState("");
  const [page, setPage] = useState(1);
  // TanStack Router não remonta este componente ao trocar só o search param
  // que muda `etapa`/`empresaId`/`periodo` (ex.: clicar em outro card do BI) —
  // sem isso, busca/página de uma etapa anterior continuavam aplicadas à
  // nova, escondendo resultados ou apontando para uma página que não existe
  // mais no novo conjunto (achado desta auditoria).
  useEffect(() => {
    setBusca("");
    setPage(1);
  }, [etapa, empresaId, periodo?.desde, periodo?.ate]);

  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
    refetch,
  } = useQuery({
    queryKey: ["historico-etapa-contatos"],
    queryFn: () =>
      fetchAllRows<ContatoHistoricoEtapa>(
        "contatos",
        "id,nome,empresa_id,cargo,status,linkedin,fonte,responsavel_id",
      ),
  });
  const { data: historico = [], isLoading: historicoLoading } = useQuery({
    queryKey: ["historico-etapa-historico"],
    queryFn: () =>
      fetchAllRows<TransicaoStatus>(
        "historico_transicoes_status",
        "contato_id,status_anterior,status_novo,data_transicao",
        (q) => q.order("data_transicao", { ascending: true }),
      ),
  });
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () =>
      ((await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[]) ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () =>
      ((await supabase.from("responsaveis").select("id,nome").order("nome"))
        .data as Responsavel[]) ?? [],
  });
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const isLoading = contatosLoading || historicoLoading;

  const sequenciasPorContato = useMemo(() => {
    const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
    return new Map(
      agruparHistoricoPorContato(historico, statusAtualReal).map((s) => [s.contatoId, s]),
    );
  }, [contatos, historico]);

  const contatosNoEscopo = useMemo(
    () => (empresaId ? contatos.filter((c) => c.empresa_id === empresaId) : contatos),
    [contatos, empresaId],
  );

  // MESMA função que gera o número do card — nunca uma segunda régua. Com
  // `periodo`, é a versão DATADA (calcularEntradasEtapaNoPeriodo delega para
  // a mesma `filtrarContatosQueAlcancaramEtapaNoPeriodo` usada aqui).
  const alcancaram = useMemo(() => {
    const base = periodo
      ? filtrarContatosQueAlcancaramEtapaNoPeriodo(
          contatosNoEscopo,
          sequenciasPorContato,
          etapa,
          periodo.desde,
          periodo.ate,
        )
      : filtrarContatosQueAlcancaramEtapa(contatosNoEscopo, sequenciasPorContato, etapa);
    return filtroAdicional ? base.filter(filtroAdicional) : base;
  }, [contatosNoEscopo, sequenciasPorContato, etapa, periodo, filtroAdicional]);

  const linhas = useMemo(() => {
    const termo = sanitizeSearchText(busca).toLowerCase();
    const filtradas = termo
      ? alcancaram.filter(
          ({ contato }) =>
            contato.nome.toLowerCase().includes(termo) ||
            (contato.cargo ?? "").toLowerCase().includes(termo),
        )
      : alcancaram;
    // Mais recente primeiro; sem data conhecida (inferido) vai para o fim.
    return [...filtradas].sort((a, b) => {
      if (a.data && b.data) return new Date(b.data).getTime() - new Date(a.data).getTime();
      if (a.data) return -1;
      if (b.data) return 1;
      return 0;
    });
  }, [alcancaram, busca]);

  const total = linhas.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pagina = linhas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <PageShell>
      <PageHeader
        title={titulo}
        description={
          isLoading
            ? "Carregando…"
            : contatosError
              ? "Erro ao carregar contatos — tente atualizar a página."
              : `${total} contato${total === 1 ? "" : "s"}`
        }
        actions={<VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">{descricao}</p>

      <Card className="p-2.5 mb-3">
        <DebouncedSearchInput
          value={busca}
          onDebouncedChange={(v) => {
            setBusca(v);
            setPage(1);
          }}
          placeholder="Buscar por nome ou cargo…"
        />
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Status atual</TableHead>
              <TableHead>{colunaData}</TableHead>
              <TableHead>Responsável</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && contatosError && (
              <TableRow>
                <TableCell colSpan={5} className="text-center text-destructive py-8">
                  Erro ao carregar contatos —{" "}
                  <button type="button" className="underline" onClick={() => refetch()}>
                    tentar novamente
                  </button>
                  .
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !contatosError && pagina.length === 0 && (
              <TableRow>
                <TableCell colSpan={5}>
                  <EmptyState
                    icon={Users}
                    title="Nenhum contato encontrado."
                    description={emptyDescription}
                  />
                </TableCell>
              </TableRow>
            )}
            {pagina.map(({ contato: c, comprovado, data }) => (
              <TableRow key={c.id}>
                <TableCell className="text-sm">
                  <ContatoNomeLinkedin
                    id={c.id}
                    nome={c.nome}
                    linkedin={c.linkedin}
                    fonte={c.fonte}
                  />
                </TableCell>
                <TableCell className="text-sm">
                  {c.empresa_id && empresaMap[c.empresa_id] ? (
                    <Link
                      to="/empresas/$id"
                      params={{ id: c.empresa_id }}
                      className="hover:underline hover:text-accent"
                    >
                      {empresaMap[c.empresa_id]}
                    </Link>
                  ) : (
                    "—"
                  )}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{c.status}</TableCell>
                <TableCell className="text-sm text-muted-foreground">
                  {data ? (
                    formatDateBR(data)
                  ) : (
                    <span title="Sem linha de histórico específica — o status atual comprova a passagem, mas não quando ela aconteceu (nunca inventamos uma data).">
                      sem data conhecida{comprovado ? "" : " (inferido)"}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-sm">{respMap[c.responsavel_id ?? ""] ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalItems={total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </Card>
    </PageShell>
  );
}
