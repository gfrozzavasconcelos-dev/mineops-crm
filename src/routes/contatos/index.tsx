import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useExcluirContato } from "@/hooks/useExcluirContato";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { useResizableColumns, ColumnResizeHandle } from "@/hooks/useResizableColumns";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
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
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { BulkActionBar } from "@/components/BulkActionBar";
import { EmptyState } from "@/components/EmptyState";
import { ActivityBadge } from "@/components/ActivityBadge";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { toast } from "sonner";
import {
  Plus,
  Copy,
  AlertTriangle,
  X,
  ExternalLink,
  Filter,
  Users,
} from "lucide-react";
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
import { classificarSenioridadeContato } from "@/lib/crm/classify";
import { inferirAreaPorCargo } from "@/lib/crm/areaClassifier";
import { STATUS_CONVERSA_ATIVA, STATUS_ENCERRADO } from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos, comSelectPerdaMotivos,
  protegerPatchServicosProduto, comSelectServicosProdutos, SERVICOS_PRODUTOS_DISPONIVEL,
  garantirPatchNaoVazio, comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import { atualizarContatoComTransicaoStatus, registrarTransicaoStatus } from "@/lib/crm/historico";
import { sanitizeSearchText, escapeIlike, getLinkedinHref, isValidEmail, mensagemErroAmigavel } from "@/lib/crm/format";
import {
  STATUS_SEM_ATIVIDADE,
  hojeISO,
  aplicarRegraFollowupPorStatus,
  getTipoAtividadeContato,
  getDescricaoAtividadeContato,
  diasDeAtraso,
  getProximoContatoParaAbordagem,
} from "@/lib/crm/atividades";
import { contatoTemFollowupVencido, contatoTemFollowupHoje } from "@/lib/crm/verificacoesAceite";
import { ContatoDialog } from "./-ContatoDialog";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { OptionalFilters } from "@/components/OptionalFilters";
import {
  FilterableColumnHeader,
  SelectFilterList,
  MultiSelectFilterList,
  ActiveFilterChip,
  ClickableCellValue,
} from "@/components/FilterableColumnHeader";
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
  const fServicoProdutoList = useMemo(() => parseListaFiltro(search.servicoProduto), [search.servicoProduto]);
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
    setSelected(new Set());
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
    setSelected(new Set());
  }, [page, pageSize]);

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => {
      const { data, error } = await supabase.from("empresas").select("id,nome").order("nome");
      if (error) throw error;
      return data as Empresa[];
    },
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => {
      // Mesmo select ("id,nome") usado por ~14 outros consumidores da mesma
      // chave ["responsaveis"] — achado da auditoria global: esta era a única
      // instância pedindo "ativo" (nunca lido aqui), o que arriscava servir um
      // shape divergente do cache dependendo de quem populasse primeiro.
      const { data, error } = await supabase
        .from("responsaveis")
        .select("id,nome")
        .order("nome");
      if (error) throw error;
      return data as Responsavel[];
    },
  });

  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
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
      case "apresentacao-enviada":
        q = q.eq("status", "Apresentação enviada");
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
    data: totalCount = 0,
    isLoading: totalLoading,
    isError: totalError,
    refetch: refetchTotal,
  } = useQuery({
    queryKey: ["contatos", "total", filtrosSemPagina],
    placeholderData: keepPreviousData,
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
    data: contatosPage = [],
    isLoading: rowsLoading,
    isError: rowsError,
    isRefetching: rowsRefetching,
    refetch: refetchRows,
  } = useQuery({
    queryKey: ["contatos", "page", queryFiltros],
    placeholderData: keepPreviousData,
    // Extensão Chrome grava direto no Supabase nesta mesma tabela — sem isso,
    // quem mantém esta lista aberta só veria mudanças da extensão após F5
    // (achado da auditoria de publicação).
    refetchOnWindowFocus: true,
    queryFn: async ({ signal }) => {
      // Colunas explícitas (não select("*")) — mesmo conjunto do tipo `Contato`
      // usado por esta tela, evitando transferir colunas que a listagem não lê.
      let q = aplicarFiltrosContatos(
        supabase
          .from("contatos")
          .select(
            // "perda_motivos" só entra no select quando PERDA_MOTIVOS_DISPONIVEL virar
            // true (depois da migration aplicada) — confirmado empiricamente que
            // selecionar uma coluna inexistente derruba a query INTEIRA (Postgrest
            // 42703), não só aquele campo. Ver src/lib/crm/schemaFlags.ts.
            comSelectVerificacoesAceite(comSelectServicosProdutos(comSelectPerdaMotivos(
              "id,nome,empresa_id,cargo,area,senioridade,linkedin,email,telefone,pais,idioma,prioridade,status,canal_principal,data_primeira_abordagem,data_ultima_interacao,proximo_followup,responsavel_id,observacoes,tags,fonte,canais_conversa,motivo_perda",
            ))),
          )
          .abortSignal(signal),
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

  const isLoading = rowsLoading || totalLoading;
  const isError = rowsError || totalError;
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
      if (emailNormalizado && !isValidEmail(emailNormalizado)) throw new Error("E-mail em formato inválido");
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
      const clean = protegerPatchServicosProduto(protegerPatchPerdaMotivos({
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
      }));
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
          clean.status !== undefined && statusAnterior !== undefined && clean.status !== statusAnterior;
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
        toast.warning("Serviço/Produto ainda não pôde ser salvo neste ambiente (migration pendente).");
      }
      setOpenDlg(false);
      setEditing(null);
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível salvar o contato.")),
  });

  const fieldMut = useMutation({
    mutationFn: async ({ id, patch, historicoStatusAnterior, empresaId }: {
      id: string; patch: Partial<Contato>; historicoStatusAnterior?: string; empresaId?: string | null;
    }) => {
      const patchProtegido = protegerPatchServicosProduto(protegerPatchPerdaMotivos(patch));
      garantirPatchNaoVazio(patch, patchProtegido);
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: patchProtegido,
        transicao: historicoStatusAnterior !== undefined && patch.status
          ? { statusAnterior: historicoStatusAnterior, statusNovo: patch.status, empresaId: empresaId ?? null, origemAlteracao: "pagina_contato" }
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
    onMutate: async ({ id, patch }) => {
      const chavePagina = ["contatos", "page", queryFiltros] as const;
      const anterior = qc.getQueryData<Contato[]>(chavePagina);
      qc.setQueryData<Contato[]>(chavePagina, (old) =>
        old?.map((c) => (c.id === id ? { ...c, ...patch } : c)),
      );
      return { anterior, chavePagina };
    },
    onError: (e: Error, _vars, context) => {
      if (context?.anterior) qc.setQueryData(context.chavePagina, context.anterior);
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
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível excluir os contatos selecionados.")),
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
  const { widths: colWidths, registerCol, startResize, onPointerMove: onResizeMove, onPointerUp: onResizeUp } = useResizableColumns("col-widths:contatos", {
    contato: 190,
    empresa: 220,
    cargo: 260,
    servico: 130,
    status: 150,
    prioridade: 110,
    responsavel: 140,
    followup: 120,
  });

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
                  editing && saveMut.mutate({ payload: editing, statusAnterior: statusAoAbrirEdicao })
                }
                saving={saveMut.isPending}
              />
            </Dialog>
          </>
        }
      />

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 mb-3">
          {chips.map((c) => (
            <ActiveFilterChip key={c.key} label={c.label} onRemove={c.onRemove} />
          ))}
          <Button variant="ghost" size="sm" onClick={limparTodosFiltros}>
            <X className="h-4 w-4 mr-1" /> Limpar todos
          </Button>
        </div>
      )}

      {semEmpresaCount > 0 && (
        <div className="flex flex-wrap gap-2 mb-3">
          <button
            type="button"
            onClick={() => setFiltro({ semEmpresa: "1" })}
            aria-pressed={fSemEmpresa}
            className="flex items-center gap-2 text-xs px-3 py-2 rounded-md bg-warning/15 text-warning-foreground border border-warning/40 hover:bg-warning/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring transition-colors"
          >
            <AlertTriangle className="h-4 w-4" /> {semEmpresaCount} contato(s) sem empresa
            vinculada — clique para filtrar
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
        onDeleteConfirmed={(onDone) => bulkDelMut.mutate(Array.from(selected), { onSuccess: onDone })}
        isPending={bulkDelMut.isPending}
      />

      <Card>
        <Table className="table-fixed">
          <colgroup>
            <col style={{ width: 32 }} />
            <col ref={registerCol("contato")} style={{ width: colWidths.contato }} />
            <col ref={registerCol("empresa")} style={{ width: colWidths.empresa }} />
            <col ref={registerCol("cargo")} style={{ width: colWidths.cargo }} />
            <col ref={registerCol("servico")} style={{ width: colWidths.servico }} />
            <col ref={registerCol("status")} style={{ width: colWidths.status }} />
            {isAtividadesView && <col style={{ width: 140 }} />}
            <col ref={registerCol("prioridade")} style={{ width: colWidths.prioridade }} />
            <col ref={registerCol("responsavel")} style={{ width: colWidths.responsavel }} />
            <col ref={registerCol("followup")} style={{ width: colWidths.followup }} />
            {isAtividadesView && <col style={{ width: 110 }} />}
            <col style={{ width: 128 }} />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <Checkbox checked={allPagedSelected} aria-label="Selecionar todos" onCheckedChange={toggleAll} />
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
                />
              </TableHead>
              <TableHead className="relative">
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
                />
              </TableHead>
              <TableHead className="relative">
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
                      onToggle={(v) => toggleFiltroLista("servicoProduto", fServicoProdutoList, v)}
                    />
                  )}
                </FilterableColumnHeader>
                <ColumnResizeHandle
                  onPointerDown={startResize("servico")}
                  onPointerMove={onResizeMove}
                  onPointerUp={onResizeUp}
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
                />
              </TableHead>
              {isAtividadesView && <TableHead>Atividade</TableHead>}
              <TableHead className="relative">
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
                />
              </TableHead>
              <TableHead className="relative">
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
                        setFiltro({ followup: "personalizado", followupDe: de, followupAte: ate });
                        close();
                      }}
                    />
                  )}
                </FilterableColumnHeader>
                <ColumnResizeHandle
                  onPointerDown={startResize("followup")}
                  onPointerMove={onResizeMove}
                  onPointerUp={onResizeUp}
                />
              </TableHead>
              {isAtividadesView && <TableHead>Atraso</TableHead>}
              <TableHead className="w-32"><span className="sr-only">Ações</span></TableHead>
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
                    onClick={() => { refetchRows(); refetchTotal(); }}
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
            {contatosPage.map((c) => {
              const vencido = contatoTemFollowupVencido(c);
              const hojeAtividade = contatoTemFollowupHoje(c);
              return (
                <TableRow key={c.id} className="group">
                  <TableCell>
                    <Checkbox
                      checked={selected.has(c.id)}
                      aria-label={`Selecionar ${c.nome}`}
                      onCheckedChange={() => toggleOne(c.id)}
                    />
                  </TableCell>
                  <TableCell>
                    <ContatoNomeLinkedin id={c.id} nome={c.nome} linkedin={c.linkedin} observacoes={c.observacoes} fonte={c.fonte} />
                  </TableCell>
                  <TableCell className="text-sm">
                    {/* min-w-0 em TODO ancestral flex até o texto (achado real,
                        2026-08-22): sem isto, um nome de empresa longo dentro do
                        <Select> (w-auto, sem largura própria) nunca encolhe — ele
                        cresce e invade visualmente a coluna seguinte, mesmo com a
                        célula tendo largura fixa. overflow-hidden na TableCell (ver
                        table.tsx) só recorta quem já tem onde encolher. */}
                    <div className="flex items-center gap-1 min-w-0">
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <InlineSelect
                          value={c.empresa_id ?? "none"}
                          placeholder="Selecionar"
                          options={[
                            { value: "none", label: "Sem empresa" },
                            ...empresas.map((e) => ({ value: e.id, label: e.nome })),
                          ]}
                          disabled={salvandoCampo.has(`${c.id}:empresa_id`)}
                          ariaLabel={`Alterar empresa de ${c.nome}`}
                          onSave={(v) => salvarCampo(c.id, "empresa_id", { empresa_id: v === "none" ? null : v })}
                        />
                      </div>
                      {c.empresa_id && empresaMap[c.empresa_id] && (
                        // Discretos por padrão, visíveis no hover da LINHA (nunca só da
                        // célula — mesmo alvo do usuário) — a empresa (texto/select) é a
                        // informação principal desta coluna, os 2 ícones são controles
                        // secundários e só precisam aparecer quando relevantes. Anima só
                        // opacity (propriedade barata, nunca largura/layout).
                        <span className="flex items-center gap-1 shrink-0 opacity-0 transition-opacity focus-within:opacity-100 group-hover:opacity-100">
                          <Link
                            to="/empresas/$id"
                            params={{ id: c.empresa_id }}
                            title={`Abrir ${empresaMap[c.empresa_id]}`}
                            aria-label={`Abrir ${empresaMap[c.empresa_id]}`}
                            className="text-muted-foreground hover:text-accent shrink-0"
                          >
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                          <button
                            type="button"
                            title={`Filtrar contatos de ${empresaMap[c.empresa_id]}`}
                            aria-label={`Filtrar contatos de ${empresaMap[c.empresa_id]}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              setFiltro({ empresaId: c.empresa_id ?? undefined });
                            }}
                            className="text-muted-foreground hover:text-accent shrink-0"
                          >
                            <Filter className="h-3 w-3" />
                          </button>
                        </span>
                      )}
                    </div>
                  </TableCell>
                  <TableCell className="text-sm max-w-60">
                    <ClickableCellValue
                      title={`${c.cargo} — clique para buscar por este cargo`}
                      className="truncate max-w-full"
                      onClick={() => setFiltro({ q: c.cargo || undefined })}
                    >
                      {c.cargo}
                    </ClickableCellValue>
                    <div className="flex items-center gap-1 min-w-0 text-xs text-muted-foreground -ml-1.5">
                      <InlineSelect
                        value={c.area ?? ""}
                        placeholder="Área"
                        options={AREA_OPTIONS}
                        disabled={salvandoCampo.has(`${c.id}:area`)}
                        ariaLabel={`Alterar área de ${c.nome}`}
                        onSave={(v) => salvarCampo(c.id, "area", { area: v })}
                      />
                      <span>·</span>
                      <span
                        title={
                          c.senioridade
                            ? undefined
                            : "Senioridade sugerida automaticamente a partir do cargo — clique para ajustar"
                        }
                      >
                        <InlineSelect
                          value={
                            c.senioridade ||
                            classificarSenioridadeContato({
                              cargo: c.cargo,
                              areaOriginal: c.area,
                              observacoes: c.observacoes,
                            })
                          }
                          placeholder="Senioridade"
                          options={SENIORIDADE_OPTIONS}
                          disabled={salvandoCampo.has(`${c.id}:senioridade`)}
                          ariaLabel={`Alterar senioridade de ${c.nome}`}
                          onSave={(v) => salvarCampo(c.id, "senioridade", { senioridade: v })}
                        />
                      </span>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineMultiSelect
                      value={normalizarArrayServicosProduto(c.servicos_produtos)}
                      options={SERVICOS_PRODUTOS_CONTATO}
                      emptyLabel="Não definido"
                      align="start"
                      disabled={salvandoCampo.has(`${c.id}:servicos_produtos`)}
                      ariaLabel={`Alterar Serviço/Produto de ${c.nome}`}
                      onSave={(v) => salvarCampo(c.id, "servicos_produtos", { servicos_produtos: normalizarArrayServicosProduto(v) })}
                    />
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col gap-1 items-start">
                      <InlineBadgeSelect
                        value={c.status}
                        // getOpcoesStatusComLegado (não STATUS_CONTATO puro): mesmo
                        // padrão já usado em -ContatoDialog.tsx/contatos/$id.tsx/
                        // empresas/$id.tsx — se o contato ainda tiver um valor legado
                        // real gravado (ex.: "Abordado"), o Select precisa listar esse
                        // valor atual também, ou renderiza em branco (achado da
                        // auditoria de remoção do status "Abordado", 2026-08-13).
                        options={getOpcoesStatusComLegado(c.status)}
                        renderBadge={(v) => <StatusBadge value={v} perdaMotivos={v === c.status ? c.perda_motivos : undefined} />}
                        disabled={salvandoCampo.has(`${c.id}:status`)}
                        ariaLabel={`Alterar status de ${c.nome}`}
                        onSave={(v) => {
                          const patch = aplicarRegraFollowupPorStatus(c, v);
                          if (v === "Perdido") setPerdaPendente({ id: c.id, patch, statusAnterior: c.status, empresaId: c.empresa_id });
                          // GAP 1 corrigido (auditoria de histórico operacional,
                          // 2026-08-25): faltava o 4º argumento `extra` — sem ele,
                          // fieldMut nunca monta `transicao` (historico.ts), então
                          // toda troca de status por este dropdown (a tela mais usada
                          // do CRM para isso) gravava contatos.status sem CAS e sem
                          // linha em historico_transicoes_status. Mesmo padrão já
                          // correto em contatos/$id.tsx, empresas/$id.tsx (mudarStatusContato)
                          // e AtividadesJanelaFixaView.tsx (mudarStatusCadencia).
                          else
                            salvarCampo(c.id, "status", patch, {
                              historicoStatusAnterior: c.status,
                              empresaId: c.empresa_id,
                            });
                        }}
                      />
                      <InlineMultiSelect
                        value={c.canais_conversa ?? []}
                        options={CANAIS_CONVERSA}
                        align="start"
                        disabled={salvandoCampo.has(`${c.id}:canais_conversa`)}
                        ariaLabel={`Alterar canais de conversa de ${c.nome}`}
                        onSave={(v) => salvarCampo(c.id, "canais_conversa", { canais_conversa: v })}
                      />
                    </div>
                  </TableCell>
                  {isAtividadesView && (
                    <TableCell className="text-sm max-w-[220px]">
                      <div>{getDescricaoAtividadeContato(c)}</div>
                      {getTipoAtividadeContato(c) === "verificar_resposta_apresentacao" &&
                        contatoTemFollowupVencido(c) &&
                        (() => {
                          const proximo = getProximoContatoParaAbordagem(
                            naoAbordadosPorEmpresa[c.empresa_id ?? ""] ?? [],
                          );
                          return proximo ? (
                            <div className="text-xs text-muted-foreground mt-0.5">
                              Próximo contato sugerido: {proximo.nome}
                            </div>
                          ) : null;
                        })()}
                    </TableCell>
                  )}
                  <TableCell>
                    <InlineBadgeSelect
                      value={c.prioridade}
                      options={PRIORIDADE_CONTATO}
                      renderBadge={(v) => <PriorityBadge value={v} />}
                      disabled={salvandoCampo.has(`${c.id}:prioridade`)}
                      ariaLabel={`Alterar prioridade de ${c.nome}`}
                      onSave={(v) => salvarCampo(c.id, "prioridade", { prioridade: v })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <InlineSelect
                      value={c.responsavel_id ?? "none"}
                      options={[
                        { value: "none", label: "—" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      disabled={salvandoCampo.has(`${c.id}:responsavel_id`)}
                      ariaLabel={`Alterar responsável de ${c.nome}`}
                      onSave={(v) => salvarCampo(c.id, "responsavel_id", { responsavel_id: v === "none" ? null : v })}
                    />
                  </TableCell>
                  <TableCell className="text-sm">
                    <div className="flex items-center gap-1.5">
                      <InlineText
                        type="date"
                        value={c.proximo_followup}
                        valueClassName={vencido ? "text-destructive font-medium" : ""}
                        disabled={salvandoCampo.has(`${c.id}:proximo_followup`)}
                        onSave={(v) => salvarCampo(c.id, "proximo_followup", { proximo_followup: v || null })}
                      />
                      {!isAtividadesView && (
                        <ActivityBadge vencido={vencido} hoje={hojeAtividade} />
                      )}
                    </div>
                  </TableCell>
                  {isAtividadesView && (
                    <TableCell className="text-sm">
                      <ActivityBadge
                        vencido={vencido}
                        hoje={hojeAtividade}
                        dias={
                          vencido && c.proximo_followup
                            ? diasDeAtraso(c.proximo_followup)
                            : undefined
                        }
                      />
                    </TableCell>
                  )}
                  <TableCell>
                    <div className="flex justify-end">
                      <RowActionsMenu
                        label={c.nome}
                        onEdit={() => {
                          setEditing(c);
                          setStatusAoAbrirEdicao(c.status);
                          setOpenDlg(true);
                        }}
                        onDelete={() => setToDelete(c)}
                        deleteDisabled={delMut.isPending && delMut.variables === c.id}
                      />
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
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
      </Card>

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
    </PageShell>
  );
}
