import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { fetchAllRows } from "@/lib/crm/fetchAll";
import { useEmpresasMin } from "@/hooks/useEmpresasMin";
import { useResponsaveis } from "@/hooks/useResponsaveis";
import { STATUS_NEGOCIO_EM_ABERTO, proximaAcaoNegocio } from "@/lib/crm/negocios";
import { proximaAcaoOportunidade, ETAPA_ALIASES } from "@/lib/crm/oportunidades";
import { gerarMensagensSugeridasContato } from "@/lib/crm/mensagens";
import {
  STATUS_SEM_ATIVIDADE,
  hojeISO,
  somarDias,
  getTipoAtividadeContato,
  getProximaAcaoContato,
  DESCRICAO_ATIVIDADE,
  type TipoAtividade,
  getResumoAtividades,
  getRotuloReagendarCadencia,
  calcularProximoFollowupPorStatus,
  STATUS_TAREFA_SEM_ATIVIDADE,
  type NaturezaAtividade,
  type PatchRegraFollowup,
} from "@/lib/crm/atividades";
import { toast } from "sonner";
import { atualizarContatoComTransicaoStatus } from "@/lib/crm/historico";
import {
  protegerPatchPerdaMotivos,
  PRAZO_OPORTUNIDADES_DISPONIVEL,
  comSelectPrazoOportunidades,
  comSelectPrazoNegocios,
  protegerPatchPrazoOportunidades,
  protegerPatchPrazoNegocios,
  comSelectVerificacoesAceite,
} from "@/lib/crm/schemaFlags";
import {
  montarPatchVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  getMaxVerificacoesAceite,
} from "@/lib/crm/verificacoesAceite";
import { mensagemErroAmigavel } from "@/lib/crm/format";
import {
  invalidarCacheContatos,
  invalidarCacheInteracoes,
  invalidarCacheNegocios,
  invalidarCacheOportunidades,
  invalidarCacheTarefas,
} from "@/lib/crm/cacheKeys";

export type ContatoRow = {
  id: string;
  nome: string;
  empresa_id: string | null;
  cargo: string;
  area: string | null;
  senioridade: string | null;
  status: string;
  prioridade: string;
  proximo_followup: string | null;
  linkedin: string | null;
  responsavel_id: string | null;
  data_primeira_abordagem: string | null;
  idioma: string | null;
  pais: string | null;
  observacoes: string | null;
  // Opcional — só vem preenchido quando VERIFICACOES_ACEITE_DISPONIVEL for true
  // (comSelectVerificacoesAceite, ver query abaixo).
  verificacoes_convite?: number;
};
type TarefaRow = {
  id: string;
  titulo: string;
  tipo: string | null;
  empresa_id: string | null;
  data_vencimento: string | null;
  prioridade: string;
  status: string;
  responsavel_id: string | null;
};
/**
 * `status`/`responsavel_id`/`proximo_followup` vieram junto no embed para que a
 * tarefa possa exibir a jornada comercial do contato sem uma segunda consulta.
 * O embed já resolve o contato independente do status dele, então aqui aparece
 * até quem está fora do conjunto ativo de `contatos` (Cliente, Sem fit etc.).
 */
type ContatoTarefaRow = {
  id: string;
  nome: string;
  linkedin: string | null;
  status?: string | null;
  responsavel_id?: string | null;
  proximo_followup?: string | null;
};
type OportunidadeRow = {
  id: string;
  nome: string;
  empresa_id: string | null;
  contato_id: string | null;
  etapa: string;
  data_prevista_fechamento: string | null;
  proxima_acao: string | null;
  responsavel_id: string | null;
  proximo_followup?: string | null;
  prioridade?: string | null;
};
type NegocioRow = {
  id: string;
  nome: string;
  empresa_id: string | null;
  status: string;
  valor_total: number | null;
  probabilidade: number | null;
  proximo_followup: string | null;
  responsavel_id: string | null;
  proxima_acao?: string | null;
  prioridade?: string | null;
};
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
  contatoId: string;
  contatoNome: string;
  cargo: string | null;
  area: string | null;
  statusCadencia: string;
  tipo: TipoAtividade;
  acaoRecomendada: string;
  rotuloReagendar: string | null;
  linkedin: string | null;
  dataPrimeiraAbordagem: string | null;
  /** Verificações de aceite de convite já registradas (0 até a flag VERIFICACOES_ACEITE_DISPONIVEL virar true e a coluna existir). */
  verificacoesConvite: number;
};

export type TarefaLinha = LinhaBase & {
  id: string;
  titulo: string;
  tipo: string | null;
  /** Contatos vinculados via tarefa_contatos (N:N) — uma tarefa pode envolver 0, 1 ou
   * vários contatos (ver src/routes/tarefas/index.tsx). */
  contatos: ContatoTarefaRow[];
  status: string;
};

export type OportunidadeLinha = LinhaBase & {
  id: string;
  origem: "oportunidade" | "negocio";
  nome: string;
  etapaOuStatus: string;
  valor: number | null;
  probabilidade: number | null;
  proximoPasso: string | null;
};

// Exportada para o Dashboard reusar a MESMA régua (index.tsx) — sem isso, o
// card "Atividades de hoje/atrasadas" podia contar etapas de oportunidade que
// esta central de Atividades não considera acionáveis, divergindo do total
// real da página de destino.
//
// Reestruturação Leads → Oportunidades → Negócios (2026-08-27): sob a régua
// de 4 macroetapas, TODA oportunidade ativa (Agendado ou Em proposta) é
// acionável — não existe mais um estágio "pré-reunião" sem cadência própria
// (a régua de 9 etapas anterior excluía "Apresentação inicial enviada" etc.
// daqui de propósito). Deriva de ETAPA_ALIASES (oportunidades.ts) em vez de
// manter uma lista própria — inclui o oficial + todo literal legado que
// normaliza para ele, para uma oportunidade real ainda não normalizada
// continuar aparecendo em Atividades.
export const ETAPAS_ATIVIDADE_OPORTUNIDADE = [
  ...ETAPA_ALIASES.Agendado,
  ...ETAPA_ALIASES["Em proposta"],
];

/**
 * Fonte única dos dados da central de Atividades — consultas, mapas e as 3 listas
 * de linhas (abordagens/tarefas/oportunidades), extraídas de `atividades.tsx` para
 * serem reutilizadas tanto pela página completa (`/atividades`) quanto pelas
 * visões dedicadas (`/atividades-hoje`, `/atividades-atrasadas`) sem duplicar
 * lógica de negócio (Rodada 5 — navegação do Dashboard).
 */
/** Ver o comentário dentro de `useAtividadesData` (fetches abaixo). */
const STALE_TIME_ATIVIDADES = 2 * 60_000;

export function useAtividadesData() {
  const qc = useQueryClient();

  // Cada fetch abaixo já aplica no SERVIDOR exatamente a mesma exclusão/inclusão
  // que antes era feita em memória com .filter() (mesmas regras, mesmo resultado
  // final) — reduz o volume buscado em vez de baixar a tabela inteira para só
  // depois descartar a maior parte em JavaScript.
  //
  // Mas o volume buscado não era o único custo: NENHUMA destas 5 queries tinha
  // `staleTime` (auditoria de performance, 2026-09-05), ou seja, o default 0
  // fazia toda entrada/volta à central de Atividades refazer os 5 datasets do
  // zero — inclusive as 5 páginas de `contatos` (4.241 linhas passam o filtro
  // hoje). 2min é a mesma janela já adotada nesta auditoria para os datasets
  // grandes (/contatos compacto, /empresas, Dashboard); todas as 5 chaves
  // continuam sendo invalidadas explicitamente pelas mutations que as afetam
  // (["atividades","contatos"] pelo invalidarCacheContatos central, as de
  // tarefas/oportunidades/negócios pelas respectivas telas, e o prefixo
  // ["atividades"] cobre "tarefa-contatos"), e `staleTime` nunca bloqueia
  // invalidação — só evita o refetch automático por remontagem.
  const {
    data: contatos = [],
    isLoading: lC,
    isError: eC,
  } = useQuery({
    queryKey: ["atividades", "contatos"],
    staleTime: STALE_TIME_ATIVIDADES,
    // `parallelCount` (auditoria de performance transversal): medido ao vivo
    // que este filtro exclui só os status encerrados (Perdido/Ganho/Cliente/
    // etc.) — na base atual, 4.241 dos 4.298 contatos passam (99%), então
    // esta consulta paga o MESMO waterfall de 5 páginas do fast-path de
    // Contatos. Mesmo opt-in, mesma justificativa (dataset grande o bastante
    // para valer o request extra de contagem isolada).
    queryFn: () =>
      fetchAllRows<ContatoRow>(
        "contatos",
        comSelectVerificacoesAceite(
          "id,nome,empresa_id,cargo,area,senioridade,status,prioridade,proximo_followup,linkedin,responsavel_id,data_primeira_abordagem,idioma,pais,observacoes",
        ),
        (q) => q.not("status", "in", `(${STATUS_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`),
        { parallelCount: true },
      ),
  });
  const {
    data: tarefas = [],
    isLoading: lT,
    isError: eT,
  } = useQuery({
    queryKey: ["atividades", "tarefas"],
    staleTime: STALE_TIME_ATIVIDADES,
    queryFn: () =>
      fetchAllRows<TarefaRow>(
        "tarefas",
        "id,titulo,tipo,empresa_id,data_vencimento,prioridade,status,responsavel_id",
        (q) =>
          q.not("status", "in", `(${STATUS_TAREFA_SEM_ATIVIDADE.map((s) => `"${s}"`).join(",")})`),
      ),
  });
  // Contatos vinculados via tarefa_contatos (N:N) — substitui o antigo
  // tarefas.contato_id (singular, não mais escrito pela aplicação). O embed já
  // resolve nome/linkedin do contato independente do status dele (Cliente,
  // Sem fit etc.), sem precisar de uma busca extra por ids fora do conjunto ativo.
  const {
    data: tarefaContatos = [],
    isLoading: lTC,
    isError: eTC,
  } = useQuery({
    queryKey: ["atividades", "tarefa-contatos"],
    staleTime: STALE_TIME_ATIVIDADES,
    queryFn: () =>
      fetchAllRows<{ tarefa_id: string; contato: ContatoTarefaRow | null }>(
        "tarefa_contatos",
        "tarefa_id, contato:contatos(id,nome,linkedin,status,responsavel_id,proximo_followup)",
      ),
  });
  const {
    data: oportunidades = [],
    isLoading: lO,
    isError: eO,
  } = useQuery({
    queryKey: ["atividades", "oportunidades"],
    staleTime: STALE_TIME_ATIVIDADES,
    queryFn: () =>
      fetchAllRows<OportunidadeRow>(
        "oportunidades",
        comSelectPrazoOportunidades(
          "id,nome,empresa_id,contato_id,etapa,data_prevista_fechamento,proxima_acao,responsavel_id",
        ),
        (q) => q.in("etapa", ETAPAS_ATIVIDADE_OPORTUNIDADE),
      ),
  });
  const {
    data: negocios = [],
    isLoading: lN,
    isError: eN,
  } = useQuery({
    queryKey: ["atividades", "negocios"],
    staleTime: STALE_TIME_ATIVIDADES,
    queryFn: () =>
      fetchAllRows<NegocioRow>(
        "negocios",
        comSelectPrazoNegocios(
          "id,nome,empresa_id,status,valor_total,probabilidade,proximo_followup,responsavel_id",
        ),
        (q) => q.in("status", STATUS_NEGOCIO_EM_ABERTO),
      ),
  });
  const { data: empresas = [], isLoading: lE, isError: eE } = useEmpresasMin();
  // Reaproveita a fonte ÚNICA de ["responsaveis"] (useResponsaveis.ts,
  // staleTime 5min, mesma chave usada por ~15 outras telas) — esta consulta
  // era uma implementação própria e paralela sob a MESMA queryKey, sem
  // staleTime e sem tratar `error` (auditoria de performance): dependendo da
  // ordem de montagem, o cache ficava com o resultado de QUALQUER uma das
  // duas implementações, e esta reconsultava a cada navegação em vez de
  // herdar os 5 minutos já validados.
  const {
    data: responsaveis = [] as Responsavel[],
    isLoading: lR,
    isError: eR,
  } = useResponsaveis();

  const isLoading = lC || lT || lO || lN || lTC || lE || lR;
  const isError = eC || eT || eO || eN || eTC || eE || eR;
  const empresaMap = useMemo(
    () => Object.fromEntries(empresas.map((e) => [e.id, e.nome])),
    [empresas],
  );
  const respMap = useMemo(
    () => Object.fromEntries(responsaveis.map((r) => [r.id, r.nome])),
    [responsaveis],
  );

  const contatosPorTarefa = useMemo(() => {
    const map = new Map<string, ContatoTarefaRow[]>();
    tarefaContatos.forEach((tc) => {
      if (!tc.contato) return;
      const arr = map.get(tc.tarefa_id) ?? [];
      arr.push(tc.contato);
      map.set(tc.tarefa_id, arr);
    });
    return map;
  }, [tarefaContatos]);

  const contatoMensagem = useMemo(
    () =>
      new Map(
        contatos.map((c) => [
          c.id,
          gerarMensagensSugeridasContato({
            nome: c.nome,
            idioma: c.idioma,
            pais: c.pais,
            empresa: c.empresa_id ? empresaMap[c.empresa_id] : null,
            observacoes: c.observacoes,
            cargo: c.cargo,
          }),
        ]),
      ),
    [contatos, empresaMap],
  );

  const abordagensRows: AbordagemLinha[] = useMemo(
    () =>
      contatos.reduce<AbordagemLinha[]>((acc, c) => {
        // Categoria "Verificações sem aceite" nunca aparece na lista normal de
        // atividades (nem entra na contagem/badge de atrasadas, que é derivada
        // desta mesma lista via resumoGlobal abaixo) — ver
        // src/lib/crm/verificacoesAceite.ts. `verificacoes_convite` só existe
        // quando VERIFICACOES_ACEITE_DISPONIVEL for true; com a flag false,
        // `?? 0` nunca filtra ninguém.
        if (estaNaCategoriaEspecialVerificacao(c.verificacoes_convite ?? 0, c.status)) return acc;
        const tipo = getTipoAtividadeContato(c);
        if (!tipo) return acc;
        acc.push({
          contatoId: c.id,
          contatoNome: c.nome,
          cargo: c.cargo,
          area: c.area,
          statusCadencia: c.status,
          tipo,
          acaoRecomendada: getProximaAcaoContato(c),
          rotuloReagendar: getRotuloReagendarCadencia(c.status),
          linkedin: c.linkedin,
          dataPrimeiraAbordagem: c.data_primeira_abordagem,
          dataPrevista: c.proximo_followup,
          prioridade: c.prioridade,
          responsavelId: c.responsavel_id,
          responsavelNome: respMap[c.responsavel_id ?? ""] ?? "—",
          empresaId: c.empresa_id,
          empresaNome: c.empresa_id ? (empresaMap[c.empresa_id] ?? "—") : "—",
          tipoOrdem: DESCRICAO_ATIVIDADE[tipo],
          verificacoesConvite: c.verificacoes_convite ?? 0,
        });
        return acc;
      }, []),
    [contatos, empresaMap, respMap],
  );

  const tarefasRows: TarefaLinha[] = useMemo(
    () =>
      tarefas.map((t) => ({
        id: t.id,
        titulo: t.titulo,
        tipo: t.tipo,
        contatos: contatosPorTarefa.get(t.id) ?? [],
        status: t.status,
        dataPrevista: t.data_vencimento,
        prioridade: t.prioridade,
        responsavelId: t.responsavel_id,
        responsavelNome: respMap[t.responsavel_id ?? ""] ?? "—",
        empresaId: t.empresa_id,
        empresaNome: t.empresa_id ? (empresaMap[t.empresa_id] ?? "—") : "—",
        tipoOrdem: t.tipo ?? "Tarefa",
      })),
    [tarefas, empresaMap, respMap, contatosPorTarefa],
  );

  const oportunidadesRows: OportunidadeLinha[] = useMemo(() => {
    // NUNCA usar data_prevista_fechamento (previsão de fechamento/forecast) como
    // data operacional — são conceitos diferentes. proximaAcaoOportunidade/
    // proximaAcaoNegocio (oportunidades.ts/negocios.ts) são a fonte única dessa
    // régua — nem esta função nem o Dashboard (index.tsx) devem resolver
    // dataPrevista/prioridade com suas próprias palavras, para nunca divergir.
    const doOportunidades: OportunidadeLinha[] = oportunidades.map((o) => {
      const { dataPrevista, prioridade, proximoPasso } = proximaAcaoOportunidade(
        o,
        PRAZO_OPORTUNIDADES_DISPONIVEL,
      );
      return {
        id: o.id,
        origem: "oportunidade",
        nome: o.nome,
        etapaOuStatus: o.etapa,
        valor: null,
        probabilidade: null,
        proximoPasso,
        dataPrevista,
        prioridade,
        responsavelId: o.responsavel_id,
        responsavelNome: respMap[o.responsavel_id ?? ""] ?? "—",
        empresaId: o.empresa_id,
        empresaNome: o.empresa_id ? (empresaMap[o.empresa_id] ?? "—") : "—",
        tipoOrdem: o.etapa,
      };
    });
    const doNegocios: OportunidadeLinha[] = negocios.map((n) => {
      const { dataPrevista, prioridade, proximoPasso } = proximaAcaoNegocio(
        n,
        PRAZO_OPORTUNIDADES_DISPONIVEL,
      );
      return {
        id: n.id,
        origem: "negocio",
        nome: n.nome,
        etapaOuStatus: n.status,
        valor: n.valor_total,
        probabilidade: n.probabilidade,
        proximoPasso,
        dataPrevista,
        prioridade,
        responsavelId: n.responsavel_id,
        responsavelNome: respMap[n.responsavel_id ?? ""] ?? "—",
        empresaId: n.empresa_id,
        empresaNome: n.empresa_id ? (empresaMap[n.empresa_id] ?? "—") : "—",
        tipoOrdem: n.status,
      };
    });
    return [...doOportunidades, ...doNegocios];
  }, [oportunidades, negocios, empresaMap, respMap]);

  const resumoGlobal = useMemo(
    () =>
      getResumoAtividades([
        ...abordagensRows.map((a) => ({
          dataPrevista: a.dataPrevista,
          natureza: "abordagem" as NaturezaAtividade,
        })),
        ...tarefasRows.map((t) => ({
          dataPrevista: t.dataPrevista,
          natureza: "tarefa" as NaturezaAtividade,
        })),
        ...oportunidadesRows.map((o) => ({
          dataPrevista: o.dataPrevista,
          natureza: "oportunidade" as NaturezaAtividade,
        })),
      ]),
    [abordagensRows, tarefasRows, oportunidadesRows],
  );

  /**
   * Concorrência/duplicidade (fechamento de 2026-08-25, 3ª reavaliação): o
   * UPDATE só é aplicado `.eq("proximo_followup", prazoAnterior)` (ou
   * `.is(..., null)` quando o contato não tinha data nenhuma) — o mesmo
   * `proximo_followup` que a tela já exibe no momento do clique. Sem esta
   * trava, um clique duplo (ou retry) reagendaria duas vezes a partir do
   * mesmo estado E registraria DUAS execuções históricas para o mesmo fato —
   * mesma proteção já usada por registrarVerificacaoAceiteMut abaixo (CAS em
   * `verificacoes_convite`). `prazoAnterior` é obrigatório de propósito:
   * também é o valor gravado como "prazo vigente antes desta execução" no
   * registro histórico (execucaoCadencia.ts) — nunca uma 2ª consulta só para
   * isso, quem chama já tem esse valor (é o que a tela mostra).
   */
  const reagendarContatoMut = useMutation({
    mutationFn: async ({
      id,
      status,
      empresaId,
      responsavelId,
      prazoAnterior,
    }: {
      id: string;
      status: string;
      empresaId?: string | null;
      responsavelId?: string | null;
      prazoAnterior: string | null;
    }) => {
      const novaData = calcularProximoFollowupPorStatus(status);
      if (!novaData) return;
      // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
      // operacional): CAS em proximo_followup + INSERT em interacoes viram
      // UMA transação Postgres via crm_reagendar_followup_contato (migration
      // 20260825200000, homologada contra o banco real: sucesso, CAS falho
      // com rollback comprovado, idempotency_key comprovada contra retry
      // duplicado). Substitui o par UPDATE(CAS)+INSERT best-effort anterior.
      const { data, error } = await supabase.rpc("crm_reagendar_followup_contato", {
        p_contato_id: id,
        // p_prazo_anterior é obrigatório na assinatura SQL (sem DEFAULT —
        // precisa sempre ser enviado), mas aceita NULL como valor real
        // (contato sem prazo anterior conhecido) — os tipos gerados pelo
        // Supabase não distinguem "obrigatório" de "nulável", daí o cast.
        p_prazo_anterior: prazoAnterior as string,
        p_novo_prazo: novaData,
        p_empresa_id: empresaId ?? undefined,
        p_responsavel_id: responsavelId ?? undefined,
        p_origem: "crm_web",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      // A RPC grava em DUAS tabelas: `contatos` e `interacoes` (registra a
      // execução de cadência). Até 2026-09-04 só o lado `contatos` era
      // invalidado, e a aba de disciplina operacional de Indicadores Comerciais
      // — que lê exatamente essas linhas de `interacoes` — não contava a
      // execução recém-criada.
      invalidarCacheContatos(qc);
      invalidarCacheInteracoes(qc);
      toast.success("Follow-up reagendado");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível reagendar o follow-up.")),
  });

  /**
   * Ação explícita "Ainda não aceitou" — a ÚNICA que conta verificação (nunca
   * o reagendamento simples de reagendarContatoMut acima, que continua sem
   * contar nada). Usa a mesma lógica pura/idempotente de
   * src/lib/crm/verificacoesAceite.ts: a 1ª verificação empurra
   * proximo_followup (mesma régua de calcularProximoFollowupPorStatus) e
   * mantém o contato no fluxo normal; a 2ª (e última — não existe 3ª) não
   * mexe na data e move o contato para a categoria "Verificações sem aceite"
   * (que passa a ser filtrada de abordagensRows/resumoGlobal acima assim que
   * a query for refeita).
   *
   * Concorrência/duplicidade: o UPDATE só é aplicado
   * `.eq("verificacoes_convite", contagemAtual)` — uma segunda chamada
   * concorrente (clique duplo que escape ao `disabled` do botão, ou retry)
   * eventualmente vê 0 linhas afetadas (o valor já mudou) e falha com um erro
   * claro, em vez de incrementar duas vezes a partir do mesmo estado.
   */
  const registrarVerificacaoAceiteMut = useMutation({
    mutationFn: async ({
      id,
      contagemAtual,
      status,
      empresaId,
      responsavelId,
      prazoAnterior,
    }: {
      id: string;
      contagemAtual: number;
      status: string;
      empresaId?: string | null;
      responsavelId?: string | null;
      /** proximo_followup vigente antes desta verificação — vira o "prazo anterior" do registro histórico (execucaoCadencia.ts). */
      prazoAnterior: string | null;
    }) => {
      // Patch montado no domínio (verificacoesAceite.ts) para ser testável sem
      // banco — aqui fica só a chamada e a proteção de schema. O intervalo da
      // próxima verificação (2/7 dias na família convite; 7/7 na família
      // agendamento) é decidido dentro do domínio a partir de status+contagem
      // — nunca mais de calcularProximoFollowupPorStatus sozinho, que é
      // status-only e não distingue a 1ª da 2ª verificação da mesma família.
      const agoraISO = new Date().toISOString();
      const { resultado, patch } = montarPatchVerificacaoAceite(contagemAtual, status, agoraISO);
      // ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico
      // operacional): CAS em verificacoes_convite + INSERT em interacoes
      // viram UMA transação Postgres via
      // crm_registrar_verificacao_aceite_contato (migration 20260825200000,
      // homologada contra o banco real). O patch em si continua decidido
      // 100% em TypeScript (montarPatchVerificacaoAceite, já testado) — a
      // RPC só executa atomicamente. `proximo_followup` só é tocado quando o
      // patch o inclui (última verificação do teto nunca reagenda).
      const atualizarProximoFollowup = "proximo_followup" in patch;
      const { data, error } = await supabase.rpc("crm_registrar_verificacao_aceite_contato", {
        p_contato_id: id,
        p_contagem_atual: contagemAtual,
        p_nova_contagem: resultado.novaContagem,
        p_verificacao_convite_em: patch.verificacao_convite_em as string,
        p_atualizar_proximo_followup: atualizarProximoFollowup,
        // Obrigatório na assinatura SQL (sem DEFAULT), mas aceita NULL como
        // valor real quando a verificação não reagenda — mesmo motivo do
        // cast em reagendarContatoMut acima.
        p_novo_proximo_followup: (atualizarProximoFollowup
          ? patch.proximo_followup
          : null) as string,
        p_resultado: resultado.moverParaCategoriaEspecial
          ? `Sem retorno — verificação ${resultado.novaContagem} de ${getMaxVerificacoesAceite(status)} (encerrada)`
          : `Sem retorno — verificação ${resultado.novaContagem} de ${getMaxVerificacoesAceite(status)}`,
        p_prazo_anterior: prazoAnterior ?? undefined,
        p_empresa_id: empresaId ?? undefined,
        p_responsavel_id: responsavelId ?? undefined,
        p_origem: "crm_web",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Este contato já foi atualizado por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
      return { ...resultado, status };
    },
    onSuccess: (resultado) => {
      // Mesma correção de reagendarContatoMut: a RPC grava `contatos` E
      // `interacoes`. A lista manual de 5 chaves que existia aqui até
      // 2026-09-04 deixava velhos o funil, o Dashboard, /leads, /perdidos e a
      // aba de execuções de cadência.
      invalidarCacheContatos(qc);
      invalidarCacheInteracoes(qc);
      // Mensagem derivada de getMaxVerificacoesAceite(status) — nunca com um
      // número escrito à mão (as duas famílias têm tetos diferentes desde
      // 2026-08-11 — ficaria mentindo para uma delas).
      const max = getMaxVerificacoesAceite(resultado.status);
      toast.success(
        resultado.moverParaCategoriaEspecial
          ? `Última verificação registrada (${resultado.novaContagem} de ${max}) — contato movido para "Verificações sem aceite".`
          : `Verificação ${resultado.novaContagem} de ${max} registrada — follow-up reagendado.`,
      );
    },
    // O erro de concorrência lançado acima (`new Error("Este contato já foi
    // atualizado...")`) não tem `.code` — mensagemErroAmigavel devolve essa
    // mensagem exatamente como está; só um erro vindo do Supabase (com
    // `.code`) seria trocado por uma mensagem segura.
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível registrar a verificação de aceite.")),
  });

  // Edição de "Status da cadência" nas visões de Atividades (hoje/atrasadas) —
  // mesmo conjunto de invalidação (escopo, nunca global) já usado por
  // reagendarContatoMut acima, já que muda os mesmos dados de origem (contatos).
  const alterarStatusCadenciaMut = useMutation({
    mutationFn: async ({
      id,
      patch,
      historico,
    }: {
      id: string;
      patch: PatchRegraFollowup & { motivo_perda?: string | null; perda_motivos?: string[] };
      // Presente sempre que a troca vem da UI (mudarStatusCadencia) — dispara o
      // registro no histórico de transições (best-effort, nunca bloqueia esta mutation).
      historico?: { statusAnterior: string; empresaId: string | null };
    }) => {
      await atualizarContatoComTransicaoStatus(supabase, {
        id,
        patch: protegerPatchPerdaMotivos(patch),
        transicao:
          historico && patch.status
            ? {
                statusAnterior: historico.statusAnterior,
                statusNovo: patch.status,
                empresaId: historico.empresaId,
                origemAlteracao: "atividades_hoje",
              }
            : undefined,
      });
    },
    onSuccess: () => {
      // ["contatos-por-empresa"] faz parte do conjunto único desde 2026-09-04.
      invalidarCacheContatos(qc);
      toast.success("Status atualizado");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar o status.")),
  });

  // ATÔMICO desde 2026-08-25 (3ª auditoria desta tarefa — histórico de
  // Tarefa era o único gap real ainda sem nenhum mecanismo): delega a
  // crm_transicao_tarefa (migration 20260825240000), CAS em data_vencimento
  // + INSERT em historico_transicoes_tarefa numa única transação. O SELECT
  // prévio (data_vencimento/status/empresa_id/responsavel_id) é o mesmo
  // fallback já usado por handleReagendarFollowup/handleUpdateStatus na
  // extensão — os call-sites desta mutation (atividades.tsx,
  // AtividadesJanelaFixaView.tsx) só têm o `id` da linha projetada, nunca a
  // linha bruta de `tarefas`.
  const reagendarTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { data: atual, error: erroAtual } = await supabase
        .from("tarefas")
        .select("data_vencimento, empresa_id, responsavel_id")
        .eq("id", id)
        .single();
      if (erroAtual) throw erroAtual;
      const novaData = somarDias(hojeISO(), 1);
      const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
        p_tarefa_id: id,
        p_patch: { data_vencimento: novaData },
        p_data_vencimento_anterior: (atual?.data_vencimento ?? undefined) as string | undefined,
        p_data_vencimento_nova: novaData,
        p_empresa_id: atual?.empresa_id ?? undefined,
        p_responsavel_id: atual?.responsavel_id ?? undefined,
        p_origem_alteracao: "atividades_hoje",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      // Conjunto único: até 2026-09-04 este caminho invalidava 4 chaves e o
      // caminho equivalente em /tarefas invalidava 6 — concluir a MESMA tarefa
      // por aqui deixava os cards de métrica e a página de detalhe errados.
      invalidarCacheTarefas(qc);
      toast.success("Tarefa reagendada");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível reagendar a tarefa.")),
  });

  const concluirTarefaMut = useMutation({
    mutationFn: async (id: string) => {
      const { data: atual, error: erroAtual } = await supabase
        .from("tarefas")
        .select("status, empresa_id, responsavel_id")
        .eq("id", id)
        .single();
      if (erroAtual) throw erroAtual;
      const { data, error } = await supabase.rpc("crm_transicao_tarefa", {
        p_tarefa_id: id,
        p_patch: { status: "Concluída", concluida_em: new Date().toISOString() },
        p_status_anterior: atual?.status as string | undefined,
        p_status_novo: "Concluída",
        p_empresa_id: atual?.empresa_id ?? undefined,
        p_responsavel_id: atual?.responsavel_id ?? undefined,
        p_origem_alteracao: "atividades_hoje",
      });
      if (error) throw error;
      if (!(data as { ok?: boolean } | null)?.ok) {
        throw new Error(
          "Esta tarefa já foi atualizada por outra ação — atualize a tela antes de tentar de novo.",
        );
      }
    },
    onSuccess: () => {
      // Conjunto único: até 2026-09-04 este caminho invalidava 4 chaves e o
      // caminho equivalente em /tarefas invalidava 6 — concluir a MESMA tarefa
      // por aqui deixava os cards de métrica e a página de detalhe errados.
      invalidarCacheTarefas(qc);
      toast.success("Tarefa concluída");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível concluir a tarefa.")),
  });

  // Só ativas quando PRAZO_OPORTUNIDADES_DISPONIVEL for true (a UI que chama
  // estas mutations já esconde os controles correspondentes enquanto a flag
  // for false — ver oportunidades.tsx/-NegocioDialog.tsx). Protegidas mesmo
  // assim (protegerPatchPrazoOportunidades/Negocios), nunca confiam só na UI.
  const salvarProximaAcaoOportunidadeMut = useMutation({
    mutationFn: async ({
      id,
      proxima_acao,
      proximo_followup,
      prioridade,
    }: {
      id: string;
      proxima_acao: string;
      proximo_followup: string;
      prioridade: string;
    }) => {
      const { error } = await supabase
        .from("oportunidades")
        .update(
          protegerPatchPrazoOportunidades({ proxima_acao, proximo_followup, prioridade }) as never,
        )
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheOportunidades(qc);
      toast.success("Próxima ação atualizada");
    },
    onError: (e: Error) =>
      toast.error(
        mensagemErroAmigavel(e, "Não foi possível atualizar a próxima ação da oportunidade."),
      ),
  });

  const salvarProximaAcaoNegocioMut = useMutation({
    mutationFn: async ({
      id,
      proxima_acao,
      proximo_followup,
      prioridade,
    }: {
      id: string;
      proxima_acao: string;
      proximo_followup: string;
      prioridade: string;
    }) => {
      const { error } = await supabase
        .from("negocios")
        .update(protegerPatchPrazoNegocios({ proxima_acao, proximo_followup, prioridade }) as never)
        .eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidarCacheNegocios(qc);
      toast.success("Próxima ação atualizada");
    },
    onError: (e: Error) =>
      toast.error(mensagemErroAmigavel(e, "Não foi possível atualizar a próxima ação do negócio.")),
  });

  return {
    isLoading,
    isError,
    empresas,
    responsaveis,
    empresaMap,
    respMap,
    abordagensRows,
    tarefasRows,
    oportunidadesRows,
    contatoMensagem,
    resumoGlobal,
    reagendarContatoMut,
    alterarStatusCadenciaMut,
    reagendarTarefaMut,
    concluirTarefaMut,
    salvarProximaAcaoOportunidadeMut,
    salvarProximaAcaoNegocioMut,
    registrarVerificacaoAceiteMut,
  };
}
