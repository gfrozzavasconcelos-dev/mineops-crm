import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { invalidarCacheContatos, invalidarCacheInteracoes } from "@/lib/crm/cacheKeys";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ListPagination } from "@/components/ListPagination";
import { DataTableShell, DataTableScrollArea } from "@/components/DataTableShell";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { Plus, MessageSquareText } from "lucide-react";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { CANAIS, resultadosParaTipo } from "@/lib/crm/constants";
import {
  rotuloTipoInteracao as rotulo,
  getOpcoesTipoInteracaoComLegado,
} from "@/lib/crm/modeloComercial";
import { TIPOS_EVENTO_EXECUCAO_CADENCIA } from "@/lib/crm/execucaoCadencia";
import {
  temMarcaDataManual,
  resumoSemMarcaDataManual,
  prepararRegistroInteracao,
  normalizarParaData,
  agoraParaDatetimeLocal,
} from "@/lib/crm/registrarInteracao";
import { useResponsavelAtual } from "@/hooks/useRegistrarInteracao";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { Badge } from "@/components/ui/badge";
import {
  formatDateBR,
  sanitizeSearchText,
  escapeIlike,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { ContatoCombobox } from "@/components/ContatoCombobox";
import { FormSection, FormSectionDivider } from "@/components/FormSection";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFilterChip } from "@/components/FilterableColumnHeader";

export const Route = createFileRoute("/interacoes")({
  component: InteracoesPage,
  // Suporta o raio ("Registrar interação") de /contatos/$id, /empresas/$id e do
  // Dashboard: chega em /interacoes?novo=1&contatoId=... e a própria página abre
  // "Nova interação" já com o contato pré-selecionado — nunca um formulário
  // paralelo, sempre este mesmo diálogo oficial.
  validateSearch: (search: Record<string, unknown>): { novo?: string; contatoId?: string } => ({
    novo: typeof search.novo === "string" ? search.novo : undefined,
    contatoId: typeof search.contatoId === "string" ? search.contatoId : undefined,
  }),
});

const PAGE_SIZE = 20;

type Interacao = {
  id: string;
  contato_id: string | null;
  empresa_id: string | null;
  data: string;
  canal: string | null;
  tipo: string | null;
  resumo: string | null;
  resultado: string | null;
  proxima_acao: string | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
  /** Embed via FK interacoes.contato_id -> contatos.id — evita carregar a base inteira
   * de contatos só para exibir/buscar o nome na listagem (Rodada 4, Parte 1). */
  contato: { id: string; nome: string; linkedin: string | null; fonte: string | null } | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

// Sem Tipo padrão de propósito (reformulação de 2026-08-13): Tipo passou a
// representar exclusivamente "o que aconteceu comercialmente" — um valor
// pré-selecionado seria adivinhar isso por quem ainda nem abriu o formulário.
//
// "Agora" via agoraParaDatetimeLocal() — NUNCA new Date().toISOString(): o
// input é datetime-local (texto local, sem fuso) e toISOString() devolve o
// instante em UTC, adiantando o relógio (e, perto da meia-noite, o DIA) em
// qualquer fuso negativo — Brasil (UTC-3) sempre adiantava 3h (bug real
// encontrado em 2026-08-13, corrigido nesta tarefa).
const EMPTY: Partial<Interacao> = { data: agoraParaDatetimeLocal(), canal: "LinkedIn" };

function InteracoesPage() {
  const qc = useQueryClient();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { responsavelAtual, responsaveis } = useResponsavelAtual();
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Interacao> | null>(null);
  const [toDelete, setToDelete] = useState<Interacao | null>(null);
  // Digitação isolada em <DebouncedSearchInput> (nunca aqui, para não
  // re-renderizar a tabela inteira a cada tecla — achado da auditoria de
  // performance). `buscaDebounced` é o valor já confirmado.
  const [buscaDebounced, setBuscaDebounced] = useState("");
  const [fCanal, setFCanal] = useState("all");
  const [fResp, setFResp] = useState("all");
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Rascunho do painel "Filtros adicionais" — só grava em fCanal/fResp ao Aplicar.
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftCanal, setDraftCanal] = useState(fCanal);
  const [draftResp, setDraftResp] = useState(fResp);

  useEffect(() => {
    setPage(1);
  }, [buscaDebounced, fCanal, fResp]);

  // useEmpresasMin (auditoria de métricas, 2026-09-02): fonte única de
  // ["empresas-min"] — antes desta correção era "empresas-min2" (chave
  // duplicada), depois virou uma cópia própria da mesma queryFn; agora é a
  // implementação compartilhada por todos os consumidores. Ver useEmpresasMin.ts.
  const { data: empresas = [] } = useEmpresasMin();
  // `responsaveis` agora vem de useResponsavelAtual() (acima) — que já consulta
  // ["responsaveis", "email-ativo"] (chave composta, para não colidir com as
  // ~14 telas que usam ["responsaveis"] com select "id,nome" — comentário
  // corrigido nesta auditoria, citava a chave simples por engano). Ter uma
  // segunda query PRÓPRIA
  // aqui com select mais estreito ("id,nome") sob a MESMA chave seria a exata
  // colisão que a auditoria de performance já apontou (3 shapes divergentes
  // competindo pelo mesmo cache) — agora que esta página também precisa do
  // responsável do usuário logado (para o raio), a fonte tem de ser uma só.
  // Só id+nome, para resolver a busca por nome de contato num filtro server-side
  // (contato_id.in.(...)) — mesma técnica já usada para empresaIdsDaBusca em
  // contatos/index.tsx. Nunca usado para exibir linhas (isso continua vindo do
  // embed `contato:contatos(...)` na query paginada abaixo).
  const { data: contatosNomes = [] } = useQuery({
    queryKey: ["contatos-min-nome"],
    // fetchAllRows (não select() direto): sem paginação, o PostgREST corta a
    // resposta no limite padrão de página (1000 linhas) — com a base de
    // contatos já acima disso (achado de performance/correção desta tarefa),
    // a busca por nome nesta tela ficava silenciosamente incompleta para
    // contatos fora das primeiras ~1000 linhas retornadas.
    queryFn: () => fetchAllRows<{ id: string; nome: string }>("contatos", "id,nome"),
    // staleTime maior que o padrão global (30s): só resolve nome→id para a busca
    // textual, nome de contato muda raramente durante uma sessão de trabalho —
    // reduz o refetch repetido de ~2.900 linhas ao navegar de volta para esta
    // página várias vezes ao longo do dia (achado da auditoria de performance).
    staleTime: 5 * 60 * 1000,
    // `enabled` (achado de performance): só usado para resolver nome->id da
    // busca textual (nunca para exibir linhas, ver comentário acima) — antes
    // disparava incondicionalmente ao abrir a tela, pagando o custo da tabela
    // inteira mesmo quando o usuário só filtra por canal/responsável e nunca
    // digita nada. `staleTime` acima continua garantindo que, uma vez
    // buscado, uma 2ª busca na mesma sessão não paga o custo de novo.
    enabled: buscaDebounced.trim().length > 0,
  });
  const empMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  // Dados do contato pré-selecionado pelo raio ("Registrar interação"), só
  // para pré-preencher Empresa/Responsável do contato — nunca para bloquear a
  // abertura do formulário (ver useEffect abaixo).
  const { data: contatoPreSelecionado } = useQuery({
    queryKey: ["contato-prefill-interacao", search.contatoId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,empresa_id,responsavel_id")
        .eq("id", search.contatoId as string)
        .maybeSingle();
      if (error) throw error;
      return data as {
        id: string;
        nome: string;
        empresa_id: string | null;
        responsavel_id: string | null;
      } | null;
    },
    enabled: !!search.contatoId && search.novo === "1",
  });

  // Abre "Nova interação" automaticamente ao chegar via raio, com o contato já
  // selecionado. Responsável: prioridade para QUEM está registrando agora
  // (responsavelAtual); só cai para o responsável do contato quando o usuário
  // logado não tem correspondência em `responsaveis` — nunca bloqueia a
  // abertura do formulário por causa disso (a validação de responsável só
  // acontece ao SALVAR, em saveMut, com mensagem clara).
  useEffect(() => {
    if (search.novo !== "1") return;
    if (search.contatoId && contatoPreSelecionado === undefined) return; // aguarda o contato carregar
    setEditing({
      ...EMPTY,
      contato_id: search.contatoId ?? null,
      empresa_id: contatoPreSelecionado?.empresa_id ?? null,
      responsavel_id: responsavelAtual?.id ?? contatoPreSelecionado?.responsavel_id ?? null,
    });
    setOpenDlg(true);
    // Limpa a URL — evita reabrir o diálogo num refresh/voltar e mantém o link
    // do raio "consumível" uma única vez, como qualquer outra navegação.
    navigate({
      search: (prev) => ({ ...prev, novo: undefined, contatoId: undefined }),
      replace: true,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search.novo, search.contatoId, contatoPreSelecionado, responsavelAtual]);

  const buscaSan = useMemo(() => sanitizeSearchText(buscaDebounced), [buscaDebounced]);
  const empresaIdsDaBusca = useMemo(() => {
    if (!buscaSan) return [];
    const q = buscaSan.toLowerCase();
    return empresas.filter((e) => e.nome.toLowerCase().includes(q)).map((e) => e.id);
  }, [buscaSan, empresas]);
  const contatoIdsDaBusca = useMemo(() => {
    if (!buscaSan) return [];
    const q = buscaSan.toLowerCase();
    return contatosNomes.filter((c) => c.nome.toLowerCase().includes(q)).map((c) => c.id);
  }, [buscaSan, contatosNomes]);

  // Eventos técnicos de execução de cadência (execucaoCadencia.ts,
  // 2026-08-25) NUNCA aparecem nesta página — esta é a tela de GESTÃO manual
  // de interações (editar/excluir/exportar em lote), e essas linhas são
  // bookkeeping automático, não um registro humano; excluí-las daqui evita
  // inflar "N interações" com verificações/reagendamentos e evita que um
  // clique de exclusão em massa apague o histórico de execução de cadência
  // (que continua visível, só leitura, em contatos/$id.tsx).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function excluirEventosTecnicos(q: any) {
    return q.not("tipo", "in", `(${TIPOS_EVENTO_EXECUCAO_CADENCIA.join(",")})`);
  }

  // Nenhum filtro ativo => a contagem filtrada JÁ é o total geral.
  const semFiltrosAtivos = fCanal === "all" && fResp === "all" && !buscaSan;

  // Total geral (sem filtro) — só para o texto "N interações" do cabeçalho.
  //
  // `enabled` (auditoria de fechamento, 2026-09-05): sem filtro ativo, esta
  // contagem e a contagem FILTRADA abaixo produzem exatamente o mesmo número —
  // eram 2 requisições HEAD idênticas em toda abertura de /interações. /empresas
  // (`empresas-total-count`) e /negócios (`negocios-total-count`) já usavam
  // exatamente este `enabled`; /interações era a única das três sem ele.
  const { data: totalInteracoesCount = 0 } = useQuery({
    queryKey: ["interacoes-total-count"],
    enabled: !semFiltrosAtivos,
    queryFn: async () => {
      const { count, error } = await excluirEventosTecnicos(
        supabase.from("interacoes").select("id", { count: "exact", head: true }),
      );
      if (error) throw error;
      return count ?? 0;
    },
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function aplicarFiltrosInteracoes(q: any) {
    q = excluirEventosTecnicos(q);
    if (fCanal !== "all") q = q.eq("canal", fCanal);
    if (fResp !== "all") q = q.eq("responsavel_id", fResp);
    if (buscaSan) {
      const pattern = `%${escapeIlike(buscaSan)}%`;
      const orParts = [`resumo.ilike.${pattern}`, `tipo.ilike.${pattern}`];
      if (empresaIdsDaBusca.length > 0)
        orParts.push(`empresa_id.in.(${empresaIdsDaBusca.join(",")})`);
      if (contatoIdsDaBusca.length > 0)
        orParts.push(`contato_id.in.(${contatoIdsDaBusca.join(",")})`);
      q = q.or(orParts.join(","));
    }
    return q;
  }

  const filtrosSemPagina = { buscaSan, fCanal, fResp, empresaIdsDaBusca, contatoIdsDaBusca };

  // Total FILTRADO separado da busca de linhas — recalcula só quando os filtros
  // mudam, nunca ao virar de página (achado da auditoria de performance).
  const { data: total = 0, isLoading: totalLoading } = useQuery({
    queryKey: ["interacoes", "total", filtrosSemPagina],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      const q = aplicarFiltrosInteracoes(
        supabase
          .from("interacoes")
          .select("id", { count: "exact", head: true })
          .abortSignal(signal),
      );
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const queryFiltros = { page, ...filtrosSemPagina };

  const {
    data: paged = [],
    isLoading: rowsLoading,
    isError,
    isRefetching,
    refetch,
  } = useQuery({
    queryKey: ["interacoes", "page", queryFiltros],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      // Embed do contato vinculado (só id+nome+linkedin) via FK — nunca carrega a
      // base inteira de contatos só para exibir/buscar este nome aqui.
      // Colunas explícitas — mesma lista do type Interacao acima, nunca "*"
      // (achado da auditoria de performance: "*" arrasta toda coluna futura
      // de interacoes, incluindo texto longo que a listagem nem usa).
      const q = aplicarFiltrosInteracoes(
        supabase
          .from("interacoes")
          .select(
            "id,contato_id,empresa_id,data,canal,tipo,resumo,resultado,proxima_acao,proximo_followup,responsavel_id,contato:contatos(id,nome,linkedin,fonte)",
          )
          .abortSignal(signal),
      );

      const from = (page - 1) * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await q.order("data", { ascending: false }).range(from, to);
      if (error) throw error;
      return data as unknown as Interacao[];
    },
  });

  const isLoading = rowsLoading || totalLoading;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  // Corrige a página se um filtro reduziu o total abaixo da página atual.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);
  const safePage = Math.min(page, totalPages);
  const pagedIds = useMemo(() => paged.map((i) => i.id), [paged]);
  const allPagedSelected = pagedIds.length > 0 && pagedIds.every((id) => selected.has(id));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allPagedSelected) pagedIds.forEach((id) => next.delete(id));
      else pagedIds.forEach((id) => next.add(id));
      return next;
    });
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const saveMut = useMutation({
    mutationFn: async (p: Partial<Interacao>) => {
      // O preenchimento automático de empresa_id a partir do contato agora acontece
      // no momento da seleção, dentro do InteracaoDialog (ver onChange do
      // ContatoCombobox) — não há mais o mapa de contatos aqui para repetir a regra.
      const { contato: _contato, ...payload } = p;
      if (p.id) {
        const { error } = await supabase
          .from("interacoes")
          .update(payload as never)
          .eq("id", p.id);
        if (error) throw error;
      } else {
        // Validação centralizada — MESMA regra de negócio do raio/ações rápidas
        // (src/lib/crm/registrarInteracao.ts), nunca uma segunda régua. Só no
        // CREATE: editar um registro já existente não pode passar a travar por
        // uma regra que não existia quando ele foi gravado. O bloqueio nunca
        // acontece ao ABRIR o formulário (raio sempre navega e pré-preenche) —
        // só aqui, ao SALVAR, com mensagem clara sobre qual campo falta.
        const validado = prepararRegistroInteracao({
          contatoId: String(payload.contato_id ?? ""),
          empresaId: payload.empresa_id,
          tipo: String(payload.tipo ?? ""),
          data: String(payload.data ?? ""),
          responsavelId: payload.responsavel_id,
          canal: payload.canal,
          resultado: payload.resultado,
          resumo: payload.resumo,
          proximaAcao: payload.proxima_acao,
          proximoFollowup: payload.proximo_followup,
        });
        if (!validado.ok) throw new Error(validado.erro);

        const { error } = await supabase.from("interacoes").insert(validado.payload as never);
        if (error) throw error;
        // atualiza data_ultima_interacao / proximo_followup do contato
        //
        // normalizarParaData corta a string (nunca passa por Date/toISOString)
        // — o dia de calendário gravado é sempre o LOCAL da interação, nunca
        // o dia em UTC. `new Date(validado.payload.data).toISOString()`
        // (versão anterior) reinterpretava o texto local como instante e
        // devolvia o dia em UTC — adiantava 1 dia perto da meia-noite em
        // fuso negativo (Brasil, UTC-3). Bug real encontrado e corrigido em
        // 2026-08-13.
        // Bug real corrigido (2026-08-27, auditoria sistêmica): o `error`
        // deste update nunca era lido — se falhasse (RLS, rede), a interação
        // já estava salva e o toast dizia "sucesso", mas
        // data_ultima_interacao/proximo_followup do contato ficavam
        // silenciosamente desatualizados (alimentam Atividades de
        // hoje/atrasadas). Best-effort de propósito (nunca desfaz a
        // interação já confirmada), mas o usuário precisa saber.
        const { error: erroContato } = await supabase
          .from("contatos")
          .update({
            data_ultima_interacao: normalizarParaData(validado.payload.data),
            proximo_followup: validado.payload.proximo_followup,
          })
          .eq("id", validado.payload.contato_id);
        if (erroContato) {
          console.error(
            "[interacoes] falha ao atualizar data_ultima_interacao/proximo_followup do contato (não bloqueante)",
            erroContato,
          );
          toast.error(
            "Interação registrada, mas não foi possível atualizar a data do contato — verifique manualmente.",
          );
        }
      }
    },
    onSuccess: () => {
      // Esta mutation grava em DUAS tabelas: `interacoes` e, logo acima,
      // `contatos` (data_ultima_interacao/proximo_followup). Até 2026-09-04 ela
      // invalidava só 4 chaves à mão e deixava velhos, entre outros, a central
      // de Atividades (staleTime de 2min), o kanban de /leads e os KPIs de
      // follow-up vencido do Dashboard — todos leem `proximo_followup`.
      invalidarCacheInteracoes(qc);
      invalidarCacheContatos(qc);
      toast.success("Interação registrada");
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível registrar a interação.")),
  });

  const delMut = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("interacoes").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheInteracoes(qc);
      toast.success("Interação removida");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir a interação.")),
  });

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("interacoes").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheInteracoes(qc);
      toast.success("Interações removidas");
      setSelected(new Set());
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir as interações selecionadas.")),
  });

  return (
    <PageShell>
      <PageHeader
        title="Interações"
        description={
          isLoading
            ? "Carregando interações…"
            : isError
              ? "Erro ao carregar interações — tente atualizar a página."
              : // Sem filtro ativo, `total` JÁ é o total geral — mesma expressão de
                // /empresas e /negócios (a contagem geral nem chega a ser buscada).
                `${semFiltrosAtivos ? total : totalInteracoesCount} interações · ${total} exibidas`
        }
        actions={
          <Dialog
            open={openDlg}
            onOpenChange={(o) => {
              setOpenDlg(o);
              if (!o) setEditing(null);
            }}
          >
            <DialogTrigger asChild>
              <Button onClick={() => setEditing({ ...EMPTY })}>
                <Plus className="h-4 w-4 mr-1" />
                Nova interação
              </Button>
            </DialogTrigger>
            <InteracaoDialog
              value={editing}
              onChange={setEditing}
              empresas={empresas}
              responsaveis={responsaveis}
              onSubmit={() => editing && saveMut.mutate(editing)}
              saving={saveMut.isPending}
            />
          </Dialog>
        }
      />
      {/* Canal e Responsável não têm equivalente em coluna/aba nesta página (auditoria
          de interface executiva) — ficam em "Filtros adicionais" em vez de sumir. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <DebouncedSearchInput
          className="max-w-sm"
          placeholder="Buscar…"
          value={buscaDebounced}
          onDebouncedChange={setBuscaDebounced}
        />
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) {
              setDraftCanal(fCanal);
              setDraftResp(fResp);
            }
            setOptFiltersOpen(o);
          }}
          activeCount={(fCanal !== "all" ? 1 : 0) + (fResp !== "all" ? 1 : 0)}
          onApply={() => {
            setFCanal(draftCanal);
            setFResp(draftResp);
          }}
          onClear={() => {
            setFCanal("all");
            setFResp("all");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-canal-interacao">Canal</Label>
            <Select value={draftCanal} onValueChange={setDraftCanal}>
              <SelectTrigger id="opt-filtro-canal-interacao">
                <SelectValue placeholder="Canal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos canais</SelectItem>
                {CANAIS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-resp-interacao">Responsável</Label>
            <Select value={draftResp} onValueChange={setDraftResp}>
              <SelectTrigger id="opt-filtro-resp-interacao">
                <SelectValue placeholder="Responsável" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos responsáveis</SelectItem>
                {responsaveis.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </OptionalFilters>
        {(fCanal !== "all" || fResp !== "all") && (
          <>
            {fCanal !== "all" && (
              <ActiveFilterChip label={`Canal: ${fCanal}`} onRemove={() => setFCanal("all")} />
            )}
            {fResp !== "all" && (
              <ActiveFilterChip
                label={`Responsável: ${responsaveis.find((r) => r.id === fResp)?.nome ?? "—"}`}
                onRemove={() => setFResp("all")}
              />
            )}
          </>
        )}
      </div>

      <BulkActionBar
        count={selected.size}
        label="interação"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={(onDone) =>
          bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })
        }
        isPending={bulkDelMut.isPending}
      />

      {/* DataTableShell (auditoria de consolidação, 2026-09-04) — mesmo
          núcleo compartilhado de Contatos/Empresas/Negócios/Tarefas: contém
          a rolagem aqui, nunca na página, e cabeçalho gruda de verdade. */}
      <DataTableShell>
        <DataTableScrollArea>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    checked={allPagedSelected}
                    aria-label="Selecionar todas"
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Contato</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Canal / Tipo</TableHead>
                <TableHead>Resumo</TableHead>
                {/* Progressive disclosure (achado real, medido com dados
                  representativos via fixture local de verificação — nunca
                  gravado no banco): a coluna mais dispensável em 1366px —
                  o Resumo (texto livre) já costuma conter o desfecho. */}
                <TableHead className="hidden @[1150px]:table-cell">Resultado</TableHead>
                <TableHead>Próx. follow-up</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="w-24">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-muted-foreground py-8">
                    Carregando…
                  </TableCell>
                </TableRow>
              )}
              {isError && (
                <TableRow>
                  <TableCell colSpan={10} className="text-center text-destructive py-8">
                    Erro ao carregar interações.{" "}
                    <button
                      type="button"
                      disabled={isRefetching}
                      onClick={() => refetch()}
                      className="underline hover:no-underline disabled:opacity-50"
                    >
                      {isRefetching ? "Tentando…" : "Tentar novamente"}
                    </button>
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && !isError && total === 0 && (
                <TableRow>
                  <TableCell colSpan={10}>
                    <EmptyState
                      icon={MessageSquareText}
                      title="Nenhuma interação registrada."
                      description="Registre conversas, reuniões, respostas e follow-ups para manter o histórico comercial."
                      action={
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditing({ ...EMPTY });
                            setOpenDlg(true);
                          }}
                        >
                          <Plus className="h-4 w-4 mr-1" /> Nova interação
                        </Button>
                      }
                    />
                  </TableCell>
                </TableRow>
              )}
              {paged.map((i) => (
                <TableRow key={i.id}>
                  <TableCell>
                    <Checkbox
                      checked={selected.has(i.id)}
                      aria-label={`Selecionar interação${i.contato ? ` de ${i.contato.nome}` : ""}`}
                      onCheckedChange={() => toggleOne(i.id)}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    {new Date(i.data).toLocaleDateString("pt-BR")}
                    {/* Data digitada ≠ data capturada na hora. Numa tela de
                      auditoria, mostrar as duas iguais esconde exatamente a
                      informação que se veio conferir. */}
                    {temMarcaDataManual(i.resumo) && (
                      <div
                        className="text-[10px] text-warning-foreground"
                        title="A data foi digitada por quem registrou, não capturada no momento da ação."
                      >
                        informada manualmente
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {i.contato ? (
                      <ContatoNomeLinkedin
                        id={i.contato.id}
                        nome={i.contato.nome}
                        linkedin={i.contato.linkedin}
                        fonte={i.contato.fonte}
                      />
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {i.empresa_id && empMap[i.empresa_id] ? (
                      <Link
                        to="/empresas/$id"
                        params={{ id: i.empresa_id }}
                        className="hover:underline hover:text-accent"
                      >
                        {empMap[i.empresa_id]}
                      </Link>
                    ) : (
                      "—"
                    )}
                  </TableCell>
                  <TableCell className="text-sm">
                    {/* Canal em branco é NULL de propósito (o registro rápido nunca
                      infere canal). "Não informado" diz isso; um traço solto
                      pareceria dado faltando por erro. */}
                    <span className={i.canal ? "" : "text-muted-foreground italic"}>
                      {i.canal || "Canal não informado"}
                    </span>
                    {" · "}
                    {rotulo(i.tipo)}
                  </TableCell>
                  <TableCell
                    className="text-sm max-w-xs truncate"
                    title={resumoSemMarcaDataManual(i.resumo) || undefined}
                  >
                    {/* A marca de data manual já virou o selo na coluna Data — aqui
                      fica só o que a pessoa escreveu. */}
                    {resumoSemMarcaDataManual(i.resumo) || "—"}
                  </TableCell>
                  <TableCell className="text-sm hidden @[1150px]:table-cell">
                    {i.resultado ?? "—"}
                  </TableCell>
                  <TableCell className="text-sm">{formatDateBR(i.proximo_followup)}</TableCell>
                  <TableCell className="text-sm">
                    {/* Interação sem responsável é um achado de auditoria, não um
                      campo vazio qualquer: ninguém responde por ela. */}
                    {i.responsavel_id && respMap[i.responsavel_id] ? (
                      respMap[i.responsavel_id]
                    ) : (
                      <Badge
                        variant="outline"
                        className="text-[10px] bg-destructive/10 text-destructive border-destructive/30"
                        title={
                          i.responsavel_id
                            ? "A interação aponta para um responsável que não está na lista atual."
                            : "Interação gravada sem responsável — ninguém responde por ela."
                        }
                      >
                        {i.responsavel_id ? "Responsável desconhecido" : "Sem responsável"}
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex justify-end">
                      <RowActionsMenu
                        label={`interação de ${rotulo(i.tipo)}`}
                        onEdit={() => {
                          setEditing(i);
                          setOpenDlg(true);
                        }}
                        onDelete={() => setToDelete(i)}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </DataTableScrollArea>
        <ListPagination
          page={safePage}
          totalPages={totalPages}
          totalItems={total}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </DataTableShell>

      <AlertDialog
        open={!!toDelete}
        onOpenChange={(o) => {
          if (!o) setToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover interação?</AlertDialogTitle>
            <AlertDialogDescription>
              Este registro de interação será removido permanentemente.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delMut.isPending}
              onClick={() => {
                if (toDelete) delMut.mutate(toDelete.id, { onSuccess: () => setToDelete(null) });
              }}
            >
              Remover
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function InteracaoDialog({
  value,
  onChange,
  empresas,
  responsaveis,
  onSubmit,
  saving,
}: {
  value: Partial<Interacao> | null;
  onChange: (v: Partial<Interacao> | null) => void;
  empresas: Empresa[];
  responsaveis: Responsavel[];
  onSubmit: () => void;
  saving: boolean;
}) {
  if (!value) return null;
  const set = (k: keyof Interacao, v: unknown) => onChange({ ...value, [k]: v });
  return (
    <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
      <DialogHeader>
        <DialogTitle>{value.id ? "Editar interação" : "Nova interação"}</DialogTitle>
      </DialogHeader>
      {/* Só 2 grupos (não 5) — este é o formulário de uso mais frequente do CRM
          e precisa continuar rápido de preencher; agrupar demais aqui seria
          fricção, não clareza. */}
      <div className="space-y-4">
        <FormSection title="Quem e quando">
          <div>
            <Label>Contato</Label>
            <ContatoCombobox
              value={value.contato_id}
              placeholder="Buscar contato…"
              ariaLabel="Contato"
              onChange={(c) => {
                // "Auto pelo contato": só preenche a empresa se ela ainda não tiver sido
                // escolhida manualmente — mesma regra que antes rodava em saveMut, agora
                // aplicada no momento da seleção (o combobox já traz o empresa_id junto).
                const next: Partial<Interacao> = { ...value, contato_id: c?.id ?? null };
                if (c && !value.empresa_id) next.empresa_id = c.empresa_id;
                onChange(next);
              }}
            />
          </div>
          <div>
            <Label id="interacao-empresa-label">Empresa</Label>
            <Select value={value.empresa_id ?? ""} onValueChange={(v) => set("empresa_id", v)}>
              <SelectTrigger aria-labelledby="interacao-empresa-label">
                <SelectValue placeholder="Auto pelo contato" />
              </SelectTrigger>
              <SelectContent>
                {empresas.map((e) => (
                  <SelectItem key={e.id} value={e.id}>
                    {e.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label htmlFor="interacao-data">Data</Label>
            <Input
              id="interacao-data"
              type="datetime-local"
              value={value.data?.slice(0, 16) ?? ""}
              onChange={(e) => set("data", e.target.value)}
            />
          </div>
          <div>
            <Label id="interacao-canal-label">Canal</Label>
            <Select value={value.canal ?? ""} onValueChange={(v) => set("canal", v)}>
              <SelectTrigger aria-labelledby="interacao-canal-label">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CANAIS.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </FormSection>

        <FormSectionDivider />

        <FormSection title="Registro">
          <div>
            <Label id="interacao-tipo-label">Tipo</Label>
            <Select
              value={value.tipo ?? ""}
              onValueChange={(v) => {
                // Troca de Tipo pode invalidar o Resultado atual (lista contextual
                // diferente) — nunca deixa um Resultado que não faz mais sentido
                // gravado em silêncio.
                const resultadosDoNovoTipo = resultadosParaTipo(v);
                const resultadoAindaValido =
                  !!value.resultado &&
                  (resultadosDoNovoTipo as readonly string[]).includes(value.resultado);
                onChange({
                  ...value,
                  tipo: v,
                  resultado: resultadoAindaValido ? value.resultado : null,
                });
              }}
            >
              <SelectTrigger aria-labelledby="interacao-tipo-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {/* value = canônico gravado no banco; label = rótulo humano. Tipo
                    representa exclusivamente O QUE ACONTECEU comercialmente — canal
                    (LinkedIn/E-mail/…) e desfecho (Resultado) vivem nos campos ao
                    lado, nunca aqui (reformulação de 2026-08-13). Legado (edição de
                    registro antigo fora da lista oficial) aparece via
                    getOpcoesTipoInteracaoComLegado, nunca em branco. */}
                {getOpcoesTipoInteracaoComLegado(value.tipo).map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <Label id="interacao-resultado-label">Resultado</Label>
            <Select value={value.resultado ?? ""} onValueChange={(v) => set("resultado", v)}>
              <SelectTrigger aria-labelledby="interacao-resultado-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                {resultadosParaTipo(value.tipo).map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label id="interacao-responsavel-label">Responsável comercial</Label>
            <Select
              value={value.responsavel_id ?? "none"}
              onValueChange={(v) => set("responsavel_id", v === "none" ? null : v)}
            >
              <SelectTrigger aria-labelledby="interacao-responsavel-label">
                <SelectValue placeholder="Selecionar" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Sem responsável</SelectItem>
                {responsaveis.map((r) => (
                  <SelectItem key={r.id} value={r.id}>
                    {r.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="col-span-2">
            <Label htmlFor="interacao-resumo">Resumo</Label>
            <Textarea
              id="interacao-resumo"
              rows={3}
              value={value.resumo ?? ""}
              onChange={(e) => set("resumo", e.target.value)}
            />
          </div>
          <div className="col-span-2">
            <Label htmlFor="interacao-proxima-acao">Próxima ação</Label>
            <Input
              id="interacao-proxima-acao"
              value={value.proxima_acao ?? ""}
              onChange={(e) => set("proxima_acao", e.target.value)}
            />
          </div>
          <div>
            <Label htmlFor="interacao-proximo-followup">Próximo follow-up</Label>
            <Input
              id="interacao-proximo-followup"
              type="date"
              value={value.proximo_followup ?? ""}
              onChange={(e) => set("proximo_followup", e.target.value || null)}
            />
          </div>
        </FormSection>
      </div>
      <DialogFooter>
        <Button onClick={onSubmit} disabled={saving}>
          {saving ? "Salvando…" : "Salvar"}
        </Button>
      </DialogFooter>
    </DialogContent>
  );
}
