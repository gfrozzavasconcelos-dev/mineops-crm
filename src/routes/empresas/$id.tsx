import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, QueryState } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger,
} from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StatusBadge, PriorityBadge, SituacaoBadge } from "@/components/StatusBadge";
import { ProximaAcaoCard } from "@/components/ProximaAcaoCard";
import { ArrowLeft, ArrowRight, Pencil, Plus, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { STATUS_EMPRESA, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import {
  situacaoEmpresa, contatosStats, isAbordado, isConversaAtiva, isEncerrado, getProximaAcaoEmpresa,
} from "@/lib/crm/situacao";
import { formatDateBR, formatMoeda, getLinkedinHref } from "@/lib/crm/format";
import { getSituacaoNegociosEmpresa, STATUS_RESUMO_LABEL } from "@/lib/crm/negocios";
import { getProximoContatoParaAbordagem, isFollowupVencido, diasDeAtraso } from "@/lib/crm/atividades";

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
type Negocio = {
  id: string; nome: string; status: string; valor_total: number | null; moeda: string;
  quantidade_licencas: number | null; tipo_licenca: string | null;
  periodo_contratado: string | null; duracao_meses: number | null;
  data_envio_proposta: string | null; proximo_followup: string | null;
  probabilidade: number | null; responsavel_id: string | null;
};
type Responsavel = { id: string; nome: string };

function EmpresaDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [openEdit, setOpenEdit] = useState(false);
  const [edit, setEdit] = useState<Partial<Empresa> | null>(null);

  const { data: empresa, isLoading, isError, error: empresaError } = useQuery({
    queryKey: ["empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("*").eq("id", id).single();
      if (error) throw error;
      return data as Empresa;
    },
  });
  if (isError && import.meta.env.DEV) console.error("[Empresa] falha ao carregar:", empresaError);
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
      const { data, error } = await supabase
        .from("negocios")
        .select("id,nome,status,valor_total,moeda,quantidade_licencas,tipo_licenca,periodo_contratado,duracao_meses,data_envio_proposta,proximo_followup,probabilidade,responsavel_id")
        .eq("empresa_id", id);
      if (error) throw error;
      return data as Negocio[];
    },
  });
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const situacao = useMemo(() => situacaoEmpresa(contatos, oportunidades), [contatos, oportunidades]);
  const stats = useMemo(() => contatosStats(contatos), [contatos]);
  const proximaAcao = useMemo(() => getProximaAcaoEmpresa(contatos, oportunidades), [contatos, oportunidades]);
  const situacaoNegocios = useMemo(() => getSituacaoNegociosEmpresa(negocios), [negocios]);
  const proximoFollowupNegocio = negocios
    .map((n) => n.proximo_followup)
    .filter((d): d is string => !!d)
    .sort()[0] ?? null;
  const responsavelNegocios = negocios.find((n) => n.responsavel_id)?.responsavel_id ?? null;

  const emConversa = contatos.filter((c) => isConversaAtiva(c.status));
  const jaAbordados = contatos.filter((c) => isAbordado(c.status) && !isConversaAtiva(c.status) && !isEncerrado(c.status));
  const naoAbordados = contatos.filter((c) => !isAbordado(c.status));
  const encerrados = contatos.filter((c) => isEncerrado(c.status));

  const proximoFollowup = contatos
    .map((c) => c.proximo_followup)
    .filter((d): d is string => !!d)
    .sort()[0] ?? null;
  const followupVencido = proximoFollowup ? isFollowupVencido({ proximo_followup: proximoFollowup }) : false;
  const followupAtraso = followupVencido && proximoFollowup ? diasDeAtraso(proximoFollowup) : null;

  // "Contato atual" = alguém já em conversa ativa, ou (se ninguém em conversa) quem está com
  // convite enviado aguardando aceite — o primeiro de cada lista, sem ranqueamento sofisticado.
  const contatoConviteEnviado = contatos.find((c) => c.status === "Convite enviado") ?? null;
  const contatoAtualRelacionado = emConversa[0] ?? contatoConviteEnviado ?? null;
  const proximoContatoSugerido = useMemo(() => getProximoContatoParaAbordagem(naoAbordados), [naoAbordados]);
  const contatoParaAbrir = contatoAtualRelacionado ?? proximoContatoSugerido;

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
      // Este diálogo edita status/prioridade/responsável — os mesmos campos que a edição
      // inline em empresas/index.tsx já invalida no Dashboard; faltava aqui (achado desta auditoria).
      qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
      toast.success("Empresa atualizada");
      setOpenEdit(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  if (isLoading || isError || !empresa) {
    return (
      <PageShell>
        <QueryState
          isLoading={isLoading} isError={isError} isEmpty={!isLoading && !isError && !empresa}
          errorLabel="Erro ao carregar esta empresa — verifique sua conexão e atualize a página."
          emptyLabel="Empresa não encontrada."
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="mb-4">
        <div className="flex items-center gap-2 flex-wrap">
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
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2">
          <span className="text-sm text-muted-foreground">
            {[empresa.segmento, empresa.commodity, empresa.tipo_operacao, [empresa.pais, empresa.estado].filter(Boolean).join("/"), respMap[empresa.responsavel_id ?? ""]].filter(Boolean).join(" · ")}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {empresa.linkedin && (
              <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                <a href={empresa.linkedin} target="_blank" rel="noreferrer"><ExternalLink className="h-3 w-3 mr-1" /> LinkedIn</a>
              </Button>
            )}
            {empresa.website && (
              <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                <a href={empresa.website} target="_blank" rel="noreferrer"><ExternalLink className="h-3 w-3 mr-1" /> Website</a>
              </Button>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-5 gap-2 mb-4">
        <Indicator label="Contatos" value={stats.total} search={{ empresaId: id, view: "todos" }} />
        <Indicator label="Abordados" value={stats.abordados} search={{ empresaId: id, view: "abordados" }} />
        <Indicator label="Não abordados" value={stats.naoAbordados} search={{ empresaId: id, view: "nao-abordados" }} />
        <Indicator label="Em conversa ativa" value={stats.conversaAtiva} tone="success" search={{ empresaId: id, view: "conversa-ativa" }} />
        <Indicator label="Encerrados" value={stats.encerrados} tone={stats.encerrados > 0 ? "destructive" : "default"} search={{ empresaId: id, view: "encerrados" }} />
      </div>

      <ProximaAcaoCard
        acao={proximaAcao}
        itens={[
          ...(contatoAtualRelacionado ? [{
            label: "Contato atual",
            value: <Link to="/contatos/$id" params={{ id: contatoAtualRelacionado.id }} className="hover:underline hover:text-accent">{contatoAtualRelacionado.nome}</Link>,
          }] : []),
          ...(proximoContatoSugerido ? [{
            label: "Próximo contato sugerido",
            value: <Link to="/contatos/$id" params={{ id: proximoContatoSugerido.id }} className="hover:underline hover:text-accent">{proximoContatoSugerido.nome}</Link>,
          }] : []),
          ...(proximoFollowup ? [{ label: "Próximo follow-up", value: formatDateBR(proximoFollowup), tone: followupVencido ? "destructive" as const : undefined }] : []),
          ...(followupAtraso !== null ? [{ label: "Atraso", value: `${followupAtraso} dia${followupAtraso === 1 ? "" : "s"}`, tone: "destructive" as const }] : []),
        ]}
        acoesRapidas={contatoParaAbrir ? (
          <Button size="sm" variant="outline" asChild>
            <Link to="/contatos/$id" params={{ id: contatoParaAbrir.id }}>Abrir contato <ArrowRight className="h-3.5 w-3.5 ml-1" /></Link>
          </Button>
        ) : undefined}
      />

      <ContatoSection titulo="Contatos em conversa ativa" contatos={emConversa} respMap={respMap} tone="success" vazio="Nenhum contato em conversa ativa." />
      <ContatoSection titulo="Contatos já abordados" contatos={jaAbordados} respMap={respMap} vazio="Nenhum contato abordado sem resposta ativa." />
      <ContatoSection titulo="Contatos ainda não abordados" contatos={naoAbordados} respMap={respMap} vazio="Todos os contatos já foram abordados." />
      <ContatoSection titulo="Contatos encerrados / descartados" contatos={encerrados} respMap={respMap} tone="destructive" vazio="Nenhum contato encerrado." />

      <Card className="mb-4">
        <CardHeader className="pb-2">
          <CardTitle className="text-base flex items-center justify-between flex-wrap gap-2">
            <span>Negócios / Propostas</span>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground font-normal">{negocios.length}</span>
              <Button variant="outline" size="sm" asChild>
                <Link to="/negocios" search={{ criarNovo: "sim", empresaId: id }}>
                  <Plus className="h-3.5 w-3.5 mr-1" /> Novo negócio
                </Link>
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {negocios.length === 0 && (
            <div className="text-xs text-muted-foreground">Nenhum negócio/proposta vinculada.</div>
          )}
          {negocios.length > 0 && (
            <div className="text-sm flex flex-wrap items-center gap-x-4 gap-y-1 pb-2 border-b">
              <span><span className="text-muted-foreground">Status: </span><span className="font-medium">{STATUS_RESUMO_LABEL[situacaoNegocios.statusResumo]}</span></span>
              <span><span className="text-muted-foreground">Valor em aberto: </span><span className="font-medium">{formatMoeda(situacaoNegocios.valorEmAberto)}</span></span>
              <span><span className="text-muted-foreground">Valor ganho: </span><span className="font-medium">{formatMoeda(situacaoNegocios.valorGanho)}</span></span>
              {proximoFollowupNegocio && (
                <span><span className="text-muted-foreground">Próximo follow-up: </span><span className="font-medium">{formatDateBR(proximoFollowupNegocio)}</span></span>
              )}
              {responsavelNegocios && (
                <span><span className="text-muted-foreground">Responsável: </span><span className="font-medium">{respMap[responsavelNegocios] ?? "—"}</span></span>
              )}
            </div>
          )}
          {negocios.map((n) => {
            const vencido = n.proximo_followup && new Date(n.proximo_followup) < new Date();
            return (
              <div key={n.id} className="border rounded-md p-2">
                <div className="flex items-start justify-between gap-2">
                  <Link to="/negocios/$id" params={{ id: n.id }} className="font-medium text-sm hover:underline hover:text-accent">{n.nome}</Link>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm text-muted-foreground">{formatMoeda(n.valor_total, n.moeda)}</span>
                    <StatusBadge value={n.status} />
                  </div>
                </div>
                <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 mt-1.5">
                  <span>Licenças: {n.quantidade_licencas ?? "—"}{n.tipo_licenca ? ` (${n.tipo_licenca})` : ""}</span>
                  <span>·</span>
                  <span>Tempo de uso: {n.duracao_meses ? `${n.duracao_meses} meses` : "—"}{n.periodo_contratado ? ` · ${n.periodo_contratado}` : ""}</span>
                  <span>·</span>
                  <span>Envio: {formatDateBR(n.data_envio_proposta)}</span>
                  <span>·</span>
                  <span className={vencido ? "text-destructive font-medium" : ""}>Próx. follow-up: {formatDateBR(n.proximo_followup)}</span>
                  <span>·</span>
                  <span>Responsável: {respMap[n.responsavel_id ?? ""] ?? "—"}</span>
                </div>
              </div>
            );
          })}
        </CardContent>
      </Card>

      {empresa.observacoes && (
        <Card>
          <CardHeader className="pb-2"><CardTitle className="text-base">Observações da empresa</CardTitle></CardHeader>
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
      <CardContent className="p-3">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-0.5 ${toneClass}`}>{value}</div>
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

const LIMITE_CONTATOS_VISIVEIS = 5;

function ContatoSection({ titulo, contatos, respMap, vazio, tone }: {
  titulo: string; contatos: Contato[]; respMap: Record<string, string>; vazio: string; tone?: "success" | "destructive";
}) {
  const [expandido, setExpandido] = useState(false);
  const borderClass = tone === "success" ? "border-success/30" : tone === "destructive" ? "border-destructive/30" : "";
  const restantes = contatos.length - LIMITE_CONTATOS_VISIVEIS;
  const visiveis = expandido ? contatos : contatos.slice(0, LIMITE_CONTATOS_VISIVEIS);
  return (
    <Card className={`mb-4 ${borderClass}`}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between">
          <span>{titulo}</span>
          <span className="text-xs text-muted-foreground font-normal">{contatos.length}</span>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-1.5">
        {contatos.length === 0 && <div className="text-xs text-muted-foreground">{vazio}</div>}
        {visiveis.map((c) => {
          const vencido = c.proximo_followup ? isFollowupVencido({ proximo_followup: c.proximo_followup }) : false;
          return (
            <div key={c.id} className="border rounded-md px-2.5 py-2 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link to="/contatos/$id" params={{ id: c.id }} className="font-medium text-sm hover:underline hover:text-accent">{c.nome}</Link>
                  <StatusBadge value={c.status} />
                  <PriorityBadge value={c.prioridade} />
                </div>
                <div className="text-xs text-muted-foreground truncate mt-0.5">{[c.cargo, c.area, c.senioridade].filter(Boolean).join(" · ") || "—"}</div>
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  {getLinkedinHref(c.linkedin) && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                      <a
                        href={getLinkedinHref(c.linkedin)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir perfil no LinkedIn"
                        className="hover:underline cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        LinkedIn
                      </a>
                    </span>
                  )}
                  {c.proximo_followup && (
                    <span className={`text-xs px-1.5 py-0.5 rounded ${vencido ? "bg-destructive/10 text-destructive" : "bg-secondary text-secondary-foreground"}`}>
                      Follow-up: {formatDateBR(c.proximo_followup)}
                    </span>
                  )}
                  <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                    Resp.: {respMap[c.responsavel_id ?? ""] ?? "—"}
                  </span>
                </div>
              </div>
              <Button size="sm" variant="ghost" asChild className="shrink-0 h-7 text-xs">
                <Link to="/contatos/$id" params={{ id: c.id }}>Abrir <ArrowRight className="h-3 w-3 ml-1" /></Link>
              </Button>
            </div>
          );
        })}
        {contatos.length > LIMITE_CONTATOS_VISIVEIS && (
          <Button
            variant="ghost" size="sm"
            className="w-full text-xs text-muted-foreground hover:text-accent"
            onClick={() => setExpandido((v) => !v)}
          >
            {expandido ? "Mostrar menos" : `Exibir mais ${restantes} contato${restantes === 1 ? "" : "s"}`}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
