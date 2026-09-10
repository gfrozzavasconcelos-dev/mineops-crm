import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, QueryState } from "@/components/PageShell";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { AbrirLinkedinsButton } from "@/components/atividades/AbrirLinkedinsButton";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { InlineBadgeSelect, InlineSelect, InlineMultiSelect } from "@/components/InlineEdit";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ConflitoEmpresaDialog } from "@/components/ConflitoEmpresaDialog";
import { useConflitoEmpresaEmAgendamento } from "@/hooks/useConflitoEmpresaEmAgendamento";
import { ImportarContatosEmpresaDialog } from "@/components/importacao/ImportarContatosEmpresaDialog";
import { ProximaAcaoCard } from "@/components/ProximaAcaoCard";
import {
  ProximaAcaoDialog,
  type ProximaAcaoFormValues,
} from "@/components/empresas/ProximaAcaoDialog";
import { Badge } from "@/components/ui/badge";
import {
  ArrowLeft,
  ArrowRight,
  Pencil,
  Plus,
  ExternalLink,
  CheckCircle2,
  CalendarClock,
  XCircle,
  Trash2,
  Download,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  STATUS_EMPRESA,
  PRIORIDADE_EMPRESA,
  PRIORIDADE_CONTATO,
  CANAIS_CONVERSA,
  AREAS,
  SERVICOS_PRODUTOS_CONTATO,
  normalizarArrayServicosProduto,
  getOpcoesStatusComLegado,
  formatarServicosProdutoCSV,
} from "@/lib/crm/constants";
import {
  FilterableColumnHeader,
  MultiSelectFilterList,
  ActiveFilterChip,
} from "@/components/FilterableColumnHeader";
import { Input } from "@/components/ui/input";
import {
  filtrarContatosSecao,
  statusPresentesNaSecao,
  OPCAO_SEM_AREA,
} from "@/lib/crm/filtrosContatoEmpresa";
import { IconeObservacao } from "@/components/IconeObservacao";
import { JornadaComercial } from "@/components/comercial/JornadaComercial";
import { AcoesRapidasContato } from "@/components/comercial/AcoesRapidasContato";
import { OrigemLeadBadge } from "@/components/comercial/OrigemLeadBadge";
import { useModeloComercialPagina } from "@/hooks/useModeloComercialPagina";
import type { ModeloComercialContato } from "@/lib/crm/modeloComercial";
import {
  statusComercialEmpresa,
  getProximaAcaoEmpresa,
  agruparContatosEmpresa,
  isEmpresaNaoMapeada,
  isContatoAindaNaoAbordado,
  isContatoConectado,
  isContatoJaAbordado,
  isContatoIniciado,
  STATUS_MENSAGEM_OU_ALEM,
  STATUS_JA_ABORDADO,
  STATUS_AINDA_NAO_ABORDADO,
  STATUS_EM_AGENDAMENTO,
  STATUS_ABORDADO_ENCERRADO,
} from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos,
  comSelectPerdaMotivos,
  comSelectServicosProdutos,
  protegerPatchServicosProduto,
  garantirPatchNaoVazio,
  comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import {
  formatDateBR,
  formatMoeda,
  getLinkedinHref,
  getSafeExternalHref,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
import { toCSV, downloadCSV, slugifyNomeEmpresa } from "@/lib/crm/csv";
import { getSituacaoNegociosEmpresa, STATUS_RESUMO_LABEL } from "@/lib/crm/negocios";
import {
  getProximoContatoParaAbordagem,
  isFollowupVencido,
  diasDeAtraso,
  aplicarRegraFollowupPorStatus,
  type PatchRegraFollowup,
} from "@/lib/crm/atividades";
import { contatoTemAcaoPendente, contatoTemFollowupVencido } from "@/lib/crm/verificacoesAceite";
import { useAuth } from "@/lib/auth/AuthProvider";
import { atualizarContatoComTransicaoStatus } from "@/lib/crm/historico";
import { invalidarCacheContatos, invalidarCacheEmpresas } from "@/lib/crm/cacheKeys";
import { useExcluirContato } from "@/hooks/useExcluirContato";
import { usePendingKeys } from "@/hooks/usePendingKeys";
import { useResponsaveis } from "@/hooks/useResponsaveis";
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

export const Route = createFileRoute("/empresas/$id")({
  component: EmpresaDetailPage,
});

type Empresa = {
  id: string;
  nome: string;
  pais: string | null;
  estado: string | null;
  segmento: string | null;
  tipo_operacao: string | null;
  porte: string | null;
  website: string | null;
  linkedin: string | null;
  status: string;
  prioridade: string;
  observacoes: string | null;
  responsavel_id: string | null;
  mapeada: boolean;
};
type Contato = {
  id: string;
  nome: string;
  cargo: string;
  area: string | null;
  senioridade: string | null;
  status: string;
  prioridade: string;
  proximo_followup: string | null;
  linkedin: string | null;
  data_primeira_abordagem: string | null;
  data_ultima_interacao: string | null;
  responsavel_id: string | null;
  observacoes: string | null;
  /** Origem do cadastro — alimenta OrigemLeadBadge (lead PRM Minitab). */
  fonte: string | null;
  canais_conversa: string[] | null;
  motivo_perda?: string | null;
  perda_motivos?: string[] | null;
  servicos_produtos?: string[] | null;
  verificacoes_convite?: number | null;
};
type Oportunidade = { id: string; etapa: string };
type Negocio = {
  id: string;
  nome: string;
  status: string;
  valor_total: number | null;
  moeda: string;
  quantidade_licencas: number | null;
  tipo_licenca: string | null;
  periodo_contratado: string | null;
  duracao_meses: number | null;
  data_envio_proposta: string | null;
  proximo_followup: string | null;
  probabilidade: number | null;
  responsavel_id: string | null;
};
type Responsavel = { id: string; nome: string };

function EmpresaDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const [openEdit, setOpenEdit] = useState(false);
  const [edit, setEdit] = useState<Partial<Empresa> | null>(null);
  const [importarContatosOpen, setImportarContatosOpen] = useState(false);
  // Reestruturação em tabs (redesign "Precision Enterprise", 2026-09-05 —
  // Seção 10): os 5 grupos de contato + Negócios + Observações eram 7 Cards
  // empilhados, sempre todos renderizados ao mesmo tempo. "aba" separa
  // Visão geral/Contatos/Negócios; "grupoContato" (segmentado, dentro da aba
  // Contatos) garante que só UM dos 5 grupos renderiza por vez — nunca mais
  // os 5 simultâneos (nem o caso extremo de uma seção com centenas de
  // contatos abertos ao lado de outras 4 seções completas).
  const [aba, setAba] = useState<"visao-geral" | "contatos" | "negocios">("visao-geral");
  const [grupoContato, setGrupoContato] = useState<
    "agendamento" | "conectado" | "nutricao" | "encerrado" | "nao-abordado"
  >("agendamento");

  const {
    data: empresa,
    isLoading,
    isError,
    isRefetching,
    refetch,
    error: empresaError,
  } = useQuery({
    queryKey: ["empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("empresas")
        .select(
          "id,nome,pais,estado,segmento,tipo_operacao,porte,website,linkedin,status,prioridade,observacoes,responsavel_id,mapeada",
        )
        .eq("id", id)
        .single();
      if (error) throw error;
      return data as Empresa;
    },
  });
  if (isError && import.meta.env.DEV) console.error("[Empresa] falha ao carregar:", empresaError);
  const { data: contatos = [] } = useQuery({
    queryKey: ["contatos-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select(
          comSelectVerificacoesAceite(
            comSelectServicosProdutos(
              comSelectPerdaMotivos(
                "id,nome,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,data_primeira_abordagem,data_ultima_interacao,responsavel_id,observacoes,fonte,canais_conversa,motivo_perda",
              ),
            ),
          ),
        )
        .eq("empresa_id", id)
        .order("nome");
      if (error) throw error;
      // `comSelectPerdaMotivos`/`comSelectServicosProdutos` montam o select em runtime
      // (não são um literal) — o gerador de tipos do supabase-js não consegue inferir
      // a forma exata nesse caso e cai num tipo de erro genérico; o formato real bate
      // com `Contato[]`.
      return data as unknown as Contato[];
    },
    // Extensão Chrome grava direto no Supabase nestes mesmos contatos — sem isso,
    // quem está com a página da empresa aberta só veria a mudança após F5 (achado
    // da auditoria de publicação; mesmo motivo do override em contatos/$id.tsx).
    refetchOnWindowFocus: true,
  });
  const { data: oportunidades = [] } = useQuery({
    queryKey: ["oportunidades-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("oportunidades")
        .select("id,etapa")
        .eq("empresa_id", id);
      if (error) throw error;
      return data as Oportunidade[];
    },
  });
  const { data: responsaveis = [] } = useResponsaveis();
  const { data: negocios = [] } = useQuery({
    queryKey: ["negocios-por-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("negocios")
        .select(
          "id,nome,status,valor_total,moeda,quantidade_licencas,tipo_licenca,periodo_contratado,duracao_meses,data_envio_proposta,proximo_followup,probabilidade,responsavel_id",
        )
        .eq("empresa_id", id);
      if (error) throw error;
      return data as Negocio[];
    },
  });
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  // Situação comercial da empresa = status canônico mais avançado entre os
  // contatos vinculados (statusComercialEmpresa, situacao.ts) — substitui
  // `situacaoEmpresa`/SituacaoBadge (removidos nesta tarefa, fechamento da
  // taxonomia canônica de 2026-09-04): nunca mais um vocabulário próprio
  // ("Conversa ativa"...) divergente do status literal exibido ao lado.
  const statusComercial = useMemo(() => statusComercialEmpresa(contatos), [contatos]);
  const proximaAcao = useMemo(
    () => getProximaAcaoEmpresa(contatos, oportunidades),
    [contatos, oportunidades],
  );
  const situacaoNegocios = useMemo(() => getSituacaoNegociosEmpresa(negocios), [negocios]);
  const proximoFollowupNegocio =
    negocios
      .map((n) => n.proximo_followup)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;
  const responsavelNegocios = negocios.find((n) => n.responsavel_id)?.responsavel_id ?? null;

  // Classificação única (agruparContatosEmpresa, situacao.ts) — fonte dos 5
  // BLOCOS DE LISTA desta página (cada contato aparece numa única lista).
  const grupos = useMemo(() => agruparContatosEmpresa(contatos), [contatos]);
  const { naoAbordados, conectados, abordadosAtivos, abordadosEncerrados, emAgendamento } = grupos;

  // Cards do topo "Ainda não abordados"/"Conectados"/"Já abordados" — DIMENSÕES
  // INDEPENDENTES, não uma partição: um contato "Conectado" sem mensagem conta
  // ao mesmo tempo em "Ainda não abordados" e em "Conectados" (Seção 7/9 da
  // tarefa de indicadores comerciais). Nunca usar `grupos` (partição exclusiva,
  // só para os blocos de lista abaixo) para estes 3 números.
  const cardAindaNaoAbordados = useMemo(
    () => contatos.filter((c) => isContatoAindaNaoAbordado(c)).length,
    [contatos],
  );
  const cardConectados = useMemo(
    () => contatos.filter((c) => isContatoConectado(c)).length,
    [contatos],
  );
  const cardJaAbordados = useMemo(
    () => contatos.filter((c) => isContatoJaAbordado(c)).length,
    [contatos],
  );

  // Modelo comercial de TODOS os contatos desta empresa — UMA consulta de
  // interações para o conjunto inteiro (o hook usa `.in`), nunca uma por linha.
  // A empresa já carrega seus contatos de uma vez, então não há paginação a
  // preservar aqui e a jornada vale para a lista completa.
  const { modeloPorContato } = useModeloComercialPagina(contatos);

  // Causa raiz corrigida (2026-08-13, estendida em 2026-08-14): antes tomava o
  // MÍNIMO `proximo_followup` de TODOS os contatos, inclusive Perdido/Ganho/
  // Cliente/"Em nutrição" (nunca ação pendente de fato) e, desde 2026-08-14,
  // também excluído quem já esgotou o teto de "Verificações sem aceite" —
  // esse contato continua com status "Convite enviado"/"Em agendamento" (a
  // verificação nunca muda o status), e a ÚLTIMA verificação de propósito não
  // reagenda `proximo_followup` (a razão do teto existir), então a data velha
  // que sobra ali voltaria a aparecer como pendência (contatoTemAcaoPendente,
  // verificacoesAceite.ts — mesma régua de /atividades-atrasadas). Filtrar
  // ANTES de tomar o mínimo garante que o badge "Próximo follow-up"/"Atraso"
  // do cabeçalho da empresa nunca mostre uma pendência que não existe.
  const contatosComAcaoPendente = contatos.filter(contatoTemAcaoPendente);
  const proximoFollowup =
    contatosComAcaoPendente
      .map((c) => c.proximo_followup)
      .filter((d): d is string => !!d)
      .sort()[0] ?? null;
  const followupVencido = proximoFollowup
    ? isFollowupVencido({ proximo_followup: proximoFollowup })
    : false;
  const followupAtraso = followupVencido && proximoFollowup ? diasDeAtraso(proximoFollowup) : null;

  // "Contato atual" = alguém já em conversa ativa; senão quem já aceitou a conexão
  // e aguarda a primeira mensagem ("Conectado"); senão quem está com convite
  // enviado/verificação pendente de aceite — o primeiro de cada lista, sem
  // ranqueamento sofisticado.
  const contatoConectado = conectados[0] ?? null;
  const contatoAguardandoAceite =
    contatos.find((c) => c.status === "Convite enviado" || c.status === "Não aceitou") ?? null;
  const contatoAtualRelacionado =
    emAgendamento[0] ?? contatoConectado ?? contatoAguardandoAceite ?? null;
  const proximoContatoSugerido = useMemo(
    () => getProximoContatoParaAbordagem(naoAbordados),
    [naoAbordados],
  );
  const contatoParaAbrir = contatoAtualRelacionado ?? proximoContatoSugerido;

  const saveMut = useMutation({
    mutationFn: async (payload: Partial<Empresa>) => {
      const { error } = await supabase
        .from("empresas")
        .update({
          status: payload.status,
          prioridade: payload.prioridade,
          responsavel_id: payload.responsavel_id,
          observacoes: payload.observacoes,
        } as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheEmpresas(qc);
      toast.success("Empresa atualizada");
      setOpenEdit(false);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a empresa.")),
  });

  // Toggle imediato, fora do diálogo de edição (mesmo padrão de negocios/$id.tsx
  // para campos booleanos avulsos) — atualiza dashboard/listagem/página da
  // empresa via as mesmas queryKeys já invalidadas por saveMut acima.
  const mapeadaMut = useMutation({
    mutationFn: async (mapeada: boolean) => {
      const { error } = await supabase
        .from("empresas")
        .update({ mapeada } as never)
        .eq("id", id);
      if (error) throw error;
    },
    // Update otimista (achado desta auditoria — inconsistência de UX): o
    // mesmo campo "Mapeada" já é otimista em empresas/index.tsx (fieldMut) —
    // aqui, na página de detalhe, o checkbox esperava o round-trip completo
    // para refletir a mudança. Rollback para o valor anterior em onError.
    onMutate: async (mapeada) => {
      const anterior = qc.getQueryData<Empresa>(["empresa", id]);
      qc.setQueryData<Empresa>(["empresa", id], (old) => (old ? { ...old, mapeada } : old));
      return { anterior };
    },
    onSuccess: () => {
      invalidarCacheEmpresas(qc);
      toast.success("Empresa atualizada");
    },
    onError: (e: Error, _mapeada, context) => {
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar a empresa."));
      if (context?.anterior) qc.setQueryData(["empresa", id], context.anterior);
    },
  });

  // Exportação de TODOS os contatos desta empresa — consulta dedicada (nunca
  // reaproveita `contatos`/nenhuma seção/filtro/paginação da tela: sempre a
  // empresa inteira, por empresa_id, na hora do clique). Nunca escreve no banco.
  // Exclui somente Status/Prioridade (regra permanente de exportação de
  // contatos); mantém os demais campos seguros disponíveis, mesmo os que esta
  // página nem exibe hoje (email/telefone/canal/fonte).
  const exportarContatosMut = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select(
          comSelectServicosProdutos(
            "nome,cargo,area,senioridade,linkedin,email,telefone,canal_principal,canais_conversa,fonte,observacoes",
          ),
        )
        .eq("empresa_id", id)
        .order("nome");
      if (error) throw error;
      // `comSelectServicosProdutos` monta o select em runtime — mesmo caso do
      // comentário acima na query `contatos-por-empresa`.
      return data as unknown as {
        nome: string;
        cargo: string;
        area: string | null;
        senioridade: string | null;
        linkedin: string | null;
        email: string | null;
        telefone: string | null;
        canal_principal: string | null;
        canais_conversa: string[] | null;
        fonte: string | null;
        observacoes: string | null;
        servicos_produtos?: string[] | null;
      }[];
    },
    onSuccess: (rows) => {
      if (!rows || rows.length === 0) {
        toast.info("Nenhum contato para exportar nesta empresa.");
        return;
      }
      const linhas = rows.map((c) => ({
        Nome: c.nome,
        Empresa: empresa!.nome,
        Cargo: c.cargo,
        Área: c.area ?? "",
        Senioridade: c.senioridade ?? "",
        LinkedIn: c.linkedin ?? "",
        "E-mail": c.email ?? "",
        Telefone: c.telefone ?? "",
        Canal: c.canal_principal ?? "",
        "Canais de conversa": (c.canais_conversa ?? []).join("; "),
        Fonte: c.fonte ?? "",
        "Serviço/Produto": formatarServicosProdutoCSV(c.servicos_produtos),
        Observações: c.observacoes ?? "",
      }));
      const csv = toCSV(linhas);
      const data = new Date().toISOString().slice(0, 10);
      downloadCSV(`contatos-${slugifyNomeEmpresa(empresa!.nome)}-${data}.csv`, csv);
      toast.success(
        `${rows.length} contato${rows.length === 1 ? "" : "s"} exportado${rows.length === 1 ? "" : "s"}`,
      );
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível exportar os contatos desta empresa.")),
  });

  // Edição rápida (chips) dos contatos direto nesta página — mesmo padrão e
  // MESMA invalidação de queries já usados em contatos/index.tsx (fieldMut),
  // acrescida de "contatos-por-empresa" (a query própria desta página) para o
  // contato reagrupar (agruparContatosEmpresa) sem precisar de reload.
  const fieldMutContato = useMutation({
    mutationFn: async ({
      id: contatoId,
      patch,
      historicoStatusAnterior,
    }: {
      id: string;
      patch: Partial<Contato>;
      // Presente só quando o patch inclui troca de status — dispara o registro
      // no histórico de transições (best-effort, nunca bloqueia esta mutation).
      historicoStatusAnterior?: string;
    }) => {
      const patchProtegido = protegerPatchServicosProduto(protegerPatchPerdaMotivos(patch));
      garantirPatchNaoVazio(patch, patchProtegido);
      await atualizarContatoComTransicaoStatus(supabase, {
        id: contatoId,
        patch: patchProtegido,
        transicao:
          historicoStatusAnterior !== undefined && patch.status
            ? {
                statusAnterior: historicoStatusAnterior,
                statusNovo: patch.status,
                empresaId: id,
                origemAlteracao: "pagina_empresa",
              }
            : undefined,
      });
    },
    onSuccess: () => {
      // ["contatos-por-empresa"] (a lista desta página) faz parte do conjunto
      // único desde 2026-09-04 — nada a invalidar à mão aqui.
      invalidarCacheContatos(qc);
      toast.success("Contato atualizado");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar o contato.")),
  });
  // Estado de salvamento por CONTATO+CAMPO (nunca a mutation inteira) — ver
  // src/hooks/usePendingKeys.ts e mesma correção em contatos/index.tsx.
  const salvandoCampoContato = usePendingKeys();
  const [perdaPendenteContato, setPerdaPendenteContato] = useState<{
    id: string;
    patch: PatchRegraFollowup;
    statusAnterior: string;
  } | null>(null);
  const conflitoEmpresa = useConflitoEmpresaEmAgendamento();

  // Exclusão segura de contato direto do card — mesma mutation centralizada
  // (src/hooks/useExcluirContato.ts) usada no perfil do contato e na
  // listagem. Invalida "contatos-por-empresa" (já feito pelo hook), então o
  // card some e os contadores desta página atualizam sozinhos, sem recarregar
  // a página nem perder os filtros das seções.
  const [contatoParaExcluir, setContatoParaExcluir] = useState<Contato | null>(null);
  const excluirContatoMut = useExcluirContato({ onSuccess: () => setContatoParaExcluir(null) });

  // Próxima ação comercial MANUAL da empresa (tabela proxima_acao_empresa) —
  // sempre que existir uma ação pendente/reagendada, ela PREVALECE sobre a
  // sugestão automática (getProximaAcaoEmpresa) — ver JSX abaixo. Não existe
  // nenhuma automação que escreva nesta tabela (só a UI, via os mutations
  // abaixo), então uma ação manual nunca é sobrescrita silenciosamente.
  const { data: acaoManual } = useQuery({
    queryKey: ["proxima-acao-empresa", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("proxima_acao_empresa")
        .select(
          "id,descricao,status,data_prevista,hora,prioridade,responsavel_id,contato_id,proximo_contato_sugerido_id,observacoes,created_at",
        )
        .eq("empresa_id", id)
        .in("status", ["pendente", "reagendada"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const [acaoDialog, setAcaoDialog] = useState<"criar" | "editar" | "reagendar" | null>(null);
  // Achado da auditoria global: "Remover" próxima ação disparava a mutation
  // destrutiva direto no clique, sem confirmação — diferente de excluir
  // contato/empresa, que já pedem confirmação.
  const [confirmarRemoverAcao, setConfirmarRemoverAcao] = useState(false);

  function invalidarProximaAcao() {
    qc.invalidateQueries({ queryKey: ["proxima-acao-empresa", id] });
    // Removida a invalidação de ["atividades"] (achado do check-up pós-segurança):
    // "Atividades de hoje"/"atrasadas" ainda não leem proxima_acao_empresa, então
    // esse prefixo disparava até 5 refetches de tabela inteira (useAtividadesData.ts)
    // a cada criar/editar/concluir/remover ação manual, sem nenhum efeito visível.
    // Reintroduzir de forma específica (ex.: ["atividades","proxima-acao-empresa"])
    // quando essa integração existir de fato.
  }

  const salvarAcaoMut = useMutation({
    mutationFn: async ({
      valores,
      statusAlvo,
    }: {
      valores: ProximaAcaoFormValues;
      statusAlvo?: "reagendada";
    }) => {
      const payload = {
        empresa_id: id,
        descricao: valores.descricao,
        contato_id: valores.contato_id,
        proximo_contato_sugerido_id: valores.proximo_contato_sugerido_id,
        data_prevista: valores.data_prevista,
        hora: valores.hora,
        responsavel_id: valores.responsavel_id,
        prioridade: valores.prioridade,
        observacoes: valores.observacoes,
        ...(statusAlvo ? { status: statusAlvo } : {}),
      };
      if (acaoManual) {
        const { error } = await supabase
          .from("proxima_acao_empresa")
          .update(payload as never)
          .eq("id", acaoManual.id);
        if (error) throw error;
      } else {
        const { error } = await supabase
          .from("proxima_acao_empresa")
          .insert({ ...payload, origem: "manual" } as never);
        if (error) throw error;
      }
    },
    onSuccess: (_data, vars) => {
      invalidarProximaAcao();
      toast.success(vars.statusAlvo === "reagendada" ? "Ação reagendada" : "Próxima ação salva");
      setAcaoDialog(null);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a próxima ação.")),
  });

  const statusAcaoMut = useMutation({
    mutationFn: async ({
      acaoId,
      status,
    }: {
      acaoId: string;
      status: "concluida" | "cancelada";
    }) => {
      const { error } = await supabase
        .from("proxima_acao_empresa")
        .update({ status } as never)
        .eq("id", acaoId);
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      invalidarProximaAcao();
      toast.success(vars.status === "concluida" ? "Ação concluída" : "Ação cancelada");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar a ação.")),
  });

  const removerAcaoMut = useMutation({
    mutationFn: async (acaoId: string) => {
      const { error } = await supabase.from("proxima_acao_empresa").delete().eq("id", acaoId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarProximaAcao();
      toast.success("Ação removida");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível remover a ação.")),
  });

  // O CRM não tem perfis de acesso granulares (ver AuthProvider.tsx — decisão de
  // projeto documentada: "sem RBAC, todo usuário autenticado tem o mesmo acesso").
  // A única fronteira real de permissão é autenticado x anônimo (RouteGuard já
  // impede usuário anônimo de chegar nesta página) — os chips ficam somente-
  // leitura fora do estado "authenticated" como reforço defensivo, mas a
  // validação de fato continua nas policies RLS do Supabase, não alteradas aqui.
  const auth = useAuth();
  const podeEditarContatos = auth.status === "authenticated";

  function salvarCampoContato(contatoId: string, campo: string, patch: Partial<Contato>) {
    const chave = `${contatoId}:${campo}`;
    salvandoCampoContato.add(chave);
    fieldMutContato.mutate(
      { id: contatoId, patch },
      { onSettled: () => salvandoCampoContato.remove(chave) },
    );
  }

  function mudarStatusContato(contato: Contato, novoStatus: string) {
    if (novoStatus === contato.status) return;
    if (novoStatus === "Perdido") {
      const patch = aplicarRegraFollowupPorStatus(contato, novoStatus);
      setPerdaPendenteContato({ id: contato.id, patch, statusAnterior: contato.status });
      return;
    }
    conflitoEmpresa.solicitarTransicao(
      { contatoId: contato.id, empresaId: empresa?.id ?? null, novoStatus },
      () => {
        const patch = aplicarRegraFollowupPorStatus(contato, novoStatus);
        const chave = `${contato.id}:status`;
        salvandoCampoContato.add(chave);
        fieldMutContato.mutate(
          { id: contato.id, patch, historicoStatusAnterior: contato.status },
          { onSettled: () => salvandoCampoContato.remove(chave) },
        );
      },
    );
  }

  const edicaoContatos: EdicaoContatos = {
    podeEditar: podeEditarContatos,
    isSalvando: (contatoId, campo) => salvandoCampoContato.has(`${contatoId}:${campo}`),
    responsaveis,
    onMudarStatus: mudarStatusContato,
    onSalvarCampo: salvarCampoContato,
    onExcluir: (contato) => setContatoParaExcluir(contato),
    excluindo: excluirContatoMut.isPending,
  };

  if (isLoading || isError || !empresa) {
    return (
      <PageShell>
        <QueryState
          isLoading={isLoading}
          isError={isError}
          isEmpty={!isLoading && !isError && !empresa}
          errorLabel="Erro ao carregar esta empresa — verifique sua conexão e atualize a página."
          emptyLabel="Empresa não encontrada."
          onRetry={() => refetch()}
          isRetrying={isRefetching}
        />
      </PageShell>
    );
  }

  return (
    <PageShell>
      <div className="mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="ghost" size="icon" aria-label="Voltar" asChild>
            <Link to="/empresas">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-xl font-semibold">{empresa.nome}</h1>
          <StatusBadge value={empresa.status} />
          <PriorityBadge value={empresa.prioridade} />
          <StatusBadge
            value={statusComercial === "sem_contatos" ? "Sem contatos" : statusComercial}
          />
          <label className="flex items-center gap-1.5 text-xs text-muted-foreground cursor-pointer border rounded-full px-2 py-1">
            <Checkbox
              checked={!isEmpresaNaoMapeada(empresa)}
              disabled={mapeadaMut.isPending}
              onCheckedChange={(c) => mapeadaMut.mutate(!!c)}
            />
            Mapeada
          </label>
          <div className="ml-auto flex items-center gap-1">
            {getLinkedinHref(empresa.linkedin) && (
              <Button asChild size="sm" variant="outline" className="h-8">
                <a href={getLinkedinHref(empresa.linkedin)!} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> LinkedIn
                </a>
              </Button>
            )}
            <RowActionsMenu
              label={empresa.nome}
              onEdit={() => {
                setOpenEdit(true);
                setEdit(empresa);
              }}
              editLabel="Editar situação comercial"
              extraItems={
                <>
                  {getSafeExternalHref(empresa.website) && (
                    <DropdownMenuItem asChild>
                      <a
                        href={getSafeExternalHref(empresa.website)!}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <ExternalLink className="h-4 w-4" /> Abrir website
                      </a>
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    disabled={exportarContatosMut.isPending}
                    onClick={() => exportarContatosMut.mutate()}
                  >
                    <Download className="h-4 w-4" />
                    {exportarContatosMut.isPending ? "Exportando…" : "Exportar contatos"}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setImportarContatosOpen(true)}>
                    <Upload className="h-4 w-4" /> Importar contatos
                  </DropdownMenuItem>
                </>
              }
            />
          </div>
          <Dialog open={openEdit} onOpenChange={setOpenEdit}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Editar situação comercial</DialogTitle>
              </DialogHeader>
              {edit && (
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <Label id="editar-empresa-status-label">Status</Label>
                    <Select
                      value={edit.status ?? ""}
                      onValueChange={(v) => setEdit({ ...edit, status: v })}
                    >
                      <SelectTrigger aria-labelledby="editar-empresa-status-label">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {STATUS_EMPRESA.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label id="editar-empresa-prioridade-label">Prioridade</Label>
                    <Select
                      value={edit.prioridade ?? ""}
                      onValueChange={(v) => setEdit({ ...edit, prioridade: v })}
                    >
                      <SelectTrigger aria-labelledby="editar-empresa-prioridade-label">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PRIORIDADE_EMPRESA.map((s) => (
                          <SelectItem key={s} value={s}>
                            {s}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="col-span-2">
                    <Label id="editar-empresa-responsavel-label">Responsável comercial</Label>
                    <Select
                      value={edit.responsavel_id ?? "none"}
                      onValueChange={(v) =>
                        setEdit({ ...edit, responsavel_id: v === "none" ? null : v })
                      }
                    >
                      <SelectTrigger aria-labelledby="editar-empresa-responsavel-label">
                        <SelectValue />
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
                    <Label htmlFor="editar-empresa-observacoes">Observações</Label>
                    <Textarea
                      id="editar-empresa-observacoes"
                      rows={3}
                      value={edit.observacoes ?? ""}
                      onChange={(e) => setEdit({ ...edit, observacoes: e.target.value })}
                    />
                  </div>
                </div>
              )}
              <DialogFooter>
                <Button onClick={() => edit && saveMut.mutate(edit)} disabled={saveMut.isPending}>
                  {saveMut.isPending ? "Salvando…" : "Salvar"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2">
          <span className="text-sm text-muted-foreground">
            {[
              empresa.segmento,
              empresa.tipo_operacao,
              [empresa.pais, empresa.estado].filter(Boolean).join("/"),
              respMap[empresa.responsavel_id ?? ""],
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-2 @lg:grid-cols-3 @4xl:grid-cols-6 gap-2 mb-4">
        <Indicator
          label="Contatos"
          value={contatos.length}
          search={{ empresaId: id, view: "todos" }}
        />
        {/* O `status` do link é derivado das MESMAS listas dos contadores — se
            divergir, o card mostra um número e o link abre outro conjunto (foi
            exatamente o que aconteceu quando a régua de abordagem mudou). */}
        <Indicator
          label="Ainda não abordados"
          value={cardAindaNaoAbordados}
          search={{ empresaId: id, status: STATUS_AINDA_NAO_ABORDADO.join(",") }}
        />
        <Indicator
          label="Conectados"
          value={cardConectados}
          tone={cardConectados > 0 ? "success" : "default"}
          search={{ empresaId: id, status: "Conectado" }}
        />
        <Indicator
          label="Abordados"
          value={cardJaAbordados}
          search={{ empresaId: id, status: STATUS_JA_ABORDADO.join(",") }}
        />
        <Indicator
          label="Em agendamento"
          value={emAgendamento.length}
          tone="success"
          search={{ empresaId: id, status: STATUS_EM_AGENDAMENTO.join(",") }}
        />
        <Indicator
          label="Encerrados"
          value={abordadosEncerrados.length}
          tone={abordadosEncerrados.length > 0 ? "destructive" : "default"}
          search={{ empresaId: id, status: STATUS_ABORDADO_ENCERRADO.join(",") }}
        />
      </div>

      {acaoManual ? (
        // Ação MANUAL vigente (pendente/reagendada) — sempre prevalece sobre a
        // sugestão automática abaixo, que nem é calculada aqui neste ramo.
        <ProximaAcaoCard
          acao={
            <span className="flex items-center gap-2 flex-wrap">
              {acaoManual.descricao}
              <Badge variant="outline" className="text-[10px] uppercase tracking-wide">
                Manual
              </Badge>
              {acaoManual.status === "reagendada" && (
                <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                  Reagendada
                </Badge>
              )}
            </span>
          }
          itens={[
            ...(acaoManual.data_prevista
              ? [
                  {
                    label: "Data prevista",
                    value:
                      formatDateBR(acaoManual.data_prevista) +
                      (acaoManual.hora ? ` às ${acaoManual.hora}` : ""),
                  },
                ]
              : []),
            { label: "Prioridade", value: acaoManual.prioridade },
            ...(acaoManual.responsavel_id
              ? [{ label: "Responsável", value: respMap[acaoManual.responsavel_id] ?? "—" }]
              : []),
            ...(acaoManual.contato_id
              ? [
                  {
                    label: "Contato",
                    value: (
                      <Link
                        to="/contatos/$id"
                        params={{ id: acaoManual.contato_id }}
                        className="hover:underline hover:text-accent"
                      >
                        {contatos.find((c) => c.id === acaoManual.contato_id)?.nome ?? "—"}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(acaoManual.observacoes
              ? [{ label: "Observações", value: acaoManual.observacoes }]
              : []),
          ]}
          acoesRapidas={
            <>
              <Button size="sm" variant="outline" onClick={() => setAcaoDialog("editar")}>
                <Pencil className="h-3.5 w-3.5 mr-1" /> Editar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={statusAcaoMut.isPending}
                onClick={() => statusAcaoMut.mutate({ acaoId: acaoManual.id, status: "concluida" })}
              >
                <CheckCircle2 className="h-3.5 w-3.5 mr-1" /> Concluir
              </Button>
              <Button size="sm" variant="outline" onClick={() => setAcaoDialog("reagendar")}>
                <CalendarClock className="h-3.5 w-3.5 mr-1" /> Reagendar
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={statusAcaoMut.isPending}
                onClick={() => statusAcaoMut.mutate({ acaoId: acaoManual.id, status: "cancelada" })}
              >
                <XCircle className="h-3.5 w-3.5 mr-1" /> Cancelar
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={removerAcaoMut.isPending}
                onClick={() => setConfirmarRemoverAcao(true)}
              >
                <Trash2 className="h-3.5 w-3.5 mr-1" /> Remover
              </Button>
              {acaoManual.contato_id && (
                <Button size="sm" variant="outline" asChild>
                  <Link to="/contatos/$id" params={{ id: acaoManual.contato_id }}>
                    Abrir contato <ArrowRight className="h-3.5 w-3.5 ml-1" />
                  </Link>
                </Button>
              )}
            </>
          }
        />
      ) : (
        // Sem ação manual cadastrada — mostra a sugestão automática (não
        // editável em si; "Criar ação" grava a primeira ação manual, que passa
        // a prevalecer a partir daí).
        <ProximaAcaoCard
          acao={
            <span className="flex items-center gap-2 flex-wrap">
              {proximaAcao}
              <Badge variant="secondary" className="text-[10px] uppercase tracking-wide">
                Sugestão automática
              </Badge>
            </span>
          }
          itens={[
            ...(contatoAtualRelacionado
              ? [
                  {
                    label: "Contato atual",
                    value: (
                      <Link
                        to="/contatos/$id"
                        params={{ id: contatoAtualRelacionado.id }}
                        className="hover:underline hover:text-accent"
                      >
                        {contatoAtualRelacionado.nome}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(proximoContatoSugerido
              ? [
                  {
                    label: "Próximo contato sugerido",
                    value: (
                      <Link
                        to="/contatos/$id"
                        params={{ id: proximoContatoSugerido.id }}
                        className="hover:underline hover:text-accent"
                      >
                        {proximoContatoSugerido.nome}
                      </Link>
                    ),
                  },
                ]
              : []),
            ...(proximoFollowup
              ? [
                  {
                    label: "Próximo follow-up",
                    value: formatDateBR(proximoFollowup),
                    tone: followupVencido ? ("destructive" as const) : undefined,
                  },
                ]
              : []),
            ...(followupAtraso !== null
              ? [
                  {
                    label: "Atraso",
                    value: `${followupAtraso} dia${followupAtraso === 1 ? "" : "s"}`,
                    tone: "destructive" as const,
                  },
                ]
              : []),
          ]}
          acoesRapidas={
            <>
              {contatoParaAbrir && (
                <Button size="sm" variant="outline" asChild>
                  <Link to="/contatos/$id" params={{ id: contatoParaAbrir.id }}>
                    Abrir contato <ArrowRight className="h-3.5 w-3.5 ml-1" />
                  </Link>
                </Button>
              )}
              <Button size="sm" variant="outline" onClick={() => setAcaoDialog("criar")}>
                <Plus className="h-3.5 w-3.5 mr-1" /> Criar ação
              </Button>
            </>
          }
        />
      )}

      <ProximaAcaoDialog
        open={acaoDialog !== null}
        onCancel={() => setAcaoDialog(null)}
        pending={salvarAcaoMut.isPending}
        modoReagendar={acaoDialog === "reagendar"}
        valorInicial={
          acaoDialog === "criar" || !acaoManual
            ? undefined
            : {
                descricao: acaoManual.descricao,
                contato_id: acaoManual.contato_id,
                proximo_contato_sugerido_id: acaoManual.proximo_contato_sugerido_id,
                data_prevista: acaoManual.data_prevista,
                hora: acaoManual.hora,
                responsavel_id: acaoManual.responsavel_id,
                prioridade: acaoManual.prioridade,
                observacoes: acaoManual.observacoes,
              }
        }
        contatos={contatos.map((c) => ({ id: c.id, nome: c.nome }))}
        responsaveis={responsaveis}
        onConfirm={(valores) =>
          salvarAcaoMut.mutate({
            valores,
            statusAlvo: acaoDialog === "reagendar" ? "reagendada" : undefined,
          })
        }
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as typeof aba)}>
        <TabsList variant="primary">
          <TabsTrigger value="visao-geral" variant="primary">
            Visão geral
          </TabsTrigger>
          <TabsTrigger value="contatos" variant="primary">
            Contatos
          </TabsTrigger>
          <TabsTrigger value="negocios" variant="primary">
            Negócios
          </TabsTrigger>
        </TabsList>

        <TabsContent value="visao-geral" className="pt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base">Observações da empresa</CardTitle>
            </CardHeader>
            <CardContent className="text-sm whitespace-pre-wrap">
              {empresa.observacoes || (
                <span className="text-muted-foreground">Nenhuma observação registrada.</span>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="contatos" className="pt-4">
          {/* Segmentado (não Card por grupo): só UM grupo renderiza por vez —
              corrige o achado real do redesign de 2026-09-05 (uma seção
              expandida com centenas de contatos derrubava 4 outras seções
              completas para baixo dela na mesma tela). */}
          <Tabs
            value={grupoContato}
            onValueChange={(v) => setGrupoContato(v as typeof grupoContato)}
          >
            <TabsList variant="segmented" className="mb-3">
              <TabsTrigger value="agendamento" variant="segmented">
                Em agendamento ({emAgendamento.length})
              </TabsTrigger>
              <TabsTrigger value="conectado" variant="segmented">
                Conectado ({conectados.length})
              </TabsTrigger>
              <TabsTrigger value="nutricao" variant="segmented">
                Em nutrição ({abordadosAtivos.length})
              </TabsTrigger>
              <TabsTrigger value="encerrado" variant="segmented">
                Encerrados ({abordadosEncerrados.length})
              </TabsTrigger>
              <TabsTrigger value="nao-abordado" variant="segmented">
                Não abordados ({naoAbordados.length})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="agendamento">
              <ContatoSection
                titulo="Contatos em agendamento"
                contatos={emAgendamento}
                respMap={respMap}
                tone="success"
                vazio="Nenhum contato em agendamento."
                edicao={edicaoContatos}
                modeloPorContato={modeloPorContato}
                empresaIdAtual={id}
                respMapJornada={respMap}
                abrirLinkedins
              />
            </TabsContent>
            <TabsContent value="conectado">
              <ContatoSection
                titulo="Contato conectado"
                contatos={conectados}
                respMap={respMap}
                tone="success"
                vazio="Nenhum contato aceitou a conexão ainda sem mensagem enviada."
                edicao={edicaoContatos}
                modeloPorContato={modeloPorContato}
                empresaIdAtual={id}
                respMapJornada={respMap}
                abrirLinkedins
              />
            </TabsContent>
            <TabsContent value="nutricao">
              <ContatoSection
                titulo="Contatos em nutrição"
                contatos={abordadosAtivos}
                respMap={respMap}
                vazio="Nenhum contato em nutrição."
                edicao={edicaoContatos}
                modeloPorContato={modeloPorContato}
                empresaIdAtual={id}
                respMapJornada={respMap}
                abrirLinkedins
              />
            </TabsContent>
            <TabsContent value="encerrado">
              <ContatoSection
                titulo="Contatos encerrados / fechados / perdidos"
                contatos={abordadosEncerrados}
                respMap={respMap}
                tone="destructive"
                vazio="Nenhum contato abordado encerrado."
                edicao={edicaoContatos}
                modeloPorContato={modeloPorContato}
                empresaIdAtual={id}
                respMapJornada={respMap}
                abrirLinkedins
              />
            </TabsContent>
            <TabsContent value="nao-abordado">
              <ContatoSection
                titulo="Contatos ainda não abordados"
                contatos={naoAbordados}
                respMap={respMap}
                vazio="Todos os contatos já foram abordados."
                edicao={edicaoContatos}
                modeloPorContato={modeloPorContato}
                empresaIdAtual={id}
                respMapJornada={respMap}
                abrirLinkedins
                linkedinsSoNaoConectado
              />
            </TabsContent>
          </Tabs>
        </TabsContent>

        <TabsContent value="negocios" className="pt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center justify-between flex-wrap gap-2">
                <span>Negócios / Propostas</span>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-normal">
                    {negocios.length}
                  </span>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/negocios" search={{ criarNovo: "sim", empresaId: id }}>
                      <Plus className="h-3.5 w-3.5 mr-1" /> Novo negócio
                    </Link>
                  </Button>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {negocios.length === 0 && (
                <div className="text-xs text-muted-foreground">Nenhum negócio vinculado.</div>
              )}
              {negocios.length > 0 && (
                <div className="text-sm flex flex-wrap items-center gap-x-4 gap-y-1 pb-2 border-b">
                  <span>
                    <span className="text-muted-foreground">Status: </span>
                    <span className="font-medium">
                      {STATUS_RESUMO_LABEL[situacaoNegocios.statusResumo]}
                    </span>
                  </span>
                  <span>
                    <span className="text-muted-foreground">Valor contratado: </span>
                    <span className="font-medium">{formatMoeda(situacaoNegocios.valorAtivo)}</span>
                  </span>
                  {proximoFollowupNegocio && (
                    <span>
                      <span className="text-muted-foreground">Próximo follow-up: </span>
                      <span className="font-medium">{formatDateBR(proximoFollowupNegocio)}</span>
                    </span>
                  )}
                  {responsavelNegocios && (
                    <span>
                      <span className="text-muted-foreground">Responsável: </span>
                      <span className="font-medium">{respMap[responsavelNegocios] ?? "—"}</span>
                    </span>
                  )}
                </div>
              )}
              {negocios.map((n) => {
                // Auditoria de métricas (2026-09-02): comparação de Date bruta bypassa a
                // régua central (dias úteis, nunca conta fim de semana — classificarDataPrevista)
                // já usada por TODO outro "vencido" desta mesma página (contatos, followup
                // empresa) — `isFollowupVencido` é a única fonte, nunca uma segunda conta.
                const vencido = isFollowupVencido({ proximo_followup: n.proximo_followup });
                return (
                  <div key={n.id} className="border rounded-md p-2">
                    <div className="flex items-start justify-between gap-2">
                      <Link
                        to="/negocios/$id"
                        params={{ id: n.id }}
                        className="font-medium text-sm hover:underline hover:text-accent"
                      >
                        {n.nome}
                      </Link>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-sm text-muted-foreground">
                          {formatMoeda(n.valor_total, n.moeda)}
                        </span>
                        <StatusBadge value={n.status} />
                      </div>
                    </div>
                    <div className="text-xs text-muted-foreground flex flex-wrap items-center gap-1.5 mt-1.5">
                      <span>
                        Licenças: {n.quantidade_licencas ?? "—"}
                        {n.tipo_licenca ? ` (${n.tipo_licenca})` : ""}
                      </span>
                      <span>·</span>
                      <span>
                        Tempo de uso:{" "}
                        {n.duracao_meses
                          ? `${n.duracao_meses} ${n.duracao_meses === 1 ? "mês" : "meses"}`
                          : "—"}
                        {n.periodo_contratado ? ` · ${n.periodo_contratado}` : ""}
                      </span>
                      <span>·</span>
                      <span>Envio: {formatDateBR(n.data_envio_proposta)}</span>
                      <span>·</span>
                      <span className={vencido ? "text-destructive font-medium" : ""}>
                        Próx. follow-up: {formatDateBR(n.proximo_followup)}
                      </span>
                      <span>·</span>
                      <span>Responsável: {respMap[n.responsavel_id ?? ""] ?? "—"}</span>
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ImportarContatosEmpresaDialog
        open={importarContatosOpen}
        onOpenChange={setImportarContatosOpen}
        empresaId={id}
        empresaNome={empresa.nome}
      />

      <MotivoPerdaDialog
        open={!!perdaPendenteContato}
        pending={fieldMutContato.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendenteContato(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendenteContato) return;
          // Só fecha no onSuccess (achado da auditoria global).
          fieldMutContato.mutate(
            {
              id: perdaPendenteContato.id,
              patch: {
                ...perdaPendenteContato.patch,
                perda_motivos: motivos,
                motivo_perda: observacao,
                ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
              },
              historicoStatusAnterior: perdaPendenteContato.statusAnterior,
            },
            { onSuccess: () => setPerdaPendenteContato(null) },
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

      <AlertDialog
        open={!!contatoParaExcluir}
        onOpenChange={(o) => {
          if (!o) setContatoParaExcluir(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir contato?</AlertDialogTitle>
            <AlertDialogDescription>
              {contatoParaExcluir
                ? `Tem certeza de que deseja excluir permanentemente o contato "${contatoParaExcluir.nome}"?`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excluirContatoMut.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluirContatoMut.isPending}
              onClick={() => {
                if (contatoParaExcluir) excluirContatoMut.mutate(contatoParaExcluir.id);
              }}
            >
              {excluirContatoMut.isPending ? "Excluindo…" : "Excluir contato"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarRemoverAcao} onOpenChange={setConfirmarRemoverAcao}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remover próxima ação?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta ação manual será removida permanentemente desta empresa.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removerAcaoMut.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={removerAcaoMut.isPending}
              onClick={() => {
                if (!acaoManual) return;
                removerAcaoMut.mutate(acaoManual.id, {
                  onSuccess: () => setConfirmarRemoverAcao(false),
                });
              }}
            >
              {removerAcaoMut.isPending ? "Removendo…" : "Remover"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

function Indicator({
  label,
  value,
  tone,
  search,
}: {
  label: string;
  value: number;
  tone?: "success" | "destructive" | "default";
  search?: { empresaId: string; view?: string; status?: string };
}) {
  const toneClass =
    tone === "success"
      ? "text-success"
      : tone === "destructive"
        ? "text-destructive"
        : "text-primary";
  const card = (
    <Card
      className={
        search
          ? "transition-colors hover:border-accent hover:shadow-sm cursor-pointer h-full"
          : "h-full"
      }
    >
      <CardContent className="p-3">
        <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</div>
        <div className={`text-xl font-semibold mt-0.5 ${toneClass}`}>{value}</div>
      </CardContent>
    </Card>
  );
  if (!search) return card;
  return (
    <Link to="/contatos" search={search} className="block" title="Ver contatos filtrados">
      {card}
    </Link>
  );
}

const LIMITE_CONTATOS_VISIVEIS = 5;
/** Incremento de carregamento (Seção 10 do redesign "Precision Enterprise",
 * 2026-09-05 — bug real corrigido): antes, "Exibir mais" era um interruptor
 * binário que renderizava TODOS os contatos filtrados de uma vez (uma seção
 * com 253 contatos jogava as 253 linhas — cada uma com edição inline,
 * jornada comercial etc. — no DOM num único clique). Agora cresce aos poucos,
 * nunca tudo de uma vez. */
const INCREMENTO_CONTATOS_VISIVEIS = 10;

/** Dependências de edição rápida repassadas de EmpresaDetailPage para cada ContatoSection/linha. */
type EdicaoContatos = {
  podeEditar: boolean;
  /** Chave por CONTATO+CAMPO (nunca a página/mutation inteira) — salvar o
   * Serviço/Produto do contato A nunca desabilita o Status do contato B. */
  isSalvando: (contatoId: string, campo: string) => boolean;
  responsaveis: Responsavel[];
  onMudarStatus: (contato: Contato, novoStatus: string) => void;
  onSalvarCampo: (contatoId: string, campo: string, patch: Partial<Contato>) => void;
  onExcluir: (contato: Contato) => void;
  excluindo: boolean;
};

function ContatoSection({
  titulo,
  contatos,
  respMap,
  vazio,
  tone,
  edicao,
  abrirLinkedins,
  linkedinsSoNaoConectado,
  modeloPorContato,
  respMapJornada,
  empresaIdAtual,
}: {
  titulo: string;
  contatos: Contato[];
  respMap: Record<string, string>;
  vazio: string;
  tone?: "success" | "destructive";
  edicao: EdicaoContatos;
  /**
   * Mostra o botão de abrir os perfis do LinkedIn em lotes de 10
   * (AbrirLinkedinsButton, já usado nas Atividades). Abre exatamente o conjunto
   * FILTRADO da seção — nunca a lista inteira — respeitando o contrato do
   * componente ("quem chama já aplicou busca/filtros").
   */
  abrirLinkedins?: boolean;
  /**
   * Restringe o LOTE de "Abrir LinkedIns" a contatos "Não conectado" — nunca
   * a lista VISÍVEL da seção (essa continua mostrando tudo que
   * agruparContatosEmpresa colocou aqui). Só a seção "Contatos ainda não
   * abordados" precisa disso: ela mistura "Não conectado" e "Convite
   * enviado" de propósito (mesma régua de isContatoAindaNaoAbordado/
   * naoAbordados, situacao.ts) — mas reabrir o LinkedIn de quem já recebeu
   * convite não faz sentido ali. As outras 4 seções com `abrirLinkedins`
   * (emAgendamento/conectados/abordadosAtivos/abordadosEncerrados) nunca
   * contêm "Não conectado" (partição exclusiva de agruparContatosEmpresa) —
   * omitem esta prop de propósito, comportamento inalterado.
   */
  linkedinsSoNaoConectado?: boolean;
  /** Modelo comercial derivado, por contato — vem pronto do pai (1 consulta só). */
  modeloPorContato?: Record<string, ModeloComercialContato>;
  /** id -> nome do responsável, para o tooltip da jornada não mostrar UUID. */
  respMapJornada?: Record<string, string>;
  /** Empresa desta página — vinculada à interação registrada pela ação rápida. */
  empresaIdAtual?: string;
}) {
  const [visivelCount, setVisivelCount] = useState(LIMITE_CONTATOS_VISIVEIS);
  // Estado de filtro INDEPENDENTE por seção (uma instância de ContatoSection
  // por card — React nunca compartilha useState entre instâncias): mudar
  // busca/Área/Status numa seção nunca afeta as demais.
  const [busca, setBusca] = useState("");
  const [areasSelecionadas, setAreasSelecionadas] = useState<string[]>([]);
  const [statusSelecionados, setStatusSelecionados] = useState<string[]>([]);
  const borderClass =
    tone === "success"
      ? "border-success/30"
      : tone === "destructive"
        ? "border-destructive/30"
        : "";

  // Status realmente presentes nesta seção (cada seção já vem pré-filtrada por
  // status via agruparContatosEmpresa — oferecer a lista oficial inteira
  // mostraria opções que nunca aparecem aqui).
  const statusDisponiveis = useMemo(() => statusPresentesNaSecao(contatos), [contatos]);

  // Busca + Área + Status combinam como AND (cada dimensão marcada precisa
  // bater); dentro da MESMA dimensão, várias opções marcadas combinam como OU
  // — mesmo modelo já usado em /empresas e /contatos (lógica pura testada em
  // src/lib/crm/filtrosContatoEmpresa.ts). Filtra em memória (dados já
  // carregados pela query desta página) — nenhuma consulta nova por filtro.
  const filtrados = useMemo(
    () =>
      filtrarContatosSecao(contatos, {
        busca,
        areas: areasSelecionadas,
        status: statusSelecionados,
      }),
    [contatos, busca, areasSelecionadas, statusSelecionados],
  );

  // Ao mudar Área ou Status, reinicia a quantidade visível da seção (nunca
  // deixa "Exibir mais" travado numa contagem do filtro anterior) — busca
  // também reinicia, por segurança (evita mostrar 0 escondendo resultado já
  // carregado quando o novo texto filtra menos itens que o corte atual).
  useEffect(() => {
    setVisivelCount(LIMITE_CONTATOS_VISIVEIS);
  }, [busca, areasSelecionadas, statusSelecionados]);

  const restantes = filtrados.length - visivelCount;
  const visiveis = filtrados.slice(0, visivelCount);
  const { podeEditar, isSalvando, responsaveis, onMudarStatus, onSalvarCampo } = edicao;
  const opcoesArea = [
    ...AREAS.map((a) => ({ value: a as string, label: a as string })),
    { value: OPCAO_SEM_AREA, label: "Sem área" },
  ];
  const opcoesStatusFiltro = statusDisponiveis.map((s) => ({ value: s, label: s }));
  const opcoesResponsavel = [
    { value: "none", label: "—" },
    ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
  ];
  // Grupo vazio (0 contatos): cabeçalho + 1 linha de explicação, sem o espaçamento
  // vertical de uma lista real — várias empresas têm 3-4 grupos vazios em sequência
  // (achado do diagnóstico visual: ocupavam espaço igual ao de grupos com conteúdo,
  // empurrando os grupos com contatos reais para muito mais baixo na página).
  if (contatos.length === 0) {
    return (
      <Card className={`mb-3 ${borderClass}`}>
        <CardContent className="py-3 flex items-center justify-between gap-3">
          <span className="text-sm font-medium">{titulo}</span>
          <span className="text-xs text-muted-foreground text-right">{vazio}</span>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card className={`mb-4 ${borderClass}`}>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center justify-between flex-wrap gap-1">
          <span>{titulo}</span>
          <span className="flex items-center gap-2">
            {abrirLinkedins && (
              <AbrirLinkedinsButton
                contatos={
                  linkedinsSoNaoConectado
                    ? filtrados.filter((c) => !isContatoIniciado(c.status))
                    : filtrados
                }
              />
            )}
            <span className="text-xs text-muted-foreground font-normal">
              {visiveis.length} de {filtrados.length}
            </span>
          </span>
        </CardTitle>
        <div className="flex flex-wrap items-center gap-2 mt-2">
          <Input
            placeholder="Buscar por nome…"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            className="h-7 text-xs max-w-[220px]"
            aria-label={`Buscar por nome em ${titulo}`}
          />
          <FilterableColumnHeader
            label="Área"
            active={areasSelecionadas.length > 0}
            onClear={() => setAreasSelecionadas([])}
          >
            {() => (
              <MultiSelectFilterList
                options={opcoesArea}
                values={areasSelecionadas}
                onToggle={(v) =>
                  setAreasSelecionadas((prev) =>
                    prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v],
                  )
                }
              />
            )}
          </FilterableColumnHeader>
          <FilterableColumnHeader
            label="Status"
            active={statusSelecionados.length > 0}
            onClear={() => setStatusSelecionados([])}
          >
            {() => (
              <MultiSelectFilterList
                options={opcoesStatusFiltro}
                values={statusSelecionados}
                onToggle={(v) =>
                  setStatusSelecionados((prev) =>
                    prev.includes(v) ? prev.filter((x) => x !== v) : [...prev, v],
                  )
                }
              />
            )}
          </FilterableColumnHeader>
        </div>
        {(areasSelecionadas.length > 0 || statusSelecionados.length > 0) && (
          <div className="flex flex-wrap gap-1.5 mt-1.5">
            {areasSelecionadas.map((v) => (
              <ActiveFilterChip
                key={`area-${v}`}
                label={`Área: ${v === OPCAO_SEM_AREA ? "Sem área" : v}`}
                onRemove={() => setAreasSelecionadas((prev) => prev.filter((x) => x !== v))}
              />
            ))}
            {statusSelecionados.map((v) => (
              <ActiveFilterChip
                key={`status-${v}`}
                label={`Status: ${v}`}
                onRemove={() => setStatusSelecionados((prev) => prev.filter((x) => x !== v))}
              />
            ))}
          </div>
        )}
      </CardHeader>
      <CardContent className="space-y-1.5">
        {filtrados.length === 0 && (
          <div className="text-xs text-muted-foreground py-2">
            Nenhum contato corresponde aos filtros.
          </div>
        )}
        {visiveis.map((c) => {
          const vencido = contatoTemFollowupVencido(c);
          return (
            <div key={c.id} className="border rounded-md px-2.5 py-2 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link
                    to="/contatos/$id"
                    params={{ id: c.id }}
                    className="font-medium text-sm hover:underline hover:text-accent"
                  >
                    {c.nome}
                  </Link>
                  <OrigemLeadBadge fonte={c.fonte} />
                  <IconeObservacao contatoId={c.id} observacoes={c.observacoes} />
                  <AcoesRapidasContato
                    contatoId={c.id}
                    empresaId={empresaIdAtual}
                    nomeContato={c.nome}
                  />
                  {podeEditar ? (
                    <InlineBadgeSelect
                      value={c.status}
                      options={getOpcoesStatusComLegado(c.status)}
                      renderBadge={(v) => (
                        <StatusBadge
                          value={v}
                          perdaMotivos={v === c.status ? c.perda_motivos : undefined}
                        />
                      )}
                      disabled={isSalvando(c.id, "status")}
                      ariaLabel={`Alterar status de ${c.nome}`}
                      onSave={(v) => onMudarStatus(c, v)}
                    />
                  ) : (
                    <StatusBadge value={c.status} perdaMotivos={c.perda_motivos} />
                  )}
                  {podeEditar ? (
                    <InlineBadgeSelect
                      value={c.prioridade}
                      options={PRIORIDADE_CONTATO}
                      renderBadge={(v) => <PriorityBadge value={v} />}
                      disabled={isSalvando(c.id, "prioridade")}
                      ariaLabel={`Alterar prioridade de ${c.nome}`}
                      onSave={(v) => onSalvarCampo(c.id, "prioridade", { prioridade: v })}
                    />
                  ) : (
                    <PriorityBadge value={c.prioridade} />
                  )}
                </div>
                <div className="text-xs text-muted-foreground truncate mt-0.5">
                  {[c.cargo, c.area, c.senioridade].filter(Boolean).join(" · ") || "—"}
                </div>
                {/* JORNADA COMERCIAL — responde "em que estágio está?" sem abrir
                    o contato. Derivada em src/lib/crm; nenhuma regra aqui. */}
                {modeloPorContato?.[c.id] && (
                  <div className="mt-1">
                    <JornadaComercial
                      modelo={modeloPorContato[c.id]}
                      nomePorResponsavel={respMapJornada}
                      compacto
                    />
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                  {getLinkedinHref(c.linkedin) && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                      <a
                        href={getLinkedinHref(c.linkedin)!}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Abrir perfil no LinkedIn"
                        className="hover:underline cursor-pointer"
                        onClick={(e) => e.stopPropagation()}
                      >
                        LinkedIn
                      </a>
                    </span>
                  )}
                  {(podeEditar ||
                    normalizarArrayServicosProduto(c.servicos_produtos).length > 0) && (
                    <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                      {podeEditar ? (
                        <InlineMultiSelect
                          value={normalizarArrayServicosProduto(c.servicos_produtos)}
                          options={SERVICOS_PRODUTOS_CONTATO}
                          emptyLabel="Serviço/Produto: —"
                          align="start"
                          disabled={isSalvando(c.id, "servicos_produtos")}
                          ariaLabel={`Alterar Serviço/Produto de ${c.nome}`}
                          onSave={(v) =>
                            onSalvarCampo(c.id, "servicos_produtos", {
                              servicos_produtos: normalizarArrayServicosProduto(v),
                            })
                          }
                        />
                      ) : (
                        normalizarArrayServicosProduto(c.servicos_produtos).join(" · ")
                      )}
                    </span>
                  )}
                  <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                    {podeEditar ? (
                      <InlineMultiSelect
                        value={c.canais_conversa ?? []}
                        options={CANAIS_CONVERSA}
                        align="start"
                        disabled={isSalvando(c.id, "canais_conversa")}
                        ariaLabel={`Alterar canais de conversa de ${c.nome}`}
                        onSave={(v) =>
                          onSalvarCampo(c.id, "canais_conversa", { canais_conversa: v })
                        }
                      />
                    ) : c.canais_conversa?.length ? (
                      c.canais_conversa.join(", ")
                    ) : (
                      "Canal: —"
                    )}
                  </span>
                  {c.proximo_followup && (
                    <span
                      className={`text-xs px-1.5 py-0.5 rounded ${vencido ? "bg-destructive/10 text-destructive" : "bg-secondary text-secondary-foreground"}`}
                    >
                      Follow-up: {formatDateBR(c.proximo_followup)}
                    </span>
                  )}
                  <span className="text-xs px-1.5 py-0.5 rounded bg-secondary text-secondary-foreground">
                    Resp.:{" "}
                    {podeEditar ? (
                      <InlineSelect
                        value={c.responsavel_id ?? "none"}
                        options={opcoesResponsavel}
                        disabled={isSalvando(c.id, "responsavel_id")}
                        ariaLabel={`Alterar responsável por ${c.nome}`}
                        onSave={(v) =>
                          onSalvarCampo(c.id, "responsavel_id", {
                            responsavel_id: v === "none" ? null : v,
                          })
                        }
                      />
                    ) : (
                      (respMap[c.responsavel_id ?? ""] ?? "—")
                    )}
                  </span>
                </div>
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <Button size="sm" variant="ghost" asChild className="h-7 text-xs">
                  <Link to="/contatos/$id" params={{ id: c.id }}>
                    Abrir <ArrowRight className="h-3 w-3 ml-1" />
                  </Link>
                </Button>
                {podeEditar && (
                  // "Excluir" só dentro do "⋯" (redesign "Precision Enterprise" —
                  // Seção 20, Ações globais): antes era um ícone de lixeira vermelho
                  // permanentemente visível em toda linha — exclusão de contato não é
                  // operação frequente o bastante para ganhar esse peso visual
                  // constante, mesmo padrão já usado em Contatos/Empresas (list).
                  <RowActionsMenu
                    label={c.nome}
                    onDelete={() => edicao.onExcluir(c)}
                    deleteDisabled={edicao.excluindo}
                    triggerClassName="h-7 w-7"
                    iconClassName="h-3.5 w-3.5"
                  />
                )}
              </div>
            </div>
          );
        })}
        {restantes > 0 && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs text-muted-foreground hover:text-accent"
            onClick={() =>
              setVisivelCount((v) => Math.min(v + INCREMENTO_CONTATOS_VISIVEIS, filtrados.length))
            }
          >
            {`Exibir mais ${Math.min(restantes, INCREMENTO_CONTATOS_VISIVEIS)} contato${Math.min(restantes, INCREMENTO_CONTATOS_VISIVEIS) === 1 ? "" : "s"} (${restantes} restante${restantes === 1 ? "" : "s"})`}
          </Button>
        )}
        {visivelCount > LIMITE_CONTATOS_VISIVEIS && (
          <Button
            variant="ghost"
            size="sm"
            className="w-full text-xs text-muted-foreground"
            onClick={() => setVisivelCount(LIMITE_CONTATOS_VISIVEIS)}
          >
            Mostrar menos
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
