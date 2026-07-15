import { Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EmptyState } from "@/components/EmptyState";
import { ListPagination } from "@/components/ListPagination";
import { PriorityBadge, StatusBadge } from "@/components/StatusBadge";
import { InlineBadgeSelect } from "@/components/InlineEdit";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ExternalLink, Copy, Check, CheckCircle2, CalendarClock, UserX } from "lucide-react";
import {
  isAtividadeAtrasada, isAtividadeHoje, getTransicoesValidasStatus,
  aplicarRegraFollowupPorStatus, podeReagendarCadencia,
} from "@/lib/crm/atividades";
import { formatDateBR, getLinkedinHref, formatarContatosResumo } from "@/lib/crm/format";
import { useAtividadesData } from "@/hooks/useAtividadesData";
import { podeRegistrarVerificacaoAceite, MAX_VERIFICACOES_ACEITE } from "@/lib/crm/verificacoesAceite";
import { VERIFICACOES_ACEITE_DISPONIVEL } from "@/lib/crm/schemaFlags";
import { PageShell, PageHeader } from "@/components/PageShell";
import { VoltarDashboardButton } from "@/components/dashboard/VoltarDashboardButton";
import { ContatoNomeLinkedin } from "@/components/contatos/ContatoNomeLinkedin";
import { TaskLink } from "@/components/tarefas/TaskLink";
import { compararLinhas, filtrarPorJanela, aplicarFiltrosComuns, PrazoBadge, copiarTexto } from "./atividadesHelpers";
import { OptionalFilters } from "@/components/OptionalFilters";
import { ActiveFilterChip } from "@/components/FilterableColumnHeader";
import { Label } from "@/components/ui/label";

const PAGE_SIZE = 25;

type Natureza = "abordagens" | "tarefas" | "oportunidades";

type AcaoAbordagem = "todas" | "enviar_convite" | "verificar_aceite" | "enviar_primeira_mensagem" | "enviar_segunda_mensagem" | "ultima_verificacao";
const ACOES_ABORDAGEM: { key: AcaoAbordagem; label: string }[] = [
  { key: "todas", label: "Todas as ações" },
  { key: "enviar_convite", label: "Enviar convite" },
  { key: "verificar_aceite", label: "Verificar aceite da conexão" },
  { key: "enviar_primeira_mensagem", label: "Enviar primeira mensagem" },
  { key: "enviar_segunda_mensagem", label: "Enviar segunda mensagem" },
  { key: "ultima_verificacao", label: "Última verificação" },
];

const TEXTOS: Record<"hoje" | "atrasadas", { title: string; subtitle: string; empty: { title: string; description: string } }> = {
  hoje: {
    title: "Atividades de hoje",
    subtitle: "Ações comerciais previstas para hoje.",
    empty: { title: "Nenhuma atividade prevista para hoje.", description: "Não há ações comerciais programadas para a data atual." },
  },
  atrasadas: {
    title: "Atividades atrasadas",
    subtitle: "Ações comerciais com prazo anterior a hoje e ainda pendentes.",
    empty: { title: "Nenhuma atividade atrasada.", description: "Todas as ações comerciais pendentes estão dentro do prazo." },
  },
};

/**
 * Visão executiva dedicada de uma janela fixa de Atividades (hoje ou atrasadas),
 * aberta a partir dos cards do Dashboard. Reaproveita os dados e a régua oficial de
 * `useAtividadesData` (mesma fonte da central completa `/atividades`), mas não exibe
 * abas de outras janelas, banner "Filtro aplicado" nem "Limpar filtro" — a janela é
 * fixa pela própria rota, não um filtro que o usuário aplicou (Rodada 5).
 */
export function AtividadesJanelaFixaView({ janela }: { janela: "hoje" | "atrasadas" }) {
  const [natureza, setNatureza] = useState<Natureza>("abordagens");
  const [acao, setAcao] = useState<AcaoAbordagem>("todas");
  const [somentePrioridadeAlta, setSomentePrioridadeAlta] = useState(false);
  const [fResponsavel, setFResponsavel] = useState("all");
  const [fEmpresa, setFEmpresa] = useState("all");
  // "Tipo" só se aplica à aba Oportunidades e negociações — distingue as duas
  // origens que essa aba mistura (oportunidades vs. negocios, ver OportunidadeLinha.origem).
  const [fTipo, setFTipo] = useState<"all" | "oportunidade" | "negocio">("all");
  const [page, setPage] = useState(1);
  // Rascunho do painel "Filtros adicionais" — só grava em fResponsavel/fEmpresa ao Aplicar.
  const [optFiltersOpen, setOptFiltersOpen] = useState(false);
  const [draftResponsavel, setDraftResponsavel] = useState(fResponsavel);
  const [draftEmpresa, setDraftEmpresa] = useState(fEmpresa);
  const [perdaPendente, setPerdaPendente] = useState<{ contatoId: string; statusAtual: string; dataPrimeiraAbordagem: string | null; empresaId: string | null } | null>(null);

  const {
    isLoading, isError, empresas, responsaveis, empresaMap, respMap,
    abordagensRows, tarefasRows, oportunidadesRows, contatoMensagem, resumoGlobal,
    reagendarContatoMut, alterarStatusCadenciaMut, reagendarTarefaMut, concluirTarefaMut,
    registrarVerificacaoAceiteMut,
  } = useAtividadesData();

  function mudarStatusCadencia(a: { contatoId: string; statusCadencia: string; dataPrimeiraAbordagem: string | null; empresaId: string | null }, novoStatus: string) {
    if (novoStatus === a.statusCadencia) return;
    if (novoStatus === "Perdido") {
      setPerdaPendente({ contatoId: a.contatoId, statusAtual: a.statusCadencia, dataPrimeiraAbordagem: a.dataPrimeiraAbordagem, empresaId: a.empresaId });
      return;
    }
    alterarStatusCadenciaMut.mutate({
      id: a.contatoId,
      patch: aplicarRegraFollowupPorStatus({ status: a.statusCadencia, data_primeira_abordagem: a.dataPrimeiraAbordagem }, novoStatus),
      historico: { statusAnterior: a.statusCadencia, empresaId: a.empresaId ?? null },
    });
  }

  const filtrosComuns = { somentePrioridadeAlta, responsavel: fResponsavel, empresaId: fEmpresa };

  const abordagensNaJanela = useMemo(() => filtrarPorJanela(abordagensRows, janela), [abordagensRows, janela]);
  const tarefasNaJanela = useMemo(() => filtrarPorJanela(tarefasRows, janela), [tarefasRows, janela]);
  const oportunidadesNaJanela = useMemo(() => filtrarPorJanela(oportunidadesRows, janela), [oportunidadesRows, janela]);

  const abordagensExibidas = useMemo(() => {
    const base = acao === "todas" ? abordagensNaJanela : abordagensNaJanela.filter((a) => a.tipo === acao);
    return aplicarFiltrosComuns(base, filtrosComuns).sort((a, b) => compararLinhas(a, b, janela));
  }, [abordagensNaJanela, acao, somentePrioridadeAlta, fResponsavel, fEmpresa, janela]);

  const tarefasExibidas = useMemo(
    () => aplicarFiltrosComuns(tarefasNaJanela, filtrosComuns).sort((a, b) => compararLinhas(a, b, janela)),
    [tarefasNaJanela, somentePrioridadeAlta, fResponsavel, fEmpresa, janela],
  );
  const oportunidadesExibidas = useMemo(() => {
    const base = fTipo === "all" ? oportunidadesNaJanela : oportunidadesNaJanela.filter((o) => o.origem === fTipo);
    return aplicarFiltrosComuns(base, filtrosComuns).sort((a, b) => compararLinhas(a, b, janela));
  }, [oportunidadesNaJanela, fTipo, somentePrioridadeAlta, fResponsavel, fEmpresa, janela]);
  // Oportunidades/negócios ativos sem próxima ação/data (nunca aparecem em Hoje
  // nem Atrasadas — não têm data para julgar isso — mas também nunca podem
  // simplesmente desaparecer: contamos aqui para avisar, em vez de esconder).
  const oportunidadesSemData = useMemo(
    () => aplicarFiltrosComuns(oportunidadesRows.filter((o) => !o.dataPrevista), filtrosComuns),
    [oportunidadesRows, somentePrioridadeAlta, fResponsavel, fEmpresa],
  );

  useEffect(() => { setPage(1); }, [natureza, acao, fTipo, somentePrioridadeAlta, fResponsavel, fEmpresa]);
  const totalNatureza = natureza === "abordagens" ? abordagensExibidas.length : natureza === "tarefas" ? tarefasExibidas.length : oportunidadesExibidas.length;
  const totalPaginas = Math.max(1, Math.ceil(totalNatureza / PAGE_SIZE));
  const abordagensPagina = useMemo(() => abordagensExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [abordagensExibidas, page]);
  const tarefasPagina = useMemo(() => tarefasExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [tarefasExibidas, page]);
  const oportunidadesPagina = useMemo(() => oportunidadesExibidas.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [oportunidadesExibidas, page]);

  const textos = TEXTOS[janela];
  const mostrarColunaAtraso = janela === "atrasadas";

  function EstadoVazioSecao() {
    return <EmptyState icon={CheckCircle2} title={textos.empty.title} description={textos.empty.description} />;
  }

  return (
    <PageShell>
      <PageHeader
        title={textos.title}
        description={isLoading ? "Carregando atividades…" : isError ? "Erro ao carregar atividades — tente atualizar a página." : textos.subtitle}
        actions={<VoltarDashboardButton />}
      />

      <Tabs value={natureza} onValueChange={(v) => setNatureza(v as Natureza)} className="mb-3">
        <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
          <TabsTrigger value="abordagens">Abordagens ({abordagensExibidas.length})</TabsTrigger>
          <TabsTrigger value="tarefas">Tarefas comerciais ({tarefasExibidas.length})</TabsTrigger>
          <TabsTrigger value="oportunidades">Oportunidades e negociações ({oportunidadesExibidas.length})</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Responsável/Empresa não têm equivalente em aba/categoria/coluna aqui — ficam
          em "Filtros adicionais". "Alta prioridade" continua um toggle compacto e
          visível (não é uma faixa de selects, é 1 controle binário isolado). */}
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Button
          variant={somentePrioridadeAlta ? "default" : "outline"}
          onClick={() => setSomentePrioridadeAlta((v) => !v)}
        >
          Alta prioridade
        </Button>
        <OptionalFilters
          open={optFiltersOpen}
          onOpenChange={(o) => {
            if (o) {
              setDraftResponsavel(fResponsavel);
              setDraftEmpresa(fEmpresa);
            }
            setOptFiltersOpen(o);
          }}
          activeCount={(fResponsavel !== "all" ? 1 : 0) + (fEmpresa !== "all" ? 1 : 0)}
          onApply={() => {
            setFResponsavel(draftResponsavel);
            setFEmpresa(draftEmpresa);
          }}
          onClear={() => {
            setFResponsavel("all");
            setFEmpresa("all");
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-resp-atividade">Responsável</Label>
            <Select value={draftResponsavel} onValueChange={setDraftResponsavel}>
              <SelectTrigger id="opt-filtro-resp-atividade"><SelectValue placeholder="Responsável" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos os responsáveis</SelectItem>
                {responsaveis.map((r) => <SelectItem key={r.id} value={r.id}>{r.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opt-filtro-empresa-atividade">Empresa</Label>
            <Select value={draftEmpresa} onValueChange={setDraftEmpresa}>
              <SelectTrigger id="opt-filtro-empresa-atividade"><SelectValue placeholder="Empresa" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas as empresas</SelectItem>
                {empresas.map((e) => <SelectItem key={e.id} value={e.id}>{e.nome}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </OptionalFilters>
        {fResponsavel !== "all" && (
          <ActiveFilterChip
            label={`Responsável: ${responsaveis.find((r) => r.id === fResponsavel)?.nome ?? "—"}`}
            onRemove={() => setFResponsavel("all")}
          />
        )}
        {fEmpresa !== "all" && (
          <ActiveFilterChip
            label={`Empresa: ${empresas.find((e) => e.id === fEmpresa)?.nome ?? "—"}`}
            onRemove={() => setFEmpresa("all")}
          />
        )}
      </div>

      {natureza === "abordagens" && (
        <>
          <Tabs value={acao} onValueChange={(v) => setAcao(v as AcaoAbordagem)} className="mb-3">
            <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
              {ACOES_ABORDAGEM.map((a) => <TabsTrigger key={a.key} value={a.key}>{a.label}</TabsTrigger>)}
            </TabsList>
          </Tabs>

          <Card>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Contato</TableHead>
                  <TableHead>Empresa</TableHead>
                  <TableHead>Cargo / Área</TableHead>
                  <TableHead>Status da cadência</TableHead>
                  <TableHead>Próxima ação</TableHead>
                  <TableHead>Data prevista</TableHead>
                  {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                  <TableHead>Prioridade</TableHead>
                  <TableHead>Responsável</TableHead>
                  <TableHead className="w-32">Ações</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
                {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
                {!isLoading && !isError && abordagensExibidas.length === 0 && (
                  <TableRow><TableCell colSpan={10}><EstadoVazioSecao /></TableCell></TableRow>
                )}
                {abordagensPagina.map((a) => {
                  const mensagens = contatoMensagem.get(a.contatoId);
                  const copiarRelevante = a.tipo === "enviar_convite" ? { label: "Copiar mensagem de conexão", texto: mensagens?.mensagemConexao }
                    : a.tipo === "enviar_primeira_mensagem" ? { label: "Copiar primeira mensagem", texto: mensagens?.mensagemPrimeiroContato }
                    : null;
                  const podeReagendar = podeReagendarCadencia(a);
                  // Ação explícita "Ainda não aceitou" (conta verificação — nunca o
                  // reagendamento simples abaixo) — só para os status de CONVITE
                  // (Convite enviado/Não aceitou), nunca para os de mensagem, e só
                  // quando a migration/flag já estiverem ativas (com a flag false,
                  // esta condição é sempre false e a linha se comporta EXATAMENTE
                  // como antes desta tarefa: só o botão de reagendar simples).
                  const podeVerificarAceite =
                    VERIFICACOES_ACEITE_DISPONIVEL &&
                    podeRegistrarVerificacaoAceite(a.statusCadencia) &&
                    (isAtividadeHoje(a) || isAtividadeAtrasada(a));
                  return (
                    <TableRow key={a.contatoId}>
                      <TableCell className="text-sm">
                        <ContatoNomeLinkedin id={a.contatoId} nome={a.contatoNome} linkedin={a.linkedin} />
                      </TableCell>
                      <TableCell className="text-sm">
                        {a.empresaId ? <Link to="/empresas/$id" params={{ id: a.empresaId }} className="hover:underline hover:text-accent">{a.empresaNome}</Link> : "—"}
                      </TableCell>
                      <TableCell className="text-sm text-muted-foreground">{[a.cargo, a.area].filter(Boolean).join(" · ") || "—"}</TableCell>
                      <TableCell className="text-sm">
                        <InlineBadgeSelect
                          value={a.statusCadencia}
                          options={getTransicoesValidasStatus(a.statusCadencia)}
                          renderBadge={(v) => <StatusBadge value={v} />}
                          disabled={alterarStatusCadenciaMut.isPending}
                          onSave={(v) => mudarStatusCadencia(a, v)}
                        />
                      </TableCell>
                      <TableCell className="text-sm max-w-[220px]" title={a.acaoRecomendada}>{a.acaoRecomendada}</TableCell>
                      <TableCell className="text-sm">{a.dataPrevista ? formatDateBR(a.dataPrevista) : "—"}</TableCell>
                      {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={a.dataPrevista} /></TableCell>}
                      <TableCell>{a.prioridade ? <PriorityBadge value={a.prioridade} /> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                      <TableCell className="text-sm">{a.responsavelNome}</TableCell>
                      <TableCell>
                        <div className="flex gap-1 justify-end flex-wrap">
                          {getLinkedinHref(a.linkedin) && (
                            <Button size="icon" variant="ghost" asChild title="Abrir LinkedIn">
                              <a href={getLinkedinHref(a.linkedin)!} target="_blank" rel="noopener noreferrer"><ExternalLink className="h-4 w-4" /></a>
                            </Button>
                          )}
                          {copiarRelevante?.texto && (
                            <Button size="icon" variant="ghost" title={copiarRelevante.label} onClick={() => copiarTexto(copiarRelevante.texto!, copiarRelevante.label)}>
                              <Copy className="h-4 w-4" />
                            </Button>
                          )}
                          {podeVerificarAceite ? (
                            <Button
                              size="icon"
                              variant="ghost"
                              disabled={registrarVerificacaoAceiteMut.isPending}
                              title={`Ainda não aceitou — registra verificação ${a.verificacoesConvite + 1} de ${MAX_VERIFICACOES_ACEITE}`}
                              onClick={() =>
                                registrarVerificacaoAceiteMut.mutate({
                                  id: a.contatoId,
                                  contagemAtual: a.verificacoesConvite,
                                  status: a.statusCadencia,
                                })
                              }
                            >
                              <UserX className="h-4 w-4 text-warning-foreground" />
                            </Button>
                          ) : (
                            podeReagendar && (
                              <Button size="icon" variant="ghost" title={a.rotuloReagendar!} onClick={() => reagendarContatoMut.mutate({ id: a.contatoId, status: a.statusCadencia })}>
                                <CalendarClock className="h-4 w-4 text-warning-foreground" />
                              </Button>
                            )
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <ListPagination page={page} totalPages={totalPaginas} totalItems={abordagensExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
          </Card>
        </>
      )}

      {natureza === "tarefas" && (
        <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tarefa</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Empresa relacionada</TableHead>
                <TableHead>Contato relacionado</TableHead>
                <TableHead>Vencimento</TableHead>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <TableHead>Prioridade</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Responsável</TableHead>
                <TableHead className="w-28">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
              {!isLoading && !isError && tarefasExibidas.length === 0 && (
                <TableRow><TableCell colSpan={10}><EstadoVazioSecao /></TableCell></TableRow>
              )}
              {tarefasPagina.map((t) => (
                <TableRow key={t.id}>
                  <TableCell className="text-sm font-medium"><TaskLink taskId={t.id} titulo={t.titulo}>{t.titulo}</TaskLink></TableCell>
                  <TableCell className="text-sm text-muted-foreground">{t.tipo ?? "—"}</TableCell>
                  <TableCell className="text-sm">
                    {t.empresaId ? <Link to="/empresas/$id" params={{ id: t.empresaId }} className="hover:underline hover:text-accent">{t.empresaNome}</Link> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.contatos.length === 0 && "—"}
                    {t.contatos.length > 0 && (
                      <div className="flex items-center gap-1 flex-wrap" aria-label={formatarContatosResumo(t.contatos)}>
                        <ContatoNomeLinkedin id={t.contatos[0].id} nome={t.contatos[0].nome} linkedin={t.contatos[0].linkedin} />
                        {t.contatos.length > 1 && (
                          <span className="text-xs text-muted-foreground shrink-0" title={t.contatos.slice(1).map((c) => c.nome).join(", ")}>
                            +{t.contatos.length - 1}
                          </span>
                        )}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="text-sm">{t.dataPrevista ? formatDateBR(t.dataPrevista) : "—"}</TableCell>
                  {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={t.dataPrevista} /></TableCell>}
                  <TableCell>{t.prioridade ? <PriorityBadge value={t.prioridade} /> : <span className="text-muted-foreground text-sm">—</span>}</TableCell>
                  <TableCell className="text-sm">{t.status}</TableCell>
                  <TableCell className="text-sm">{t.responsavelNome}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end">
                      <Button size="icon" variant="ghost" title="Marcar concluída" onClick={() => concluirTarefaMut.mutate(t.id)}>
                        <Check className="h-4 w-4 text-success" />
                      </Button>
                      {isAtividadeAtrasada(t) && (
                        <Button size="icon" variant="ghost" title="Reagendar +1 dia" onClick={() => reagendarTarefaMut.mutate(t.id)}>
                          <CalendarClock className="h-4 w-4 text-warning-foreground" />
                        </Button>
                      )}
                      <Button size="icon" variant="ghost" asChild title="Abrir tarefa">
                        <Link to="/tarefas/$id" params={{ id: t.id }}><ExternalLink className="h-4 w-4" /></Link>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPaginas} totalItems={tarefasExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </Card>
      )}

      {natureza === "oportunidades" && (
        <>
          <Tabs value={fTipo} onValueChange={(v) => setFTipo(v as typeof fTipo)} className="mb-3">
            <TabsList className="h-auto flex-wrap justify-start gap-1 p-1">
              <TabsTrigger value="all">Todos os tipos</TabsTrigger>
              <TabsTrigger value="oportunidade">Oportunidades</TabsTrigger>
              <TabsTrigger value="negocio">Negociações</TabsTrigger>
            </TabsList>
          </Tabs>
          {oportunidadesSemData.length > 0 && (
            <div className="mb-3 text-sm rounded-md border border-warning/40 bg-warning/10 text-warning-foreground px-3 py-2">
              {oportunidadesSemData.length} oportunidade(s)/negócio(s) ativo(s) sem próxima ação definida — não
              aparecem em {janela === "hoje" ? "Hoje" : "Atrasadas"} porque não têm data, mas continuam pendentes de acompanhamento.
            </div>
          )}
          <Card>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Oportunidade / Negócio</TableHead>
                <TableHead>Empresa</TableHead>
                <TableHead>Etapa / Status</TableHead>
                <TableHead>Valor</TableHead>
                <TableHead>Probabilidade</TableHead>
                <TableHead>Próximo passo</TableHead>
                <TableHead>Próximo follow-up</TableHead>
                {mostrarColunaAtraso && <TableHead>Atraso</TableHead>}
                <TableHead>Responsável</TableHead>
                <TableHead className="w-40">Ações</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={10} className="text-center text-muted-foreground py-8">Carregando…</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={10} className="text-center text-destructive py-8">Erro ao carregar atividades — tente atualizar a página.</TableCell></TableRow>}
              {!isLoading && !isError && oportunidadesExibidas.length === 0 && (
                <TableRow><TableCell colSpan={10}><EstadoVazioSecao /></TableCell></TableRow>
              )}
              {oportunidadesPagina.map((o) => (
                <TableRow key={`${o.origem}:${o.id}`}>
                  <TableCell className="text-sm font-medium">{o.nome}</TableCell>
                  <TableCell className="text-sm">
                    {o.empresaId ? <Link to="/empresas/$id" params={{ id: o.empresaId }} className="hover:underline hover:text-accent">{o.empresaNome}</Link> : "—"}
                  </TableCell>
                  <TableCell className="text-sm">{o.etapaOuStatus}</TableCell>
                  <TableCell className="text-sm">{o.valor != null ? o.valor.toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }) : "—"}</TableCell>
                  <TableCell className="text-sm">{o.probabilidade != null ? `${o.probabilidade}%` : "—"}</TableCell>
                  <TableCell className="text-sm max-w-[200px]" title={o.proximoPasso ?? undefined}>{o.proximoPasso ?? "—"}</TableCell>
                  <TableCell className="text-sm">{o.dataPrevista ? formatDateBR(o.dataPrevista) : "—"}</TableCell>
                  {mostrarColunaAtraso && <TableCell><PrazoBadge dataPrevista={o.dataPrevista} /></TableCell>}
                  <TableCell className="text-sm">{o.responsavelNome}</TableCell>
                  <TableCell>
                    <div className="flex gap-1 justify-end flex-wrap">
                      {o.origem === "negocio" ? (
                        <Button size="sm" variant="ghost" asChild><Link to="/negocios/$id" params={{ id: o.id }}>Abrir negócio</Link></Button>
                      ) : (
                        <Button size="sm" variant="ghost" asChild><Link to="/oportunidades">Abrir oportunidade</Link></Button>
                      )}
                      <Button size="sm" variant="ghost" asChild><Link to="/interacoes">Registrar interação</Link></Button>
                      <Button size="sm" variant="ghost" asChild><Link to="/tarefas">Criar tarefa</Link></Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPagination page={page} totalPages={totalPaginas} totalItems={oportunidadesExibidas.length} pageSize={PAGE_SIZE} onPageChange={setPage} />
        </Card>
        </>
      )}

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={alterarStatusCadenciaMut.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao) => {
          if (!perdaPendente) return;
          alterarStatusCadenciaMut.mutate({
            id: perdaPendente.contatoId,
            patch: {
              ...aplicarRegraFollowupPorStatus(
                { status: perdaPendente.statusAtual, data_primeira_abordagem: perdaPendente.dataPrimeiraAbordagem },
                "Perdido",
              ),
              perda_motivos: motivos,
              motivo_perda: observacao,
            },
            historico: { statusAnterior: perdaPendente.statusAtual, empresaId: perdaPendente.empresaId },
          });
          setPerdaPendente(null);
        }}
      />
    </PageShell>
  );
}
