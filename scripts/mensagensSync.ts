// ---------------------------------------------------------------------------
// Fonte única da MENSAGEM PADRÃO de pedido de conexão do LinkedIn (nos 3
// idiomas oficiais) e das palavras-chave de detecção de idioma, compartilhadas
// entre o CRM (src/lib/crm/mensagens.ts) e a extensão Chrome
// ("LinkedIn Profile Extension/linkedin-utils.js") — mesmo padrão de
// modeloComercialSync.ts/statusSync.ts/areaSync.ts/cadenciaSync.ts: só DADOS
// (os templates e as listas de palavras) são gerados aqui.
//
// A interpolação e a busca de idioma em si (gerarMensagemConexaoPadraoExt,
// detectarIdiomaContatoExt) são escritas à mão na extensão, porque são fluxo
// de controle e não dá para gerar — mas operam EXCLUSIVAMENTE sobre os dados
// gerados abaixo, e um teste de paridade (src/lib/crm/mensagensSync.test.ts)
// compara as duas implementações caso a caso, para a extensão nunca ter uma
// segunda cópia divergente.
// ---------------------------------------------------------------------------
import {
  TEMPLATE_MENSAGEM_CONEXAO_PADRAO,
  TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA,
  TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA,
  TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME,
  TEMPLATE_MENSAGEM_CONVITE_REUNIAO,
  TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA,
  PT_KEYWORDS,
  ES_KEYWORDS,
  EN_KEYWORDS,
  IDIOMAS_DISPONIVEIS,
} from "../src/lib/crm/mensagens";

export const MARCADOR_INICIO = "// MENSAGENS:GENERATED:START";
export const MARCADOR_FIM = "// MENSAGENS:GENERATED:END";

export type FonteDeMensagens = {
  idiomas: string[];
  templateConexaoPadrao: Record<string, string>;
  templateConexaoSemEmpresa: Record<string, string>;
  templateConexaoSemNome: Record<string, string>;
  templatePrimeiroContato: Record<string, string>;
  templatePrimeiroContatoSemEmpresa: Record<string, string>;
  templatePrimeiroContatoSemNome: Record<string, string>;
  templateConviteReuniao: Record<string, string>;
  templateConviteReuniaoSemEmpresa: Record<string, string>;
  ptKeywords: string[];
  esKeywords: string[];
  enKeywords: string[];
};

/** Lê a fonte real do CRM — nenhum destes textos/listas é redigitado em outro lugar. */
export function lerFonteDeMensagens(): FonteDeMensagens {
  return {
    idiomas: [...IDIOMAS_DISPONIVEIS],
    templateConexaoPadrao: { ...TEMPLATE_MENSAGEM_CONEXAO_PADRAO },
    templateConexaoSemEmpresa: { ...TEMPLATE_MENSAGEM_CONEXAO_SEM_EMPRESA },
    templateConexaoSemNome: { ...TEMPLATE_MENSAGEM_CONEXAO_SEM_NOME },
    templatePrimeiroContato: { ...TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO },
    templatePrimeiroContatoSemEmpresa: { ...TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_EMPRESA },
    templatePrimeiroContatoSemNome: { ...TEMPLATE_MENSAGEM_PRIMEIRO_CONTATO_SEM_NOME },
    templateConviteReuniao: { ...TEMPLATE_MENSAGEM_CONVITE_REUNIAO },
    templateConviteReuniaoSemEmpresa: { ...TEMPLATE_MENSAGEM_CONVITE_REUNIAO_SEM_EMPRESA },
    ptKeywords: [...PT_KEYWORDS],
    esKeywords: [...ES_KEYWORDS],
    enKeywords: [...EN_KEYWORDS],
  };
}

function lit(valor: unknown): string {
  return JSON.stringify(valor, null, 2);
}

/** Bloco JS clássico (sem import/export) que substitui o trecho marcado. */
export function gerarBlocoLinkedinUtils(fonte: FonteDeMensagens): string {
  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado a partir de src/lib/crm/mensagens.ts,",
    "// a fonte única real do CRM. Para atualizar, edite esse arquivo e rode:",
    "// npm run sync:extension-mensagens",
    `const MSG_IDIOMAS = ${lit(fonte.idiomas)};`,
    `const MSG_TEMPLATE_CONEXAO_PADRAO = ${lit(fonte.templateConexaoPadrao)};`,
    `const MSG_TEMPLATE_CONEXAO_SEM_EMPRESA = ${lit(fonte.templateConexaoSemEmpresa)};`,
    `const MSG_TEMPLATE_CONEXAO_SEM_NOME = ${lit(fonte.templateConexaoSemNome)};`,
    `const MSG_TEMPLATE_PRIMEIRO_CONTATO = ${lit(fonte.templatePrimeiroContato)};`,
    `const MSG_TEMPLATE_PRIMEIRO_CONTATO_SEM_EMPRESA = ${lit(fonte.templatePrimeiroContatoSemEmpresa)};`,
    `const MSG_TEMPLATE_PRIMEIRO_CONTATO_SEM_NOME = ${lit(fonte.templatePrimeiroContatoSemNome)};`,
    `const MSG_TEMPLATE_CONVITE_REUNIAO = ${lit(fonte.templateConviteReuniao)};`,
    `const MSG_TEMPLATE_CONVITE_REUNIAO_SEM_EMPRESA = ${lit(fonte.templateConviteReuniaoSemEmpresa)};`,
    `const MSG_PT_KEYWORDS = ${lit(fonte.ptKeywords)};`,
    `const MSG_ES_KEYWORDS = ${lit(fonte.esKeywords)};`,
    `const MSG_EN_KEYWORDS = ${lit(fonte.enKeywords)};`,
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
