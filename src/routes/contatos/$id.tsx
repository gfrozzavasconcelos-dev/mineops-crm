import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { PageShell, QueryState } from "@/components/PageShell";
import { FormSection, FormSectionDivider } from "@/components/FormSection";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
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
import { StatusBadge, PriorityBadge } from "@/components/StatusBadge";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { RowActionsMenu } from "@/components/RowActionsMenu";
import {
  InlineText,
  InlineSelect,
  InlineTextarea,
  InlineMultiSelect,
} from "@/components/InlineEdit";
import { ProximaAcaoCard } from "@/components/ProximaAcaoCard";
import { AcoesRapidasContato } from "@/components/comercial/AcoesRapidasContato";
import { MotivoPerdaDialog } from "@/components/MotivoPerdaDialog";
import { ConflitoEmpresaDialog } from "@/components/ConflitoEmpresaDialog";
import { useConflitoEmpresaEmAgendamento } from "@/hooks/useConflitoEmpresaEmAgendamento";
import { TaskLink } from "@/components/tarefas/TaskLink";
import { Badge } from "@/components/ui/badge";
import { ArrowLeft, Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import {
  PRIORIDADE_CONTATO,
  AREAS,
  SENIORIDADES,
  CANAIS_CONVERSA,
  FONTES,
  SERVICOS_PRODUTOS_CONTATO,
  normalizarArrayServicosProduto,
  getOpcoesStatusComLegado,
} from "@/lib/crm/constants";
import { OrigemLeadBadge } from "@/components/comercial/OrigemLeadBadge";
import { classificarSenioridadeContato } from "@/lib/crm/classify";
import { rotuloTipoInteracao } from "@/lib/crm/modeloComercial";
import { inferirAreaPorCargo, areasEfetivasContato } from "@/lib/crm/areaClassifier";
import { explicarClassificacaoCargo } from "@/lib/crm/explicarClassificacaoCargo";
import {
  isPerdaMotivosValido,
  isContatoEncerrado,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  type MotivoPerda,
} from "@/lib/crm/situacao";
import {
  protegerPatchPerdaMotivos,
  protegerPatchServicosProduto,
  comSelectServicosProdutos,
  garantirPatchNaoVazio,
  comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import {
  formatDateBR,
  isValidEmail,
  isValidUrl,
  getLinkedinHref,
  mensagemErroAmigavel,
} from "@/lib/crm/format";
import { invalidarCacheContatos } from "@/lib/crm/cacheKeys";
import {
  gerarMensagensSugeridasContato,
  IDIOMAS_DISPONIVEIS,
  type Idioma,
} from "@/lib/crm/mensagens";
import {
  aplicarRegraFollowupPorStatus,
  getProximaAcaoContato,
  diasDeAtraso,
} from "@/lib/crm/atividades";
import { contatoTemFollowupVencido } from "@/lib/crm/verificacoesAceite";
import { atualizarContatoComTransicaoStatus } from "@/lib/crm/historico";
import { CORRECAO_TRANSICAO_STATUS_DISPONIVEL } from "@/lib/crm/schemaFlags";
import { normalizarUrlLinkedin } from "@/lib/crm/linkedinIdentity";
import { useExcluirContato } from "@/hooks/useExcluirContato";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { usePendingKeys } from "@/hooks/usePendingKeys";

export const Route = createFileRoute("/contatos/$id")({
  component: ContatoDetailPage,
});

type Contato = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string;
  area: string | null;
  senioridade: string | null;
  linkedin: string | null;
  linkedin_normalizado: string | null;
  email: string | null;
  telefone: string | null;
  pais: string | null;
  idioma: string | null;
  prioridade: string;
  status: string;
  canal_principal: string | null;
  fonte: string | null;
  data_primeira_abordagem: string | null;
  data_ultima_interacao: string | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
  observacoes: string | null;
  canais_conversa: string[] | null;
  motivo_perda: string | null;
  perda_motivos: string[] | null;
  servicos_produtos: string[] | null;
  verificacoes_convite?: number | null;
};
type Responsavel = { id: string; nome: string };
type Interacao = {
  id: string;
  data: string;
  canal: string | null;
  tipo: string | null;
  resumo: string | null;
  resultado: string | null;
};
type Tarefa = { id: string; titulo: string; status: string; data_vencimento: string | null };
type Negocio = {
  id: string;
  nome: string;
  status: string;
  valor_total: number | null;
  moeda: string;
};

function formatMoeda(valor: number | null, moeda: string): string {
  if (valor == null) return "—";
  try {
    return Number(valor).toLocaleString("pt-BR", {
      style: "currency",
      currency: moeda || "BRL",
      maximumFractionDigits: 0,
    });
  } catch {
    return `${moeda} ${Number(valor).toLocaleString("pt-BR")}`;
  }
}

function copiarTexto(texto: string, label: string) {
  // writeText() é assíncrono e pode rejeitar (permissão negada, contexto
  // inseguro, foco perdido) — sem tratar a promise, o toast de sucesso
  // aparecia mesmo quando a cópia de fato falhava (achado do check-up).
  navigator.clipboard.writeText(texto).then(
    () => toast.success(`${label} copiada`),
    () => toast.error(`Não foi possível copiar ${label.toLowerCase()}`),
  );
}

function ContatoDetailPage() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [openEdit, setOpenEdit] = useState(false);
  const [edit, setEdit] = useState<Partial<Contato> | null>(null);
  const [perdaPendente, setPerdaPendente] = useState<{
    patch: Partial<Contato>;
    statusAnterior: string;
  } | null>(null);
  const conflitoEmpresa = useConflitoEmpresaEmAgendamento();
  const [confirmarExclusao, setConfirmarExclusao] = useState(false);
  // Reestruturação em tabs (redesign "Precision Enterprise", 2026-09-05 —
  // Seção 12): a página era um scroll único empilhando ~9 Cards (formulário +
  // mensagens sempre abertas + histórico completo + tarefas + negócios).
  // "Visão geral" é a aba padrão — Observações/deep-link via #observacoes
  // (ver useEffect abaixo) depende disso para continuar funcionando sem
  // precisar sincronizar aba com a URL.
  const [aba, setAba] = useState<"visao-geral" | "atividades" | "mensagens" | "historico">(
    "visao-geral",
  );
  // Mutation centralizada (src/hooks/useExcluirContato.ts) — mesma usada na
  // listagem e nos cards da página da empresa. Após sucesso, sai desta
  // página (o contato não existe mais) para uma rota segura.
  const excluirMut = useExcluirContato({ onSuccess: () => navigate({ to: "/contatos" }) });

  const {
    data: contato,
    isLoading,
    isError,
    isRefetching,
    refetch,
    error: contatoError,
  } = useQuery({
    queryKey: ["contato", id],
    // Segunda camada de proteção (além do cancelQueries/removeQueries de
    // useExcluirContato): mesmo que algum invalidate genérico atinja esta
    // queryKey enquanto a página ainda está montada durante a navegação pós-
    // exclusão, `enabled: false` impede um novo fetch de um registro que
    // acabou de ser excluído (era a causa do 406 do Supabase — `.single()`
    // sem nenhuma linha).
    enabled: !excluirMut.isPending && !excluirMut.isSuccess,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("contatos")
        .select(
          comSelectVerificacoesAceite(
            comSelectServicosProdutos(
              "id,nome,empresa_id,cargo,area,senioridade,linkedin,linkedin_normalizado,email,telefone,pais,idioma,prioridade,status,canal_principal,fonte,data_primeira_abordagem,data_ultima_interacao,proximo_followup,responsavel_id,observacoes,canais_conversa,motivo_perda,perda_motivos",
            ),
          ),
        )
        .eq("id", id)
        .single();
      if (error) throw error;
      // `comSelectServicosProdutos` monta o select em runtime (não é um literal) — o
      // gerador de tipos do supabase-js não consegue inferir a forma exata nesse
      // caso e cai num tipo de erro genérico; o formato real bate com `Contato`.
      return data as unknown as Contato;
    },
    // A extensão Chrome grava direto no Supabase, fora do ciclo do TanStack Query
    // desta SPA — sem isso, quem atualiza um contato pela extensão e volta para
    // esta aba só veria a mudança depois de um F5 manual (achado da auditoria de
    // publicação). staleTime global (30s) evita refetch em toda troca rápida de foco.
    refetchOnWindowFocus: true,
  });
  if (isError && import.meta.env.DEV) console.error("[Contato] falha ao carregar:", contatoError);
  // Áreas cumulativas derivadas (área principal + o que o cargo sustenta).
  const areasContato = useMemo(
    () => (contato ? areasEfetivasContato({ area: contato.area, cargo: contato.cargo }) : []),
    [contato],
  );
  // Quais dessas áreas o classificador enxerga mas o banco NÃO guarda.
  // `contatos.area` é singular: só a principal sobrevive à gravação, e só ela
  // entra em exportação e filtro. Vem de explicarClassificacaoCargo — a mesma
  // função que a importação usa — em vez de ser recalculado aqui, para as duas
  // telas nunca discordarem sobre o que está salvo.
  const areasNaoPersistidas = useMemo(() => {
    if (!contato) return [] as string[];
    const explicado = explicarClassificacaoCargo(contato.cargo, {
      areaManualExistente: contato.area,
    });
    // Interseção com o que está sendo exibido: nunca avisar sobre área que a
    // tela não mostra.
    return explicado.areasNaoPersistidas.filter((a) => areasContato.includes(a));
  }, [contato, areasContato]);
  const { data: empresas = [] } = useEmpresasMin();
  const { data: responsaveis = [] } = useResponsaveis();
  // Histórico de transições de status (historico_transicoes_status, só-
  // acréscimo) — trilha completa do contato, reaproveitada para DUAS coisas:
  // (1) "Perda comercial" (Seção 8), que só precisa da transição para
  // "Perdido" mais recente; (2) o log/timeline unificado da Seção 16 (log
  // do lead, independente de status), que mescla estas transições com as
  // interações registradas manualmente. Nenhuma coluna nova em contatos:
  // a trilha já registra data_transicao/responsavel_id/origem_alteracao a
  // cada mudança de status. Busca sempre (não só quando Perdido) — o log
  // precisa da trilha completa, não só do desfecho de perda.
  const { data: historicoTransicoes = [] } = useQuery({
    queryKey: ["contato", id, "historico-transicoes"],
    queryFn: async () => {
      const colunas = CORRECAO_TRANSICAO_STATUS_DISPONIVEL
        ? "id,status_anterior,status_novo,data_transicao,responsavel_id,origem_alteracao,anula_transicao_id"
        : "id,status_anterior,status_novo,data_transicao,responsavel_id,origem_alteracao";
      const { data, error } = await supabase
        .from("historico_transicoes_status")
        .select(
          colunas as "id,status_anterior,status_novo,data_transicao,responsavel_id,origem_alteracao",
        )
        .eq("contato_id", id)
        .order("data_transicao", { ascending: false });
      if (error) throw error;
      return data as {
        id: string;
        status_anterior: string | null;
        status_novo: string;
        data_transicao: string;
        responsavel_id: string | null;
        origem_alteracao: string;
        anula_transicao_id?: string | null;
      }[];
    },
  });
  const ultimaPerda = useMemo(
    () => historicoTransicoes.find((t) => t.status_novo === "Perdido") ?? null,
    [historicoTransicoes],
  );
  const { data: interacoes = [] } = useQuery({
    queryKey: ["interacoes-por-contato", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("interacoes")
        .select("id,data,canal,tipo,resumo,resultado")
        .eq("contato_id", id)
        .order("data", { ascending: false });
      if (error) throw error;
      return data as Interacao[];
    },
  });
  const { data: tarefas = [] } = useQuery({
    queryKey: ["tarefas-por-contato", id],
    queryFn: async () => {
      // Vínculo via tarefa_contatos (N:N) — substitui o antigo tarefas.contato_id
      // (singular, não mais escrito pela aplicação; ver src/routes/tarefas/index.tsx).
      const { data, error } = await supabase
        .from("tarefa_contatos")
        .select("tarefa:tarefas(id,titulo,status,data_vencimento)")
        .eq("contato_id", id);
      if (error) throw error;
      return (data as unknown as { tarefa: Tarefa | null }[])
        .map((r) => r.tarefa)
        .filter((t): t is Tarefa => !!t);
    },
  });
  // Antes eram 2 consultas em cadeia (buscar negocio_id -> depois buscar negocios por
  // esses ids). Unificado em 1 requisição via embed do PostgREST usando a FK
  // negocios_contatos.negocio_id -> negocios.id (achado desta auditoria).
  const { data: negocios = [] } = useQuery({
    queryKey: ["negocios-por-contato-detalhe", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("negocios_contatos")
        .select("negocios(id,nome,status,valor_total,moeda)")
        .eq("contato_id", id);
      if (error) throw error;
      return (data as unknown as { negocios: Negocio | null }[])
        .map((r) => r.negocios)
        .filter((n): n is Negocio => !!n);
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
  /**
   * Log/timeline unificado (Seção 16 da reestruturação de ponta a ponta,
   * 2026-08-08) — mescla interações registradas manualmente e transições de
   * status em UMA lista cronológica, funcionando para QUALQUER status
   * (nunca exclusivo de "Em nutrição" ou de qualquer outra etapa). Nenhuma
   * estrutura nova: reaproveita `interacoes` e `historico_transicoes_status`,
   * já buscados acima — nunca um estado só de frontend.
   */
  // Correção operacional (2026-09-01) — quais linhas de histórico já foram
  // corrigidas por outra (apareço como `anula_transicao_id` de alguma linha
  // mais recente) e a MAIS RECENTE transição de status, ainda não corrigida,
  // cujo resultado (`status_novo`) ainda é o status atual do contato — só
  // essa é elegível para "Desfazer" atômico (mesma régua SEGURO da tarefa:
  // evento mais recente, estado atual ainda corresponde). Tudo isto fica
  // inerte (nenhum botão aparece) enquanto CORRECAO_TRANSICAO_STATUS_
  // DISPONIVEL for `false` — a coluna `anula_transicao_id` nunca é lida do
  // banco até a migration ser aplicada.
  const idsCorrigidosPorOutra = useMemo(
    () =>
      new Set(historicoTransicoes.map((t) => t.anula_transicao_id).filter((v): v is string => !!v)),
    [historicoTransicoes],
  );
  const transicaoDesfazivel = useMemo(() => {
    if (!CORRECAO_TRANSICAO_STATUS_DISPONIVEL || !contato) return null;
    const maisRecente = historicoTransicoes[0];
    if (!maisRecente) return null;
    if (idsCorrigidosPorOutra.has(maisRecente.id)) return null; // já foi corrigida — nunca desfazer 2x
    if (maisRecente.anula_transicao_id) return null; // ela MESMA já é uma correção — desfazer aqui viraria uma cadeia sem necessidade
    if (maisRecente.status_novo !== contato.status) return null; // algo mudou depois — não é mais o caso SEGURO
    if (!maisRecente.status_anterior) return null; // primeira transição do contato — não há estado anterior para o qual voltar
    return maisRecente;
  }, [historicoTransicoes, idsCorrigidosPorOutra, contato]);

  const eventosHistorico = useMemo(() => {
    const deInteracoes = interacoes.map((i) => ({
      chave: `interacao:${i.id}`,
      data: i.data,
      titulo: `${i.canal ? `${i.canal} · ` : ""}${rotuloTipoInteracao(i.tipo)}`,
      detalhe:
        [i.resumo, i.resultado ? `Resultado: ${i.resultado}` : null].filter(Boolean).join(" — ") ||
        null,
      transicaoId: null as string | null,
      corrigida: false,
      correcaoDe: null as string | null,
    }));
    const deTransicoes = historicoTransicoes.map((t) => ({
      chave: `transicao:${t.id}`,
      data: t.data_transicao,
      titulo: t.status_anterior
        ? `Status: "${t.status_anterior}" → "${t.status_novo}"`
        : `Status definido: "${t.status_novo}"`,
      detalhe: respMap[t.responsavel_id ?? ""] ? `Por ${respMap[t.responsavel_id ?? ""]}` : null,
      transicaoId: t.id,
      // Foi anulada por uma correção posterior — nunca conta como passagem
      // comercial (ver resolverTransicoesEfetivas, indicadores.ts); segue
      // visível aqui (histórico BRUTO nunca é apagado), só marcada.
      corrigida: idsCorrigidosPorOutra.has(t.id),
      // Esta própria linha É a correção de outra — mostra qual.
      correcaoDe: t.anula_transicao_id ?? null,
    }));
    return [...deInteracoes, ...deTransicoes].sort((a, b) => (a.data < b.data ? 1 : -1));
  }, [interacoes, historicoTransicoes, respMap, idsCorrigidosPorOutra]);

  const desfazerMut = useMutation({
    mutationFn: async (transicao: (typeof historicoTransicoes)[number]) => {
      if (!contato) throw new Error("Contato não carregado.");
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: { status: transicao.status_anterior },
        transicao: {
          statusAnterior: transicao.status_novo,
          statusNovo: transicao.status_anterior ?? transicao.status_novo,
          empresaId: contato.empresa_id,
          origemAlteracao: "pagina_contato",
          anulaTransicaoId: transicao.id,
        },
      });
    },
    onSuccess: () => {
      // O prefixo ["contato"] do conjunto único já cobre ["contato", id] e
      // ["contato", id, "historico-transicoes"].
      invalidarCacheContatos(qc);
      toast.success("Alteração desfeita — o histórico bruto continua registrado para auditoria.");
    },
    onError: (e: Error) => toast.error(mensagemErroAmigavel(e, "Não foi possível desfazer.")),
  });

  const saveMut = useMutation({
    mutationFn: async (payload: Partial<Contato>) => {
      // Se o status mudou, a régua de follow-up (Convite enviado → +2 dias, Mensagem
      // enviada → +7 dias) prevalece sobre o que estiver digitado no campo de
      // follow-up deste formulário — ver aplicarRegraFollowupPorStatus (atividades.ts).
      const statusAnterior = contato?.status;
      const statusMudou = payload.status !== undefined && payload.status !== statusAnterior;
      const regra =
        statusMudou && payload.status
          ? aplicarRegraFollowupPorStatus(contato ?? {}, payload.status)
          : null;
      const patchProtegido = protegerPatchPerdaMotivos({
        status: payload.status,
        prioridade: payload.prioridade,
        responsavel_id: payload.responsavel_id,
        proximo_followup: regra?.proximo_followup ?? (payload.proximo_followup || null),
        data_primeira_abordagem: regra?.data_primeira_abordagem ?? contato?.data_primeira_abordagem,
        observacoes: payload.observacoes,
        motivo_perda:
          payload.motivo_perda !== undefined ? payload.motivo_perda : contato?.motivo_perda,
        perda_motivos:
          payload.perda_motivos !== undefined ? payload.perda_motivos : contato?.perda_motivos,
      });
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: patchProtegido,
        transicao:
          statusMudou && payload.status && statusAnterior !== undefined
            ? {
                statusAnterior,
                statusNovo: payload.status,
                empresaId: contato?.empresa_id ?? null,
                origemAlteracao: "pagina_contato",
              }
            : undefined,
      });
    },
    onSuccess: () => {
      // Fonte única (achado da auditoria global) + a chave específica deste
      // registro, fora do conjunto comum de cacheKeys.ts.
      invalidarCacheContatos(qc);
      toast.success("Contato atualizado");
      setOpenEdit(false);
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar o contato.")),
  });

  const fieldMut = useMutation({
    mutationFn: async (patch: Partial<Contato> & { historicoStatusAnterior?: string }) => {
      const { historicoStatusAnterior, ...patchReal } = patch;
      const patchProtegido = protegerPatchServicosProduto(protegerPatchPerdaMotivos(patchReal));
      garantirPatchNaoVazio(patchReal, patchProtegido);
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: patchProtegido,
        transicao:
          historicoStatusAnterior !== undefined && patchReal.status
            ? {
                statusAnterior: historicoStatusAnterior,
                statusNovo: patchReal.status,
                empresaId: contato?.empresa_id ?? null,
                origemAlteracao: "pagina_contato",
              }
            : undefined,
      });
    },
    onSuccess: () => {
      invalidarCacheContatos(qc);
      toast.success("Salvo");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível salvar a alteração.")),
  });

  // Estado de salvamento por CAMPO (nunca a página/mutation inteira) — antes,
  // só o campo Serviço/Produto tinha `disabled`; os outros ~15 campos deste
  // perfil não avisavam visualmente que uma gravação estava em andamento.
  const salvandoCampo = usePendingKeys();
  function salvarCampo(
    campo: string,
    patch: Partial<Contato> & { historicoStatusAnterior?: string },
  ) {
    salvandoCampo.add(campo);
    fieldMut.mutate(patch, { onSettled: () => salvandoCampo.remove(campo) });
  }

  // Idioma escolhido manualmente no seletor (null = detecção automática, a
  // mesma usada antes desta funcionalidade existir). A troca nunca consulta
  // nem escreve no Supabase — só recalcula os templates localmente.
  const [idiomaEscolha, setIdiomaEscolha] = useState<Idioma | null>(null);
  // Rascunho de cada mensagem (null = ainda não editado manualmente, usa o
  // texto gerado). Fica no componente pai (não em MensagemSugeridaCard) para
  // que a troca de idioma saiba, antes de aplicar, se há algo editado.
  const [draftConexao, setDraftConexao] = useState<string | null>(null);
  const [draftPrimeiroContato, setDraftPrimeiroContato] = useState<string | null>(null);
  const [confirmarTrocaIdioma, setConfirmarTrocaIdioma] = useState<Idioma | null>(null);

  const mensagens = useMemo(() => {
    if (!contato) return null;
    return gerarMensagensSugeridasContato(
      {
        nome: contato.nome,
        idioma: contato.idioma,
        pais: contato.pais,
        empresa: contato.empresa_id ? empresaMap[contato.empresa_id] : null,
        observacoes: contato.observacoes,
        cargo: contato.cargo,
      },
      idiomaEscolha ?? undefined,
    );
  }, [contato, empresaMap, idiomaEscolha]);

  const textoConexaoVisivel = draftConexao ?? mensagens?.mensagemConexao ?? "";
  const textoPrimeiroContatoVisivel =
    draftPrimeiroContato ?? mensagens?.mensagemPrimeiroContato ?? "";
  const algumTextoEditado =
    (draftConexao !== null && draftConexao !== mensagens?.mensagemConexao) ||
    (draftPrimeiroContato !== null && draftPrimeiroContato !== mensagens?.mensagemPrimeiroContato);

  function aplicarTrocaIdioma(novo: Idioma) {
    setIdiomaEscolha(novo);
    setDraftConexao(null);
    setDraftPrimeiroContato(null);
    setConfirmarTrocaIdioma(null);
  }

  function solicitarTrocaIdioma(novo: Idioma) {
    if (novo === (idiomaEscolha ?? mensagens?.idioma)) return;
    if (algumTextoEditado) setConfirmarTrocaIdioma(novo);
    else aplicarTrocaIdioma(novo);
  }

  // Ícone de observação (IconeObservacao, na listagem/cards da empresa) leva
  // até aqui via #observacoes — nunca abre o campo em edição sozinho, só
  // rola até ele e destaca temporariamente para orientar onde olhar.
  const [observacaoDestacada, setObservacaoDestacada] = useState(false);
  useEffect(() => {
    if (!contato || window.location.hash !== "#observacoes") return;
    const el = document.getElementById("observacoes");
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    setObservacaoDestacada(true);
    // Remove o hash assim que consumido (achado real desta auditoria): a
    // dependência precisa continuar sendo `contato` (dispara de novo quando
    // ele termina de carregar), mas `fieldMut`/`saveMut` invalidam ["contato",
    // id] a cada salvamento bem-sucedido — sem limpar o hash, editar QUALQUER
    // outro campo (Cargo, telefone...) dava a `contato` uma nova referência e
    // reexecutava este efeito, rolando a tela e reacendendo o destaque de
    // Observações de novo. Limpar o hash torna a checagem abaixo falsa nas
    // próximas execuções, então isso só acontece uma vez por navegação real.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    const timer = setTimeout(() => setObservacaoDestacada(false), 2000);
    return () => clearTimeout(timer);
  }, [contato]);

  if (isLoading || isError || !contato) {
    return (
      <PageShell>
        <QueryState
          isLoading={isLoading}
          isError={isError}
          isEmpty={!isLoading && !isError && !contato}
          errorLabel="Erro ao carregar este contato — verifique sua conexão e atualize a página."
          emptyLabel="Contato não encontrado."
          onRetry={() => refetch()}
          isRetrying={isRefetching}
        />
      </PageShell>
    );
  }

  const vencido = contatoTemFollowupVencido(contato);
  const atraso =
    contato.proximo_followup && vencido ? diasDeAtraso(contato.proximo_followup) : null;
  const proximaAcao = getProximaAcaoContato(contato);
  const acaoRapidaMensagem =
    contato.status === "Não conectado"
      ? { label: "Copiar mensagem de conexão", texto: textoConexaoVisivel }
      : contato.status === "Convite enviado"
        ? { label: "Copiar primeira mensagem", texto: textoPrimeiroContatoVisivel }
        : null;

  return (
    <PageShell>
      <div className="mb-4">
        <div className="flex items-center gap-2 flex-wrap">
          <Button variant="ghost" size="icon" aria-label="Voltar" asChild>
            <Link to="/contatos">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <h1 className="text-xl font-semibold">{contato.nome}</h1>
          <OrigemLeadBadge fonte={contato.fonte} />
          <StatusBadge value={contato.status} />
          <PriorityBadge value={contato.prioridade} />
          {/* Badge extra de "situação comercial" (situacaoComercialPorStatus) e o
              chip "Em conversa ativa" removidos nesta tarefa (fechamento da
              taxonomia canônica, 2026-09-04): ambos traduziam o MESMO
              `contato.status` já exibido no StatusBadge acima para um vocabulário
              próprio ("Abordado", "Em conversa"...) — duas classificações
              comerciais concorrentes para o mesmo contato. O status canônico
              sozinho já é a fonte única. */}
          <div className="ml-auto flex items-center gap-1">
            {getLinkedinHref(contato.linkedin) && (
              <Button asChild size="sm" variant="outline" className="h-8">
                <a href={getLinkedinHref(contato.linkedin)!} target="_blank" rel="noreferrer">
                  <ExternalLink className="h-3.5 w-3.5 mr-1.5" /> Abrir LinkedIn
                </a>
              </Button>
            )}
            <RowActionsMenu
              label={contato.nome}
              onEdit={() => {
                setOpenEdit(true);
                setEdit(contato);
              }}
              onDelete={() => setConfirmarExclusao(true)}
              deleteDisabled={excluirMut.isPending}
            />
          </div>
          <Dialog open={openEdit} onOpenChange={setOpenEdit}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Editar abordagem</DialogTitle>
              </DialogHeader>
              {edit && (
                <div className="space-y-4">
                  <FormSection title="Jornada">
                    <div>
                      <Label id="editar-abordagem-status-label">Status da abordagem</Label>
                      <Select
                        value={edit.status ?? ""}
                        onValueChange={(v) => setEdit({ ...edit, status: v })}
                      >
                        <SelectTrigger aria-labelledby="editar-abordagem-status-label">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {getOpcoesStatusComLegado(edit.status).map((s) => (
                            <SelectItem key={s} value={s}>
                              {s}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label id="editar-abordagem-prioridade-label">Prioridade</Label>
                      <Select
                        value={edit.prioridade ?? ""}
                        onValueChange={(v) => setEdit({ ...edit, prioridade: v })}
                      >
                        <SelectTrigger aria-labelledby="editar-abordagem-prioridade-label">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {PRIORIDADE_CONTATO.map((s) => (
                            <SelectItem key={s} value={s}>
                              {s}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label id="editar-abordagem-responsavel-label">Responsável comercial</Label>
                      <Select
                        value={edit.responsavel_id ?? "none"}
                        onValueChange={(v) =>
                          setEdit({ ...edit, responsavel_id: v === "none" ? null : v })
                        }
                      >
                        <SelectTrigger aria-labelledby="editar-abordagem-responsavel-label">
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
                    <div>
                      <Label htmlFor="editar-abordagem-followup">Próximo follow-up</Label>
                      <Input
                        id="editar-abordagem-followup"
                        type="date"
                        value={edit.proximo_followup ?? ""}
                        onChange={(e) => setEdit({ ...edit, proximo_followup: e.target.value })}
                      />
                    </div>
                  </FormSection>

                  <FormSectionDivider />

                  <FormSection title="Notas" cols={1}>
                    <div>
                      <Label htmlFor="editar-abordagem-observacoes">Observações</Label>
                      <Textarea
                        id="editar-abordagem-observacoes"
                        rows={3}
                        value={edit.observacoes ?? ""}
                        onChange={(e) => setEdit({ ...edit, observacoes: e.target.value })}
                      />
                    </div>
                  </FormSection>

                  {edit.status === "Perdido" && (
                    <>
                      <FormSectionDivider />
                      <FormSection title="Motivo da perda" cols={1}>
                        <div>
                          <Label id="editar-abordagem-motivo-perda-label">Motivo da perda *</Label>
                          <div
                            role="group"
                            aria-labelledby="editar-abordagem-motivo-perda-label"
                            className="space-y-1.5 mt-1"
                          >
                            {MOTIVOS_PERDA.map((m) => {
                              const marcados = edit.perda_motivos ?? [];
                              return (
                                <label
                                  key={m}
                                  className="flex items-center gap-2 text-sm cursor-pointer"
                                >
                                  <Checkbox
                                    checked={marcados.includes(m)}
                                    onCheckedChange={() =>
                                      setEdit({
                                        ...edit,
                                        perda_motivos: marcados.includes(m)
                                          ? marcados.filter((x) => x !== m)
                                          : [...marcados, m],
                                      })
                                    }
                                  />
                                  {MOTIVO_PERDA_LABEL[m]}
                                </label>
                              );
                            })}
                          </div>
                        </div>
                        <div>
                          <Label htmlFor="editar-abordagem-motivo-perda-obs">
                            Observação (opcional)
                          </Label>
                          <Textarea
                            id="editar-abordagem-motivo-perda-obs"
                            rows={2}
                            value={edit.motivo_perda ?? ""}
                            onChange={(e) => setEdit({ ...edit, motivo_perda: e.target.value })}
                            placeholder="Ex.: Não respondeu após três tentativas…"
                          />
                        </div>
                      </FormSection>
                    </>
                  )}
                </div>
              )}
              <DialogFooter>
                <Button
                  onClick={() => {
                    if (!edit) return;
                    if (edit.status === "Perdido" && !isPerdaMotivosValido(edit.perda_motivos)) {
                      toast.error("Selecione ao menos um motivo da perda antes de salvar.");
                      return;
                    }
                    if (edit.status === "Em agendamento" && edit.status !== contato?.status) {
                      conflitoEmpresa.solicitarTransicao(
                        {
                          contatoId: id,
                          empresaId: contato?.empresa_id ?? null,
                          novoStatus: edit.status,
                        },
                        () => saveMut.mutate(edit),
                      );
                      return;
                    }
                    saveMut.mutate(edit);
                  }}
                  disabled={saveMut.isPending}
                >
                  {saveMut.isPending ? "Salvando…" : "Salvar"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        {/* Ações de copiar mensagem saíram daqui (auditoria de 2026-09-05 —
            "não deixar editar/excluir/copiar conexão/copiar mensagem/abrir
            LinkedIn todos competindo simultaneamente"): moraram na tab
            Mensagens, a única fonte visível dessas ações agora — evita 5
            controles com o mesmo peso no header. */}
        <div className="flex items-center mt-2 min-w-0">
          {/* truncate (não repetir o cargo por extenso aqui): "Dados
              principais" já mostra o cargo completo logo abaixo — cargos
              vindos do LinkedIn às vezes têm 8+ segmentos separados por "|" e
              duplicar essa parede de texto no subtítulo do cabeçalho só
              adicionava ruído sem adicionar informação nova. */}
          <span
            className="text-sm text-muted-foreground truncate"
            title={contato.cargo ?? undefined}
          >
            {contato.empresa_id && empresaMap[contato.empresa_id] ? (
              <Link
                to="/empresas/$id"
                params={{ id: contato.empresa_id }}
                className="hover:underline hover:text-accent"
              >
                {empresaMap[contato.empresa_id]}
              </Link>
            ) : (
              "Sem empresa vinculada"
            )}
            {contato.cargo && <> · {contato.cargo}</>}
          </span>
        </div>
      </div>

      <ProximaAcaoCard
        acao={proximaAcao}
        itens={[
          { label: "Status", value: contato.status },
          ...(contato.proximo_followup
            ? [
                {
                  label: "Próximo follow-up",
                  value: formatDateBR(contato.proximo_followup),
                  tone: vencido ? ("destructive" as const) : undefined,
                },
              ]
            : []),
          ...(atraso !== null
            ? [
                {
                  label: "Atraso",
                  value: `${atraso} dia${atraso === 1 ? "" : "s"}`,
                  tone: "destructive" as const,
                },
              ]
            : []),
        ]}
        acoesRapidas={
          acaoRapidaMensagem?.texto ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => copiarTexto(acaoRapidaMensagem.texto!, acaoRapidaMensagem.label)}
            >
              <Copy className="h-3.5 w-3.5 mr-1" /> {acaoRapidaMensagem.label}
            </Button>
          ) : undefined
        }
      />

      <Tabs value={aba} onValueChange={(v) => setAba(v as typeof aba)}>
        <TabsList variant="primary">
          <TabsTrigger value="visao-geral" variant="primary">
            Visão geral
          </TabsTrigger>
          <TabsTrigger value="atividades" variant="primary">
            Atividades
          </TabsTrigger>
          <TabsTrigger value="mensagens" variant="primary">
            Mensagens
          </TabsTrigger>
          <TabsTrigger value="historico" variant="primary">
            Histórico
          </TabsTrigger>
        </TabsList>

        <TabsContent value="visao-geral" className="pt-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Dados principais</CardTitle>
              </CardHeader>
              <CardContent className="text-sm space-y-3">
                <FieldGroup label="Contato">
                  <Field label="Empresa">
                    <InlineSelect
                      value={contato.empresa_id ?? ""}
                      placeholder="Selecionar"
                      options={empresas.map((e) => ({ value: e.id, label: e.nome }))}
                      disabled={salvandoCampo.has("empresa_id")}
                      ariaLabel="Alterar empresa"
                      onSave={(v) => salvarCampo("empresa_id", { empresa_id: v })}
                    />
                  </Field>
                  <Field label="Cargo">
                    <InlineText
                      value={contato.cargo}
                      disabled={salvandoCampo.has("cargo")}
                      onSave={(v) => {
                        const cargoNovo = v.trim();
                        if (!cargoNovo) {
                          toast.error("Cargo não pode ficar vazio");
                          return;
                        }
                        // Ao editar o cargo, recalcula e aplica a sugestão de área — mas
                        // sempre avisando (nunca troca em silêncio); o campo Área abaixo
                        // continua editável para o usuário corrigir manualmente se precisar.
                        const areaSugerida = inferirAreaPorCargo(cargoNovo);
                        salvarCampo("cargo", { cargo: cargoNovo, area: areaSugerida });
                        toast.info(
                          `Área atualizada automaticamente para "${areaSugerida}" com base no novo cargo. Ajuste abaixo se necessário.`,
                        );
                      }}
                    />
                  </Field>
                  <Field label="Área principal">
                    <InlineSelect
                      value={contato.area ?? ""}
                      placeholder="Selecionar"
                      options={AREAS.map((a) => ({ value: a, label: a }))}
                      disabled={salvandoCampo.has("area")}
                      ariaLabel="Alterar área"
                      onSave={(v) => salvarCampo("area", { area: v })}
                    />
                  </Field>
                  {/* ÁREAS CUMULATIVAS: um contato pode pertencer a várias ao mesmo
                  tempo ("Gerente de Planejamento e Projetos"). Derivadas da área
                  principal (que pode ser manual e NUNCA é descartada) mais o que
                  o cargo sustenta — ver areasEfetivasContato. Só aparece quando
                  há mais de uma, para não repetir a linha acima. */}
                  {areasContato.length > 1 && (
                    <Field label="Áreas">
                      <span className="flex flex-wrap gap-1">
                        {areasContato.map((a) => {
                          const naoSalva = areasNaoPersistidas.includes(a);
                          return (
                            <Badge
                              key={a}
                              variant="outline"
                              className={
                                a === contato.area
                                  ? "bg-primary/10 border-primary/30"
                                  : naoSalva
                                    ? "border-dashed text-muted-foreground"
                                    : ""
                              }
                              title={
                                a === contato.area
                                  ? "Área principal — é a única salva no cadastro, exportada e usada nos filtros"
                                  : naoSalva
                                    ? "Identificada no cargo, mas NÃO salva no cadastro — hoje só é possível guardar uma área por contato"
                                    : "Área identificada no cargo"
                              }
                            >
                              {a}
                              {naoSalva && <span aria-hidden="true"> *</span>}
                            </Badge>
                          );
                        })}
                      </span>
                      {/* A limitação fica em TEXTO, não só no tooltip: quem vê três
                      badges assume que as três estão no cadastro, e agiria sobre
                      uma informação que a exportação e os filtros não têm. */}
                      {areasNaoPersistidas.length > 0 && (
                        <span className="block text-xs text-muted-foreground mt-1">
                          * {areasNaoPersistidas.join(", ")} —{" "}
                          {areasNaoPersistidas.length === 1 ? "identificada" : "identificadas"} no
                          cargo, mas não {areasNaoPersistidas.length === 1 ? "salva" : "salvas"}:
                          hoje o cadastro guarda uma área só, então essas não aparecem na exportação
                          nem nos filtros.
                        </span>
                      )}
                    </Field>
                  )}
                  <Field label="Senioridade">
                    <span
                      title={
                        contato.senioridade
                          ? undefined
                          : "Senioridade sugerida automaticamente a partir do cargo — clique para ajustar"
                      }
                    >
                      <InlineSelect
                        value={
                          contato.senioridade ||
                          classificarSenioridadeContato({
                            cargo: contato.cargo,
                            areaOriginal: contato.area,
                            observacoes: contato.observacoes,
                          })
                        }
                        placeholder="Selecionar"
                        options={SENIORIDADES.map((s) => ({ value: s, label: s }))}
                        disabled={salvandoCampo.has("senioridade")}
                        ariaLabel="Alterar senioridade"
                        onSave={(v) => salvarCampo("senioridade", { senioridade: v })}
                      />
                    </span>
                  </Field>
                  <Field label="LinkedIn">
                    <InlineText
                      value={contato.linkedin}
                      placeholder="—"
                      disabled={salvandoCampo.has("linkedin")}
                      onSave={(v) => {
                        const trimmed = v.trim();
                        if (!trimmed) {
                          salvarCampo("linkedin", { linkedin: null, linkedin_normalizado: null });
                          return;
                        }
                        if (!isValidUrl(trimmed)) {
                          toast.error(
                            "LinkedIn deve ser uma URL válida (ex: https://linkedin.com/in/...)",
                          );
                          return;
                        }
                        // Grava também linkedin_normalizado (fonte única:
                        // normalizarUrlLinkedin, linkedinIdentity.ts) — sem isso, o
                        // valor digitado/colado manualmente aqui fica invisível
                        // para a LinkedIn Profile Extension (nível 1 de busca) até
                        // alguém rodar o backfill manual. Perfis que não são
                        // /in/<slug> (URL de empresa, texto solto etc.) gravam a
                        // URL exatamente como digitada e linkedin_normalizado
                        // fica null — mesmo comportamento de antes para esse caso.
                        const normalizado = normalizarUrlLinkedin(trimmed);
                        salvarCampo("linkedin", {
                          linkedin: normalizado.valido ? normalizado.urlCanonica : trimmed,
                          linkedin_normalizado: normalizado.slugCanonico,
                        });
                      }}
                    />
                  </Field>
                  <Field label="E-mail">
                    <InlineText
                      value={contato.email}
                      placeholder="—"
                      disabled={salvandoCampo.has("email")}
                      onSave={(v) => {
                        const trimmed = v.trim();
                        if (trimmed && !isValidEmail(trimmed)) {
                          toast.error("E-mail em formato inválido");
                          return;
                        }
                        salvarCampo("email", { email: trimmed || null });
                      }}
                    />
                  </Field>
                  <Field label="Telefone">
                    <InlineText
                      value={contato.telefone}
                      placeholder="—"
                      disabled={salvandoCampo.has("telefone")}
                      onSave={(v) => salvarCampo("telefone", { telefone: v.trim() || null })}
                    />
                  </Field>
                </FieldGroup>

                <FieldGroup label="Status comercial">
                  <Field label="Status da abordagem">
                    <InlineSelect
                      value={contato.status}
                      options={getOpcoesStatusComLegado(contato.status).map((s) => ({
                        value: s,
                        label: s,
                      }))}
                      disabled={salvandoCampo.has("status")}
                      ariaLabel="Alterar status da abordagem"
                      onSave={(v) => {
                        if (v === "Perdido") {
                          const patch = aplicarRegraFollowupPorStatus(contato, v);
                          setPerdaPendente({ patch, statusAnterior: contato.status });
                          return;
                        }
                        conflitoEmpresa.solicitarTransicao(
                          { contatoId: id, empresaId: contato.empresa_id, novoStatus: v },
                          () => {
                            const patch = aplicarRegraFollowupPorStatus(contato, v);
                            salvarCampo("status", {
                              ...patch,
                              historicoStatusAnterior: contato.status,
                            });
                          },
                        );
                      }}
                    />
                  </Field>
                  {isContatoEncerrado(contato) && (
                    <>
                      <Field label="Motivo da perda">
                        <InlineMultiSelect
                          value={contato.perda_motivos ?? []}
                          options={MOTIVOS_PERDA}
                          labels={MOTIVO_PERDA_LABEL}
                          align="start"
                          disabled={salvandoCampo.has("perda_motivos")}
                          ariaLabel="Alterar motivo da perda"
                          onSave={(v) => salvarCampo("perda_motivos", { perda_motivos: v })}
                        />
                      </Field>
                      <Field label="Observação da perda">
                        <InlineText
                          value={contato.motivo_perda}
                          placeholder="—"
                          disabled={salvandoCampo.has("motivo_perda")}
                          onSave={(v) => salvarCampo("motivo_perda", { motivo_perda: v || null })}
                        />
                      </Field>
                    </>
                  )}
                  <Field label="Prioridade">
                    <InlineSelect
                      value={contato.prioridade}
                      options={PRIORIDADE_CONTATO.map((s) => ({ value: s, label: s }))}
                      disabled={salvandoCampo.has("prioridade")}
                      ariaLabel="Alterar prioridade"
                      onSave={(v) => salvarCampo("prioridade", { prioridade: v })}
                    />
                  </Field>
                  <Field label="Origem do lead">
                    <InlineSelect
                      value={contato.fonte ?? "none"}
                      placeholder="Selecionar"
                      options={[
                        { value: "none", label: "Não informada" },
                        ...FONTES.map((f) => ({ value: f, label: f })),
                      ]}
                      disabled={salvandoCampo.has("fonte")}
                      ariaLabel="Alterar origem do lead"
                      onSave={(v) => salvarCampo("fonte", { fonte: v === "none" ? null : v })}
                    />
                  </Field>
                  <Field label="Serviço/Produto">
                    <InlineMultiSelect
                      value={contato.servicos_produtos ?? []}
                      options={SERVICOS_PRODUTOS_CONTATO}
                      emptyLabel="Não definido"
                      align="start"
                      disabled={salvandoCampo.has("servicos_produtos")}
                      ariaLabel="Alterar Serviço/Produto"
                      onSave={(v) =>
                        salvarCampo("servicos_produtos", {
                          servicos_produtos: normalizarArrayServicosProduto(v),
                        })
                      }
                    />
                  </Field>
                  <Field label="Canais de conversa">
                    <InlineMultiSelect
                      value={contato.canais_conversa ?? []}
                      options={CANAIS_CONVERSA}
                      disabled={salvandoCampo.has("canais_conversa")}
                      ariaLabel="Alterar canais de conversa"
                      onSave={(v) => salvarCampo("canais_conversa", { canais_conversa: v })}
                    />
                  </Field>
                  <Field label="Responsável">
                    <InlineSelect
                      value={contato.responsavel_id ?? "none"}
                      options={[
                        { value: "none", label: "Sem responsável" },
                        ...responsaveis.map((r) => ({ value: r.id, label: r.nome })),
                      ]}
                      disabled={salvandoCampo.has("responsavel_id")}
                      ariaLabel="Alterar responsável"
                      onSave={(v) =>
                        salvarCampo("responsavel_id", { responsavel_id: v === "none" ? null : v })
                      }
                    />
                  </Field>
                </FieldGroup>

                <FieldGroup label="Datas e follow-up">
                  <Field label="1ª abordagem">
                    <InlineText
                      type="date"
                      value={contato.data_primeira_abordagem}
                      disabled={salvandoCampo.has("data_primeira_abordagem")}
                      onSave={(v) =>
                        salvarCampo("data_primeira_abordagem", {
                          data_primeira_abordagem: v || null,
                        })
                      }
                    />
                  </Field>
                  <Field label="Última interação">
                    <InlineText
                      type="date"
                      value={contato.data_ultima_interacao}
                      disabled={salvandoCampo.has("data_ultima_interacao")}
                      onSave={(v) =>
                        salvarCampo("data_ultima_interacao", { data_ultima_interacao: v || null })
                      }
                    />
                  </Field>
                  <Field label="Próximo follow-up">
                    <InlineText
                      type="date"
                      value={contato.proximo_followup}
                      disabled={salvandoCampo.has("proximo_followup")}
                      valueClassName={vencido ? "text-destructive font-medium" : ""}
                      onSave={(v) =>
                        salvarCampo("proximo_followup", { proximo_followup: v || null })
                      }
                    />
                  </Field>
                </FieldGroup>
              </CardContent>
            </Card>

            <div className="space-y-4">
              {isContatoEncerrado(contato) &&
                (contato.perda_motivos?.length || contato.motivo_perda || ultimaPerda) && (
                  <Card>
                    <CardHeader className="pb-2">
                      <CardTitle className="text-base">Perda comercial</CardTitle>
                    </CardHeader>
                    <CardContent className="text-sm space-y-3">
                      {!!contato.perda_motivos?.length && (
                        <div>
                          <div className="text-xs text-muted-foreground">Motivo</div>
                          <div>
                            {contato.perda_motivos
                              .map((m) => MOTIVO_PERDA_LABEL[m as MotivoPerda] ?? m)
                              .join(", ")}
                          </div>
                        </div>
                      )}
                      {contato.motivo_perda && (
                        <div>
                          <div className="text-xs text-muted-foreground">Observação</div>
                          <div className="whitespace-pre-wrap">{contato.motivo_perda}</div>
                        </div>
                      )}
                      {ultimaPerda?.data_transicao && (
                        <div>
                          <div className="text-xs text-muted-foreground">Data</div>
                          <div>{formatDateBR(ultimaPerda.data_transicao)}</div>
                        </div>
                      )}
                      {ultimaPerda?.responsavel_id && respMap[ultimaPerda.responsavel_id] && (
                        <div>
                          <div className="text-xs text-muted-foreground">
                            Responsável pela alteração
                          </div>
                          <div>{respMap[ultimaPerda.responsavel_id]}</div>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                )}

              <Card
                id="observacoes"
                className={
                  observacaoDestacada ? "ring-2 ring-accent transition-shadow" : "transition-shadow"
                }
              >
                <CardHeader className="pb-2">
                  <CardTitle className="text-base">Observações</CardTitle>
                </CardHeader>
                <CardContent className="text-sm">
                  <InlineTextarea
                    value={contato.observacoes}
                    onSave={(v) => salvarCampo("observacoes", { observacoes: v || null })}
                  />
                </CardContent>
              </Card>
            </div>
          </div>
        </TabsContent>

        <TabsContent value="atividades" className="pt-4 space-y-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center justify-between">
                <span>Tarefas vinculadas</span>
                <span className="text-xs text-muted-foreground font-normal">{tarefas.length}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {tarefas.length === 0 && (
                <div className="text-xs text-muted-foreground">Nenhuma tarefa vinculada.</div>
              )}
              {tarefas.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between border rounded-md p-2 text-sm"
                >
                  <TaskLink taskId={t.id} titulo={t.titulo}>
                    {t.titulo}
                  </TaskLink>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-muted-foreground">
                      {formatDateBR(t.data_vencimento)}
                    </span>
                    <StatusBadge value={t.status} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center justify-between">
                <span>Negócios / Propostas vinculados</span>
                <span className="text-xs text-muted-foreground font-normal">{negocios.length}</span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {negocios.length === 0 && (
                <div className="text-xs text-muted-foreground">
                  Nenhum negócio/proposta vinculado a este contato.
                </div>
              )}
              {negocios.map((n) => (
                <div
                  key={n.id}
                  className="flex items-center justify-between gap-2 border rounded-md p-2 text-sm"
                >
                  <Link
                    to="/negocios/$id"
                    params={{ id: n.id }}
                    className="font-medium hover:underline hover:text-accent"
                  >
                    {n.nome}
                  </Link>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-muted-foreground">
                      {formatMoeda(n.valor_total, n.moeda)}
                    </span>
                    <StatusBadge value={n.status} />
                  </div>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="mensagens" className="pt-4">
          {mensagens ? (
            <Card>
              <CardHeader className="pb-2 flex-row items-center justify-between space-y-0">
                <CardTitle className="text-base">Mensagens sugeridas</CardTitle>
                <Select
                  value={mensagens.idioma}
                  onValueChange={(v) => solicitarTrocaIdioma(v as Idioma)}
                >
                  <SelectTrigger
                    className="h-7 w-[140px] text-xs"
                    aria-label="Idioma das mensagens sugeridas"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {IDIOMAS_DISPONIVEIS.map((i) => (
                      <SelectItem key={i} value={i}>
                        {i}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </CardHeader>
              <CardContent className="space-y-3">
                <MensagemSugeridaCard
                  label="Pedido de conexão"
                  idioma={mensagens.idioma}
                  valor={textoConexaoVisivel}
                  textoGerado={mensagens.mensagemConexao}
                  onChange={setDraftConexao}
                />
                <MensagemSugeridaCard
                  label="Primeiro contato (pós-aceite)"
                  idioma={mensagens.idioma}
                  valor={textoPrimeiroContatoVisivel}
                  textoGerado={mensagens.mensagemPrimeiroContato}
                  onChange={setDraftPrimeiroContato}
                />
              </CardContent>
            </Card>
          ) : (
            <div className="text-sm text-muted-foreground py-6 text-center">
              Nenhuma mensagem sugerida disponível para o status atual deste contato.
            </div>
          )}
        </TabsContent>

        <TabsContent value="historico" className="pt-4">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-base flex items-center justify-between">
                <span>Histórico</span>
                <span className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground font-normal">
                    {eventosHistorico.length}
                  </span>
                  <AcoesRapidasContato
                    contatoId={contato.id}
                    empresaId={contato.empresa_id}
                    nomeContato={contato.nome}
                    compacto={false}
                  />
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {/* Log cronológico independente de status (Seção 16) — mescla
                  interações registradas manualmente e transições de status
                  (historico_transicoes_status), fonte única de cada uma
                  (interacoes.ts/historico.ts), nenhum estado só de frontend. */}
              {eventosHistorico.length === 0 && (
                <div className="text-xs text-muted-foreground">Nenhum evento registrado.</div>
              )}
              {eventosHistorico.map((ev) => (
                <div
                  key={ev.chave}
                  className={`border rounded-md p-2 text-sm ${ev.corrigida ? "opacity-60" : ""}`}
                >
                  <div className="flex justify-between gap-2">
                    <span className="font-medium">
                      {ev.titulo}
                      {ev.corrigida && (
                        <Badge variant="outline" className="ml-2 align-middle text-xs">
                          Corrigido
                        </Badge>
                      )}
                      {ev.correcaoDe && (
                        <Badge variant="outline" className="ml-2 align-middle text-xs">
                          Correção
                        </Badge>
                      )}
                    </span>
                    <span className="text-muted-foreground text-xs shrink-0">
                      {new Date(ev.data).toLocaleDateString("pt-BR")}{" "}
                      {new Date(ev.data).toLocaleTimeString("pt-BR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>
                  {ev.detalhe && (
                    <div className="text-muted-foreground mt-1 text-xs">{ev.detalhe}</div>
                  )}
                  {ev.corrigida && (
                    <div className="text-muted-foreground mt-1 text-xs">
                      Marcada como correção operacional — não conta como passagem comercial. O
                      evento bruto segue aqui para auditoria.
                    </div>
                  )}
                  {transicaoDesfazivel && ev.transicaoId === transicaoDesfazivel.id && (
                    <div className="mt-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={desfazerMut.isPending}
                        onClick={() => desfazerMut.mutate(transicaoDesfazivel)}
                      >
                        {desfazerMut.isPending ? "Desfazendo…" : "Desfazer"}
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <MotivoPerdaDialog
        open={!!perdaPendente}
        pending={fieldMut.isPending}
        entidade="contato"
        onCancel={() => setPerdaPendente(null)}
        onConfirm={(motivos, observacao, followupData) => {
          if (!perdaPendente) return;
          // Só fecha no onSuccess (achado da auditoria global).
          fieldMut.mutate(
            {
              ...perdaPendente.patch,
              perda_motivos: motivos,
              motivo_perda: observacao,
              ...(followupData !== undefined ? { proximo_followup: followupData } : {}),
              historicoStatusAnterior: perdaPendente.statusAnterior,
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

      <AlertDialog
        open={confirmarTrocaIdioma !== null}
        onOpenChange={(o) => {
          if (!o) setConfirmarTrocaIdioma(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Trocar idioma?</AlertDialogTitle>
            <AlertDialogDescription>
              A troca de idioma substituirá o texto editado. Deseja continuar?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmarTrocaIdioma(null)}>
              Manter texto atual
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (confirmarTrocaIdioma) aplicarTrocaIdioma(confirmarTrocaIdioma);
              }}
            >
              Trocar idioma
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmarExclusao} onOpenChange={setConfirmarExclusao}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Excluir contato?</AlertDialogTitle>
            <AlertDialogDescription>
              {`Tem certeza de que deseja excluir permanentemente o contato "${contato.nome}"?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={excluirMut.isPending}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={excluirMut.isPending}
              onClick={() => {
                // Só fecha no onSuccess (achado da auditoria global).
                excluirMut.mutate(id, { onSuccess: () => setConfirmarExclusao(false) });
              }}
            >
              {excluirMut.isPending ? "Excluindo…" : "Excluir contato"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageShell>
  );
}

/** Mensagem sugerida (conexão ou primeiro contato): texto editável localmente + botão de copiar. */
/**
 * Mensagem sugerida (conexão ou primeiro contato): texto editável, mas
 * CONTROLADO pelo pai (ContatoDetailPage) — o rascunho vive lá para que a
 * troca de idioma saiba, antes de aplicar, se há algo editado (nunca
 * sobrescreve silenciosamente, ver solicitarTrocaIdioma). "Copiar" sempre
 * copia exatamente o texto visível (`valor`), nunca o template original.
 */
function MensagemSugeridaCard({
  label,
  idioma,
  valor,
  textoGerado,
  onChange,
}: {
  label: string;
  idioma: string;
  /** Texto atualmente exibido (rascunho editado, ou o texto gerado se ainda não editado). */
  valor: string;
  /** Texto gerado pelo idioma/contato atuais — usado só para o botão "Restaurar sugestão". */
  textoGerado: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground shrink-0">Idioma: {idioma}</span>
      </div>
      <Textarea
        rows={4}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        className="text-sm"
      />
      <div className="flex items-center gap-2">
        <Button size="sm" variant="outline" onClick={() => copiarTexto(valor, label)}>
          <Copy className="h-3.5 w-3.5 mr-1" /> Copiar
        </Button>
        {valor !== textoGerado && (
          <Button size="sm" variant="ghost" onClick={() => onChange(textoGerado)}>
            Restaurar sugestão
          </Button>
        )}
      </div>
    </div>
  );
}

/** Cabeçalho discreto de agrupamento de campos dentro de "Dados principais" — só organiza visualmente. */
function FieldGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground/70 mb-1.5">
        {label}
      </div>
      <div className="space-y-1">{children}</div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between items-center gap-4 border-b border-border/60 pb-1 last:border-0 last:pb-0">
      <span className="text-muted-foreground text-xs shrink-0">{label}</span>
      <span className="text-right min-w-0">{children}</span>
    </div>
  );
}
