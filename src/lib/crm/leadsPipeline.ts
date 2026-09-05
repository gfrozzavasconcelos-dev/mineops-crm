// ---------------------------------------------------------------------------
// Regras puras da tela /leads (Pipeline de prospecção) — arquitetura
// server-side (auditoria de 2026-08-28, fechamento). Fonte única para:
// (1) quais critérios de ordenação são GENUINAMENTE globais e como; (2) como
// traduzir cada categoria de "Atenção necessária" num FILTRO (não numa lista
// de ids) que o servidor pode aplicar — nunca um cálculo sobre a população
// inteira baixada para o navegador.
//
// Nenhuma etapa/regra nova é inventada: reaproveita STATUS_ABORDAGEM_OFICIAIS
// (situacao.ts), PRIORIDADE_CONTATO (constants.ts) e as réguas já
// centralizadas em verificacoesAceite.ts/atividades.ts (getTipoAtividadeContato,
// contatoEhVerificacaoAceite, getMaxVerificacoesAceite, getIntervaloFollowupPreset)
// — mesmo princípio já usado por src/lib/crm/dashboardAgregacao.ts: a
// CLASSIFICAÇÃO comercial é sempre decidida por essas funções reais contra o
// domínio (pequeno, estático) de status oficiais, nunca reimplementada em SQL
// nem recalculada linha a linha sobre a base inteira.
// ---------------------------------------------------------------------------
import {
  contatoTemFollowupComercialVencido,
  contatoTemVerificacaoAceiteVencida,
  contatoEhVerificacaoAceite,
  getMaxVerificacoesAceite,
  type ContatoParaVerificacao,
} from "./verificacoesAceite";
import {
  contatoAtivoSemProximaAcao,
  getTipoAtividadeContato,
  getIntervaloFollowupPreset,
  type ContatoParaAtividade,
} from "./atividades";

/**
 * Critérios de ordenação do board — SOMENTE os que têm ordenação
 * genuinamente GLOBAL sem exigir migration/schema novo (auditoria de
 * 2026-08-28, fechamento). Removidos desta rodada por exigirem
 * arquitetura adicional (ver ARQUITETURA_ORDENACOES_REMOVIDAS abaixo):
 * Prioridade (migrada para paginação por bucket — ver
 * useLeadsPipeline.ts — continua sendo GLOBAL, só não usa mais
 * `compararLeadsPorOrdenacao`), Empresa, Mais tempo parado, Interação mais
 * recente, Data de entrada na etapa.
 */
export const ORDENACOES_LEADS = ["prioridade", "cargo", "prazo"] as const;
export type OrdenacaoLeads = (typeof ORDENACOES_LEADS)[number];

export const LABEL_ORDENACAO_LEADS: Record<OrdenacaoLeads, string> = {
  prioridade: "Prioridade",
  cargo: "Cargo",
  // Renomeado de "Próxima ação" (auditoria de 2026-08-28): o campo ordenado
  // é `proximo_followup` (uma DATA real, persistida, ordenável no servidor)
  // — não a frase de `getProximaAcaoContato` exibida no card (derivada do
  // STATUS, sem relação com essa data). Rotular como "Próxima ação" faria
  // parecer que a ordenação segue o texto do card; o nome precisa descrever
  // o que de fato é ordenado (instrução explícita da tarefa: "garantir
  // semântica real").
  prazo: "Prazo mais próximo",
};

/**
 * Motivo de cada critério removido nesta rodada (auditoria de 2026-08-28) —
 * só existe para o relatório/teste de regressão citarem a razão real, nunca
 * reintroduzido como "versão aproximada" ou com aviso de disclosure (a
 * tarefa proíbe explicitamente as duas coisas).
 */
export const MOTIVO_ORDENACAO_REMOVIDA: Record<string, string> = {
  empresa:
    "Ordenar globalmente pelo nome da empresa exige `empresas!inner(nome)` no PostgREST para afetar a ordem do registro pai — isso EXCLUIRIA todo contato sem empresa vinculada (categoria escondida). Uma alternativa correta exigiria coluna denormalizada ou view/RPC nova (migration) — fora de escopo sem autorização.",
  "tempo-parado":
    "Depende de `historico_transicoes_status` por contato — ordenar a etapa inteira (até milhares de linhas) exigiria uma coluna materializada ou RPC nova (migration) — fora de escopo sem autorização.",
  "interacao-recente":
    "Depende de `interacoes` por contato — mesmo motivo de 'tempo-parado': RPC/coluna materializada nova, fora de escopo sem autorização.",
  "entrada-etapa":
    "Mesmo motivo de 'tempo-parado' — depende de `historico_transicoes_status` por contato.",
};

/** Campo real e ordenável no servidor, para `.order()` direto — critérios sem
 * entrada aqui usam paginação por bucket (ver PRIORIDADE_BUCKETS/
 * useLeadsPipeline.ts), nunca fetch da etapa inteira. */
export const CAMPO_SERVIDOR_POR_ORDENACAO: Partial<
  Record<OrdenacaoLeads, { coluna: string; ascending: boolean; nullsFirst?: boolean }>
> = {
  cargo: { coluna: "cargo", ascending: true, nullsFirst: false },
  prazo: { coluna: "proximo_followup", ascending: true, nullsFirst: false },
};

// ---------------------------------------------------------------------------
// ATENÇÃO NECESSÁRIA — cada categoria vira um FILTRO por status (nunca uma
// lista de ids computada sobre a população inteira baixada). Para cada um
// dos 9 status oficiais, `filtroCategoriaAtencaoParaStatus` decide (a)
// `null` se a categoria não se aplica a esse status (a coluna correspondente
// fica vazia quando a categoria estiver selecionada) ou (b) o filtro real —
// "vencido" (data-limite + teto de verificações, os únicos dois campos que
// entram numa comparação de linha) ou "sem-proxima-acao" (proximo_followup
// IS NULL). useLeadsPipeline.ts aplica isso como `.lte()`/`.is()`/`.lt()`
// reais — a RPC/filtro nunca decide sozinha o que conta, só filtra pelo
// resultado desta classificação (mesmo princípio de dashboardAgregacao.ts).
// ---------------------------------------------------------------------------

export const CATEGORIAS_ATENCAO_LEADS = [
  "followup-atrasado",
  "aguardando-aceite",
  "agendamento-sem-proxima-acao",
] as const;
export type CategoriaAtencaoLeads = (typeof CATEGORIAS_ATENCAO_LEADS)[number];

export const LABEL_CATEGORIA_ATENCAO_LEADS: Record<CategoriaAtencaoLeads, string> = {
  "followup-atrasado": "follow-up(s) atrasado(s)",
  "aguardando-aceite": "aguardando aceite além do previsto",
  "agendamento-sem-proxima-acao": "agendamento(s) sem próxima ação",
};

export type FiltroCategoriaAtencaoStatus =
  { tipo: "vencido"; ate: string; teto: number } | { tipo: "sem-proxima-acao" };

/**
 * Traduz UMA categoria de Atenção necessária, para UM status oficial, no
 * filtro real que o servidor deve aplicar — `null` quando a categoria nunca
 * se aplica a esse status (nenhum contato desse status jamais entraria nela,
 * pela regra real). `ate` já vem de `getIntervaloFollowupPreset("vencido",
 * hoje)` — a MESMA régua de data-limite (dia útil anterior, pula fim de
 * semana) já usada pelo cabeçalho acionável de /contatos, nunca uma segunda
 * conta de dias úteis reimplementada aqui. `teto` vem de
 * `getMaxVerificacoesAceite(status)` — o teto real por status, nunca um
 * número fixo (pode divergir entre famílias no futuro).
 */
export function filtroCategoriaAtencaoParaStatus(
  categoria: CategoriaAtencaoLeads,
  status: string,
  hoje: string,
): FiltroCategoriaAtencaoStatus | null {
  const contatoStatus: ContatoParaAtividade = { status };
  switch (categoria) {
    case "agendamento-sem-proxima-acao":
      // Restrito a "Em agendamento" (não a família toda) — mesma régua de
      // contatoAtivoSemProximaAcao, que para este status reduz a
      // `!proximo_followup` (isContatoIniciado e getTipoAtividadeContato já
      // são ambos verdadeiros/não-nulos para "Em agendamento" sempre).
      return status === "Em agendamento" && contatoAtivoSemProximaAcao(contatoStatus)
        ? { tipo: "sem-proxima-acao" }
        : null;
    case "aguardando-aceite":
      // contatoEhVerificacaoAceite depende só do status — entre os 9 status
      // oficiais, hoje só "Convite enviado" bate (getTipoAtividadeContato
      // retorna "verificar_aceite" só para "Convite enviado"/"Não aceitou",
      // e "Não aceitou" não é oficial).
      if (!contatoEhVerificacaoAceite(contatoStatus)) return null;
      return {
        tipo: "vencido",
        ate: getIntervaloFollowupPreset("vencido", hoje).ate as string,
        teto: getMaxVerificacoesAceite(status),
      };
    case "followup-atrasado": {
      // Comercial (pós-conexão) — mesma exclusão mútua de verificacoesAceite.ts:
      // tem tipo de atividade pendente E não é verificação de aceite.
      const temAtividade = getTipoAtividadeContato(contatoStatus) !== null;
      if (!temAtividade || contatoEhVerificacaoAceite(contatoStatus)) return null;
      return {
        tipo: "vencido",
        ate: getIntervaloFollowupPreset("vencido", hoje).ate as string,
        teto: getMaxVerificacoesAceite(status),
      };
    }
  }
}

// ---------------------------------------------------------------------------
// ORÁCULO DE TESTE — nunca chamado por código de produção (a resposta real
// vem de contagens server-side, não de iterar contatos em memória). Mantido
// só para os testes provarem, contato-a-contato num fixture sintético, que
// `filtroCategoriaAtencaoParaStatus` (o que vira filtro SQL) concorda 100%
// com a régua canônica por linha (contatoTemFollowupComercialVencido/
// contatoTemVerificacaoAceiteVencida/contatoAtivoSemProximaAcao) — nunca as
// duas implementações divergindo silenciosamente. Ver
// leadsPipeline.test.ts.
// ---------------------------------------------------------------------------
export type ContatoParaAtencaoLeads = ContatoParaVerificacao & { id: string };

export function contatoPertenceCategoriaAtencao(
  contato: ContatoParaAtencaoLeads,
  categoria: CategoriaAtencaoLeads,
): boolean {
  switch (categoria) {
    case "followup-atrasado":
      return contatoTemFollowupComercialVencido(contato);
    case "aguardando-aceite":
      return contatoTemVerificacaoAceiteVencida(contato);
    case "agendamento-sem-proxima-acao":
      return contato.status === "Em agendamento" && contatoAtivoSemProximaAcao(contato);
  }
}
