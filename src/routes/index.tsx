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
        <KpiCard icon={MessageCircle} label="Mensagens enviadas" value={mensagensEnviadas} to="/contatos" search={{ view: "abordados" }} />
        <KpiCard icon={Users} label="Conexões aceitas" value={conexoesAceitas} tone="success" to="/contatos" search={{ status: "Conexão aceita" }} />
        <KpiCard icon={MessageCircle} label="Responderam" value={responderam} tone="success" to="/contatos" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={Calendar} label="Reuniões" value={reunioes} tone="success" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
        <KpiCard icon={FileText} label="Apresentações enviadas" value={apresentacoes} to="/contatos" search={{ status: "Apresentação enviada" }} />
        <KpiCard icon={Target} label="Oportunidades abertas" value={oportunidadesAbertas} tone="success" to="/oportunidades" />
        <KpiCard icon={AlertTriangle} label="Empresas sem abordagem" value={empresasSemAbordagem} tone="warning" to="/empresas" search={{ view: "sem-abordagem" }} />
        <KpiCard icon={AlertTriangle} label="Follow-ups vencidos" value={followupsVencidos} tone="destructive" to="/tarefas" />
        <KpiCard icon={Building2} label="Empresas sem contatos" value={empresasSemContatos} tone="warning" to="/empresas" search={{ view: "sem-contatos" }} />
        <KpiCard icon={MessageCircle} label="Empresas em conversa ativa" value={empresasComConversa} tone="success" to="/empresas" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={AlertTriangle} label="Empresas sem conversa ativa" value={empresasSemConversa} tone="warning" to="/empresas" search={{ view: "sem-conversa-ativa" }} />
        <KpiCard icon={AlertTriangle} label="Alta prioridade sem abordagem" value={contatosAltaPrioridadeSemAbordagem} tone="destructive" to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }} />
        <KpiCard icon={Percent} label="Taxa de resposta" value={`${taxaResposta}%`} hint="em conversa ativa / abordados" to="/contatos" search={{ view: "conversa-ativa" }} />
        <KpiCard icon={TrendingUp} label="Taxa de reunião" value={`${taxaReuniao}%`} hint="reuniões / abordados" to="/contatos" search={{ status: "Reunião agendada,Reunião realizada" }} />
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
