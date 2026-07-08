import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Building2, Users, MessageCircle, Calendar, FileText, Target,
  AlertTriangle, Percent, TrendingUp, ChevronRight,
} from "lucide-react";
import {
  isAbordado, isConversaAtiva, isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva,
  isEmpresaSemContatos, isEmpresaSemAbordagem,
} from "@/lib/crm/situacao";
import { fetchAllRows } from "@/lib/crm/fetchAll";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

type ContatoStat = { id: string; status: string; prioridade: string; proximo_followup: string | null; empresa_id: string | null };

async function fetchStats() {
  const [empresas, contatos, tarefas, oportunidades] = await Promise.all([
    supabase.from("empresas").select("id,status,prioridade"),
    // .select("*") sem range() fica limitado a 1000 linhas pelo PostgREST — a base de
    // contatos já passou disso, então os indicadores precisam da tabela inteira.
    fetchAllRows<ContatoStat>("contatos", "id,status,prioridade,proximo_followup,empresa_id"),
    supabase.from("tarefas").select("id,status,data_vencimento"),
    supabase.from("oportunidades").select("id,etapa,valor_estimado,empresa_id"),
  ]);
  return {
    empresas: empresas.data ?? [],
    contatos,
    tarefas: tarefas.data ?? [],
    oportunidades: oportunidades.data ?? [],
  };
}

function KpiCard({ icon: Icon, label, value, hint, tone, to, search }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: number | string; hint?: string;
  tone?: "default" | "success" | "warning" | "destructive";
  to?: string;
  search?: Record<string, string>;
}) {
  const toneClass = tone === "success" ? "text-success" : tone === "warning" ? "text-warning-foreground"
    : tone === "destructive" ? "text-destructive" : "text-primary";
  const card = (
    <Card className={to ? "transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full" : "h-full"}>
      <CardContent className="p-4">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
            <div className={`text-2xl font-semibold mt-1 ${toneClass}`}>{value}</div>
            {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
          </div>
          <Icon className={`h-5 w-5 ${toneClass}`} />
        </div>
      </CardContent>
    </Card>
  );
  if (!to) return card;
  return (
    <Link to={to} search={search} className="block" title="Clique para ver detalhes">
      {card}
    </Link>
  );
}

/** Cabeçalho discreto de agrupamento de indicadores (só organiza visualmente, sem alterar dados). */
function KpiSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">{title}</div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">{children}</div>
    </div>
  );
}

/** Linha compacta e clicável da seção "Ações prioritárias" — substitui o gráfico de funil. */
function PriorityActionRow({ icon: Icon, label, description, value, tone, to, search }: {
  icon: React.ComponentType<{ className?: string }>; label: string; description: string; value: number;
  tone?: "default" | "warning" | "destructive";
  to: string; search?: Record<string, string>;
}) {
  const toneClass = tone === "warning" ? "text-warning-foreground" : tone === "destructive" ? "text-destructive" : "text-primary";
  const iconBgClass = tone === "warning" ? "bg-warning/15" : tone === "destructive" ? "bg-destructive/10" : "bg-accent/10";
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0 hover:bg-muted/50 -mx-1 px-1 rounded-md transition-colors group"
      title="Clique para ver detalhes"
    >
      <div className={`h-8 w-8 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}>
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground truncate">{description}</div>
      </div>
      <div className={`text-xl font-semibold shrink-0 ${toneClass}`}>{value}</div>
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function Dashboard() {
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: fetchStats });

  if (isLoading || !data) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  // "Mensagens enviadas" = total de contatos já abordados (todo status diferente de "Não abordado"
  // implica que uma mensagem foi enviada em algum momento do funil) — mesma regra de isAbordado()
  // usada pela aba "Abordados" de /contatos, então o número bate com o filtro ao clicar.
  const mensagensEnviadas = data.contatos.filter((c) => isAbordado(c.status)).length;
  const conexoesAceitas = data.contatos.filter((c) => c.status === "Conexão aceita").length;
  // "Responderam" = contatos em conversa ativa (mesma regra oficial de isConversaAtiva).
  const responderam = data.contatos.filter((c) => isConversaAtiva(c.status)).length;
  const reunioes = data.contatos.filter((c) => c.status === "Reunião agendada" || c.status === "Reunião realizada").length;
  const apresentacoes = data.contatos.filter((c) => c.status === "Apresentação enviada").length;
  const oportunidadesAbertas = data.oportunidades.filter((o) => !["Ganho","Perdido"].includes(o.etapa)).length;
  const followupsVencidos = data.contatos.filter((c) => c.proximo_followup && new Date(c.proximo_followup) < new Date()).length
    + data.tarefas.filter((t) => t.status !== "Concluída" && t.status !== "Cancelada" && t.data_vencimento && new Date(t.data_vencimento) < new Date()).length;

  // Taxas usam o mesmo denominador (mensagensEnviadas = total abordado), evitando números ambíguos.
  const taxaResposta = mensagensEnviadas > 0 ? Math.round((responderam / mensagensEnviadas) * 100) : 0;
  const taxaReuniao = mensagensEnviadas > 0 ? Math.round((reunioes / mensagensEnviadas) * 100) : 0;

  const contatosPorEmpresa: Record<string, { status: string }[]> = {};
  data.contatos.forEach((c) => { if (c.empresa_id) (contatosPorEmpresa[c.empresa_id] ??= []).push(c); });
  let empresasSemContatos = 0;
  let empresasSemAbordagem = 0;
  let empresasComConversa = 0;
  let empresasSemConversa = 0;
  data.empresas.forEach((e) => {
    const contatosDaEmpresa = contatosPorEmpresa[e.id] ?? [];
    if (isEmpresaSemContatos(contatosDaEmpresa)) empresasSemContatos++;
    if (isEmpresaSemAbordagem(contatosDaEmpresa)) empresasSemAbordagem++;
    // Regra oficial: conversa ativa depende só do status dos contatos, nunca da tabela de
    // oportunidades — uma oportunidade aberta sem contato ativo não conta aqui.
    if (isEmpresaEmConversaAtiva(contatosDaEmpresa)) empresasComConversa++;
    if (isEmpresaSemConversaAtiva(contatosDaEmpresa)) empresasSemConversa++;
  });
  const contatosAltaPrioridadeSemAbordagem = data.contatos.filter((c) => c.prioridade === "Alta" && c.status === "Não abordado").length;

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <KpiSection title="Base comercial">
        <KpiCard icon={Building2} label="Empresas" value={data.empresas.length} to="/empresas" />
        <KpiCard icon={Users} label="Contatos" value={data.contatos.length} to="/contatos" />
      </KpiSection>

      <KpiSection title="Abordagem e engajamento">
        <KpiCard icon={MessageCircle} label="Mensagens enviadas" value={mensagensEnviadas} to="/contatos" search={{ view: "abordados" }} />
        <KpiCard icon={Users} label="Conexões aceitas" value={conexoesAceitas} tone="success" to="/contatos" search={{ status: "Conexão aceita" }} />
        <KpiCard icon={MessageCircle} label="Responderam" value={responderam} tone="success" to="/contatos" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={Calendar} label="Reuniões" value={reunioes} tone="success" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
        <KpiCard icon={FileText} label="Apresentações enviadas" value={apresentacoes} to="/contatos" search={{ status: "Apresentação enviada" }} />
      </KpiSection>

      <KpiSection title="Alertas comerciais">
        <KpiCard icon={AlertTriangle} label="Empresas sem abordagem" value={empresasSemAbordagem} tone="warning" to="/empresas" search={{ view: "sem-abordagem" }} />
        <KpiCard icon={AlertTriangle} label="Follow-ups vencidos" value={followupsVencidos} tone="destructive" to="/tarefas" />
        <KpiCard icon={Building2} label="Empresas sem contatos" value={empresasSemContatos} tone="warning" to="/empresas" search={{ view: "sem-contatos" }} />
        <KpiCard icon={AlertTriangle} label="Empresas sem conversa ativa" value={empresasSemConversa} tone="warning" to="/empresas" search={{ view: "sem-conversa-ativa" }} />
        <KpiCard icon={AlertTriangle} label="Alta prioridade sem abordagem" value={contatosAltaPrioridadeSemAbordagem} tone="destructive" to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }} />
      </KpiSection>

      <KpiSection title="Oportunidades e conversão">
        <KpiCard icon={Target} label="Oportunidades abertas" value={oportunidadesAbertas} tone="success" to="/oportunidades" />
        <KpiCard icon={MessageCircle} label="Empresas em conversa ativa" value={empresasComConversa} tone="success" to="/empresas" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={Percent} label="Taxa de resposta" value={`${taxaResposta}%`} hint="em conversa ativa / abordados" to="/contatos" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={TrendingUp} label="Taxa de reunião" value={`${taxaReuniao}%`} hint="reuniões / abordados" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
      </KpiSection>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ações prioritárias</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <PriorityActionRow
            icon={AlertTriangle} label="Follow-ups vencidos" tone="destructive"
            description="Contatos e tarefas com prazo de follow-up já vencido"
            value={followupsVencidos} to="/tarefas"
          />
          <PriorityActionRow
            icon={Building2} label="Empresas sem abordagem" tone="warning"
            description="Nenhum contato foi abordado ainda"
            value={empresasSemAbordagem} to="/empresas" search={{ view: "sem-abordagem" }}
          />
          <PriorityActionRow
            icon={Building2} label="Empresas sem contatos" tone="warning"
            description="Nenhum contato cadastrado para a empresa"
            value={empresasSemContatos} to="/empresas" search={{ view: "sem-contatos" }}
          />
          <PriorityActionRow
            icon={Users} label="Alta prioridade sem abordagem" tone="destructive"
            description="Contatos de alta prioridade aguardando a primeira abordagem"
            value={contatosAltaPrioridadeSemAbordagem} to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }}
          />
          <PriorityActionRow
            icon={Target} label="Oportunidades abertas"
            description="Oportunidades comerciais em andamento no funil"
            value={oportunidadesAbertas} to="/oportunidades"
          />
        </CardContent>
      </Card>
    </PageShell>
  );
}
