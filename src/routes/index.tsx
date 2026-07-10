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
import {
  getResumoAtividades, getTipoAtividadeContato, isTarefaSemAtividade, STATUS_SEM_ATIVIDADE,
  type ContatoParaAtividade, type NaturezaAtividade,
} from "@/lib/crm/atividades";
import { STATUS_NEGOCIO_EM_ABERTO } from "@/lib/crm/negocios";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

type EmpresaStat = { id: string; status: string; prioridade: string };
type ContatoStat = { id: string; status: string; prioridade: string; proximo_followup: string | null; empresa_id: string | null };
type TarefaStat = { id: string; status: string; data_vencimento: string | null };
type OportunidadeStat = { id: string; etapa: string; data_prevista_fechamento: string | null };
type NegocioStat = { id: string; status: string; proximo_followup: string | null };
const ETAPAS_OPORTUNIDADE_ABERTAS = (e: string) => e !== "Ganho" && e !== "Perdido";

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
  const oportunidadesQ = useQuery({
    queryKey: ["dashboard", "oportunidades"],
    queryFn: async () => {
      const { data, error } = await supabase.from("oportunidades").select("id,etapa,data_prevista_fechamento");
      if (error) throw error;
      return data as OportunidadeStat[];
    },
  });
  const negociosQ = useQuery({
    queryKey: ["dashboard", "negocios"],
    queryFn: async () => {
      const { data, error } = await supabase.from("negocios").select("id,status,proximo_followup");
      if (error) throw error;
      return data as NegocioStat[];
    },
  });
  return { empresasQ, contatosQ, tarefasQ, oportunidadesQ, negociosQ };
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
 * Cards em destaque da rotina comercial diária — "Atividades de hoje" e
 * "Atividades atrasadas" são contadores SEPARADOS (nunca uma soma dos dois),
 * cada um levando à view correspondente em /atividades (?view=hoje /
 * ?view=atrasadas), para que a contagem aqui sempre bata com a lista aberta
 * ao clicar (ver getResumoAtividades em atividades.ts).
 */
function CardAtividadesJanela({ titulo, descricao, valor, tone, to, search, error }: {
  titulo: string; descricao: string; valor: number; tone: "accent" | "destructive";
  to: string; search: Record<string, string>; error?: boolean;
}) {
  const toneClass = tone === "destructive" ? "text-destructive" : "text-accent";
  const bgClass = tone === "destructive" ? "border-destructive/30 bg-destructive/5" : "border-accent/40 bg-accent/5";
  const iconBgClass = tone === "destructive" ? "bg-destructive/10" : "bg-accent/15";
  return (
    <Link to={to} search={search} className="block" title={`Clique para ver ${titulo.toLowerCase()}`}>
      <Card className={`transition-colors hover:shadow-sm cursor-pointer h-full ${bgClass}`}>
        <CardContent className="p-3 flex items-center gap-4">
          <div className={`h-11 w-11 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}>
            <ListChecks className={`h-5 w-5 ${toneClass}`} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold">{titulo}</div>
            <div className="text-xs text-muted-foreground">{descricao}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <div className={`text-2xl font-semibold ${error ? "text-destructive" : toneClass}`}>
              {error ? "Erro" : valor}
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
  const { empresasQ, contatosQ, tarefasQ, oportunidadesQ, negociosQ } = useDashboardData();
  const anyLoading = empresasQ.isLoading || contatosQ.isLoading || tarefasQ.isLoading || oportunidadesQ.isLoading || negociosQ.isLoading;

  if (empresasQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar empresas:", empresasQ.error);
  if (contatosQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar contatos:", contatosQ.error);
  if (tarefasQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar tarefas:", tarefasQ.error);
  if (oportunidadesQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar oportunidades:", oportunidadesQ.error);
  if (negociosQ.isError && import.meta.env.DEV) console.error("[Dashboard] falha ao carregar negócios:", negociosQ.error);

  if (anyLoading) {
    return <PageShell><div className="text-muted-foreground">Carregando…</div></PageShell>;
  }

  // Nenhuma consulta com erro cai em array vazio silenciosamente — os arrays abaixo só
  // servem para cálculo seguro; a exibição de cada card usa as flags *Falhou para
  // mostrar "Erro" em vez de fingir que o valor é 0 (ver KpiCard/PriorityActionRow).
  const empresas = empresasQ.data ?? [];
  const contatos = contatosQ.data ?? [];
  const tarefas = tarefasQ.data ?? [];
  const oportunidades = oportunidadesQ.data ?? [];
  const negocios = negociosQ.data ?? [];
  const empresasFalhou = empresasQ.isError;
  const contatosFalhou = contatosQ.isError;
  const tarefasFalhou = tarefasQ.isError;
  const oportunidadesFalhou = oportunidadesQ.isError;
  const negociosFalhou = negociosQ.isError;
  // Cards que combinam contatos agrupados por empresa dependem das duas consultas.
  const empresasAgrupadasFalhou = empresasFalhou || contatosFalhou;
  const atividadesFalhou = contatosFalhou || tarefasFalhou || oportunidadesFalhou || negociosFalhou;
  const oportunidadesAbertasFalhou = oportunidadesFalhou || negociosFalhou;

  // "Mensagens enviadas" = tudo que avançou além de "Convite enviado" (ver STATUS_MENSAGEM_OU_ALEM).
  const mensagensEnviadas = contatos.filter((c) => STATUS_MENSAGEM_OU_ALEM.includes(c.status)).length;
  const convitesEnviados = contatos.filter((c) => c.status === "Convite enviado").length;
  // "Responderam" = contatos em conversa ativa (Respondeu, E-mail enviado, Apresentação
  // enviada, Follow-up necessário, Reunião agendada, Reunião realizada ou Oportunidade
  // criada — regra oficial de isConversaAtiva).
  const responderam = contatos.filter((c) => isConversaAtiva(c.status)).length;
  // "Abordados" = todos exceto "Não abordado" — denominador oficial da taxa de resposta.
  const abordados = contatos.filter((c) => isAbordado(c.status)).length;
  // "Oportunidades abertas" = tabela oportunidades (etapa aberta) + tabela negocios (status
  // em aberto) — antes contava contatos com status "Oportunidade criada", o que não batia
  // com a lista real de oportunidades/negócios abertos (Parte 7 do pedido, rota /oportunidades?view=abertas).
  const oportunidadesAbertas = oportunidades.filter((o) => ETAPAS_OPORTUNIDADE_ABERTAS(o.etapa)).length
    + negocios.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status)).length;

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

  // Resumo hoje/atrasadas combinando as 3 naturezas — mesma régua central usada por
  // /atividades, para que a contagem do Dashboard sempre bata com a lista aberta ao
  // clicar. Nunca soma hoje + atrasadas num total só (ver getResumoAtividades).
  const resumoAtividades = getResumoAtividades([
    ...(contatos as ContatoParaAtividade[])
      .filter((c) => getTipoAtividadeContato(c) !== null)
      .map((c) => ({ dataPrevista: c.proximo_followup ?? null, natureza: "abordagem" as NaturezaAtividade })),
    ...tarefas.filter((t) => !isTarefaSemAtividade(t.status))
      .map((t) => ({ dataPrevista: t.data_vencimento, natureza: "tarefa" as NaturezaAtividade })),
    ...oportunidades.filter((o) => ETAPAS_OPORTUNIDADE_ABERTAS(o.etapa))
      .map((o) => ({ dataPrevista: o.data_prevista_fechamento, natureza: "oportunidade" as NaturezaAtividade })),
    ...negocios.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status))
      .map((n) => ({ dataPrevista: n.proximo_followup, natureza: "oportunidade" as NaturezaAtividade })),
  ]);

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <CardAtividadesJanela
          titulo="Atividades de hoje" descricao="Ações comerciais previstas para hoje." tone="accent"
          valor={resumoAtividades.totalHoje} to="/atividades" search={{ view: "hoje" }} error={atividadesFalhou}
        />
        <CardAtividadesJanela
          titulo="Atividades atrasadas" descricao="Tarefas, mensagens e ações comerciais com prazo anterior a hoje." tone="destructive"
          valor={resumoAtividades.totalAtrasadas} to="/atividades" search={{ view: "atrasadas" }} error={atividadesFalhou}
        />
      </div>

      {(empresasFalhou || contatosFalhou || tarefasFalhou || oportunidadesFalhou || negociosFalhou) && (
        <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30 mb-3">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          Não foi possível carregar {[
            empresasFalhou && "empresas",
            contatosFalhou && "contatos",
            tarefasFalhou && "tarefas",
            oportunidadesFalhou && "oportunidades",
            negociosFalhou && "negócios",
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
            icon={ListChecks} label="Atividades de hoje" tone="default"
            description="Ações comerciais previstas para hoje"
            value={resumoAtividades.totalHoje} to="/atividades" search={{ view: "hoje" }} error={atividadesFalhou}
          />
          <PriorityActionRow
            icon={AlertTriangle} label="Atividades atrasadas" tone="destructive"
            description="Tarefas, mensagens e ações comerciais com prazo anterior a hoje"
            value={resumoAtividades.totalAtrasadas} to="/atividades" search={{ view: "atrasadas" }} error={atividadesFalhou}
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
            description="Funcionários prioritários aguardando a primeira abordagem"
            value={contatosAltaPrioridadeSemAbordagem} to="/contatos" search={{ view: "alta-prioridade-sem-abordagem" }} error={contatosFalhou}
          />
          <PriorityActionRow
            icon={Target} label="Oportunidades abertas" tone="default"
            description="Oportunidades comerciais em andamento"
            value={oportunidadesAbertas} to="/oportunidades" search={{ view: "abertas" }} error={oportunidadesAbertasFalhou}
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
        <KpiCard icon={AlertTriangle} label="Atividades atrasadas" value={resumoAtividades.totalAtrasadas} tone="destructive" to="/atividades" search={{ view: "atrasadas" }} error={atividadesFalhou} />
        <KpiCard icon={Building2} label="Empresas sem contatos" value={empresasSemContatos} tone="warning" to="/empresas" search={{ view: "sem-contatos" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={AlertTriangle} label="Empresas sem conversa ativa" value={empresasSemConversa} tone="warning" to="/empresas" search={{ view: "sem-conversa-ativa" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={AlertTriangle} label="Alta prioridade sem abordagem" value={contatosAltaPrioridadeSemAbordagem} tone="destructive" to="/contatos" search={{ view: "alta-prioridade-sem-abordagem" }} error={contatosFalhou} />
      </KpiSection>

      <KpiSection title="Oportunidades e conversão">
        <KpiCard icon={Target} label="Oportunidades abertas" value={oportunidadesAbertas} tone="success" to="/oportunidades" search={{ view: "abertas" }} error={oportunidadesAbertasFalhou} />
        <KpiCard icon={MessageCircle} label="Empresas em conversa ativa" value={empresasComConversa} tone="success" to="/empresas" search={{ view: "conversa-ativa" }} error={empresasAgrupadasFalhou} />
        <KpiCard icon={Percent} label="Taxa de resposta" value={`${taxaResposta}%`} hint="em conversa ativa / abordados" to="/contatos" search={{ view: "conversa-ativa" }} error={contatosFalhou} />
      </KpiSection>
    </PageShell>
  );
}
