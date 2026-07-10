import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/EmptyState";
import { ActivityBadge } from "@/components/ActivityBadge";
import { PriorityBadge } from "@/components/StatusBadge";
import { ExternalLink, Copy, Check, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import {
  STATUS_SEM_ATIVIDADE, hojeISO, apenasData, diasDeAtraso, isFollowupVencido, isFollowupHoje,
  getTipoAtividadeContato, getProximaAcaoContato, DESCRICAO_ATIVIDADE, type TipoAtividade,
} from "@/lib/crm/atividades";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import { formatDateBR } from "@/lib/crm/format";

export const Route = createFileRoute("/atividades")({
  component: AtividadesPage,
  validateSearch: (search: Record<string, unknown>): { filtro?: string } => ({
    filtro: typeof search.filtro === "string" ? search.filtro : undefined,
  }),
});

type FiltroAtividade =
  | "todas" | "vencidas"
  | "enviar_convite" | "enviar_primeira_mensagem" | "enviar_segunda_mensagem" | "ultima_verificacao"
  | "tarefa_comercial" | "reuniao" | "proposta_negociacao";

const FILTROS: { key: FiltroAtividade; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "enviar_convite", label: "Enviar convite" },
  { key: "enviar_primeira_mensagem", label: "Enviar primeira mensagem" },
  { key: "enviar_segunda_mensagem", label: "Enviar segunda mensagem" },
  { key: "ultima_verificacao", label: "Última verificação" },
  { key: "tarefa_comercial", label: "Tarefas" },
  { key: "reuniao", label: "Reuniões" },
  { key: "proposta_negociacao", label: "Propostas / Negociações" },
  { key: "vencidas", label: "Vencidas" },
];
const FILTRO_KEYS: string[] = FILTROS.map((f) => f.key);

type CategoriaGeral = TipoAtividade;

type AtividadeComercial = {
  id: string;
  origem: "contato" | "tarefa" | "oportunidade";
  categoria: CategoriaGeral;
  titulo: string;
  contatoId: string | null;
  contatoNome: string | null;
  empresaId: string | null;
  empresaNome: string | null;
  cargo: string | null;
  statusAtual: string;
  dataPrevista: string | null;
  vencida: boolean;
  hoje: boolean;
  diasAtraso: number | null;
  prioridade: string | null;
  responsavelId: string | null;
  acaoRecomendada: string;
  linkedin: string | null;
};

type ContatoRow = {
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
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

const ETAPAS_REUNIAO = ["Reunião agendada"];
const ETAPAS_PROPOSTA_NEGOCIACAO = ["Proposta solicitada", "Proposta enviada", "Negociação"];

const RANK_PRIORIDADE: Record<string, number> = { Alta: 0, Média: 1, Baixa: 2, Descartar: 3 };
const CATEGORIAS_ABORDAGEM = new Set<CategoriaGeral>([
  "enviar_convite", "enviar_primeira_mensagem", "enviar_segunda_mensagem", "ultima_verificacao",
]);

function compararAtividades(a: AtividadeComercial, b: AtividadeComercial): number {
  if (a.vencida !== b.vencida) return a.vencida ? -1 : 1;
  const pa = RANK_PRIORIDADE[a.prioridade ?? ""] ?? 4;
  const pb = RANK_PRIORIDADE[b.prioridade ?? ""] ?? 4;
  if (pa !== pb) return pa - pb;
  if (CATEGORIAS_ABORDAGEM.has(a.categoria) && CATEGORIAS_ABORDAGEM.has(b.categoria)) {
    const la = a.linkedin ? 0 : 1;
    const lb = b.linkedin ? 0 : 1;
    if (la !== lb) return la - lb;
  }
  return (b.diasAtraso ?? 0) - (a.diasAtraso ?? 0);
}

function copiarTexto(texto: string, label: string) {
  navigator.clipboard.writeText(texto);
  toast.success(`${label} copiada`);
}

function AtividadesPage() {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const [filtro, setFiltro] = useState<FiltroAtividade>(
    () => (search.filtro && FILTRO_KEYS.includes(search.filtro) ? (search.filtro as FiltroAtividade) : "todas"),
  );

  useEffect(() => {
    const next: FiltroAtividade = search.filtro && FILTRO_KEYS.includes(search.filtro) ? (search.filtro as FiltroAtividade) : "todas";
    setFiltro((prev) => (prev === next ? prev : next));
  }, [search.filtro]);

  const { data: contatos = [], isLoading: lC, isError: eC } = useQuery({
    queryKey: ["atividades", "contatos"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,empresa_id,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,responsavel_id,data_primeira_abordagem,idioma,pais,observacoes")
        .not("proximo_followup", "is", null)
        .lte("proximo_followup", hojeISO())
        .not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`);
      if (error) throw error;
      return data as ContatoRow[];
    },
  });
  const { data: tarefas = [], isLoading: lT, isError: eT } = useQuery({
    queryKey: ["atividades", "tarefas"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("tarefas")
        .select("id,titulo,tipo,contato_id,empresa_id,data_vencimento,prioridade,status,responsavel_id")
        .not("data_vencimento", "is", null)
        .lte("data_vencimento", hojeISO())
        .not("status", "in", '("Concluída","Cancelada")');
      if (error) throw error;
      return data as TarefaRow[];
    },
  });
  const { data: oportunidades = [], isLoading: lO, isError: eO } = useQuery({
    queryKey: ["atividades", "oportunidades"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("oportunidades")
        .select("id,nome,empresa_id,contato_id,etapa,data_prevista_fechamento,proxima_acao,responsavel_id")
        .in("etapa", [...ETAPAS_REUNIAO, ...ETAPAS_PROPOSTA_NEGOCIACAO]);
      if (error) throw error;
      return data as OportunidadeRow[];
    },
  });
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });

  const isLoading = lC || lT || lO;
  const isError = eC || eT || eO;
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const todasAtividades: AtividadeComercial[] = useMemo(() => {
    const lista: AtividadeComercial[] = [];

    for (const c of contatos) {
      const categoria = getTipoAtividadeContato(c);
      if (!categoria) continue;
      const vencida = isFollowupVencido(c);
      const hoje = isFollowupHoje(c);
      lista.push({
        id: `contato:${c.id}`, origem: "contato", categoria,
        titulo: DESCRICAO_ATIVIDADE[categoria],
        contatoId: c.id, contatoNome: c.nome,
        empresaId: c.empresa_id, empresaNome: c.empresa_id ? empresaMap[c.empresa_id] ?? null : null,
        cargo: c.cargo, statusAtual: c.status, dataPrevista: c.proximo_followup,
        vencida, hoje,
        diasAtraso: vencida && c.proximo_followup ? diasDeAtraso(c.proximo_followup) : null,
        prioridade: c.prioridade, responsavelId: c.responsavel_id,
        acaoRecomendada: getProximaAcaoContato(c),
        linkedin: c.linkedin,
      });
    }

    for (const t of tarefas) {
      const dataPrevista = t.data_vencimento;
      const vencida = !!dataPrevista && apenasData(dataPrevista) < hojeISO();
      const hoje = !!dataPrevista && apenasData(dataPrevista) === hojeISO();
      lista.push({
        id: `tarefa:${t.id}`, origem: "tarefa", categoria: "tarefa_comercial",
        titulo: t.titulo,
        contatoId: t.contato_id, contatoNome: null,
        empresaId: t.empresa_id, empresaNome: t.empresa_id ? empresaMap[t.empresa_id] ?? null : null,
        cargo: null, statusAtual: t.status, dataPrevista,
        vencida, hoje,
        diasAtraso: vencida && dataPrevista ? diasDeAtraso(dataPrevista) : null,
        prioridade: t.prioridade, responsavelId: t.responsavel_id,
        acaoRecomendada: t.tipo ? `${t.tipo}: ${t.titulo}` : t.titulo,
        linkedin: null,
      });
    }

    for (const o of oportunidades) {
      const categoria: CategoriaGeral = ETAPAS_REUNIAO.includes(o.etapa) ? "reuniao" : "proposta_negociacao";
      const dataPrevista = o.data_prevista_fechamento;
      const vencida = !!dataPrevista && apenasData(dataPrevista) < hojeISO();
      const hoje = !!dataPrevista && apenasData(dataPrevista) === hojeISO();
      lista.push({
        id: `oportunidade:${o.id}`, origem: "oportunidade", categoria,
        titulo: o.nome,
        contatoId: o.contato_id, contatoNome: null,
        empresaId: o.empresa_id, empresaNome: o.empresa_id ? empresaMap[o.empresa_id] ?? null : null,
        cargo: null, statusAtual: o.etapa, dataPrevista,
        vencida, hoje,
        diasAtraso: vencida && dataPrevista ? diasDeAtraso(dataPrevista) : null,
        prioridade: null, responsavelId: o.responsavel_id,
        acaoRecomendada: o.proxima_acao || (categoria === "reuniao" ? "Confirmar/realizar reunião agendada." : "Avançar proposta/negociação."),
        linkedin: null,
      });
    }

    return lista.sort(compararAtividades);
  }, [contatos, tarefas, oportunidades, empresaMap]);

  const filtradas = useMemo(() => todasAtividades.filter((a) => {
    if (filtro === "todas") return true;
    if (filtro === "vencidas") return a.vencida;
    return a.categoria === filtro;
  }), [todasAtividades, filtro]);

  const totalHoje = todasAtividades.filter((a) => a.hoje).length;
  const totalVencidas = todasAtividades.filter((a) => a.vencida).length;

  const contatoMensagem = useMemo(() => new Map(
    contatos.map((c) => [c.id, gerarMensagensSugeridasContato({
      nome: c.nome, idioma: c.idioma, pais: c.pais,
      empresa: c.empresa_id ? empresaMap[c.empresa_id] : null, observacoes: c.observacoes, cargo: c.cargo,
    })]),
  ), [contatos, empresaMap]);

  const concluirTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("tarefas").update({ status: "Concluída", concluida_em: new Date().toISOString() }).eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["atividades"] });
      qc.invalidateQueries({ queryKey: ["tarefas"] });
      qc.invalidateQueries({ queryKey: ["dashboard"] });
      toast.success("Tarefa concluída");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <PageShell>
      <PageHeader
        title="Atividades comerciais"
        description={
          isLoading
            ? "Carregando atividades…"
            : isError
              ? "Erro ao carregar atividades — tente atualizar a página."
              : `${todasAtividades.length} atividades · ${totalHoje} hoje · ${totalVencidas} vencidas`
        }
      />

      <Tabs value={filtro} onValueChange={(v) => setFiltro(v as FiltroAtividade)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          {FILTROS.map((f) => <TabsTrigger key={f.key} value={f.key}>{f.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tipo de atividade</TableHead>
              <TableHead>Contato / Empresa</TableHead>
              <TableHead>Cargo</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Data prevista</TableHead>
              <TableHead>Prioridade</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Ação recomendada</TableHead>
              <TableHead className="w-28"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={9} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {isError && <TableRow><TableCell colSpan={9} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
            {!isLoading && !isError && filtradas.length === 0 && (
              <TableRow><TableCell colSpan={9}>
                <EmptyState
                  icon={CheckCircle2}
                  title="Nenhuma atividade pendente."
                  description="Você está em dia com as ações comerciais."
                />
              </TableCell></TableRow>
            )}
            {filtradas.map((a) => {
              const mensagens = a.contatoId ? contatoMensagem.get(a.contatoId) : undefined;
              const copiarRelevante = a.categoria === "enviar_convite" ? { label: "Copiar mensagem de conexão", texto: mensagens?.mensagemConexao }
                : a.categoria === "enviar_primeira_mensagem" ? { label: "Copiar primeira mensagem", texto: mensagens?.mensagemPrimeiroContato }
                : null;
              return (
                <TableRow key={a.id}>
                  <TableCell className="text-sm font-medium">{a.titulo}</TableCell>
                  <TableCell className="text-sm">
                    {a.contatoId
                      ? <Link to="/contatos/$id" params={{ id: a.contatoId }} className="hover:underline hover:text-accent font-medium">{a.contatoNome ?? "Abrir contato"}</Link>
                      : <span className="font-medium">{a.titulo}</span>}
                    <div className="text-xs text-muted-foreground">
                      {a.empresaId && a.empresaNome
                        ? <Link to="/empresas/$id" params={{ id: a.empresaId }} className="hover:underline hover:text-accent">{a.empresaNome}</Link>
                        : "—"}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{a.cargo ?? "—"}</TableCell>
                  <TableCell className="text-sm">{a.statusAtual}</TableCell>
                  <TableCell className="text-sm">
                    <div className={a.vencida ? "text-destructive font-medium" : ""}>{a.dataPrevista ? formatDateBR(a.dataPrevista) : "—"}</div>
                    <ActivityBadge vencido={a.vencida} hoje={a.hoje} dias={a.diasAtraso ?? undefined} />
                  </TableCell>
                  <TableCell>{a.prioridade ? <PriorityBadge value={a.prioridade} /> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                  <TableCell className="text-sm">{respMap[a.responsavelId ?? ""] ?? "—"}</TableCell>
                  <TableCell className="text-sm max-w-[220px]" title={a.acaoRecomendada}>{a.acaoRecomendada}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      {a.linkedin && (
                        <Button size="icon" variant="ghost" asChild title="Abrir LinkedIn">
                          <a href={a.linkedin} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" /></a>
                        </Button>
                      )}
                      {copiarRelevante?.texto && (
                        <Button size="icon" variant="ghost" title={copiarRelevante.label} onClick={() => copiarTexto(copiarRelevante.texto!, copiarRelevante.label)}>
                          <Copy className="h-4 w-4" />
                        </Button>
                      )}
                      {a.origem === "tarefa" && (
                        <Button size="icon" variant="ghost" title="Concluir tarefa" onClick={() => concluirTarefaMut.mutate(a.id.replace("tarefa:", ""))}>
                          <Check className="h-4 w-4 text-success" />
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </Card>
    </PageShell>
  );
}
