import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { PageShell, PageHeader } from "@/components/PageShell";
import { AlertBanner } from "@/components/AlertBanner";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  Building2,
  Users,
  MessageCircle,
  Target,
  AlertTriangle,
  ChevronRight,
  ListChecks,
  Handshake,
} from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  agruparHistoricoPorContato,
  filtrarContatosQueAlcancaramEtapa,
  contatoContaNaEtapaAtual,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import {
  resolverIdsEmpresasSemAbordagemAtual,
  resolverIdsEmpresasSemAgendamentoAtual,
  resolverIdsEmpresasSemConexao,
} from "@/lib/crm/situacao";
import { hojeISO } from "@/lib/crm/atividades";
import { STATUS_NEGOCIO_EM_ABERTO } from "@/lib/crm/negocios";
import { comSelectCorrecaoTransicaoStatus } from "@/lib/crm/schemaFlags";
import { useHistoricoTransicoesDeContatos } from "@/hooks/useHistoricoTransicoes";
import { ETAPAS_ATIVIDADE_OPORTUNIDADE } from "@/hooks/useAtividadesData";
import {
  construirParametrosDashboardAgregado,
  type ValoresDistintosDashboard,
  type KpisAgregadosDashboard,
} from "@/lib/crm/dashboardAgregacao";
import { MinitabSimboloIcon } from "@/components/comercial/OrigemLeadBadge";

export const Route = createFileRoute("/")({
  component: Dashboard,
});

// Contato só precisa de id+status+empresa_id neste arquivo desde a agregação
// server-side (2026-08-26, fecha o P1 "Dashboard carrega tabelas inteiras e
// agrega no cliente" da auditoria Raio-X) — os cálculos que ainda precisam de
// linha-a-linha de contato são "Convites enviados"/"Perdidos após
// agendamento" (dependem da SEQUÊNCIA real de historico_transicoes_status,
// nunca uma contagem simples por status — ver dashboardAgregacao.ts para o
// porquê disso não foi movido para SQL) e, desde 2026-09-15, "Empresas sem
// conexão" (mesma razão — ver comentário em `empresasSemConexao` abaixo).
// `empresa_id` é usado SÓ por este último; os outros dois nunca agrupam por
// empresa. Todo o resto (empresas, tarefas, oportunidades, negócios inteiros,
// e a maioria dos campos de contato) saiu daqui — agora vem pronto de
// dashboard_kpis_agregados.
type ContatoMin = { id: string; status: string; empresa_id: string | null };

/**
 * Fallback ESTÁVEL de "ainda não carregou / falhou" (auditoria técnica,
 * 2026-09-10). `contatosQ.data ?? []` criava um array NOVO a cada render, e
 * os 3 `useMemo` que dependem de `contatos` (`sequenciasPorContato`,
 * `convitesEnviados`, `perdidosAposAgendamento`) passavam a recalcular em
 * TODO render enquanto a consulta não tivesse dado — inclusive o mais caro
 * deles, que monta um Map de 3.449 contatos e agrupa o histórico inteiro por
 * contato. Com uma referência única e congelada, a identidade só muda quando
 * o dado realmente muda (o `data` do React Query já é estável depois de
 * carregado), então os memos voltam a memoizar de fato.
 */
const SEM_CONTATOS: readonly ContatoMin[] = Object.freeze([]);

/**
 * Duas consultas independentes: `contatosQ` (id+status+empresa_id, para
 * Convites/Perdidos/Empresas sem conexão) e `agregadosQ` (todo o resto — 1 RPC
 * de 2 chamadas: domínio real de valores + agregação). Uma falha em
 * `agregadosQ` nunca derruba os cards que não dependem dela, e vice-versa —
 * mesmo princípio de isolamento por card já usado antes (QueryState/KpiCard
 * abaixo). "Convites enviados" depende só de `contatosQ`; "Perdidos após
 * agendamento"/"Empresas sem conexão" dependem de `contatosQ` + do histórico
 * estreitado por contato (`useHistoricoTransicoesDeContatos`, auditoria de
 * 2026-09-10).
 */
// Chaves em array ["dashboard", "<entidade>"] (em vez de uma string só
// "dashboard-<entidade>") de propósito: assim, qc.invalidateQueries({ queryKey:
// ["dashboard"] }), já chamado em 13 pontos do app após mutações, invalida
// tudo de uma vez por prefixo.
function useDashboardData() {
  const contatosQ = useQuery({
    // Chave PRÓPRIA ("dashboard","contatos-status"), nunca ["dashboard","contatos"]
    // — essa outra chave é de empresas/index.tsx (contatosStatus, select bem mais
    // largo: status,prioridade,proximo_followup,empresa_id + verificações). TanStack
    // Query dedupe só pela CHAVE, nunca pelo select (mesma classe de bug já
    // documentada em useResponsavelAtual/useRegistrarInteracao.ts) — reaproveitar a
    // chave de empresas/index.tsx aqui faria uma tela "vencer" a outra e a
    // perdedora ler um shape sem os campos que precisa. Achado desta auditoria
    // (2026-08-26): antes da agregação server-side as duas telas de propósito
    // COMPARTILHAVAM a mesma chave e o mesmo select largo; ao estreitar o select
    // do Dashboard para id+status sem trocar a chave, isso teria virado
    // exatamente essa colisão silenciosa.
    queryKey: ["dashboard", "contatos-status"],
    // `parallelCount` (auditoria de performance transversal): sem filtro, sempre
    // a tabela inteira (4.298 linhas hoje, 5 páginas) — mesmo critério de
    // Contatos/Atividades/histórico acima.
    // `staleTime` (auditoria de performance, 2026-09-05): sem ele o default 0
    // fazia TODA volta ao Dashboard rebaixar as 4.298 linhas de novo (5
    // páginas). Mesma janela de 2min já usada pelo dataset compacto de
    // /contatos e pela agregação de /empresas; as mutações continuam
    // invalidando esta chave explicitamente (invalidarCacheContatos), e
    // `staleTime` nunca bloqueia invalidação.
    staleTime: 2 * 60_000,
    queryFn: () =>
      fetchAllRows<ContatoMin>("contatos", "id,status,empresa_id", undefined, {
        parallelCount: true,
      }),
  });
  const agregadosQ = useQuery({
    queryKey: ["dashboard", "agregados"],
    queryFn: async () => {
      const { data: distintos, error: erroDistintos } = await supabase.rpc(
        "dashboard_valores_distintos",
      );
      if (erroDistintos) throw erroDistintos;
      const params = construirParametrosDashboardAgregado(
        distintos as unknown as ValoresDistintosDashboard,
        hojeISO(),
        ETAPAS_ATIVIDADE_OPORTUNIDADE,
        STATUS_NEGOCIO_EM_ABERTO,
      );
      const { data, error } = await supabase.rpc("dashboard_kpis_agregados", params);
      if (error) throw error;
      return data as unknown as KpisAgregadosDashboard;
    },
  });
  return { contatosQ, agregadosQ };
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
  secondaryIcon,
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
  /** Selo/miniatura adicional ao lado do ícone principal (ex.: logo da Minitab no card "Leads do PRM Minitab") — nunca substitui o ícone, só complementa. */
  secondaryIcon?: React.ReactNode;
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
  // Célula de uma métrica dentro da superfície de KpiSection (redesign
  // "Precision Enterprise", 2026-08-23) — antes cada KpiCard era um <Card>
  // próprio (borda + sombra individuais); "Base comercial"/"Abordagem e
  // engajamento"/etc viravam uma grade de 2-4 caixinhas competindo por
  // atenção (cardização). Agora é uma célula sem borda/sombra própria dentro
  // de UMA superfície compartilhada por seção — a separação vem de
  // `divide-*` no grid pai, nunca de um retângulo por métrica.
  const cell = (
    <div
      className={cn(
        "flex h-full items-center justify-between gap-2 p-3",
        to && "cursor-pointer transition-colors hover:bg-muted/60",
      )}
    >
      <div className="min-w-0">
        <div className="truncate text-xs text-muted-foreground">{label}</div>
        {loading ? (
          <Skeleton className="mt-1 h-6 w-10" />
        ) : (
          <div
            className={cn("mt-0.5 text-xl font-semibold leading-7", toneClass)}
            title={
              error ? "Não foi possível carregar este dado — tente atualizar a página." : undefined
            }
          >
            {error ? "Erro" : value}
          </div>
        )}
        {hint && !error && !loading && (
          <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        {secondaryIcon}
        <Icon className={cn("h-4 w-4", toneClass)} />
      </div>
    </div>
  );
  if (!to) return cell;
  return (
    <Link to={to} search={search} className="block h-full" title="Clique para ver detalhes">
      {cell}
    </Link>
  );
}

/** Superfície única de agrupamento de indicadores (redesign "Precision
 * Enterprise") — as métricas filhas (KpiCard) são só células com divisores
 * internos, nunca cards individuais; reduz a "cardização" da grade de KPIs
 * sem remover nenhuma informação. */
function KpiSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card className="mb-3 overflow-hidden py-0">
      <div className="border-b border-border px-3.5 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {title}
      </div>
      <div className="grid grid-cols-2 divide-x divide-y divide-border @lg:grid-cols-3 @lg:divide-y-0 @4xl:grid-cols-5">
        {children}
      </div>
    </Card>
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

function Dashboard() {
  const { contatosQ, agregadosQ } = useDashboardData();

  if (contatosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar contatos:", contatosQ.error);
  if (agregadosQ.isError && import.meta.env.DEV)
    console.error("[Dashboard] falha ao carregar KPIs agregados:", agregadosQ.error);

  // Nenhuma consulta com erro cai em valor vazio/zero silenciosamente — os
  // dados abaixo só servem para cálculo seguro; a exibição de cada card usa
  // as flags *Falhou para mostrar "Erro" em vez de fingir que o valor é 0
  // (ver KpiCard/CardAtividadesJanela).
  const contatos = contatosQ.data ?? SEM_CONTATOS;
  const contatosFalhou = contatosQ.isError;
  const contatosCarregando = contatosQ.isLoading;
  const agregados = agregadosQ.data;
  const agregadosFalhou = agregadosQ.isError;
  const agregadosCarregando = agregadosQ.isLoading;
  // "Convites enviados"/"Perdidos após agendamento" dependem de contatos+histórico;
  // todo o resto depende só de `agregados` — cada card mostra "Erro" apenas quando
  // a consulta da qual ele realmente depende falhou (nunca as duas juntas por
  // segurança, para uma falha isolada nunca escurecer cards que não dependem dela).
  const atividadesFalhou = agregadosFalhou;
  const atividadesCarregando = agregadosCarregando;
  const oportunidadesAbertasFalhou = agregadosFalhou;
  const oportunidadesAbertasCarregando = agregadosCarregando;
  const altaPrioridadeFalhou = agregadosFalhou;
  const altaPrioridadeCarregando = agregadosCarregando;

  const tentarNovamente = () => {
    if (contatosFalhou) contatosQ.refetch();
    if (agregadosFalhou) agregadosQ.refetch();
    if (historicoFalhou) historicoQ.refetch();
  };

  // Histórico de transições — usado SÓ por "Perdidos após agendamento"
  // (pergunta genuinamente histórica: precisa da SEQUÊNCIA real de eventos,
  // não de uma contagem simples — por isso não está em
  // dashboard_kpis_agregados, ver dashboardAgregacao.ts).
  //
  // ESTREITADO POR CONTATO (auditoria técnica, 2026-09-10, medido no banco
  // vivo): antes esta tela usava `useHistoricoTransicoes()`, a varredura
  // COMPLETA da tabela — 2.444 linhas / ~760 KB em 3 requisições — para um
  // indicador que, por definição, só olha os contatos hoje em "Perdido" (29
  // de 3.449, 0,84% da base). 96% do que era baixado ia direto para o lixo, e
  // o custo crescia com a tabela, não com a pergunta. Agora busca só o
  // histórico desses contatos: 96 linhas / ~30 KB em 1 requisição, MESMO
  // resultado (14 = 14, conferido com dado real antes da troca).
  //
  // A régua NÃO mudou de lugar: `agruparHistoricoPorContato` +
  // `filtrarContatosQueAlcancaramEtapa` continuam sendo a única fonte da
  // regra (indicadores.ts) — só recebem menos linhas. Ver
  // `useHistoricoTransicoesDeContatos` para o porquê de não ser uma RPC
  // agregada e para a troca aceita em quem navega para Indicadores.
  const idsPerdidos = useMemo(
    () => contatos.filter((c) => c.status === "Perdido").map((c) => c.id),
    [contatos],
  );
  const historicoQ = useHistoricoTransicoesDeContatos(idsPerdidos);
  const historicoFalhou = historicoQ.isError;
  const historicoCarregando = historicoQ.isLoading;
  const sequenciasPorContato = useMemo(() => {
    const statusAtualReal = new Map(contatos.map((c) => [c.id, c.status]));
    const sequencias = agruparHistoricoPorContato(historicoQ.data ?? [], statusAtualReal);
    return new Map(sequencias.map((s) => [s.contatoId, s]));
  }, [contatos, historicoQ.data]);

  // "Convites enviados" — SOMENTE status ATUAL (auditoria de fechamento da
  // cadência, 2026-09-04, segunda revisão: o funil sequencial de Performance
  // Comercial deixou de usar histórico/evento antigo/regressão — usa
  // `contatoContaNaEtapaAtual`, indicadores.ts). MESMA régua do card
  // "Convites Enviados" de Indicadores Comerciais ("Todo o período"), os
  // dois nunca divergem.
  const convitesEnviados = useMemo(
    () => contatos.filter((c) => contatoContaNaEtapaAtual(c.status, "Convite enviado")).length,
    [contatos],
  );
  // "Perdidos após agendamento" (card, 2026-08-22, pedido explícito): dos
  // contatos hoje "Perdido", quantos JÁ tinham alcançado "Em agendamento" —
  // sinal de perda mais grave que "nunca chegou a agendar". Pergunta
  // GENUINAMENTE histórica (nunca respondida pelo status atual sozinho, já
  // que "Perdido" não pertence à cadência ativa) — continua usando
  // `filtrarContatosQueAlcancaramEtapa` (mesma régua de
  // /perdidos-apos-agendamento, nunca duplicada).
  const perdidosAposAgendamento = useMemo(() => {
    const contatosPerdidosMin = contatos.filter((c) => c.status === "Perdido");
    return filtrarContatosQueAlcancaramEtapa(
      contatosPerdidosMin,
      sequenciasPorContato,
      "Em agendamento",
    ).filter((item) => item.comprovado).length;
  }, [contatos, sequenciasPorContato]);

  // "Empresas sem abordagem/conexão/agendamento" (cards, 2026-08-19/22) —
  // REGRA DE PRODUTO REFEITA (2026-09-16, decisão explícita do usuário, que
  // substitui qualquer versão anterior — inclusive a client-side de
  // 2026-09-15/16 que reaproveitava `filtrarContatosQueAlcancaramEtapa` para
  // os 3: essa versão misturava marco HISTÓRICO com estado OPERACIONAL atual,
  // certo só para "conexão", errado para os outros dois). Classificação
  // centralizada em situacao.ts (nunca duplicada aqui/na listagem de
  // Empresas): `isEmpresaSemAbordagemAtual`/`isEmpresaSemAgendamentoAtual` são
  // ESTADO ATUAL puro (status literal "Em nutrição"/"Em agendamento", nunca
  // histórico); `isEmpresaSemConexao` é a exceção deliberada — conexão é fato
  // persistente, então some com evidência histórica de quem está "Perdido"
  // hoje (mesma técnica de `derivarModeloComercial`/`STATUS_COM_CONEXAO`,
  // modeloComercial.ts). Contador AQUI e listagem filtrada em
  // routes/empresas/index.tsx chamam as MESMAS funções — nunca duas réguas.
  const contatosPorEmpresa = useMemo(() => {
    const map: Record<string, ContatoMin[]> = {};
    for (const c of contatos) {
      if (!c.empresa_id) continue;
      (map[c.empresa_id] ??= []).push(c);
    }
    return map;
  }, [contatos]);
  const empresasSemAbordagem = useMemo(
    () => resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa).length,
    [contatosPorEmpresa],
  );
  const empresasSemAgendamento = useMemo(
    () => resolverIdsEmpresasSemAgendamentoAtual(contatosPorEmpresa).length,
    [contatosPorEmpresa],
  );
  // Ids de empresa com pelo menos 1 contato "Perdido" cujo histórico real
  // prova conexão alcançada ANTES da perda — única entrada que
  // `isEmpresaSemConexao` não consegue decidir só pelo status atual (ver
  // comentário na função, situacao.ts). `filtrarContatosQueAlcancaramEtapa`
  // continua sendo a ferramenta certa AQUI (nunca para abordagem/agendamento
  // acima): "conexão alguma vez" é exatamente a pergunta que ela responde.
  const empresaIdsComEvidenciaHistoricaDeConexao = useMemo(() => {
    const perdidos = contatos.filter((c) => c.status === "Perdido");
    const idsContatoConectaram = new Set(
      filtrarContatosQueAlcancaramEtapa(perdidos, sequenciasPorContato, "Conectado")
        .filter((item) => item.comprovado)
        .map((item) => item.contato.id),
    );
    const ids = new Set<string>();
    for (const c of perdidos) {
      if (c.empresa_id && idsContatoConectaram.has(c.id)) ids.add(c.empresa_id);
    }
    return ids;
  }, [contatos, sequenciasPorContato]);
  const empresasSemConexao = useMemo(
    () =>
      resolverIdsEmpresasSemConexao(contatosPorEmpresa, empresaIdsComEvidenciaHistoricaDeConexao)
        .length,
    [contatosPorEmpresa, empresaIdsComEvidenciaHistoricaDeConexao],
  );

  return (
    <PageShell>
      <PageHeader title="Dashboard" description="Visão geral da operação comercial do SIMUL8." />

      {/* Tira operacional — "o que exige minha atenção agora" (Seção 7 do
          redesign "Precision Enterprise", 2026-09-05): as 3 linhas que antes
          eram um grid de 2 + um Card "Ações prioritárias" separado logo
          abaixo agora são UM único agrupamento de 3, a primeira coisa que a
          tela responde. "Alta prioridade" nunca teve outra representação na
          página (auditoria de redundância de 2026-09-02) — só mudou de
          moldura, o valor/link continuam exatamente os mesmos. */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
        <CardAtividadesJanela
          titulo="Atividades de hoje"
          descricao="Ações comerciais previstas para hoje."
          tone="accent"
          valor={agregados?.atividades_hoje ?? 0}
          to="/atividades-hoje"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
        <CardAtividadesJanela
          titulo="Atividades atrasadas"
          descricao="Tarefas, mensagens e ações comerciais com prazo anterior a hoje."
          tone="destructive"
          valor={agregados?.atividades_atrasadas ?? 0}
          to="/atividades-atrasadas"
          error={atividadesFalhou}
          loading={atividadesCarregando}
        />
        <CardAtividadesJanela
          titulo="Alta prioridade"
          descricao="Registros comerciais prioritários que exigem atenção."
          tone="destructive"
          valor={
            (agregados?.alta_prioridade_contatos ?? 0) +
            (agregados?.alta_prioridade_empresas ?? 0) +
            (agregados?.alta_prioridade_tarefas ?? 0)
          }
          to="/alta-prioridade"
          error={altaPrioridadeFalhou}
          loading={altaPrioridadeCarregando}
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

      {(contatosFalhou || agregadosFalhou || historicoFalhou) && (
        <AlertBanner
          tone="destructive"
          className="mb-3"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={tentarNovamente}
              className="border-destructive/40 text-destructive hover:bg-destructive/10"
            >
              Tentar novamente
            </Button>
          }
        >
          Não foi possível carregar{" "}
          {[
            contatosFalhou && "contatos",
            agregadosFalhou && "indicadores agregados",
            historicoFalhou && "histórico",
          ]
            .filter(Boolean)
            .join(", ")}{" "}
          agora — os cards afetados mostram "Erro" em vez de um número. O restante do Dashboard
          continua correto.
        </AlertBanner>
      )}

      {/* Composição executiva (Seção 7 do redesign "Precision Enterprise",
          2026-09-05): as 6 KpiSections originais (Base comercial / Abordagem
          e engajamento / Controle de contatos / Cobertura e origem / Empresas
          — abordagem e conexão / Oportunidades e negócios) viravam 6
          superfícies empilhadas para responder, no fundo, só 4 perguntas —
          "como está minha base/pipeline", "como está o engajamento", "o que é
          risco/gargalo" e "como está a cobertura". Reagrupadas por PERGUNTA,
          não por tabela de origem — nenhum `agregados.*` foi removido,
          renomeado ou recalculado; só a superfície que o exibe mudou (mesmo
          princípio de KpiSection: células dentro de UMA superfície, nunca um
          card por número). */}
      <KpiSection title="Base e pipeline">
        <KpiCard
          icon={Building2}
          label="Empresas"
          value={agregados?.total_empresas ?? 0}
          to="/empresas"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={Users}
          label="Contatos"
          value={agregados?.total_contatos ?? 0}
          to="/contatos"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={Target}
          label="Oportunidades"
          value={agregados?.oportunidades_abertas ?? 0}
          tone="success"
          to="/oportunidades"
          search={{ view: "abertas" }}
          error={oportunidadesAbertasFalhou}
          loading={oportunidadesAbertasCarregando}
        />
        <KpiCard
          icon={Handshake}
          label="Negócios"
          value={agregados?.negocios_ativos ?? 0}
          tone="success"
          to="/negocios"
          // Integridade de navegação: "valor-em-aberto" nunca foi um
          // NegocioView válido (only "todos"|"ativos"|"em-renovacao"|
          // "encerrados", negocios.ts) — o filtro era descartado
          // silenciosamente (isNegocioView -> undefined) e o clique sempre
          // caía em "Todos", nunca nos negócios ativos que o card promete
          // (mesma métrica: `negocios_ativos` é literalmente a contagem de
          // status "Ativo", a view "ativos" já filtra por isso).
          search={{ view: "ativos" }}
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>

      <KpiSection title="Engajamento">
        <KpiCard
          icon={Users}
          label="Convites enviados"
          value={convitesEnviados}
          to="/convites-enviados"
          // Só `contatosQ` (auditoria técnica, 2026-09-10): este card passou a
          // depender exclusivamente do status ATUAL na revisão de 2026-09-04
          // (`contatoContaNaEtapaAtual`, sem histórico), mas as flags de
          // erro/carregando continuaram citando o histórico — uma falha em
          // `historico_transicoes_status` mostrava "Erro" num número que não
          // vem dele. Removida a dependência falsa; nenhum valor muda.
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={MessageCircle}
          label="Abordados"
          value={agregados?.mensagens_enviadas ?? 0}
          to="/mensagens-enviadas"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={MessageCircle}
          label="Em agendamento"
          value={agregados?.contatos_em_agendamento ?? 0}
          tone="success"
          to="/em-conversa"
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
      </KpiSection>

      <KpiSection title="Riscos e gargalos">
        <KpiCard
          icon={AlertTriangle}
          label="Perdidos após agendamento"
          value={perdidosAposAgendamento}
          tone="destructive"
          to="/perdidos-apos-agendamento"
          error={contatosFalhou || historicoFalhou}
          loading={contatosCarregando || historicoCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Verificações sem aceite"
          value={agregados?.verificacoes_sem_aceite ?? 0}
          tone="warning"
          to="/atividades-atrasadas"
          // Integridade de navegação (auditoria sistêmica): sem isto, o clique
          // caía sempre na aba "Atividades atrasadas" (default do useState
          // local da página) — uma categoria mutuamente exclusiva de
          // "Verificações sem aceite" (verificacoesAceite.ts) — nunca
          // mostrando o que este card promete.
          search={{ aba: "verificacoes" }}
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        {/* `search={{view:"sem-X"}}` nos 3 cards abaixo (RESTAURADO 2026-09-16,
            decisão explícita do usuário que revoga a de 2026-09-12 para estas
            3 views específicas — ver views.ts/views.test.ts): o clique agora
            filtra routes/empresas/index.tsx para a MESMA população contada
            aqui — as duas telas chamam as mesmas funções de situacao.ts
            (resolverIdsEmpresasSemAbordagemAtual/...SemAgendamentoAtual/
            ...SemConexao), nunca uma regra na rota e outra no destino do
            clique. "sem abordagem"/"sem agendamento" precisam só de `contatos`
            (estado atual, sem histórico); "sem conexão" também depende do
            histórico dos "Perdido" (evidência persistente de conexão). */}
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem abordagem"
          value={empresasSemAbordagem}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-abordagem" }}
          error={contatosFalhou}
          loading={contatosCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem conexão"
          value={empresasSemConexao}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-conexao" }}
          error={contatosFalhou || historicoFalhou}
          loading={contatosCarregando || historicoCarregando}
        />
        <KpiCard
          icon={AlertTriangle}
          label="Empresas sem agendamento"
          value={empresasSemAgendamento}
          tone="warning"
          to="/empresas"
          search={{ view: "sem-agendamento" }}
          error={contatosFalhou}
          loading={contatosCarregando}
        />
      </KpiSection>

      <KpiSection title="Cobertura e origem">
        <KpiCard
          icon={Building2}
          label="Empresas não mapeadas"
          value={agregados?.empresas_nao_mapeadas ?? 0}
          tone="warning"
          to="/empresas"
          search={{ view: "nao-mapeadas" }}
          error={agregadosFalhou}
          loading={agregadosCarregando}
        />
        <KpiCard
          icon={Users}
          label="Leads do PRM Minitab"
          value={agregados?.leads_prm ?? 0}
          to="/origem-prm"
          error={agregadosFalhou}
          loading={agregadosCarregando}
          secondaryIcon={<MinitabSimboloIcon tamanho={16} />}
        />
      </KpiSection>
    </PageShell>
  );
}
