// ---------------------------------------------------------------------------
// Regra "Verificações sem aceite" — conta somente quando o usuário confirma
// EXPLICITAMENTE que ainda não teve retorno (nunca por reagendamento, correção
// de data, abertura de tela, edição, cancelamento, exclusão, mudança de
// responsável, clique duplo ou retry — nenhum desses caminhos deve chamar
// `registrarVerificacaoAceite`).
//
// Depende de `contatos.verificacoes_convite` (int, default 0) — coluna APLICADA
// no banco em 2026-07-15 (migration
// 20260715130000_verificacoes_aceite_convite.sql; VERIFICACOES_ACEITE_DISPONIVEL
// = true em schemaFlags.ts). Esta lógica continua pura — nenhuma função deste
// arquivo toca Supabase.
//
// GENERALIZADA na reestruturação de ponta a ponta da régua comercial
// (2026-08-08) para também cobrir "Em agendamento"/"Apresentação enviada"
// (cadência 7+7 — ver DIAS_CADENCIA_AGENDAMENTO em atividades.ts), reusando a
// MESMA coluna/contador de "Convite enviado" (família convite) em vez de criar
// uma coluna nova.
//
// REGRA COMERCIAL DEFINITIVA da família CONVITE, redefinida em 2026-08-11
// (execução consolidada da frente de cadência de verificação de aceite —
// supersede a rodada de 2026-08-04, que tinha fixado 2 verificações iguais
// para as duas famílias):
//   Convite enviado → 1ª verificação → sem aceite: reagendar +2 dias
//                    → 2ª verificação → sem aceite: reagendar +7 dias
//                    → 3ª verificação → sem aceite: ENCERRA (nunca uma 4ª)
// A família AGENDAMENTO ("Em agendamento"/"Apresentação enviada", esta última
// legada desde 2026-08-11 — ver situacao.ts) NÃO faz parte desta redefinição
// (fora do escopo do pedido, que trata só de aceite de convite) — continua
// com o teto e o intervalo antigos: 2 verificações, sempre +7 dias. Por isso
// as duas famílias passam a ter TETOS DIFERENTES
// (MAX_VERIFICACOES_ACEITE_CONVITE=3, MAX_VERIFICACOES_ACEITE_AGENDAMENTO=2),
// ainda reaproveitando a MESMA coluna — seguro porque um contato só pertence
// a UM status por vez, e toda função abaixo decide o teto/intervalo a partir
// do status atual (nunca de um número fixo isolado).
// ---------------------------------------------------------------------------

import {
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  somarDias,
  hojeISO,
} from "./atividades";

/**
 * Família "cadência de agendamento" — mesmo intervalo (7 dias) em todo ciclo,
 * teto próprio (2), inalterada pela regra definitiva de 2026-08-11 (que trata
 * só da família convite). "Apresentação enviada" é legada (status oficial só
 * até 2026-08-11 — ver situacao.ts) mas continua elegível: um contato
 * existente nesse literal não pode perder a régua de verificação que já tinha.
 */
const FAMILIA_AGENDAMENTO = ["Em agendamento", "Apresentação enviada"];

/** Teto de verificações da família CONVITE ("Convite enviado"/"Não aceitou") — 3 desde 2026-08-11: 1ª +2 dias, 2ª +7 dias, 3ª encerra. */
export const MAX_VERIFICACOES_ACEITE_CONVITE = 3;

/** Teto da família AGENDAMENTO ("Em agendamento"/"Apresentação enviada") — 2, inalterado, sempre +7 dias por ciclo. */
export const MAX_VERIFICACOES_ACEITE_AGENDAMENTO = 2;

/** Teto de verificações aplicável ao status atual — nunca um número fixo isolado, sempre derivado da família do status. */
export function getMaxVerificacoesAceite(status: string): number {
  return FAMILIA_AGENDAMENTO.includes(status)
    ? MAX_VERIFICACOES_ACEITE_AGENDAMENTO
    : MAX_VERIFICACOES_ACEITE_CONVITE;
}

/**
 * Status em que faz sentido confirmar "ainda sem retorno" — duas famílias:
 * ACEITE DE CONVITE ("Convite enviado", "Não aceitou" legado) e CADÊNCIA DE
 * AGENDAMENTO ("Em agendamento", "Apresentação enviada" — legada desde
 * 2026-08-11). Os status de mensagem passiva ("Em nutrição" e os legados
 * fundidos nela) nunca contam verificação — não têm cadência automática para
 * encerrar.
 */
export const STATUS_ELEGIVEIS_VERIFICACAO_ACEITE = [
  "Convite enviado",
  "Não aceitou",
  "Em agendamento",
  "Apresentação enviada",
];

/** true quando o status atual do contato é elegível para a ação explícita "ainda sem retorno". */
export function podeRegistrarVerificacaoAceite(status: string): boolean {
  return STATUS_ELEGIVEIS_VERIFICACAO_ACEITE.includes(status);
}

/**
 * Rótulo da ação explícita de verificação, adaptado à família do status atual
 * — o texto do botão "Ainda não aceitou" nunca fez sentido para "Em
 * agendamento"/"Apresentação enviada" (não é sobre aceite de convite). `null`
 * quando o status não é elegível (mesmo universo de podeRegistrarVerificacaoAceite).
 */
export function getRotuloVerificacaoAceite(status: string): string | null {
  if (status === "Convite enviado" || status === "Não aceitou") return "Ainda não aceitou";
  if (status === "Em agendamento") return "Ainda sem confirmação";
  if (status === "Apresentação enviada") return "Ainda sem resposta";
  return null;
}

/**
 * Quantos dias a próxima verificação (se houver) fica no futuro, a partir de
 * QUANTAS já foram registradas — nunca do texto/status sozinho (a etapa real
 * é o contador persistido, não o rótulo). Família convite: 1ª sem aceite (
 * `contagemAtual` 0) reagenda +2 dias; 2ª sem aceite (`contagemAtual` 1)
 * reagenda +7 dias — a 3ª (`contagemAtual` 2 = MAX-1) não chama esta função
 * porque `registrarVerificacaoAceite` já devolve `exigeNovaData: false`
 * nesse ponto. Família agendamento: sempre +7, nos dois ciclos.
 */
export function getIntervaloProximaVerificacaoAceite(
  status: string,
  contagemAtual: number,
): number {
  if (FAMILIA_AGENDAMENTO.includes(status)) return DIAS_CADENCIA_AGENDAMENTO;
  return contagemAtual <= 0 ? DIAS_1A_VERIFICACAO_ACEITE : DIAS_2A_VERIFICACAO_ACEITE;
}

export type ResultadoVerificacaoAceite = {
  /** Nova contagem (0 até o teto da família — ver getMaxVerificacoesAceite), nunca ultrapassa o teto. */
  novaContagem: number;
  /** true enquanto ainda existir verificação seguinte — o fluxo exige escolher a nova data antes de confirmar. */
  exigeNovaData: boolean;
  /** true ao atingir o teto da família — o contato sai da lista/contagem normal de atrasadas. */
  moverParaCategoriaEspecial: boolean;
};

/**
 * Decide o efeito de UMA confirmação explícita de "Ainda não aceitou"/"Ainda
 * sem confirmação"/"Ainda sem resposta", a partir da contagem atual E do
 * status (decide o teto da família — ver getMaxVerificacoesAceite).
 * Idempotente por construção: chamar de novo já no limite devolve o limite de
 * novo (nunca incrementa além) — chamar duas vezes seguidas (clique duplo/
 * retry) só é seguro se quem chama também descartar a segunda chamada
 * enquanto a primeira está em voo (mesma disciplina de `state.busy`/
 * `isPending` já usada em todo o resto do CRM); esta função em si nunca lança
 * nem produz um valor inválido.
 */
export function registrarVerificacaoAceite(
  contagemAtual: number,
  status: string,
): ResultadoVerificacaoAceite {
  const max = getMaxVerificacoesAceite(status);
  const atual = Math.max(0, Math.min(Math.trunc(contagemAtual) || 0, max));
  if (atual >= max) {
    return { novaContagem: max, exigeNovaData: false, moverParaCategoriaEspecial: true };
  }
  const nova = atual + 1;
  return {
    novaContagem: nova,
    exigeNovaData: nova < max,
    moverParaCategoriaEspecial: nova >= max,
  };
}

/** true quando o contato pertence à categoria especial "Verificações sem aceite" — sai da lista/contagem normal de atrasadas, do badge, do Dashboard e de notificações normais. Depende do status (decide o teto da família), nunca só do número. */
export function estaNaCategoriaEspecialVerificacao(contagemAtual: number, status: string): boolean {
  return contagemAtual >= getMaxVerificacoesAceite(status);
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
 * Recebe `status` (não mais uma data já calculada) porque o intervalo da
 * PRÓXIMA verificação depende de QUANTAS já foram feitas, e isso só esta
 * função pode decidir corretamente — ver getIntervaloProximaVerificacaoAceite.
 * `agoraISO`/`hoje` entram por parâmetro para o teste ser determinístico; a
 * mutation passa `new Date().toISOString()`/o hojeISO() real.
 *
 * O que este patch NUNCA contém: `status`. Verificação de aceite não muda o
 * status do contato — quem estava em "Convite enviado" continua lá. Mexer no
 * status aqui misturaria duas decisões e faria a cadência pular etapa.
 */
export function montarPatchVerificacaoAceite(
  contagemAtual: number,
  status: string,
  agoraISO: string,
  hoje: string = hojeISO(),
): { resultado: ResultadoVerificacaoAceite; patch: Record<string, unknown> } {
  const resultado = registrarVerificacaoAceite(contagemAtual, status);
  const patch: Record<string, unknown> = {
    verificacoes_convite: resultado.novaContagem,
    verificacao_convite_em: agoraISO,
  };
  // Só enquanto houver verificação seguinte. Na última do teto da família,
  // empurrar a data manteria o contato aparecendo como pendente para sempre,
  // que é exatamente o volume de atrasadas que o teto existe para eliminar.
  if (resultado.exigeNovaData) {
    patch.proximo_followup = somarDias(
      hoje,
      getIntervaloProximaVerificacaoAceite(status, contagemAtual),
    );
  }
  return { resultado, patch };
}

/**
 * Rótulo completo do botão de verificação — família + prazo real da PRÓXIMA
 * verificação, ou o encerramento quando esta é a última (nunca "+2"/"+7" na
 * última: ver Seção 9 da tarefa de 2026-08-11 — a última nunca promete um
 * prazo que não existe). Único texto que a UI deve exibir para esta ação —
 * nunca montar "Ainda não aceitou" e o prazo em lugares separados.
 */
export function getRotuloVerificacaoAceiteComPrazo(status: string, contagemAtual: number): string {
  const base = getRotuloVerificacaoAceite(status) ?? "Ainda sem retorno";
  const resultado = registrarVerificacaoAceite(contagemAtual, status);
  if (resultado.exigeNovaData) {
    const dias = getIntervaloProximaVerificacaoAceite(status, contagemAtual);
    return `${base} — reagendar +${dias} dias`;
  }
  return `${base} — última verificação, encerra a cadência`;
}
