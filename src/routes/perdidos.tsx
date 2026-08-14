import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery, keepPreviousData } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, PageHeader } from "@/components/PageShell";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DebouncedSearchInput } from "@/components/DebouncedSearchInput";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { MultiSelectFilterList, ActiveFilterChip } from "@/components/FilterableColumnHeader";
import { PriorityBadge } from "@/components/StatusBadge";
import { ListPagination } from "@/components/ListPagination";
import { EmptyState } from "@/components/EmptyState";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { RotateCcw, Filter } from "lucide-react";
import { formatDateBR, sanitizeSearchText, escapeIlike } from "@/lib/crm/format";
import { MOTIVOS_PERDA, MOTIVO_PERDA_LABEL, type MotivoPerda } from "@/lib/crm/situacao";
import {
  FOLLOWUP_PRESETS, getIntervaloFollowupPreset, isFollowupVencido, isFollowupHoje,
  type FollowupPreset,
} from "@/lib/crm/atividades";
import { PRIORIDADE_CONTATO } from "@/lib/crm/constants";

const PAGE_SIZE = 50;

type ContatoPerdido = {
  id: string; nome: string; empresa_id: string | null; cargo: string;
  prioridade: string; proximo_followup: string | null; responsavel_id: string | null;
  linkedin: string | null; motivo_perda: string | null; perda_motivos: string[] | null;
  fonte: string | null;
};
type Empresa = { id: string; nome: string };
type Responsavel = { id: string; nome: string };

type PerdidosSearch = {
  busca?: string;
  empresaId?: string;
  responsavelId?: string;
  prioridade?: string;
  motivos?: string;
  followup?: FollowupPreset;
  followupDe?: string;
  followupAte?: string;
};

const FOLLOWUP_PRESET_VALUES = new Set(FOLLOWUP_PRESETS.map((p) => p.value));

export const Route = createFileRoute("/perdidos")({
  component: PerdidosPage,
  validateSearch: (search: Record<string, unknown>): PerdidosSearch => ({
    busca: typeof search.busca === "string" ? search.busca : undefined,
    empresaId: typeof search.empresaId === "string" ? search.empresaId : undefined,
    responsavelId: typeof search.responsavelId === "string" ? search.responsavelId : undefined,
    prioridade: typeof search.prioridade === "string" ? search.prioridade : undefined,
    motivos: typeof search.motivos === "string" ? search.motivos : undefined,
    followup: FOLLOWUP_PRESET_VALUES.has(search.followup as FollowupPreset)
      ? (search.followup as FollowupPreset)
      : undefined,
    followupDe: typeof search.followupDe === "string" ? search.followupDe : undefined,
    followupAte: typeof search.followupAte === "string" ? search.followupAte : undefined,
  }),
});

/** "id1,id2,id3" <-> string[] — evita um array vazio virar `motivos=` na URL. */
function motivosParaArray(csv: string | undefined): MotivoPerda[] {
  if (!csv) return [];
  return csv.split(",").filter((m): m is MotivoPerda => (MOTIVOS_PERDA as readonly string[]).includes(m));
}

/**
 * Central comercial de Perdidos — evolução da antiga visão `/contatos?view=perdidos`
 * (Rodada de reestruturação de ponta a ponta, 2026-08-08). Consultar, segmentar e
 * recuperar oportunidades perdidas: motivo, "Retornar depois" com data de
 * follow-up, responsável, empresa, prioridade. Paginação e filtros SEMPRE
 * server-side — nunca `fetchAllRows` aqui, mesmo achado de performance que já
 * vale para `ContatosDedicatedView`.
 *
 * "Serviço/Produto" e "última interação" ficaram FORA de propósito: o
 * primeiro porque, quando esta tela foi escrita, `contatos.servicos_produtos`
 * ainda não existia no banco real (migration aplicada e flag
 * SERVICOS_PRODUTOS_DISPONIVEL virada para `true` em 2026-08-12, schemaFlags.ts
 * — a coluna já pode ser exibida aqui, não implementada nesta tarefa por estar
 * fora do escopo pedido); o segundo porque `interacoes` está vazia em
 * produção hoje (mostraria "—" em toda linha) — extensão natural quando
 * qualquer um dos dois mudar, não implementada agora para não fabricar UI
 * sem dado real por trás.
 */
function PerdidosPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [buscaDebounced, setBuscaDebounced] = useState(search.busca ?? "");
  const [page, setPage] = useState(1);
  const [customDe, setCustomDe] = useState(search.followupDe ?? "");
  const [customAte, setCustomAte] = useState(search.followupAte ?? "");

  const motivosAtivos = useMemo(() => motivosParaArray(search.motivos), [search.motivos]);

  function setFiltro(patch: Partial<PerdidosSearch>) {
    navigate({ search: (prev) => ({ ...prev, ...patch }) });
  }

  useEffect(() => { setPage(1); }, [
    buscaDebounced, search.empresaId, search.responsavelId, search.prioridade,
    search.motivos, search.followup, search.followupDe, search.followupAte,
  ]);

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas-min"],
    queryFn: async () => (await supabase.from("empresas").select("id,nome").order("nome")).data as Empresa[] ?? [],
  });
  const { data: responsaveis = [] } = useQuery({
    queryKey: ["responsaveis"],
    queryFn: async () => (await supabase.from("responsaveis").select("id,nome").order("nome")).data as Responsavel[] ?? [],
  });
  const empresaMap = useMemo(() => Object.fromEntries(empresas.map((e) => [e.id, e.nome])), [empresas]);
  const respMap = useMemo(() => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])), [responsaveis]);

  const { de: followupDe, ate: followupAte } = search.followup
    ? getIntervaloFollowupPreset(search.followup)
    : { de: null, ate: null };

  const { data: resultado, isLoading, isError, refetch } = useQuery({
    queryKey: [
      "perdidos", buscaDebounced, search.empresaId, search.responsavelId, search.prioridade,
      search.motivos, search.followup, search.followupDe, search.followupAte, page,
    ],
    placeholderData: keepPreviousData,
    queryFn: async ({ signal }) => {
      let q = supabase
        .from("contatos")
        .select(
          "id,nome,empresa_id,cargo,prioridade,proximo_followup,responsavel_id,linkedin,motivo_perda,perda_motivos,fonte",
          { count: "exact" },
        )
        .abortSignal(signal)
        .eq("status", "Perdido");

      const termo = sanitizeSearchText(buscaDebounced);
      if (termo) {
        const pattern = `%${escapeIlike(termo)}%`;
        q = q.or(`nome.ilike.${pattern},cargo.ilike.${pattern}`);
      }
      if (search.empresaId) q = q.eq("empresa_id", search.empresaId);
      if (search.responsavelId) q = q.eq("responsavel_id", search.responsavelId);
      if (search.prioridade) q = q.eq("prioridade", search.prioridade);
      if (motivosAtivos.length > 0) q = q.overlaps("perda_motivos", motivosAtivos);

      if (search.followup === "sem") {
        q = q.is("proximo_followup", null);
      } else if (search.followup === "personalizado") {
        if (search.followupDe) q = q.gte("proximo_followup", search.followupDe);
        if (search.followupAte) q = q.lte("proximo_followup", search.followupAte);
      } else if (search.followup) {
        if (followupDe) q = q.gte("proximo_followup", followupDe);
        if (followupAte) q = q.lte("proximo_followup", followupAte);
      }

      const from = (page - 1) * PAGE_SIZE;
      const { data, error, count } = await q
        .order("proximo_followup", { ascending: true, nullsFirst: false })
        .range(from, from + PAGE_SIZE - 1);
      if (error) throw error;
      return { rows: (data ?? []) as ContatoPerdido[], count: count ?? 0 };
    },
  });

  const rows = useMemo(() => resultado?.rows ?? [], [resultado]);
  const total = resultado?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  // "Data da perda" — derivada de historico_transicoes_status (só-acréscimo,
  // já existente), NUNCA de uma coluna nova. Consulta escopada aos ids da
  // página atual (nunca a base inteira) — mesmo padrão de performance de
  // `ultimaPerda` em contatos/$id.tsx, generalizado para N contatos por vez.
  const idsPagina = useMemo(() => rows.map((r) => r.id), [rows]);
  const { data: datasPerda = {} } = useQuery({
    queryKey: ["perdidos-data-perda", idsPagina],
    enabled: idsPagina.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("historico_transicoes_status")
        .select("contato_id,data_transicao")
        .eq("status_novo", "Perdido")
        .in("contato_id", idsPagina)
        .order("data_transicao", { ascending: false });
      if (error) throw error;
      const porContato: Record<string, string> = {};
      for (const t of data ?? []) {
        // Já ordenado desc — a primeira ocorrência de cada contato é a mais recente.
        if (!porContato[t.contato_id as string]) porContato[t.contato_id as string] = t.data_transicao as string;
      }
      return porContato;
    },
  });

  const filtrosAtivos: { label: string; onRemove: () => void }[] = [
    ...(search.empresaId && empresaMap[search.empresaId]
      ? [{ label: `Empresa: ${empresaMap[search.empresaId]}`, onRemove: () => setFiltro({ empresaId: undefined }) }]
      : []),
    ...(search.responsavelId && respMap[search.responsavelId]
      ? [{ label: `Responsável: ${respMap[search.responsavelId]}`, onRemove: () => setFiltro({ responsavelId: undefined }) }]
      : []),
    ...(search.prioridade
      ? [{ label: `Prioridade: ${search.prioridade}`, onRemove: () => setFiltro({ prioridade: undefined }) }]
      : []),
    ...motivosAtivos.map((m) => ({
      label: `Motivo: ${MOTIVO_PERDA_LABEL[m]}`,
      onRemove: () => setFiltro({ motivos: motivosAtivos.filter((x) => x !== m).join(",") || undefined }),
    })),
    ...(search.followup
      ? [{
          label: `Follow-up: ${FOLLOWUP_PRESETS.find((p) => p.value === search.followup)?.label ?? search.followup}`,
          onRemove: () => setFiltro({ followup: undefined, followupDe: undefined, followupAte: undefined }),
        }]
      : []),
  ];

  const soRetornarDepois = motivosAtivos.length === 1 && motivosAtivos[0] === "retornar_depois";

  return (
    <PageShell>
      <PageHeader
        title="Perdidos"
        description={
          isLoading ? "Carregando…" : isError ? "Erro ao carregar contatos — tente atualizar a página." : `${total} contato${total === 1 ? "" : "s"}`
        }
        actions={<VoltarDashboardButton />}
      />
      <p className="text-sm text-muted-foreground -mt-4 mb-4">
        Contatos perdidos — consulte, segmente e recupere oportunidades encerradas. "Retornar depois" marca quem
        o próprio lead pediu para reavaliar mais tarde, com data de follow-up.
      </p>

      <Card className="p-2.5 mb-3 space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-2">
          <DebouncedSearchInput
            value={buscaDebounced}
            onDebouncedChange={(v) => { setBuscaDebounced(v); setFiltro({ busca: v || undefined }); }}
            placeholder="Buscar por nome ou cargo…"
          />
          <Select value={search.empresaId ?? "all"} onValueChange={(v) => setFiltro({ empresaId: v === "all" ? undefined : v })}>
            <SelectTrigger aria-label="Filtrar por empresa"><SelectValue placeholder="Empresa" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as empresas</SelectItem>
              {empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={search.responsavelId ?? "all"} onValueChange={(v) => setFiltro({ responsavelId: v === "all" ? undefined : v })}>
            <SelectTrigger aria-label="Filtrar por responsável"><SelectValue placeholder="Responsável" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos os responsáveis</SelectItem>
              {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
            </SelectContent>
          </Select>
          <Select value={search.prioridade ?? "all"} onValueChange={(v) => setFiltro({ prioridade: v === "all" ? undefined : v })}>
            <SelectTrigger aria-label="Filtrar por prioridade"><SelectValue placeholder="Prioridade" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas as prioridades</SelectItem>
              {PRIORIDADE_CONTATO.map((p) => <SelectItem key={p} value={p}>{p}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Popover>
            <PopoverTrigger asChild>
              <Button type="button" variant="outline" size="sm">
                <Filter className="h-3.5 w-3.5 mr-1.5" />
                Motivo da perda{motivosAtivos.length > 0 ? ` (${motivosAtivos.length})` : ""}
              </Button>
            </PopoverTrigger>
            <PopoverContent align="start" className="w-64 p-2">
              <MultiSelectFilterList
                options={MOTIVOS_PERDA.map((m) => ({ value: m, label: MOTIVO_PERDA_LABEL[m] }))}
                values={motivosAtivos}
                onToggle={(v) => {
                  const novo = motivosAtivos.includes(v as MotivoPerda)
                    ? motivosAtivos.filter((x) => x !== v)
                    : [...motivosAtivos, v as MotivoPerda];
                  setFiltro({ motivos: novo.join(",") || undefined });
                }}
              />
            </PopoverContent>
          </Popover>
          <Button
            type="button"
            variant={soRetornarDepois ? "default" : "outline"}
            size="sm"
            onClick={() => setFiltro({ motivos: soRetornarDepois ? undefined : "retornar_depois" })}
          >
            <RotateCcw className="h-3.5 w-3.5 mr-1.5" />
            Retornar depois
          </Button>
          <Select
            value={search.followup ?? "all"}
            onValueChange={(v) => setFiltro({
              followup: v === "all" ? undefined : (v as FollowupPreset),
              followupDe: undefined,
              followupAte: undefined,
            })}
          >
            <SelectTrigger className="w-48" aria-label="Filtrar por follow-up"><SelectValue placeholder="Follow-up" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Follow-up: todos</SelectItem>
              {FOLLOWUP_PRESETS.map((p) => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
            </SelectContent>
          </Select>
          {search.followup === "personalizado" && (
            <>
              <Input
                type="date"
                className="w-40"
                value={customDe}
                onChange={(e) => { setCustomDe(e.target.value); setFiltro({ followupDe: e.target.value || undefined }); }}
              />
              <Input
                type="date"
                className="w-40"
                value={customAte}
                onChange={(e) => { setCustomAte(e.target.value); setFiltro({ followupAte: e.target.value || undefined }); }}
              />
            </>
          )}
        </div>
        {filtrosAtivos.length > 0 && (
          <div className="flex flex-wrap gap-1.5 pt-1">
            {filtrosAtivos.map((f) => <ActiveFilterChip key={f.label} label={f.label} onRemove={f.onRemove} />)}
          </div>
        )}
      </Card>

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Contato</TableHead>
              <TableHead>Empresa</TableHead>
              <TableHead>Motivo da perda</TableHead>
              <TableHead>Follow-up</TableHead>
              <TableHead>Data da perda</TableHead>
              <TableHead>Responsável</TableHead>
              <TableHead>Prioridade</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
            {!isLoading && isError && (
              <TableRow><TableCell colSpan={7} className="text-center text-destructive py-8">
                Erro ao carregar contatos — <button type="button" className="underline" onClick={() => refetch()}>tentar novamente</button>.
              </TableCell></TableRow>
            )}
            {!isLoading && !isError && rows.length === 0 && (
              <TableRow><TableCell colSpan={7}>
                <EmptyState
                  icon={RotateCcw}
                  title="Nenhum contato perdido encontrado."
                  description="Ajuste os filtros ou remova algum para ver mais resultados."
                />
              </TableCell></TableRow>
            )}
            {rows.map((c) => {
              const motivos = c.perda_motivos ?? [];
              const vencido = isFollowupVencido({ proximo_followup: c.proximo_followup });
              const hoje = isFollowupHoje({ proximo_followup: c.proximo_followup });
              return (
                <TableRow key={c.id}>
                  <TableCell className="text-sm">
                    <ContatoNomeLinkedin id={c.id} nome={c.nome} linkedin={c.linkedin} fonte={c.fonte} />
                  </TableCell>
                  <TableCell className="text-sm">
                    {c.empresa_id && empresaMap[c.empresa_id]
                      ? <Link to="/empresas/$id" params={{ id: c.empresa_id }} className="hover:underline hover:text-accent">{empresaMap[c.empresa_id]}</Link>
                      : "—"}
                  </TableCell>
                  <TableCell className="text-sm max-w-[220px]">
                    {motivos.length > 0 ? (
                      <span className="inline-flex flex-wrap gap-1">
                        {motivos.map((m) => (
                          <span key={m} className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                            {MOTIVO_PERDA_LABEL[m as MotivoPerda] ?? m}
                          </span>
                        ))}
                      </span>
                    ) : c.motivo_perda ? (
                      <span className="text-muted-foreground truncate">{c.motivo_perda}</span>
                    ) : "—"}
                  </TableCell>
                  <TableCell className={`text-sm ${vencido ? "text-destructive font-medium" : hoje ? "text-warning-foreground font-medium" : ""}`}>
                    {formatDateBR(c.proximo_followup)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatDateBR(datasPerda[c.id] ?? null)}</TableCell>
                  <TableCell className="text-sm">{respMap[c.responsavel_id ?? ""] ?? "—"}</TableCell>
                  <TableCell><PriorityBadge value={c.prioridade} /></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <ListPagination page={page} totalPages={totalPages} totalItems={total} pageSize={PAGE_SIZE} onPageChange={setPage} />
      </Card>
    </PageShell>
  );
}
