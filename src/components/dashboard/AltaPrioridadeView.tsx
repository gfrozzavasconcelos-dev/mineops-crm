import { Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { JornadaComercial } from "@/components/comercial/JornadaComercial";
import { AcoesRapidasContato } from "@/components/comercial/AcoesRapidasContato";
import { OrigemLeadBadge } from "@/components/comercial/OrigemLeadBadge";
import { IconeObservacao } from "@/components/IconeObservacao";
import { useModeloComercialPagina } from "@/hooks/useModeloComercialPagina";
import { StatusBadge } from "@/components/StatusBadge";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { AlertTriangle, Building2, ClipboardList, Users } from "lucide-react";
import { formatDateBR } from "@/lib/crm/format";
import { obterItensAltaPrioridade, type ItemAltaPrioridade, type TipoAltaPrioridade } from "@/lib/crm/altaPrioridade";
import { TaskLink } from "@/components/tarefas/TaskLink";

type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

const ROTA_POR_TIPO: Record<TipoAltaPrioridade, { to: string; getParams: (item: ItemAltaPrioridade) => Record<string, string> }> = {
  contato: { to: "/contatos/$id", getParams: (item) => ({ id: item.id }) },
  empresa: { to: "/empresas/$id", getParams: (item) => ({ id: item.id }) },
  // Corrigido nesta tarefa: antes apontava para a lista genérica de Tarefas
  // (não existia rota de detalhe) — agora que /tarefas/$id existe, o título
  // aqui já abre a tarefa específica, como contato/empresa.
  tarefa: { to: "/tarefas/$id", getParams: (item) => ({ id: item.id }) },
};

const LABEL_TIPO: Record<TipoAltaPrioridade, string> = { contato: "Contato", empresa: "Empresa", tarefa: "Tarefa" };
const ICONE_TIPO: Record<TipoAltaPrioridade, typeof Users> = { contato: Users, empresa: Building2, tarefa: ClipboardList };

type Aba = "todos" | TipoAltaPrioridade;

/**
 * Listagem consolidada do card "Alta prioridade" do Dashboard — reúne contatos,
 * empresas e tarefas com prioridade "Alta" e ainda ativos (mesmas 3 regras de
 * situacao.ts/atividades.ts usadas para calcular o total do card, via
 * obterItensAltaPrioridade — nunca um filtro divergente aqui). Não reusa
 * ContatosDedicatedView (é single-entidade, paginada/filtrada server-side) nem
 * AtividadesJanelaFixaView (natureza fixa em abordagem/tarefa/oportunidade) —
 * nenhum dos dois cobre 3 entidades heterogêneas ao mesmo tempo; esta view é
 * deliberadamente simples (sem paginação server-side) porque o universo "Alta
 * prioridade ativa" é sempre pequeno em relação à base total.
 */
export function AltaPrioridadeView() {
  const [aba, setAba] = useState<Aba>("todos");

  const { data: empresasMin = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const empresaMap = useMemo(() => Object.fromEntries(empresasMin.map((e) => [e.id, e.nome])), [empresasMin]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  // 3 consultas independentes (uma por entidade, cada uma já filtrada por
  // prioridade=Alta no servidor) — nunca uma consulta N+1 por item; o filtro de
  // ativo/encerrado de cada entidade é aplicado depois, client-side, dentro de
  // obterItensAltaPrioridade (mesmas 3 funções booleanas do card do Dashboard).
  const contatosQ = useQuery({
    queryKey: ["alta-prioridade", "contatos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select(
          "id,nome,status,prioridade,empresa_id,proximo_followup,responsavel_id,observacoes,fonte",
        )
        .eq("prioridade", "Alta");
      if (error) throw error;
      return data ?? [];
    },
  });
  // Modelo comercial só dos CONTATOS de alta prioridade — uma consulta de
  // interações para o conjunto todo (`.in`), nunca uma por linha. Empresas e
  // tarefas da mesma tabela não têm jornada, e por isso ficam de fora.
  const contatosAlta = useMemo(
    () => (contatosQ.data ?? []) as { id: string; status: string; responsavel_id: string | null; proximo_followup: string | null }[],
    [contatosQ.data],
  );
  const { modeloPorContato } = useModeloComercialPagina(contatosAlta);
  const dadosContato = useMemo(() => {
    const mapa: Record<string, { observacoes: string | null; fonte: string | null }> = {};
    const linhas = (contatosQ.data ?? []) as {
      id: string;
      observacoes: string | null;
      fonte: string | null;
    }[];
    for (const c of linhas) {
      mapa[c.id] = { observacoes: c.observacoes, fonte: c.fonte };
    }
    return mapa;
  }, [contatosQ.data]);

  const empresasQ = useQuery({
    queryKey: ["alta-prioridade", "empresas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("empresas")
        .select("id,nome,status,prioridade,responsavel_id")
        .eq("prioridade", "Alta");
      if (error) throw error;
      return data ?? [];
    },
  });
  const tarefasQ = useQuery({
    queryKey: ["alta-prioridade", "tarefas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tarefas")
        .select("id,titulo,status,prioridade,empresa_id,data_vencimento,responsavel_id")
        .eq("prioridade", "Alta");
      if (error) throw error;
      return data ?? [];
    },
  });

  const isLoading = contatosQ.isLoading || empresasQ.isLoading || tarefasQ.isLoading;
  const isError = contatosQ.isError || empresasQ.isError || tarefasQ.isError;

  const itens = useMemo(
    () =>
      obterItensAltaPrioridade({
        contatos: contatosQ.data ?? [],
        empresas: empresasQ.data ?? [],
        tarefas: tarefasQ.data ?? [],
        empresaMap,
        respMap,
      }),
    [contatosQ.data, empresasQ.data, tarefasQ.data, empresaMap, respMap],
  );

  const contadores = useMemo(() => ({
    contato: itens.filter((i) => i.tipo === "contato").length,
    empresa: itens.filter((i) => i.tipo === "empresa").length,
    tarefa: itens.filter((i) => i.tipo === "tarefa").length,
  }), [itens]);

  const itensExibidos = aba === "todos" ? itens : itens.filter((i) => i.tipo === aba);

  return (
    <PageShell>
      <PageHeader
        title="Alta prioridade"
        description={isLoading ? "Carregando…" : isError ? "Erro ao carregar dados — tente atualizar a página." : `${itens.length} registro${itens.length === 1 ? "" : "s"} ${itens.length === 1 ? "comercial prioritário" : "comerciais prioritários"} que exigem atenção`}
        actions={<VoltarDashboardButton />}
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as Aba)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          <TabsTrigger value="todos">Todos ({itens.length})</TabsTrigger>
          <TabsTrigger value="contato">Contatos ({contadores.contato})</TabsTrigger>
          <TabsTrigger value="empresa">Empresas ({contadores.empresa})</TabsTrigger>
          <TabsTrigger value="tarefa">Tarefas ({contadores.tarefa})</TabsTrigger>
        </TabsList>
      </Tabs>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tipo</TableHead>
              <TableHead>Nome</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Jornada comercial</TableHead>
              <TableHead>Próxima ação / vencimento</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {!isLoading && isError && <TableRow><TableCell colSpan={7} className="text-center text-destructive py-8">Erro ao carregar dados — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && itensExibidos.length === 0 && (
              <TableRow><TableCell colSpan={7}>
                <EmptyState icon={AlertTriangle} title="Nenhum registro de alta prioridade pendente." description="Não há contatos, empresas ou tarefas de prioridade Alta exigindo atenção neste momento." />
              </TableCell></TableRow>
            )}
            {itensExibidos.map((item) => {
              const Icone = ICONE_TIPO[item.tipo];
              const rota = ROTA_POR_TIPO[item.tipo];
              return (
                <TableRow key={`${item.tipo}:${item.id}`}>
                  <TableCell className="text-sm">
                    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                      <Icone className="h-3.5 w-3.5" /> {LABEL_TIPO[item.tipo]}
                    </span>
                  </TableCell>
                  <TableCell className="text-sm">
                    {item.tipo === "tarefa" ? (
                      <TaskLink taskId={item.id} titulo={item.nome}>{item.nome}</TaskLink>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <Link to={rota.to} params={rota.getParams(item)} className="hover:underline hover:text-accent">
                          {item.nome}
                        </Link>
                        {item.tipo === "contato" && (
                          <>
                            <OrigemLeadBadge fonte={dadosContato[item.id]?.fonte} />
                            <IconeObservacao
                              contatoId={item.id}
                              observacoes={dadosContato[item.id]?.observacoes}
                            />
                            <AcoesRapidasContato contatoId={item.id} nomeContato={item.nome} />
                          </>
                        )}
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{item.empresaNome ?? "—"}</TableCell>
                  <TableCell className="text-sm text-muted-foreground">{item.responsavelNome}</TableCell>
                  <TableCell><StatusBadge value={item.status} /></TableCell>
                  {/* Jornada só existe para CONTATO — empresa e tarefa não têm
                      modelo comercial, e inventar um aqui seria mentira. */}
                  <TableCell className="max-w-[260px]">
                    {item.tipo === "contato" && modeloPorContato[item.id] ? (
                      <JornadaComercial
                        modelo={modeloPorContato[item.id]}
                        nomePorResponsavel={respMap}
                        compacto
                      />
                    ) : (
                      <span className="text-xs text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{item.proximaAcaoOuVencimento ? formatDateBR(item.proximaAcaoOuVencimento) : "—"}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </PageShell>
  );
}
