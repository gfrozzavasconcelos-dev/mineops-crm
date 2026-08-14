// ---------------------------------------------------------------------------
// Testes da regra pura "Verificações sem aceite" — ver
// src/lib/crm/verificacoesAceite.ts. Nenhuma dependência de rede/Supabase.
//
// Régua da família CONVITE redefinida em 2026-08-14 (pedido explícito do
// usuário, cobrindo CRM + extensão de ponta a ponta — supersede a rodada de
// 2026-08-11, que tinha introduzido uma 3ª verificação só para esta
// família): volta a 2 verificações (+2 auto na entrada do status, +7 na
// única confirmação de "ainda sem retorno"), mesmo teto/intervalo já usado
// pela família agendamento desde sempre. As duas famílias hoje têm o MESMO
// teto/intervalo, mas continuam com constantes/testes PRÓPRIOS — nada aqui
// assume que vão continuar iguais.
//
// Rodar: npx tsx --test src/lib/crm/verificacoesAceite.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  registrarVerificacaoAceite,
  estaNaCategoriaEspecialVerificacao,
  reiniciarVerificacaoAceite,
  podeRegistrarVerificacaoAceite,
  montarPatchVerificacaoAceite,
  getMaxVerificacoesAceite,
  getIntervaloProximaVerificacaoAceite,
  getRotuloVerificacaoAceite,
  getRotuloVerificacaoAceiteComPrazo,
  MAX_VERIFICACOES_ACEITE_CONVITE,
  MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
  contatoTemAcaoPendente,
  contatoTemFollowupVencido,
  contatoTemFollowupHoje,
  getAtividadesVencidas,
  getAtividadesDoDia,
  contatoEhVerificacaoAceite,
  contatoTemVerificacaoAceiteVencida,
  contatoTemFollowupComercialVencido,
  contatoTemVerificacaoAceiteHoje,
  contatoTemFollowupComercialHoje,
  getVerificacoesAceiteVencidas,
  getFollowupsComerciaisVencidos,
} from "./verificacoesAceite";
import {
  calcularProximoFollowupPorStatus,
  getRotuloReagendarCadencia,
  DIAS_1A_VERIFICACAO_ACEITE,
  DIAS_2A_VERIFICACAO_ACEITE,
  DIAS_CADENCIA_AGENDAMENTO,
  somarDias,
  hojeISO,
  isFollowupVencido,
} from "./atividades";

const CONVITE = "Convite enviado";
const AGENDAMENTO = "Em agendamento";

test("MAX_VERIFICACOES_ACEITE_CONVITE é 2 (era 3 na rodada de 2026-08-11 — revertido em 2026-08-14)", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE_CONVITE, 2);
  assert.equal(getMaxVerificacoesAceite(CONVITE), 2);
  assert.equal(getMaxVerificacoesAceite("Não aceitou"), 2);
});

test("MAX_VERIFICACOES_ACEITE_AGENDAMENTO continua 2 — sempre foi", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE_AGENDAMENTO, 2);
  assert.equal(getMaxVerificacoesAceite(AGENDAMENTO), 2);
  assert.equal(getMaxVerificacoesAceite("Apresentação enviada"), 2);
});

// ---------------------------------------------------------------------------
// FAMÍLIA CONVITE — 1ª verificação sem aceite reagenda +7 (2ª e última), 2ª
// sem aceite encerra (nunca uma 3ª).
// ---------------------------------------------------------------------------

test("1ª verificação (convite): 0 -> 1, exige nova data (a 2ª e última), permanece no fluxo normal", () => {
  const r = registrarVerificacaoAceite(0, CONVITE);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
});

test("2ª (e última) verificação (convite): 1 -> 2, NÃO exige nova data, encerra a cadência", () => {
  const r = registrarVerificacaoAceite(1, CONVITE);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("NÃO EXISTE terceira verificação (convite): já em 2, registrar de novo continua 2 e terminal", () => {
  const r = registrarVerificacaoAceite(2, CONVITE);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("intervalo da próxima verificação (convite): sempre +7 dias — a 1ª verificação em si já foi agendada com +2 na entrada do status", () => {
  assert.equal(getIntervaloProximaVerificacaoAceite(CONVITE, 0), DIAS_2A_VERIFICACAO_ACEITE);
  assert.equal(DIAS_1A_VERIFICACAO_ACEITE, 2);
  assert.equal(DIAS_2A_VERIFICACAO_ACEITE, 7);
});

// ---------------------------------------------------------------------------
// FAMÍLIA AGENDAMENTO — 1ª sem aceite +7, 2ª sem aceite encerra. Mesma forma
// da família convite desde 2026-08-14, mas com constante própria.
// ---------------------------------------------------------------------------

test("1ª verificação (agendamento): 0 -> 1, exige nova data +7 dias", () => {
  const r = registrarVerificacaoAceite(0, AGENDAMENTO);
  assert.equal(r.novaContagem, 1);
  assert.equal(r.exigeNovaData, true);
  assert.equal(r.moverParaCategoriaEspecial, false);
  assert.equal(getIntervaloProximaVerificacaoAceite(AGENDAMENTO, 0), DIAS_CADENCIA_AGENDAMENTO);
});

test("2ª (e última) verificação (agendamento): 1 -> 2, NÃO exige nova data, encerra", () => {
  const r = registrarVerificacaoAceite(1, AGENDAMENTO);
  assert.equal(r.novaContagem, 2);
  assert.equal(r.exigeNovaData, false);
  assert.equal(r.moverParaCategoriaEspecial, true);
});

test("'Apresentação enviada' (legada desde 2026-08-11) continua na família agendamento, mesmo teto/intervalo de 'Em agendamento'", () => {
  assert.equal(
    getMaxVerificacoesAceite("Apresentação enviada"),
    getMaxVerificacoesAceite(AGENDAMENTO),
  );
  assert.equal(
    getIntervaloProximaVerificacaoAceite("Apresentação enviada", 0),
    getIntervaloProximaVerificacaoAceite(AGENDAMENTO, 0),
  );
});

test("nenhuma contagem, em nenhuma família, ultrapassa o teto da própria família", () => {
  for (const status of [CONVITE, AGENDAMENTO]) {
    const max = getMaxVerificacoesAceite(status);
    for (const atual of [0, 1, 2, 3, 4, 99]) {
      const r = registrarVerificacaoAceite(atual, status);
      assert.ok(r.novaContagem <= max, `"${status}" atual=${atual} não pode passar de ${max}`);
    }
  }
});

test("dado legado acima do teto da família continua terminal, sem escrita no banco", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(2, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(4, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(2, AGENDAMENTO), true);
  assert.equal(
    registrarVerificacaoAceite(4, CONVITE).novaContagem,
    MAX_VERIFICACOES_ACEITE_CONVITE,
  );
});

test("nunca lança e nunca devolve valor inválido para entrada corrompida", () => {
  assert.equal(registrarVerificacaoAceite(-5, CONVITE).novaContagem, 1);
  assert.equal(
    registrarVerificacaoAceite(999, CONVITE).novaContagem,
    MAX_VERIFICACOES_ACEITE_CONVITE,
  );
  assert.equal(registrarVerificacaoAceite(Number.NaN, CONVITE).novaContagem, 1);
});

test("estaNaCategoriaEspecialVerificacao: só true a partir do teto da PRÓPRIA família", () => {
  assert.equal(estaNaCategoriaEspecialVerificacao(0, CONVITE), false);
  assert.equal(
    estaNaCategoriaEspecialVerificacao(1, CONVITE),
    false,
    "convite: 1 ainda é ativa, teto é 2",
  );
  assert.equal(estaNaCategoriaEspecialVerificacao(2, CONVITE), true);
  assert.equal(estaNaCategoriaEspecialVerificacao(1, AGENDAMENTO), false);
  assert.equal(
    estaNaCategoriaEspecialVerificacao(2, AGENDAMENTO),
    true,
    "agendamento: teto continua 2",
  );
});

test("os rótulos de reagendamento simples (getRotuloReagendarCadencia) continuam status-only, inalterados — fallback de quando a verificação estiver indisponível", () => {
  assert.match(getRotuloReagendarCadencia(CONVITE) ?? "", /\+2 dias/);
  assert.match(getRotuloReagendarCadencia("Não aceitou") ?? "", /\+7 dias/);
});

test("'Conectado' continua sem prazo automático (nunca inventa data para a apresentação)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-08-04"), null);
});

test("reiniciarVerificacaoAceite: sempre volta a 0 (nunca decrementa parcialmente)", () => {
  assert.equal(reiniciarVerificacaoAceite(), 0);
});

test("podeRegistrarVerificacaoAceite: 'Convite enviado' e 'Não aceitou' são elegíveis", () => {
  assert.equal(podeRegistrarVerificacaoAceite(CONVITE), true);
  assert.equal(podeRegistrarVerificacaoAceite("Não aceitou"), true);
});

test("podeRegistrarVerificacaoAceite: status de mensagem (1º/2º MENSAGEM ENVIADA) nunca é elegível — reagendamento simples continua não contando", () => {
  assert.equal(podeRegistrarVerificacaoAceite("1º MENSAGEM ENVIADA"), false);
  assert.equal(podeRegistrarVerificacaoAceite("2º MENSAGEM ENVIADA"), false);
});

test("podeRegistrarVerificacaoAceite: qualquer outro status (Conectado, Em conversa, Não abordado) nunca é elegível", () => {
  assert.equal(podeRegistrarVerificacaoAceite("Conectado"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Em conversa"), false);
  assert.equal(podeRegistrarVerificacaoAceite("Não abordado"), false);
});

// ---------------------------------------------------------------------------
// RÓTULO COM PRAZO — texto único exibido pela UI: nunca "+7" na última
// verificação de cada família.
// ---------------------------------------------------------------------------

test("rótulo com prazo (convite): 1ª = +7 dias (2ª e última), depois = encerramento, nunca +7 na última", () => {
  assert.equal(
    getRotuloVerificacaoAceiteComPrazo(CONVITE, 0),
    "Ainda não aceitou — reagendar +7 dias",
  );
  const ultimo = getRotuloVerificacaoAceiteComPrazo(CONVITE, 1);
  assert.ok(
    !ultimo.includes("+7 dias"),
    "a última verificação nunca promete um prazo que não existe",
  );
  assert.match(ultimo, /encerra/);
});

test("rótulo com prazo (agendamento): 1ª = +7 dias, 2ª = encerramento — nunca mostra +2 (família nunca teve esse intervalo)", () => {
  assert.equal(
    getRotuloVerificacaoAceiteComPrazo(AGENDAMENTO, 0),
    "Ainda sem confirmação — reagendar +7 dias",
  );
  const ultimo = getRotuloVerificacaoAceiteComPrazo(AGENDAMENTO, 1);
  assert.ok(!ultimo.includes("+7 dias"));
  assert.match(ultimo, /encerra/);
});

test("getRotuloVerificacaoAceite dá um rótulo específico por família, nunca 'Ainda não aceitou' fora do contexto de convite", () => {
  assert.equal(getRotuloVerificacaoAceite(CONVITE), "Ainda não aceitou");
  assert.equal(getRotuloVerificacaoAceite(AGENDAMENTO), "Ainda sem confirmação");
  assert.equal(getRotuloVerificacaoAceite("Apresentação enviada"), "Ainda sem resposta");
  assert.equal(
    getRotuloVerificacaoAceite("Em nutrição"),
    null,
    "'Em nutrição' não é elegível — não tem cadência para verificar",
  );
});

// ---------------------------------------------------------------------------
// PATCH ENVIADO AO BANCO — revalidação determinística da regra.
//
// Antes, o patch era montado dentro da mutation (useAtividadesData) e só dava
// para conferir lendo o código. Estes testes afirmam o efeito da ação sem
// escrever em nenhum contato real: nem no banco de produção, nem em fixture
// nenhuma.
// ---------------------------------------------------------------------------

const AGORA = "2026-08-05T12:00:00.000Z";
const HOJE = "2026-08-05";

test("1ª verificação (convite): grava contagem 1, carimba a data e empurra o follow-up +7 dias (2ª e última)", () => {
  const { resultado, patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE);
  assert.equal(resultado.novaContagem, 1);
  assert.equal(patch.verificacoes_convite, 1);
  assert.equal(patch.verificacao_convite_em, AGORA);
  assert.equal(patch.proximo_followup, somarDias(HOJE, 7));
});

test("2ª (e última) verificação (convite) NÃO empurra o follow-up — encerra a cadência", () => {
  // Empurrar aqui manteria o contato pendente para sempre — é justamente o
  // volume de atrasadas que o teto da família veio eliminar.
  const { resultado, patch } = montarPatchVerificacaoAceite(1, CONVITE, AGORA, HOJE);
  assert.equal(resultado.novaContagem, MAX_VERIFICACOES_ACEITE_CONVITE);
  assert.equal(resultado.moverParaCategoriaEspecial, true);
  assert.equal("proximo_followup" in patch, false, "a última verificação não reagenda nada");
});

test("1ª (e última) verificação (agendamento) empurra +7; 2ª não empurra nada", () => {
  const primeira = montarPatchVerificacaoAceite(0, AGENDAMENTO, AGORA, HOJE);
  assert.equal(primeira.patch.proximo_followup, somarDias(HOJE, 7));
  const segunda = montarPatchVerificacaoAceite(1, AGENDAMENTO, AGORA, HOJE);
  assert.equal("proximo_followup" in segunda.patch, false);
  assert.equal(segunda.resultado.moverParaCategoriaEspecial, true);
});

test("já no teto da família: o patch não incrementa além do máximo", () => {
  const { patch } = montarPatchVerificacaoAceite(
    MAX_VERIFICACOES_ACEITE_CONVITE,
    CONVITE,
    AGORA,
    HOJE,
  );
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE_CONVITE);
  assert.equal("proximo_followup" in patch, false);
});

test("dado legado acima do teto volta ao teto da família, nunca cresce", () => {
  const { patch } = montarPatchVerificacaoAceite(7, CONVITE, AGORA, HOJE);
  assert.equal(patch.verificacoes_convite, MAX_VERIFICACOES_ACEITE_CONVITE);
});

test("o patch NUNCA altera o status do contato", () => {
  // Verificação de aceite responde "ainda não aceitou", não "avançou de etapa".
  // Mexer no status aqui faria a cadência pular etapa sem ninguém pedir.
  for (const contagem of [0, 1, 2]) {
    const { patch } = montarPatchVerificacaoAceite(contagem, CONVITE, AGORA, HOJE);
    assert.equal("status" in patch, false, `contagem ${contagem} não pode mexer no status`);
  }
});

test("o patch só toca as três colunas previstas", () => {
  const { patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE);
  assert.deepEqual(Object.keys(patch).sort(), [
    "proximo_followup",
    "verificacao_convite_em",
    "verificacoes_convite",
  ]);
});

test("hoje tem default (hojeISO()) — determinístico só quando o teste passa o 4º parâmetro", () => {
  const { patch } = montarPatchVerificacaoAceite(0, CONVITE, AGORA);
  assert.equal(typeof patch.proximo_followup, "string");
  assert.match(patch.proximo_followup as string, /^\d{4}-\d{2}-\d{2}$/);
});

test("duas chamadas seguidas a partir do MESMO estado produzem o MESMO patch", () => {
  // Idempotência por construção: clique duplo ou retry não pode virar duas
  // verificações. A trava real contra concorrência é o
  // `.eq("verificacoes_convite", contagemAtual)` da mutation; aqui garante-se
  // que o lado puro nunca contribui para um incremento duplo.
  const a = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE).patch;
  const b = montarPatchVerificacaoAceite(0, CONVITE, AGORA, HOJE).patch;
  assert.deepEqual(a, b);
});

test("a sequência completa (convite) termina em 2 e para", () => {
  let contagem = 0;
  const historico: number[] = [];
  for (let i = 0; i < 6; i++) {
    const { resultado } = montarPatchVerificacaoAceite(contagem, CONVITE, AGORA, HOJE);
    contagem = resultado.novaContagem;
    historico.push(contagem);
  }
  assert.deepEqual(historico, [1, 2, 2, 2, 2, 2], "nunca existe uma 3ª verificação");
});

test("a sequência completa (agendamento) termina em 2 e para", () => {
  let contagem = 0;
  const historico: number[] = [];
  for (let i = 0; i < 5; i++) {
    const { resultado } = montarPatchVerificacaoAceite(contagem, AGENDAMENTO, AGORA, HOJE);
    contagem = resultado.novaContagem;
    historico.push(contagem);
  }
  assert.deepEqual(historico, [1, 2, 2, 2, 2], "continua sem uma 3ª verificação nesta família");
});

// ---------------------------------------------------------------------------
// contatoTemFollowupVencido / contatoTemFollowupHoje / contatoTemAcaoPendente
// — movidas de atividades.ts em 2026-08-14 (aquele módulo não pode importar
// estaNaCategoriaEspecialVerificacao daqui sem criar ciclo, e a régua "há
// ação pendente" agora depende dos dois lados). Causa raiz original
// (2026-08-13): Empresa/Contatos comparavam `proximo_followup` com hoje
// isoladamente, sem checar se o contato ainda tem ação pendente
// (getTipoAtividadeContato) — um contato Perdido/Ganho/Cliente/"Em nutrição"
// podia carregar uma data histórica nunca limpa. Estendida em 2026-08-14:
// getTipoAtividadeContato isoladamente não sabe que a verificação de aceite
// NUNCA muda o status — um contato já em "Verificações sem aceite" continua
// "Convite enviado"/"Em agendamento" e, sem esta extensão, seguiria contando
// como pendência a data antiga que a ÚLTIMA verificação de propósito não
// reagenda (bug real corrigido nesta tarefa).
// ---------------------------------------------------------------------------

const DATA_HOJE = hojeISO();
const DATA_ONTEM = somarDias(DATA_HOJE, -1);

test("contatoTemFollowupVencido: 'Perdido' com proximo_followup antigo NUNCA é atrasado — mesma régua de /atividades-atrasadas", () => {
  const contato = { status: "Perdido", proximo_followup: DATA_ONTEM };
  assert.equal(isFollowupVencido(contato), true, "a data em si está no passado");
  assert.equal(contatoTemFollowupVencido(contato), false, "mas 'Perdido' não tem ação pendente");
});

test("contatoTemFollowupVencido: 'Ganho' e o legado 'Cliente' com data antiga também nunca são atrasados", () => {
  assert.equal(contatoTemFollowupVencido({ status: "Ganho", proximo_followup: DATA_ONTEM }), false);
  assert.equal(contatoTemFollowupVencido({ status: "Cliente", proximo_followup: DATA_ONTEM }), false);
});

test("contatoTemFollowupVencido: 'Em nutrição' com data manual antiga nunca é atrasado (nunca tem cadência automática)", () => {
  const contato = { status: "Em nutrição", proximo_followup: DATA_ONTEM };
  assert.equal(contatoTemFollowupVencido(contato), false);
});

test("contatoTemFollowupVencido: contato ATIVO ('Convite enviado', ainda dentro do teto) com data antiga continua atrasado normalmente", () => {
  const contato = { status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 };
  assert.equal(contatoTemFollowupVencido(contato), true);
});

test("contatoTemFollowupVencido: 'Convite enviado' já no teto de verificações NUNCA é atrasado, mesmo com data antiga que a última verificação não limpou (bug real corrigido em 2026-08-14)", () => {
  const contato = { status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: MAX_VERIFICACOES_ACEITE_CONVITE };
  assert.equal(isFollowupVencido(contato), true, "a data em si está no passado");
  assert.equal(
    contatoTemFollowupVencido(contato),
    false,
    "já esgotou o teto — está em 'Verificações sem aceite', não é atividade atrasada normal",
  );
});

test("contatoTemFollowupHoje: mesma extensão para 'hoje' — 'Em agendamento' no teto não conta, mesmo status ainda ativo abaixo do teto conta", () => {
  assert.equal(
    contatoTemFollowupHoje({ status: "Em agendamento", proximo_followup: DATA_HOJE, verificacoes_convite: MAX_VERIFICACOES_ACEITE_AGENDAMENTO }),
    false,
  );
  assert.equal(
    contatoTemFollowupHoje({ status: "Em agendamento", proximo_followup: DATA_HOJE, verificacoes_convite: 0 }),
    true,
  );
  assert.equal(contatoTemFollowupHoje({ status: "Perdido", proximo_followup: DATA_HOJE }), false);
  assert.equal(contatoTemFollowupHoje({ status: "Conectado", proximo_followup: DATA_HOJE }), true);
});

test("contatoTemFollowupVencido/Hoje: sem proximo_followup é sempre false, independente do status ou contagem", () => {
  assert.equal(contatoTemFollowupVencido({ status: "Convite enviado", proximo_followup: null }), false);
  assert.equal(contatoTemFollowupHoje({ status: "Convite enviado", proximo_followup: null }), false);
});

test("contatoTemAcaoPendente: contato sem verificacoes_convite no objeto (coluna não selecionada) assume 0 — nunca quebra, nunca finge estar em 'Verificações sem aceite' por engano", () => {
  assert.equal(contatoTemAcaoPendente({ status: "Convite enviado" }), true);
});

test("getAtividadesVencidas/getAtividadesDoDia: contato encerrado OU já em 'Verificações sem aceite' com data antiga nunca aparece na lista, mesmo junto de um contato ativo real", () => {
  const contatos = [
    { id: "perdido-com-data-velha", status: "Perdido", proximo_followup: DATA_ONTEM },
    { id: "ganho-hoje", status: "Ganho", proximo_followup: DATA_HOJE },
    { id: "convite-atrasado", status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 },
    { id: "convite-hoje", status: "Convite enviado", proximo_followup: DATA_HOJE, verificacoes_convite: 0 },
    {
      id: "convite-sem-aceite-com-data-velha",
      status: "Convite enviado",
      proximo_followup: DATA_ONTEM,
      verificacoes_convite: MAX_VERIFICACOES_ACEITE_CONVITE,
    },
  ];
  assert.deepEqual(getAtividadesVencidas(contatos).map((c) => c.id), ["convite-atrasado"]);
  assert.deepEqual(getAtividadesDoDia(contatos).map((c) => c.id), ["convite-hoje"]);
});

// ---------------------------------------------------------------------------
// "Verificação de aceite de conexão" ≠ "Follow-up comercial" (Seção 6 da
// auditoria de BI, 2026-08-14) — regra de negócio obrigatória: a cadência de
// aceite (família convite/agendamento) é prospecção/pré-relacionamento, NUNCA
// disciplina de relacionamento. Um atraso nessa cadência é "verificação de
// aceite vencida", nunca "follow-up comercial vencido".
// ---------------------------------------------------------------------------

test("contatoEhVerificacaoAceite: true só para a família CONVITE (pré-conexão); 'Em agendamento'/'Apresentação enviada' são PÓS-conexão (follow-up comercial), mesmo reaproveitando o mesmo contador de cadência", () => {
  assert.equal(contatoEhVerificacaoAceite({ status: "Convite enviado" }), true);
  assert.equal(contatoEhVerificacaoAceite({ status: "Não aceitou" }), true);
  // "Em agendamento"/"Apresentação enviada" só existem depois de "Conectado" (ver
  // getTransicoesValidasStatus, atividades.ts) — são relacionamento pós-conexão,
  // nunca aceite de conexão, mesmo reaproveitando `verificacoes_convite` como
  // contador de cadência (decisão de schema, não de categoria de negócio).
  assert.equal(contatoEhVerificacaoAceite({ status: "Em agendamento" }), false);
  assert.equal(contatoEhVerificacaoAceite({ status: "Apresentação enviada" }), false);
  assert.equal(contatoEhVerificacaoAceite({ status: "Conectado" }), false, "enviar_primeira_mensagem não é verificação de aceite");
  assert.equal(contatoEhVerificacaoAceite({ status: "Em nutrição" }), false);
  assert.equal(contatoEhVerificacaoAceite({ status: "Perdido" }), false);
});

test("contatoTemVerificacaoAceiteVencida/contatoTemFollowupComercialVencido: nunca ambos true para o mesmo contato (categorias mutuamente exclusivas)", () => {
  const candidatos = [
    { status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 },
    { status: "Conectado", proximo_followup: DATA_ONTEM },
    { status: "Em agendamento", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 },
    { status: "Perdido", proximo_followup: DATA_ONTEM },
  ];
  for (const c of candidatos) {
    const ambosVencidos = contatoTemVerificacaoAceiteVencida(c) && contatoTemFollowupComercialVencido(c);
    assert.equal(ambosVencidos, false, JSON.stringify(c));
  }
});

test("contatoTemVerificacaoAceiteVencida: 'Convite enviado' vencido e dentro do teto é verificação de aceite vencida, NUNCA follow-up comercial", () => {
  const contato = { status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 };
  assert.equal(contatoTemVerificacaoAceiteVencida(contato), true);
  assert.equal(contatoTemFollowupComercialVencido(contato), false);
});

test("contatoTemFollowupComercialVencido: 'Conectado' vencido é follow-up comercial vencido, NUNCA verificação de aceite", () => {
  const contato = { status: "Conectado", proximo_followup: DATA_ONTEM };
  assert.equal(contatoTemFollowupComercialVencido(contato), true);
  assert.equal(contatoTemVerificacaoAceiteVencida(contato), false);
});

test("contatoTemVerificacaoAceiteVencida: 'Convite enviado' já no teto (categoria especial 'Verificações sem aceite') nunca conta em nenhuma das duas categorias", () => {
  const contato = {
    status: "Convite enviado",
    proximo_followup: DATA_ONTEM,
    verificacoes_convite: MAX_VERIFICACOES_ACEITE_CONVITE,
  };
  assert.equal(contatoTemVerificacaoAceiteVencida(contato), false);
  assert.equal(contatoTemFollowupComercialVencido(contato), false);
});

test("contatoTemVerificacaoAceiteHoje/contatoTemFollowupComercialHoje: mesma exclusividade mútua, para a data de hoje", () => {
  assert.equal(contatoTemVerificacaoAceiteHoje({ status: "Convite enviado", proximo_followup: DATA_HOJE, verificacoes_convite: 0 }), true);
  assert.equal(contatoTemFollowupComercialHoje({ status: "Convite enviado", proximo_followup: DATA_HOJE, verificacoes_convite: 0 }), false);
  assert.equal(contatoTemVerificacaoAceiteHoje({ status: "Conectado", proximo_followup: DATA_HOJE }), false);
  assert.equal(contatoTemFollowupComercialHoje({ status: "Conectado", proximo_followup: DATA_HOJE }), true);
});

test("getVerificacoesAceiteVencidas/getFollowupsComerciaisVencidos: separam corretamente uma lista mista, sem sobreposição e sem perder ninguém", () => {
  const contatos = [
    { id: "convite-atrasado", status: "Convite enviado", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 },
    { id: "conectado-atrasado", status: "Conectado", proximo_followup: DATA_ONTEM },
    // "Em agendamento" é PÓS-conexão (só existe depois de "Conectado") — é
    // follow-up comercial, nunca verificação de aceite, mesmo reaproveitando
    // o mesmo contador de cadência (ver teste de contatoEhVerificacaoAceite).
    { id: "agendamento-atrasado", status: "Em agendamento", proximo_followup: DATA_ONTEM, verificacoes_convite: 0 },
    { id: "em-nutricao-sem-data", status: "Em nutrição", proximo_followup: DATA_ONTEM }, // nunca tem cadência automática
    { id: "perdido-com-data-velha", status: "Perdido", proximo_followup: DATA_ONTEM },
  ];
  const verificacoes = getVerificacoesAceiteVencidas(contatos).map((c) => c.id);
  const followups = getFollowupsComerciaisVencidos(contatos).map((c) => c.id);
  assert.deepEqual(verificacoes, ["convite-atrasado"]);
  assert.deepEqual(followups, ["conectado-atrasado", "agendamento-atrasado"]);
  // Nenhum contato aparece nas duas listas ao mesmo tempo.
  assert.deepEqual(verificacoes.filter((id) => followups.includes(id)), []);
  // getAtividadesVencidas (uso geral, ex.: Dashboard) continua somando as duas categorias —
  // nunca perde ninguém em relação à soma das duas listas separadas.
  assert.deepEqual(
    getAtividadesVencidas(contatos).map((c) => c.id).sort(),
    [...verificacoes, ...followups].sort(),
  );
});

// ---------------------------------------------------------------------------
// GARANTIA ESTÁTICA — nenhum outro caminho incrementa a contagem.
//
// A regra central é "conta SOMENTE quando o usuário confirma explicitamente
// 'Ainda não aceitou'". Nenhum teste de função pura consegue provar isso: o
// risco é outro fluxo (reagendar, editar, importar, mudar status) passar a
// escrever a coluna. Estes testes leem os arquivos e falham quando um
// gravador novo aparece.
// ---------------------------------------------------------------------------

const RAIZ = path.join(process.cwd(), "src");

/** Arquivos .ts/.tsx de src/, exceto testes e o schema gerado. */
function arquivosFonte(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) return arquivosFonte(completo);
    if (!/\.tsx?$/.test(e.name)) return [];
    if (e.name.endsWith(".test.ts") || e.name.endsWith(".test.tsx")) return [];
    if (completo.includes(path.join("integrations", "supabase"))) return [];
    return [completo];
  });
}

test("só três lugares escrevem verificacoes_convite, e todos são deliberados", () => {
  // `.update({...verificacoes_convite...})` — qualquer arquivo fora desta lista
  // é um caminho novo capaz de contar verificação sem o usuário confirmar.
  const gravadores = arquivosFonte(RAIZ).filter((f) => {
    const fonte = fs.readFileSync(f, "utf8");
    return /\.update\(\s*\{[^}]*verificacoes_convite/s.test(fonte);
  });
  const relativos = gravadores.map((f) => path.relative(RAIZ, f).split(path.sep).join("/")).sort();
  assert.deepEqual(
    relativos,
    [
      // "Convite aceito" e "Reativar acompanhamento": os dois ZERAM
      // (reiniciarVerificacaoAceite), nunca incrementam.
      "components/atividades/VerificacoesSemAceiteSection.tsx",
    ],
    "apareceu um gravador novo de verificacoes_convite — conferir se é ação explícita do usuário",
  );
});

test("a única mutation que INCREMENTA usa o montador do domínio", () => {
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  assert.match(hook, /montarPatchVerificacaoAceite\(/);
  // Trava de concorrência: sem o .eq da contagem atual, dois cliques
  // incrementariam duas vezes a partir do mesmo estado.
  assert.match(hook, /\.eq\("verificacoes_convite" as never, contagemAtual\)/);
});

test("o reagendamento simples NUNCA toca a contagem", () => {
  // Reagendar +1/+2 dias é a ação vizinha na mesma linha da tabela; contar
  // verificação nela seria o erro mais fácil de cometer.
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  const inicio = hook.indexOf("const reagendarContatoMut");
  assert.ok(inicio > 0, "não encontrei o bloco do reagendamento simples");
  // Recorta só até o fim DESTA mutation: o que vem depois é o comentário de
  // documentação da mutation de verificação, que naturalmente cita a coluna.
  const candidatos = ["\n  /**", "\n  const "]
    .map((marca) => hook.indexOf(marca, inicio + 1))
    .filter((i) => i > inicio);
  const fim = Math.min(...candidatos);
  assert.ok(Number.isFinite(fim), "não encontrei o fim do bloco do reagendamento simples");
  const bloco = hook.slice(inicio, fim);
  assert.ok(
    !bloco.includes("verificacoes_convite"),
    "o reagendamento simples passou a mexer na contagem de verificações",
  );
});

test("quem está na categoria especial sai da lista normal de atividades", () => {
  const hook = fs.readFileSync(path.join(RAIZ, "hooks", "useAtividadesData.ts"), "utf8");
  assert.match(
    hook,
    /estaNaCategoriaEspecialVerificacao\(c\.verificacoes_convite \?\? 0, c\.status\)/,
  );
  // E também do Dashboard — senão o card conta quem a lista não mostra.
  const dashboard = fs.readFileSync(path.join(RAIZ, "routes", "index.tsx"), "utf8");
  assert.match(dashboard, /estaNaCategoriaEspecialVerificacao\(/);
});

// ---------------------------------------------------------------------------
// NOME ANTIGO — "3 verificações sem aceite" não pode voltar a aparecer em
// nenhum lugar visível ao usuário (nem em código-fonte do CRM, nem na
// extensão, que espelha esta mesma régua). Continua válido: a régua de
// 2026-08-11 tem 3 CICLOS na família convite, mas a CATEGORIA/rota nunca se
// chamou por número — sempre "Verificações sem aceite".
// ---------------------------------------------------------------------------

test("o nome antigo '3 verificações sem aceite' não aparece em nenhum arquivo-fonte do CRM", () => {
  const ofensores = arquivosFonte(RAIZ).filter((f) =>
    fs.readFileSync(f, "utf8").includes("3 verificações sem aceite"),
  );
  assert.deepEqual(ofensores, [], "nome antigo encontrado — trocar por 'Verificações sem aceite'");
});

test("o nome antigo '3 verificações sem aceite' não aparece na extensão LinkedIn", () => {
  const raizRepo = path.resolve(RAIZ, "..");
  const pastas = ["LinkedIn Profile Extension", "LinkedIn Scr Extension"];
  const ofensores: string[] = [];
  for (const pasta of pastas) {
    const dir = path.join(raizRepo, pasta);
    if (!fs.existsSync(dir)) continue;
    for (const nome of fs.readdirSync(dir)) {
      if (!/\.(js|mjs)$/.test(nome)) continue;
      const completo = path.join(dir, nome);
      if (fs.readFileSync(completo, "utf8").includes("3 verificações sem aceite")) {
        ofensores.push(path.join(pasta, nome));
      }
    }
  }
  assert.deepEqual(
    ofensores,
    [],
    "nome antigo encontrado na extensão — trocar por 'Verificações sem aceite'",
  );
});
