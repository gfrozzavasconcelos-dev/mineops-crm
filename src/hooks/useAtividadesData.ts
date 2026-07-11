import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { STATUS_NEGOCIO_EM_ABERTO } from "@/lib/crm/negocios";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import {
  STATUS_SEM_ATIVIDADE, hojeISO, somarDias, getTipoAtividadeContato, getProximaAcaoContato,
  DESCRICAO_ATIVIDADE, type TipoAtividade, getResumoAtividades, getRotuloReagendarCadencia,
  calcularProximoFollowupPorStatus, isTarefaSemAtividade, type NaturezaAtividade,
} from "@/lib/crm/atividades";
import { toast } from "sonner";

export type ContatoRow = {
  id: string; nome: string; empresa_id: string | null; cargo: string; area: string | null;
  senioridade: string | null; status: string; prioridade: string; proximo_followup: string | null;
  linkedin: string | null; responsavel_id: string | null; data_primeira_abordagem: string | null;
  idioma: string | null; pais: string | null; observacoes: string | null;
};
type TarefaRow = {
  id: string; titulo: string; tipo: string | null; contato_id: string | null; empresa_id: string | null;
  data_vencimento: string | null; prioridade: string; status: string; responsavel_id: string | null;
};
type OportunidadeRow = {
  id: string; nome: string; empresa_id: string | null; contato_id: string | null; etapa: string;
  data_prevista_fechamento: string | null; proxima_acao: string | null; responsavel_id: string | null;
};
type NegocioRow = {
  id: string; nome: string; empresa_id: string | null; status: string; valor_total: number | null;
  probabilidade: number | null; proximo_followup: string | null; responsavel_id: string | null;
};
export type Empresa = { id: string; nome: string };
export type Responsavel = { id: string; nome: string };

export type LinhaBase = {
  dataPrevista: string | null;
  prioridade: string | null;
  responsavelNome: string;
  empresaNome: string;
  tipoOrdem: string;
  responsavelId: string | null;
  empresaId: string | null;
};

export type AbordagemLinha = LinhaBase & {
  contatoId: string; contatoNome: string; cargo: string | null; area: string | null;
  statusCadencia: string; tipo: TipoAtividade; acaoRecomendada: string;
  rotuloReagendar: string | null; linkedin: string | null;
};

export type TarefaLinha = LinhaBase & {
  id: string; titulo: string; tipo: string | null; contatoId: string | null; contatoNome: string | null;
  contatoLinkedin: string | null;
  status: string;
};

export type OportunidadeLinha = LinhaBase & {
  id: string; origem: "oportunidade" | "negocio"; nome: string; etapaOuStatus: string;
  valor: number | null; probabilidade: number | null; proximoPasso: string | null;
};

const ETAPAS_REUNIAO = ["Reunião agendada"];
const ETAPAS_PROPOSTA_NEGOCIACAO = ["Proposta solicitada", "Proposta enviada", "Negociação"];

/**
 * Fonte única dos dados da central de Atividades — consultas, mapas e as 3 listas
 * de linhas (abordagens/tarefas/oportunidades), extraídas de `atividades.tsx` para
 * serem reutilizadas tanto pela página completa (`/atividades`) quanto pelas
 * visões dedicadas (`/atividades-hoje`, `/atividades-atrasadas`) sem duplicar
 * lógica de negócio (Rodada 5 — navegação do Dashboard).
 */
export function useAtividadesData() {
  const qc = useQueryClient();

  const { data: contatosTodos = [], isLoading: lC, isError: eC } = useQuery({
    queryKey: ["atividades", "contatos"],
    queryFn: () => fetchAllRows<ContatoRow>(
      "contatos",
      "id,nome,empresa_id,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,responsavel_id,data_primeira_abordagem,idioma,pais,observacoes",
    ),
  });
  const { data: tarefasTodas = [], isLoading: lT, isError: eT } = useQuery({
    queryKey: ["atividades", "tarefas"],
    queryFn: () => fetchAllRows<TarefaRow>(
      "tarefas",
      "id,titulo,tipo,contato_id,empresa_id,data_vencimento,prioridade,status,responsavel_id",
    ),
  });
  const { data: oportunidadesTodas = [], isLoading: lO, isError: eO } = useQuery({
    queryKey: ["atividades", "oportunidades"],
    queryFn: () => fetchAllRows<OportunidadeRow>(
      "oportunidades",
      "id,nome,empresa_id,contato_id,etapa,data_prevista_fechamento,proxima_acao,responsavel_id",
    ),
  });
  const { data: negociosTodos = [], isLoading: lN, isError: eN } = useQuery({
    queryKey: ["atividades", "negocios"],
    queryFn: () => fetchAllRows<NegocioRow>(
      "negocios",
      "id,nome,empresa_id,status,valor_total,probabilidade,proximo_followup,responsavel_id",
    ),
  });

  const contatos = useMemo(
    () => contatosTodos.filter((c) => !(STATUS_SEM_ATIVIDADE as readonly string[]).includes(c.status)),
    [contatosTodos],
  );
  const tarefas = useMemo(() => tarefasTodas.filter((t) => !isTarefaSemAtividade(t.status)), [tarefasTodas]);
  const oportunidades = useMemo(
    () => oportunidadesTodas.filter((o) => [...ETAPAS_REUNIAO, ...ETAPAS_PROPOSTA_NEGOCIACAO].includes(o.etapa)),
    [oportunidadesTodas],
  );
  const negocios = useMemo(
    () => negociosTodos.filter((n) => (STATUS_NEGOCIO_EM_ABERTO as readonly string[]).includes(n.status)),
    [negociosTodos],
  );
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });

  const isLoading = lC || lT || lO || lN;
  const isError = eC || eT || eO || eN;
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);
  const contatoMap = useMemo(() => Object.fromEntries(contatosTodos.map((c) => [c.id, c.nome])), [contatosTodos]);
  // linkedin já vem no mesmo fetch de contatosTodos (select acima) — reaproveitado
  // para o link "abaixo do nome" na tabela de Tarefas, sem nova consulta.
  const contatoLinkedinMap = useMemo(() => Object.fromEntries(contatosTodos.map((c) => [c.id, c.linkedin])), [contatosTodos]);

  const contatoMensagem = useMemo(() => new Map(
    contatos.map((c) => [c.id, gerarMensagensSugeridasContato({
      nome: c.nome, idioma: c.idioma, pais: c.pais,
      empresa: c.empresa_id ? empresaMap[c.empresa_id] : null, observacoes: c.observacoes, cargo: c.cargo,
    })]),
  ), [contatos, empresaMap]);

  const abordagensRows: AbordagemLinha[] = useMemo(() => contatos.reduce<AbordagemLinha[]>((acc, c) => {
    const tipo = getTipoAtividadeContato(c);
    if (!tipo) return acc;
    acc.push({
      contatoId: c.id, contatoNome: c.nome, cargo: c.cargo, area: c.area,
      statusCadencia: c.status, tipo, acaoRecomendada: getProximaAcaoContato(c),
      rotuloReagendar: getRotuloReagendarCadencia(c.status),
      linkedin: c.linkedin,
      dataPrevista: c.proximo_followup, prioridade: c.prioridade,
      responsavelId: c.responsavel_id, responsavelNome: respMap[c.responsavel_id ?? ""] ?? "—",
      empresaId: c.empresa_id, empresaNome: c.empresa_id ? empresaMap[c.empresa_id] ?? "—" : "—",
      tipoOrdem: DESCRICAO_ATIVIDADE[tipo],
    });
    return acc;
  }, []), [contatos, empresaMap, respMap]);

  const tarefasRows: TarefaLinha[] = useMemo(() => tarefas.map((t) => ({
    id: t.id, titulo: t.titulo, tipo: t.tipo, contatoId: t.contato_id,
    contatoNome: t.contato_id ? contatoMap[t.contato_id] ?? null : null,
    contatoLinkedin: t.contato_id ? contatoLinkedinMap[t.contato_id] ?? null : null,
    status: t.status,
    dataPrevista: t.data_vencimento, prioridade: t.prioridade,
    responsavelId: t.responsavel_id, responsavelNome: respMap[t.responsavel_id ?? ""] ?? "—",
    empresaId: t.empresa_id, empresaNome: t.empresa_id ? empresaMap[t.empresa_id] ?? "—" : "—",
    tipoOrdem: t.tipo ?? "Tarefa",
  })), [tarefas, empresaMap, respMap, contatoMap, contatoLinkedinMap]);

  const oportunidadesRows: OportunidadeLinha[] = useMemo(() => {
    const doOportunidades: OportunidadeLinha[] = oportunidades.map((o) => ({
      id: o.id, origem: "oportunidade", nome: o.nome, etapaOuStatus: o.etapa,
      valor: null, probabilidade: null, proximoPasso: o.proxima_acao,
      dataPrevista: o.data_prevista_fechamento, prioridade: null,
      responsavelId: o.responsavel_id, responsavelNome: respMap[o.responsavel_id ?? ""] ?? "—",
      empresaId: o.empresa_id, empresaNome: o.empresa_id ? empresaMap[o.empresa_id] ?? "—" : "—",
      tipoOrdem: o.etapa,
    }));
    const doNegocios: OportunidadeLinha[] = negocios.map((n) => ({
      id: n.id, origem: "negocio", nome: n.nome, etapaOuStatus: n.status,
      valor: n.valor_total, probabilidade: n.probabilidade, proximoPasso: null,
      dataPrevista: n.proximo_followup, prioridade: null,
      responsavelId: n.responsavel_id, responsavelNome: respMap[n.responsavel_id ?? ""] ?? "—",
      empresaId: n.empresa_id, empresaNome: n.empresa_id ? empresaMap[n.empresa_id] ?? "—" : "—",
      tipoOrdem: n.status,
    }));
    return [...doOportunidades, ...doNegocios];
  }, [oportunidades, negocios, empresaMap, respMap]);

  const resumoGlobal = useMemo(() => getResumoAtividades([
    ...abordagensRows.map((a) => ({ dataPrevista: a.dataPrevista, natureza: "abordagem" as NaturezaAtividade })),
    ...tarefasRows.map((t) => ({ dataPrevista: t.dataPrevista, natureza: "tarefa" as NaturezaAtividade })),
    ...oportunidadesRows.map((o) => ({ dataPrevista: o.dataPrevista, natureza: "oportunidade" as NaturezaAtividade })),
  ]), [abordagensRows, tarefasRows, oportunidadesRows]);

  const reagendarContatoMut = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const novaData = calcularProximoFollowupPorStatus(status);
      const { error } = await supabase.from("contatos").update({ proximo_followup: novaData }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["contatos"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
      toast.success("Follow-up reagendado");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const reagendarTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").update({ data_vencimento: somarDias(hojeISO(), 1) }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "tarefas"] });
      toast.success("Tarefa reagendada");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const concluirTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").update({ status: "Concluída", concluida_em: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "tarefas"] });
      toast.success("Tarefa concluída");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return {
    isLoading, isError,
    empresas, responsaveis, empresaMap, respMap,
    abordagensRows, tarefasRows, oportunidadesRows,
    contatoMensagem, resumoGlobal,
    reagendarContatoMut, reagendarTarefaMut, concluirTarefaMut,
  };
}
