import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { toast } from "sonner";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { ETAPAS_FUNIL, PRIORIDADE_EMPRESA } from "@/lib/crm/constants";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import {
  normalizarEtapaOportunidade, isEtapaOficial, removerFlagClienteOportunidade,
  agruparOportunidadesPorEtapa, calcularTotaisPipeline,
  isOportunidadeAtiva, validarPrazoOportunidade,
} from "@/lib/crm/oportunidades";
import { isPerdaMotivosValido, MOTIVOS_PERDA, MOTIVO_PERDA_LABEL } from "@/lib/crm/situacao";
import { hojeISO } from "@/lib/crm/atividades";
import {
  protegerPatchPerdaMotivos, protegerPatchPrazoOportunidades, PRAZO_OPORTUNIDADES_DISPONIVEL,
} from "@/lib/crm/schemaFlags";
import { ContatoCombobox } from "@/components/ContatoCombobox";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFilterChip } from "@/components/FilterableColumnHeader";
import { PriorityBadge } from "@/components/StatusBadge";

export const Route = createFileRoute("/oportunidades")({
  component: OpsPage,
  validateSearch: (search: Record<string, unknown>): { view?: string } => ({
    view: typeof search.view === "string" ? search.view : undefined,
  }),
});

type Op = {
  id: string; nome: string; empresa_id: string | null; contato_id: string | null;
  etapa: string; valor_estimado: number | null; probabilidade: number | null;
  data_abertura: string; data_prevista_fechamento: string | null;
  proxima_acao: string | null; observacoes: string | null;
  responsavel_id: string | null;
  motivo_perda?: string | null;
  perda_motivos?: string[] | null;
  /** Data operacional do próximo acompanhamento e prioridade — migration 20260713110000
   * aplicada em 2026-07-14. Guardados por PRAZO_OPORTUNIDADES_DISPONIVEL mesmo assim (defensivo). */
  proximo_followup?: string | null;
  prioridade?: string | null;
  /** true quando a etapa vinda do banco não era oficial e foi normalizada só para exibição (não gravado). */
  etapaFoiNormalizada?: boolean;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

const EMPTY: Partial<Op> = {
  nome: "", etapa: "Interesse confirmado", probabilidade: 20,
  // hojeISO() — nunca new Date().toISOString().slice(0,10): essa conversão
  // passa pelo dia em UTC, adiantando a data perto da meia-noite em fuso
  // negativo (Brasil, UTC-3). Achado da auditoria de 2026-08-13, mesma classe
  // do bug já corrigido em data_ultima_interacao.
  data_abertura: hojeISO(),
  // "Média" por padrão (mesmo default da coluna no banco) — removido pelo
  // protegerPatchPrazoOportunidades enquanto a flag for false, sem efeito.
  prioridade: "Média",
};

function OpsPage() {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const viewAbertas = search.view === "abertas";
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Op> | null>(null);
  const [toDelete, setToDelete] = useState<Op | null>(null);
  const [fResp, setFResp] = useState("all");
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftResp, setDraftResp] = useState(fResp);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dragOverEtapa, setDragOverEtapa] = useState<string | null>(null);
  const [perdaPendente, setPerdaPendente] = useState<string | null>(null);

  const { data: ops = [], isLoading, isError, isRefetching, refetch } = useQuery({
    queryKey: ["oportunidades"],
    queryFn: async () => {
      // fetchAllRows (não select() direto): sem paginação, o PostgREST corta a
      // resposta no limite padrão de página (1000 linhas) — único ponto do app
      // que ainda buscava uma tabela inteira sem essa proteção (achado da
      // auditoria de performance; mesmo padrão já usado por contatos/negócios).
      // Colunas explícitas (todas usadas no Kanban/diálogo) em vez de "*".
      const data = await fetchAllRows<Op>(
        "oportunidades",
        "id,nome,empresa_id,contato_id,etapa,valor_estimado,probabilidade,data_abertura,data_prevista_fechamento,proxima_acao,observacoes,responsavel_id,motivo_perda,perda_motivos,proximo_followup,prioridade",
        (q) => q.order("data_abertura", { ascending: false }),
      );
      // Normaliza a etapa na leitura (nunca grava no banco aqui) — protege o Kanban
      // contra qualquer valor fora de ETAPAS_FUNIL (dado antigo, edição manual direta
      // no banco, etc.), garantindo que nenhuma oportunidade fique invisível.
      return data.map((o) => (
        isEtapaOficial(o.etapa) ? o : { ...o, etapa: normalizarEtapaOportunidade(o.etapa), etapaFoiNormalizada: true }
      ));
    },
  });
  const totalEtapasNormalizadas = useMemo(
    () => ops.filter((o) => o.etapaFoiNormalizada).length,
    [ops],
  );
  const { data: empresas = [] } = useQuery({
    // Chave compartilhada com Contatos/Negócios/Tarefas/Interações — mesmo select
    // (id+nome). Era "empresas-min2" (chave duplicada, mesmo formato) até esta correção.
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    // "id,nome" — mesmo select das demais páginas que compartilham a chave
    // ["responsaveis"] (achado da auditoria de performance: 3 shapes de select
    // diferentes sob a mesma chave; "ativo" nunca era lido aqui).
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const eMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const rMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const opsFiltradas = useMemo(() => {
    let base = fResp === "all" ? ops : ops.filter((o) => o.responsavel_id === fResp);
    // "Oportunidades abertas" (vindo do card do Dashboard) exclui os desfechos finais —
    // ver Parte 7 do pedido, rota /oportunidades?view=abertas.
    if (viewAbertas) base = base.filter((o) => isOportunidadeAtiva(o.etapa));
    return base;
  }, [ops, fResp, viewAbertas]);

  const etapasExibidas = viewAbertas ? ETAPAS_FUNIL.filter((e) => isOportunidadeAtiva(e)) : ETAPAS_FUNIL;

  // Agrupamento e totais memoizados — antes, cada coluna do Kanban refazia seu
  // próprio .filter()/.reduce() sobre opsFiltradas a CADA render (11 passes pela
  // lista completa), inclusive durante onDragOver (que dispara setDragOverEtapa
  // várias vezes por segundo enquanto o usuário arrasta um card). Lógica pura
  // (testável) em agruparOportunidadesPorEtapa/calcularTotaisPipeline
  // (oportunidades.ts) — aqui só a memoização.
  const opsPorEtapa = useMemo(() => agruparOportunidadesPorEtapa(opsFiltradas), [opsFiltradas]);
  const { totalPipeline, ganho } = useMemo(() => calcularTotaisPipeline(opsFiltradas), [opsFiltradas]);

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Op>) => {
      if (!p.nome?.trim()) throw new Error("Nome da oportunidade é obrigatório");
      // Mesma defesa em profundidade já usada para a validação de prazo logo
      // abaixo (e para "Perdida" em negocios/index.tsx) — antes só existia no
      // handler onSubmit do diálogo (revisão funcional/visual desta tarefa,
      // F-G): uma futura chamada de saveMut.mutate() fora desse handler não
      // teria nenhuma garantia de que uma oportunidade "Perdido" sempre tem
      // motivo. A checagem no diálogo foi removida — única fonte agora.
      if (p.etapa === "Perdido" && !isPerdaMotivosValido(p.perda_motivos)) {
        throw new Error("Selecione ao menos um motivo da perda antes de salvar.");
      }
      // Validação de prazo só roda quando a migration está aplicada — antes disso
      // os campos nem existem no formulário/banco, não faz sentido exigi-los.
      if (PRAZO_OPORTUNIDADES_DISPONIVEL) {
        const erroPrazo = validarPrazoOportunidade({
          etapa: p.etapa ?? "", proxima_acao: p.proxima_acao,
          proximo_followup: p.proximo_followup, prioridade: p.prioridade,
        });
        if (erroPrazo) throw new Error(erroPrazo);
      }
      // Mesmo padrão de negocios/index.tsx (achado da mesma auditoria global) —
      // string vazia digitada e apagada vira null, nunca "" persistido.
      const opFields = protegerPatchPrazoOportunidades(protegerPatchPerdaMotivos({
        ...removerFlagClienteOportunidade(p),
        proxima_acao: p.proxima_acao || null,
        observacoes: p.observacoes || null,
      }));
      if (p.id) {
        const { error } = await supabase.from("oportunidades").update(opFields as never).eq("id", p.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("oportunidades").insert(opFields as never);
        if (error) throw error;
      }
    },
    // Também invalida ["oportunidades-por-empresa"] (prefixo, sem id) — usado pela
    // página de detalhe de Empresas, que ficava desatualizada após salvar aqui
    // (achado da auditoria de publicação). ["atividades","oportunidades"]: salvar
    // aqui pode mudar proxima_acao/proximo_followup/prioridade/etapa, que afetam
    // a central de Atividades — chave estreitada para não refazer contatos/tarefas/
    // negócios sem necessidade (achado da auditoria de performance).
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oportunidades"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "oportunidades"] });
      qc.invalidateQueries({ queryKey: ["oportunidades-por-empresa"] });
      qc.invalidateQueries({ queryKey: ["atividades", "oportunidades"] });
      toast.success("Oportunidade salva"); setOpenDlg(false); setEditing(null);
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a oportunidade.")),
  });
  const delMut = useMutation({
    mutationFn: async (id: string) => { const { error } = await supabase.from("oportunidades").delete().eq("id", id); if (error) throw error; },
    // Excluir uma oportunidade também muda a contagem de "Oportunidades abertas" do
    // Dashboard (achado desta auditoria — faltava aqui, igual ao moveMut abaixo).
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["oportunidades"] });
      qc.invalidateQueries({ queryKey: ["dashboard", "oportunidades"] });
      qc.invalidateQueries({ queryKey: ["oportunidades-por-empresa"] });
      qc.invalidateQueries({ queryKey: ["atividades", "oportunidades"] });
      toast.success("Oportunidade removida");
    },
    // Sem onError, uma exclusão que falhasse (rede, RLS) ficava muda: o diálogo
    // já fecha no mesmo clique (setToDelete(null)), então nenhum feedback
    // chegava ao usuário (achado do check-up pós-segurança).
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a oportunidade.")),
  });
  const moveMut = useMutation({
    mutationFn: async ({ id, etapa, motivo_perda, perda_motivos }: {
      id: string; etapa: string; motivo_perda?: string | null; perda_motivos?: string[];
    }) => {
      const { error } = await supabase.from("oportunidades").update(protegerPatchPerdaMotivos({
        etapa,
        ...(motivo_perda !== undefined ? { motivo_perda } : {}),
        ...(perda_motivos !== undefined ? { perda_motivos } : {}),
      })).eq("id", id);
      if (error) throw error;
    },
    // Mover uma oportunidade de coluna (drag-and-drop) muda "etapa", que é exatamente o
    // campo que decide se ela conta como "Oportunidades abertas" no Dashboard. Em vez de
    // invalidar ["oportunidades"] (rebaixaria a tabela inteira via fetchAllRows a cada
    // arraste — achado da auditoria de performance), atualiza a linha direto no cache;
    // o Kanban já reflete a nova etapa sem round-trip extra.
    onSuccess: (_data, { id, etapa, motivo_perda, perda_motivos }) => {
      qc.setQueryData<Op[]>(["oportunidades"], (old) => old?.map((o) => (o.id === id ? {
        ...o, etapa, etapaFoiNormalizada: false,
        ...(motivo_perda !== undefined ? { motivo_perda } : {}),
        ...(perda_motivos !== undefined ? { perda_motivos } : {}),
      } : o)));
      qc.invalidateQueries({ queryKey: ["dashboard", "oportunidades"] });
      qc.invalidateQueries({ queryKey: ["atividades", "oportunidades"] });
      qc.invalidateQueries({ queryKey: ["oportunidades-por-empresa"] });
    },
    // Sem onError, um arraste que falhasse (rede, RLS) ficava mudo: nenhum
    // toast, e como o cache só é atualizado dentro de onSuccess, o card no
    // Kanban podia parecer "movido" na interação mas nunca persistir — só se
    // revelava depois de um refresh (achado desta auditoria).
    onError: (e: Error) => {
      toast.error(mensagemErroAmigavel(e, "Não foi possível mover a oportunidade."));
      qc.invalidateQueries({ queryKey: ["oportunidades"] });
    },
  });

  const fmt = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });

  function moverEtapa(id: string, etapa: string) {
    if (etapa === "Perdido") { setPerdaPendente(id); return; }
    moveMut.mutate({ id, etapa });
  }

  return (
    <PageShell>
      <PageHeader title={viewAbertas ? "Oportunidades abertas" : "Oportunidades"} description={
        isLoading
          ? "Carregando oportunidades…"
          : isError
            ? "Erro ao carregar oportunidades — tente atualizar a página."
            : viewAbertas
              ? `Oportunidades comerciais em andamento · ${opsFiltradas.length} exibidas`
              : `${opsFiltradas.length} oportunidades · Pipeline: ${fmt(totalPipeline)} · Ganho: ${fmt(ganho)}`
      }
        actions={
          <>
            {/* Aberta a partir do card do Dashboard — "abertas" é a razão da página existir
                aqui, não um filtro que o usuário aplicou, por isso o botão volta ao Dashboard
                em vez de "Limpar filtro" (Rodada 5, Parte 7 do pedido). */}
            {viewAbertas && <VoltarDashboardButton />}
            <Dialog open={openDlg} onOpenChange={(o) => { setOpenDlg(o); if (!o) setEditing(null); }}>
              <DialogTrigger asChild>
                <Button onClick={() => setEditing({ ...EMPTY })}><Plus className="h-4 w-4 mr-1" />Nova oportunidade</Button>
              </DialogTrigger>
              <OpDialog
                value={editing}
                onChange={setEditing}
                empresas={empresas}
                responsaveis={responsaveis}
                onSubmit={() => editing && saveMut.mutate(editing)}
                saving={saveMut.isPending}
              />
            </Dialog>
          </>
        } />

      {/* Responsável não tem equivalente em coluna do Kanban — fica em um botão
          compacto, sem ocupar uma faixa inteira acima do Kanban (auditoria de
          interface executiva). */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) setDraftResp(fResp);
            setOptFiltersOpen(o);
          }}
          activeCount={fResp !== "all" ? 1 : 0}
          onApply={() => setFResp(draftResp)}
          onClear={() => setFResp("all")}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-resp-oportunidade">Responsável</Label>
            <Select value={draftResp} onValueChange={setDraftResp}>
              <SelectTrigger id="opt-filtro-resp-oportunidade"><SelectValue placeholder="Responsável" /></SelectTrigger>
              <SelectContent><SelectItem value="all">Todos responsáveis</SelectItem>{responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}</SelectContent>
            </Select>
          </div>
        </OptionalFilters>
        {fResp !== "all" && (
          <ActiveFilterChip
            label={`Responsável: ${responsaveis.find((r) => r.id === fResp)?.nome ?? "—"}`}
            onRemove={() => setFResp("all")}
          />
        )}
      </div>

      {totalEtapasNormalizadas > 0 && (
        <div className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-warning/15 text-warning-foreground border border-warning/40 mb-3">
          {totalEtapasNormalizadas} oportunidade(s) tinha(m) uma etapa fora da lista oficial (ex.: "Lead identificado") —
          exibida(s) temporariamente em "Interesse confirmado" apenas nesta tela. Abra e salve cada uma para gravar a
          etapa correta no banco.
        </div>
      )}

      {isLoading && <div className="text-center text-muted-foreground py-8">Carregando…</div>}
      {isError && (
        <div className="text-center text-destructive py-8">
          Erro ao carregar oportunidades.{" "}
          <button type="button" disabled={isRefetching} onClick={() => refetch()} className="underline hover:no-underline disabled:opacity-50">
            {isRefetching ? "Tentando…" : "Tentar novamente"}
          </button>
        </div>
      )}
      {!isLoading && !isError && <div className="flex gap-2 overflow-x-auto pb-3 -mx-1 px-1">
        {etapasExibidas.map((etapa) => {
          const items = opsPorEtapa.get(etapa) ?? [];
          const total = items.reduce((s, o) => s + Number(o.valor_estimado ?? 0), 0);
          const tone = etapa === "Ganho" ? "border-success/40" : etapa === "Perdido" ? "border-destructive/40" : "";
          const isDragOver = dragOverEtapa === etapa;
          return (
            <Card
              key={etapa}
              className={`min-w-[240px] w-[240px] shrink-0 ${tone} ${isDragOver ? "ring-2 ring-accent" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setDragOverEtapa((cur) => (cur === etapa ? cur : etapa)); }}
              onDragLeave={() => setDragOverEtapa((cur) => (cur === etapa ? null : cur))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) moverEtapa(dragId, etapa);
                setDragId(null);
                setDragOverEtapa(null);
              }}
            >
              <CardHeader className="pb-2 px-3 pt-3">
                <CardTitle className="text-xs uppercase tracking-wide text-muted-foreground flex justify-between">
                  <span>{etapa}</span>
                  <span>{items.length}</span>
                </CardTitle>
                <div className="text-xs text-muted-foreground">{fmt(total)}</div>
              </CardHeader>
              <CardContent className="space-y-1.5 max-h-[520px] overflow-y-auto overflow-x-hidden px-2 pb-2">
                {items.map((o) => (
                  <div
                    key={o.id}
                    draggable={!moveMut.isPending}
                    onDragStart={() => setDragId(o.id)}
                    onDragEnd={() => setDragId(null)}
                    className={`border rounded-md p-2 bg-card hover:border-accent transition-colors cursor-grab active:cursor-grabbing ${dragId === o.id ? "opacity-40" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="font-medium text-sm truncate" title={o.nome}>{o.nome}</div>
                      {/* Prioridade já existe no dado (select "prioridade" na query, editável
                          no diálogo) mas não aparecia em lugar nenhum do card — só abrindo o
                          diálogo de edição (revisão funcional/visual desta tarefa, F-G).
                          PriorityBadge já usado em Tarefas/Negócios, nenhum componente novo. */}
                      {PRAZO_OPORTUNIDADES_DISPONIVEL && o.prioridade && (
                        <div className="shrink-0"><PriorityBadge value={o.prioridade} /></div>
                      )}
                    </div>
                    <div className="text-xs text-muted-foreground truncate" title={o.empresa_id ? eMap[o.empresa_id] : undefined}>
                      {o.empresa_id && eMap[o.empresa_id]
                        ? <Link to="/empresas/$id" params={{ id: o.empresa_id }} className="hover:underline hover:text-accent" onClick={(e) => e.stopPropagation()}>{eMap[o.empresa_id]}</Link>
                        : "—"}
                    </div>
                    <div className="text-xs mt-1">{o.valor_estimado ? fmt(Number(o.valor_estimado)) : "—"} · {o.probabilidade ?? 0}%</div>
                    <div className="text-xs text-muted-foreground">{rMap[o.responsavel_id ?? ""] ?? "Sem responsável"}</div>
                    {o.proxima_acao && (
                      <div className="text-xs text-accent mt-1 truncate" title={o.proxima_acao}>→ {o.proxima_acao}</div>
                    )}
                    <div className="flex gap-1 mt-2">
                      <Select value={o.etapa} onValueChange={(v) => moverEtapa(o.id, v)} disabled={moveMut.isPending}>
                        <SelectTrigger className="h-7 text-xs min-w-0 flex-1"><SelectValue className="truncate" /></SelectTrigger>
                        <SelectContent>{ETAPAS_FUNIL.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                      </Select>
                      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Editar ${o.nome}`} onClick={() => { setEditing(o); setOpenDlg(true); }}><Pencil className="h-3 w-3" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 shrink-0" aria-label={`Excluir ${o.nome}`} onClick={() => setToDelete(o)}><Trash2 className="h-3 w-3 text-destructive" /></Button>
                    </div>
                  </div>
                ))}
                {items.length === 0 && <div className="text-xs text-muted-foreground/70 text-center py-3">Sem oportunidades</div>}
              </CardContent>
            </Card>
          );
        })}
      </div>}

      <AlertDialog open={!!toDelete} onOpenChange={(o) => { if (!o) setToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover oportunidade?</AlertDialogTitle>
            <AlertDialogDescription>{toDelete ? `"${toDelete.nome}" será removida permanentemente.` : ""}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delMut.isPending}
              onClick={() => { if (toDelete) delMut.mutate(toDelete.id, { onSuccess: () => setToDelete(null) }); }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={moveMut.isPending}
        entidade="oportunidade"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendente) return;
          moveMut.mutate(
            {
              id: perdaPendente,
              etapa: "Perdido",
              perda_motivos: motivos,
              motivo_perda: observacao,
              ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
            },
            { onSuccess: () => setPerdaPendente(null) },
          );
        }}
      />
    </PageShell>
  );
}

function OpDialog({
  value, onChange, empresas, responsaveis, onSubmit, saving,
}: {
  value: Partial<Op> | null; onChange: (v: Partial<Op> | null) => void;
  empresas: Empresa[]; responsaveis: Responsavel[]; onSubmit: () => void; saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Op, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-xl">
      <DialogHeader><DialogTitle>{value.id ? "Editar oportunidade" : "Nova oportunidade"}</DialogTitle></DialogHeader>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><Label htmlFor="oportunidade-nome">Nome *</Label><Input id="oportunidade-nome" value={value.nome ?? ""} onChange={(e) => set("nome", e.target.value)} /></div>
        <div>
          <Label id="oportunidade-empresa-label">Empresa</Label>
          <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
            <SelectTrigger aria-labelledby="oportunidade-empresa-label"><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>{empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div>
          <Label>Contato principal</Label>
          <ContatoCombobox value={value.contato_id} onChange={(c) => set("contato_id", c?.id ?? null)} placeholder="Buscar contato…" ariaLabel="Contato principal" />
        </div>
        <div>
          <Label id="oportunidade-etapa-label">Etapa</Label>
          <Select value={value.etapa ?? ""} onValueChange={(v) => set("etapa", v)}>
            <SelectTrigger aria-labelledby="oportunidade-etapa-label"><SelectValue /></SelectTrigger>
            <SelectContent>{ETAPAS_FUNIL.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div><Label htmlFor="oportunidade-valor">Valor estimado (R$)</Label><Input id="oportunidade-valor" type="number" value={value.valor_estimado ?? ""} onChange={(e) => set("valor_estimado", e.target.value ? Number(e.target.value) : null)} /></div>
        <div><Label htmlFor="oportunidade-probabilidade">Probabilidade %</Label><Input id="oportunidade-probabilidade" type="number" min={0} max={100} value={value.probabilidade ?? ""} onChange={(e) => set("probabilidade", e.target.value ? Number(e.target.value) : null)} /></div>
        <div><Label htmlFor="oportunidade-abertura">Abertura</Label><Input id="oportunidade-abertura" type="date" value={value.data_abertura ?? ""} onChange={(e) => set("data_abertura", e.target.value)} /></div>
        <div>
          <Label htmlFor="oportunidade-previsao-fechamento">Data estimada de fechamento</Label>
          <Input id="oportunidade-previsao-fechamento" type="date" value={value.data_prevista_fechamento ?? ""} onChange={(e) => set("data_prevista_fechamento", e.target.value || null)} />
          <p className="text-xs text-muted-foreground mt-1">A data estimada de fechamento representa a previsão comercial de conclusão.</p>
        </div>
        <div>
          <Label id="oportunidade-responsavel-label">Responsável comercial</Label>
          <Select value={value.responsavel_id ?? "none"} onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}>
            <SelectTrigger aria-labelledby="oportunidade-responsavel-label"><SelectValue placeholder="Selecionar" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Sem responsável</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="col-span-2"><Label htmlFor="oportunidade-proxima-acao">Próxima ação</Label><Input id="oportunidade-proxima-acao" value={value.proxima_acao ?? ""} onChange={(e) => set("proxima_acao", e.target.value)} /></div>
        {/* Data da próxima ação/Prioridade — migration 20260713110000 aplicada em
            2026-07-14. Guardados por PRAZO_OPORTUNIDADES_DISPONIVEL mesmo assim
            (defensivo): se a flag algum dia voltar a `false`, os campos ficam
            ocultos de novo sem nenhuma outra alteração de código. */}
        {PRAZO_OPORTUNIDADES_DISPONIVEL && (
          <>
            <div>
              <Label htmlFor="oportunidade-proximo-followup">Data da próxima ação</Label>
              <Input id="oportunidade-proximo-followup" type="date" value={value.proximo_followup ?? ""} onChange={(e) => set("proximo_followup", e.target.value || null)} />
              <p className="text-xs text-muted-foreground mt-1">A data da próxima ação define quando esta oportunidade aparecerá em Atividades de hoje ou Atividades atrasadas.</p>
            </div>
            <div>
              <Label id="oportunidade-prioridade-label">Prioridade</Label>
              <Select value={value.prioridade ?? "Média"} onValueChange={(v) => set("prioridade", v)}>
                <SelectTrigger aria-labelledby="oportunidade-prioridade-label"><SelectValue /></SelectTrigger>
                <SelectContent>{PRIORIDADE_EMPRESA.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </>
        )}
        <div className="col-span-2"><Label htmlFor="oportunidade-observacoes">Observações</Label><Textarea id="oportunidade-observacoes" rows={2} value={value.observacoes ?? ""} onChange={(e) => set("observacoes", e.target.value)} /></div>
        {value.etapa === "Perdido" && (
          <div className="col-span-2 space-y-2">
            <div>
              <Label id="oportunidade-motivo-perda-label">Motivo da perda *</Label>
              <div role="group" aria-labelledby="oportunidade-motivo-perda-label" className="space-y-1.5 mt-1">
                {MOTIVOS_PERDA.map((m) => {
                  const marcados = value.perda_motivos ?? [];
                  return (
                    <label key={m} className="flex items-center gap-2 text-sm cursor-pointer">
                      <Checkbox
                        checked={marcados.includes(m)}
                        onCheckedChange={() =>
                          set("perda_motivos", marcados.includes(m) ? marcados.filter((x) => x !== m) : [...marcados, m])
                        }
                      />
                      {MOTIVO_PERDA_LABEL[m]}
                    </label>
                  );
                })}
              </div>
            </div>
            <div>
              <Label htmlFor="oportunidade-motivo-perda-obs">Observação (opcional)</Label>
              <Textarea id="oportunidade-motivo-perda-obs" rows={2} value={value.motivo_perda ?? ""} onChange={(e) => set("motivo_perda", e.target.value)} />
            </div>
          </div>
        )}
      </div>
      <DialogFooter><Button onClick={onSubmit} disabled={saving}>{saving ? "Salvando…" : "Salvar"}</Button></DialogFooter>
    </DialogContent>
  );
}
