// ---------------------------------------------------------------------------
// EQUIVALÊNCIA do MODELO COMERCIAL entre o CRM (src/lib/crm/modeloComercial.ts)
// e a extensão (LinkedIn Profile Extension/linkedin-utils.js).
//
// Por que precisa ser provado, e não conferido de olho: as duas pontas leem o
// MESMO Supabase e respondem à mesma pergunta — "este contato já foi abordado
// comercialmente?". Se divergirem, o operador vê "sem abordagem" no painel do
// LinkedIn e "abordado" no CRM, sobre o mesmo contato, no mesmo instante. Toda
// a decisão de D9 (confirmada / indeterminada / sem abordagem) depende disso.
//
// As LISTAS não são comparadas por amostra: vêm do bloco gerado. O que este
// arquivo prova é o FLUXO DE CONTROLE, que não dá para gerar — varrendo o
// produto (todo status oficial) × (cenários de interação).
//
// Rodar: npx tsx --test src/lib/crm/modeloComercialSync.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import {
  lerFonteDoModelo,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
  gerarJson,
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/modeloComercialSync";
import {
  derivarModeloComercial,
  acoesSugeridas,
  rotuloTipoInteracao,
  reconhecerEventoComercial,
  type InteracaoModelo,
  type ContatoModelo,
  type ModeloComercialContato,
} from "./modeloComercial";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";
import {
  prepararRegistroInteracao,
  chaveIdempotenciaInteracao,
  type EntradaRegistroInteracao,
} from "./registrarInteracao";
import {
  montarPatchVerificacaoAceite,
  podeRegistrarVerificacaoAceite,
  getMaxVerificacoesAceite,
  estaNaCategoriaEspecialVerificacao,
  getRotuloVerificacaoAceiteComPrazo,
  verificacaoAceiteDevida,
} from "./verificacoesAceite";
import { TIPOS_EVENTO_COMERCIAL } from "./constants";
import { TIPOS_EVENTO_EXECUCAO_CADENCIA, isEventoExecucaoCadencia } from "./execucaoCadencia";
import { formatarComoArtefato } from "../../../scripts/escreverFormatado";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const CAMINHO_UTILS = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const fonteUtils = readFileSync(CAMINHO_UTILS, "utf8");

type Ext = {
  derivarModeloComercialExt: (c: ContatoModelo, i: InteracaoModelo[]) => ModeloComercialContato;
  acoesSugeridasExt: (m: ModeloComercialContato) => string[];
  rotuloTipoInteracaoExt: (t: string | null) => string;
  reconhecerEventoComercialExt: (t: string | null) => string | null;
  prepararRegistroInteracaoExt: (e: Record<string, unknown>) => Record<string, unknown>;
  registrarVerificacaoAceiteExt: (
    contagem: number,
    status: string,
    agora: string,
    hoje?: string,
  ) => { resultado: Record<string, unknown>; patch: Record<string, unknown> };
  podeRegistrarVerificacaoAceiteExt: (status: string) => boolean;
  getMaxVerificacoesAceiteExt: (status: string) => number;
  estaNaCategoriaEspecialVerificacaoExt: (contagem: number, status: string) => boolean;
  getRotuloVerificacaoAceiteComPrazoExt: (status: string, contagem: number) => string;
  verificacaoAceiteDevidaGeralExt: (
    contato: {
      status: string;
      verificacoes_convite?: number | null;
      proximo_followup?: string | null;
    },
    hoje?: string,
  ) => boolean;
  chaveIdempotenciaInteracaoExt: (c: string, t: string, d: string) => string;
  TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT: string[];
  isEventoExecucaoCadenciaExt: (tipo: string | null | undefined) => boolean;
};

function carregarSandbox(): Ext {
  const sandbox: Record<string, unknown> = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(fonteUtils, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(
    "this.derivarModeloComercialExt = derivarModeloComercialExt;" +
      "this.acoesSugeridasExt = acoesSugeridasExt;" +
      "this.rotuloTipoInteracaoExt = rotuloTipoInteracaoExt;" +
      "this.reconhecerEventoComercialExt = reconhecerEventoComercialExt;" +
      "this.prepararRegistroInteracaoExt = prepararRegistroInteracaoExt;" +
      "this.registrarVerificacaoAceiteExt = registrarVerificacaoAceiteExt;" +
      "this.podeRegistrarVerificacaoAceiteExt = podeRegistrarVerificacaoAceiteExt;" +
      "this.getMaxVerificacoesAceiteExt = getMaxVerificacoesAceiteExt;" +
      "this.estaNaCategoriaEspecialVerificacaoExt = estaNaCategoriaEspecialVerificacaoExt;" +
      "this.getRotuloVerificacaoAceiteComPrazoExt = getRotuloVerificacaoAceiteComPrazoExt;" +
      "this.verificacaoAceiteDevidaGeralExt = verificacaoAceiteDevida;" +
      "this.chaveIdempotenciaInteracaoExt = chaveIdempotenciaInteracaoExt;" +
      "this.TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT = TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT;" +
      "this.isEventoExecucaoCadenciaExt = isEventoExecucaoCadenciaExt;",
    sandbox,
  );
  return sandbox as unknown as Ext;
}

const ext = carregarSandbox();

// ---------------------------------------------------------------------------
// Bloco gerado em dia
// ---------------------------------------------------------------------------

// Comparação contra o ARTEFATO FINAL, não contra a saída crua do gerador
// (auditoria técnica, 2026-09-10): desde que `sync:extension-*` grava já
// formatado pelo Prettier (`escreverFormatado`, corrige o ping-pong
// gerador↔formatador que mantinha `npm run lint` vermelho), o texto no disco é
// a saída do gerador DEPOIS do Prettier. Comparar o arquivo inteiro com o
// mesmo pipeline do sync é mais forte que comparar só o bloco: pega bloco
// defasado E edição manual dentro dele, sem depender de estilo.
test("linkedin-utils.js é exatamente o que `npm run sync:extension-modelo` produziria agora", async () => {
  const inicio = fonteUtils.indexOf(MARCADOR_INICIO);
  const fim = fonteUtils.indexOf(MARCADOR_FIM);
  assert.ok(inicio !== -1 && fim !== -1, "marcadores MODELO_COMERCIAL:GENERATED não encontrados");
  const esperado = await formatarComoArtefato(
    CAMINHO_UTILS,
    substituirBlocoGerado(fonteUtils, gerarBlocoLinkedinUtils(lerFonteDoModelo())),
  );
  assert.equal(fonteUtils, esperado, "bloco defasado — rode: npm run sync:extension-modelo");
});

test("shared/modelo-comercial.json está em dia", async () => {
  const caminhoJson = path.join(raiz, "shared", "modelo-comercial.json");
  const json = readFileSync(caminhoJson, "utf8");
  assert.equal(
    json,
    await formatarComoArtefato(caminhoJson, gerarJson(lerFonteDoModelo())),
    "rode: npm run sync:extension-modelo",
  );
});

// ---------------------------------------------------------------------------
// Vocabulário: canônico, rótulo humano e aliases
// ---------------------------------------------------------------------------

test("reconhecimento de evento concorda em todo canônico, rótulo e alias", () => {
  const fonte = lerFonteDoModelo();
  const grafias: string[] = [];
  for (const canonico of TIPOS_EVENTO_COMERCIAL) {
    grafias.push(canonico, fonte.labelEvento[canonico], ...fonte.aliasesEvento[canonico]);
  }
  // Grafias que NÃO são evento — o reconhecimento tem de devolver null nos dois.
  grafias.push("Mensagem LinkedIn", "Outro", "coisa inventada", "", "  ");
  for (const grafia of grafias) {
    assert.equal(
      ext.reconhecerEventoComercialExt(grafia),
      reconhecerEventoComercial(grafia),
      `reconhecimento divergente para "${grafia}"`,
    );
    assert.equal(
      ext.rotuloTipoInteracaoExt(grafia),
      rotuloTipoInteracao(grafia),
      `rótulo divergente para "${grafia}"`,
    );
  }
});

test("tipo nulo não quebra nenhum dos dois lados", () => {
  assert.equal(ext.reconhecerEventoComercialExt(null), reconhecerEventoComercial(null));
  assert.equal(ext.rotuloTipoInteracaoExt(null), rotuloTipoInteracao(null));
});

// ---------------------------------------------------------------------------
// Derivação: todo status × cenários de interação
// ---------------------------------------------------------------------------

const i = (tipo: string, data: string, extra: Partial<InteracaoModelo> = {}): InteracaoModelo => ({
  tipo,
  data,
  ...extra,
});

/**
 * Cenários escolhidos por DECISÃO de negócio coberta, não por variedade: cada
 * um exercita um ramo que, se divergir, muda a resposta a "foi abordado?".
 */
const CENARIOS: { rotulo: string; interacoes: InteracaoModelo[] }[] = [
  { rotulo: "sem nenhuma interação (o caso real hoje)", interacoes: [] },
  { rotulo: "só convite", interacoes: [i("convite_enviado", "2026-07-01T10:00:00Z")] },
  {
    rotulo: "convite + aceite",
    interacoes: [
      i("convite_enviado", "2026-07-01T10:00:00Z"),
      i("conexao_aceita", "2026-07-03T10:00:00Z"),
    ],
  },
  {
    rotulo: "apresentação enviada (não é abordagem)",
    interacoes: [i("apresentacao_enviada", "2026-07-05T10:00:00Z")],
  },
  {
    rotulo: "apresentação + follow-up da apresentação",
    interacoes: [
      i("apresentacao_enviada", "2026-07-05T10:00:00Z"),
      i("follow_up_apresentacao_enviado", "2026-07-12T10:00:00Z"),
    ],
  },
  {
    rotulo: "abordagem comercial explícita",
    interacoes: [i("abordagem_comercial_enviada", "2026-07-10T10:00:00Z")],
  },
  {
    rotulo: "abordagem + follow-up da abordagem",
    interacoes: [
      i("abordagem_comercial_enviada", "2026-07-10T10:00:00Z"),
      i("follow_up_abordagem_enviado", "2026-07-17T10:00:00Z"),
    ],
  },
  {
    rotulo: "reunião agendada sem evento de abordagem (comprova abordagem)",
    interacoes: [i("reuniao_agendada", "2026-07-20T10:00:00Z")],
  },
  {
    rotulo: "e-mail enviado (ambíguo, sustenta indeterminada)",
    interacoes: [i("email_enviado", "2026-07-08T10:00:00Z")],
  },
  {
    rotulo: "tipo legado genérico 'Mensagem LinkedIn'",
    interacoes: [i("Mensagem LinkedIn", "2026-07-08T10:00:00Z")],
  },
  {
    rotulo: "tipo legado 'Reunião' (pós-abordagem por tipo genérico)",
    interacoes: [i("Reunião", "2026-07-08T10:00:00Z")],
  },
  {
    rotulo: "interação genérica com resultado 'Respondeu'",
    interacoes: [i("Outro", "2026-07-08T10:00:00Z", { resultado: "Respondeu" })],
  },
  { rotulo: "resposta recebida", interacoes: [i("resposta_recebida", "2026-07-09T10:00:00Z")] },
  {
    rotulo: "portfólio solicitado e não enviado (pendência)",
    interacoes: [i("portfolio_solicitado", "2026-07-11T10:00:00Z")],
  },
  {
    rotulo: "portfólio enviado, sem retorno",
    interacoes: [
      i("portfolio_solicitado", "2026-07-11T10:00:00Z"),
      i("portfolio_enviado", "2026-07-12T10:00:00Z"),
    ],
  },
  {
    rotulo: "portfólio enviado + follow-up, sem retorno",
    interacoes: [
      i("portfolio_solicitado", "2026-07-11T10:00:00Z"),
      i("portfolio_enviado", "2026-07-12T10:00:00Z"),
      i("follow_up_portfolio_enviado", "2026-07-19T10:00:00Z"),
    ],
  },
  {
    rotulo: "ciclo completo do portfólio",
    interacoes: [
      i("portfolio_solicitado", "2026-07-11T10:00:00Z"),
      i("portfolio_enviado", "2026-07-12T10:00:00Z"),
      i("retorno_portfolio_recebido", "2026-07-15T10:00:00Z"),
    ],
  },
  {
    rotulo: "grafia por alias e rótulo humano, misturadas",
    interacoes: [
      i("Convite enviado", "2026-07-01T10:00:00Z"),
      i("conexão aceita", "2026-07-03T10:00:00Z"),
      i("Mensagem de apresentação enviada", "2026-07-05T10:00:00Z"),
    ],
  },
  {
    rotulo: "interação com próxima ação e prazo",
    interacoes: [
      i("apresentacao_enviada", "2026-07-05T10:00:00Z", {
        proxima_acao: "Verificar resposta",
        proximo_followup: "2026-07-12",
        responsavel_id: "r-da-interacao",
      }),
    ],
  },
  {
    rotulo: "duas do mesmo tipo — vale a mais recente",
    interacoes: [
      i("apresentacao_enviada", "2026-07-05T10:00:00Z", { canal: "LinkedIn" }),
      i("apresentacao_enviada", "2026-07-09T10:00:00Z", { canal: "E-mail" }),
    ],
  },
  {
    rotulo: "fora de ordem cronológica na entrada",
    interacoes: [
      i("resposta_recebida", "2026-07-20T10:00:00Z"),
      i("convite_enviado", "2026-07-01T10:00:00Z"),
      i("apresentacao_enviada", "2026-07-05T10:00:00Z"),
    ],
  },
  {
    rotulo: "interação sem data é descartada dos dois lados",
    interacoes: [
      { tipo: "apresentacao_enviada", data: "" } as InteracaoModelo,
      i("convite_enviado", "2026-07-01T10:00:00Z"),
    ],
  },
];

/** Variações do contato que mudam ramos distintos da derivação. */
const CONTATOS: { rotulo: string; base: Omit<ContatoModelo, "status"> }[] = [
  { rotulo: "sem responsável nem prazo", base: {} },
  {
    rotulo: "com responsável e prazo",
    base: { responsavel_id: "r-do-contato", proximo_followup: "2026-08-20" },
  },
  { rotulo: "1 verificação de aceite", base: { verificacoes_convite: 1 } },
  {
    rotulo: "no limite de verificações",
    base: { verificacoes_convite: 2, verificacao_convite_em: "2026-07-30T10:00:00Z" },
  },
];

for (const cenario of CENARIOS) {
  test(`modelo idêntico em todo status — ${cenario.rotulo}`, () => {
    for (const status of STATUS_ABORDAGEM_OFICIAIS) {
      for (const c of CONTATOS) {
        const contato: ContatoModelo = { status, ...c.base };
        const noCrm = derivarModeloComercial(contato, cenario.interacoes);
        const naExtensao = ext.derivarModeloComercialExt(contato, cenario.interacoes);
        const onde = `${status} / ${c.rotulo} / ${cenario.rotulo}`;
        // JSON compara conteúdo: objetos criados dentro do `vm` têm outro
        // protótipo e falhariam um deepEqual estrutural mesmo idênticos.
        assert.equal(
          JSON.stringify(naExtensao),
          JSON.stringify(noCrm),
          `modelo divergente em ${onde}`,
        );
        assert.deepEqual(
          [...ext.acoesSugeridasExt(naExtensao)],
          [...acoesSugeridas(noCrm)],
          `ações sugeridas divergentes em ${onde}`,
        );
      }
    }
  });
}

test("apresentação enviada NUNCA conta como abordagem comercial, nos dois lados", () => {
  // Critério de aceitação explícito do produto: apresentar não é abordar.
  for (const status of ["Conectado", "1º MENSAGEM ENVIADA"]) {
    const contato: ContatoModelo = { status };
    const interacoes = [i("apresentacao_enviada", "2026-07-05T10:00:00Z")];
    const noCrm = derivarModeloComercial(contato, interacoes);
    const naExtensao = ext.derivarModeloComercialExt(contato, interacoes);
    assert.equal(
      noCrm.abordagem.ocorreu,
      false,
      `${status}: CRM contou apresentação como abordagem`,
    );
    assert.equal(
      naExtensao.abordagem.ocorreu,
      false,
      `${status}: extensão contou apresentação como abordagem`,
    );
  }
});

test("convite e conexão também não contam como abordagem", () => {
  const contato: ContatoModelo = { status: "Conectado" };
  const interacoes = [
    i("convite_enviado", "2026-07-01T10:00:00Z"),
    i("conexao_aceita", "2026-07-03T10:00:00Z"),
  ];
  assert.equal(derivarModeloComercial(contato, interacoes).abordagem.ocorreu, false);
  assert.equal(ext.derivarModeloComercialExt(contato, interacoes).abordagem.ocorreu, false);
});

test("a extensão nunca inventa data nem responsável a partir do status", () => {
  // Marco derivado do status legado vem sem data e sem responsável — nos dois.
  const contato: ContatoModelo = { status: "1º MENSAGEM ENVIADA" };
  const m = ext.derivarModeloComercialExt(contato, []);
  assert.equal(m.apresentacao.origem, "status");
  assert.equal(m.apresentacao.em, null);
  assert.equal(m.apresentacao.responsavelId, null);
});

// ---------------------------------------------------------------------------
// DIFERENÇA INTENCIONAL: histórico de transições de status (origem "transicao")
// só existe no CRM web.
//
// O CRM web lê `historico_transicoes_status` em lote por página
// (useModeloComercialPagina) para provar fatos que nem o status atual nem uma
// interação conseguem mais atestar sozinhos (ex.: contato que passou por "Em
// nutrição" e depois foi marcado "Perdido" sem nenhuma interação registrada).
//
// A extensão NÃO replica essa consulta: ela observa o LinkedIn ao vivo, uma
// aba/perfil por vez, sem a página/lote que o CRM tem à mão — forçar uma
// segunda consulta em lote ao histórico dentro da extensão duplicaria a
// leitura de auditoria fora do lugar onde ela é usada (o painel do CRM) sem
// ganho real para quem está olhando um perfil individual no LinkedIn. Por
// isso `derivarModeloComercialExt` mantém a assinatura de dois parâmetros
// (contato, interações) e nunca recebe histórico.
//
// Isto está OK e é verificado abaixo, não é um gap esquecido: os testes de
// equivalência acima e abaixo nunca passam histórico para `derivarModeloComercial`
// (lado CRM), então a comparação de paridade nunca exercita a camada
// "transicao" — ela é estrutural e deliberadamente invisível à extensão.
test("extensão não recebe histórico de transições — assinatura tem só (contato, interações), nunca um terceiro parâmetro", () => {
  assert.equal(
    ext.derivarModeloComercialExt.length,
    2,
    "se este teste falhar porque a assinatura ganhou um 3º parâmetro, decida explicitamente: ou a extensão passou a ter acesso em lote ao histórico, ou o parâmetro é vestigial — nunca deixe destravar sem essa decisão",
  );
});

test("origem 'transicao' nunca aparece na saída da extensão — ela só conhece 'evento', 'status' e 'ausente'", () => {
  const contato: ContatoModelo = { status: "Perdido" };
  const m = ext.derivarModeloComercialExt(contato, []);
  for (const marco of [
    m.apresentacao,
    m.abordagem,
    m.resposta,
    m.conexao.aceite,
    m.conexao.convite,
  ]) {
    assert.notEqual(marco.origem, "transicao");
  }
});

// ---------------------------------------------------------------------------
// Registro de interação e verificação de aceite — a extensão monta o MESMO
// payload que o CRM. A gravação está bloqueada hoje, mas o contrato precisa
// estar certo antes de ser liberado: um payload divergente só apareceria
// depois de já ter sujado a base.
// ---------------------------------------------------------------------------

const ENTRADAS_REGISTRO: { rotulo: string; entrada: EntradaRegistroInteracao }[] = [
  {
    rotulo: "completo e válido",
    entrada: {
      contatoId: "c1",
      empresaId: "e1",
      tipo: "apresentacao_enviada",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
      canal: "LinkedIn",
      resumo: "Enviei a apresentação",
      proximaAcao: "Verificar resposta",
      proximoFollowup: "2026-08-12",
    },
  },
  {
    rotulo: "sem responsável — recusa",
    entrada: {
      contatoId: "c1",
      tipo: "apresentacao_enviada",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: null,
    },
  },
  {
    rotulo: "sem contato — recusa",
    entrada: {
      contatoId: "",
      tipo: "apresentacao_enviada",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
    },
  },
  {
    rotulo: "data inválida — recusa",
    entrada: {
      contatoId: "c1",
      tipo: "apresentacao_enviada",
      data: "ontem",
      responsavelId: "r1",
    },
  },
  {
    rotulo: "tipo vazio — recusa",
    entrada: { contatoId: "c1", tipo: "", data: "2026-08-05T12:00:00.000Z", responsavelId: "r1" },
  },
  {
    rotulo: "tipo por alias vira canônico",
    entrada: {
      contatoId: "c1",
      tipo: "Mensagem de apresentação enviada",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
    },
  },
  {
    rotulo: "tipo livre não reconhecido é preservado",
    entrada: {
      contatoId: "c1",
      tipo: "Conversa no corredor",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
    },
  },
  {
    rotulo: "canal vazio fica NULL (nunca inferido)",
    entrada: {
      contatoId: "c1",
      tipo: "resposta_recebida",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
      canal: "   ",
    },
  },
  {
    rotulo: "data retroativa marca o resumo",
    entrada: {
      contatoId: "c1",
      tipo: "reuniao_realizada",
      data: "2026-06-01T10:00:00.000Z",
      responsavelId: "r1",
      resumo: "Reunião antiga",
      dataInformadaPeloUsuario: true,
    },
  },
  {
    rotulo: "follow-up com ISO completo é truncado para o dia",
    entrada: {
      contatoId: "c1",
      tipo: "apresentacao_enviada",
      data: "2026-08-05T12:00:00.000Z",
      responsavelId: "r1",
      proximoFollowup: "2026-08-12T23:30:00.000Z",
    },
  },
];

for (const caso of ENTRADAS_REGISTRO) {
  test(`payload de interação idêntico — ${caso.rotulo}`, () => {
    assert.equal(
      JSON.stringify(
        ext.prepararRegistroInteracaoExt(caso.entrada as unknown as Record<string, unknown>),
      ),
      JSON.stringify(prepararRegistroInteracao(caso.entrada)),
      `payload divergente em: ${caso.rotulo}`,
    );
  });
}

test("chave de idempotência é a mesma nos dois lados", () => {
  const casos: [string, string, string][] = [
    ["c1", "apresentacao_enviada", "2026-08-05T12:00:00.000Z"],
    ["c1", "Mensagem de apresentação enviada", "2026-08-05T23:59:59.000Z"],
    ["c1", "Conversa no corredor", "2026-08-05"],
  ];
  for (const [contato, tipo, data] of casos) {
    assert.equal(
      ext.chaveIdempotenciaInteracaoExt(contato, tipo, data),
      chaveIdempotenciaInteracao(contato, tipo, data),
      `chave divergente para ${tipo}`,
    );
  }
});

test("elegibilidade da verificação de aceite concorda em todo status", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(
      ext.podeRegistrarVerificacaoAceiteExt(status),
      podeRegistrarVerificacaoAceite(status),
      `elegibilidade divergente para "${status}"`,
    );
  }
});

test("teto de verificações (por família) é idêntico entre CRM e extensão", () => {
  for (const status of [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
  ]) {
    assert.equal(
      ext.getMaxVerificacoesAceiteExt(status),
      getMaxVerificacoesAceite(status),
      `teto divergente para "${status}"`,
    );
  }
});

test("patch da verificação de aceite é idêntico em toda contagem, nas duas famílias", () => {
  const AGORA = "2026-08-05T12:00:00.000Z";
  const HOJE = "2026-08-05";
  // Família convite e família agendamento — desde 2026-08-14 as duas têm o
  // MESMO teto (2) e intervalo (sempre +7 no único reagendamento possível),
  // mas continuam com constantes próprias — varrer as duas continua
  // obrigatório para não deixar nenhuma divergir em silêncio no futuro.
  for (const status of [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
  ]) {
    for (const contagem of [0, 1, 2, 3, 7, -1]) {
      const naExtensao = ext.registrarVerificacaoAceiteExt(contagem, status, AGORA, HOJE);
      const noCrm = montarPatchVerificacaoAceite(contagem, status, AGORA, HOJE);
      assert.equal(
        JSON.stringify(naExtensao.patch),
        JSON.stringify(noCrm.patch),
        `patch divergente para "${status}" / contagem ${contagem}`,
      );
      assert.equal(
        JSON.stringify(naExtensao.resultado),
        JSON.stringify(noCrm.resultado),
        `resultado divergente para "${status}" / contagem ${contagem}`,
      );
    }
  }
});

test("estaNaCategoriaEspecialVerificacao concorda entre CRM e extensão em toda contagem/status", () => {
  for (const status of [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
  ]) {
    for (const contagem of [0, 1, 2, 3, 7]) {
      assert.equal(
        ext.estaNaCategoriaEspecialVerificacaoExt(contagem, status),
        estaNaCategoriaEspecialVerificacao(contagem, status),
        `"${status}" / contagem ${contagem}`,
      );
    }
  }
});

test("rótulo com prazo da verificação de aceite é idêntico entre CRM e extensão em toda contagem/status — nunca inferido do texto do botão", () => {
  for (const status of [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
  ]) {
    for (const contagem of [0, 1, 2, 3]) {
      assert.equal(
        ext.getRotuloVerificacaoAceiteComPrazoExt(status, contagem),
        getRotuloVerificacaoAceiteComPrazo(status, contagem),
        `"${status}" / contagem ${contagem}`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// verificacaoAceiteDevida — REGRA CENTRAL ÚNICA de "etapa devida agora"
// (auditoria de 2026-09-03). Prova que CRM e extensão concordam em toda
// combinação de status/contagem/data — o gate que faltava no botão manual da
// extensão ("Ainda não aceitou"/"Ainda sem confirmação", content.js), que
// antes só olhava status+teto e permitia consumir etapa antes da hora.
// ---------------------------------------------------------------------------

test("verificacaoAceiteDevida concorda entre CRM e extensão em toda combinação de status/contagem/data", () => {
  const HOJE = "2026-09-03";
  const STATUS = [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
    "Conectado",
    "Em nutrição",
    "Não conectado",
  ];
  const DATAS = [null, "2026-09-01", "2026-09-03", "2026-09-03T08:00:00.000Z", "2026-09-05"];
  for (const status of STATUS) {
    for (const contagem of [0, 1, 2, 3]) {
      for (const proximo_followup of DATAS) {
        const contato = { status, verificacoes_convite: contagem, proximo_followup };
        assert.equal(
          ext.verificacaoAceiteDevidaGeralExt(contato, HOJE),
          verificacaoAceiteDevida(contato, HOJE),
          `"${status}" / contagem ${contagem} / followup ${proximo_followup}`,
        );
      }
    }
  }
});

test("verificacaoAceiteDevida: clique repetido no mesmo dia nunca muda o resultado (idempotente por data, nunca por contagem de clique)", () => {
  const contato = {
    status: "Convite enviado",
    verificacoes_convite: 0,
    proximo_followup: "2026-09-03",
  };
  const HOJE = "2026-09-03";
  const primeira = verificacaoAceiteDevida(contato, HOJE);
  const segunda = verificacaoAceiteDevida(contato, HOJE);
  assert.equal(primeira, true);
  assert.equal(segunda, true);
  assert.equal(ext.verificacaoAceiteDevidaGeralExt(contato, HOJE), primeira);
});

test("verificacaoAceiteDevida: false quando o follow-up ainda não chegou (reprodução exata do bug — clicar cedo não pode consumir etapa)", () => {
  const contato = {
    status: "Convite enviado",
    verificacoes_convite: 0,
    proximo_followup: "2026-09-10",
  };
  const HOJE = "2026-09-03";
  assert.equal(verificacaoAceiteDevida(contato, HOJE), false);
  assert.equal(ext.verificacaoAceiteDevidaGeralExt(contato, HOJE), false);
});

test("verificacaoAceiteDevida: false para status fora das duas famílias (ex.: Em nutrição nunca gera verificação)", () => {
  const contato = {
    status: "Em nutrição",
    verificacoes_convite: 0,
    proximo_followup: "2026-09-01",
  };
  assert.equal(verificacaoAceiteDevida(contato, "2026-09-03"), false);
  assert.equal(ext.verificacaoAceiteDevidaGeralExt(contato, "2026-09-03"), false);
});

test("verificacaoAceiteDevida: false quando já esgotou o teto da família (categoria especial não reabre)", () => {
  const contato = {
    status: "Em agendamento",
    verificacoes_convite: 2,
    proximo_followup: "2026-09-01",
  };
  assert.equal(verificacaoAceiteDevida(contato, "2026-09-03"), false);
  assert.equal(ext.verificacaoAceiteDevidaGeralExt(contato, "2026-09-03"), false);
});

// ---------------------------------------------------------------------------
// Registro PROSPECTIVO de execução de cadência (fechamento de 2026-08-25) —
// mesmo vocabulário de tipo técnico nos dois lados. Divergência aqui
// contaminaria derivarModeloComercial(Ext). A gravação em si (incluindo
// `prazo_anterior`, coluna própria de `interacoes` desde a versão atômica)
// acontece dentro das RPCs Postgres, nunca mais em JS/TS de cada lado — nada
// a comparar aqui além do vocabulário e do rótulo.
// ---------------------------------------------------------------------------

test("vocabulário de tipos técnicos de execução de cadência é idêntico entre CRM e extensão", () => {
  assert.deepEqual(
    [...ext.TIPOS_EVENTO_EXECUCAO_CADENCIA_EXT],
    [...TIPOS_EVENTO_EXECUCAO_CADENCIA],
  );
  const grafias = [
    ...TIPOS_EVENTO_EXECUCAO_CADENCIA,
    "apresentacao_enviada",
    "Outro",
    null,
    undefined,
    "",
  ];
  for (const tipo of grafias) {
    assert.equal(
      ext.isEventoExecucaoCadenciaExt(tipo),
      isEventoExecucaoCadencia(tipo),
      `isEventoExecucaoCadencia divergente para "${tipo}"`,
    );
  }
});

test("rótulo humano dos tipos técnicos de execução de cadência é idêntico entre CRM e extensão, e nunca é confundido com marco comercial", () => {
  for (const tipo of TIPOS_EVENTO_EXECUCAO_CADENCIA) {
    assert.equal(
      ext.reconhecerEventoComercialExt(tipo),
      reconhecerEventoComercial(tipo),
      `"${tipo}" não pode ser reconhecido como marco comercial`,
    );
    assert.equal(
      ext.rotuloTipoInteracaoExt(tipo),
      rotuloTipoInteracao(tipo),
      `rótulo divergente para "${tipo}"`,
    );
    assert.notEqual(
      rotuloTipoInteracao(tipo),
      tipo,
      `"${tipo}" caiu no fallback genérico (slug cru) em vez de um rótulo humano`,
    );
  }
});
