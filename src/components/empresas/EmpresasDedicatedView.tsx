import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { ListPagination } from "@/components/ListPagination";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { Search, Building2 } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";

const PAGE_SIZE = 50;

type Empresa = {
  id: string; nome: string; status: string; prioridade: string; responsavel_id: string | null;
};
type ContatoMin = { empresa_id: string | null; status: string };
type Responsavel = { id: string; nome: string };

/**
 * Visão executiva dedicada de Empresas para um critério fixo calculado a partir dos
 * contatos vinculados (ex.: "sem abordagem"). Esses critérios não são uma coluna da
 * tabela `empresas` — dependem do conjunto de contatos de cada empresa — por isso o
 * filtro roda no cliente sobre a base de empresas (45 linhas hoje, mesmo desenho já
 * usado em `/empresas`, ver achado da Rodada 3). Nunca aparece como filtro removível.
 */
export function EmpresasDedicatedView({
  title, description, emptyTitle, emptyDescription, criterio,
}: {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  criterio: (contatosDaEmpresa: ContatoMin[]) => boolean;
}) {
  const [busca, setBusca] = useState("");
  const [fResponsavel, setFResponsavel] = useState("all");
  const [page, setPage] = useState(1);

  const { data: empresas = [], isLoading, isError } = useQuery({
    queryKey: ["empresas"],
    queryFn: async ({ signal }) => {
      const { data, error } = await supabase
        .from("empresas")
        .select("id,nome,pais,estado,segmento,commodity,tipo_operacao,porte,website,linkedin,status,prioridade,observacoes,responsavel_id")
        .order("nome")
        .abortSignal(signal);
      if (error) throw error;
      return data as Empresa[];
    },
  });
  const { data: contatosStatus = [] } = useQuery({
    queryKey: ["dashboard", "contatos"],
    queryFn: () => fetchAllRows<ContatoMin>("contatos", "status,prioridade,proximo_followup,empresa_id"),
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const contatosPorEmpresa = useMemo(() => {
    const map: Record<string, ContatoMin[]> = {};
    contatosStatus.forEach((c) => {
      if (!c.empresa_id) return;
      (map[c.empresa_id] ??= []).push(c);
    });
    return map;
  }, [contatosStatus]);

  const filtradas = useMemo(() => empresas.filter((e) => {
    if (busca && !e.nome.toLowerCase().includes(busca.toLowerCase())) return false;
    if (fResponsavel !== "all" && e.responsavel_id !== fResponsavel) return false;
    return criterio(contatosPorEmpresa[e.id] ?? []);
  }), [empresas, busca, fResponsavel, contatosPorEmpresa, criterio]);

  const totalPages = Math.max(1, Math.ceil(filtradas.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginadas = useMemo(
    () => filtradas.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filtradas, safePage],
  );

  return (
    <PageShell>
      <PageHeader
        title={title}
        description={isLoading ? "Carregando…" : isError ? "Erro ao carregar empresas — tente atualizar a página." : `${filtradas.length} empresa${filtradas.length === 1 ? "" : "s"}`}
        actions={<VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">{description}</p>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar empresa…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fResponsavel} onValueChange={setFResponsavel}>
            <SelectTrigger><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os responsáveis</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Empresa</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Contatos</TableHead>
              <TableHead>Responsável</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={5} className="text-center text-destructive py-8">Erro ao carregar empresas — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && paginadas.length === 0 && (
              <TableRow><TableCell colSpan={5}>
                <EmptyState icon={Building2} title={emptyTitle} description={emptyDescription} />
              </TableCell></TableRow>
            )}
            {paginadas.map((e) => (
              <TableRow key={e.id}>
                <TableCell>
                  <Link to="/empresas/$id" params={{ id: e.id }} className="font-medium hover:underline hover:text-accent">{e.nome}</Link>
                </TableCell>
                <TableCell><StatusBadge value={e.status} /></TableCell>
                <TableCell><PriorityBadge value={e.prioridade} /></TableCell>
                <TableCell className="text-sm text-muted-foreground">{(contatosPorEmpresa[e.id] ?? []).length}</TableCell>
                <TableCell className="text-sm">{respMap[e.responsavel_id ?? ""] ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={safePage} totalPages={totalPages} totalItems={filtradas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </Card>
    </PageShell>
  );
}
