// ---------------------------------------------------------------------------
// Regra "3 verificações sem aceite" — conta somente quando o usuário confirma
// EXPLICITAMENTE "Ainda não aceitou" (nunca por reagendamento, correção de
// data, abertura de tela, edição, cancelamento, exclusão, mudança de
// responsável, clique duplo ou retry — nenhum desses caminhos deve chamar
// `registrarVerificacaoAceite`).
//
// Depende de `contatos.verificacoes_convite` (int, default 0) — coluna AINDA
// NÃO aplicada no banco (ver
// supabase/migrations/20260715130000_verificacoes_aceite_convite.sql e
// VERIFICACOES_ACEITE_DISPONIVEL em schemaFlags.ts). Esta lógica é pura e
// funciona hoje só sobre valores em memória — nenhuma função aqui toca
// Supabase.
// ---------------------------------------------------------------------------

export const MAX_VERIFICACOES_ACEITE = 3;

/**
 * Status em que faz sentido confirmar "Ainda não aceitou" — só os dois
 * relacionados a ACEITE DE CONVITE (mesmos dois cobertos hoje pelo rótulo
 * "Ainda não aceitou — reagendar +2 dias" de getRotuloReagendarCadencia,
 * atividades.ts). Os status de mensagem (1º/2º MENSAGEM ENVIADA) nunca
 * contam verificação — são sobre resposta a mensagem, não aceite de convite;
 * continuam só com o reagendamento simples existente (nunca conta).
 */
export const STATUS_ELEGIVEIS_VERIFICACAO_ACEITE = ["Convite enviado", "Não aceitou"];

/** true quando o status atual do contato é elegível para a ação explícita "Ainda não aceitou". */
export function podeRegistrarVerificacaoAceite(status: string): boolean {
  return STATUS_ELEGIVEIS_VERIFICACAO_ACEITE.includes(status);
}

export type ResultadoVerificacaoAceite = {
  /** Nova contagem (0-3), nunca ultrapassa MAX_VERIFICACOES_ACEITE. */
  novaContagem: number;
  /** true nas verificações 1 e 2 — o fluxo normal exige escolher uma nova data antes de confirmar. */
  exigeNovaData: boolean;
  /** true a partir da 3ª verificação — o contato deve sair da lista/contagem normal de atrasadas. */
  moverParaCategoriaEspecial: boolean;
};

/**
 * Decide o efeito de UMA confirmação explícita de "Ainda não aceitou", a
 * partir da contagem atual. Idempotente por construção: chamar de novo já em
 * 3 devolve 3 de novo (nunca incrementa além do limite) — chamar duas vezes
 * seguidas (clique duplo/retry) só é seguro se quem chama também descartar a
 * segunda chamada enquanto a primeira está em voo (mesma disciplina de
 * `state.busy`/`isPending` já usada em todo o resto do CRM); esta função em
 * si nunca lança nem produz um valor inválido.
 */
export function registrarVerificacaoAceite(contagemAtual: number): ResultadoVerificacaoAceite {
  const atual = Math.max(0, Math.min(Math.trunc(contagemAtual) || 0, MAX_VERIFICACOES_ACEITE));
  if (atual >= MAX_VERIFICACOES_ACEITE) {
    return { novaContagem: MAX_VERIFICACOES_ACEITE, exigeNovaData: false, moverParaCategoriaEspecial: true };
  }
  const nova = atual + 1;
  return {
    novaContagem: nova,
    exigeNovaData: nova < MAX_VERIFICACOES_ACEITE,
    moverParaCategoriaEspecial: nova >= MAX_VERIFICACOES_ACEITE,
  };
}

/** true quando o contato pertence à categoria especial "3 verificações sem aceite" — sai da lista/contagem normal de atrasadas, do badge, do Dashboard e de notificações normais. */
export function estaNaCategoriaEspecialVerificacao(contagemAtual: number): boolean {
  return contagemAtual >= MAX_VERIFICACOES_ACEITE;
}

/**
 * Reativa o acompanhamento normal — usado tanto por "Convite aceito" (o
 * contato respondeu, sai da categoria especial preservando o histórico de
 * transições de status já registrado) quanto por "Reativar acompanhamento"
 * (decisão manual de voltar a tentar do zero). Sempre volta a contagem a 0 —
 * nunca decrementa parcialmente.
 */
export function reiniciarVerificacaoAceite(): number {
  return 0;
}
