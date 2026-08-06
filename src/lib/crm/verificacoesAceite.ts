// ---------------------------------------------------------------------------
// Regra "Verificações sem aceite" — conta somente quando o usuário confirma
// EXPLICITAMENTE "Ainda não aceitou" (nunca por reagendamento, correção de
// data, abertura de tela, edição, cancelamento, exclusão, mudança de
// responsável, clique duplo ou retry — nenhum desses caminhos deve chamar
// `registrarVerificacaoAceite`).
//
// Depende de `contatos.verificacoes_convite` (int, default 0) — coluna APLICADA
// no banco em 2026-07-15 (migration
// 20260715130000_verificacoes_aceite_convite.sql; VERIFICACOES_ACEITE_DISPONIVEL
// = true em schemaFlags.ts). O comentário anterior aqui dizia "AINDA NÃO
// aplicada" e estava desatualizado. Esta lógica continua pura — nenhuma função
// deste arquivo toca Supabase.
// ---------------------------------------------------------------------------

/**
 * Verificações de aceite antes de encerrar a cadência automática.
 *
 * Era 3 (1ª em +2 dias, 2ª e 3ª em +2 dias cada). Passou a 2 em 2026-08-04
 * (decisão aprovada): 1ª verificação 2 dias após o convite, 2ª SETE dias depois
 * da primeira, e NENHUMA terceira — a regra antiga gerava volume excessivo de
 * atividades atrasadas para convites que, na prática, não seriam aceitos.
 *
 * Consequência imediata e desejada (D10): contato que já estava em
 * `verificacoes_convite = 2` torna-se terminal na hora e sai das atividades
 * atrasadas — sem nenhuma escrita no banco, porque a régua é comparação `>=`.
 */
export const MAX_VERIFICACOES_ACEITE = 2;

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
  /** Nova contagem (0-2), nunca ultrapassa MAX_VERIFICACOES_ACEITE. */
  novaContagem: number;
  /** true enquanto ainda existir verificação seguinte (hoje só a 1ª) — o fluxo exige escolher a nova data antes de confirmar. */
  exigeNovaData: boolean;
  /** true ao atingir MAX_VERIFICACOES_ACEITE — o contato sai da lista/contagem normal de atrasadas. */
  moverParaCategoriaEspecial: boolean;
};

/**
 * Decide o efeito de UMA confirmação explícita de "Ainda não aceitou", a
 * partir da contagem atual. Idempotente por construção: chamar de novo já no
 * limite devolve o limite de novo (nunca incrementa além) — chamar duas vezes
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

/** true quando o contato pertence à categoria especial "Verificações sem aceite" — sai da lista/contagem normal de atrasadas, do badge, do Dashboard e de notificações normais. */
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

/**
 * Patch exato que uma confirmação de "Ainda não aceitou" envia ao Supabase.
 *
 * Estava embutido na mutation de useAtividadesData, onde só dava para verificar
 * lendo o código. Fora dali, o efeito da ação — quantas verificações, se a data
 * anda, se para de andar — passa a ser afirmável por teste, que é o único jeito
 * de revalidar essa regra sem escrever em contato real.
 *
 * `agoraISO` entra por parâmetro para o teste ser determinístico; a mutation
 * passa `new Date().toISOString()`.
 *
 * O que este patch NUNCA contém: `status`. Verificação de aceite não muda o
 * status do contato — quem estava em "Convite enviado" continua lá. Mexer no
 * status aqui misturaria duas decisões e faria a cadência pular etapa.
 */
export function montarPatchVerificacaoAceite(
  contagemAtual: number,
  proximaData: string | null,
  agoraISO: string,
): { resultado: ResultadoVerificacaoAceite; patch: Record<string, unknown> } {
  const resultado = registrarVerificacaoAceite(contagemAtual);
  const patch: Record<string, unknown> = {
    verificacoes_convite: resultado.novaContagem,
    verificacao_convite_em: agoraISO,
  };
  // Só enquanto houver verificação seguinte. Na última, empurrar a data
  // manteria o contato aparecendo como pendente para sempre, que é exatamente
  // o volume de atrasadas que a régua de 2 verificações veio eliminar.
  if (resultado.exigeNovaData && proximaData) {
    patch.proximo_followup = proximaData;
  }
  return { resultado, patch };
}
