// ---------------------------------------------------------------------------
// Testes do registro de interação canônica — ver src/lib/crm/registrarInteracao.ts.
//
// As duas regras que mais importam: sem responsável NÃO grava, e canal não é
// inventado. A base atual tem 3.063 contatos sem responsável justamente porque
// algum fluxo aceitou gravar sem ele.
//
// Rodar: npx tsx --test src/lib/crm/registrarInteracao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ACOES_RAPIDAS,
  LABEL_ACAO_RAPIDA,
  prepararRegistroInteracao,
  chaveIdempotenciaInteracao,
  jaRegistradaHoje,
  proximaAcaoSugerida,
  acaoRapidaValida,
  acoesRapidasForaDoVocabulario,
  normalizarParaData,
  MARCA_DATA_MANUAL,
  temMarcaDataManual,
  resumoSemMarcaDataManual,
} from "./registrarInteracao";
import { derivarModeloComercial } from "./modeloComercial";

const BASE = {
  contatoId: "c1",
  tipo: "apresentacao_enviada",
  data: "2026-08-05T14:00:00.000Z",
  responsavelId: "r1",
};

// ---------------------------------------------------------------------------
// Responsável obrigatório
// ---------------------------------------------------------------------------

test("sem responsável a ação é BLOQUEADA, nunca gravada com fallback", () => {
  for (const semResp of [null, undefined, "", "   "]) {
    const r = prepararRegistroInteracao({ ...BASE, responsavelId: semResp });
    assert.equal(r.ok, false);
    if (!r.ok) {
      assert.equal(r.campo, "responsavel");
      assert.match(r.erro, /respons[áa]vel/i);
    }
  }
});

test("com responsável válido o payload sai completo", () => {
  const r = prepararRegistroInteracao(BASE);
  assert.equal(r.ok, true);
  if (r.ok) {
    assert.equal(r.payload.contato_id, "c1");
    assert.equal(r.payload.responsavel_id, "r1");
    assert.equal(r.payload.tipo, "apresentacao_enviada");
  }
});

// ---------------------------------------------------------------------------
// Não inventar canal nem data
// ---------------------------------------------------------------------------

test("canal ausente fica NULL — nunca deduzido do cadastro", () => {
  const r = prepararRegistroInteracao(BASE);
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.payload.canal, null);
});

test("canal escolhido pelo usuário é preservado", () => {
  const r = prepararRegistroInteracao({ ...BASE, canal: "LinkedIn" });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.payload.canal, "LinkedIn");
});

test("data inválida é recusada, não substituída por hoje", () => {
  for (const d of ["", "ontem", "32/13/2026"]) {
    const r = prepararRegistroInteracao({ ...BASE, data: d });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.campo, "data");
  }
});

test("registro retrospectivo é marcado no resumo", () => {
  const r = prepararRegistroInteracao({
    ...BASE,
    resumo: "Enviado na semana passada",
    dataInformadaPeloUsuario: true,
  });
  assert.equal(r.ok, true);
  if (r.ok) assert.match(r.payload.resumo ?? "", /data informada manualmente/);
});

// ---------------------------------------------------------------------------
// Idempotência (duplo clique)
// ---------------------------------------------------------------------------

test("mesma ação no mesmo dia gera a MESMA chave, mesmo com horas diferentes", () => {
  const a = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-05T09:00:00Z");
  const b = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-05T17:30:00Z");
  assert.equal(a, b, "duplo clique não pode gerar duas interações");
});

test("dia diferente é fato diferente e continua permitido", () => {
  const a = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-05T09:00:00Z");
  const b = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-06T09:00:00Z");
  assert.notEqual(a, b);
});

test("a chave aceita alias e canônico como o mesmo evento", () => {
  const a = chaveIdempotenciaInteracao("c1", "Mensagem de apresentação enviada", "2026-08-05");
  const b = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-05");
  assert.equal(a, b);
});

test("jaRegistradaHoje detecta o duplicado antes de gravar", () => {
  const existentes = [
    { contato_id: "c1", tipo: "apresentacao_enviada", data: "2026-08-05T09:00:00Z" },
  ];
  const chave = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-05T18:00:00Z");
  assert.equal(jaRegistradaHoje(existentes, chave), true);
  const outroDia = chaveIdempotenciaInteracao("c1", "apresentacao_enviada", "2026-08-06");
  assert.equal(jaRegistradaHoje(existentes, outroDia), false);
});

// ---------------------------------------------------------------------------
// Vocabulário e próxima ação
// ---------------------------------------------------------------------------

test("toda ação rápida é um evento canônico conhecido", () => {
  assert.deepEqual(acoesRapidasForaDoVocabulario(), []);
  for (const a of ACOES_RAPIDAS) {
    assert.ok(LABEL_ACAO_RAPIDA[a], `ação sem rótulo: ${a}`);
    assert.equal(acaoRapidaValida(a), true);
  }
});

test("acaoRapidaValida recusa tipo que não é ação rápida", () => {
  assert.equal(acaoRapidaValida("portfolio_solicitado"), false);
  assert.equal(acaoRapidaValida("qualquer coisa"), false);
});

test("cada ação sugere a próxima ação coerente", () => {
  assert.match(proximaAcaoSugerida("apresentacao_enviada") ?? "", /resposta da apresenta/i);
  assert.match(proximaAcaoSugerida("abordagem_comercial_enviada") ?? "", /resposta da abordagem/i);
  assert.match(proximaAcaoSugerida("reuniao_agendada") ?? "", /Preparar reuni/i);
  // Evento sem próximo passo óbvio não força um.
  assert.equal(proximaAcaoSugerida("material_enviado"), null);
});

// ---------------------------------------------------------------------------
// Efeito no modelo derivado: a interação PRECEDE o status legado
// ---------------------------------------------------------------------------

test("interação registrada muda o modelo mesmo com status legado atrasado", () => {
  const antes = derivarModeloComercial({ status: "Conectado" }, []);
  assert.equal(antes.apresentacao.ocorreu, false);
  assert.equal(antes.apresentacao.origem, "ausente");

  const r = prepararRegistroInteracao(BASE);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const depois = derivarModeloComercial({ status: "Conectado" }, [
    { tipo: r.payload.tipo, data: r.payload.data, responsavel_id: r.payload.responsavel_id },
  ]);
  assert.equal(depois.apresentacao.ocorreu, true);
  assert.equal(depois.apresentacao.origem, "evento", "evento tem precedência sobre status");
  assert.equal(depois.apresentacao.responsavelId, "r1");
  // E continua NÃO sendo abordagem comercial.
  assert.equal(depois.abordagem.ocorreu, false);
});

test("abordagem registrada avança a situação sem tocar no status legado", () => {
  const r = prepararRegistroInteracao({ ...BASE, tipo: "abordagem_comercial_enviada" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  const m = derivarModeloComercial({ status: "1º MENSAGEM ENVIADA" }, [
    { tipo: r.payload.tipo, data: r.payload.data, responsavel_id: "r1" },
  ]);
  assert.equal(m.abordagem.ocorreu, true);
  assert.equal(m.situacao, "Abordado");
  assert.equal(m.situacaoOrigem, "evento");
});

// ---------------------------------------------------------------------------
// Próxima ação e prazo (Fase 2) — e a coluna DATE do banco
// ---------------------------------------------------------------------------

test("proximo_followup é normalizado para DATE (a coluna não é timestamptz)", () => {
  // `interacoes.proximo_followup` é DATE. ISO completo funcionaria por coerção,
  // mas trunca em silêncio e vira dia errado perto da meia-noite com fuso.
  assert.equal(normalizarParaData("2026-08-12T23:30:00.000Z"), "2026-08-12");
  assert.equal(normalizarParaData("2026-08-12"), "2026-08-12");
  assert.equal(normalizarParaData(""), null);
  assert.equal(normalizarParaData(null), null);
  assert.equal(normalizarParaData("amanhã"), null, "texto livre não vira data");
});

test("próxima ação e prazo entram no payload sem inventar nada", () => {
  const r = prepararRegistroInteracao({
    ...BASE,
    proximaAcao: "Verificar resposta da apresentação",
    proximoFollowup: "2026-08-12T00:00:00.000Z",
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.payload.proxima_acao, "Verificar resposta da apresentação");
  assert.equal(r.payload.proximo_followup, "2026-08-12");
});

test("sem próxima ação informada, o payload NÃO inventa uma", () => {
  const r = prepararRegistroInteracao(BASE);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.payload.proxima_acao, null, "sugestão é da UI, não do payload");
  assert.equal(r.payload.proximo_followup, null, "prazo nunca é inventado");
});

test("registro histórico pode ficar sem próxima ação — não é erro", () => {
  const r = prepararRegistroInteracao({
    ...BASE,
    tipo: "reuniao_realizada",
    data: "2026-06-01T10:00:00.000Z",
    dataInformadaPeloUsuario: true,
  });
  assert.equal(r.ok, true, "evento antigo sem próximo passo continua válido");
});

test("resumo vazio com data manual ainda registra a marca de retroativo", () => {
  const r = prepararRegistroInteracao({ ...BASE, dataInformadaPeloUsuario: true });
  assert.equal(r.ok, true);
  if (r.ok) assert.equal(r.payload.resumo, MARCA_DATA_MANUAL);
});

// ---------------------------------------------------------------------------
// Marca de data manual: quem GRAVA e quem LÊ precisam usar a mesma string.
// Se divergirem, a tela de auditoria mostra um registro retroativo como se
// tivesse sido capturado ao vivo — o erro exatamente inverso do que a marca
// existe para evitar.
// ---------------------------------------------------------------------------

test("o que prepararRegistroInteracao grava, temMarcaDataManual reconhece", () => {
  const r = prepararRegistroInteracao({
    ...BASE,
    resumo: "Retomou apos o congresso",
    dataInformadaPeloUsuario: true,
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(temMarcaDataManual(r.payload.resumo), true);
  assert.equal(resumoSemMarcaDataManual(r.payload.resumo), "Retomou apos o congresso");
});

test("registro capturado na hora NAO recebe a marca", () => {
  const r = prepararRegistroInteracao({ ...BASE, resumo: "Ligacao rapida" });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(temMarcaDataManual(r.payload.resumo), false);
  assert.equal(resumoSemMarcaDataManual(r.payload.resumo), "Ligacao rapida");
});

test("resumo nulo/vazio nao acusa marca nem quebra", () => {
  assert.equal(temMarcaDataManual(null), false);
  assert.equal(temMarcaDataManual(undefined), false);
  assert.equal(temMarcaDataManual(""), false);
  assert.equal(resumoSemMarcaDataManual(null), "");
});

test("resumo que era so a marca fica vazio ao ser limpo, nunca com sobra", () => {
  assert.equal(resumoSemMarcaDataManual(MARCA_DATA_MANUAL), "");
});
