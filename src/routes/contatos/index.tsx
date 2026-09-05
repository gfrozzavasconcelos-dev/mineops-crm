import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useExcluirContato } from "@/hooks/useExcluirContato";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { useResizableColumns, ColumnResizeHandle } from "@/hooks/useResizableColumns";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Dialog, DialogTrigger } from "@/components/ui/dialog";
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
import { Checkbox } from "@/components/ui/checkbox";
import { ViewSelector } from "@/components/ViewSelector";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import {
  InlineText,
  InlineSelect,
  InlineBadgeSelect,
  InlineMultiSelect,
} from "@/components/InlineEdit";
import { ListPagination } from "@/components/ListPagination";
import { DataTableShell, DataTableScrollArea } from "@/components/DataTableShell";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ConflitoEmpresaDialog } from "@/components/ConflitoEmpresaDialog";
import { useConflitoEmpresaEmAgendamento } from "@/hooks/useConflitoEmpresaEmAgendamento";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { ActivityBadge } from "@/components/ActivityBadge";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { toast } from "sonner";
import { Plus, Copy, AlertTriangle, ExternalLink, Filter, Users } from "lucide-react";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import {
  AREAS,
  SENIORIDADES,
  PRIORIDADE_CONTATO,
  STATUS_CONTATO,
  getOpcoesStatusComLegado,
  CANAIS_CONVERSA,
  FONTES,
  SERVICOS_PRODUTOS_CONTATO,
  normalizarArrayServicosProduto,
  construirClausulaFiltroServicosProdutos,
} from "@/lib/crm/constants";
import { construirClausulaFiltroOrigem } from "@/lib/crm/origemLead";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { classificarSenioridadeContato } from "@/lib/crm/classify";
import { inferirAreaPorCargo } from "@/lib/crm/areaClassifier";
import { STATUS_CONVERSA_ATIVA, STATUS_ENCERRADO } from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos,
  comSelectPerdaMotivos,
  protegerPatchServicosProduto,
  comSelectServicosProdutos,
  SERVICOS_PRODUTOS_DISPONIVEL,
  garantirPatchNaoVazio,
  comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import { atualizarContatoComTransicaoStatus, registrarTransicaoStatus } from "@/lib/crm/historico";
import {
  sanitizeSearchText,
  escapeIlike,
  getLinkedinHref,
  isValidEmail,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
import {
  STATUS_SEM_ATIVIDADE,
  STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL,
  hojeISO,
  aplicarRegraFollowupPorStatus,
  getTipoAtividadeContato,
  getDescricaoAtividadeContato,
  diasDeAtraso,
  getProximoContatoParaAbordagem,
} from "@/lib/crm/atividades";
import { contatoTemFollowupVencido, contatoTemFollowupHoje } from "@/lib/crm/verificacoesAceite";
import { ContatoDialog } from "./-ContatoDialog";
import { ContatoRow, type ContatoRowActions } from "./-ContatoRow";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { OptionalFilters } from "@/components/OptionalFilters";
import {
  FilterableColumnHeader,
  SelectFilterList,
  MultiSelectFilterList,
  ClickableCellValue,
} from "@/components/FilterableColumnHeader";
import { ActiveFiltersRow } from "@/components/ActiveFilters";
import { parseListaFiltro, serializarListaFiltro, alternarValorLista } from "@/lib/crm/filtros";
import { CONTATOS_VIEWS, type ContatoView } from "@/lib/crm/views";
import {
  FOLLOWUP_PRESETS,
  getIntervaloFollowupPreset,
  type FollowupPreset,
} from "@/lib/crm/atividades";

// Opções memoizadas em módulo (AREAS/SENIORIDADES são constantes fixas) — evita
// recriar os arrays de {value,label} a cada render de cada linha da tabela
// (achado da auditoria de performance).
const AREA_OPTIONS = AREAS.map((a) => ({ value: a, label: a }));
const SENIORIDADE_OPTIONS = SENIORIDADES.map((s) => ({ value: s, label: s }));

// Fonte única de verdade dos filtros de Contatos — tudo aqui vive na URL (via
// validateSearch/navigate), nunca duplicado num useState paralelo. Cabeçalhos
// acionáveis, chips e os selects do Card de filtros do topo leem/escrevem
// exatamente estes mesmos campos (ver setFiltro em ContatosPage).
export type ContatosSearch = {
  status?: string; // pode ser lista "a,b" (links do Dashboard) ou valor único (Card/cabeçalho)
  prioridade?: string;
  empresaId?: string;
  area?: string;
  nivel?: string; // senioridade
  responsavelId?: string;
  canal?: string;
  /** Origem do lead (`contatos.fonte`) — um dos valores de FONTES (constants.ts). */
  origem?: string;
  linkedin?: "com" | "sem";
  followup?: FollowupPreset;
  followupDe?: string;
  followupAte?: string;
  q?: string; // busca textual — sincronizada com debounce, não a cada tecla
  view?: string;
  servicoProduto?: string; // lista cumulativa "SIMUL8,Consultoria,none" — "none" = sem definição
  /** "1" quando o filtro "sem empresa vinculada" está ativo (indicador clicável abaixo dos chips). */
  semEmpresa?: "1";
};

const FOLLOWUP_PRESET_VALUES = new Set(FOLLOWUP_PRESETS.map((p) => p.value));

export const Route = createFileRoute("/contatos/")({
  component: ContatosPage,
  validateSearch: (search: Record<string, unknown>): ContatosSearch => ({
    status: typeof search.status === "string" ? search.status : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    area: typeof search.area === "string" ? search.area : undefined,
    nivel: typeof search.nivel === "string" ? search.nivel : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    canal: typeof search.canal === "string" ? search.canal : undefined,
    origem: typeof search.origem === "string" ? search.origem : undefined,
    linkedin: search.linkedin === "com" || search.linkedin === "sem" ? search.linkedin : undefined,
    followup:
      typeof search.followup === "string" &&
      FOLLOWUP_PRESET_VALUES.has(search.followup as FollowupPreset)
        ? (search.followup as FollowupPreset)
        : undefined,
    followupDe: typeof search.followupDe === "string" ? search.followupDe : undefined,
    followupAte: typeof search.followupAte === "string" ? search.followupAte : undefined,
    q: typeof search.q === "string" ? search.q : undefined,
    view: typeof search.view === "string" ? search.view : undefined,
    servicoProduto: typeof search.servicoProduto === "string" ? search.servicoProduto : undefined,
    semEmpresa: search.semEmpresa === "1" ? "1" : undefined,
  }),
});

const PAGE_SIZE_OPTIONS = [25, 50, 100];
const DEFAULT_PAGE_SIZE = 50;

type View = ContatoView;
const VIEWS = CONTATOS_VIEWS;
const VIEW_KEYS: string[] = VIEWS.map((v) => v.key);

export type Contato = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string;
  area: string | null;
  senioridade: string | null;
  linkedin: string | null;
  email: string | null;
  telefone: string | null;
  pais: string | null;
  idioma: string | null;
  prioridade: string;
  status: string;
  canal_principal: string | null;
  data_primeira_abordagem: string | null;
  data_ultima_interacao: string | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
  observacoes: string | null;
  tags: string[] | null;
  fonte: string | null;
  canais_conversa: string[] | null;
  motivo_perda?: string | null;
  /** Motivos estruturados da perda (checkboxes) — coluna proposta nesta tarefa,
   * ver supabase/migrations/*_perda_motivos.sql (criada, aguardando aplicação). */
  perda_motivos?: string[] | null;
  /** Serviços/produtos de interesse — array multivalorado ("SIMUL8"/"Consultoria",
   * nenhum, um ou ambos). Coluna proposta nesta tarefa, ver
   * supabase/migrations/20260717090000_contatos_servicos_produtos.sql (criada,
   * aguardando aplicação — schemaFlags.ts). Substitui o antigo campo singular
   * servico_produto, que nunca funcionou (diagnóstico desta tarefa). */
  servicos_produtos?: string[] | null;
  /** Verificações de aceite de convite já registradas — decide, junto do status,
   * se um `proximo_followup` histórico ainda representa ação pendente (ver
   * contatoTemFollowupVencido/Hoje, verificacoesAceite.ts). Só existe quando
   * VERIFICACOES_ACEITE_DISPONIVEL for true (comSelectVerificacoesAceite). */
  verificacoes_convite?: number | null;
};
export type Empresa = { id: string; nome: string };
export type Responsavel = { id: string; nome: string };

// Colunas da listagem de Contatos — compartilhadas pela query paginada server-side
// e pelo dataset compacto do caminho rápido client-side (ver elegivelParaFastPath
// em ContatosPage), para as duas NUNCA divergirem sobre quais campos a tabela lê.
// Colunas condicionais (perda_motivos, servicos_produtos, verificacoes_convite)
// só entram quando a flag correspondente estiver true (migration já aplicada) —
// confirmado empiricamente que selecionar uma coluna inexistente derruba a query
// INTEIRA (Postgrest 42703), não só aquele campo. Ver src/lib/crm/schemaFlags.ts.
const CONTATOS_SELECT_COLUNAS = comSelectVerificacoesAceite(
  comSelectServicosProdutos(
    comSelectPerdaMotivos(
      "id,nome,empresa_id,cargo,area,senioridade,linkedin,email,telefone,pais,idioma,prioridade,status,canal_principal,data_primeira_abordagem,data_ultima_interacao,proximo_followup,responsavel_id,observacoes,tags,fonte,canais_conversa,motivo_perda",
    ),
  ),
);

const EMPTY: Partial<Contato> = {
  nome: "",
  cargo: "",
  status: "Não conectado",
  prioridade: "Média",
  pais: "Brasil",
  idioma: "Português",
};

/** Corpo do popover do cabeçalho "Próx. follow-up" — presets + intervalo
 * personalizado. Único lugar que monta essa UI (Contatos é a única tela com
 * uma coluna própria de follow-up por contato — Empresas não tem essa coluna). */
function FollowupFilterContent({
  value,
  de,
  ate,
  onSelect,
  onCustomRange,
}: {
  value?: FollowupPreset;
  de?: string;
  ate?: string;
  onSelect: (preset: FollowupPreset | undefined) => void;
  onCustomRange: (de: string, ate: string) => void;
}) {
  const [customDe, setCustomDe] = useState(de ?? "");
  const [customAte, setCustomAte] = useState(ate ?? "");
  return (
    <div className="flex flex-col gap-2">
      <SelectFilterList
        value={value ?? "all"}
        options={[
          { value: "all", label: "Todos" },
          ...FOLLOWUP_PRESETS.map((p) => ({ value: p.value, label: p.label })),
        ]}
        onSelect={(v) => onSelect(v === "all" ? undefined : (v as FollowupPreset))}
      />
      {value === "personalizado" && (
        <div className="flex flex-col gap-1.5 pt-2 border-t">
          <label className="text-xs text-muted-foreground" htmlFor="followup-de-input">
            De
          </label>
          <Input
            id="followup-de-input"
            type="date"
            value={customDe}
            onChange={(e) => setCustomDe(e.target.value)}
            className="h-8 text-sm"
          />
          <label className="text-xs text-muted-foreground" htmlFor="followup-ate-input">
            Até
          </label>
          <Input
            id="followup-ate-input"
            type="date"
            value={customAte}
            onChange={(e) => setCustomAte(e.target.value)}
            className="h-8 text-sm"
          />
          <Button
            type="button"
            size="sm"
            onClick={() => {
              if (customDe || customAte) onCustomRange(customDe, customAte);
            }}
          >
            Aplicar intervalo
          </Button>
        </div>
      )}
    </div>
  );
}

function ContatosPage() {
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const search = Route.useSearch();

  // Fonte única de verdade dos filtros: tudo lido de `search` (URL). Nenhum
  // useState paralelo de filtro — cabeçalhos acionáveis, chips e os selects do
  // Card do topo chamam sempre este mesmo setFiltro (achado da auditoria: a
  // versão anterior tinha fEmpresa/fStatus/fPrio/fArea/fSen/fResp/fCanal como
  // estado local duplicado, nunca sincronizado com a URL).
  function setFiltro(patch: Partial<ContatosSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }
  /** Alterna um valor num campo de filtro cumulativo (mesmo campo = OU) e grava de
   * volta na URL — usado pelo popover de coluna e pelo select "adicionar" do card. */
  function toggleFiltroLista(campo: keyof ContatosSearch, atual: string[], valor: string) {
    setFiltro({ [campo]: serializarListaFiltro(alternarValorLista(atual, valor)) });
  }
  // Empresa/Status/Prioridade/Área/Responsável agora são filtros CUMULATIVOS: a URL
  // guarda uma lista separada por vírgula (mesmo formato que "status" já usava para
  // links do Dashboard) e cada campo passa a combinar suas opções como OU — nunca
  // substitui a seleção anterior ao marcar uma nova opção (Parte 1 do pedido).
  const fEmpresaList = useMemo(() => parseListaFiltro(search.empresaId), [search.empresaId]);
  const fStatusList = useMemo(() => parseListaFiltro(search.status), [search.status]);
  const fPrioList = useMemo(() => parseListaFiltro(search.prioridade), [search.prioridade]);
  const fAreaList = useMemo(() => parseListaFiltro(search.area), [search.area]);
  const fRespList = useMemo(() => parseListaFiltro(search.responsavelId), [search.responsavelId]);
  const fServicoProdutoList = useMemo(
    () => parseListaFiltro(search.servicoProduto),
    [search.servicoProduto],
  );
  const fSen = search.nivel ?? "all";
  const fCanal = search.canal ?? "all";
  const fOrigem = search.origem ?? "all";
  // Filtro independente da view (combinável com qualquer status/etapa) —
  // acionado pelo indicador clicável "X contato(s) sem empresa vinculada".
  const fSemEmpresa = search.semEmpresa === "1";
  const view: View =
    search.view && VIEW_KEYS.includes(search.view) ? (search.view as View) : "todos";

  // `q` (URL) é a única fonte de verdade da busca — o debounce e o estado de
  // digitação vivem isolados dentro de <DebouncedSearchInput>, nunca aqui.
  // Antes, a digitação era useState desta página, e cada tecla re-renderizava
  // a tabela inteira (achado da auditoria de performance: "busca de Contatos
  // travando" era re-render, não rede — a query já era debounced/server-side).
  const buscaDebounced = search.q ?? "";
  const [openDlg, setOpenDlg] = useState(false);
  const [editing, setEditing] = useState<Partial<Contato> | null>(null);
  // Status do contato NO MOMENTO em que o diálogo foi aberto — capturado antes
  // de qualquer edição, pois `editing` é mutado em cada tecla (achado da
  // auditoria de integridade do histórico, 2026-08-13): sem isto, saveMut não
  // tinha como saber se o status mudou nem gravar a transição em
  // historico_transicoes_status (o diálogo geral de edição gravava a troca de
  // status direto na tabela, sem CAS e sem histórico — ao contrário do
  // dropdown inline de Status, que já usava atualizarContatoComTransicaoStatus).
  const [statusAoAbrirEdicao, setStatusAoAbrirEdicao] = useState<string | undefined>(undefined);
  const [toDelete, setToDelete] = useState<Contato | null>(null);
  const [perdaPendente, setPerdaPendente] = useState<{
    id: string;
    patch: Partial<Contato>;
    statusAnterior: string;
    empresaId: string | null;
  } | null>(null);
  const conflitoEmpresa = useConflitoEmpresaEmAgendamento();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  // Rascunho do painel "Filtros adicionais" (Senioridade/Canal) — só grava em
  // `search` (URL) ao clicar Aplicar; sincronizado a partir do estado real
  // sempre que o painel abre, para "Cancelar" simplesmente descartar sem efeito.
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftNivel, setDraftNivel] = useState(fSen);
  const [draftCanal, setDraftCanal] = useState(fCanal);
  const [draftOrigem, setDraftOrigem] = useState(fOrigem);

  // Qualquer alteração de filtro/aba volta para a página 1 E limpa a seleção em
  // lote (achado real desta auditoria): sem isso, marcar contatos, trocar de
  // filtro/aba e confirmar uma ação em lote (ex.: excluir) operava sobre ids
  // que não pertencem mais ao recorte visível, sem nenhum aviso na tela.
  useEffect(() => {
    setPage(1);
    // Bail-out explícito quando já está vazia (achado de performance,
    // 2026-09-05): `new Set()` é uma referência NOVA mesmo partindo de vazio
    // para vazio — sem este bail-out, cada mudança de filtro/aba disparava um
    // commit extra de toda a tabela (React nunca bate objeto por valor),
    // mesmo quando não havia nenhuma seleção real para limpar.
    setSelected((atual) => (atual.size === 0 ? atual : new Set()));
  }, [
    buscaDebounced,
    search.empresaId,
    search.status,
    search.prioridade,
    search.area,
    fSen,
    search.responsavelId,
    fCanal,
    fOrigem,
    view,
    search.linkedin,
    search.followup,
    search.followupDe,
    search.followupAte,
    search.servicoProduto,
    search.semEmpresa,
  ]);

  // Paginar manualmente (sem trocar filtro nenhum) também precisa limpar a
  // seleção — o efeito acima só cobre o caso "filtro mudou"; page/pageSize
  // ficam de fora dele de propósito (não é para voltar à página 1 sozinho
  // quando o usuário só está navegando entre páginas do mesmo filtro).
  useEffect(() => {
    setSelected((atual) => (atual.size === 0 ? atual : new Set()));
  }, [page, pageSize]);

  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();

  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );
  // Opções dos InlineSelect de Empresa/Responsável por linha (achado de
  // performance): antes eram recalculadas com `.map()` DENTRO do loop de
  // linhas — até 50× por render (uma vez por linha visível), sempre o mesmo
  // array. Memoizado uma única vez por render e reaproveitado por todas as
  // linhas.
  const empresaOptions = useMemo(
    () => empresas.map((e) => ({ value: e.id, label: e.nome })),
    [empresas],
  );
  const responsavelOptions = useMemo(
    () => responsaveis.map((r) => ({ value: r.id, label: r.nome })),
    [responsaveis],
  );
  const buscaSan = useMemo(() => sanitizeSearchText(buscaDebounced), [buscaDebounced]);
  // Empresas cujo nome bate com a busca — usado para incluir contatos pela empresa no filtro server-side.
  const empresaIdsDaBusca = useMemo(() => {
    if (!buscaSan) return [];
    const q = buscaSan.toLowerCase();
    return empresas.filter((e) => e.nome.toLowerCase().includes(q)).map((e) => e.id);
  }, [buscaSan, empresas]);

  // Todos os filtros que afetam O QUE conta como resultado — mas nunca a
  // página/tamanho de página, que não muda o total. Usado como chave da query
  // de contagem, separada da query de linhas (ver abaixo).
  const filtrosSemPagina = {
    buscaSan,
    empresaIdsDaBusca,
    fEmpresaList,
    fPrioList,
    fAreaList,
    fSen,
    fRespList,
    fCanal,
    fOrigem,
    view,
    fStatusList,
    fServicoProdutoList,
    fSemEmpresa,
    linkedin: search.linkedin ?? null,
    followup: search.followup ?? null,
    followupDe: search.followupDe ?? null,
    followupAte: search.followupAte ?? null,
  };

  // Caminho rápido client-side: quando o único recorte ativo é busca/Status/
  // Prioridade (o caso mais comum e mais reclamado de lentidão) e nenhum outro
  // filtro/aba especial está em jogo, filtra/ordena/pagina em memória sobre um
  // dataset compacto já carregado, em vez de 2 requests ao servidor a cada
  // clique (achado da auditoria de performance, 2026-09-03 — medido ao vivo:
  // overhead de transporte de ~200-900ms por request domina o custo real, mas
  // o Postgres processa em 43-79ms; carregar os ~4.300 contatos com as mesmas
  // 27 colunas da página uma única vez custa ~2s, e cada filtro/busca/paginação
  // local sobre esse dataset custa poucos ms). Qualquer filtro fora desta
  // lista (empresa, área, senioridade, responsável, serviços/produtos, canal,
  // origem, LinkedIn, follow-up, ou qualquer view além de "todos") cai de
  // volta no caminho server-side normal — a lógica desses filtros continua
  // vivendo só em aplicarFiltrosContatos, nunca duplicada aqui.
  const elegivelParaFastPath =
    fEmpresaList.length === 0 &&
    fAreaList.length === 0 &&
    fSen === "all" &&
    fRespList.length === 0 &&
    fCanal === "all" &&
    fOrigem === "all" &&
    fServicoProdutoList.length === 0 &&
    !fSemEmpresa &&
    !search.linkedin &&
    !search.followup &&
    view === "todos";

  // Aplica TODOS os filtros de WHERE (busca, empresa, área, senioridade, responsável,
  // status, prioridade, canal, LinkedIn, follow-up, view) — compartilhado pela query de
  // contagem e pela de linhas, para as duas NUNCA divergirem sobre o que é "resultado".
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function aplicarFiltrosContatos(q: any) {
    if (buscaSan) {
      const pattern = `%${escapeIlike(buscaSan)}%`;
      const orParts = [`nome.ilike.${pattern}`, `cargo.ilike.${pattern}`, `email.ilike.${pattern}`];
      if (empresaIdsDaBusca.length > 0)
        orParts.push(`empresa_id.in.(${empresaIdsDaBusca.join(",")})`);
      q = q.or(orParts.join(","));
    }
    // Empresa/Área/Status/Prioridade/Responsável: filtros cumulativos — várias opções
    // no MESMO campo combinam como OU (.in()), nunca substituem umas às outras.
    if (fEmpresaList.length > 0) q = q.in("empresa_id", fEmpresaList);
    if (fAreaList.length > 0) q = q.in("area", fAreaList);
    if (fSen !== "all") q = q.eq("senioridade", fSen);
    if (fRespList.length > 0) {
      const idsReais = fRespList.filter((v) => v !== "none");
      const semResp = fRespList.includes("none");
      if (semResp && idsReais.length > 0)
        q = q.or(`responsavel_id.is.null,responsavel_id.in.(${idsReais.join(",")})`);
      else if (semResp) q = q.is("responsavel_id", null);
      else q = q.in("responsavel_id", idsReais);
    }
    if (fStatusList.length > 0) q = q.in("status", fStatusList);
    if (fPrioList.length > 0) q = q.in("prioridade", fPrioList);
    // Combinável com qualquer outro filtro/view — filtra na consulta, nunca só no frontend.
    if (fSemEmpresa) q = q.is("empresa_id", null);

    // Guardado pela flag: a coluna só existe de fato no banco depois da
    // migration ser aplicada (ver schemaFlags.ts) — sem isso, um filtro por
    // uma coluna inexistente derrubaria a query inteira (42703).
    // `servicos_produtos` é array (text[], NOT NULL DEFAULT '{}') — "Não definido"
    // = array vazio (nunca null), e múltiplos valores usam overlap (OR: contato
    // com QUALQUER um dos valores selecionados aparece, uma única vez).
    if (SERVICOS_PRODUTOS_DISPONIVEL && fServicoProdutoList.length > 0) {
      const clausula = construirClausulaFiltroServicosProdutos(fServicoProdutoList);
      if (clausula.tipo === "vazio_ou_overlap")
        q = q.or(`servicos_produtos.eq.{},servicos_produtos.ov.{${clausula.valores.join(",")}}`);
      else if (clausula.tipo === "vazio") q = q.filter("servicos_produtos", "eq", "{}");
      else if (clausula.tipo === "overlap") q = q.overlaps("servicos_produtos", clausula.valores);
    }

    if (fCanal !== "all") q = q.contains("canais_conversa", [fCanal]);

    // Origem do lead (contatos.fonte) — server-side, nunca carrega tudo pra
    // filtrar no client. Cláusula pura e testável em origemLead.ts (mesmo
    // padrão de construirClausulaFiltroServicosProdutos); PRM Minitab usa a
    // MESMA lista de grafias aceitas do selo/badge — nunca uma segunda régua.
    {
      const clausulaOrigem = construirClausulaFiltroOrigem(fOrigem);
      if (clausulaOrigem.tipo === "ilike_or") {
        q = q.or(clausulaOrigem.grafias.map((a) => `fonte.ilike.${escapeIlike(a)}`).join(","));
      } else if (clausulaOrigem.tipo === "igual") {
        q = q.eq("fonte", clausulaOrigem.valor);
      }
    }

    if (search.linkedin === "com") q = q.not("linkedin", "is", null);
    else if (search.linkedin === "sem") q = q.is("linkedin", null);

    // Follow-up: intervalo real (gte/lte, fuso local) via a mesma régua de
    // presets usada pelo cabeçalho da coluna (getIntervaloFollowupPreset) —
    // nunca um segundo cálculo divergente de data.
    if (search.followup === "sem") {
      q = q.is("proximo_followup", null);
    } else if (search.followup === "personalizado") {
      if (search.followupDe) q = q.gte("proximo_followup", search.followupDe);
      if (search.followupAte) q = q.lte("proximo_followup", search.followupAte);
    } else if (search.followup) {
      const { de, ate } = getIntervaloFollowupPreset(search.followup);
      if (de) q = q.gte("proximo_followup", de);
      if (ate) q = q.lte("proximo_followup", ate);
    }

    switch (view) {
      // View legada (hoje + atrasada combinadas) — mantida só como atalho secundário
      // dentro de Contatos. A régua oficial para separar hoje/atrasada mora em
      // /atividades (isAtividadeHoje/isAtividadeAtrasada, atividades.ts).
      case "atividades-hoje":
        q = q
          .not("proximo_followup", "is", null)
          .lte("proximo_followup", hojeISO())
          .not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`);
        break;
      case "prioridade-alta":
        q = q.eq("prioridade", "Alta");
        break;
      case "alta-prioridade-sem-abordagem":
        q = q.eq("prioridade", "Alta").eq("status", "Não conectado");
        break;
      case "nao-abordados":
        q = q.eq("status", "Não conectado");
        break;
      case "convite-enviado":
        q = q.eq("status", "Convite enviado");
        break;
      case "abordados":
        q = q.neq("status", "Não conectado");
        break;
      case "conversa-ativa":
        q = q.in("status", STATUS_CONVERSA_ATIVA);
        break;
      case "sem-proxima-acao":
        q = q.in("status", STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL).is("proximo_followup", null);
        break;
      case "encerrados":
        q = q.in("status", STATUS_ENCERRADO);
        break;
      case "perdidos":
        q = q.eq("status", "Perdido");
        break;
    }
    return q;
  }

  // Contagem separada da busca de linhas — recalcula só quando os FILTROS mudam,
  // nunca ao virar de página. Antes, count:"exact" ia embutido na mesma query
  // paginada, então cada .range() novo pedia a contagem de novo mesmo o total não
  // tendo mudado (achado da auditoria de performance: count:"exact" turbinando o
  // custo de cada busca/paginação sem necessidade). `head: true` nunca transfere
  // linhas, só o número.
  const {
    data: totalCountServer = 0,
    isLoading: totalLoading,
    isError: totalError,
    refetch: refetchTotal,
  } = useQuery({
    queryKey: ["contatos", "total", filtrosSemPagina],
    // Desligada quando o caminho rápido client-side está ativo (só busca/Status/
    // Prioridade, view "todos") — o dataset compacto abaixo já cobre o total.
    enabled: !elegivelParaFastPath,
    placeholderData: keepPreviousData,
    // staleTime curto (auditoria de performance, 2026-09-03 — medido ao
    // vivo): cada request paga ~700-900ms de overhead de transporte neste
    // ambiente, mesmo para uma consulta processada em dezenas de ms no
    // Postgres (`x-envoy-upstream-service-time` confirmado nos headers).
    // Sem staleTime, alternar entre os MESMOS filtros (ex.: ligar/desligar
    // um Status, ou abrir um contato e voltar para a lista) sempre refazia
    // as 2 requests do zero, mesmo revisitando uma combinação vista há
    // segundos. 15s é curto o bastante para nunca deixar um resultado
    // "antigo" de verdade visível (mutations locais já invalidam
    // explicitamente via invalidarCacheContatos, que nunca é bloqueado por
    // staleTime), mas evita o retrabalho na oscilação rápida mais comum.
    staleTime: 15_000,
    queryFn: async ({ signal }) => {
      const q = aplicarFiltrosContatos(
        supabase.from("contatos").select("id", { count: "exact", head: true }).abortSignal(signal),
      );
      const { count, error } = await q;
      if (error) throw error;
      return count ?? 0;
    },
  });

  const queryFiltros = { page, pageSize, ...filtrosSemPagina };

  const {
    data: contatosPageServer = [],
    isLoading: rowsLoading,
    isError: rowsError,
    isRefetching: rowsRefetchingServer,
    refetch: refetchRows,
  } = useQuery({
    queryKey: ["contatos", "page", queryFiltros],
    // Mesmo racional acima: dispensa o request server-side quando o caminho
    // rápido client-side está ativo.
    enabled: !elegivelParaFastPath,
    placeholderData: keepPreviousData,
    // Mesmo staleTime curto e mesmo racional da query de total acima.
    staleTime: 15_000,
    // Extensão Chrome grava direto no Supabase nesta mesma tabela — sem isso,
    // quem mantém esta lista aberta só veria mudanças da extensão após F5
    // (achado da auditoria de publicação). `refetchOnWindowFocus` só refaz a
    // busca quando os dados já estão "stale" — dentro da janela de 15s acima
    // do último fetch bem-sucedido, voltar o foco para a aba não dispara uma
    // request nova (mesmo assim, nunca mais que 15s de atraso possível).
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      // Colunas explícitas (não select("*")) — mesmo conjunto do tipo `Contato`
      // usado por esta tela, evitando transferir colunas que a listagem não lê.
      let q = aplicarFiltrosContatos(
        supabase.from("contatos").select(CONTATOS_SELECT_COLUNAS).abortSignal(signal),
      );

      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;
      // Em "Atividades de hoje", mostra os follow-ups mais atrasados primeiro.
      if (view === "atividades-hoje") q = q.order("proximo_followup").order("nome");
      else q = q.order("nome").order("id");
      const { data, error } = await q.range(from, to);
      if (error) throw error;
      return data as Contato[];
    },
  });

  // Dataset compacto do caminho rápido — só busca quando elegivelParaFastPath
  // está ativo (`enabled`), e reaproveita o MESMO conjunto de colunas da query
  // paginada acima (CONTATOS_SELECT_COLUNAS), nunca select("*") (medido ao vivo:
  // ~4.298 linhas × 27 colunas ≈ 3,5MB / ~2s). `fetchAllRows` prefixa a chave
  // com "contatos", então `invalidarCacheContatos` (cacheKeys.ts) já cobre esta
  // query automaticamente — nenhuma invalidação nova precisa ser adicionada.
  // staleTime mais longo que a query server-side (2min vs 15s): o custo de
  // recarregar as ~4.300 linhas é bem maior que o de um total/página, então só
  // vale a pena refazer com menos frequência; mutations locais continuam
  // invalidando explicitamente, então isto nunca esconde uma edição do próprio
  // usuário — só atrasa em até 2min o reflexo de uma escrita externa (ex.:
  // extensão do LinkedIn), mesma janela de tolerância já aceita em outras
  // páginas que usam fetchAllRows (Dashboard, Empresas etc.).
  const {
    data: contatosCompacto = [],
    isLoading: compactoLoading,
    isError: compactoError,
    isFetching: compactoFetching,
    refetch: refetchCompacto,
  } = useQuery({
    queryKey: ["contatos", "compacto"],
    enabled: elegivelParaFastPath,
    staleTime: 2 * 60_000,
    // `parallelCount` (auditoria de performance transversal, opt-in — ver
    // fetchAll.ts): única chamada deste repositório que usa a opção — dataset
    // realmente grande (4.298 linhas/5 páginas hoje), onde isolar a contagem
    // num HEAD em paralelo com a 1ª página de dados mediu ganho real no mount
    // frio. Nenhuma outra tela usa esta opção — tabelas pequenas não pagam o
    // request extra que essa troca introduz.
    queryFn: () =>
      fetchAllRows<Contato>("contatos", CONTATOS_SELECT_COLUNAS, undefined, {
        parallelCount: true,
      }),
  });

  // Filtra/ordena em memória sobre o dataset compacto — mesma semântica do
  // servidor: busca ilike (nome/cargo/email/empresa, case-insensitive e
  // SENSÍVEL a acento, sem normalização NFD — Postgres ILIKE não faz unaccent
  // aqui, ver format.ts) e status/prioridade combinando como OU (.in()),
  // exatamente como aplicarFiltrosContatos. Ordenação nome→id via localeCompare
  // (mesmo critério visual do .order("nome").order("id") server-side).
  const buscaLower = buscaSan.toLowerCase();
  const contatosFastPath = useMemo(() => {
    if (!elegivelParaFastPath) return null;
    let rows = contatosCompacto;
    if (buscaSan) {
      rows = rows.filter(
        (c) =>
          c.nome.toLowerCase().includes(buscaLower) ||
          (c.cargo ?? "").toLowerCase().includes(buscaLower) ||
          (c.email ?? "").toLowerCase().includes(buscaLower) ||
          (c.empresa_id ? empresaIdsDaBusca.includes(c.empresa_id) : false),
      );
    }
    if (fStatusList.length > 0) rows = rows.filter((c) => fStatusList.includes(c.status));
    if (fPrioList.length > 0) rows = rows.filter((c) => fPrioList.includes(c.prioridade));
    return [...rows].sort((a, b) => a.nome.localeCompare(b.nome) || a.id.localeCompare(b.id));
  }, [
    elegivelParaFastPath,
    contatosCompacto,
    buscaSan,
    buscaLower,
    empresaIdsDaBusca,
    fStatusList,
    fPrioList,
  ]);

  const contatosPageFastPath = useMemo(() => {
    if (!contatosFastPath) return [];
    const from = (page - 1) * pageSize;
    return contatosFastPath.slice(from, from + pageSize);
  }, [contatosFastPath, page, pageSize]);

  // Une os dois caminhos — o restante do componente (tabela, paginação,
  // cabeçalho "X contatos") usa sempre estes nomes, sem saber qual caminho
  // está ativo.
  const totalCount = elegivelParaFastPath ? (contatosFastPath?.length ?? 0) : totalCountServer;
  const contatosPage = elegivelParaFastPath ? contatosPageFastPath : contatosPageServer;
  const isLoading = elegivelParaFastPath ? compactoLoading : rowsLoading || totalLoading;
  const isError = elegivelParaFastPath ? compactoError : rowsError || totalError;
  const rowsRefetching = elegivelParaFastPath ? compactoFetching : rowsRefetchingServer;
  function refetchListaAtual() {
    if (elegivelParaFastPath) refetchCompacto();
    else {
      refetchRows();
      refetchTotal();
    }
  }
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

  // Corrige a página se um filtro reduziu o total abaixo da página atual.
  useEffect(() => {
    if (page > totalPages) setPage(totalPages);
  }, [totalPages, page]);

  // "Próximo contato sugerido" (item 7): só busca contatos "Não conectado" das empresas
  // que aparecem na página atual de "Atividades de hoje" — nunca a base inteira.
  const empresaIdsPagina = useMemo(
    () =>
      Array.from(new Set(contatosPage.map((c) => c.empresa_id).filter((id): id is string => !!id))),
    [contatosPage],
  );
  const { data: naoAbordadosPorEmpresa = {} } = useQuery({
    queryKey: ["contatos-nao-abordados-por-empresa", empresaIdsPagina],
    enabled: view === "atividades-hoje" && empresaIdsPagina.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select("id,nome,empresa_id,status,prioridade,senioridade,area,linkedin,cargo")
        .eq("status", "Não conectado")
        .in("empresa_id", empresaIdsPagina);
      if (error) throw error;
      const porEmpresa: Record<string, typeof data> = {};
      for (const c of data ?? []) {
        const key = c.empresa_id as string;
        (porEmpresa[key] ??= []).push(c);
      }
      return porEmpresa;
    },
  });

  const { data: semEmpresaCount = 0 } = useQuery({
    queryKey: ["contatos-sem-empresa-count"],
    queryFn: async () => {
      const { count, error } = await supabase
        .from("contatos")
        .select("id", { count: "exact", head: true })
        .is("empresa_id", null);
      if (error) throw error;
      return count ?? 0;
    },
  });
  const pagedIds = useMemo(() => contatosPage.map((c) => c.id), [contatosPage]);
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
    mutationFn: async ({
      payload,
      statusAnterior,
    }: {
      payload: Partial<Contato>;
      /** Status capturado quando o diálogo abriu — undefined em cadastro novo (nunca há transição a registrar). */
      statusAnterior?: string;
    }) => {
      if (!payload.nome?.trim()) throw new Error("Nome é obrigatório");
      if (!payload.cargo?.trim()) throw new Error("Cargo é obrigatório");
      if (!payload.empresa_id) throw new Error("Empresa é obrigatória");
      // Mesma normalização de contatos/$id.tsx (edição inline do mesmo campo,
      // `salvarCampo("email", { email: trimmed || null })`) — nunca grava
      // string vazia (achado da revisão desta auditoria: `?.trim()` sozinho
      // preservava "" em vez de virar null, divergindo do padrão já usado em
      // todo o resto do CRM para campo opcional ausente). `null` explícito
      // (em vez de `undefined`/chave omitida) também é o que permite limpar
      // um e-mail já salvo ao editar — omitir a chave manteria o valor antigo.
      const emailNormalizado = payload.email?.trim() || null;
      if (emailNormalizado && !isValidEmail(emailNormalizado))
        throw new Error("E-mail em formato inválido");
      const cargoNovo = payload.cargo.trim();
      // Área é sugerida automaticamente pelo cargo (preenchimento inicial no
      // ContatoDialog, com botão "Sugerir" para recalcular a qualquer momento),
      // mas a escolha do usuário é sempre respeitada aqui — nunca sobrescrevemos
      // o que foi submetido no formulário. Só usamos a inferência como último
      // recurso se o campo chegar vazio (ex.: import direto sem passar pelo diálogo).
      const area = payload.area?.trim() || inferirAreaPorCargo(cargoNovo);
      const senioridade =
        payload.senioridade?.trim() ||
        classificarSenioridadeContato({
          cargo: payload.cargo,
          areaOriginal: area,
          observacoes: payload.observacoes,
        });
      const clean = protegerPatchServicosProduto(
        protegerPatchPerdaMotivos({
          ...payload,
          nome: payload.nome.trim(),
          cargo: payload.cargo.trim(),
          // Mesmo valor já normalizado/validado acima — nunca uma segunda
          // derivação divergente do que foi checado.
          email: emailNormalizado,
          // Mesmo padrão (achado da auditoria global): telefone/observações
          // digitados e depois apagados viravam "" em vez de null.
          telefone: payload.telefone || null,
          observacoes: payload.observacoes || null,
          area,
          senioridade,
        }),
      );
      // Cadastro/edição têm muitos outros campos além de Serviço/Produto —
      // nunca bloquear o salvamento inteiro só porque este campo ainda não
      // está disponível (diferente de fieldMut, onde um patch vazio é o
      // próprio pedido inteiro). Em vez disso, avisa separadamente no
      // onSuccess quando o usuário de fato selecionou algo que não pôde ser
      // persistido — nunca finge que foi salvo.
      const servicosProdutosBloqueado =
        !SERVICOS_PRODUTOS_DISPONIVEL && (payload.servicos_produtos?.length ?? 0) > 0;
      if (payload.id) {
        // Achado da auditoria de integridade do histórico (2026-08-13): este
        // diálogo grava Status como campo comum de edição — precisa do MESMO
        // caminho de fieldMut (CAS + registro em historico_transicoes_status),
        // nunca um `.update()` direto, ou a troca de status feita por aqui
        // nunca aparece no funil/tempo-por-etapa do Controle BI.
        const statusMudou =
          clean.status !== undefined &&
          statusAnterior !== undefined &&
          clean.status !== statusAnterior;
        await atualizarContatoComTransicaoStatus(supabase, {
          id: payload.id,
          patch: clean,
          transicao: statusMudou
            ? {
                statusAnterior: statusAnterior as string,
                statusNovo: clean.status as string,
                empresaId: clean.empresa_id ?? null,
                origemAlteracao: "pagina_contato",
              }
            : undefined,
        });
      } else {
        // Auditoria de BI (2026-08-14): cadastro novo não registrava o status
        // inicial no histórico — um contato criado já em "Convite enviado"/
        // "Conectado" (ex.: retomando um contato externo à extensão) não
        // deixava rastro dessa entrada, subcontando a origem real do funil
        // (Seção 18 da auditoria). `statusAnterior: null` é o próprio fato —
        // nunca inventa uma etapa anterior que o contato não teve no CRM.
        const { data, error } = await supabase
          .from("contatos")
          .insert(clean as never)
          .select("id")
          .single();
        if (error) throw error;
        if (clean.status) {
          await registrarTransicaoStatus(supabase, {
            contatoId: (data as { id: string }).id,
            empresaId: clean.empresa_id ?? null,
            statusAnterior: null,
            statusNovo: clean.status as string,
            origemAlteracao: "pagina_contato",
          });
        }
      }
      return { servicosProdutosBloqueado };
    },
    onSuccess: (resultado) => {
      invalidarCacheContatos(qc);
      toast.success("Contato salvo");
      if (resultado?.servicosProdutosBloqueado) {
        toast.warning(
          "Serviço/Produto ainda não pôde ser salvo neste ambiente (migration pendente).",
        );
      }
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar o contato.")),
  });

  const fieldMut = useMutation({
    mutationFn: async ({
      id,
      patch,
      historicoStatusAnterior,
      empresaId,
    }: {
      id: string;
      patch: Partial<Contato>;
      historicoStatusAnterior?: string;
      empresaId?: string | null;
    }) => {
      const patchProtegido = protegerPatchServicosProduto(protegerPatchPerdaMotivos(patch));
      garantirPatchNaoVazio(patch, patchProtegido);
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: patchProtegido,
        transicao:
          historicoStatusAnterior !== undefined && patch.status
            ? {
                statusAnterior: historicoStatusAnterior,
                statusNovo: patch.status,
                empresaId: empresaId ?? null,
                origemAlteracao: "pagina_contato",
              }
            : undefined,
      });
    },
    // Update OTIMISTA (achado real de performance, 2026-08-22 — pedido
    // explícito): sem isto, todo dropdown inline (status/prioridade/
    // responsável/área/senioridade/canal/follow-up/empresa) só refletia a
    // troca depois de um round-trip completo (grava -> invalida -> refetch),
    // o que em rede lenta parecia "travar"/"não registrar na hora" a cada
    // clique. Agora a página da linha muda na hora do clique; o refetch de
    // invalidarCacheContatos (onSuccess) continua rodando por trás para
    // corrigir qualquer divergência real (ex.: cadência recalculada no
    // servidor) — nunca finge que o servidor confirmou antes de confirmar,
    // só antecipa a UI enquanto a confirmação real está em voo.
    // Snapshot/rollback só DESTA linha (bug real corrigido, 2026-08-27 —
    // auditoria sistêmica): a versão anterior tirava o snapshot do ARRAY
    // inteiro da página. Como `salvandoCampo` trava por contato+campo (nunca
    // a página inteira), duas edições em contatos DIFERENTES podem estar em
    // voo ao mesmo tempo — se a 1ª falhasse e restaurasse a página inteira,
    // apagaria de volta a atualização otimista (ainda em voo ou já
    // confirmada) da 2ª. Mesmo padrão já usado em oportunidades.tsx:moveMut.
    onMutate: async ({ id, patch }) => {
      const chavePagina = ["contatos", "page", queryFiltros] as const;
      const linhaAnterior =
        qc.getQueryData<Contato[]>(chavePagina)?.find((c) => c.id === id) ?? null;
      qc.setQueryData<Contato[]>(chavePagina, (old) =>
        old?.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      );
      return { id, linhaAnterior, chavePagina };
    },
    onError: (e: Error, _vars, context) => {
      if (context?.linhaAnterior) {
        const linhaAnterior = context.linhaAnterior;
        qc.setQueryData<Contato[]>(context.chavePagina, (old) =>
          old?.map((c) => (c.id === context.id ? linhaAnterior : c)),
        );
      }
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração."));
    },
    onSuccess: () => {
      invalidarCacheContatos(qc);
      toast.success("Salvo");
    },
  });

  // Estado de salvamento por CONTATO+CAMPO (nunca por página/mutation inteira)
  // — salvar o Serviço/Produto do contato A nunca desabilita o Status do
  // contato B, nem de nenhum outro campo do próprio A.
  const salvandoCampo = usePendingKeys();
  function salvarCampo(
    contatoId: string,
    campo: string,
    patch: Partial<Contato>,
    extra?: { historicoStatusAnterior?: string; empresaId?: string | null },
  ) {
    const chave = `${contatoId}:${campo}`;
    salvandoCampo.add(chave);
    fieldMut.mutate(
      { id: contatoId, patch, ...extra },
      { onSettled: () => salvandoCampo.remove(chave) },
    );
  }

  // Mutation centralizada (src/hooks/useExcluirContato.ts) — reutilizada
  // também no perfil do contato e nos cards da página da empresa. Nunca
  // duplicar o `.delete()` de contatos em outro lugar.
  const delMut = useExcluirContato();

  const bulkDelMut = useMutation({
    mutationFn: async (ids: string[]) => {
      const { error } = await supabase.from("contatos").delete().in("id", ids);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheContatos(qc);
      toast.success("Contatos removidos");
      setSelected(new Set());
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível excluir os contatos selecionados.")),
  });

  const isAtividadesView = view === "atividades-hoje";
  const colSpanTabela = isAtividadesView ? 11 : 9;

  // Chips de filtro ativo — uma única lista derivada da MESMA fonte de verdade
  // (search/URL) usada pelos cabeçalhos e pelo Card do topo. Substitui os dois
  // banners ad hoc que existiam antes (achado da auditoria: "Filtro do
  // Dashboard" e "Filtrando empresa" eram blocos JSX distintos e divergentes
  // para o mesmo conceito de "filtro ativo").
  const chips = useMemo(() => {
    const list: { key: string; label: string; onRemove: () => void }[] = [];
    // Cada opção selecionada de um campo cumulativo é o SEU PRÓPRIO chip — removível
    // individualmente, sem afetar as demais opções do mesmo campo (Parte 1 do pedido).
    fPrioList.forEach((v) =>
      list.push({
        key: `prioridade-${v}`,
        label: `Prioridade: ${v}`,
        onRemove: () => toggleFiltroLista("prioridade", fPrioList, v),
      }),
    );
    fStatusList.forEach((v) =>
      list.push({
        key: `status-${v}`,
        label: `Status: ${v}`,
        onRemove: () => toggleFiltroLista("status", fStatusList, v),
      }),
    );
    fEmpresaList.forEach((v) =>
      list.push({
        key: `empresa-${v}`,
        label: `Empresa: ${empresaMap[v] ?? "—"}`,
        onRemove: () => toggleFiltroLista("empresaId", fEmpresaList, v),
      }),
    );
    fAreaList.forEach((v) =>
      list.push({
        key: `area-${v}`,
        label: `Área: ${v}`,
        onRemove: () => toggleFiltroLista("area", fAreaList, v),
      }),
    );
    fRespList.forEach((v) =>
      list.push({
        key: `resp-${v}`,
        label: `Responsável: ${v === "none" ? "Sem responsável" : (respMap[v] ?? "—")}`,
        onRemove: () => toggleFiltroLista("responsavelId", fRespList, v),
      }),
    );
    if (fSen !== "all")
      list.push({
        key: "nivel",
        label: `Nível: ${fSen}`,
        onRemove: () => setFiltro({ nivel: undefined }),
      });
    if (fCanal !== "all")
      list.push({
        key: "canal",
        label: `Canal: ${fCanal}`,
        onRemove: () => setFiltro({ canal: undefined }),
      });
    if (fOrigem !== "all")
      list.push({
        key: "origem",
        label: `Origem: ${fOrigem}`,
        onRemove: () => setFiltro({ origem: undefined }),
      });
    if (search.linkedin)
      list.push({
        key: "linkedin",
        label: search.linkedin === "com" ? "Com LinkedIn" : "Sem LinkedIn",
        onRemove: () => setFiltro({ linkedin: undefined }),
      });
    if (search.followup) {
      const presetLabel =
        FOLLOWUP_PRESETS.find((p) => p.value === search.followup)?.label ?? search.followup;
      list.push({
        key: "followup",
        label: `Follow-up: ${presetLabel}`,
        onRemove: () =>
          setFiltro({ followup: undefined, followupDe: undefined, followupAte: undefined }),
      });
    }
    if (fSemEmpresa)
      list.push({
        key: "sem-empresa",
        label: "Sem empresa vinculada",
        onRemove: () => setFiltro({ semEmpresa: undefined }),
      });
    // Chip de "view" removido: o próprio ViewSelector já mostra a visão ativa
    // no botão ("Visão: X") — um chip repetiria a mesma informação (achado da
    // limpeza de interface). "Limpar todos" continua voltando view para todos.
    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    fPrioList,
    fStatusList,
    fEmpresaList,
    fAreaList,
    fRespList,
    fSen,
    fCanal,
    fOrigem,
    search.linkedin,
    search.followup,
    fSemEmpresa,
    view,
    empresaMap,
    respMap,
  ]);

  function limparTodosFiltros() {
    setFiltro({
      status: undefined,
      prioridade: undefined,
      empresaId: undefined,
      area: undefined,
      nivel: undefined,
      responsavelId: undefined,
      canal: undefined,
      origem: undefined,
      linkedin: undefined,
      followup: undefined,
      followupDe: undefined,
      followupAte: undefined,
      view: undefined,
      semEmpresa: undefined,
    });
  }

  function copyList() {
    // Regra permanente de exportação (docs/claude/importacao-exportacao.md):
    // exclui somente Status e Prioridade — este ponto ainda os incluía
    // (achado documentado como "[PENDENTE DE AJUSTE DE CÓDIGO]", corrigido
    // na auditoria global). Mesma exclusão aplicada em importar.tsx.
    const rows = contatosPage.map((c) => {
      const emp = empresaMap[c.empresa_id ?? ""] ?? "";
      return `${emp} | ${c.nome} | ${c.cargo} | ${c.linkedin ?? ""}`;
    });
    const text = ["Empresa | Nome | Cargo | LinkedIn", ...rows].join("\n");
    navigator.clipboard.writeText(text);
    toast.success(`${contatosPage.length} contatos copiados (página atual)`);
  }

  // Colunas redimensionáveis por arraste, estilo Excel (2026-08-22, pedido
  // explícito) — larguras persistidas por navegador (ver useResizableColumns).
  const {
    widths: colWidths,
    registerCol,
    startResize,
    onPointerMove: onResizeMove,
    onPointerUp: onResizeUp,
    colunaArrastando,
  } = useResizableColumns("col-widths:contatos", {
    contato: 180,
    empresa: 220,
    cargo: 260,
    servico: 130,
    status: 140,
    prioridade: 110,
    responsavel: 140,
    followup: 200,
  });

  // Bundle de ações ESTÁVEL (mesma referência entre renders) para <ContatoRow>
  // — auditoria de performance, 2026-09-05: sem isto, `memo(ContatoRow)` nunca
  // bloqueia nada, porque `salvarCampo`/`toggleOne`/`setFiltro`/etc. são
  // funções recriadas a cada render de ContatosPage, então toda prop de
  // função "parece" nova. Padrão do ref (mesmo já usado em
  // DebouncedSearchInput: `onDebouncedChangeRef`) — a referência do objeto
  // `actions` retornado por `useRef` nunca muda, mas cada método sempre lê a
  // versão mais recente da lógica real via `latestRef.current`, então nunca
  // fica com closure velha (ex.: `selected`/`conflitoEmpresa` de 2 renders atrás).
  const latestRowLogicRef = useRef({
    toggleOne,
    salvarCampo,
    setFiltro,
    conflitoEmpresa,
    setPerdaPendente,
    setEditing,
    setStatusAoAbrirEdicao,
    setOpenDlg,
    setToDelete,
  });
  latestRowLogicRef.current = {
    toggleOne,
    salvarCampo,
    setFiltro,
    conflitoEmpresa,
    setPerdaPendente,
    setEditing,
    setStatusAoAbrirEdicao,
    setOpenDlg,
    setToDelete,
  };
  const rowActions = useRef<ContatoRowActions>({
    onToggle: (id) => latestRowLogicRef.current.toggleOne(id),
    onSalvarCampo: (contatoId, campo, patch, extra) =>
      latestRowLogicRef.current.salvarCampo(contatoId, campo, patch, extra),
    onFiltrarEmpresa: (empresaId) => latestRowLogicRef.current.setFiltro({ empresaId }),
    onFiltrarCargo: (cargo) => latestRowLogicRef.current.setFiltro({ q: cargo || undefined }),
    onMudarStatus: (c, v) => {
      const { conflitoEmpresa, setPerdaPendente, salvarCampo } = latestRowLogicRef.current;
      if (v === "Perdido") {
        const patch = aplicarRegraFollowupPorStatus(c, v);
        setPerdaPendente({
          id: c.id,
          patch,
          statusAnterior: c.status,
          empresaId: c.empresa_id,
        });
        return;
      }
      conflitoEmpresa.solicitarTransicao(
        { contatoId: c.id, empresaId: c.empresa_id, novoStatus: v },
        () => {
          const patch = aplicarRegraFollowupPorStatus(c, v);
          salvarCampo(c.id, "status", patch, {
            historicoStatusAnterior: c.status,
            empresaId: c.empresa_id,
          });
        },
      );
    },
    onEdit: (c) => {
      const { setEditing, setStatusAoAbrirEdicao, setOpenDlg } = latestRowLogicRef.current;
      setEditing(c);
      setStatusAoAbrirEdicao(c.status);
      setOpenDlg(true);
    },
    onDelete: (c) => latestRowLogicRef.current.setToDelete(c),
  }).current;

  return (
    <PageShell>
      <PageHeader
        title={
          view === "alta-prioridade-sem-abordagem"
            ? "Contatos de alta prioridade sem abordagem"
            : "Contatos"
        }
        description={
          isLoading
            ? "Carregando contatos…"
            : isError
              ? "Erro ao carregar contatos — tente atualizar a página."
              : view === "alta-prioridade-sem-abordagem"
                ? "Contatos prioritários que ainda não receberam primeira abordagem."
                : `${totalCount.toLocaleString("pt-BR")} contatos · ${contatosPage.length} exibidos`
        }
        actions={
          <>
            <Button
              variant="outline"
              onClick={copyList}
              title="Copia apenas os contatos da página atual"
            >
              <Copy className="h-4 w-4 mr-1" /> Copiar página atual
            </Button>
            <Dialog
              open={openDlg}
              onOpenChange={(o) => {
                setOpenDlg(o);
                if (!o) {
                  setEditing(null);
                  setStatusAoAbrirEdicao(undefined);
                }
              }}
            >
              <DialogTrigger asChild>
                <Button
                  onClick={() => {
                    setEditing({ ...EMPTY });
                    setStatusAoAbrirEdicao(undefined);
                  }}
                >
                  <Plus className="h-4 w-4 mr-1" /> Novo contato
                </Button>
              </DialogTrigger>
              <ContatoDialog
                value={editing}
                onChange={setEditing}
                empresas={empresas}
                responsaveis={responsaveis}
                onSubmit={() =>
                  editing &&
                  saveMut.mutate({ payload: editing, statusAnterior: statusAoAbrirEdicao })
                }
                saving={saveMut.isPending}
              />
            </Dialog>
          </>
        }
      />

      <ActiveFiltersRow className="mb-3" filtros={chips} onClearAll={limparTodosFiltros} />

      {semEmpresaCount > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          <button
            type="button"
            onClick={() => setFiltro({ semEmpresa: "1" })}
            aria-pressed={fSemEmpresa}
            className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-warning/15 text-warning-foreground border border-warning/40 hover:bg-warning/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
          >
            <AlertTriangle className="h-4 w-4" /> {semEmpresaCount} contato(s) sem empresa vinculada
            — clique para filtrar
          </button>
        </div>
      )}

      <div className="mb-3">
        <ViewSelector
          views={VIEWS}
          value={view}
          onChange={(v) => setFiltro({ view: v === "todos" ? undefined : v })}
        />
      </div>

      {/* Empresa/Status/Prioridade/Área/Responsável saíram da faixa fixa: já são
          filtráveis pelo cabeçalho de cada coluna (FilterableColumnHeader, abaixo) e
          aparecem como chip quando ativos (achado da auditoria de interface
          executiva). Senioridade e Canal não têm equivalente em coluna/aba — ficam
          em "Filtros adicionais", não removidos. LinkedIn e Próx. follow-up
          continuam só no cabeçalho da coluna, como já era. */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <DebouncedSearchInput
          className="max-w-sm"
          placeholder="Buscar nome, cargo, empresa…"
          value={buscaDebounced}
          onDebouncedChange={(v) => setFiltro({ q: v.trim() ? v : undefined })}
        />
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) {
              setDraftNivel(fSen);
              setDraftCanal(fCanal);
              setDraftOrigem(fOrigem);
            }
            setOptFiltersOpen(o);
          }}
          activeCount={
            (fSen !== "all" ? 1 : 0) + (fCanal !== "all" ? 1 : 0) + (fOrigem !== "all" ? 1 : 0)
          }
          onApply={() =>
            setFiltro({
              nivel: draftNivel === "all" ? undefined : draftNivel,
              canal: draftCanal === "all" ? undefined : draftCanal,
              origem: draftOrigem === "all" ? undefined : draftOrigem,
            })
          }
          onClear={() => setFiltro({ nivel: undefined, canal: undefined, origem: undefined })}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-senioridade">Senioridade</Label>
            <Select value={draftNivel} onValueChange={setDraftNivel}>
              <SelectTrigger id="opt-filtro-senioridade">
                <SelectValue placeholder="Senioridade" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas</SelectItem>
                {SENIORIDADES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-canal">Canal</Label>
            <Select value={draftCanal} onValueChange={setDraftCanal}>
              <SelectTrigger id="opt-filtro-canal">
                <SelectValue placeholder="Canal" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os canais</SelectItem>
                {CANAIS_CONVERSA.map((c) => (
                  <SelectItem key={c} value={c}>
                    {c}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-origem">Origem do lead</Label>
            <Select value={draftOrigem} onValueChange={setDraftOrigem}>
              <SelectTrigger id="opt-filtro-origem">
                <SelectValue placeholder="Origem do lead" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as origens</SelectItem>
                {FONTES.map((f) => (
                  <SelectItem key={f} value={f}>
                    {f}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </OptionalFilters>
      </div>

      <BulkActionBar
        count={selected.size}
        label="contato"
        onClear={() => setSelected(new Set())}
        onDeleteConfirmed={(onDone) =>
          bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })
        }
        isPending={bulkDelMut.isPending}
      />

      {/* Esta tabela tem colunas redimensionáveis pelo usuário — pode
          legitimamente ficar mais larga que o viewport, isso é o PROPÓSITO
          do recurso, não um bug. DataTableShell/DataTableScrollArea (núcleo
          compartilhado com Empresas/Negócios) contêm a rolagem horizontal E
          vertical AQUI, nunca na página, e fazem o cabeçalho sticky
          funcionar de verdade (ver ui/table.tsx). */}
      <DataTableShell>
        <DataTableScrollArea>
          <Table className="table-fixed">
            <colgroup>
              {/* Progressive disclosure por largura real do container (redesign
                "Precision Enterprise", P2 — Contatos em 1366px): Contato,
                Empresa, Status, Próxima ação e Ações nunca escondem — são o
                núcleo operacional da grade. Responsável entra a partir de
                ~1366px (achado real: antes ficava fora da viewport nessa
                largura, exigindo scroll horizontal só para ver quem é o
                responsável). Prioridade/Cargo-Área/Serviço-Produto entram
                progressivamente em containers mais largos — nunca reduzimos
                fonte para caber (@container em PageShell.tsx, não media query,
                pois a largura real disponível depende da sidebar, não do
                viewport). */}
              <col style={{ width: 32 }} />
              <col ref={registerCol("contato")} style={{ width: colWidths.contato }} />
              <col ref={registerCol("empresa")} style={{ width: colWidths.empresa }} />
              <col
                ref={registerCol("cargo")}
                style={{ width: colWidths.cargo }}
                className="hidden @[1440px]:table-column"
              />
              <col
                ref={registerCol("servico")}
                style={{ width: colWidths.servico }}
                className="hidden @[1480px]:table-column"
              />
              <col ref={registerCol("status")} style={{ width: colWidths.status }} />
              {isAtividadesView && <col style={{ width: 140 }} />}
              <col
                ref={registerCol("prioridade")}
                style={{ width: colWidths.prioridade }}
                className="hidden @[1200px]:table-column"
              />
              <col
                ref={registerCol("responsavel")}
                style={{ width: colWidths.responsavel }}
                className="hidden @[1000px]:table-column"
              />
              <col ref={registerCol("followup")} style={{ width: colWidths.followup }} />
              {isAtividadesView && <col style={{ width: 110 }} />}
              <col style={{ width: 64 }} />
            </colgroup>
            <TableHeader>
              <TableRow>
                <TableHead className="w-8">
                  <Checkbox
                    checked={allPagedSelected}
                    aria-label="Selecionar todos"
                    onCheckedChange={toggleAll}
                  />
                </TableHead>
                <TableHead className="relative">
                  <FilterableColumnHeader
                    label="Contato"
                    active={Boolean(search.linkedin)}
                    onClear={() => setFiltro({ linkedin: undefined })}
                  >
                    {(close) => (
                      <SelectFilterList
                        value={search.linkedin ?? "all"}
                        options={[
                          { value: "all", label: "Todos" },
                          { value: "com", label: "Com LinkedIn" },
                          { value: "sem", label: "Sem LinkedIn" },
                        ]}
                        onSelect={(v) => {
                          setFiltro({ linkedin: v === "all" ? undefined : (v as "com" | "sem") });
                          close();
                        }}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("contato")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "contato"}
                  />
                </TableHead>
                <TableHead className="relative">
                  <FilterableColumnHeader
                    label="Empresa"
                    active={fEmpresaList.length > 0}
                    onClear={() => setFiltro({ empresaId: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fEmpresaList}
                        options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                        onToggle={(v) => toggleFiltroLista("empresaId", fEmpresaList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("empresa")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "empresa"}
                  />
                </TableHead>
                <TableHead className="relative hidden @[1440px]:table-cell">
                  <FilterableColumnHeader
                    label="Cargo / Área"
                    active={fAreaList.length > 0}
                    onClear={() => setFiltro({ area: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fAreaList}
                        options={AREA_OPTIONS}
                        onToggle={(v) => toggleFiltroLista("area", fAreaList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("cargo")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "cargo"}
                  />
                </TableHead>
                <TableHead className="relative hidden @[1480px]:table-cell">
                  <FilterableColumnHeader
                    label="Serviço/Produto"
                    active={fServicoProdutoList.length > 0}
                    onClear={() => setFiltro({ servicoProduto: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fServicoProdutoList}
                        options={[
                          { value: "none", label: "Não definido" },
                          ...SERVICOS_PRODUTOS_CONTATO.map((s) => ({ value: s, label: s })),
                        ]}
                        onToggle={(v) =>
                          toggleFiltroLista("servicoProduto", fServicoProdutoList, v)
                        }
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("servico")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "servico"}
                  />
                </TableHead>
                <TableHead className="relative">
                  <FilterableColumnHeader
                    label="Status"
                    active={fStatusList.length > 0}
                    onClear={() => setFiltro({ status: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fStatusList}
                        options={STATUS_CONTATO.map((s) => ({ value: s, label: s }))}
                        onToggle={(v) => toggleFiltroLista("status", fStatusList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("status")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "status"}
                  />
                </TableHead>
                {isAtividadesView && <TableHead>Atividade</TableHead>}
                <TableHead className="relative hidden @[1200px]:table-cell">
                  <FilterableColumnHeader
                    label="Prioridade"
                    active={fPrioList.length > 0}
                    onClear={() => setFiltro({ prioridade: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fPrioList}
                        options={PRIORIDADE_CONTATO.map((p) => ({ value: p, label: p }))}
                        onToggle={(v) => toggleFiltroLista("prioridade", fPrioList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("prioridade")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "prioridade"}
                  />
                </TableHead>
                <TableHead className="relative hidden @[1000px]:table-cell">
                  <FilterableColumnHeader
                    label="Responsável"
                    active={fRespList.length > 0}
                    onClear={() => setFiltro({ responsavelId: undefined })}
                  >
                    {() => (
                      <MultiSelectFilterList
                        values={fRespList}
                        options={[
                          { value: "none", label: "Sem responsável" },
                          ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                        ]}
                        onToggle={(v) => toggleFiltroLista("responsavelId", fRespList, v)}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("responsavel")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "responsavel"}
                  />
                </TableHead>
                <TableHead className="relative">
                  <FilterableColumnHeader
                    label="Próx. follow-up"
                    active={Boolean(search.followup)}
                    onClear={() =>
                      setFiltro({
                        followup: undefined,
                        followupDe: undefined,
                        followupAte: undefined,
                      })
                    }
                  >
                    {(close) => (
                      <FollowupFilterContent
                        value={search.followup}
                        de={search.followupDe}
                        ate={search.followupAte}
                        onSelect={(preset) => {
                          setFiltro({
                            followup: preset,
                            followupDe: undefined,
                            followupAte: undefined,
                          });
                          if (preset !== "personalizado") close();
                        }}
                        onCustomRange={(de, ate) => {
                          setFiltro({
                            followup: "personalizado",
                            followupDe: de,
                            followupAte: ate,
                          });
                          close();
                        }}
                      />
                    )}
                  </FilterableColumnHeader>
                  <ColumnResizeHandle
                    onPointerDown={startResize("followup")}
                    onPointerMove={onResizeMove}
                    onPointerUp={onResizeUp}
                    arrastando={colunaArrastando === "followup"}
                  />
                </TableHead>
                {isAtividadesView && <TableHead>Atraso</TableHead>}
                <TableHead className="w-16">
                  <span className="sr-only">Ações</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow>
                  <TableCell
                    colSpan={colSpanTabela}
                    className="text-center text-muted-foreground py-8"
                  >
                    Carregando…
                  </TableCell>
                </TableRow>
              )}
              {isError && (
                <TableRow>
                  <TableCell colSpan={colSpanTabela} className="text-center text-destructive py-8">
                    Erro ao carregar contatos.{" "}
                    <button
                      type="button"
                      disabled={rowsRefetching}
                      onClick={() => {
                        refetchListaAtual();
                      }}
                      className="underline hover:no-underline disabled:opacity-50"
                    >
                      {rowsRefetching ? "Tentando…" : "Tentar novamente"}
                    </button>
                  </TableCell>
                </TableRow>
              )}
              {!isLoading && !isError && totalCount === 0 && (
                <TableRow>
                  <TableCell colSpan={colSpanTabela}>
                    <EmptyState
                      icon={Users}
                      title="Nenhum contato encontrado."
                      description="Ajuste os filtros ou cadastre um novo contato."
                    />
                  </TableCell>
                </TableRow>
              )}
              {contatosPage.map((c) => (
                <ContatoRow
                  key={c.id}
                  contato={c}
                  selected={selected.has(c.id)}
                  isDeleting={delMut.isPending && delMut.variables === c.id}
                  isAtividadesView={isAtividadesView}
                  empresaMap={empresaMap}
                  empresaOptions={empresaOptions}
                  responsavelOptions={responsavelOptions}
                  salvandoCampoHas={salvandoCampo.has}
                  proximoContatoSugerido={
                    isAtividadesView
                      ? getProximoContatoParaAbordagem(
                          naoAbordadosPorEmpresa[c.empresa_id ?? ""] ?? [],
                        )
                      : null
                  }
                  actions={rowActions}
                />
              ))}
            </TableBody>
          </Table>
        </DataTableScrollArea>
        <ListPagination
          page={page}
          totalPages={totalPages}
          totalItems={totalCount}
          pageSize={pageSize}
          onPageChange={setPage}
          pageSizeOptions={PAGE_SIZE_OPTIONS}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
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
            <AlertDialogTitle>Excluir contato?</AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete
                ? `Tem certeza de que deseja excluir permanentemente o contato "${toDelete.nome}"?`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={delMut.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={delMut.isPending}
              onClick={() => {
                // Só fecha no onSuccess (achado da auditoria global) — antes fechava
                // no mesmo clique, antes de saber se a exclusão teve sucesso.
                if (toDelete) delMut.mutate(toDelete.id, { onSuccess: () => setToDelete(null) });
              }}
            >
              {delMut.isPending ? "Excluindo…" : "Excluir contato"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={fieldMut.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendente) return;
          // Só fecha no onSuccess (achado da auditoria global) — antes fechava no
          // mesmo clique, antes de saber se a gravação teve sucesso.
          fieldMut.mutate(
            {
              id: perdaPendente.id,
              patch: {
                ...perdaPendente.patch,
                perda_motivos: motivos,
                motivo_perda: observacao,
                ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
              },
              historicoStatusAnterior: perdaPendente.statusAnterior,
              empresaId: perdaPendente.empresaId,
            },
            { onSuccess: () => setPerdaPendente(null) },
          );
        }}
      />

      <ConflitoEmpresaDialog
        open={conflitoEmpresa.dialogAberto}
        conflito={conflitoEmpresa.conflitoPendente}
        novoStatus={conflitoEmpresa.novoStatusPendente}
        onCancel={conflitoEmpresa.cancelar}
        onConfirm={conflitoEmpresa.confirmar}
      />
    </PageShell>
  );
}
