// ---------------------------------------------------------------------------
// Testes da regra de follow-up para o novo status "Em conversa" (não deve ter
// cadência automática inventada — ver comentário em constants.ts/situacao.ts).
//
// Rodar: npx tsx --test src/lib/crm/atividades.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  calcularProximoFollowupPorStatus,
  aplicarRegraFollowupPorStatus,
  STATUS_COM_CADENCIA_AUTOMATICA,
  getRotuloReagendarCadencia,
  isTarefaSemAtividade,
  STATUS_TAREFA_SEM_ATIVIDADE,
  classificarTarefaPorData,
  tarefaPertenceView,
  getResumoAtividades,
  getIntervaloFollowupPreset,
  FOLLOWUP_PRESETS,
  getTipoAtividadeContato,
  getTransicoesValidasStatus,
  removerFlagsClienteTarefa,
  podeReagendarCadencia,
  isAtividadeHoje,
  isAtividadeAtrasada,
  isAtividadeFutura,
  diasDeAtraso,
  type NaturezaAtividade,
} from "./atividades";

test("'Em conversa' NÃO tem cadência automática (não está em STATUS_COM_CADENCIA_AUTOMATICA)", () => {
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Em conversa"));
});

test("calcularProximoFollowupPorStatus('Em conversa') não inventa prazo — retorna null", () => {
  assert.equal(calcularProximoFollowupPorStatus("Em conversa", "2026-01-10"), null);
});

test("aplicarRegraFollowupPorStatus: contato SAI da cadência automática para 'Em conversa' -> limpa proximo_followup", () => {
  // Contato estava "Convite enviado" (cadência automática) e passa para "Em conversa".
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.equal(patch.proximo_followup, null); // limpo, mesma regra já usada para qualquer saída da cadência
});

test("aplicarRegraFollowupPorStatus: contato já estava FORA da cadência e muda para 'Em conversa' -> não mexe no campo", () => {
  // Contato estava "Respondeu" (fora da cadência automática) e passa para "Em conversa" —
  // proximo_followup pode ter sido definido manualmente (tarefa/interação); não deve ser tocado.
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Respondeu", data_primeira_abordagem: "2026-01-01" },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.equal("proximo_followup" in patch, false); // chave ausente = não mexe no campo existente
});

test("aplicarRegraFollowupPorStatus: contato preenche data_primeira_abordagem ao entrar em 'Em conversa' pela primeira vez", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Não abordado", data_primeira_abordagem: null },
    "Em conversa",
  );
  assert.equal(patch.status, "Em conversa");
  assert.ok(patch.data_primeira_abordagem); // mesma regra genérica (status !== "Não abordado") já usada para todos os outros
});

// ---------------------------------------------------------------------------
// Rodada 2 da auditoria — "Atividades de hoje"/"Atividades atrasadas" nunca
// incluem tarefas concluídas/canceladas. isTarefaSemAtividade() é o filtro que
// o Dashboard e /atividades aplicam ANTES de montar a lista passada para
// getResumoAtividades (ver src/routes/index.tsx) — testado aqui isoladamente
// e também na composição completa (filtrar → montar → resumir).
// ---------------------------------------------------------------------------

test("isTarefaSemAtividade: só 'Concluída' e 'Cancelada' são consideradas sem atividade", () => {
  assert.equal(isTarefaSemAtividade("Concluída"), true);
  assert.equal(isTarefaSemAtividade("Cancelada"), true);
  assert.equal(isTarefaSemAtividade("Aberta"), false);
  assert.equal(isTarefaSemAtividade("Em andamento"), false);
  assert.equal(isTarefaSemAtividade("Vencida"), false);
});

test("STATUS_TAREFA_SEM_ATIVIDADE bate exatamente com isTarefaSemAtividade (usado pelo filtro server-side de useAtividadesData)", () => {
  assert.deepEqual(STATUS_TAREFA_SEM_ATIVIDADE, ["Concluída", "Cancelada"]);
  for (const s of STATUS_TAREFA_SEM_ATIVIDADE) assert.equal(isTarefaSemAtividade(s), true);
});

test("Atividades de hoje/atrasadas: tarefa concluída ou cancelada nunca entra na contagem, mesmo com data de hoje/atrasada", () => {
  const hoje = new Date();
  const dataHoje = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, "0")}-${String(hoje.getDate()).padStart(2, "0")}`;
  const ontem = new Date(hoje);
  ontem.setDate(ontem.getDate() - 1);
  const dataOntem = `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, "0")}-${String(ontem.getDate()).padStart(2, "0")}`;

  const tarefas = [
    { status: "Aberta", data_vencimento: dataHoje }, // conta em "hoje"
    { status: "Concluída", data_vencimento: dataHoje }, // NÃO deve contar, mesmo vencendo hoje
    { status: "Aberta", data_vencimento: dataOntem }, // conta em "atrasadas"
    { status: "Cancelada", data_vencimento: dataOntem }, // NÃO deve contar, mesmo atrasada
  ];

  // Mesma composição usada em src/routes/index.tsx: filtra ANTES de montar o resumo.
  const resumo = getResumoAtividades(
    tarefas
      .filter((t) => !isTarefaSemAtividade(t.status))
      .map((t) => ({ dataPrevista: t.data_vencimento, natureza: "tarefa" as NaturezaAtividade })),
  );

  assert.equal(resumo.totalHoje, 1); // só a tarefa "Aberta" de hoje
  assert.equal(resumo.totalAtrasadas, 1); // só a tarefa "Aberta" atrasada
  assert.equal(resumo.totalPendentes, 2); // as 2 concluída/cancelada já foram filtradas antes de chegar aqui
});

// ---------------------------------------------------------------------------
// Reestruturação de status/abordagem/cadência: "1º/2º MENSAGEM ENVIADA"
// extintos, fundidos em "Abordado" — que NUNCA carrega cadência automática. O
// gatilho (+7 dias, mesmo prazo de sempre) passou para "Apresentação enviada".
// ---------------------------------------------------------------------------

test("cadência: 'Abordado' NUNCA calcula data automática (sem cadência)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Abordado", "2026-01-10"), null);
});

test("cadência: legado '1º/2º MENSAGEM ENVIADA' também não calcula data (semanticamente 'Abordado', sem cadência)", () => {
  assert.equal(calcularProximoFollowupPorStatus("1º MENSAGEM ENVIADA", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("2º MENSAGEM ENVIADA", "2026-01-10"), null);
});

test("cadência: 'Apresentação enviada' calcula +7 dias (gatilho transferido de '1º/2º MENSAGEM ENVIADA')", () => {
  assert.equal(calcularProximoFollowupPorStatus("Apresentação enviada", "2026-01-10"), "2026-01-17");
});

test("cadência: 'Convite enviado' continua +2 dias (não alterado nesta revisão)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Convite enviado", "2026-01-10"), "2026-01-12");
});

test("os nomes ANTIGOS não disparam cadência automática (calcularProximoFollowupPorStatus não os reconhece)", () => {
  assert.equal(calcularProximoFollowupPorStatus("Mensagem enviada", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("Segunda mensagem enviada", "2026-01-10"), null);
});

test("STATUS_COM_CADENCIA_AUTOMATICA usa 'Apresentação enviada', nunca 'Abordado' nem os extintos", () => {
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("Apresentação enviada"));
  assert.ok(!(STATUS_COM_CADENCIA_AUTOMATICA as readonly string[]).includes("Abordado"));
  assert.ok(!(STATUS_COM_CADENCIA_AUTOMATICA as readonly string[]).includes("1º MENSAGEM ENVIADA"));
  assert.ok(!(STATUS_COM_CADENCIA_AUTOMATICA as readonly string[]).includes("2º MENSAGEM ENVIADA"));
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Mensagem enviada"));
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Segunda mensagem enviada"));
});

test("getRotuloReagendarCadencia reconhece 'Apresentação enviada'; 'Abordado' nunca tem rótulo (sem cadência)", () => {
  assert.ok(getRotuloReagendarCadencia("Apresentação enviada"));
  assert.equal(getRotuloReagendarCadencia("Abordado"), null);
  assert.equal(getRotuloReagendarCadencia("Mensagem enviada"), null);
});

test("aplicarRegraFollowupPorStatus: entrar em 'Abordado' NÃO calcula data nova, e LIMPA a data pendente da etapa anterior", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "Abordado",
  );
  assert.equal(patch.status, "Abordado");
  assert.equal(patch.proximo_followup, null, "Abordado nunca agenda cadência automática");
});

test("aplicarRegraFollowupPorStatus: entrar em 'Apresentação enviada' calcula a nova data (+7 dias) — gatilho transferido", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Conectado", data_primeira_abordagem: "2026-01-01" },
    "Apresentação enviada",
  );
  assert.equal(patch.status, "Apresentação enviada");
  assert.ok(patch.proximo_followup);
});

// ---------------------------------------------------------------------------
// getIntervaloFollowupPreset — régua única usada pelo cabeçalho acionável da
// coluna "Próx. follow-up" (Contatos) para montar gte/lte reais no Supabase.
// ---------------------------------------------------------------------------

test("getIntervaloFollowupPreset('vencido') vai até ontem, sem limite inferior", () => {
  const r = getIntervaloFollowupPreset("vencido", "2026-01-10");
  assert.equal(r.de, null);
  assert.equal(r.ate, "2026-01-09");
});

test("getIntervaloFollowupPreset('hoje') é [hoje, hoje]", () => {
  const r = getIntervaloFollowupPreset("hoje", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-01-10" });
});

test("getIntervaloFollowupPreset('proximos7') é [hoje, hoje+7]", () => {
  const r = getIntervaloFollowupPreset("proximos7", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-01-17" });
});

test("getIntervaloFollowupPreset('proximos30') é [hoje, hoje+30]", () => {
  const r = getIntervaloFollowupPreset("proximos30", "2026-01-10");
  assert.deepEqual(r, { de: "2026-01-10", ate: "2026-02-09" });
});

test("getIntervaloFollowupPreset('sem'/'personalizado') não calcula intervalo — quem chama trata à parte", () => {
  assert.deepEqual(getIntervaloFollowupPreset("sem", "2026-01-10"), { de: null, ate: null });
  assert.deepEqual(getIntervaloFollowupPreset("personalizado", "2026-01-10"), {
    de: null,
    ate: null,
  });
});

test("getIntervaloFollowupPreset nunca usa UTC — vira o dia no fuso local, não em toISOString()", () => {
  // Mesma proteção de hojeISO/somarDias: se este teste usasse toISOString() por
  // engano, uma data perto da virada do dia (ex.: 23h locais) já seria o dia
  // seguinte em UTC — aqui a data base é literal, então isso valida só a
  // aritmética de somarDias, não o relógio real (que já tem teste próprio).
  const r = getIntervaloFollowupPreset("proximos7", "2026-02-28");
  assert.equal(r.ate, "2026-03-07");
});

test("FOLLOWUP_PRESETS tem exatamente os 6 presets esperados, nesta ordem", () => {
  assert.deepEqual(
    FOLLOWUP_PRESETS.map((p) => p.value),
    ["vencido", "hoje", "proximos7", "proximos30", "sem", "personalizado"],
  );
});

// ---------------------------------------------------------------------------
// classificarTarefaPorData / tarefaPertenceView — usadas pela migração
// server-side de /tarefas (a mesma classificação especifica tanto os flags de
// linha quanto o filtro .lte/.lt/.eq/.gt aplicado na query Supabase).
// ---------------------------------------------------------------------------

const HOJE = "2026-03-15";

test("classificarTarefaPorData: tarefa aberta com vencimento hoje -> só 'hoje'", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-15" }, HOJE);
  assert.deepEqual(flags, { vencida: false, hoje: true, futura: false, concluida: false });
});

test("classificarTarefaPorData: tarefa aberta com vencimento no passado -> só 'vencida'", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-10" }, HOJE);
  assert.deepEqual(flags, { vencida: true, hoje: false, futura: false, concluida: false });
});

test("classificarTarefaPorData: tarefa aberta com vencimento no futuro -> só 'futura'", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-20" }, HOJE);
  assert.deepEqual(flags, { vencida: false, hoje: false, futura: true, concluida: false });
});

test("classificarTarefaPorData: sem data de vencimento -> não é hoje/vencida/futura", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: null }, HOJE);
  assert.deepEqual(flags, { vencida: false, hoje: false, futura: false, concluida: false });
});

test("classificarTarefaPorData: 'Concluída' nunca é vencida/hoje/futura, mesmo com data vencida, e conta como concluída", () => {
  const flags = classificarTarefaPorData({ status: "Concluída", data_vencimento: "2026-03-01" }, HOJE);
  assert.deepEqual(flags, { vencida: false, hoje: false, futura: false, concluida: true });
});

test("classificarTarefaPorData: 'Cancelada' nunca é vencida/hoje/futura E não conta como concluída (só aparece na aba Todas)", () => {
  const flags = classificarTarefaPorData({ status: "Cancelada", data_vencimento: "2026-03-01" }, HOJE);
  assert.deepEqual(flags, { vencida: false, hoje: false, futura: false, concluida: false });
});

// ---------------------------------------------------------------------------
// removerFlagsClienteTarefa — regressão de um bug reproduzido ao vivo (Rodada
// 8, Parte 4): editar uma tarefa a partir da listagem (decorada com
// _vencida/_hoje/_futura/_concluida) e salvar reenviava essas 4 chaves no
// payload de update; o PostgREST rejeitava com "Could not find the
// '_concluida' column... in the schema cache" — muito provavelmente a origem
// do erro "tarefas.concluida" relatado pelo usuário.
// ---------------------------------------------------------------------------

test("removerFlagsClienteTarefa remove as 4 decorações de classificarTarefaPorData", () => {
  const linhaDecorada = {
    id: "1", titulo: "Ligar para o cliente", status: "Aberta",
    _vencida: true, _hoje: false, _futura: false, _concluida: false,
  };
  const limpo = removerFlagsClienteTarefa(linhaDecorada);
  assert.deepEqual(limpo, { id: "1", titulo: "Ligar para o cliente", status: "Aberta" });
});

test("removerFlagsClienteTarefa preserva campos reais de tarefas intactos", () => {
  const limpo = removerFlagsClienteTarefa({
    id: "1", titulo: "X", empresa_id: "e1", prioridade: "Alta", _concluida: true,
  });
  assert.equal(limpo.id, "1");
  assert.equal(limpo.empresa_id, "e1");
  assert.equal(limpo.prioridade, "Alta");
  assert.ok(!("_concluida" in limpo));
});

test("removerFlagsClienteTarefa não lança e devolve objeto igual quando não há decorações", () => {
  const semDecoracao = { id: "1", titulo: "X" };
  assert.deepEqual(removerFlagsClienteTarefa(semDecoracao), semDecoracao);
});

test("tarefaPertenceView: 'hoje-atrasadas' inclui hoje OU vencida, nunca futura/concluída", () => {
  assert.equal(tarefaPertenceView("hoje-atrasadas", { vencida: true, hoje: false, futura: false, concluida: false }), true);
  assert.equal(tarefaPertenceView("hoje-atrasadas", { vencida: false, hoje: true, futura: false, concluida: false }), true);
  assert.equal(tarefaPertenceView("hoje-atrasadas", { vencida: false, hoje: false, futura: true, concluida: false }), false);
  assert.equal(tarefaPertenceView("hoje-atrasadas", { vencida: false, hoje: false, futura: false, concluida: true }), false);
});

test("tarefaPertenceView: 'concluidas' usa o flag 'concluida' (status exato 'Concluída', não 'Cancelada')", () => {
  const canceladaFlags = classificarTarefaPorData({ status: "Cancelada", data_vencimento: null }, HOJE);
  const concluidaFlags = classificarTarefaPorData({ status: "Concluída", data_vencimento: null }, HOJE);
  assert.equal(tarefaPertenceView("concluidas", canceladaFlags), false);
  assert.equal(tarefaPertenceView("concluidas", concluidaFlags), true);
});

test("tarefaPertenceView: 'todas' sempre true, independente dos flags", () => {
  assert.equal(tarefaPertenceView("todas", { vencida: false, hoje: false, futura: false, concluida: false }), true);
  assert.equal(tarefaPertenceView("todas", { vencida: true, hoje: true, futura: true, concluida: true }), true);
});

test("tarefaPertenceView: 'atrasadas'/'hoje'/'futuras' mapeiam 1:1 para o flag homônimo, nada mais", () => {
  const base = { vencida: false, hoje: false, futura: false, concluida: false };
  assert.equal(tarefaPertenceView("atrasadas", { ...base, vencida: true }), true);
  assert.equal(tarefaPertenceView("atrasadas", { ...base, hoje: true }), false);
  assert.equal(tarefaPertenceView("hoje", { ...base, hoje: true }), true);
  assert.equal(tarefaPertenceView("hoje", { ...base, vencida: true }), false);
  assert.equal(tarefaPertenceView("futuras", { ...base, futura: true }), true);
  assert.equal(tarefaPertenceView("futuras", { ...base, hoje: true }), false);
});

// ---------------------------------------------------------------------------
// CONECTADO / NÃO ACEITOU — testes mínimos exigidos pela tarefa de cadência de
// verificação de aceite de conexão e edição de status nas Atividades.
// ---------------------------------------------------------------------------

test("(3) 'Conectado' nunca inventa prazo — calcularProximoFollowupPorStatus retorna null", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-01-10"), null);
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Conectado"));
});

test("(3) ao mudar de 'Convite enviado' (cadência) para 'Conectado', proximo_followup é limpo — sai imediatamente de atrasadas", () => {
  const patch = aplicarRegraFollowupPorStatus({ status: "Convite enviado", data_primeira_abordagem: "2026-01-01" }, "Conectado");
  assert.equal(patch.status, "Conectado");
  assert.equal(patch.proximo_followup, null);
});

test("aceite NA 2ª verificação ('Não aceitou' -> 'Conectado') também limpa proximo_followup e encerra a cadência", () => {
  // Mesma regra genérica de saída da cadência (STATUS_COM_CADENCIA_AUTOMATICA
  // inclui 'Não aceitou'), mas vale a prova explícita: aceite depois da 1ª
  // verificação (já em 'Não aceitou', aguardando a 2ª) precisa encerrar a
  // cadência do mesmo jeito que aceite antes da 1ª — nenhum resíduo de +7 dias.
  const patch = aplicarRegraFollowupPorStatus({ status: "Não aceitou", data_primeira_abordagem: "2026-01-01" }, "Conectado");
  assert.equal(patch.status, "Conectado");
  assert.equal(patch.proximo_followup, null);
});

test("(6) 'Não aceitou' reagenda para exatamente 7 dias corridos (a 2ª e última verificação; era 2)", () => {
  // Régua alterada em 2026-08-04: a 2ª verificação passou de +2 para +7 dias.
  // Com +2/+2/+2 a mesma verificação voltava para "atrasadas" três vezes em seis
  // dias — origem do volume excessivo de atividades.
  assert.equal(calcularProximoFollowupPorStatus("Não aceitou", "2026-01-10"), "2026-01-17");
});

test("(7) mudar para 'Não aceitou' recalcula proximo_followup a partir de hoje — remove a atividade da lista de atrasadas atual", () => {
  const patch = aplicarRegraFollowupPorStatus({ status: "Convite enviado", data_primeira_abordagem: "2026-01-01" }, "Não aceitou");
  assert.equal(patch.status, "Não aceitou");
  // proximo_followup passa a ser hoje+2 dias — sempre no futuro, nunca herda uma data já vencida.
  assert.equal(patch.proximo_followup, calcularProximoFollowupPorStatus("Não aceitou"));
});

test("(8) repetir a mesma ação ('Não aceitou' -> 'Não aceitou') é idempotente — mesma regra determinística, nunca duplica", () => {
  const base = { status: "Não aceitou", data_primeira_abordagem: "2026-01-01" };
  const patch1 = aplicarRegraFollowupPorStatus(base, "Não aceitou");
  const patch2 = aplicarRegraFollowupPorStatus(base, "Não aceitou");
  assert.deepEqual(patch1, patch2);
  assert.equal(getRotuloReagendarCadencia("Não aceitou"), "Ainda não aceitou — reagendar +7 dias");
});

test("'Convite enviado' e 'Não aceitou' mapeiam para o mesmo tipo de atividade 'verificar_aceite'; 'Conectado' assume 'enviar_primeira_mensagem'", () => {
  assert.equal(getTipoAtividadeContato({ status: "Convite enviado" }), "verificar_aceite");
  assert.equal(getTipoAtividadeContato({ status: "Não aceitou" }), "verificar_aceite");
  assert.equal(getTipoAtividadeContato({ status: "Conectado" }), "enviar_primeira_mensagem");
});

test("'Apresentação enviada' mapeia para 'verificar_resposta_apresentacao'; 'Abordado' nunca gera tipo de atividade (sem cadência automática)", () => {
  assert.equal(getTipoAtividadeContato({ status: "Apresentação enviada" }), "verificar_resposta_apresentacao");
  assert.equal(getTipoAtividadeContato({ status: "Abordado" }), null);
  // Legado — mesmo tratamento de "Abordado": nunca reaparece em Atividades.
  assert.equal(getTipoAtividadeContato({ status: "1º MENSAGEM ENVIADA" }), null);
  assert.equal(getTipoAtividadeContato({ status: "2º MENSAGEM ENVIADA" }), null);
});

test("idempotência: reagendar 'Apresentação enviada' duas vezes seguidas produz o MESMO patch (nunca duplica follow-up)", () => {
  const contato = { status: "Conectado", data_primeira_abordagem: "2026-01-01" };
  const patch1 = aplicarRegraFollowupPorStatus(contato, "Apresentação enviada");
  const patch2 = aplicarRegraFollowupPorStatus(contato, "Apresentação enviada");
  assert.deepEqual(patch1, patch2);
});

test("vencimento da cadência de 'Apresentação enviada' entra em Atividades corretamente (data vencida = atrasada, com tipo definido)", () => {
  const prazo = calcularProximoFollowupPorStatus("Apresentação enviada", "2020-01-01");
  const contato = { status: "Apresentação enviada", proximo_followup: prazo };
  assert.equal(isAtividadeAtrasada({ dataPrevista: contato.proximo_followup }), true);
  assert.equal(getTipoAtividadeContato(contato), "verificar_resposta_apresentacao");
});

test("getTransicoesValidasStatus: nunca oferece a lista completa de STATUS_CONTATO, só transições coerentes com a etapa atual", () => {
  const opcoes = getTransicoesValidasStatus("Convite enviado");
  assert.ok(opcoes.includes("Conectado"));
  // "Não aceitou" deixou de ser oferecido como destino nesta tarefa (remoção de
  // status obsoletos, 2026-08-07) — status removido nunca é opção nova.
  assert.ok(!opcoes.includes("Não aceitou"));
  assert.ok(opcoes.includes("Convite enviado")); // valor atual sempre presente
  assert.ok(!opcoes.includes("Reunião agendada")); // salto incoerente com a etapa atual
});

test("getTransicoesValidasStatus: 'Perdido' (único status de encerramento por perda, escape hatch) sempre disponível em qualquer etapa; 'Sem interesse'/'Sem fit' não são mais status", () => {
  for (const statusAtual of ["Não abordado", "Conectado", "1º MENSAGEM ENVIADA", "Em conversa", "Oportunidade criada"]) {
    const opcoes = getTransicoesValidasStatus(statusAtual);
    assert.ok(opcoes.includes("Perdido"), `Perdido deveria estar disponível a partir de "${statusAtual}"`);
    assert.ok(!opcoes.includes("Sem interesse"), "'Sem interesse' deixou de ser status — agora é motivo estruturado de 'Perdido'");
    assert.ok(!opcoes.includes("Sem fit"), "'Sem fit' deixou de ser status — agora é motivo estruturado de 'Perdido'");
  }
});

test("(14) patch de mudança para 'Perdido' pode ser combinado com motivo_perda no mesmo objeto (persistência atômica)", () => {
  const patch = { ...aplicarRegraFollowupPorStatus({ status: "1º MENSAGEM ENVIADA" }, "Perdido"), motivo_perda: "Optou por concorrente" };
  assert.equal(patch.status, "Perdido");
  assert.equal(patch.motivo_perda, "Optou por concorrente");
});

// ---------------------------------------------------------------------------
// podeReagendarCadencia — botão "reagendar cadência" (ex.: "Ainda não aceitou
// — reagendar +2 dias"). Bug corrigido nesta tarefa: a exibição dependia de
// `isAtividadeAtrasada`, então em /atividades-hoje (onde toda linha já é
// "hoje" por construção — filtrarPorJanela) o botão nunca aparecia. A regra
// correta depende da ETAPA DA CADÊNCIA (rotuloReagendar) e de a atividade
// estar Hoje OU Atrasada — nunca só Atrasada, nunca Futura.
// ---------------------------------------------------------------------------

function diaRelativoISO(offsetDias: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDias);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const DATA_HOJE = diaRelativoISO(0);
const DATA_ONTEM = diaRelativoISO(-1);
const DATA_AMANHA = diaRelativoISO(1);

test("(9) botão aparece: atividade de HOJE + status 'Convite enviado' (cadência) -> rotuloReagendar presente", () => {
  const a = { dataPrevista: DATA_HOJE, rotuloReagendar: getRotuloReagendarCadencia("Convite enviado") };
  assert.equal(isAtividadeHoje(a), true);
  assert.equal(podeReagendarCadencia(a), true);
});

test("(10) botão aparece: atividade ATRASADA + status 'Convite enviado' (comportamento já existente, preservado)", () => {
  const a = { dataPrevista: DATA_ONTEM, rotuloReagendar: getRotuloReagendarCadencia("Convite enviado") };
  assert.equal(isAtividadeAtrasada(a), true);
  assert.equal(podeReagendarCadencia(a), true);
});

test("(11) botão NÃO aparece: atividade FUTURA, mesmo com status de cadência", () => {
  const a = { dataPrevista: DATA_AMANHA, rotuloReagendar: getRotuloReagendarCadencia("Convite enviado") };
  assert.equal(isAtividadeFutura(a), true);
  assert.equal(podeReagendarCadencia(a), false);
});

test("(12) botão NÃO aparece: status fora da cadência automática (rotuloReagendar null), mesmo Hoje ou Atrasada", () => {
  const hojeSemCadencia = { dataPrevista: DATA_HOJE, rotuloReagendar: getRotuloReagendarCadencia("Em conversa") };
  const atrasadaSemCadencia = { dataPrevista: DATA_ONTEM, rotuloReagendar: getRotuloReagendarCadencia("Respondeu") };
  assert.equal(podeReagendarCadencia(hojeSemCadencia), false);
  assert.equal(podeReagendarCadencia(atrasadaSemCadencia), false);
});

test("(13) botão NÃO aparece: sem dataPrevista (nunca é Hoje nem Atrasada)", () => {
  const a = { dataPrevista: null, rotuloReagendar: getRotuloReagendarCadencia("Convite enviado") };
  assert.equal(podeReagendarCadencia(a), false);
});

test("(15) a exibição depende da ETAPA DA CADÊNCIA, não apenas da janela — 'Apresentação enviada' habilita o botão em Hoje; 'Abordado' nunca (sem cadência)", () => {
  const apresentacaoHoje = { dataPrevista: DATA_HOJE, rotuloReagendar: getRotuloReagendarCadencia("Apresentação enviada") };
  const abordadoHoje = { dataPrevista: DATA_HOJE, rotuloReagendar: getRotuloReagendarCadencia("Abordado") };
  assert.equal(podeReagendarCadencia(apresentacaoHoje), true);
  assert.equal(podeReagendarCadencia(abordadoHoje), false);
});

test("(16) ao reagendar 'Convite enviado' HOJE, o novo proximo_followup (+2 dias) sai da janela 'hoje' e entra em 'futuras' — a atividade some de Hoje/Atrasadas", () => {
  const novoFollowup = calcularProximoFollowupPorStatus("Convite enviado", DATA_HOJE);
  assert.equal(isAtividadeHoje({ dataPrevista: novoFollowup }), false);
  assert.equal(isAtividadeAtrasada({ dataPrevista: novoFollowup }), false);
  assert.equal(isAtividadeFutura({ dataPrevista: novoFollowup }), true);
});

test("(17) reagendar mantém o status inalterado — aplicarRegraFollowupPorStatus(status atual -> mesmo status) só recalcula a data", () => {
  const contato = { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" };
  const patch = aplicarRegraFollowupPorStatus(contato, contato.status);
  assert.equal(patch.status, "Convite enviado"); // nunca avança de etapa
  assert.equal(patch.proximo_followup, calcularProximoFollowupPorStatus("Convite enviado"));
});

test("(18) reagendar duas vezes seguidas (duplo clique) é idempotente — mesmo resultado, nunca cria duplicidade", () => {
  const contato = { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" };
  const patch1 = aplicarRegraFollowupPorStatus(contato, "Convite enviado");
  const patch2 = aplicarRegraFollowupPorStatus(contato, "Convite enviado");
  assert.deepEqual(patch1, patch2);
});

test("(19) coluna 'Próxima ação' continua 'Verificar aceite da conexão' para 'Convite enviado', em Hoje e em Atrasada — o rótulo do botão não depende da janela", () => {
  assert.equal(getTipoAtividadeContato({ status: "Convite enviado" }), "verificar_aceite");
  assert.equal(getRotuloReagendarCadencia("Convite enviado"), "Ainda não aceitou — reagendar +2 dias");
});

// ---------------------------------------------------------------------------
// Prazo de oportunidades e negociações — oportunidade/negócio sem data
// operacional (dataPrevista null) nunca aparece em Hoje/Atrasadas/Futuras,
// mas TAMBÉM nunca deve ser forçado para lá com uma data errada (achado desta
// tarefa: dataPrevista vinha de data_prevista_fechamento, o forecast, não a
// data operacional — corrigido em useAtividadesData.ts).
// ---------------------------------------------------------------------------

test("(33/35/37) oportunidade/negócio com dataPrevista=null nunca é Hoje, Atrasada nem Futura — cai em 'sem próxima ação', nunca desaparece silenciosamente do total pendente", () => {
  const semData = { dataPrevista: null };
  assert.equal(isAtividadeHoje(semData), false);
  assert.equal(isAtividadeAtrasada(semData), false);
  assert.equal(isAtividadeFutura(semData), false);
});

test("(38/43) getResumoAtividades: oportunidade sem data conta em totalPendentes/totalOportunidades mas NUNCA em totalHoje/totalAtrasadas/totalFuturas — nunca usa data_prevista_fechamento (forecast) como substituto", () => {
  const resumo = getResumoAtividades([
    { dataPrevista: null, natureza: "oportunidade" as NaturezaAtividade },
    { dataPrevista: DATA_HOJE, natureza: "oportunidade" as NaturezaAtividade },
    { dataPrevista: DATA_ONTEM, natureza: "oportunidade" as NaturezaAtividade },
  ]);
  assert.equal(resumo.totalOportunidades, 3);
  assert.equal(resumo.totalPendentes, 3);
  assert.equal(resumo.totalHoje, 1);
  assert.equal(resumo.totalAtrasadas, 1);
  assert.equal(resumo.totalFuturas, 0);
});

test("(34/39) oportunidade/negócio com data anterior a hoje entra em Atrasadas com dias de atraso calculados corretamente", () => {
  const atrasada = { dataPrevista: DATA_ONTEM };
  assert.equal(isAtividadeAtrasada(atrasada), true);
  assert.equal(diasDeAtraso(DATA_ONTEM), 1);
});

// contatoTemFollowupVencido/contatoTemFollowupHoje/getAtividadesVencidas/
// getAtividadesDoDia MORARAM AQUI e foram movidas para verificacoesAceite.test.ts
// em 2026-08-14, junto com o código-fonte — ver o cabeçalho daquele arquivo.
