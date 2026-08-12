// ---------------------------------------------------------------------------
// Fonte única do MODELO COMERCIAL compartilhada entre o CRM
// (src/lib/crm/modeloComercial.ts + situacao.ts + constants.ts) e a extensão
// Chrome ("LinkedIn Profile Extension/linkedin-utils.js") — mesmo padrão de
// statusSync.ts, areaSync.ts e cadenciaSync.ts: só DADOS são gerados aqui.
//
// A derivação em si (derivarModeloComercialExt) é escrita à mão na extensão,
// porque é fluxo de controle e não dá para gerar — mas ela opera EXCLUSIVAMENTE
// sobre as tabelas geradas abaixo, e um teste de paridade
// (src/lib/crm/modeloComercialSync.test.ts) compara as duas implementações caso
// a caso. Nenhuma lista de tipo, alias, status ou situação é redigitada do lado
// da extensão.
//
// Por que a extensão precisa disso: sem o modelo, o painel do LinkedIn só sabia
// mostrar `contatos.status` — a régua LEGADA, que o CRM já trata como fallback.
// O operador via "1º MENSAGEM ENVIADA" onde o CRM já sabia dizer "apresentação
// enviada, sem abordagem comercial, aguardando resposta".
// ---------------------------------------------------------------------------
import {
  TIPOS_EVENTO_COMERCIAL,
  LABEL_EVENTO_COMERCIAL,
  SENIORIDADES,
  FONTES,
  FONTE_PRM_MINITAB,
} from "../src/lib/crm/constants";
import {
  ALIASES_EVENTO,
  TIPOS_COMUNICACAO_AMBIGUA,
  TIPOS_POS_ABORDAGEM,
  STATUS_COM_APRESENTACAO,
  STATUS_COM_CONEXAO,
  ACOES_COMERCIAIS,
} from "../src/lib/crm/modeloComercial";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  SITUACOES_COMERCIAIS,
  situacaoComercialPorStatus,
  STATUS_PROPOSTA_COMERCIAL_OBJETIVA,
  STATUS_COMUNICACAO_ATIVA_ENVIADA,
} from "../src/lib/crm/situacao";
import {
  MAX_VERIFICACOES_ACEITE_CONVITE,
  MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
} from "../src/lib/crm/verificacoesAceite";

export const MARCADOR_INICIO = "// MODELO_COMERCIAL:GENERATED:START";
export const MARCADOR_FIM = "// MODELO_COMERCIAL:GENERATED:END";

export type FonteDoModelo = {
  tiposEvento: readonly string[];
  labelEvento: Record<string, string>;
  aliasesEvento: Record<string, string[]>;
  tiposComunicacaoAmbigua: string[];
  tiposPosAbordagem: string[];
  statusComApresentacao: string[];
  statusComConexao: string[];
  statusPropostaObjetiva: readonly string[];
  statusComunicacaoAtivaEnviada: readonly string[];
  /** status legado -> situação comercial (D9), tabelado a partir da função real. */
  situacaoPorStatus: Record<string, string>;
  situacoes: readonly string[];
  acoesComerciais: readonly string[];
  /** Tetos por família — divergem desde 2026-08-11 (convite=3, agendamento=2 — ver verificacoesAceite.ts). Nunca um número flat único. */
  maxVerificacoesAceiteConvite: number;
  maxVerificacoesAceiteAgendamento: number;
  senioridades: readonly string[];
  fontes: readonly string[];
  /** Valor canônico da origem "lead recebido pelo PRM da Minitab". */
  fontePrmMinitab: string;
};

/** Lê a fonte real do CRM — nenhum destes valores é redigitado em outro lugar. */
export function lerFonteDoModelo(): FonteDoModelo {
  const situacaoPorStatus: Record<string, string> = {};
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    situacaoPorStatus[status] = situacaoComercialPorStatus(status);
  }
  return {
    tiposEvento: TIPOS_EVENTO_COMERCIAL,
    labelEvento: { ...LABEL_EVENTO_COMERCIAL },
    aliasesEvento: Object.fromEntries(Object.entries(ALIASES_EVENTO).map(([k, v]) => [k, [...v]])),
    // Os dois Sets já guardam a chave NORMALIZADA (sem acento, minúscula) —
    // exportar assim evita a extensão normalizar de novo com outra régua.
    tiposComunicacaoAmbigua: [...TIPOS_COMUNICACAO_AMBIGUA],
    tiposPosAbordagem: [...TIPOS_POS_ABORDAGEM],
    statusComApresentacao: [...STATUS_COM_APRESENTACAO],
    statusComConexao: [...STATUS_COM_CONEXAO],
    statusPropostaObjetiva: STATUS_PROPOSTA_COMERCIAL_OBJETIVA,
    statusComunicacaoAtivaEnviada: STATUS_COMUNICACAO_ATIVA_ENVIADA,
    situacaoPorStatus,
    situacoes: SITUACOES_COMERCIAIS,
    acoesComerciais: ACOES_COMERCIAIS,
    maxVerificacoesAceiteConvite: MAX_VERIFICACOES_ACEITE_CONVITE,
    maxVerificacoesAceiteAgendamento: MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
    senioridades: SENIORIDADES,
    fontes: FONTES,
    fontePrmMinitab: FONTE_PRM_MINITAB,
  };
}

function lit(valor: unknown): string {
  return JSON.stringify(valor, null, 2);
}

/** Bloco JS clássico (sem import/export) que substitui o trecho marcado. */
export function gerarBlocoLinkedinUtils(fonte: FonteDoModelo): string {
  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado a partir de src/lib/crm/modeloComercial.ts,",
    "// situacao.ts, constants.ts e verificacoesAceite.ts, a fonte única real do",
    "// CRM. Para atualizar, edite esses arquivos e rode:",
    "// npm run sync:extension-modelo",
    `const MC_TIPOS_EVENTO = ${lit(fonte.tiposEvento)};`,
    `const MC_LABEL_EVENTO = ${lit(fonte.labelEvento)};`,
    `const MC_ALIASES_EVENTO = ${lit(fonte.aliasesEvento)};`,
    `const MC_TIPOS_COMUNICACAO_AMBIGUA = ${lit(fonte.tiposComunicacaoAmbigua)};`,
    `const MC_TIPOS_POS_ABORDAGEM = ${lit(fonte.tiposPosAbordagem)};`,
    `const MC_STATUS_COM_APRESENTACAO = ${lit(fonte.statusComApresentacao)};`,
    `const MC_STATUS_COM_CONEXAO = ${lit(fonte.statusComConexao)};`,
    `const MC_STATUS_PROPOSTA_OBJETIVA = ${lit(fonte.statusPropostaObjetiva)};`,
    `const MC_STATUS_COMUNICACAO_ATIVA_ENVIADA = ${lit(fonte.statusComunicacaoAtivaEnviada)};`,
    `const MC_SITUACAO_POR_STATUS = ${lit(fonte.situacaoPorStatus)};`,
    `const MC_SITUACOES = ${lit(fonte.situacoes)};`,
    `const MC_ACOES_COMERCIAIS = ${lit(fonte.acoesComerciais)};`,
    `const MC_MAX_VERIFICACOES_ACEITE_CONVITE = ${fonte.maxVerificacoesAceiteConvite};`,
    `const MC_MAX_VERIFICACOES_ACEITE_AGENDAMENTO = ${fonte.maxVerificacoesAceiteAgendamento};`,
    `const MC_SENIORIDADES = ${lit(fonte.senioridades)};`,
    `const MC_FONTES = ${lit(fonte.fontes)};`,
    `const MC_FONTE_PRM_MINITAB = ${lit(fonte.fontePrmMinitab)};`,
    MARCADOR_FIM,
  ].join("\n");
}

/** Substitui o trecho entre os marcadores. Lança se não existirem — nunca anexa duplicado. */
export function substituirBlocoGerado(conteudoAtual: string, blocoNovo: string): string {
  const inicio = conteudoAtual.indexOf(MARCADOR_INICIO);
  const fimMarcador = conteudoAtual.indexOf(MARCADOR_FIM);
  if (inicio === -1 || fimMarcador === -1) {
    throw new Error(
      `Marcadores ${MARCADOR_INICIO}/${MARCADOR_FIM} não encontrados — não escrevo um bloco novo sem eles (evita duplicar/corromper o arquivo).`,
    );
  }
  const fim = fimMarcador + MARCADOR_FIM.length;
  return conteudoAtual.slice(0, inicio) + blocoNovo + conteudoAtual.slice(fim);
}

/** Artefato inspecionável, da mesma fonte. */
export function gerarJson(fonte: FonteDoModelo): string {
  return JSON.stringify(fonte, null, 2) + "\n";
}
