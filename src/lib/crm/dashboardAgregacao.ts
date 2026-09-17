// ---------------------------------------------------------------------------
// Parâmetros da RPC dashboard_kpis_agregados (fecha o P1 "Dashboard carrega
// tabelas inteiras e agrega no cliente" da auditoria Raio-X do MineOps CRM,
// 2026-08-26 — ver supabase/migrations/20260826100000_...).
//
// PRINCÍPIO CENTRAL (nunca duplicar regra comercial em SQL): esta função NUNCA
// decide "quais status contam como X" — ela chama as funções REAIS de
// situacao.ts/atividades.ts/verificacoesAceite.ts/negocios.ts/oportunidades.ts
// contra o domínio de valores REALMENTE existente no banco
// (dashboard_valores_distintos, nunca uma lista hardcoded) e devolve o
// RESULTADO como arrays de string (ou, para o teto de verificação, um mapa
// status→número). A RPC em si só sabe fazer `status = ANY(array)` — se uma
// regra central mudar amanhã, este arquivo nunca precisa mudar (a
// classificação é sempre recalculada a partir da função real).
//
// O domínio inclui SEMPRE a régua oficial atual (STATUS_ABORDAGEM_OFICIAIS,
// ETAPAS_FUNIL, STATUS_TAREFA, STATUS_NEGOCIO, STATUS_EMPRESA) em UNIÃO com os
// valores distintos hoje no banco — cobre tanto status legado já existente em
// produção (ex.: "Respondeu", "Apresentação enviada", fora da régua oficial
// mas reconhecidos pelas funções de classificação) quanto um status oficial
// que hoje não tem nenhuma linha (nenhuma classificação fica "invisível" só
// por falta de dado atual).
// ---------------------------------------------------------------------------
import {
  STATUS_ABORDAGEM_OFICIAIS,
  isContatoJaAbordado,
  isContatoConectadoOuAbordado,
  isEmAgendamento,
  STATUS_MENSAGEM_OU_ALEM,
} from "./situacao";
import { getTipoAtividadeContato, isTarefaSemAtividade, limiteVencidoAte } from "./atividades";
import {
  STATUS_TAREFA,
  ETAPAS_FUNIL,
  STATUS_NEGOCIO,
  STATUS_EMPRESA,
  FONTE_PRM_MINITAB,
} from "./constants";
import { ETAPAS_ENCERRADAS_OPORTUNIDADE, normalizarEtapaOportunidade } from "./oportunidades";
import { isNegocioAtivo } from "./negocios";
import { getMaxVerificacoesAceite } from "./verificacoesAceite";
import {
  isContatoAltaPrioridadeAtiva,
  isEmpresaAltaPrioridadeAtiva,
  isTarefaAltaPrioridadeAtiva,
} from "./altaPrioridade";

export type ValoresDistintosDashboard = {
  status_contato: string[];
  status_tarefa: string[];
  etapa_oportunidade: string[];
  status_negocio: string[];
  status_empresa: string[];
};

function uniao(...listas: readonly string[][]): string[] {
  return Array.from(new Set(listas.flat()));
}

/** Domínio real de status/etapa de cada entidade — régua oficial UNIÃO valores hoje no banco. */
function dominioContato(distintos: ValoresDistintosDashboard): string[] {
  return uniao(STATUS_ABORDAGEM_OFICIAIS as unknown as string[], distintos.status_contato);
}
function dominioTarefa(distintos: ValoresDistintosDashboard): string[] {
  return uniao(STATUS_TAREFA as unknown as string[], distintos.status_tarefa);
}
function dominioOportunidade(distintos: ValoresDistintosDashboard): string[] {
  return uniao(ETAPAS_FUNIL as unknown as string[], distintos.etapa_oportunidade);
}
function dominioNegocio(distintos: ValoresDistintosDashboard): string[] {
  return uniao(STATUS_NEGOCIO as unknown as string[], distintos.status_negocio);
}
function dominioEmpresa(distintos: ValoresDistintosDashboard): string[] {
  return uniao(STATUS_EMPRESA as unknown as string[], distintos.status_empresa);
}

export type ParametrosDashboardAgregado = {
  p_status_ja_abordado: string[];
  p_status_conectado_ou_abordado: string[];
  p_status_em_agendamento: string[];
  p_status_mensagem_ou_alem: string[];
  p_status_contato_nao_encerrado: string[];
  p_status_contato_com_atividade: string[];
  p_max_verificacoes_por_status: Record<string, number>;
  p_fonte_prm: string;
  p_etapas_oportunidade_fechadas: string[];
  p_etapas_oportunidade_atividade: string[];
  p_status_negocio_abertos: string[];
  p_status_negocio_atividade: string[];
  p_status_tarefa_nao_encerrado: string[];
  p_status_tarefa_com_atividade: string[];
  p_status_empresa_nao_encerrado: string[];
  p_hoje: string;
  /** limiteVencidoAte(p_hoje) (atividades.ts) — limite real de "vencido" que
   * respeita o calendário comercial (sábado/domingo pausam a cadência,
   * auditoria de 2026-08-30). A RPC nunca decide essa regra sozinha, só
   * filtra pelo limite que já vem pronto — mesmo princípio de todo outro
   * parâmetro status/etapa deste objeto. */
  p_vencido_ate: string;
};

/**
 * `etapasAtividadeOportunidade`/`statusNegocioEmAberto` (as réguas usadas por
 * getResumoAtividades para decidir quais oportunidades/negócios entram no
 * resumo de hoje/atrasadas) vivem em src/hooks/useAtividadesData.ts
 * (ETAPAS_REUNIAO/ETAPAS_PROPOSTA_NEGOCIACAO) e src/lib/crm/negocios.ts
 * (STATUS_NEGOCIO_EM_ABERTO) — passadas pelo chamador (index.tsx já as importa
 * hoje) para nunca duplicar a lista aqui.
 */
export function construirParametrosDashboardAgregado(
  distintos: ValoresDistintosDashboard,
  hoje: string,
  etapasAtividadeOportunidade: readonly string[],
  statusNegocioEmAberto: readonly string[],
): ParametrosDashboardAgregado {
  const domContato = dominioContato(distintos);
  const domTarefa = dominioTarefa(distintos);
  const domOportunidade = dominioOportunidade(distintos);
  const domNegocio = dominioNegocio(distintos);
  const domEmpresa = dominioEmpresa(distintos);

  return {
    p_status_ja_abordado: domContato.filter((s) => isContatoJaAbordado({ status: s })),
    p_status_conectado_ou_abordado: domContato.filter((s) => isContatoConectadoOuAbordado(s)),
    p_status_em_agendamento: domContato.filter((s) => isEmAgendamento(s)),
    p_status_mensagem_ou_alem: domContato.filter((s) =>
      (STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(s),
    ),
    p_status_contato_nao_encerrado: domContato.filter((s) =>
      isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: s }),
    ),
    p_status_contato_com_atividade: domContato.filter(
      (s) => getTipoAtividadeContato({ status: s } as never) !== null,
    ),
    p_max_verificacoes_por_status: Object.fromEntries(
      domContato.map((s) => [s, getMaxVerificacoesAceite(s)]),
    ),
    p_fonte_prm: FONTE_PRM_MINITAB,
    // Bug real corrigido (2026-08-27, auditoria sistêmica): comparava o
    // literal BRUTO contra ETAPAS_ENCERRADAS_OPORTUNIDADE (["Ganho","Perdido"]),
    // mas uma oportunidade real com a grafia legada "Perdida"/"Ganha"
    // (ETAPA_ALIASES, oportunidades.ts) não batia — a RPC contava essa
    // oportunidade como ABERTA no card "Oportunidades abertas" do Dashboard,
    // divergindo do drill-down (/oportunidades?view=abertas), que já usa
    // isOportunidadeAtiva (normalizado). normalizarEtapaOportunidade nunca
    // deixa uma grafia antiga escapar da classificação de fechada/aberta.
    p_etapas_oportunidade_fechadas: domOportunidade.filter((e) =>
      (ETAPAS_ENCERRADAS_OPORTUNIDADE as readonly string[]).includes(
        normalizarEtapaOportunidade(e),
      ),
    ),
    p_etapas_oportunidade_atividade: domOportunidade.filter((e) =>
      etapasAtividadeOportunidade.includes(e),
    ),
    p_status_negocio_abertos: domNegocio.filter((s) => isNegocioAtivo(s)),
    p_status_negocio_atividade: domNegocio.filter((s) => statusNegocioEmAberto.includes(s)),
    p_status_tarefa_nao_encerrado: domTarefa.filter((s) =>
      isTarefaAltaPrioridadeAtiva({ prioridade: "Alta", status: s }),
    ),
    p_status_tarefa_com_atividade: domTarefa.filter((s) => !isTarefaSemAtividade(s)),
    p_status_empresa_nao_encerrado: domEmpresa.filter((s) =>
      isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: s }),
    ),
    p_hoje: hoje,
    p_vencido_ate: limiteVencidoAte(hoje),
  };
}

export type KpisAgregadosDashboard = {
  total_empresas: number;
  total_contatos: number;
  oportunidades_abertas: number;
  negocios_ativos: number;
  mensagens_enviadas: number;
  contatos_em_agendamento: number;
  leads_prm: number;
  verificacoes_sem_aceite: number;
  /** NÃO usado pelos cards "Empresas sem abordagem/conexão/agendamento" do
   * Dashboard desde 2026-09-15 ("sem conexão") / 2026-09-16 ("sem abordagem"/
   * "sem agendamento", decisão de produto que também revisou "sem conexão").
   * A RPC contava `empresas_sem_abordagem`/`empresas_sem_agendamento` só pelo
   * literal de status ATUAL (nem reconhecia "Agendado"/"Em proposta"/"Ganho"
   * como posteriores a "Em agendamento") e `empresas_sem_conexao` também só
   * pelo status atual (sem sobreviver a uma regressão para "Perdido" — mesma
   * classe de bug de derivarModeloComercial). Os 3 cards agora usam
   * `empresasSemAbordagem`/`empresasSemConexao`/`empresasSemAgendamento`
   * (src/routes/index.tsx), que chamam `isEmpresaSemAbordagemAtual`/
   * `isEmpresaSemAgendamentoAtual`/`isEmpresaSemConexao` (situacao.ts) — as
   * duas primeiras são ESTADO ATUAL puro (nunca histórico); só "sem conexão"
   * ainda depende do histórico real (conexão é fato persistente, não só
   * estado atual — ver comentário na função). Estes 3 campos continuam sendo
   * devolvidos pela RPC (nenhuma migration foi feita nestas correções) mas
   * ficam sem consumidor real; removê-los da função exige migration/
   * autorização separada. */
  empresas_sem_abordagem: number;
  empresas_sem_conexao: number;
  empresas_sem_agendamento: number;
  empresas_nao_mapeadas: number;
  alta_prioridade_contatos: number;
  alta_prioridade_empresas: number;
  alta_prioridade_tarefas: number;
  atividades_hoje: number;
  atividades_atrasadas: number;
};
