// ---------------------------------------------------------------------------
// MODELO COMERCIAL — separação entre conexão, comunicação, abordagem e situação.
//
// Responde, por contato: o convite foi enviado? aceitou? quando? recebeu
// apresentação? quem enviou? quando? recebeu follow-up? foi abordado
// comercialmente? quem? quando? respondeu? qual a última interação? qual a
// situação comercial? qual a próxima ação, prazo e responsável?
//
// SEM NENHUMA ALTERAÇÃO NO SUPABASE. Tudo aqui é derivado de estruturas que já
// existem no banco de produção:
//   - `interacoes` (tipo, data, canal, responsavel_id, resultado, resumo,
//     proxima_acao, proximo_followup) — o LOG DE EVENTOS, fonte de verdade;
//   - `contatos.status` — régua legada, usada como FALLBACK quando não há
//     evento registrado;
//   - `contatos.proximo_followup` / `responsavel_id` — prazo e dono atuais.
//
// HIERARQUIA DE CONFIANÇA (nunca inverter):
//   1. evento semântico em `interacoes` (afirma o que aconteceu)  -> "evento"
//   2. status legado                                             -> "status"
//   3. nada                                                      -> "ausente"
//
// A origem viaja junto com cada resposta. Uma tela nunca deve exibir um dado
// derivado do status legado com a mesma confiança de um evento registrado — e
// nunca deve inventar data ou responsável que não existam.
// ---------------------------------------------------------------------------

import {
  TIPOS_EVENTO_COMERCIAL,
  LABEL_EVENTO_COMERCIAL,
  TIPOS_INTERACAO_OFICIAIS,
  type TipoEventoComercial,
} from "./constants";
import { estaNaCategoriaEspecialVerificacao } from "./verificacoesAceite";
import { isEventoExecucaoCadencia, rotuloEventoExecucaoCadencia } from "./execucaoCadencia";
import {
  isPropostaComercialObjetiva,
  isContatoJaAbordado,
  situacaoComercialPorStatus,
  type SituacaoComercial,
} from "./situacao";

/** Uma linha de `interacoes` — só os campos que o modelo usa. */
export type InteracaoModelo = {
  id?: string;
  tipo: string | null;
  data: string;
  canal?: string | null;
  responsavel_id?: string | null;
  resultado?: string | null;
  resumo?: string | null;
  proxima_acao?: string | null;
  proximo_followup?: string | null;
};

export type ContatoModelo = {
  status: string;
  responsavel_id?: string | null;
  proximo_followup?: string | null;
  verificacoes_convite?: number | null;
  verificacao_convite_em?: string | null;
};

/**
 * Uma linha de `historico_transicoes_status` — só os campos que o modelo usa.
 * NUNCA confundido com `InteracaoModelo`: uma transição de status é o registro
 * de QUE O STATUS MUDOU (para X, numa data), nunca uma atividade comercial
 * tipada (canal/tipo/resumo) — os dois alimentam marcos diferentes por
 * design, mesmo quando ambos acabam preenchendo o mesmo campo `em`/`origem`
 * (ver `origem: "transicao"` abaixo).
 */
export type TransicaoStatusModelo = {
  status_novo: string;
  data_transicao: string;
  responsavel_id?: string | null;
};

/**
 * De onde a conclusão veio — determina quanta confiança a UI pode passar.
 * "transicao" (2026-08-27, fecha o gap "Em nutrição → Perdido → Sem
 * abordagem" para os demais marcos além de `abordado`): o status ATUAL não
 * comprova o marco (ex.: contato hoje "Perdido"), mas uma linha real de
 * `historico_transicoes_status` mostra que o contato JÁ PASSOU por um status
 * que comprova — tem data real (`data_transicao`) e às vezes responsável,
 * mas NUNCA canal/tipo/resumo (não é uma interação tipada). Mais confiável
 * que "status" (que não tem nem data), menos específico que "evento" (que
 * tem toda a riqueza de uma interação real).
 */
export type OrigemConclusao = "evento" | "transicao" | "status" | "ausente";

export type MarcoComercial = {
  ocorreu: boolean;
  /** null quando não há fonte confiável — NUNCA uma data inventada. */
  em: string | null;
  /** null quando não há fonte confiável — NUNCA um responsável inventado. */
  responsavelId: string | null;
  canal: string | null;
  origem: OrigemConclusao;
};

export type EstadoConexao =
  "nao_convidado" | "convite_enviado" | "conectado" | "nao_aceitou" | "sem_aceite_encerrado";

export type ModeloComercialContato = {
  conexao: {
    estado: EstadoConexao;
    convite: MarcoComercial;
    aceite: MarcoComercial;
    verificacoes: number;
    verificacaoEm: string | null;
    origem: OrigemConclusao;
  };
  apresentacao: MarcoComercial;
  followUpApresentacao: MarcoComercial;
  /** PORTFÓLIO — quatro fatos independentes, nunca um status único. */
  portfolio: {
    solicitado: MarcoComercial;
    enviado: MarcoComercial;
    followUp: MarcoComercial;
    retorno: MarcoComercial;
    /** Solicitado e ainda NÃO enviado — pendência que exige ação. */
    pendente: boolean;
    /** Enviado e ainda sem retorno — aguardando resposta ao portfólio. */
    aguardandoRetorno: boolean;
  };
  abordagem: MarcoComercial;
  followUpAbordagem: MarcoComercial;
  resposta: MarcoComercial;
  /**
   * Binário canônico (reestruturação de status/abordagem/cadência): existe
   * evidência de comunicação ativa enviada pela EC — apresentação, abordagem
   * direta, follow-up, e-mail, ligação, ou status que comprove. Não existe
   * mais uma terceira categoria "indeterminada": sem evidência é `false`.
   */
  abordado: boolean;
  situacao: SituacaoComercial;
  // Nunca "transicao": situação/situacaoLegada só decidem entre evidência de
  // EVENTO (interação real) e o status atual — histórico de transição é
  // usado nos marcos individuais (ver "transicao" em OrigemConclusao), não
  // nesta derivação legada.
  situacaoOrigem: Exclude<OrigemConclusao, "transicao">;
  ultimaInteracao: { tipo: string | null; em: string; origem: OrigemConclusao } | null;
  proximaAcao: { descricao: string | null; prazo: string | null; responsavelId: string | null };
};

const MARCO_AUSENTE: MarcoComercial = {
  ocorreu: false,
  em: null,
  responsavelId: null,
  canal: null,
  origem: "ausente",
};

function normalizar(texto: string | null | undefined): string {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * ALIASES DE LEITURA de `interacoes.tipo`.
 *
 * O canônico é `snake_case` (ver TIPOS_EVENTO_COMERCIAL). Aqui entram todas as
 * grafias que podem já existir no banco ou vir de outra origem:
 *  - o rótulo humano de cada evento ("Mensagem de apresentação enviada");
 *  - a grafia usada na primeira versão deste modelo, antes do canônico virar
 *    snake_case — dado gravado nesse formato continua sendo entendido;
 *  - variações com/sem hífen e com/sem acento.
 *
 * NADA É REESCRITO no banco: a normalização acontece na LEITURA. Interações
 * antigas continuam como estão (restrição de produção).
 */
export const ALIASES_EVENTO: Record<TipoEventoComercial, string[]> = {
  convite_enviado: ["convite enviado", "conviteenviado", "convite"],
  conexao_aceita: ["conexão aceita", "conexao aceita", "convite aceito", "conexao-aceita"],
  apresentacao_enviada: [
    "mensagem de apresentação enviada",
    "mensagem de apresentacao enviada",
    "apresentação enviada",
    "apresentacao enviada",
    "apresentacao-enviada",
  ],
  follow_up_apresentacao_enviado: [
    "follow-up da apresentação enviado",
    "follow up da apresentacao enviado",
    "followup apresentacao",
    "follow-up-apresentacao",
  ],
  abordagem_comercial_enviada: [
    "abordagem comercial enviada",
    "abordagem comercial direta enviada",
    "abordagem-comercial",
    "abordagem comercial",
  ],
  follow_up_abordagem_enviado: [
    "follow-up da abordagem enviado",
    "follow up da abordagem enviado",
    "followup abordagem",
    "follow-up-abordagem",
  ],
  resposta_recebida: ["resposta recebida", "respondeu", "resposta"],
  portfolio_solicitado: [
    "portfólio solicitado",
    "portfolio solicitado",
    "pediu portfólio",
    "pediu portfolio",
    "solicitou portfólio",
    "solicitou portfolio",
  ],
  portfolio_enviado: [
    "portfólio enviado",
    "portfolio enviado",
    "envio de portfólio",
    "envio de portfolio",
  ],
  follow_up_portfolio_enviado: [
    "follow-up do portfólio enviado",
    "follow up do portfolio enviado",
    "followup portfolio",
    "follow-up-portfolio",
  ],
  retorno_portfolio_recebido: [
    "retorno do portfólio recebido",
    "retorno do portfolio recebido",
    "retorno portfolio",
    "resposta ao portfólio",
    "resposta ao portfolio",
  ],
  material_enviado: ["material enviado", "envio de apresentação", "envio de apresentacao"],
  email_enviado: ["e-mail enviado", "email enviado"],
  ligacao_realizada: ["ligação realizada", "ligacao realizada", "ligação", "ligacao"],
  reuniao_agendada: ["reunião agendada", "reuniao agendada"],
  reuniao_realizada: ["reunião realizada", "reuniao realizada", "reunião", "reuniao"],
};

const MAPA_EVENTOS = new Map<string, TipoEventoComercial>();
for (const canonico of TIPOS_EVENTO_COMERCIAL) {
  MAPA_EVENTOS.set(normalizar(canonico), canonico);
  MAPA_EVENTOS.set(normalizar(LABEL_EVENTO_COMERCIAL[canonico]), canonico);
  for (const alias of ALIASES_EVENTO[canonico]) MAPA_EVENTOS.set(normalizar(alias), canonico);
}

/**
 * Reconhece o tipo de uma interação como evento do modelo, aceitando canônico,
 * rótulo humano e aliases. `null` quando é um tipo genérico/legado que não
 * afirma nada sobre o modelo comercial.
 */
export function reconhecerEventoComercial(
  tipo: string | null | undefined,
): TipoEventoComercial | null {
  return MAPA_EVENTOS.get(normalizar(tipo)) ?? null;
}

/**
 * Valor a GRAVAR em `interacoes.tipo` a partir de qualquer grafia de entrada.
 * Devolve o canônico quando reconhece o evento; senão devolve o texto original
 * limpo (registro livre continua permitido, nunca é descartado).
 */
export function canonizarTipoInteracao(tipo: string | null | undefined): string {
  const evento = reconhecerEventoComercial(tipo);
  if (evento) return evento;
  return String(tipo ?? "").trim();
}

/** Rótulo para exibir qualquer `interacoes.tipo`, canônico, alias ou legado. */
export function rotuloTipoInteracao(tipo: string | null | undefined): string {
  const evento = reconhecerEventoComercial(tipo);
  if (evento) return LABEL_EVENTO_COMERCIAL[evento];
  // Eventos técnicos de execução de cadência (execucaoCadencia.ts) nunca são
  // marco comercial (reconhecerEventoComercial não os reconhece, de
  // propósito), mas continuam visíveis no histórico bruto do contato — sem
  // isto, cairiam no fallback abaixo (o slug cru, ilegível para o operador).
  const rotuloTecnico = rotuloEventoExecucaoCadencia(tipo);
  if (rotuloTecnico) return rotuloTecnico;
  const texto = String(tipo ?? "").trim();
  return texto || "—";
}

/**
 * Igual a `getOpcoesStatusComLegado` (situacao.ts), para o Tipo de interação:
 * evita Select em branco ao EDITAR um registro cujo `tipo` não está na lista
 * oficial nova de 12 valores (reformulação de 2026-08-13) — grafia legada
 * ("Mensagem LinkedIn", "portfolio_enviado" etc.) continua existindo no
 * histórico e precisa aparecer com rótulo legível, nunca em branco.
 */
export function getOpcoesTipoInteracaoComLegado(
  valorAtual: string | null | undefined,
): { value: string; label: string }[] {
  if (!valorAtual || TIPOS_INTERACAO_OFICIAIS.some((o) => o.value === valorAtual)) {
    return TIPOS_INTERACAO_OFICIAIS;
  }
  return [
    ...TIPOS_INTERACAO_OFICIAIS,
    { value: valorAtual, label: rotuloTipoInteracao(valorAtual) },
  ];
}

/**
 * Tipos genéricos/legados que indicam ALGUMA comunicação sem dizer o teor.
 * Nunca viram especificamente apresentação nem abordagem direta (os marcos
 * ricos ficam MARCO_AUSENTE) — mas contam para o binário `abordado`
 * (isComunicacaoAtivaEnviada): "não sei qual foi a mensagem" ainda é
 * evidência objetiva de que uma mensagem foi enviada pela EC.
 */
export const TIPOS_COMUNICACAO_AMBIGUA = new Set(
  ["Mensagem LinkedIn", "E-mail", "Ligação", "Follow-up", "Outro", "Contato de relacionamento"].map(
    normalizar,
  ),
);

/** Tipos genéricos que só podem ter acontecido depois de uma abordagem comercial. */
export const TIPOS_POS_ABORDAGEM = new Set(
  ["Reunião", "Demonstração", "Proposta", "Negociação"].map(normalizar),
);

function maisRecente(a: InteracaoModelo | null, b: InteracaoModelo): InteracaoModelo {
  if (!a) return b;
  return b.data > a.data ? b : a;
}

function marcoDeInteracao(i: InteracaoModelo): MarcoComercial {
  return {
    ocorreu: true,
    em: i.data || null,
    responsavelId: i.responsavel_id ?? null,
    canal: i.canal ?? null,
    origem: "evento",
  };
}

/**
 * Marco derivado do STATUS legado: afirma que o fato ocorreu, mas sem data nem
 * responsável — porque o status não guarda nenhum dos dois. Preencher com
 * `updated_at` ou com "hoje" seria inventar informação.
 */
function marcoDeStatus(): MarcoComercial {
  return { ocorreu: true, em: null, responsavelId: null, canal: null, origem: "status" };
}

/**
 * Marco derivado de uma linha real de `historico_transicoes_status` — tem
 * data verdadeira (nunca inventada) e responsável quando a transição
 * registrou um. Nunca canal (transição de status não é interação tipada).
 */
function marcoDeTransicao(t: TransicaoStatusModelo): MarcoComercial {
  return {
    ocorreu: true,
    em: t.data_transicao,
    responsavelId: t.responsavel_id ?? null,
    canal: null,
    origem: "transicao",
  };
}

/**
 * "Já alcançou este status alguma vez?" — a partir do HISTÓRICO real de
 * transições, nunca do status atual isolado (achado real, 2026-08-27: o
 * status atual pode ter regredido para um terminal como "Perdido" que não
 * prova nada por si só, apagando evidência de uma etapa realmente alcançada
 * antes — a mesma classe do bug "Em nutrição → Perdido → Sem abordagem").
 * Devolve a transição MAIS ANTIGA que bate o predicado (primeira vez que
 * alcançou), nunca a mais recente — "quando entrou" é a pergunta de negócio
 * real (ver Parte B). `null` quando o histórico não prova nada — AUSÊNCIA de
 * histórico nunca vira prova de que "nunca ocorreu" (o chamador ainda cai no
 * fallback de status/ausente, nunca conclui um `false` só por isto).
 */
function statusJaAlcancadoViaHistorico(
  predicado: (status: string) => boolean,
  historico: readonly TransicaoStatusModelo[],
): TransicaoStatusModelo | null {
  let maisAntiga: TransicaoStatusModelo | null = null;
  for (const t of historico) {
    if (!predicado(t.status_novo)) continue;
    if (!maisAntiga || t.data_transicao < maisAntiga.data_transicao) maisAntiga = t;
  }
  return maisAntiga;
}

/**
 * Status legados que implicam apresentação já enviada. "1º/2º MENSAGEM
 * ENVIADA" são os dois status extintos (fundidos em "Abordado") — mantidos
 * aqui só para o dado LEGADO real continuar mostrando o marco de apresentação
 * que ele sempre significou. "Abordado" (o status novo, sem essa história) não
 * entra: passa a ser genérico, sem assumir que a mensagem enviada foi
 * necessariamente uma apresentação — quem quer marcar apresentação usa o
 * status "Apresentação enviada" ou a interação canônica correspondente.
 */
export const STATUS_COM_APRESENTACAO = new Set([
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Apresentação enviada",
]);

/**
 * Status que implicam conexão aceita (não só convite enviado). Todo status
 * oficial a partir de "Conectado" na régua nova (reestruturação de ponta a
 * ponta, 2026-08-08) implica conexão — os dois caminhos comerciais (nutrição/
 * agendamento) só existem depois de conectar.
 */
export const STATUS_COM_CONEXAO = new Set([
  "Conectado",
  "Em nutrição",
  "Apresentação enviada",
  "Em agendamento",
  "Agendado",
  "Em proposta",
  "Ganho",
  // Legado.
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
]);

/**
 * Deriva o quadro comercial completo de um contato.
 *
 * `interacoes` pode vir vazio — nesse caso tudo é derivado do status legado, com
 * `origem: "status"`, e nenhuma data ou responsável é inventado.
 *
 * `historicoStatus` (opcional, 2026-08-27) — linhas de
 * `historico_transicoes_status` do MESMO contato, em qualquer ordem. Nunca
 * obrigatório (retrocompatível: quem não passar, mantém o comportamento
 * anterior) — só usado como ÚLTIMO recurso, depois de interação real e do
 * status atual, para marcos que o status atual sozinho não consegue provar
 * (ex.: contato hoje "Perdido", mas o histórico mostra que passou por "Em
 * nutrição" antes). Fecha a classe de bug "estado atual apaga fato
 * histórico" para além do binário `abordado` (já coberto por
 * `isContatoJaAbordado`).
 */
export function derivarModeloComercial(
  contato: ContatoModelo,
  interacoes: InteracaoModelo[] = [],
  historicoStatus: readonly TransicaoStatusModelo[] = [],
): ModeloComercialContato {
  const status = contato.status;
  // Eventos técnicos de execução de cadência (verificacao_aceite_executada/
  // followup_reagendado — execucaoCadencia.ts) NUNCA entram aqui: não são
  // marco comercial (o loop abaixo já os ignoraria) e, sem este filtro,
  // dominariam "última interação"/"próxima ação" por serem os mais
  // frequentes — desmontando o resumo da jornada com bookkeeping técnico em
  // vez do último toque comercial de fato. Continuam visíveis no histórico
  // bruto da ficha do contato (não são escondidos, só não competem aqui).
  const ordenadas = [...interacoes]
    .filter((i) => i && i.data && !isEventoExecucaoCadencia(i.tipo))
    .sort((a, b) => (a.data < b.data ? -1 : 1));

  let convite: InteracaoModelo | null = null;
  let aceite: InteracaoModelo | null = null;
  let apresentacao: InteracaoModelo | null = null;
  let followApresentacao: InteracaoModelo | null = null;
  let abordagem: InteracaoModelo | null = null;
  let followAbordagem: InteracaoModelo | null = null;
  let resposta: InteracaoModelo | null = null;
  let ambigua: InteracaoModelo | null = null;
  let posAbordagem: InteracaoModelo | null = null;
  let portfolioSolicitado: InteracaoModelo | null = null;
  let portfolioEnviado: InteracaoModelo | null = null;
  let portfolioFollowUp: InteracaoModelo | null = null;
  let portfolioRetorno: InteracaoModelo | null = null;

  for (const i of ordenadas) {
    const evento = reconhecerEventoComercial(i.tipo);
    switch (evento) {
      case "convite_enviado":
        convite = maisRecente(convite, i);
        continue;
      case "conexao_aceita":
        aceite = maisRecente(aceite, i);
        continue;
      case "apresentacao_enviada":
        apresentacao = maisRecente(apresentacao, i);
        continue;
      case "follow_up_apresentacao_enviado":
        followApresentacao = maisRecente(followApresentacao, i);
        continue;
      case "abordagem_comercial_enviada":
        abordagem = maisRecente(abordagem, i);
        continue;
      case "follow_up_abordagem_enviado":
        followAbordagem = maisRecente(followAbordagem, i);
        continue;
      case "resposta_recebida":
        resposta = maisRecente(resposta, i);
        continue;
      // Pedir portfólio é INTERESSE COMERCIAL demonstrado pelo contato — e é
      // também uma resposta (ele reagiu a algo). Não é abordagem direta: quem
      // propôs o próximo passo foi o contato, não nós.
      case "portfolio_solicitado":
        portfolioSolicitado = maisRecente(portfolioSolicitado, i);
        resposta = maisRecente(resposta, i);
        continue;
      case "portfolio_enviado":
        portfolioEnviado = maisRecente(portfolioEnviado, i);
        continue;
      case "follow_up_portfolio_enviado":
        portfolioFollowUp = maisRecente(portfolioFollowUp, i);
        continue;
      case "retorno_portfolio_recebido":
        portfolioRetorno = maisRecente(portfolioRetorno, i);
        resposta = maisRecente(resposta, i);
        continue;
      // Reunião (agendada ou realizada) NÃO existe sem um convite objetivo
      // anterior — logo, comprova abordagem comercial mesmo que o evento da
      // abordagem em si nunca tenha sido registrado.
      case "reuniao_agendada":
      case "reuniao_realizada":
        posAbordagem = maisRecente(posAbordagem, i);
        continue;
      // Material, e-mail e ligação registram COMUNICAÇÃO sem dizer o teor:
      // enviar material não é propor reunião (D1), e-mail é ambíguo por decisão
      // (D2), e uma ligação pode ter sido qualquer coisa. Sustentam a dúvida,
      // nunca a afirmação.
      case "material_enviado":
      case "email_enviado":
      case "ligacao_realizada":
        ambigua = maisRecente(ambigua, i);
        continue;
      case null:
        break;
    }
    // Tipo genérico/legado, não reconhecido como evento: só sustenta
    // "houve comunicação".
    const chave = normalizar(i.tipo);
    if (TIPOS_POS_ABORDAGEM.has(chave)) posAbordagem = maisRecente(posAbordagem, i);
    else if (TIPOS_COMUNICACAO_AMBIGUA.has(chave)) ambigua = maisRecente(ambigua, i);
    // `resultado` também pode registrar resposta, mesmo em interação genérica.
    if (normalizar(i.resultado) === normalizar("Respondeu")) resposta = maisRecente(resposta, i);
  }

  // --- CONEXÃO -------------------------------------------------------------
  const verificacoes = Math.max(0, Number(contato.verificacoes_convite ?? 0) || 0);
  const marcoConvite = convite
    ? marcoDeInteracao(convite)
    : status === "Não conectado"
      ? MARCO_AUSENTE
      : marcoDeStatus();
  const conexaoPorStatus = STATUS_COM_CONEXAO.has(status);
  // Bug real corrigido (2026-08-27, fecha a classe "estado atual apaga fato
  // histórico" para conexão): status atual "Perdido"/"Ganho" (fora de
  // STATUS_COM_CONEXAO de propósito) não prova conexão — mas se o histórico
  // real de transições mostra que o contato JÁ PASSOU por um status que
  // implica conexão (ex.: esteve "Em nutrição" antes de ser perdido), essa
  // evidência nunca deve desaparecer só porque o status atual regrediu.
  const transicaoConexao = conexaoPorStatus
    ? null
    : statusJaAlcancadoViaHistorico((s) => STATUS_COM_CONEXAO.has(s), historicoStatus);
  const marcoAceite = aceite
    ? marcoDeInteracao(aceite)
    : conexaoPorStatus
      ? marcoDeStatus()
      : transicaoConexao
        ? marcoDeTransicao(transicaoConexao)
        : MARCO_AUSENTE;

  // Bug real corrigido: o fluxo de verificação de aceite NUNCA muda o status
  // do contato (montarPatchVerificacaoAceite, verificacoesAceite.ts —
  // "mexer no status aqui faria a cadência pular etapa") — um contato que
  // esgota as verificações continua com status "Convite enviado", nunca
  // passa a "Não aceitou" (legado, só existe em dado antigo pré-contador).
  // Checar o teto só quando status === "Não aceitou" deixava "sem_aceite_
  // encerrado" inalcançável pelo fluxo real: o estado ficava "convite_
  // enviado" para sempre, e acoesSugeridas continuava sugerindo "Verificar
  // aceite" para um contato já encerrado. Escopado às duas grafias da
  // família convite (nunca a "Perdido"/outro status com contagem legada
  // parada em número alto por acaso).
  // Bug real corrigido (2026-08-27, mesma classe do bug do `abordado` acima):
  // "Perdido"/"Ganho" são alcançáveis a partir de QUALQUER etapa (inclusive
  // direto de "Convite enviado", sem nunca ter conectado — por isso ficam de
  // fora de STATUS_COM_CONEXAO de propósito, ver comentário ali) — então,
  // sem nenhum evento real de convite/aceite, não há como saber se o contato
  // chegou a conectar. Antes, `marcoConvite.ocorreu` (verdadeiro para
  // QUALQUER status ≠ "Não conectado", via `marcoDeStatus()`) fazia o
  // cascade cair em "convite_enviado" — uma afirmação ATIVA e específica
  // ("aguardando aceite") sobre um relacionamento que já está ENCERRADO, o
  // que é sempre enganoso (e sem sentido para "Ganho": não faz sentido
  // "aguardar aceite" de um negócio já fechado). "Não sabemos" nunca deve
  // virar uma afirmação específica errada — `nao_convidado` (só "sem
  // evidência de convite") é a opção existente menos errada, e nenhum
  // consumidor real de `estado` (contatoPertenceVisao, filtros "conectados-*")
  // distingue os dois para esses dois status: ambos exigem `=== "conectado"`.
  // IMPORTANTE: só suprime o INFERIDO por status (`marcoConvite.origem !==
  // "evento"`) — um convite com EVENTO real por trás nunca é descartado,
  // mesmo que o contato tenha sido perdido depois (achado do teste de
  // paridade da extensão: a 1ª versão desta correção também apagava evento
  // real, regressão corrigida antes de propagar para linkedin-utils.js).
  const conviteSemEvidenciaRealAposEncerramento =
    (status === "Perdido" || status === "Ganho") && marcoConvite.origem !== "evento";
  let estado: EstadoConexao;
  if (marcoAceite.ocorreu) estado = "conectado";
  else if (
    (status === "Convite enviado" || status === "Não aceitou") &&
    estaNaCategoriaEspecialVerificacao(verificacoes, status)
  )
    estado = "sem_aceite_encerrado";
  else if (status === "Não aceitou") estado = "nao_aceitou";
  else if (marcoConvite.ocorreu && !conviteSemEvidenciaRealAposEncerramento)
    estado = "convite_enviado";
  else estado = "nao_convidado";

  // --- APRESENTAÇÃO --------------------------------------------------------
  // Mesma correção de histórico da CONEXÃO acima: status atual pode ter
  // regredido (ex.: "Apresentação enviada" -> "Perdido") sem nunca ter
  // gerado uma `interacao` — o histórico de transições é a última linha de
  // defesa antes de concluir MARCO_AUSENTE.
  const transicaoApresentacao = STATUS_COM_APRESENTACAO.has(status)
    ? null
    : statusJaAlcancadoViaHistorico((s) => STATUS_COM_APRESENTACAO.has(s), historicoStatus);
  const marcoApresentacao = apresentacao
    ? marcoDeInteracao(apresentacao)
    : STATUS_COM_APRESENTACAO.has(status)
      ? marcoDeStatus()
      : transicaoApresentacao
        ? marcoDeTransicao(transicaoApresentacao)
        : MARCO_AUSENTE;

  // "2º MENSAGEM ENVIADA" no legado É um follow-up da apresentação SE não houver
  // evidência de que foi abordagem comercial (decisão aprovada: sem evidência,
  // classificar como follow-up e manter "sem abordagem comercial").
  const marcoFollowApresentacao = followApresentacao
    ? marcoDeInteracao(followApresentacao)
    : status === "2º MENSAGEM ENVIADA"
      ? marcoDeStatus()
      : MARCO_AUSENTE;

  // --- ABORDAGEM COMERCIAL -------------------------------------------------
  // Só afirma abordagem com evento explícito, com um tipo que exige abordagem
  // prévia (reunião/demonstração/proposta) ou com status que a comprova.
  // Mesma correção de histórico: status atual pode ter regredido para fora de
  // isPropostaComercialObjetiva (ex.: "Em proposta" -> "Perdido") sem nunca
  // ter gerado uma `interacao` de abordagem.
  const transicaoAbordagem = isPropostaComercialObjetiva(status)
    ? null
    : statusJaAlcancadoViaHistorico(isPropostaComercialObjetiva, historicoStatus);
  const marcoAbordagem = abordagem
    ? marcoDeInteracao(abordagem)
    : posAbordagem
      ? marcoDeInteracao(posAbordagem)
      : isPropostaComercialObjetiva(status)
        ? marcoDeStatus()
        : transicaoAbordagem
          ? marcoDeTransicao(transicaoAbordagem)
          : MARCO_AUSENTE;

  const marcoFollowAbordagem = followAbordagem ? marcoDeInteracao(followAbordagem) : MARCO_AUSENTE;

  // Mesma correção de histórico para RESPOSTA: "Respondeu"/"Em conversa" são
  // status legados AMBÍGUOS quanto à etapa pós-conexão exata (nunca
  // normalizados, ver situacao.ts), mas continuam provando que o contato
  // respondeu naquele momento — mesmo que o status atual tenha avançado ou
  // regredido depois (ex.: para "Perdido").
  const respostaPorStatusAtual = status === "Respondeu" || status === "Em conversa";
  const transicaoResposta = respostaPorStatusAtual
    ? null
    : statusJaAlcancadoViaHistorico(
        (s) => s === "Respondeu" || s === "Em conversa",
        historicoStatus,
      );
  const marcoResposta = resposta
    ? marcoDeInteracao(resposta)
    : respostaPorStatusAtual
      ? marcoDeStatus()
      : transicaoResposta
        ? marcoDeTransicao(transicaoResposta)
        : MARCO_AUSENTE;

  // "abordado" (binário canônico, Seção 3) = existe QUALQUER evidência objetiva
  // de comunicação ativa enviada pela EC: marco explícito (apresentação,
  // abordagem direta, resposta do contato — que só existe se a EC mandou algo
  // antes), interação genérica de teor ambíguo (e-mail/ligação/material/
  // "Outro" — comunicação aconteceu, mesmo sem saber o teor exato) ou status
  // legado que já comprova por si só. Não existe mais categoria
  // "indeterminada": sem nenhuma dessas evidências, é `false`.
  //
  // isContatoJaAbordado (situacao.ts), NUNCA isComunicacaoAtivaEnviada isolado:
  // bug real corrigido (2026-08-27) — um contato "Em nutrição" (ou qualquer
  // status que já implica comunicação) sem NENHUMA `interacao` registrada e
  // depois movido para "Perdido" tinha `isComunicacaoAtivaEnviada("Perdido")`
  // = false (Perdido é alcançável de qualquer etapa, por design não prova
  // comunicação sozinho) e nenhum marco batia — `abordado` caía para `false`
  // e a Jornada Comercial mostrava "Sem abordagem", contradizendo a regra
  // geral já vigente no resto do CRM (isContatoJaAbordado, 2026-08-20:
  // "Perdido" sempre conta como já abordado, pois perder pressupõe trabalho
  // prévio). `isContatoJaAbordado` inclui esse caso.
  const abordado =
    marcoAbordagem.ocorreu ||
    marcoApresentacao.ocorreu ||
    marcoResposta.ocorreu ||
    Boolean(ambigua) ||
    Boolean(portfolioEnviado) ||
    isContatoJaAbordado({ status });

  // --- SITUAÇÃO ------------------------------------------------------------
  let situacao: SituacaoComercial;
  let situacaoOrigem: OrigemConclusao;
  const situacaoLegada = situacaoComercialPorStatus(status);
  // O status legado só é sobreposto quando ele está ATRÁS do que os eventos
  // comprovam. Situações já avançadas (reunião, qualificação, oportunidade,
  // cliente, encerrado) nunca são rebaixadas por um evento antigo.
  const legadaAtrasada =
    situacaoLegada === "Sem abordagem comercial" || situacaoLegada === "Abordado";
  if (marcoResposta.origem === "evento" && legadaAtrasada) {
    // Quem respondeu está em conversa — vale inclusive quando a resposta foi
    // pedir o portfólio, e o status ainda dizia "1º MENSAGEM ENVIADA".
    situacao = "Em conversa";
    situacaoOrigem = "evento";
  } else if (marcoAbordagem.origem === "evento" && situacaoLegada === "Sem abordagem comercial") {
    // Evento comprova abordagem que o status ainda não refletia.
    situacao = "Abordado";
    situacaoOrigem = "evento";
  } else {
    situacao = situacaoLegada;
    situacaoOrigem = ordenadas.length > 0 ? "evento" : "status";
  }

  // --- ÚLTIMA INTERAÇÃO E PRÓXIMA AÇÃO ------------------------------------
  const ultima = ordenadas.length ? ordenadas[ordenadas.length - 1] : null;
  const ultimaComProximaAcao = [...ordenadas]
    .reverse()
    .find((i) => i.proxima_acao || i.proximo_followup);

  return {
    conexao: {
      estado,
      convite: marcoConvite,
      aceite: marcoAceite,
      verificacoes,
      verificacaoEm: contato.verificacao_convite_em ?? null,
      origem: aceite || convite ? "evento" : status === "Não conectado" ? "ausente" : "status",
    },
    apresentacao: marcoApresentacao,
    followUpApresentacao: marcoFollowApresentacao,
    portfolio: {
      solicitado: portfolioSolicitado ? marcoDeInteracao(portfolioSolicitado) : MARCO_AUSENTE,
      enviado: portfolioEnviado ? marcoDeInteracao(portfolioEnviado) : MARCO_AUSENTE,
      followUp: portfolioFollowUp ? marcoDeInteracao(portfolioFollowUp) : MARCO_AUSENTE,
      retorno: portfolioRetorno ? marcoDeInteracao(portfolioRetorno) : MARCO_AUSENTE,
      // Pendência real: pediram e ainda não receberam. É o sinal operacional
      // mais acionável do fluxo — e o que justifica portfólio ser marco próprio.
      pendente: Boolean(portfolioSolicitado) && !portfolioEnviado,
      aguardandoRetorno: Boolean(portfolioEnviado) && !portfolioRetorno,
    },
    abordagem: marcoAbordagem,
    followUpAbordagem: marcoFollowAbordagem,
    resposta: marcoResposta,
    abordado,
    situacao,
    situacaoOrigem,
    ultimaInteracao: ultima ? { tipo: ultima.tipo, em: ultima.data, origem: "evento" } : null,
    proximaAcao: {
      descricao: ultimaComProximaAcao?.proxima_acao ?? null,
      // Prazo do contato tem precedência: é o que as telas de Atividades usam.
      prazo: contato.proximo_followup ?? ultimaComProximaAcao?.proximo_followup ?? null,
      responsavelId: contato.responsavel_id ?? ultimaComProximaAcao?.responsavel_id ?? null,
    },
  };
}

// ---------------------------------------------------------------------------
// PRÓXIMA AÇÃO SUGERIDA — os dois caminhos comerciais da régua (situacao.ts)
//
// CAMINHO NUTRIÇÃO: conectado -> em nutrição -> apresentação -> verificar
//                    resposta -> follow-up -> em agendamento -> agendado
// CAMINHO DIRETO (agendamento): conectado -> em agendamento -> agendado
//
// O CRM NUNCA obriga passar pela nutrição/apresentação: com o contato
// conectado, as duas opções (nutrir ou agendar direto) são oferecidas.
// ---------------------------------------------------------------------------

export const ACOES_COMERCIAIS = [
  "Enviar convite",
  "Verificar aceite",
  "Enviar mensagem de apresentação",
  "Verificar resposta da apresentação",
  "Enviar follow-up da apresentação",
  "Enviar portfólio",
  "Verificar retorno do portfólio",
  "Enviar follow-up do portfólio",
  "Avaliar abordagem comercial",
  "Enviar abordagem comercial",
  "Verificar resposta da abordagem",
  "Enviar follow-up da abordagem",
  "Responder contato",
  "Agendar reunião",
  "Preparar reunião",
  "Revisar oportunidade",
] as const;
export type AcaoComercial = (typeof ACOES_COMERCIAIS)[number];

/**
 * Ações possíveis a partir do estado atual, em ordem de recomendação. Devolve
 * MAIS DE UMA quando o negócio permite escolher (ex.: conectado sem
 * apresentação aceita tanto apresentar quanto abordar direto).
 */
export function acoesSugeridas(m: ModeloComercialContato): AcaoComercial[] {
  if (m.situacao === "Encerrado" || m.situacao === "Cliente") return [];
  if (m.situacao === "Convertido em oportunidade") return ["Revisar oportunidade"];
  if (m.situacao === "Reunião agendada") return ["Preparar reunião"];

  // PORTFÓLIO tem precedência sobre qualquer outra sugestão: quando o contato
  // PEDIU e ainda não recebeu, essa é a única ação que importa — é um
  // compromisso assumido com ele, e atrasar isso custa a conversa.
  if (m.portfolio.pendente) return ["Enviar portfólio"];
  if (m.portfolio.aguardandoRetorno) {
    return m.portfolio.followUp.ocorreu
      ? ["Verificar retorno do portfólio"]
      : ["Verificar retorno do portfólio", "Enviar follow-up do portfólio"];
  }

  if (m.resposta.ocorreu) return ["Responder contato", "Agendar reunião"];

  switch (m.conexao.estado) {
    case "nao_convidado":
      return ["Enviar convite"];
    case "convite_enviado":
    case "nao_aceitou":
      return ["Verificar aceite"];
    case "sem_aceite_encerrado":
      // Fila de revisão manual: nenhuma ação automática é criada.
      return [];
    case "conectado":
      break;
  }

  if (m.abordagem.ocorreu) {
    return m.followUpAbordagem.ocorreu
      ? ["Verificar resposta da abordagem"]
      : ["Verificar resposta da abordagem", "Enviar follow-up da abordagem"];
  }
  if (m.apresentacao.ocorreu) {
    if (m.followUpApresentacao.ocorreu) {
      return ["Avaliar abordagem comercial", "Enviar abordagem comercial"];
    }
    return [
      "Verificar resposta da apresentação",
      "Enviar follow-up da apresentação",
      "Enviar abordagem comercial",
    ];
  }
  // Conectado e sem nenhuma mensagem: os DOIS caminhos são válidos.
  return ["Enviar mensagem de apresentação", "Enviar abordagem comercial"];
}

// ---------------------------------------------------------------------------
// VISÕES dentro dos conectados (pedido explícito) — predicados puros, para a
// UI filtrar sem recriar regra.
// ---------------------------------------------------------------------------

export const VISOES_CONECTADOS = [
  "conectados-sem-mensagem",
  "conectados-com-apresentacao",
  "conectados-com-followup-apresentacao",
  "conectados-sem-abordagem",
  "conectados-abordados",
  "aguardando-resposta-apresentacao",
  "aguardando-resposta-abordagem",
  "portfolio-solicitado",
  "portfolio-pendente",
  "portfolio-enviado",
  "aguardando-retorno-portfolio",
  "em-conversa",
  "sem-proxima-acao",
] as const;
export type VisaoConectados = (typeof VISOES_CONECTADOS)[number];

export function contatoPertenceVisao(m: ModeloComercialContato, visao: VisaoConectados): boolean {
  const conectado = m.conexao.estado === "conectado";
  switch (visao) {
    case "conectados-sem-mensagem":
      return conectado && !m.apresentacao.ocorreu && !m.abordagem.ocorreu;
    case "conectados-com-apresentacao":
      return conectado && m.apresentacao.ocorreu;
    case "conectados-com-followup-apresentacao":
      return conectado && m.followUpApresentacao.ocorreu;
    case "conectados-sem-abordagem":
      return conectado && !m.abordagem.ocorreu;
    case "conectados-abordados":
      return conectado && m.abordagem.ocorreu;
    case "aguardando-resposta-apresentacao":
      return m.apresentacao.ocorreu && !m.resposta.ocorreu && !m.abordagem.ocorreu;
    case "aguardando-resposta-abordagem":
      return m.abordagem.ocorreu && !m.resposta.ocorreu;
    case "portfolio-solicitado":
      return m.portfolio.solicitado.ocorreu;
    case "portfolio-pendente":
      return m.portfolio.pendente;
    case "portfolio-enviado":
      return m.portfolio.enviado.ocorreu;
    case "aguardando-retorno-portfolio":
      return m.portfolio.aguardandoRetorno;
    case "em-conversa":
      return m.situacao === "Em conversa";
    case "sem-proxima-acao":
      return !m.proximaAcao.descricao && !m.proximaAcao.prazo;
  }
}

/** Um chip da Jornada Comercial (ver `derivarMarcosJornada`). */
export type MarcoJornada = {
  chave: string;
  rotulo: string;
  marco: MarcoComercial;
  /** Verde = avanço comercial confirmado; âmbar = pendência; cinza = neutro. */
  tom: "neutro" | "avanco" | "pendencia";
};

/**
 * Quais marcos da Jornada Comercial devem virar chip — a Jornada nunca
 * aparece sozinha, sempre ao lado do badge de Status oficial (StatusBadge),
 * então um marco só acrescenta valor quando diz algo que o Status sozinho
 * não diz.
 *
 * REDUNDÂNCIA COM O STATUS (achado real da auditoria de status/jornada
 * legados, 2026-08): um marco com `origem: "status"` não tem nenhuma
 * `interacoes` real por trás — é só INFERIDO do próprio status atual (ver
 * marcoDeStatus/STATUS_COM_CONEXAO/STATUS_COM_APRESENTACAO acima) — mostrar
 * o chip só reescreve a mesma palavra do Status numa cor diferente (ex.:
 * Status "Convite enviado" + chip "Convite enviado"). `origem: "evento"`
 * (interação real) e `origem: "transicao"` (histórico real de mudança de
 * status, 2026-08-27) são diferentes: os dois têm uma DATA real que o Status
 * sozinho nunca mostra — os dois ficam sempre visíveis (`temEvidenciaReal`).
 *
 * Duas exceções ficam incondicionais mesmo sendo `origem: "status"`, porque
 * representam um estado NÃO ÓBVIO a partir do Status sozinho: "Não aceitou"
 * e "Verificações sem aceite" (o Status continua "Convite enviado" mesmo
 * depois de esgotar as verificações — `montarPatchVerificacaoAceite` nunca
 * muda o status, ver verificacoesAceite.ts — sem o chip essa informação
 * desapareceria da tela).
 *
 * REMOVIDO nesta auditoria: chip fallback genérico "Comunicação enviada" e o
 * bloco de chips por `modelo.situacao` ("Reunião agendada"/"Em
 * qualificação"/"Oportunidade"/"Ganho"/"Encerrado") — `situacaoComercialPorStatus`
 * (situacao.ts) mapeia essas situações DIRETAMENTE dos status oficiais já
 * visíveis no badge de Status ao lado, então o bloco nunca acrescentava
 * informação nova. Nenhum dado é perdido: `modelo.situacao` continua
 * disponível para quem precisar (filtros/indicadores), só não vira mais chip
 * duplicado aqui.
 *
 * `compacto` esconde os marcos menos decisivos (mesmo comportamento de antes
 * da auditoria).
 */
/** Evento real (interação) OU transição real de status — os dois têm data verdadeira, nunca inventada. */
function temEvidenciaReal(m: MarcoComercial): boolean {
  return m.origem === "evento" || m.origem === "transicao";
}

export function derivarMarcosJornada(
  modelo: ModeloComercialContato,
  compacto: boolean,
): MarcoJornada[] {
  const marcos: MarcoJornada[] = [];

  if (modelo.conexao.estado === "conectado") {
    if (temEvidenciaReal(modelo.conexao.aceite)) {
      marcos.push({
        chave: "conectado",
        rotulo: "Conectado",
        marco: modelo.conexao.aceite,
        tom: "neutro",
      });
    }
  } else if (modelo.conexao.estado === "convite_enviado") {
    if (temEvidenciaReal(modelo.conexao.convite)) {
      marcos.push({
        chave: "convite",
        rotulo: "Convite enviado",
        marco: modelo.conexao.convite,
        tom: "neutro",
      });
    }
  } else if (modelo.conexao.estado === "nao_aceitou") {
    marcos.push({
      chave: "nao-aceitou",
      rotulo: "Não aceitou",
      marco: modelo.conexao.convite,
      tom: "pendencia",
    });
  } else if (modelo.conexao.estado === "sem_aceite_encerrado") {
    marcos.push({
      chave: "sem-aceite",
      rotulo: "Verificações sem aceite",
      marco: modelo.conexao.convite,
      tom: "pendencia",
    });
  }

  if (modelo.apresentacao.ocorreu && temEvidenciaReal(modelo.apresentacao)) {
    marcos.push({
      chave: "apresentacao",
      rotulo: "Apresentação",
      marco: modelo.apresentacao,
      tom: "neutro",
    });
  }
  if (!compacto && modelo.followUpApresentacao.ocorreu) {
    marcos.push({
      chave: "fup-apresentacao",
      rotulo: "Follow-up apres.",
      marco: modelo.followUpApresentacao,
      tom: "neutro",
    });
  }
  if (modelo.resposta.ocorreu && temEvidenciaReal(modelo.resposta)) {
    marcos.push({ chave: "resposta", rotulo: "Respondeu", marco: modelo.resposta, tom: "avanco" });
  }

  // PORTFÓLIO: a pendência é o sinal mais acionável do fluxo — nunca esconder.
  if (modelo.portfolio.pendente) {
    marcos.push({
      chave: "portfolio-pendente",
      rotulo: "Portfólio pendente",
      marco: modelo.portfolio.solicitado,
      tom: "pendencia",
    });
  } else if (modelo.portfolio.solicitado.ocorreu && !compacto) {
    marcos.push({
      chave: "portfolio-solicitado",
      rotulo: "Portfólio solicitado",
      marco: modelo.portfolio.solicitado,
      tom: "avanco",
    });
  }
  if (modelo.portfolio.enviado.ocorreu) {
    marcos.push({
      chave: "portfolio-enviado",
      rotulo: modelo.portfolio.aguardandoRetorno
        ? "Portfólio enviado · aguardando"
        : "Portfólio enviado",
      marco: modelo.portfolio.enviado,
      tom: "avanco",
    });
  }

  if (modelo.abordagem.ocorreu && temEvidenciaReal(modelo.abordagem)) {
    marcos.push({
      chave: "abordagem",
      rotulo: "Abordagem direta",
      marco: modelo.abordagem,
      tom: "avanco",
    });
  }

  return marcos;
}
