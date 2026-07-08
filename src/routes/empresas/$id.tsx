import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, PriorityBadge, SituacaoBadge } from "@/components/StatusBadge";
import { ArrowLeft, Pencil } from "lucide-react";
import { toast } from "sonner";
import { STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import {
  situacaoEmpresa, contatosStats, isAbordado, isConversaAtiva, isEncerrado, getProximaAcaoEmpresa,
} from "@/lib/crm/situacao";
import { formatDateBR } from "@/lib/crm/format";

export const Route = createFileRoute("/empresas/$id")({
  component: EmpresaDetailPage,
});

type Empresa = {
  id: string; nome: string; pais: string | null; estado: string | null;
  segmento: string | null; commodity: string | null; tipo_operacao: string | null;
  porte: string | null; website: string | null; linkedin: string | null;
  status: string; prioridade: string; observacoes: string | null;
  responsavel_id: string | null;
};
type Contato = {
  id: string; nome: string; cargo: string; area: string | null; senioridade: string | null; status: string;
  prioridade: string; proximo_followup: string | null; linkedin: string | null;
  data_primeira_abordagem: string | null; data_ultima_interacao: string | null;
  responsavel_id: string | null; observacoes: string | null;
};
type Oportunidade = { id: string; etapa: string };
type Negocio = { id: string; nome: string; status: string; valor_total: number | null; moeda: string };
type Responsavel = { id: string; nome: string };

function formatMoeda(valor: number | null, moeda: string): string {
  if (valor == null) return "—";
  try {
    return Number(valor).toLocaleString("pt-BR", { style: "currency", currency: moeda || "BRL", maximumFractionDigits: 0 });
  } catch {
    return `${moeda} ${Number(valor).toLocaleString("pt-BR")}`;
  }
}

function EmpresaDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [openEdit, setOpenEdit] = useState(false);
  const [edit, setEdit] = useState<Partial<Empresa> | null>(null);

  const { data: empresa, isLoading } = useQuery({
    queryKey: ["empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("*").eq("id", id).single();
      if (error) throw error;
      return data as Empresa;
    },
  });
  const { data: contatos = [] } = useQuery({
    queryKey: ["contatos-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,data_primeira_abordagem,data_ultima_interacao,responsavel_id,observacoes")
        .eq("empresa_id", id)
        .order("nome");
      if (error) throw error;
      return data as Contato[];
    },
  });
  const { data: oportunidades = [] } = useQuery({
    queryKey: ["oportunidades-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("oportunidades").select("id,etapa").eq("empresa_id", id);
      if (error) throw error;
      return data as Oportunidade[];
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const { data: negocios = [] } = useQuery({
    queryKey: ["negocios-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios").select("id,nome,status,valor_total,moeda").eq("empresa_id", id);
      if (error) throw error;
      return data as Negocio[];
    },
  });
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const situacao = useMemo(() => situacaoEmpresa(contatos, oportunidades), [contatos, oportunidades]);
  const stats = useMemo(() => contatosStats(contatos), [contatos]);
  const proximaAcao = useMemo(() => getProximaAcaoEmpresa(contatos, oportunidades), [contatos, oportunidades]);

  const emConversa = contatos.filter((c) => isConversaAtiva(c.status));
  const jaAbordados = contatos.filter((c) => isAbordado(c.status) && !isConversaAtiva(c.status) && !isEncerrado(c.status));
  const naoAbordados = contatos.filter((c) => !isAbordado(c.status));
  const encerrados = contatos.filter((c) => isEncerrado(c.status));

  const proximoFollowup = contatos
    .map((c) => c.proximo_followup)
    .filter((d): d is string => !!d)
    .sort()[0] ?? null;

  const saveMut = useMutation({
    mutationFn: async (payload: Partial<Empresa>) => {
      const { error } = await supabase.from("empresas").update({
        status: payload.status, prioridade: payload.prioridade,
        responsavel_id: payload.responsavel_id, observacoes: payload.observacoes,
      } as never).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["empresa", id] });
      qc.invalidateQueries({ queryKey: ["empresas"] });
      toast.success("Empresa atualizada");
      setOpenEdit(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || !empresa) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  return (
    <PageShell>
      <div className="flex items-center gap-2 mb-1">
        <Button variant="ghost" size="icon" asChild><Link to="/empresas"><ArrowLeft className="h-4 w-4" /></Link></Button>
        <h1 className="text-xl font-semibold">{empresa.nome}</h1>
        <StatusBadge value={empresa.status} />
        <PriorityBadge value={empresa.prioridade} />
        <SituacaoBadge value={situacao} />
        <Dialog open={openEdit} onOpenChange={(o) => { setOpenEdit(o); if (o) setEdit(empresa); }}>
          <DialogTrigger asChild>
            <Button variant="ghost" size="icon" className="ml-auto"><Pencil className="h-4 w-4" /></Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader><DialogTitle>Editar situação comercial</DialogTitle></DialogHeader>
            {edit && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Status</Label>
                  <Select value={edit.status ?? ""} onValueChange={(v) => setEdit({ ...edit, status: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{STATUS_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Prioridade</Label>
                  <Select value={edit.prioridade ?? ""} onValueChange={(v) => setEdit({ ...edit, prioridade: v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{PRIORIDADE_EMPRESA.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="col-span-2">
                  <Label>Responsável comercial</Label>
                  <Select value={edit.responsavel_id ?? "none"} onValueChange={(v) => setEdit({ ...edit, responsavel_id: v === "none" ? null : v })}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Sem responsável</SelectItem>
                      {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2">
                  <Label>Observações</Label>
                  <Textarea rows={3} value={edit.observacoes ?? ""} onChange={(e) => setEdit({ ...edit, observacoes: e.target.value })} />
                </div>
              </div>
            )}
            <DialogFooter>
              <Button onClick={() => edit && saveMut.mutate(edit)} disabled={saveMut.isPending}>
                {saveMut.isPending ? "Salvando…" : "Salvar"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </div>
      <div className="text-sm text-muted-foreground mb-4">
        {[empresa.segmento, empresa.commodity, empresa.tipo_operacao, [empresa.pais, empresa.estado].filter(Boolean).join("/"), respMap[empresa.responsavel_id ?? ""]].filter(Boolean).join(" · ")}
        {empresa.linkedin && <> · <a href={empresa.linkedin} target="_blank" rel="noreferrer" className="text-accent hover:underline">LinkedIn</a></>}
        {empresa.website && <> · <a href={empresa.website} target="_blank" rel="noreferrer" className="text-accent hover:underline">Website</a></>}
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-3 mb-4">
        <Indicator label="Contatos" value={stats.total} search={{ empresaId: id, view: "todos" }} />
        <Indicator label="Abordados" value={stats.abordados} search={{ empresaId: id, view: "abordados" }} />
        <Indicator label="Não abordados" value={stats.naoAbordados} search={{ empresaId: id, view: "nao-abordados" }} />
        <Indicator label="Em conversa ativa" value={stats.conversaAtiva} tone="success" search={{ empresaId: id, view: "conversa-ativa" }} />
        <Indicator label="Encerrados" value={stats.encerrados} tone={stats.encerrados > 0 ? "destructive" : "default"} search={{ empresaId: id, view: "encerrados" }} />
      </div>

      <Card className="mb-4">
        <CardContent className="p-4 flex flex-wrap items-center gap-4">
          <div className="text-sm">
            <span className="text-muted-foreground">Próxima ação recomendada: </span>
            <span className="font-medium">{proximaAcao}</span>
          </div>
          {proximoFollowup && (
            <div className="text-sm">
              <span className="text-muted-foreground">Próximo follow-up: </span>
              <span className="font-medium">{formatDateBR(proximoFollowup)}</span>
            </div>
          )}
        </CardContent>
      </Card>

      <ContatoSection titulo="Contatos em conversa ativa" contatos={emConversa} respMap={respMap} tone="success" vazio="Nenhum contato em conversa ativa." />
      <ContatoSection titulo="Contatos já abordados" contatos={jaAbordados} respMap={respMap} vazio="Nenhum contato abordado sem resposta ativa." />
      <ContatoSection titulo="Contatos ainda não abordados" contatos={naoAbordados} respMap={respMap} vazio="Todos os contatos já foram abordados." />
      <ContatoSection titulo="Contatos encerrados / descartados" contatos={encerrados} respMap={respMap} tone="destructive" vazio="Nenhum contato encerrado." />

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center justify-between">
            <span>Negócios / Propostas</span>
            <span className="text-sm text-muted-foreground font-normal">{negocios.length}</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          {negocios.length === 0 && <div className="text-sm text-muted-foreground">Nenhum negócio/proposta vinculado a esta empresa.</div>}
          {negocios.map((n) => (
            <div key={n.id} className="flex items-center justify-between gap-2 border rounded-md p-2">
              <Link to="/negocios/$id" params={{ id: n.id }} className="font-medium text-sm hover:underline hover:text-accent">{n.nome}</Link>
              <div className="flex items-center gap-2 shrink-0">
                <span className="text-sm text-muted-foreground">{formatMoeda(n.valor_total, n.moeda)}</span>
                <StatusBadge value={n.status} />
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {empresa.observacoes && (
        <Card>
          <CardHeader><CardTitle className="text-base">Observações da empresa</CardTitle></CardHeader>
          <CardContent className="text-sm whitespace-pre-wrap">{empresa.observacoes}</CardContent>
        </Card>
      )}
    </PageShell>
  );
}

function Indicator({ label, value, tone, search }: {
  label: string; value: number; tone?: "success" | "destructive" | "default";
  search?: { empresaId: string; view: string };
}) {
  const toneClass = tone === "success" ? "text-success" : tone === "destructive" ? "text-destructive" : "text-primary";
  const card = (
    <Card className={search ? "transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full" : "h-full"}>
      <CardContent className="p-4">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-2xl font-semibold mt-1 ${toneClass}`}>{value}</div>
      </CardContent>
    </Card>
  );
  if (!search) return card;
  return (
    <Link to="/contatos" search={search} className="block" title="Ver contatos filtrados">
      {card}
    </Link>
  );
}

function ContatoSection({ titulo, contatos, respMap, vazio, tone }: {
  titulo: string; contatos: Contato[]; respMap: Record<string, string>; vazio: string; tone?: "success" | "destructive";
}) {
  const borderClass = tone === "success" ? "border-success/30" : tone === "destructive" ? "border-destructive/30" : "";
  return (
    <Card className={`mb-4 ${borderClass}`}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between">
          <span>{titulo}</span>
          <span className="text-sm text-muted-foreground font-normal">{contatos.length}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {contatos.length === 0 && <div className="text-sm text-muted-foreground">{vazio}</div>}
        {contatos.map((c) => {
          const meta = [
            c.data_primeira_abordagem && `1ª abordagem: ${formatDateBR(c.data_primeira_abordagem)}`,
            c.data_ultima_interacao && `Última interação: ${formatDateBR(c.data_ultima_interacao)}`,
            c.proximo_followup && `Follow-up: ${formatDateBR(c.proximo_followup)}`,
            `Responsável: ${respMap[c.responsavel_id ?? ""] ?? "—"}`,
          ].filter(Boolean) as string[];
          return (
            <div key={c.id} className="border rounded-md p-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link to="/contatos/$id" params={{ id: c.id }} className="font-medium hover:underline hover:text-accent">{c.nome}</Link>
                  <div className="text-xs text-muted-foreground truncate">{[c.cargo, c.area, c.senioridade].filter(Boolean).join(" · ")}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusBadge value={c.status} />
                  <PriorityBadge value={c.prioridade} />
                </div>
              </div>
              <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 mt-1.5">
                {c.linkedin && <a href={c.linkedin} target="_blank" rel="noreferrer" className="text-accent hover:underline">LinkedIn</a>}
                {c.linkedin && meta.length > 0 && <span>·</span>}
                {meta.map((m, i) => (
                  <span key={i} className="flex items-center gap-1.5">
                    {m}{i < meta.length - 1 && <span>·</span>}
                  </span>
                ))}
              </div>
              {c.observacoes && (
                <div className="text-xs text-muted-foreground mt-1 line-clamp-2">{c.observacoes}</div>
              )}
            </div>
          );
        })}
      </CardContent>
    </Card>
  );
}
