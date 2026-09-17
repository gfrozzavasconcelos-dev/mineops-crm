import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableHeader } from "@/components/SortableHeader";
import {
  proximoEstadoOrdenacao,
  compararDataComNullPorUltimo,
  construirRankOrdenado,
  type SortDirection,
} from "@/lib/crm/ordenacao";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { ListPagination } from "@/components/ListPagination";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { Users } from "lucide-react";
import { formatDateBR, sanitizeSearchText, escapeIlike } from "@/lib/crm/format";
import { PRIORIDADE_CONTATO } from "@/lib/crm/constants";
import { fetchAllRows } from "@/lib/crm/fetchAll";

const PAGE_SIZE = 50;

// Fonte ÚNICA da hierarquia real de prioridade de Contato (nunca alfabética —
// "Alta" > "Média" > "Baixa" > "Descartar", nesta ordem declarada em
// constants.ts) — construirRankOrdenado (ordenacao.ts) é o mesmo utilitário
// que qualquer nova tela ordenável deve reaproveitar, nunca um
// `Object.fromEntries` redigitado por tela.
const PRIORIDADE_RANK = construirRankOrdenado(PRIORIDADE_CONTATO);

type SortField = "nome" | "empresa" | "cargo" | "prioridade" | "proximo_followup" | "responsavel";

type Contato = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string;
  status: string;
  prioridade: string;
  proximo_followup: string | null;
  responsavel_id: string | null;
  linkedin: string | null;
  fonte: string | null;
};
type Responsavel = { id: string; nome: string };

/**
 * Visão executiva dedicada de Contatos para um critério fixo (ex.: "Convites
 * enviados", "Em conversa ativa"). O critério principal é aplicado direto na
 * consulta ao servidor e NUNCA aparece como filtro removível — é a própria razão
 * da página existir, não algo que o usuário escolheu (Rodada 5, Parte 5/8).
 *
 * `aplicarCriterio` recebe o query builder do Supabase e retorna a versão já
 * filtrada (ex.: `q => q.eq("status", "Convite enviado")`).
 */
export function ContatosDedicatedView({
  title,
  description,
  emptyTitle,
  emptyDescription,
  aplicarCriterio,
  actions,
}: {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  /** Aplica o critério fixo desta visão (ex.: `q => q.eq("status", "Convite enviado")`). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aplicarCriterio: (q: any) => any;
  /** Conteúdo do cabeçalho (`PageHeader.actions`) — `<VoltarDashboardButton />`
   * por padrão (comportamento inalterado dos 8 consumidores existentes, todos
   * telas de drill-down do Dashboard). Sobrescrito pelo modo "Lista" de
   * /leads (2026-08-28), que não é um drill-down — o cabeçalho ali é o
   * alternador Pipeline/Lista/Análise, não "Voltar ao Dashboard". */
  actions?: ReactNode;
}) {
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const [fEmpresa, setFEmpresa] = useState("all");
  const [fResponsavel, setFResponsavel] = useState("all");
  const [page, setPage] = useState(1);
  const [sortField, setSortField] = useState<SortField | null>(null);
  const [sortDir, setSortDir] = useState<SortDirection>(null);

  useEffect(() => {
    setPage(1);
  }, [buscaDebounced, fEmpresa, fResponsavel]);

  function handleSort(campo: SortField) {
    const next = proximoEstadoOrdenacao(campo, sortField, sortDir);
    setSortField(next.campo as SortField | null);
    setSortDir(next.direcao);
  }

  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  // Busca a POPULAÇÃO INTEIRA que casa com o critério fixo + filtros (nunca
  // só a página visível): ordenar reduzindo ao que está carregado inflaria
  // "Empresa"/"Responsável" (nomes só existem via empresaMap/respMap, PostgREST
  // não pode ordenar por eles sem `!inner()` — que ESCONDERIA contato sem
  // vínculo, ver leadsPipeline.ts — ou por "Prioridade" (hierarquia real
  // Alta > Média > Baixa, nunca alfabética, sem coluna/enum própria no banco
  // para o Postgres ordenar sozinho). fetchAllRows (mesma função usada por
  // Dashboard/Empresas/Oportunidades/Tarefas para datasets deste porte — um
  // critério fixo aqui é sempre um SUBCONJUNTO focado da tabela `contatos`,
  // nunca a tabela inteira) pagina em lotes de 1000 por baixo, então isto
  // troca "servidor pagina 50, ordenado só por nome" por "servidor filtra,
  // cliente ordena/pagina a coleção COMPLETA" — a única forma de a ordenação
  // representar a coleção inteira sem migration/view nova.
  const {
    data: todasAsLinhas = [],
    isLoading,
    isError,
  } = useQuery({
    queryKey: ["contatos-dedicado", title, buscaDebounced, fEmpresa, fResponsavel],
    staleTime: 15_000,
    queryFn: () =>
      fetchAllRows<Contato>(
        "contatos",
        "id,nome,empresa_id,cargo,status,prioridade,proximo_followup,responsavel_id,linkedin,fonte",
        (q) => {
          q = aplicarCriterio(q);
          const termo = sanitizeSearchText(buscaDebounced);
          if (termo) {
            const pattern = `%${escapeIlike(termo)}%`;
            q = q.or(`nome.ilike.${pattern},cargo.ilike.${pattern}`);
          }
          if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
          if (fResponsavel !== "all") q = q.eq("responsavel_id", fResponsavel);
          return q;
        },
      ),
  });

  const linhasOrdenadas = useMemo(() => {
    if (!sortField) return todasAsLinhas;
    const mul = sortDir === "desc" ? -1 : 1;
    const arr = [...todasAsLinhas];
    arr.sort((a, b) => {
      switch (sortField) {
        case "nome":
          return mul * a.nome.localeCompare(b.nome);
        case "cargo":
          return mul * (a.cargo || "").localeCompare(b.cargo || "");
        case "empresa":
          return (
            mul *
            (empresaMap[a.empresa_id ?? ""] ?? "").localeCompare(
              empresaMap[b.empresa_id ?? ""] ?? "",
            )
          );
        case "responsavel":
          return (
            mul *
            (respMap[a.responsavel_id ?? ""] ?? "").localeCompare(
              respMap[b.responsavel_id ?? ""] ?? "",
            )
          );
        case "prioridade":
          return (
            mul * ((PRIORIDADE_RANK[a.prioridade] ?? 99) - (PRIORIDADE_RANK[b.prioridade] ?? 99))
          );
        case "proximo_followup":
          return compararDataComNullPorUltimo(a.proximo_followup, b.proximo_followup, mul);
        default:
          return 0;
      }
    });
    return arr;
  }, [todasAsLinhas, sortField, sortDir, empresaMap, respMap]);

  const total = todasAsLinhas.length;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const rows = useMemo(
    () => linhasOrdenadas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [linhasOrdenadas, page],
  );

  return (
    <PageShell>
      <PageHeader
        title={title}
        description={
          isLoading
            ? "Carregando…"
            : isError
              ? "Erro ao carregar contatos — tente atualizar a página."
              : `${total} contato${total === 1 ? "" : "s"}`
        }
        actions={actions ?? <VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">{description}</p>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <DebouncedSearchInput
            value={buscaDebounced}
            onDebouncedChange={setBuscaDebounced}
            placeholder="Buscar por nome ou cargo…"
          />
          <Select value={fEmpresa} onValueChange={setFEmpresa}>
            <SelectTrigger>
              <SelectValue placeholder="Empresa" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as empresas</SelectItem>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={fResponsavel} onValueChange={setFResponsavel}>
            <SelectTrigger>
              <SelectValue placeholder="Responsável" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os responsáveis</SelectItem>
              {responsaveis.map((r) => (
                <SelectItem key={r.id} value={r.id}>
                  {r.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <SortableHeader
                label="Contato"
                active={sortField === "nome"}
                direction={sortField === "nome" ? sortDir : null}
                onSort={() => handleSort("nome")}
              />
              <SortableHeader
                label="Empresa"
                active={sortField === "empresa"}
                direction={sortField === "empresa" ? sortDir : null}
                onSort={() => handleSort("empresa")}
              />
              <SortableHeader
                label="Cargo"
                active={sortField === "cargo"}
                direction={sortField === "cargo" ? sortDir : null}
                onSort={() => handleSort("cargo")}
              />
              <TableHead>Status</TableHead>
              <SortableHeader
                label="Prioridade"
                active={sortField === "prioridade"}
                direction={sortField === "prioridade" ? sortDir : null}
                onSort={() => handleSort("prioridade")}
              />
              <SortableHeader
                label="Próximo follow-up"
                active={sortField === "proximo_followup"}
                direction={sortField === "proximo_followup" ? sortDir : null}
                onSort={() => handleSort("proximo_followup")}
              />
              <SortableHeader
                label="Responsável"
                active={sortField === "responsavel"}
                direction={sortField === "responsavel" ? sortDir : null}
                onSort={() => handleSort("responsavel")}
              />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-muted-foreground py-8">
                  Carregando…
                </TableCell>
              </TableRow>
            )}
            {!isLoading && isError && (
              <TableRow>
                <TableCell colSpan={7} className="text-center text-destructive py-8">
                  Erro ao carregar contatos — tente atualizar a página.
                </TableCell>
              </TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={7}>
                  <EmptyState icon={Users} title={emptyTitle} description={emptyDescription} />
                </TableCell>
              </TableRow>
            )}
            {rows.map((c) => (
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
                <TableCell className="text-sm text-muted-foreground">{c.cargo || "—"}</TableCell>
                <TableCell>
                  <StatusBadge value={c.status} />
                </TableCell>
                <TableCell>
                  <PriorityBadge value={c.prioridade} />
                </TableCell>
                <TableCell className="text-sm">{formatDateBR(c.proximo_followup)}</TableCell>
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
