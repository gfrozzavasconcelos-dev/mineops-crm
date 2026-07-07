import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Building2, Users, MessageCircle, Calendar, FileText, Target,
  AlertTriangle, Percent, TrendingUp,
} from "lucide-react";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, CartesianGrid } from "recharts";
import { STATUS_CONTATO } from "@/lib/crm/constants";
import { situacaoEmpresa } from "@/lib/crm/situacao";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

async function fetchStats() {
  const [empresas, contatos, tarefas, oportunidades] = await Promise.all([
    supabase.from("empresas").select("id,status,prioridade"),
    supabase.from("contatos").select("id,status,prioridade,proximo_followup,empresa_id"),
    supabase.from("tarefas").select("id,status,data_vencimento"),
    supabase.from("oportunidades").select("id,etapa,valor_estimado,empresa_id"),
  ]);
  return {
    empresas: empresas.data ?? [],
    contatos: contatos.data ?? [],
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

function Dashboard() {
  const { data, isLoading } = useQuery({ queryKey: ["dashboard"], queryFn: fetchStats });

  if (isLoading || !data) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  const contatosMsgEnviada = data.contatos.filter((c) => ["Mensagem enviada","Conexão aceita","Respondeu","E-mail enviado","Apresentação enviada"].includes(c.status)).length;
  const conexoesAceitas = data.contatos.filter((c) => c.status === "Conexão aceita" || c.status === "Respondeu").length;
  const responderam = data.contatos.filter((c) => c.status === "Respondeu" || c.status === "Oportunidade criada").length;
  const reunioes = data.contatos.filter((c) => c.status === "Reunião agendada" || c.status === "Reunião realizada").length;
  const apresentacoes = data.contatos.filter((c) => c.status === "Apresentação enviada").length;
  const oportunidadesAbertas = data.oportunidades.filter((o) => !["Ganho","Perdido"].includes(o.etapa)).length;
  const followupsVencidos = data.contatos.filter((c) => c.proximo_followup && new Date(c.proximo_followup) < new Date()).length
    + data.tarefas.filter((t) => t.status !== "Concluída" && t.status !== "Cancelada" && t.data_vencimento && new Date(t.data_vencimento) < new Date()).length;

  const taxaResposta = contatosMsgEnviada > 0 ? Math.round((responderam / contatosMsgEnviada) * 100) : 0;
  const taxaReuniao = contatosMsgEnviada > 0 ? Math.round((reunioes / contatosMsgEnviada) * 100) : 0;

  const contatosPorEmpresa: Record<string, { status: string }[]> = {};
  data.contatos.forEach((c) => { if (c.empresa_id) (contatosPorEmpresa[c.empresa_id] ??= []).push(c); });
  const oportunidadesPorEmpresa: Record<string, { etapa: string }[]> = {};
  data.oportunidades.forEach((o) => { if (o.empresa_id) (oportunidadesPorEmpresa[o.empresa_id] ??= []).push(o); });
  let empresasSemContatos = 0;
  let empresasSemAbordagem = 0;
  let empresasComConversa = 0;
  data.empresas.forEach((e) => {
    const situacao = situacaoEmpresa(contatosPorEmpresa[e.id] ?? [], oportunidadesPorEmpresa[e.id] ?? []);
    if (situacao === "sem_contatos") empresasSemContatos++;
    if (situacao === "sem_abordagem") empresasSemAbordagem++;
    if (situacao === "conversa_ativa" || situacao === "oportunidade_aberta") empresasComConversa++;
  });
  const empresasSemConversa = data.empresas.length - empresasComConversa;
  const contatosAltaPrioridadeSemAbordagem = data.contatos.filter((c) => c.prioridade === "Alta" && c.status === "Não abordado").length;

  const funil = STATUS_CONTATO.map((s) => ({
    status: s,
    total: data.contatos.filter((c) => c.status === s).length,
  })).filter((x) => x.total > 0);

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 mb-6">
        <KpiCard icon={Building2} label="Empresas" value={data.empresas.length} to="/empresas" />
        <KpiCard icon={Users} label="Contatos" value={data.contatos.length} to="/contatos" />
        <KpiCard icon={MessageCircle} label="Mensagens enviadas" value={contatosMsgEnviada} to="/contatos" search={{ status: "Mensagem enviada" }} />
        <KpiCard icon={Users} label="Conexões aceitas" value={conexoesAceitas} tone="success" to="/contatos" search={{ status: "Conexão aceita" }} />
        <KpiCard icon={MessageCircle} label="Responderam" value={responderam} tone="success" to="/contatos" search={{ status: "Respondeu" }} />
        <KpiCard icon={Calendar} label="Reuniões" value={reunioes} tone="success" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
        <KpiCard icon={FileText} label="Apresentações enviadas" value={apresentacoes} to="/contatos" search={{ status: "Apresentação enviada" }} />
        <KpiCard icon={Target} label="Oportunidades abertas" value={oportunidadesAbertas} tone="success" to="/oportunidades" />
        <KpiCard icon={AlertTriangle} label="Empresas sem abordagem" value={empresasSemAbordagem} tone="warning" to="/empresas" search={{ view: "sem-abordagem" }} />
        <KpiCard icon={AlertTriangle} label="Follow-ups vencidos" value={followupsVencidos} tone="destructive" to="/tarefas" search={{ status: "Vencida" }} />
        <KpiCard icon={Building2} label="Empresas sem contatos" value={empresasSemContatos} tone="warning" to="/empresas" search={{ view: "sem-contatos" }} />
        <KpiCard icon={MessageCircle} label="Empresas em conversa ativa" value={empresasComConversa} tone="success" to="/empresas" search={{ view: "com-conversa" }} />
        <KpiCard icon={AlertTriangle} label="Empresas sem conversa ativa" value={empresasSemConversa} tone="warning" to="/empresas" search={{ view: "sem-conversa" }} />
        <KpiCard icon={AlertTriangle} label="Alta prioridade sem abordagem" value={contatosAltaPrioridadeSemAbordagem} tone="destructive" to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }} />
        <KpiCard icon={Percent} label="Taxa de resposta" value={`${taxaResposta}%`} hint="respostas / mensagens" to="/contatos" search={{ status: "Respondeu" }} />
        <KpiCard icon={TrendingUp} label="Taxa de reunião" value={`${taxaReuniao}%`} hint="reuniões / mensagens" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">Funil por status de contato</CardTitle></CardHeader>
        <CardContent>
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={funil} margin={{ top: 8, right: 8, left: 0, bottom: 60 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="status" angle={-30} textAnchor="end" interval={0} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} height={80} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: "var(--muted-foreground)" }} />
                <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8 }} />
                <Bar dataKey="total" fill="var(--accent)" radius={[4,4,0,0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>
    </PageShell>
  );
}
