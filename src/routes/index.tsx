import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Building2, Users, MessageCircle, Target,
  AlertTriangle, Percent, ChevronRight, ListChecks,
} from "lucide-react";
import {
  isAbordado, isConversaAtiva, isEmpresaEmConversaAtiva, isEmpresaSemConversaAtiva,
  isEmpresaSemContatos, isEmpresaSemAbordagem,
} from "@/lib/crm/situacao";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { getResumoAtividadesDashboard, type ContatoParaAtividade } from "@/lib/crm/atividades";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

type EmpresaStat = { id: string; status: string; prioridade: string };
type ContatoStat = { id: string; status: string; prioridade: string; proximo_followup: string | null; empresa_id: string | null };
type TarefaStat = { id: string; status: string; data_vencimento: string | null };

// "Mensagens enviadas" conta tudo que já avançou além de "Convite enviado" — um convite/
// conexão de LinkedIn aceito ainda não significa que uma mensagem foi enviada.
const STATUS_MENSAGEM_OU_ALEM = [
  "Mensagem enviada", "Respondeu", "E-mail enviado", "Apresentação enviada",
  "Follow-up necessário", "Reunião agendada", "Reunião realizada", "Oportunidade criada",
  "Sem interesse", "Sem fit", "Perdido", "Cliente",
];

/**
 * Três consultas independentes (em vez de uma só combinada) para que uma falha em
 * "tarefas", por exemplo, não derrube os cards que só precisam de "contatos"/
 * "empresas" — cada card sabe exatamente de qual consulta depende e mostra "Erro"
 * só nesse card, nunca "0" (ver QueryState/KpiCard abaixo e Escopo 4 da auditoria).
 */
// Chaves em array ["dashboard", "<entidade>"] (em vez de uma string só
// "dashboard-<entidade>") de propósito: assim, qc.invalidateQueries({ queryKey:
// ["dashboard"] }), já chamado em 13 pontos do app após mutações, invalida as
// 3 de uma vez por prefixo — antes disso, a chave era uma string diferente
// ("dashboard-empresas" etc.) e nenhuma dessas invalidações nunca funcionava
// (ver docs/diagnostico-performance-arquitetura-crm.md, achado #6).
function useDashboardData() {
  const empresasQ = useQuery({
    queryKey: ["dashboard", "empresas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id,status,prioridade");
      if (error) throw error;
      return data as EmpresaStat[];
    },
  });
  const contatosQ = useQuery({
    queryKey: ["dashboard", "contatos"],
    // fetchAllRows pagina em lotes de 1000 — select direto sem range ficaria truncado
    // no limite padrão do PostgREST (a base de contatos já passou de 1000 linhas).
    // fetchAllRows já lança erro internamente se algum lote falhar.
    queryFn: () => fetchAllRows<ContatoStat>("contatos", "id,status,prioridade,proximo_followup,empresa_id"),
  });
  const tarefasQ = useQuery({
    queryKey: ["dashboard", "tarefas"],
    queryFn: async () => {
      const { data, error } = await supabase.from("tarefas").select("id,status,data_vencimento");
      if (error) throw error;
      return data as TarefaStat[];
    },
  });
  return { empresasQ, contatosQ, tarefasQ };
}

function KpiCard({ icon: Icon, label, value, hint, tone, to, search, error }: {
  icon: React.ComponentType<{ className?: string }>; label: string; value: number | string; hint?: string;
  tone?: "default" | "success" | "warning" | "destructive";
  to?: string;
  search?: Record<string, string>;
  /** true quando a consulta da qual este card depende falhou — mostra "Erro" em vez de um número, nunca "0" falso. */
  error?: boolean;
}) {
  const toneClass = error ? "text-destructive" : tone === "success" ? "text-success" : tone === "warning" ? "text-warning-foreground"
    : tone === "destructive" ? "text-destructive" : "text-primary";
  const card = (
    <Card className={to ? "transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full" : "h-full"}>
      <CardContent className="p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
            <div className={`text-xl font-semibold mt-0.5 ${toneClass}`} title={error ? "Não foi possível carregar este dado — tente atualizar a página." : undefined}>
              {error ? "Erro" : value}
            </div>
            {hint && !error && <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>}
          </div>
          <Icon className={`h-4 w-4 ${toneClass}`} />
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
    <div className="mb-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">{title}</div>
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">{children}</div>
    </div>
  );
}

/**
 * Card em destaque da rotina comercial diária — total de follow-ups/atividades com
 * proximo_followup hoje ou vencido (exclui contatos encerrados/Cliente, ver
 * getResumoAtividadesDashboard em atividades.ts). Leva para a mesma view usada pela
 * lista (/contatos?view=atividades-hoje), garantindo que a contagem aqui e na lista
 * batem sempre (mesma régua central).
 */
function AtividadesHojeCard({ hoje, vencidas, total, error }: { hoje: number; vencidas: number; total: number; error?: boolean }) {
  return (
    <Link
      to="/contatos"
      search={{ view: "atividades-hoje" }}
      className="block mb-3"
      title="Clique para ver as atividades comerciais de hoje"
    >
      <Card className="border-accent/40 bg-accent/5 transition-colors hover:border-accent hover:shadow-sm cursor-pointer">
        <CardContent className="p-3 flex items-center gap-4">
          <div className="h-11 w-11 rounded-md bg-accent/15 flex items-center justify-center shrink-0">
            <ListChecks className="h-5 w-5 text-accent" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold">Atividades de hoje</div>
            <div className="text-xs text-muted-foreground">Follow-ups e ações comerciais para executar</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {!error && vencidas > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-destructive/10 text-destructive border border-destructive/30">
                {vencidas} vencida{vencidas === 1 ? "" : "s"}
              </span>
            )}
            {!error && hoje > 0 && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-accent/15 text-accent border border-accent/30">
                {hoje} hoje
              </span>
            )}
            <div className={`text-2xl font-semibold ${error ? "text-destructive" : "text-primary"}`}>
              {error ? "Erro" : total}
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/** Linha compacta e clicável da seção "Ações prioritárias" — substitui o gráfico de funil. */
function PriorityActionRow({ icon: Icon, label, description, value, tone, to, search, error }: {
  icon: React.ComponentType<{ className?: string }>; label: string; description: string; value: number;
  tone?: "default" | "warning" | "destructive";
  to: string; search?: Record<string, string>;
  /** true quando a consulta da qual esta linha depende falhou — mostra "Erro" em vez de um número. */
  error?: boolean;
}) {
  const toneClass = error ? "text-destructive" : tone === "warning" ? "text-warning-foreground" : tone === "destructive" ? "text-destructive" : "text-primary";
  const iconBgClass = tone === "warning" ? "bg-warning/15" : tone === "destructive" ? "bg-destructive/10" : "bg-accent/10";
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-3 py-2 first:pt-0 last:pb-0 hover:bg-muted/50 -mx-1 px-1 rounded-md transition-colors group"
      title="Clique para ver detalhes"
    >
      <div className={`h-8 w-8 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}>
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground truncate">{description}</div>
      </div>
      <div className={`text-xl font-semibold shrink-0 ${toneClass}`}>{error ? "Erro" : value}</div>
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function Dashboard() {
  const { empresasQ, contatosQ, tarefasQ } = useDashboardData();
  const anyLoading = empresasQ.isLoading || contatosQ.isLoading || tarefasQ.isLoading;

  if (empresasQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar empresas:", empresasQ.error);
  if (contatosQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar contatos:", contatosQ.error);
  if (tarefasQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar tarefas:", tarefasQ.error);

  if (anyLoading) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  // Nenhuma consulta com erro cai em array vazio silenciosamente — os arrays abaixo só
  // servem para cálculo seguro; a exibição de cada card usa as flags *Falhou para
  // mostrar "Erro" em vez de fingir que o valor é 0 (ver KpiCard/PriorityActionRow).
  const empresas = empresasQ.data ?? [];
  const contatos = contatosQ.data ?? [];
  const tarefas = tarefasQ.data ?? [];
  const empresasFalhou = empresasQ.isError;
  const contatosFalhou = contatosQ.isError;
  const tarefasFalhou = tarefasQ.isError;
  // Cards que combinam contatos agrupados por empresa dependem das duas consultas.
  const empresasAgrupadasFalhou = empresasFalhou || contatosFalhou;
  const followupsFalhou = contatosFalhou || tarefasFalhou;

  // "Mensagens enviadas" = tudo que avançou além de "Convite enviado" (ver STATUS_MENSAGEM_OU_ALEM).
  const mensagensEnviadas = contatos.filter((c) => STATUS_MENSAGEM_OU_ALEM.includes(c.status)).length;
  const convitesEnviados = contatos.filter((c) => c.status === "Convite enviado").length;
  // "Responderam" = contatos em conversa ativa (Respondeu, E-mail enviado, Apresentação
  // enviada, Follow-up necessário, Reunião agendada, Reunião realizada ou Oportunidade
  // criada — regra oficial de isConversaAtiva).
  const responderam = contatos.filter((c) => isConversaAtiva(c.status)).length;
  // "Abordados" = todos exceto "Não abordado" — denominador oficial da taxa de resposta.
  const abordados = contatos.filter((c) => isAbordado(c.status)).length;
  // "Oportunidades abertas" = contatos com status "Oportunidade criada" (não a tabela
  // oportunidades — ver situacao.ts, não misturar as duas entidades).
  const oportunidadesAbertas = contatos.filter((c) => c.status === "Oportunidade criada").length;
  const followupsVencidos = contatos.filter((c) => c.proximo_followup && new Date(c.proximo_followup) < new Date()).length
    + tarefas.filter((t) => t.status !== "Concluída" && t.status !== "Cancelada" && t.data_vencimento && new Date(t.data_vencimento) < new Date()).length;

  const taxaResposta = abordados > 0 ? Math.round((responderam / abordados) * 100) : 0;

  const contatosPorEmpresa: Record<string, { status: string }[]> = {};
  contatos.forEach((c) => { if (c.empresa_id) (contatosPorEmpresa[c.empresa_id] ??= []).push(c); });
  let empresasSemContatos = 0;
  let empresasSemAbordagem = 0;
  let empresasComConversa = 0;
  let empresasSemConversa = 0;
  empresas.forEach((e) => {
    const contatosDaEmpresa = contatosPorEmpresa[e.id] ?? [];
    if (isEmpresaSemContatos(contatosDaEmpresa)) empresasSemContatos++;
    if (isEmpresaSemAbordagem(contatosDaEmpresa)) empresasSemAbordagem++;
    // Regra oficial: conversa ativa depende só do status dos contatos, nunca da tabela de
    // oportunidades — uma oportunidade aberta sem contato ativo não conta aqui.
    if (isEmpresaEmConversaAtiva(contatosDaEmpresa)) empresasComConversa++;
    if (isEmpresaSemConversaAtiva(contatosDaEmpresa)) empresasSemConversa++;
  });
  const contatosAltaPrioridadeSemAbordagem = contatos.filter((c) => c.prioridade === "Alta" && !isAbordado(c.status)).length;
  const resumoAtividades = getResumoAtividadesDashboard(contatos as ContatoParaAtividade[]);

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <AtividadesHojeCard
        hoje={resumoAtividades.hoje}
        vencidas={resumoAtividades.vencidas}
        total={resumoAtividades.total}
        error={contatosFalhou}
      />

      {(empresasFalhou || contatosFalhou || tarefasFalhou) && (
        <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30 mb-3">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Não foi possível carregar {[
            empresasFalhou && "empresas",
            contatosFalhou && "contatos",
            tarefasFalhou && "tarefas",
          ].filter(Boolean).join(", ")} agora — os cards afetados mostram "Erro" em vez de um número.
          O restante do Dashboard continua correto. Tente atualizar a página.
        </div>
      )}

      <Card className="mb-3">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ações prioritárias</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <PriorityActionRow
            icon={ListChecks} label="Atividades de hoje" tone={resumoAtividades.vencidas > 0 ? "destructive" : "warning"}
            description="Follow-ups e ações comerciais para executar hoje ou vencidas"
            value={resumoAtividades.total} to="/contatos" search={{ view: "atividades-hoje" }} error={contatosFalhou}
          />
          <PriorityActionRow
            icon={AlertTriangle} label="Follow-ups vencidos" tone="destructive"
            description="Contatos e tarefas com prazo de follow-up já vencido"
            value={followupsVencidos} to="/tarefas" search={{ view: "atrasadas" }} error={followupsFalhou}
          />
          <PriorityActionRow
            icon={Building2} label="Empresas sem abordagem" tone="warning"
            description="Nenhum contato foi abordado ainda"
            value={empresasSemAbordagem} to="/empresas" search={{ view: "sem-abordagem" }} error={empresasAgrupadasFalhou}
          />
          <PriorityActionRow
            icon={Building2} label="Empresas sem contatos" tone="warning"
            description="Nenhum contato cadastrado para a empresa"
            value={empresasSemContatos} to="/empresas" search={{ view: "sem-contatos" }} error={empresasAgrupadasFalhou}
          />
          <PriorityActionRow
            icon={Users} label="Alta prioridade sem abordagem" tone="destructive"
            description="Contatos de alta prioridade aguardando a primeira abordagem"
            value={contatosAltaPrioridadeSemAbordagem} to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }} error={contatosFalhou}
          />
          <PriorityActionRow
            icon={Target} label="Oportunidades abertas"
            description="Contatos com status Oportunidade criada"
            value={oportunidadesAbertas} to="/contatos" search={{ status: "Oportunidade criada" }} error={contatosFalhou}
          />
        </CardContent>
      </Card>

      <KpiSection title="Base comercial">
        <KpiCard icon={Building2} label="Empresas" value={empresas.length} to="/empresas" error={empresasFalhou} />
        <KpiCard icon={Users} label="Contatos" value={contatos.length} to="/contatos" error={contatosFalhou} />
      </KpiSection>

      <KpiSection title="Abordagem e engajamento">
        <KpiCard icon={Users} label="Convites enviados" value={convitesEnviados} to="/contatos" search={{ status: "Convite enviado" }} error={contatosFalhou} />
        <KpiCard icon={MessageCircle} label="Mensagens enviadas" value={mensagensEnviadas} to="/contatos" search={{ status: STATUS_MENSAGEM_OU_ALEM.join(",") }} error={contatosFalhou} />
        <KpiCard icon={MessageCircle} label="Responderam" value={responderam} tone="success" to="/contatos" search={{ view: "conversa-ativa" }} error={contatosFalhou} />
      </KpiSection>

      <KpiSection title="Alertas comerciais">
        <KpiCard icon={AlertTriangle} label="Empresas sem abordagem" value={empresasSemAbordagem} tone="warning" to="/empresas" search={{ view: "sem-abordagem" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={AlertTriangle} label="Follow-ups vencidos" value={followupsVencidos} tone="destructive" to="/tarefas" search={{ view: "atrasadas" }} error={followupsFalhou} />
        <KpiCard icon={Building2} label="Empresas sem contatos" value={empresasSemContatos} tone="warning" to="/empresas" search={{ view: "sem-contatos" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={AlertTriangle} label="Empresas sem conversa ativa" value={empresasSemConversa} tone="warning" to="/empresas" search={{ view: "sem-conversa-ativa" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={AlertTriangle} label="Alta prioridade sem abordagem" value={contatosAltaPrioridadeSemAbordagem} tone="destructive" to="/contatos" search={{ prioridade: "Alta", status: "Não abordado" }} error={contatosFalhou} />
      </KpiSection>

      <KpiSection title="Oportunidades e conversão">
        <KpiCard icon={Target} label="Oportunidades abertas" value={oportunidadesAbertas} tone="success" to="/contatos" search={{ status: "Oportunidade criada" }} error={contatosFalhou} />
        <KpiCard icon={MessageCircle} label="Empresas em conversa ativa" value={empresasComConversa} tone="success" to="/empresas" search={{ view: "conversa-ativa" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={Percent} label="Taxa de resposta" value={`${taxaResposta}%`} hint="em conversa ativa / abordados" to="/contatos" search={{ view: "conversa-ativa" }} error={contatosFalhou} />
      </KpiSection>
    </PageShell>
  );
}
