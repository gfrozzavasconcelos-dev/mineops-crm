// ---------------------------------------------------------------------------
// Testes de execucaoCadencia.ts — vocabulário e classificação de pontualidade
// do histórico PROSPECTIVO de execução de cadência (verificação de aceite /
// reagendamento). A GRAVAÇÃO em si (ativada em 2026-08-25, fechada
// ATOMICAMENTE no mesmo dia) não é mais feita por este módulo — acontece
// dentro das RPCs Postgres crm_registrar_verificacao_aceite_contato/
// crm_reagendar_followup_contato (migration
// 20260825200000_historico_operacional_atomico.sql), homologadas
// diretamente contra o banco real (sucesso, CAS falho com rollback
// comprovado, idempotency_key comprovada, concorrência real com 2 chamadas
// simultâneas — ver relatório da tarefa). Este arquivo testa só o que
// continua sendo lógica pura em TypeScript: vocabulário e classificação.
//
// Rodar: npx tsx --test src/lib/crm/execucaoCadencia.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA,
  TIPO_EVENTO_FOLLOWUP_REAGENDADO,
  TIPOS_EVENTO_EXECUCAO_CADENCIA,
  isEventoExecucaoCadencia,
  rotuloEventoExecucaoCadencia,
  classificarPontualidadeExecucao,
  calcularInicioHistoricoConfiavel,
} from "./execucaoCadencia";
import { TIPOS_INTERACAO_OFICIAIS, TIPOS_EVENTO_COMERCIAL } from "./constants";

test("isEventoExecucaoCadencia: reconhece os dois tipos técnicos, nada mais", () => {
  assert.equal(isEventoExecucaoCadencia(TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA), true);
  assert.equal(isEventoExecucaoCadencia(TIPO_EVENTO_FOLLOWUP_REAGENDADO), true);
  assert.equal(isEventoExecucaoCadencia("resposta_recebida"), false);
  assert.equal(isEventoExecucaoCadencia(null), false);
  assert.equal(isEventoExecucaoCadencia(undefined), false);
});

test("os dois tipos técnicos NUNCA aparecem no formulário manual de 'Nova interação' (TIPOS_INTERACAO_OFICIAIS) — nunca podem ser criados por engano por um humano", () => {
  const valoresOficiais = TIPOS_INTERACAO_OFICIAIS.map((t) => t.value);
  for (const tipo of TIPOS_EVENTO_EXECUCAO_CADENCIA) {
    assert.equal(
      valoresOficiais.includes(tipo),
      false,
      `${tipo} não deveria estar selecionável no formulário manual`,
    );
  }
});

test("os dois tipos técnicos NUNCA fazem parte do vocabulário de marcos comerciais (TIPOS_EVENTO_COMERCIAL) — nunca confundidos com convite/aceite/apresentação/resposta", () => {
  for (const tipo of TIPOS_EVENTO_EXECUCAO_CADENCIA) {
    assert.equal(
      (TIPOS_EVENTO_COMERCIAL as readonly string[]).includes(tipo),
      false,
      `${tipo} não deveria fazer parte do vocabulário de marcos comerciais`,
    );
  }
});

test("rotuloEventoExecucaoCadencia: rótulo humano para os dois tipos técnicos, null para qualquer outro tipo (nunca inventa rótulo)", () => {
  assert.equal(
    rotuloEventoExecucaoCadencia(TIPO_EVENTO_VERIFICACAO_ACEITE_EXECUTADA),
    "Verificação de aceite (sem retorno)",
  );
  assert.equal(
    rotuloEventoExecucaoCadencia(TIPO_EVENTO_FOLLOWUP_REAGENDADO),
    "Follow-up reagendado",
  );
  assert.equal(rotuloEventoExecucaoCadencia("apresentacao_enviada"), null);
  assert.equal(rotuloEventoExecucaoCadencia(null), null);
});

// ---------------------------------------------------------------------------
// CENÁRIO DE RECONCILIAÇÃO (homologado ponta a ponta contra o banco real
// nesta mesma tarefa — ver relatório) — aqui só a parte de CLASSIFICAÇÃO,
// puramente funcional: dado o `prazo_anterior` de cada linha (coluna própria
// de `interacoes`, gravada pela RPC), reconstrói a pontualidade sem depender
// do valor atual de `contatos.proximo_followup`.
//
//   Contato: próximo follow-up = 20/08
//   22/08: responsável reagenda -> prazo_anterior=20/08, nova previsão 29/08 (atrasado)
//   29/08: responsável reagenda de novo -> prazo_anterior=29/08, nova previsão 05/09 (no prazo)
// ---------------------------------------------------------------------------

test("cenário de reconciliação: duas execuções sucessivas são classificadas corretamente a partir do prazo_anterior de cada linha, sem depender do valor atual de contatos.proximo_followup", () => {
  const execucao1 = {
    prazoAnterior: "2026-08-20",
    dataExecucaoISO: "2026-08-22T12:00:00.000Z",
    novoProximoFollowup: "2026-08-29",
  };
  const execucao2 = {
    prazoAnterior: "2026-08-29",
    dataExecucaoISO: "2026-08-29T12:00:00.000Z",
    novoProximoFollowup: "2026-09-05",
  };

  const pontualidade1 = classificarPontualidadeExecucao({
    prazoAnterior: execucao1.prazoAnterior,
    dataExecucaoISO: execucao1.dataExecucaoISO,
  });
  const pontualidade2 = classificarPontualidadeExecucao({
    prazoAnterior: execucao2.prazoAnterior,
    dataExecucaoISO: execucao2.dataExecucaoISO,
  });
  assert.equal(pontualidade1, "atrasada", "20/08 -> executado em 22/08 é depois do prazo");
  assert.equal(pontualidade2, "no_prazo", "29/08 -> executado no próprio dia 29/08");
});

// ---------------------------------------------------------------------------
// classificarPontualidadeExecucao
// ---------------------------------------------------------------------------

test("classificarPontualidadeExecucao: sem prazo anterior conhecido é sempre 'sem_prazo_comparavel' — nunca conta como no prazo nem atrasada por omissão", () => {
  assert.equal(
    classificarPontualidadeExecucao({
      prazoAnterior: null,
      dataExecucaoISO: "2026-08-25T12:00:00.000Z",
    }),
    "sem_prazo_comparavel",
  );
});

test("classificarPontualidadeExecucao: execução ANTES do dia do prazo é 'antecipada'", () => {
  assert.equal(
    classificarPontualidadeExecucao({
      prazoAnterior: "2026-08-25",
      dataExecucaoISO: "2026-08-24T12:00:00.000Z",
    }),
    "antecipada",
  );
});

test("classificarPontualidadeExecucao: execução no próprio dia do prazo é 'no_prazo'", () => {
  assert.equal(
    classificarPontualidadeExecucao({
      prazoAnterior: "2026-08-25",
      dataExecucaoISO: "2026-08-25T23:00:00.000Z",
    }),
    "no_prazo",
  );
});

test("classificarPontualidadeExecucao: execução dias úteis depois do prazo é 'atrasada'", () => {
  // 2026-08-25 é terça; 2026-08-27 é quinta — 2 dias úteis depois.
  assert.equal(
    classificarPontualidadeExecucao({
      prazoAnterior: "2026-08-25",
      dataExecucaoISO: "2026-08-27T12:00:00.000Z",
    }),
    "atrasada",
  );
});

test("classificarPontualidadeExecucao: prazo que cai em fim de semana só é exigível a partir da segunda — mesma regra central de dias úteis (diasDeAtraso)", () => {
  // 2026-08-22 é sábado — o prazo só é exigível a partir da segunda seguinte
  // (24/08); executar exatamente na segunda continua 'no_prazo'.
  assert.equal(
    classificarPontualidadeExecucao({
      prazoAnterior: "2026-08-22",
      dataExecucaoISO: "2026-08-24T09:00:00.000Z",
    }),
    "no_prazo",
  );
});

// ---------------------------------------------------------------------------
// calcularInicioHistoricoConfiavel — nunca hardcoded, sempre derivado do
// próprio dado (Parte 13 do pedido).
// ---------------------------------------------------------------------------

test("calcularInicioHistoricoConfiavel: sem nenhuma execução, devolve null (nunca uma data inventada)", () => {
  assert.equal(calcularInicioHistoricoConfiavel([]), null);
});

test("calcularInicioHistoricoConfiavel: devolve a data MAIS ANTIGA entre as execuções, não a primeira do array", () => {
  const inicio = calcularInicioHistoricoConfiavel([
    { data: "2026-08-25T10:00:00.000Z" },
    { data: "2026-08-20T08:00:00.000Z" },
    { data: "2026-08-22T09:00:00.000Z" },
  ]);
  assert.equal(inicio, "2026-08-20T08:00:00.000Z");
});
