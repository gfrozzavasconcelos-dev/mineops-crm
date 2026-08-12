import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import {
  Building2,
  Users,
  MessageCircle,
  Target,
  AlertTriangle,
  ChevronRight,
  ListChecks,
} from "lucide-react";
import {
  isEmConversa,
  isEmpresaSemConversaAtiva,
  isEmpresaEmConversaAtiva,
  isEmpresaSemAbordagem,
  isEmpresaNaoMapeada,
  STATUS_MENSAGEM_OU_ALEM,
  STATUS_SEM_ABORDAGEM_COMERCIAL,
} from "@/lib/crm/situacao";
import { FONTE_PRM_MINITAB } from "@/lib/crm/constants";
import { calcularTotalAltaPrioridade } from "@/lib/crm/altaPrioridade";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  getResumoAtividades,
  getTipoAtividadeContato,
  isTarefaSemAtividade,
  type ContatoParaAtividade,
  type NaturezaAtividade,
} from "@/lib/crm/atividades";
import { STATUS_NEGOCIO_EM_ABERTO, proximaAcaoNegocio } from "@/lib/crm/negocios";
import { proximaAcaoOportunidade, isOportunidadeAtiva } from "@/lib/crm/oportunidades";
import { ETAPAS_REUNIAO, ETAPAS_PROPOSTA_NEGOCIACAO } from "@/hooks/useAtividadesData";
import { algumaFalhou, algumaCarregando } from "@/lib/crm/dashboardQueries";
import {
  PRAZO_OPORTUNIDADES_DISPONIVEL,
  comSelectPrazoOportunidades,
  comSelectPrazoNegocios,
  comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import { estaNaCategoriaEspecialVerificacao } from "@/lib/crm/verificacoesAceite";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

// Só as colunas realmente lidas em algum cálculo do Dashboard abaixo (conferido por
// busca no arquivo inteiro nesta auditoria) — nenhuma seleciona "id" exceto EmpresaStat,
// que usa e.id como chave de agrupamento de contatosPorEmpresa; as outras 4 nunca
// referenciam .id em nenhum cálculo.
type EmpresaStat = { id: string; mapeada: boolean; status: string; prioridade: string };
type ContatoStat = {
  status: string;
  prioridade: string;
  proximo_followup: string | null;
  empresa_id: string | null;
  // Opcional — só vem preenchido quando VERIFICACOES_ACEITE_DISPONIVEL for true
  // (comSelectVerificacoesAceite). Usado só para excluir a categoria
  // "Verificações sem aceite" do resumo de atividades abaixo — nunca some de
  // outros cálculos do Dashboard (total de contatos, pipeline etc.).
  verificacoes_convite?: number;
  /** Para "Contatos sem responsável" — o maior buraco operacional da base hoje. */
  responsavel_id: string | null;
  /** Para distinguir lead do PRM Minitab de prospecção ativa. */
  fonte: string | null;
};
type TarefaStat = { status: string; data_vencimento: string | null; prioridade: string };
type OportunidadeStat = {
  etapa: string;
  data_prevista_fechamento: string | null;
  proximo_followup?: string | null;
  prioridade?: string | null;
};
type NegocioStat = {
  status: string;
  proximo_followup: string | null;
  proxima_acao?: string | null;
  prioridade?: string | null;
};
// Usada só pelo card "Oportunidades abertas" — bate com a régua de
// /oportunidades?view=abertas, agora centralizada em isOportunidadeAtiva
// (oportunidades.ts, ETAPAS_ENCERRADAS_OPORTUNIDADE = Ganho/Perdido — nunca
// mais uma segunda cópia dessa régua aqui). O resumo de Atividades hoje/
// atrasadas usa uma régua mais restrita (ver import de ETAPAS_REUNIAO/
// ETAPAS_PROPOSTA_NEGOCIACAO abaixo), pois só essas etapas têm ação comercial
// acionável na central de Atividades.
const ETAPAS_ATIVIDADE_OPORTUNIDADE = [...ETAPAS_REUNIAO, ...ETAPAS_PROPOSTA_NEGOCIACAO];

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
    // fetchAllRows (não select() direto): mesma proteção contra o limite padrão de
    // 1000 linhas do PostgREST já aplicada às outras 4 consultas deste hook —
    // única que ainda faltava (achado da auditoria de performance).
    queryFn: () => fetchAllRows<EmpresaStat>("empresas", "id,mapeada,status,prioridade"),
  });
  const contatosQ = useQuery({
    queryKey: ["dashboard", "contatos"],
    // fetchAllRows pagina em lotes de 1000 — select direto sem range ficaria truncado
    // no limite padrão do PostgREST (a base de contatos já passou de 1000 linhas).
    // fetchAllRows já lança erro internamente se algum lote falhar.
    queryFn: () =>
      fetchAllRows<ContatoStat>(
        "contatos",
        comSelectVerificacoesAceite(
          "status,prioridade,proximo_followup,empresa_id,responsavel_id,fonte",
        ),
      ),
  });
  const tarefasQ = useQuery({
    queryKey: ["dashboard", "tarefas"],
    // fetchAllRows evita truncamento silencioso no limite padrão do PostgREST — mesma
    // razão documentada acima para contatosQ (achado da auditoria de publicação).
    queryFn: () => fetchAllRows<TarefaStat>("tarefas", "status,data_vencimento,prioridade"),
  });
  const oportunidadesQ = useQuery({
    queryKey: ["dashboard", "oportunidades"],
    queryFn: () =>
      fetchAllRows<OportunidadeStat>(
        "oportunidades",
        comSelectPrazoOportunidades("etapa,data_prevista_fechamento"),
      ),
  });
  const negociosQ = useQuery({
    queryKey: ["dashboard", "negocios"],
    queryFn: () =>
      fetchAllRows<NegocioStat>("negocios", comSelectPrazoNegocios("status,proximo_followup")),
  });
  return { empresasQ, contatosQ, tarefasQ, oportunidadesQ, negociosQ };
}

function KpiCard({
  icon: Icon,
  label,
  value,
  hint,
  tone,
  to,
  search,
  error,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: number | string;
  hint?: string;
  tone?: "default" | "success" | "warning" | "destructive";
  to?: string;
  search?: Record<string, string>;
  /** true quando a consulta da qual este card depende falhou — mostra "Erro" em vez de um número, nunca "0" falso. */
  error?: boolean;
  /** true enquanto a consulta da qual este card depende ainda está carregando — mostra um skeleton em vez de "0". */
  loading?: boolean;
}) {
  const toneClass = error
    ? "text-destructive"
    : tone === "success"
      ? "text-success"
      : tone === "warning"
        ? "text-warning-foreground"
        : tone === "destructive"
          ? "text-destructive"
          : "text-primary";
  const card = (
    <Card
      className={
        to
          ? "transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full"
          : "h-full"
      }
    >
      <CardContent className="p-3">
        <div className="flex items-center justify-between">
          <div>
            <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
            {loading ? (
              <Skeleton className="h-6 w-10 mt-0.5" />
            ) : (
              <div
                className={`text-xl font-semibold mt-0.5 ${toneClass}`}
                title={
                  error
                    ? "Não foi possível carregar este dado — tente atualizar a página."
                    : undefined
                }
              >
                {error ? "Erro" : value}
              </div>
            )}
            {hint && !error && !loading && (
              <div className="text-xs text-muted-foreground mt-0.5">{hint}</div>
            )}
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
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">
        {title}
      </div>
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
function CardAtividadesJanela({
  titulo,
  descricao,
  valor,
  tone,
  to,
  search,
  error,
  loading,
}: {
  titulo: string;
  descricao: string;
  valor: number;
  tone: "accent" | "destructive";
  to: string;
  search?: Record<string, string>;
  error?: boolean;
  loading?: boolean;
}) {
  const toneClass = tone === "destructive" ? "text-destructive" : "text-accent";
  const bgClass =
    tone === "destructive"
      ? "border-destructive/30 bg-destructive/5"
      : "border-accent/40 bg-accent/5";
  const iconBgClass = tone === "destructive" ? "bg-destructive/10" : "bg-accent/15";
  return (
    <Link
      to={to}
      search={search}
      className="block"
      title={`Clique para ver ${titulo.toLowerCase()}`}
    >
      <Card className={`transition-colors hover:shadow-sm cursor-pointer h-full ${bgClass}`}>
        <CardContent className="p-3 flex items-center gap-4">
          <div
            className={`h-11 w-11 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}
          >
            <ListChecks className={`h-5 w-5 ${toneClass}`} />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-semibold">{titulo}</div>
            <div className="text-xs text-muted-foreground">{descricao}</div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {loading ? (
              <Skeleton className="h-7 w-8" />
            ) : (
              <div className={`text-2xl font-semibold ${error ? "text-destructive" : toneClass}`}>
                {error ? "Erro" : valor}
              </div>
            )}
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </div>
        </CardContent>
      </Card>
    </Link>
  );
}

/** Linha compacta e clicável da seção "Ações prioritárias" — substitui o gráfico de funil. */
function PriorityActionRow({
  icon: Icon,
  label,
  description,
  value,
  tone,
  to,
  search,
  error,
  loading,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  description: string;
  value: number;
  tone?: "default" | "warning" | "destructive";
  to: string;
  search?: Record<string, string>;
  /** true quando a consulta da qual esta linha depende falhou — mostra "Erro" em vez de um número. */
  error?: boolean;
  /** true enquanto a consulta da qual esta linha depende ainda está carregando. */
  loading?: boolean;
}) {
  const toneClass = error
    ? "text-destructive"
    : tone === "warning"
      ? "text-warning-foreground"
      : tone === "destructive"
        ? "text-destructive"
        : "text-primary";
  const iconBgClass =
    tone === "warning"
      ? "bg-warning/15"
      : tone === "destructive"
        ? "bg-destructive/10"
        : "bg-accent/10";
  return (
    <Link
      to={to}
      search={search}
      className="flex items-center gap-3 py-2 first:pt-0 last:pb-0 hover:bg-muted/50 -mx-1 px-1 rounded-md transition-colors group"
      title="Clique para ver detalhes"
    >
      <div
        className={`h-8 w-8 rounded-md flex items-center justify-center shrink-0 ${iconBgClass}`}
      >
        <Icon className={`h-4 w-4 ${toneClass}`} />
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{label}</div>
        <div className="text-xs text-muted-foreground truncate">{description}</div>
      </div>
      {loading ? (
        <Skeleton className="h-6 w-8 shrink-0" />
      ) : (
        <div className={`text-xl font-semibold shrink-0 ${toneClass}`}>
          {error ? "Erro" : value}
        </div>
      )}
      <ChevronRight className="h-4 w-4 text-muted-foreground shrink-0 transition-transform group-hover:translate-x-0.5" />
    </Link>
  );
}

function Dashboard() {
  const { empresasQ, contatosQ, tarefasQ, oportunidadesQ, negociosQ } = useDashboardData();

  if (empresasQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar empresas:", empresasQ.error);
  if (contatosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar contatos:", contatosQ.error);
  if (tarefasQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar tarefas:", tarefasQ.error);
  if (oportunidadesQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar oportunidades:", oportunidadesQ.error);
  if (negociosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar negócios:", negociosQ.error);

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
  // algumaFalhou/algumaCarregando (dashboardQueries.ts) são funções puras e
  // testáveis — nenhum erro de uma consulta fica escondido, e loading nunca
  // permanece true além do que a própria consulta relevante ainda estiver
  // buscando (ver auditoria "carregamento infinito do Dashboard").
  const empresasAgrupadasFalhou = algumaFalhou(empresasQ, contatosQ);
  const atividadesFalhou = algumaFalhou(contatosQ, tarefasQ, oportunidadesQ, negociosQ);
  // Card depende só de oportunidadesQ agora (negocios não entra mais nesta soma — ver oportunidadesAbertas abaixo).
  const oportunidadesAbertasFalhou = oportunidadesFalhou;

  // Loading por bloco (Etapa 6) — cada card mostra skeleton só enquanto a consulta da
  // qual ele depende ainda não voltou, em vez de bloquear a página inteira atrás de
  // uma única "Carregando…" (achado #8 do diagnóstico de performance anterior).
  const empresasCarregando = empresasQ.isLoading;
  const contatosCarregando = contatosQ.isLoading;
  const tarefasCarregando = tarefasQ.isLoading;
  const oportunidadesCarregando = oportunidadesQ.isLoading;
  const negociosCarregando = negociosQ.isLoading;
  const empresasAgrupadasCarregando = algumaCarregando(empresasQ, contatosQ);
  const atividadesCarregando = algumaCarregando(contatosQ, tarefasQ, oportunidadesQ, negociosQ);
  const oportunidadesAbertasCarregando = oportunidadesCarregando;

  const tentarNovamente = () => {
    if (empresasFalhou) empresasQ.refetch();
    if (contatosFalhou) contatosQ.refetch();
    if (tarefasFalhou) tarefasQ.refetch();
    if (oportunidadesFalhou) oportunidadesQ.refetch();
    if (negociosFalhou) negociosQ.refetch();
  };

  // "Mensagens enviadas" = tudo que avançou além de "Convite enviado" (ver STATUS_MENSAGEM_OU_ALEM).
  // Memoizados (achado da auditoria de performance): antes recalculavam a cada
  // render do Dashboard, mesma classe de problema já corrigida no Kanban de
  // Oportunidades (agruparOportunidadesPorEtapa/calcularTotaisPipeline).
  const mensagensEnviadas = useMemo(
    () =>
      contatos.filter((c) => (STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(c.status))
        .length,
    [contatos],
  );
  const convitesEnviados = useMemo(
    () => contatos.filter((c) => c.status === "Convite enviado").length,
    [contatos],
  );
  // "Contatos perdidos" — mesmo status oficial de encerramento por perda usado
  // em /contatos?view=perdidos (situacao.ts) e reaproveita a MESMA consulta
  // agregada já buscada para os demais cards desta seção (nenhuma query nova).
  const contatosPerdidos = useMemo(
    () => contatos.filter((c) => c.status === "Perdido").length,
    [contatos],
  );
  // "Oportunidades abertas" = SOMENTE tabela oportunidades (etapa aberta), para bater
  // exatamente com o total exibido em /oportunidades?view=abertas (destino do card).
  // Negócios abertos têm sua própria régua/tela em /negocios — não somados aqui para
  // não divergir do que a página de destino deste card realmente lista (achado da
  // auditoria de publicação: card somava as duas tabelas, mas o destino só mostra uma).
  const oportunidadesAbertas = useMemo(
    () => oportunidades.filter((o) => isOportunidadeAtiva(o.etapa)).length,
    [oportunidades],
  );

  // "Em conversa" (card, seção "Controle de contatos") = CONTATOS (nunca
  // empresas, nunca deduplicado por empresa — 2 contatos da mesma empresa
  // contam como 2) na régua ESTRITA isEmConversa/STATUS_EM_CONVERSA
  // (situacao.ts): SÓ "Em agendamento"/"Agendado"/"Em proposta" — redefinição
  // de 2026-08-12, a pedido explícito do diretor comercial. Distinta da régua
  // AMPLA isConversaAtiva/STATUS_CONVERSA_ATIVA (que também conta legado como
  // "Apresentação enviada"/"Respondeu" — ainda usada por /responderam, pelo
  // badge de contatos/$id.tsx e pelos indicadores de empresa, nenhum deles
  // alterado). A página dedicada /em-conversa (destino deste card) usa a
  // MESMA régua estrita — nunca uma cópia — para o clique no card nunca
  // divergir do total da lista.
  const contatosEmConversa = useMemo(
    () => contatos.filter((c) => isEmConversa(c.status)).length,
    [contatos],
  );

  // -------------------------------------------------------------------------
  // CONTROLE DE CONTATOS (antes "Abordagem comercial (D9)") — binário canônico
  // de abordagem, reestruturação de status/abordagem/cadência.
  //
  // "Sem abordagem comercial" = contato JÁ CONECTADO e SEM nenhuma evidência de
  // comunicação ativa enviada pela EC (isSemAbordagemComercial, situacao.ts).
  // Não convidado e convite pendente de aceite NUNCA entram aqui — só quem já
  // está no universo de conectados. Não existe mais categoria "indeterminada":
  // o binário substitui a régua ternária anterior (confirmada/indeterminada/
  // sem — "decisão D9", retirada nesta tarefa junto com os dois cards).
  //
  // Card usa a MESMA lista que a rota de destino aplica no servidor (ver
  // dashboard-contatos-parity.test.ts), então o número do card e o total da
  // lista nunca divergem. Substitui também o antigo card "Conectados sem
  // mensagem" — mesma população (hoje, equivale a status === "Conectado"),
  // preservado só como redirecionamento em /conectados-sem-mensagem.
  // -------------------------------------------------------------------------
  const semAbordagemComercial = useMemo(
    () =>
      contatos.filter((c) =>
        (STATUS_SEM_ABORDAGEM_COMERCIAL as readonly string[]).includes(c.status),
      ).length,
    [contatos],
  );
  const contatosSemResponsavel = useMemo(
    () => contatos.filter((c) => !c.responsavel_id).length,
    [contatos],
  );
  const leadsPrm = useMemo(
    () => contatos.filter((c) => c.fonte === FONTE_PRM_MINITAB).length,
    [contatos],
  );
  // Categoria "Verificações sem aceite": sai da cadência ativa e tem tela
  // própria — nunca entra na contagem normal de atrasadas (ver
  // useAtividadesData/VerificacoesSemAceiteSection).
  const verificacoesSemAceite = useMemo(
    () =>
      contatos.filter((c) =>
        estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status),
      ).length,
    [contatos],
  );

  // Cada empresa é contada NO MÁXIMO uma vez por card, mesmo com vários contatos
  // na mesma situação (some()/every() são booleanos por empresa, não somam
  // ocorrências de contato) — mesma régua central de situacao.ts usada pela
  // página da Empresa, para o Dashboard nunca divergir dela. Memoizado (achado da
  // auditoria de performance): passava por todo `contatos`/`empresas` a cada render.
  const { empresasSemAbordagem, empresasConversaAtiva, empresasSemConversa, empresasNaoMapeadas } =
    useMemo(() => {
      const contatosPorEmpresa: Record<string, { status: string }[]> = {};
      contatos.forEach((c) => {
        if (c.empresa_id) (contatosPorEmpresa[c.empresa_id] ??= []).push(c);
      });
      let semAbordagem = 0,
        conversaAtiva = 0,
        semConversa = 0,
        naoMapeadas = 0;
      empresas.forEach((e) => {
        const contatosDaEmpresa = contatosPorEmpresa[e.id] ?? [];
        if (isEmpresaSemAbordagem(contatosDaEmpresa)) semAbordagem++;
        if (isEmpresaEmConversaAtiva(contatosDaEmpresa)) conversaAtiva++;
        if (isEmpresaSemConversaAtiva(contatosDaEmpresa)) semConversa++;
        if (isEmpresaNaoMapeada(e)) naoMapeadas++;
      });
      return {
        empresasSemAbordagem: semAbordagem,
        empresasConversaAtiva: conversaAtiva,
        empresasSemConversa: semConversa,
        empresasNaoMapeadas: naoMapeadas,
      };
    }, [contatos, empresas]);
  // "Alta prioridade" (card) = TODOS os registros comerciais ativos com prioridade
  // "Alta", consolidando as 3 entidades que realmente têm esse campo (contatos,
  // empresas, tarefas — negocios/oportunidades não têm coluna prioridade, nunca
  // inventada aqui). Cada entidade usa sua PRÓPRIA regra de ativo/encerrado
  // (isContatoSemAtividade/isEmpresaSemAtividadeComercial/isTarefaSemAtividade) —
  // mesma função central reusada pela listagem /alta-prioridade, para nunca
  // divergir do total mostrado aqui (calcularTotalAltaPrioridade, altaPrioridade.ts).
  const altaPrioridade = useMemo(
    () => calcularTotalAltaPrioridade({ contatos, empresas, tarefas }),
    [contatos, empresas, tarefas],
  );
  const altaPrioridadeFalhou = contatosFalhou || empresasFalhou || tarefasFalhou;
  const altaPrioridadeCarregando = contatosCarregando || empresasCarregando || tarefasCarregando;

  // Resumo hoje/atrasadas combinando as 3 naturezas — mesma régua central usada por
  // /atividades, para que a contagem do Dashboard sempre bata com a lista aberta ao
  // clicar. Nunca soma hoje + atrasadas num total só (ver getResumoAtividades).
  // Memoizado (achado da auditoria de performance) — antes recomputava 4 filter+map
  // sobre toda a base a cada render do Dashboard.
  const resumoAtividades = useMemo(
    () =>
      getResumoAtividades([
        // Categoria "Verificações sem aceite" (verificacoes_convite >= MAX) nunca
        // entra neste resumo — sai da contagem/badge de atividades hoje/atrasadas
        // assim que atinge a última verificação (ver src/lib/crm/verificacoesAceite.ts).
        // `verificacoes_convite` só vem preenchido quando VERIFICACOES_ACEITE_DISPONIVEL
        // for true; com a flag false, `?? 0` nunca filtra ninguém (zero mudança de
        // comportamento até a migration ser aplicada).
        ...(contatos as ContatoParaAtividade[])
          .filter((c) => getTipoAtividadeContato(c) !== null)
          .filter(
            (c) =>
              !estaNaCategoriaEspecialVerificacao(
                (c as ContatoStat).verificacoes_convite ?? 0,
                c.status,
              ),
          )
          .map((c) => ({
            dataPrevista: c.proximo_followup ?? null,
            natureza: "abordagem" as NaturezaAtividade,
          })),
        ...tarefas
          .filter((t) => !isTarefaSemAtividade(t.status))
          .map((t) => ({
            dataPrevista: t.data_vencimento,
            natureza: "tarefa" as NaturezaAtividade,
          })),
        // proximaAcaoOportunidade/proximaAcaoNegocio (fonte única, oportunidades.ts/
        // negocios.ts) — NUNCA data_prevista_fechamento (forecast). Antes desta
        // correção este card usava data_prevista_fechamento diretamente, divergindo
        // da lista real de /atividades (que já não fazia essa substituição).
        ...oportunidades
          .filter((o) => ETAPAS_ATIVIDADE_OPORTUNIDADE.includes(o.etapa))
          .map((o) => ({
            dataPrevista: proximaAcaoOportunidade(o, PRAZO_OPORTUNIDADES_DISPONIVEL).dataPrevista,
            natureza: "oportunidade" as NaturezaAtividade,
          })),
        ...negocios
          .filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status))
          .map((n) => ({
            dataPrevista: proximaAcaoNegocio(n, PRAZO_OPORTUNIDADES_DISPONIVEL).dataPrevista,
            natureza: "oportunidade" as NaturezaAtividade,
          })),
      ]),
    [contatos, tarefas, oportunidades, negocios],
  );

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3">
        <CardAtividadesJanela
          titulo="Atividades de hoje"
          descricao="Ações comerciais previstas para hoje."
          tone="accent"
          valor={resumoAtividades.totalHoje}
          to="/atividades-hoje"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
        <CardAtividadesJanela
          titulo="Atividades atrasadas"
          descricao="Tarefas, mensagens e ações comerciais com prazo anterior a hoje."
          tone="destructive"
          valor={resumoAtividades.totalAtrasadas}
          to="/atividades-atrasadas"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
      </div>

      {/* /atividades (central que une contato/tarefa/oportunidade numa só agenda)
          existia sem nenhum ponto de entrada no app — nem sidebar, nem link, nem
          card (achado da auditoria global). Corrigido com o mínimo necessário:
          link contextual ao lado das duas visões-irmãs (hoje/atrasadas), sem
          adicionar item de sidebar (essas duas também não têm um). */}
      <div className="mb-3 -mt-1.5">
        <Link
          to="/atividades"
          className="text-xs text-muted-foreground hover:text-accent hover:underline"
        >
          Ver central de atividades (contatos, tarefas e oportunidades) →
        </Link>
      </div>

      {(empresasFalhou ||
        contatosFalhou ||
        tarefasFalhou ||
        oportunidadesFalhou ||
        negociosFalhou) && (
        <div className="flex items-center gap-2 text-sm px-3 py-2 rounded-md bg-destructive/10 text-destructive border border-destructive/30 mb-3">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span className="flex-1">
            Não foi possível carregar{" "}
            {[
              empresasFalhou && "empresas",
              contatosFalhou && "contatos",
              tarefasFalhou && "tarefas",
              oportunidadesFalhou && "oportunidades",
              negociosFalhou && "negócios",
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            agora — os cards afetados mostram "Erro" em vez de um número. O restante do Dashboard
            continua correto.
          </span>
          <Button
            size="sm"
            variant="outline"
            onClick={tentarNovamente}
            className="shrink-0 border-destructive/40 text-destructive hover:bg-destructive/10"
          >
            Tentar novamente
          </Button>
        </div>
      )}

      <Card className="mb-3">
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Ações prioritárias</CardTitle>
        </CardHeader>
        <CardContent className="divide-y">
          <PriorityActionRow
            icon={ListChecks}
            label="Atividades de hoje"
            tone="default"
            description="Ações comerciais previstas para hoje"
            value={resumoAtividades.totalHoje}
            to="/atividades-hoje"
            error={atividadesFalhou}
            loading={atividadesCarregando}
          />
          <PriorityActionRow
            icon={AlertTriangle}
            label="Atividades atrasadas"
            tone="destructive"
            description="Tarefas, mensagens e ações comerciais com prazo anterior a hoje"
            value={resumoAtividades.totalAtrasadas}
            to="/atividades-atrasadas"
            error={atividadesFalhou}
            loading={atividadesCarregando}
          />
          <PriorityActionRow
            icon={Building2}
            label="Sem abordagem"
            tone="warning"
            description="Empresas com contatos mapeados sem nenhuma comunicação ativa da EC"
            value={empresasSemAbordagem}
            to="/empresas"
            search={{ view: "sem-abordagem" }}
            error={empresasAgrupadasFalhou}
            loading={empresasAgrupadasCarregando}
          />
          <PriorityActionRow
            icon={Building2}
            label="Empresas não mapeadas"
            tone="warning"
            description="Status 'Mapeada' ainda não marcado"
            value={empresasNaoMapeadas}
            to="/empresas"
            search={{ view: "nao-mapeadas" }}
            error={empresasFalhou}
            loading={empresasCarregando}
          />
          <PriorityActionRow
            icon={Users}
            label="Alta prioridade"
            tone="destructive"
            description="Registros comerciais prioritários que exigem atenção"
            value={altaPrioridade.total}
            to="/alta-prioridade"
            error={altaPrioridadeFalhou}
            loading={altaPrioridadeCarregando}
          />
          <PriorityActionRow
            icon={Target}
            label="Oportunidades abertas"
            tone="default"
            description="Oportunidades comerciais em andamento"
            value={oportunidadesAbertas}
            to="/oportunidades"
            search={{ view: "abertas" }}
            error={oportunidadesAbertasFalhou}
            loading={oportunidadesAbertasCarregando}
          />
        </CardContent>
      </Card>

      <KpiSection title="Base comercial">
        <KpiCard
          icon={Building2}
          label="Empresas"
          value={empresas.length}
          to="/empresas"
          error={empresasFalhou}
          loading={empresasCarregando}
        />
        <KpiCard
          icon={Users}
          label="Contatos"
          value={contatos.length}
          to="/contatos"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Contatos perdidos"
          value={contatosPerdidos}
          tone="destructive"
          // Objetivo "Dashboard e Perdidos" (reestruturação de 2026-08-12): Dashboard
          // é resumo, BI é investigação — o clique agora abre Indicadores Comerciais
          // na aba Funil & Conversão (onde a análise de perdas vive), não mais
          // direto em /perdidos. A rota /perdidos continua existindo — o próprio BI
          // linka para ela como detalhe completo.
          to="/indicadores-comerciais"
          search={{ aba: "funil" }}
          error={contatosFalhou}
          loading={contatosCarregando}
        />
      </KpiSection>

      <KpiSection title="Abordagem e engajamento">
        <KpiCard
          icon={Users}
          label="Convites enviados"
          value={convitesEnviados}
          to="/convites-enviados"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={MessageCircle}
          label="Mensagens enviadas"
          value={mensagensEnviadas}
          to="/mensagens-enviadas"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
      </KpiSection>

      <KpiSection title="Controle de contatos">
        <KpiCard
          icon={Users}
          label="Sem abordagem comercial"
          value={semAbordagemComercial}
          to="/sem-abordagem-comercial"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={MessageCircle}
          label="Em conversa"
          value={contatosEmConversa}
          tone="success"
          to="/em-conversa"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
      </KpiSection>

      <KpiSection title="Cobertura e origem">
        <KpiCard
          icon={AlertTriangle}
          label="Contatos sem responsável"
          value={contatosSemResponsavel}
          tone="destructive"
          to="/sem-responsavel"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Verificações sem aceite"
          value={verificacoesSemAceite}
          tone="warning"
          to="/atividades-atrasadas"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={Users}
          label="Leads do PRM Minitab"
          value={leadsPrm}
          to="/origem-prm"
          error={contatosFalhou}
          loading={contatosCarregando}
        />
      </KpiSection>

      <KpiSection title="Empresas — abordagem e conversa">
        <KpiCard
          icon={AlertTriangle}
          label="Sem abordagem"
          value={empresasSemAbordagem}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-abordagem" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={Building2}
          label="Empresas em conversa ativa"
          value={empresasConversaAtiva}
          tone="success"
          to="/empresas"
          search={{ view: "conversa-ativa" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem conversa ativa"
          value={empresasSemConversa}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-conversa-ativa" }}
          error={empresasAgrupadasFalhou}
          loading={empresasAgrupadasCarregando}
        />
        <KpiCard
          icon={Building2}
          label="Empresas não mapeadas"
          value={empresasNaoMapeadas}
          tone="warning"
          to="/empresas"
          search={{ view: "nao-mapeadas" }}
          error={empresasFalhou}
          loading={empresasCarregando}
        />
      </KpiSection>

      <KpiSection title="Oportunidades e conversão">
        <KpiCard
          icon={Target}
          label="Oportunidades abertas"
          value={oportunidadesAbertas}
          tone="success"
          to="/oportunidades"
          search={{ view: "abertas" }}
          error={oportunidadesAbertasFalhou}
          loading={oportunidadesAbertasCarregando}
        />
      </KpiSection>
    </PageShell>
  );
}
