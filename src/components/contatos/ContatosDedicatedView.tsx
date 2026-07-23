import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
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
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { Search, Users } from "lucide-react";
import { formatDateBR, sanitizeSearchText, escapeIlike } from "@/lib/crm/format";

const PAGE_SIZE = 50;

type Contato = {
  id: string; nome: string; empresa_id: string | null; cargo: string;
  status: string; prioridade: string; proximo_followup: string | null;
  responsavel_id: string | null; linkedin: string | null;
};
type Empresa = { id: string; nome: string };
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
  title, description, emptyTitle, emptyDescription, aplicarCriterio,
}: {
  title: string;
  description: string;
  emptyTitle: string;
  emptyDescription: string;
  /** Aplica o critério fixo desta visão (ex.: `q => q.eq("status", "Convite enviado")`). */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  aplicarCriterio: (q: any) => any;
}) {
  const [busca, setBusca] = useState("");
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const [fEmpresa, setFEmpresa] = useState("all");
  const [fResponsavel, setFResponsavel] = useState("all");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const t = setTimeout(() => setBuscaDebounced(busca), 300);
    return () => clearTimeout(t);
  }, [busca]);
  useEffect(() => { setPage(1); }, [buscaDebounced, fEmpresa, fResponsavel]);

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const { data: resultado, isLoading, isError } = useQuery({
    queryKey: ["contatos-dedicado", title, buscaDebounced, fEmpresa, fResponsavel, page],
    // Evita flicker de loading ao trocar de página/filtro — mesmo padrão de contatos/index.tsx (achado da auditoria de publicação).
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      let q = supabase
        .from("contatos")
        .select("id,nome,empresa_id,cargo,status,prioridade,proximo_followup,responsavel_id,linkedin", { count: "exact" })
        .abortSignal(signal);
      q = aplicarCriterio(q);
      const termo = sanitizeSearchText(buscaDebounced);
      if (termo) {
        const pattern = `%${escapeIlike(termo)}%`;
        q = q.or(`nome.ilike.${pattern},cargo.ilike.${pattern}`);
      }
      if (fEmpresa !== "all") q = q.eq("empresa_id", fEmpresa);
      if (fResponsavel !== "all") q = q.eq("responsavel_id", fResponsavel);
      const from = (page - 1) * PAGE_SIZE;
      const { data, error, count } = await q.order("nome").range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as Contato[], count: count ?? 0 };
    },
  });

  const rows = resultado?.rows ?? [];
  const total = resultado?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <PageShell>
      <PageHeader
        title={title}
        description={isLoading ? "Carregando…" : isError ? "Erro ao carregar contatos — tente atualizar a página." : `${total} contato${total === 1 ? "" : "s"}`}
        actions={<VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">{description}</p>

      <Card className="p-2.5 mb-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
          <div className="relative">
            <Search className="h-4 w-4 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Buscar por nome ou cargo…" className="pl-8" value={busca} onChange={(e) => setBusca(e.target.value)} />
          </div>
          <Select value={fEmpresa} onValueChange={setFEmpresa}>
            <SelectTrigger><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as empresas</SelectItem>
              {empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
            </SelectContent>
          </Select>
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
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Cargo</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Próximo follow-up</TableHead>
              <TableHead>Responsável</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {!isLoading && isError && <TableRow><TableCell colSpan={7} className="text-center text-destructive py-8">Erro ao carregar contatos — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow><TableCell colSpan={7}>
                <EmptyState icon={Users} title={emptyTitle} description={emptyDescription} />
              </TableCell></TableRow>
            )}
            {rows.map((c) => (
              <TableRow key={c.id}>
                <TableCell className="text-sm">
                  <ContatoNomeLinkedin id={c.id} nome={c.nome} linkedin={c.linkedin} />
                </TableCell>
                <TableCell className="text-sm">
                  {c.empresa_id && empresaMap[c.empresa_id]
                    ? <Link to="/empresas/$id" params={{ id: c.empresa_id }} className="hover:underline hover:text-accent">{empresaMap[c.empresa_id]}</Link>
                    : "—"}
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{c.cargo || "—"}</TableCell>
                <TableCell><StatusBadge value={c.status} /></TableCell>
                <TableCell><PriorityBadge value={c.prioridade} /></TableCell>
                <TableCell className="text-sm">{formatDateBR(c.proximo_followup)}</TableCell>
                <TableCell className="text-sm">{respMap[c.responsavel_id ?? ""] ?? "—"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} totalItems={total} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </Card>
    </PageShell>
  );
}
