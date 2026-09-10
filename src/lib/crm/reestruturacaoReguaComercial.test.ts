// ---------------------------------------------------------------------------
// Reestruturação de ponta a ponta da régua comercial de Contatos (2026-08-08)
// — cobertura dedicada dos itens exigidos pela tarefa (Seção 26): nova régua/
// aliases, cadência compartilhada Em agendamento/Apresentação enviada,
// "Retornar depois" como motivo (nunca status), Ganho.
//
// Não duplica os testes já existentes de situacao.ts/atividades.ts/
// verificacoesAceite.ts/modeloComercial.ts — só os cenários que este pedido
// específico exige e que ainda não tinham asserção própria.
//
// Rodar: npx tsx --test src/lib/crm/reestruturacaoReguaComercial.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  normalizarStatusAbordagem,
  MOTIVOS_PERDA,
  MOTIVO_PERDA_LABEL,
  motivoExigeFollowup,
  isPerdaMotivosValido,
  isComunicacaoAtivaEnviada,
} from "./situacao";
import {
  calcularProximoFollowupPorStatus,
  STATUS_COM_CADENCIA_AUTOMATICA,
  DIAS_CADENCIA_AGENDAMENTO,
  getRotuloReagendarCadencia,
  aplicarRegraFollowupPorStatus,
  isContatoSemAtividade,
  getTipoAtividadeContato,
} from "./atividades";
import {
  STATUS_ELEGIVEIS_VERIFICACAO_ACEITE,
  podeRegistrarVerificacaoAceite,
  getRotuloVerificacaoAceite,
  getMaxVerificacoesAceite,
  MAX_VERIFICACOES_ACEITE_CONVITE,
  MAX_VERIFICACOES_ACEITE_AGENDAMENTO,
} from "./verificacoesAceite";

// ---------------------------------------------------------------------------
// STATUS: lista oficial, ordem, aliases inequívocos.
// ---------------------------------------------------------------------------

test("STATUS_ABORDAGEM_OFICIAIS tem exatamente os 9 status, na ordem da régua nova (sem 'Apresentação enviada', removida como opção em 2026-08-11)", () => {
  assert.deepEqual(
    [...STATUS_ABORDAGEM_OFICIAIS],
    [
      "Não conectado",
      "Convite enviado",
      "Conectado",
      "Em nutrição",
      "Em agendamento",
      "Agendado",
      "Em proposta",
      "Perdido",
      "Ganho",
    ],
  );
});

test("'Apresentação enviada' (legado) normaliza para 'Em agendamento' — nunca oferecida como opção nova", () => {
  assert.equal(normalizarStatusAbordagem("Apresentação enviada"), "Em agendamento");
  assert.equal(normalizarStatusAbordagem("Apresentacao enviada"), "Em agendamento");
  assert.ok(
    !(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes("Apresentação enviada" as never),
  );
});

test("'Não abordado' (legado) normaliza para 'Não conectado'", () => {
  assert.equal(normalizarStatusAbordagem("Não abordado"), "Não conectado");
});

test("'Abordado' (legado, substituído comercialmente) normaliza para 'Em nutrição'", () => {
  assert.equal(normalizarStatusAbordagem("Abordado"), "Em nutrição");
});

test("demais aliases inequívocos pedidos: 'Reunião agendada'->'Agendado', 'Cliente'->'Ganho'", () => {
  assert.equal(normalizarStatusAbordagem("Reunião agendada"), "Agendado");
  assert.equal(normalizarStatusAbordagem("Cliente"), "Ganho");
});

// ---------------------------------------------------------------------------
// CADÊNCIA: Em agendamento e Apresentação enviada compartilham a MESMA regra
// 7+7, fonte única (DIAS_CADENCIA_AGENDAMENTO). Em nutrição não gera cadência.
// Agendado não mantém follow-up automático de Em agendamento.
// ---------------------------------------------------------------------------

test("'Em agendamento' gera a regra 7+7 (1º follow-up em T0+7)", () => {
  assert.equal(DIAS_CADENCIA_AGENDAMENTO, 7);
  assert.equal(calcularProximoFollowupPorStatus("Em agendamento", "2026-01-01"), "2026-01-08");
});

test("'Apresentação enviada' gera EXATAMENTE a mesma regra 7+7 de 'Em agendamento' — fonte única, nunca duplicada", () => {
  assert.equal(
    calcularProximoFollowupPorStatus("Apresentação enviada", "2026-01-01"),
    calcularProximoFollowupPorStatus("Em agendamento", "2026-01-01"),
  );
  assert.equal(
    calcularProximoFollowupPorStatus("Apresentação enviada", "2026-01-01"),
    "2026-01-08",
  );
});

test("'Em nutrição' sozinho NÃO gera a cadência 7+7 (comunicação deliberadamente passiva)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Em nutrição", "2026-01-01"), null);
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Em nutrição"));
  assert.equal(getRotuloReagendarCadencia("Em nutrição"), null);
});

test("'Agendado' não mantém follow-up automático de 'Em agendamento' — sai da cadência e limpa o campo", () => {
  assert.equal(calcularProximoFollowupPorStatus("Agendado", "2026-01-01"), null);
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Agendado"));
  const patch = aplicarRegraFollowupPorStatus({ status: "Em agendamento" }, "Agendado");
  assert.equal(
    patch.proximo_followup,
    null,
    "saiu da cadência automática — limpa em vez de herdar a data anterior",
  );
});

test("'Em proposta' e 'Ganho' também não geram cadência automática (decisão manual, nunca inventada)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Em proposta", "2026-01-01"), null);
  assert.equal(calcularProximoFollowupPorStatus("Ganho", "2026-01-01"), null);
});

test("mudar de 'Em agendamento'/'Apresentação enviada' para outro status fora da cadência limpa o follow-up (nunca herda a data)", () => {
  for (const statusAnterior of ["Em agendamento", "Apresentação enviada"]) {
    const patch = aplicarRegraFollowupPorStatus({ status: statusAnterior }, "Perdido");
    assert.equal(patch.proximo_followup, null, `saindo de "${statusAnterior}" para "Perdido"`);
  }
});

test("getTipoAtividadeContato distingue 'Em agendamento' (verificar_confirmacao_agendamento) de 'Apresentação enviada' (verificar_resposta_apresentacao), mesma cadência, tipos de atividade diferentes", () => {
  assert.equal(
    getTipoAtividadeContato({ status: "Em agendamento" }),
    "verificar_confirmacao_agendamento",
  );
  assert.equal(
    getTipoAtividadeContato({ status: "Apresentação enviada" }),
    "verificar_resposta_apresentacao",
  );
});

// ---------------------------------------------------------------------------
// Verificação "ainda sem retorno" generalizada (verificacoesAceite.ts) — MESMO
// contador (verificacoes_convite/verificacao_convite_em) reaproveitado para
// as duas famílias (convite e agendamento), nenhuma coluna nova.
// ---------------------------------------------------------------------------

test("'Em agendamento'/'Apresentação enviada' são elegíveis para a verificação explícita, reaproveitando a MESMA coluna do convite — mesmo teto (2) das duas famílias desde 2026-08-14, cada uma com constante própria", () => {
  assert.equal(MAX_VERIFICACOES_ACEITE_AGENDAMENTO, 2);
  assert.equal(MAX_VERIFICACOES_ACEITE_CONVITE, 2);
  for (const status of ["Em agendamento", "Apresentação enviada"]) {
    assert.ok(STATUS_ELEGIVEIS_VERIFICACAO_ACEITE.includes(status));
    assert.ok(podeRegistrarVerificacaoAceite(status));
    assert.equal(getMaxVerificacoesAceite(status), MAX_VERIFICACOES_ACEITE_AGENDAMENTO);
  }
  for (const status of ["Convite enviado", "Não aceitou"]) {
    assert.equal(getMaxVerificacoesAceite(status), MAX_VERIFICACOES_ACEITE_CONVITE);
  }
});

test("getRotuloVerificacaoAceite dá um rótulo específico por família, nunca 'Ainda não aceitou' fora do contexto de convite", () => {
  assert.equal(getRotuloVerificacaoAceite("Convite enviado"), "Ainda não aceitou");
  assert.equal(getRotuloVerificacaoAceite("Em agendamento"), "Ainda sem confirmação");
  assert.equal(getRotuloVerificacaoAceite("Apresentação enviada"), "Ainda sem resposta");
  assert.equal(
    getRotuloVerificacaoAceite("Em nutrição"),
    null,
    "'Em nutrição' não é elegível — não tem cadência para verificar",
  );
});

// ---------------------------------------------------------------------------
// PERDIDO / RETORNAR DEPOIS: motivo estruturado, nunca status. Exige data de
// follow-up (reaproveita o campo já existente, nenhuma coluna nova).
// ---------------------------------------------------------------------------

test("'Retornar depois' é um MOTIVO válido de 'Perdido' — nunca um status novo (Perdido continua sendo o único status)", () => {
  assert.ok(MOTIVOS_PERDA.includes("retornar_depois"));
  assert.equal(MOTIVO_PERDA_LABEL.retornar_depois, "Retornar depois");
  assert.ok(!(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes("Retornar depois" as never));
  assert.ok(isPerdaMotivosValido(["retornar_depois"]));
});

test("motivoExigeFollowup: só 'Retornar depois' exige data — os demais motivos continuam funcionando sem ela", () => {
  assert.equal(motivoExigeFollowup(["retornar_depois"]), true);
  assert.equal(
    motivoExigeFollowup(["retornar_depois", "sem_fit"]),
    true,
    "basta um dos motivos marcados exigir data",
  );
  for (const motivo of MOTIVOS_PERDA) {
    if (motivo === "retornar_depois") continue;
    assert.equal(
      motivoExigeFollowup([motivo]),
      false,
      `"${motivo}" não deveria exigir data de follow-up`,
    );
  }
  assert.equal(motivoExigeFollowup([]), false);
  assert.equal(motivoExigeFollowup(null), false);
  assert.equal(motivoExigeFollowup(undefined), false);
});

test("registros 'Perdido' com outros motivos (sem 'retornar_depois') continuam válidos sem data", () => {
  assert.ok(isPerdaMotivosValido(["sem_fit"]));
  assert.ok(isPerdaMotivosValido(["concorrente", "orcamento_cancelado"]));
  assert.equal(motivoExigeFollowup(["sem_fit"]), false);
});

// ---------------------------------------------------------------------------
// GANHO: status reconhecido, classificação/atividade não quebra.
// ---------------------------------------------------------------------------

test("'Ganho' é status oficial reconhecido e conta como comunicação ativa enviada", () => {
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Ganho"));
  assert.ok(isComunicacaoAtivaEnviada("Ganho"));
});

test("'Ganho' não gera atividade comercial prevista (mesmo tratamento do legado 'Cliente') — sem quebrar a classificação", () => {
  assert.ok(isContatoSemAtividade("Ganho"));
  assert.equal(getTipoAtividadeContato({ status: "Ganho" }), null);
});
