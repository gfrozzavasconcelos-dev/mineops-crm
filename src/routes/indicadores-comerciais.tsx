import { createFileRoute } from "@tanstack/react-router";
import { useMemo, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { EmptyState } from "@/components/EmptyState";
import { Building2, History } from "lucide-react";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { contatosStats, isContatoIniciado, isEncerrado } from "@/lib/crm/situacao";
import { isFollowupVencido } from "@/lib/crm/atividades";
import {
  agruparHistoricoPorContato,
  calcularFunilCompleto,
  calcularTempoPorEtapa,
  calcularCicloComercialMedio,
  calcularHistoricoPorPeriodo,
  PARES_FUNIL_CONTATO,
  type TransicaoStatus,
} from "@/lib/crm/indicadores";
import { formatDateBR, formatMoeda } from "@/lib/crm/format";

type Periodo = "7" | "30" | "90" | "ano" | "personalizado";
type Visao = "geral" | "empresa";
const PERIODOS: Periodo[] = ["7", "30", "90", "ano", "personalizado"];
// Nível de módulo (nunca muda) — antes recriado a cada render de ResumoComercial
// e por isso de fora do array de dependências do useMemo de serieHistorico
// (achado do check-up pós-segurança: react-hooks/exhaustive-deps).
const MARCOS_HISTORICO = ["Reunião realizada", "Apresentação enviada", "Oportunidade criada"] as const;

type IndicadoresSearch = {
  periodo?: Periodo;
  visao?: Visao;
  empresaId?: string;
  desde?: string;
  ate?: string;
};

export const Route = createFileRoute("/indicadores-comerciais")({
  component: IndicadoresPage,
  validateSearch: (search: Record<string, unknown>): IndicadoresSearch => ({
    periodo: PERIODOS.includes(search.periodo as Periodo) ? (search.periodo as Periodo) : undefined,
    visao: search.visao === "empresa" ? "empresa" : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    desde: typeof search.desde === "string" ? search.desde : undefined,
    ate: typeof search.ate === "string" ? search.ate : undefined,
  }),
});

type ContatoIndicador = {
  id: string; nome: string; empresa_id: string | null; status: string;
  data_primeira_abordagem: string | null; proximo_followup: string | null;
};
type OportunidadeIndicador = { id: string; empresa_id: string | null; etapa: string; valor_estimado: number | null };
type NegocioIndicador = { id: string; empresa_id: string | null; status: string; valor_total: number | null };
type Empresa = { id: string; nome: string };
type HistoricoRow = TransicaoStatus & { empresa_id: string | null };

function resolverPeriodo(
  periodo: Periodo,
  desdeParam?: string,
  ateParam?: string,
): { desde: Date; ate: Date; label: string } {
  const ate = ateParam ? new Date(ateParam) : new Date();
  if (periodo === "personalizado" && desdeParam) {
    return { desde: new Date(desdeParam), ate, label: "Período personalizado" };
  }
  if (periodo === "ano") {
    return { desde: new Date(ate.getFullYear(), 0, 1), ate, label: `Ano ${ate.getFullYear()}` };
  }
  const dias = periodo === "7" ? 7 : periodo === "90" ? 90 : 30;
  const desde = new Date(ate.getTime() - dias * 86_400_000);
  return { desde, ate, label: `Últimos ${dias} dias` };
}

function IndicadoresPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const periodo = search.periodo ?? "30";
  const visao = search.visao ?? "geral";
  const { desde, ate, label: periodoLabel } = useMemo(
    () => resolverPeriodo(periodo, search.desde, search.ate),
    [periodo, search.desde, search.ate],
  );

  function setFiltro(patch: Partial<IndicadoresSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => ((await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[]) ?? [],
  });

  const {
    data: contatos = [],
    isLoading: contatosLoading,
    isError: contatosError,
  } = useQuery({
    queryKey: ["indicadores-contatos"],
    queryFn: () =>
      fetchAllRows<ContatoIndicador>(
        "contatos",
        "id,nome,empresa_id,status,data_primeira_abordagem,proximo_followup",
      ),
  });

  const {
    data: oportunidades = [],
    isLoading: opsLoading,
    isError: opsError,
  } = useQuery({
    queryKey: ["indicadores-oportunidades"],
    queryFn: () => fetchAllRows<OportunidadeIndicador>("oportunidades", "id,empresa_id,etapa,valor_estimado"),
  });

  const {
    data: negocios = [],
    isLoading: negociosLoading,
    isError: negociosError,
  } = useQuery({
    // Mesma chave/select de "negocios-min" (empresas/index.tsx) — select byte-idêntico;
    // unificado para compartilhar o cache entre as duas páginas em vez de refazer o
    // fetch completo da tabela ao navegar entre elas (achado da auditoria de performance).
    queryKey: ["negocios-min"],
    queryFn: () => fetchAllRows<NegocioIndicador>("negocios", "id,empresa_id,status,valor_total"),
  });

  const { data: historico = [] } = useQuery({
    queryKey: ["indicadores-historico"],
    queryFn: async () => {
      try {
        // fetchAllRows (não select() direto): sem paginação, o PostgREST cortava a
        // resposta no limite padrão de 1000 linhas — como a consulta é ascendente,
        // isso descartava silenciosamente as transições MAIS RECENTES conforme o
        // histórico crescesse, distorcendo funil/tempo médio por etapa/ciclo
        // comercial (achado da auditoria de performance — bug de dado, não só de
        // performance; mesma proteção já usada pelas 3 consultas acima).
        return await fetchAllRows<HistoricoRow>(
          "historico_transicoes_status",
          "contato_id,empresa_id,status_anterior,status_novo,data_transicao",
          (q) => q.order("data_transicao", { ascending: true }),
        );
      } catch (error) {
        // Best-effort: a tabela pode ainda não existir ou estar vazia (recém-criada) —
        // nesse caso a UI mostra estado vazio explícito nas 3 seções que dependem
        // dela, nunca um erro nem um número inventado a partir só do status atual
        // (mesma filosofia de historico.ts).
        if (import.meta.env.DEV) console.warn("[indicadores] histórico de transições indisponível (best-effort):", (error as Error).message);
        return [] as HistoricoRow[];
      }
    },
  });

  const isLoading = contatosLoading || opsLoading || negociosLoading;
  const isError = contatosError || opsError || negociosError;

  const empresaSelecionada = search.empresaId ? empresas.find((e) => e.id === search.empresaId) : undefined;

  return (
    <PageShell>
      <PageHeader
        title="Indicadores Comerciais"
        description="Visão executiva da operação comercial do SIMUL8 — geral ou por empresa."
      />

      <div className="flex flex-wrap items-center gap-2 mb-4">
        <Select value={periodo} onValueChange={(v) => setFiltro({ periodo: v as Periodo })}>
          <SelectTrigger className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="7">Últimos 7 dias</SelectItem>
            <SelectItem value="30">Últimos 30 dias</SelectItem>
            <SelectItem value="90">Últimos 90 dias</SelectItem>
            <SelectItem value="ano">Ano atual</SelectItem>
            <SelectItem value="personalizado">Período personalizado</SelectItem>
          </SelectContent>
        </Select>
        {periodo === "personalizado" && (
          <>
            <Input
              type="date"
              className="w-40"
              value={search.desde ?? ""}
              onChange={(e) => setFiltro({ desde: e.target.value || undefined })}
            />
            <Input
              type="date"
              className="w-40"
              value={search.ate ?? ""}
              onChange={(e) => setFiltro({ ate: e.target.value || undefined })}
            />
          </>
        )}
        <Tabs
          value={visao}
          onValueChange={(v) =>
            setFiltro({ visao: v === "geral" ? undefined : (v as Visao), empresaId: v === "geral" ? undefined : search.empresaId })
          }
        >
          <TabsList>
            <TabsTrigger value="geral">Geral do CRM</TabsTrigger>
            <TabsTrigger value="empresa">Por empresa</TabsTrigger>
          </TabsList>
        </Tabs>
        {visao === "empresa" && (
          <Select value={search.empresaId ?? ""} onValueChange={(v) => setFiltro({ empresaId: v })}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Selecione a empresa" />
            </SelectTrigger>
            <SelectContent>
              {empresas.map((e) => (
                <SelectItem key={e.id} value={e.id}>
                  {e.nome}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {isLoading && <div className="text-muted-foreground">Carregando indicadores…</div>}
      {isError && <div className="text-destructive">Erro ao carregar indicadores — tente atualizar a página.</div>}

      {!isLoading && !isError && visao === "geral" && (
        <ResumoComercial
          contatos={contatos}
          oportunidades={oportunidades}
          negocios={negocios}
          historico={historico}
          desde={desde}
          ate={ate}
          periodoLabel={periodoLabel}
          contextoLabel="em todo o CRM"
        />
      )}

      {!isLoading && !isError && visao === "empresa" && (
        empresaSelecionada ? (
          <ResumoComercial
            contatos={contatos.filter((c) => c.empresa_id === empresaSelecionada.id)}
            oportunidades={oportunidades.filter((o) => o.empresa_id === empresaSelecionada.id)}
            negocios={negocios.filter((n) => n.empresa_id === empresaSelecionada.id)}
            historico={historico.filter((h) => h.empresa_id === empresaSelecionada.id)}
            desde={desde}
            ate={ate}
            periodoLabel={periodoLabel}
            contextoLabel={`em ${empresaSelecionada.nome}`}
          />
        ) : (
          <EmptyState
            icon={Building2}
            title="Selecione uma empresa"
            description="Escolha uma empresa no seletor acima para ver os indicadores comerciais dela."
          />
        )
      )}
    </PageShell>
  );
}

function ResumoComercial({
  contatos, oportunidades, negocios, historico, desde, ate, periodoLabel, contextoLabel,
}: {
  contatos: ContatoIndicador[];
  oportunidades: OportunidadeIndicador[];
  negocios: NegocioIndicador[];
  historico: HistoricoRow[];
  desde: Date;
  ate: Date;
  periodoLabel: string;
  contextoLabel: string;
}) {
  const stats = useMemo(() => contatosStats(contatos), [contatos]);
  // Memoizados (achado da auditoria de performance): antes recalculavam a cada
  // render — inclusive a cada tecla digitada nos campos de período personalizado
  // (desde/até), diferente de `stats`/`historicoNoPeriodo`/`funil` etc. abaixo,
  // que já eram memoizados nesta mesma função.
  const { reunioesRealizadas, apresentacoesEnviadas, oportunidadeCriada, propostasEnviadas, negociacoes, fechamentos, perdas, contatosParados } = useMemo(() => ({
    reunioesRealizadas: contatos.filter((c) => c.status === "Reunião realizada").length,
    apresentacoesEnviadas: contatos.filter((c) => c.status === "Apresentação enviada").length,
    oportunidadeCriada: contatos.filter((c) => c.status === "Oportunidade criada").length,
    propostasEnviadas:
      oportunidades.filter((o) => o.etapa === "Proposta enviada").length +
      negocios.filter((n) => n.status === "Proposta enviada").length,
    negociacoes:
      oportunidades.filter((o) => o.etapa === "Negociação").length +
      negocios.filter((n) => n.status === "Em negociação").length,
    fechamentos:
      oportunidades.filter((o) => o.etapa === "Ganho").length + negocios.filter((n) => n.status === "Ganha").length,
    perdas:
      oportunidades.filter((o) => o.etapa === "Perdido").length + negocios.filter((n) => n.status === "Perdida").length,
    // "Parado": já foi abordado, não está encerrado, e não tem próxima ação (ou
    // ela já venceu) — nunca conta quem ainda nem começou (Não abordado) nem
    // quem já foi fechado/perdido.
    contatosParados: contatos.filter(
      (c) => isContatoIniciado(c.status) && !isEncerrado(c.status) && (!c.proximo_followup || isFollowupVencido(c)),
    ).length,
  }), [contatos, oportunidades, negocios]);
  const taxaConversaoGeral = stats.abordados > 0 ? (oportunidadeCriada / stats.abordados) * 100 : 0;

  const historicoNoPeriodo = useMemo(
    () => historico.filter((h) => {
      const data = new Date(h.data_transicao);
      return data >= desde && data <= ate;
    }),
    [historico, desde, ate],
  );
  const temHistorico = historicoNoPeriodo.length > 0;
  const sequencias = useMemo(() => agruparHistoricoPorContato(historicoNoPeriodo), [historicoNoPeriodo]);
  const funil = useMemo(() => calcularFunilCompleto(sequencias, PARES_FUNIL_CONTATO), [sequencias]);
  const tempos = useMemo(() => calcularTempoPorEtapa(sequencias), [sequencias]);
  const ciclo = useMemo(() => calcularCicloComercialMedio(sequencias), [sequencias]);
  const serieHistorico = useMemo(
    () => MARCOS_HISTORICO.map((status) => ({
      status,
      pontos: calcularHistoricoPorPeriodo(historicoNoPeriodo, [status], desde, ate),
    })),
    [historicoNoPeriodo, desde, ate],
  );

  return (
    <div className="flex flex-col gap-6">
      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Visão geral {contextoLabel} · {periodoLabel}</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2">
          <Kpi label="Contatos analisados" value={stats.total} />
          <Kpi label="Taxa geral de conversão" value={`${taxaConversaoGeral.toFixed(1)}%`} tone="accent" />
          <Kpi
            label="Ciclo comercial médio"
            value={ciclo.media !== null ? `${ciclo.media.toFixed(0)} dias` : "—"}
          />
          <Kpi label="Em conversa ativa" value={stats.conversaAtiva} tone="accent" />
          <Kpi label="Contatos parados" value={contatosParados} tone={contatosParados > 0 ? "destructive" : "default"} />
          <Kpi label="Reuniões realizadas" value={reunioesRealizadas} />
          <Kpi label="Apresentações enviadas" value={apresentacoesEnviadas} />
          <Kpi label="Propostas enviadas" value={propostasEnviadas} />
          <Kpi label="Negociações" value={negociacoes} />
          <Kpi label="Fechamentos" value={fechamentos} tone="success" />
          <Kpi label="Perdas" value={perdas} tone={perdas > 0 ? "destructive" : "default"} />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Taxas de conversão por etapa (contatos)</h2>
        {temHistorico ? (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Etapa</th>
                    <th className="p-3">Origem</th>
                    <th className="p-3">Convertidos</th>
                    <th className="p-3">Percentual</th>
                    <th className="p-3">Perdas</th>
                  </tr>
                </thead>
                <tbody>
                  {funil.map((f) => (
                    <tr key={`${f.de}-${f.para}`} className="border-b last:border-0">
                      <td className="p-3">{f.de} → {f.para}</td>
                      <td className="p-3">{f.origem}</td>
                      <td className="p-3">{f.convertidos}</td>
                      <td className="p-3">{f.percentual.toFixed(1)}%</td>
                      <td className="p-3">{f.perdas}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Tempo médio por etapa (contatos)</h2>
        {temHistorico ? (
          <Card>
            <CardContent className="p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-muted-foreground">
                    <th className="p-3">Etapa</th>
                    <th className="p-3">Média (dias)</th>
                    <th className="p-3">Mediana</th>
                    <th className="p-3">Menor</th>
                    <th className="p-3">Maior</th>
                    <th className="p-3">Concluídos</th>
                    <th className="p-3">Em andamento</th>
                  </tr>
                </thead>
                <tbody>
                  {tempos.map((tp) => (
                    <tr key={tp.status} className="border-b last:border-0">
                      <td className="p-3">{tp.status}</td>
                      <td className="p-3">{tp.media !== null ? tp.media.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.mediana !== null ? tp.mediana.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.minimo !== null ? tp.minimo.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.maximo !== null ? tp.maximo.toFixed(1) : "—"}</td>
                      <td className="p-3">{tp.concluidos}</td>
                      <td className="p-3">{tp.emAndamento}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </CardContent>
          </Card>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Histórico por período</h2>
        {temHistorico ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {serieHistorico.map(({ status, pontos }) => (
              <Card key={status}>
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium">{status}</CardTitle>
                </CardHeader>
                <CardContent>
                  {pontos.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Nenhum registro no período.</p>
                  ) : (
                    <ul className="text-xs space-y-1">
                      {pontos.map((p) => (
                        <li key={p.data} className="flex justify-between">
                          <span className="text-muted-foreground">{formatDateBR(p.data)}</span>
                          <span className="font-medium">{p.total}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        ) : (
          <SemHistoricoSuficiente periodoLabel={periodoLabel} />
        )}
      </section>

      <section>
        <h2 className="text-sm font-medium text-muted-foreground mb-2">Valor em negócios</h2>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          <Kpi
            label="Valor em aberto"
            value={formatMoeda(negocios.filter((n) => !["Ganha", "Perdida"].includes(n.status)).reduce((s, n) => s + (n.valor_total ?? 0), 0))}
          />
          <Kpi
            label="Valor ganho"
            value={formatMoeda(negocios.filter((n) => n.status === "Ganha").reduce((s, n) => s + (n.valor_total ?? 0), 0))}
            tone="success"
          />
          <Kpi
            label="Valor perdido"
            value={formatMoeda(negocios.filter((n) => n.status === "Perdida").reduce((s, n) => s + (n.valor_total ?? 0), 0))}
          />
        </div>
      </section>
    </div>
  );
}

function SemHistoricoSuficiente({ periodoLabel }: { periodoLabel: string }) {
  return (
    <EmptyState
      icon={History}
      title="Ainda sem dados suficientes para este cálculo."
      description={`Esta seção depende do histórico real de mudança de status (não do status atual isolado). Nenhuma transição foi registrada em "${periodoLabel}" ainda — os números aparecem aqui conforme o histórico for se acumulando.`}
    />
  );
}

function Kpi({
  label, value, tone,
}: {
  label: string;
  value: ReactNode;
  tone?: "accent" | "destructive" | "success" | "default";
}) {
  const toneClass =
    tone === "accent" ? "text-accent" : tone === "destructive" ? "text-destructive" : tone === "success" ? "text-success" : "text-primary";
  return (
    <Card className="h-full">
      <CardContent className="p-3">
        <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-0.5 ${toneClass}`}>{value}</div>
      </CardContent>
    </Card>
  );
}
