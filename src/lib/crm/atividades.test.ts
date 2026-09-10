// ---------------------------------------------------------------------------
// Testes da regra de follow-up para o novo status "Em conversa" (não deve ter
// cadência automática inventada — ver comentário em constants.ts/situacao.ts).
//
// Rodar: npx tsx --test src/lib/crm/atividades.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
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
  contatoAtivoSemProximaAcao,
  STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL,
  hojeISO,
  ehDiaUtilComercial,
  ehFimDeSemana,
  adicionarDiasUteis,
  proximoDiaUtil,
  limiteVencidoAte,
  ultimoDiaUtilAte,
  isFollowupVencido,
  isFollowupHoje,
  somarDias,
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
  // "hoje"/"ontem" FIXOS (quarta e terça-feira, nunca `new Date()` real) —
  // achado real de 2026-08-22 (uma sexta-feira vista de um sábado real):
  // classificarDataPrevista é DELIBERADAMENTE ciente de fim de semana ("o CRM
  // não pode contar sábado e domingo como dias de atraso" — ver docstring em
  // atividades.ts) — uma tarefa vencida numa sexta continua "hoje" no
  // sábado/domingo, só vira "atrasada" na terça seguinte. Usar `new Date()`
  // real tornava este teste dependente do dia da semana em que rodasse
  // (passava de segunda a sexta, falhava se rodado num fim de semana ou na
  // segunda seguinte a uma sexta) — nunca um bug da régua em si, só do teste
  // não fixar uma data de referência. Duas datas úteis consecutivas (terça/
  // quarta) eliminam a ambiguidade, sempre.
  const hoje = "2026-08-19"; // quarta-feira
  const ontem = "2026-08-18"; // terça-feira

  const tarefas = [
    { status: "Aberta", data_vencimento: hoje }, // conta em "hoje"
    { status: "Concluída", data_vencimento: hoje }, // NÃO deve contar, mesmo vencendo hoje
    { status: "Aberta", data_vencimento: ontem }, // conta em "atrasadas"
    { status: "Cancelada", data_vencimento: ontem }, // NÃO deve contar, mesmo atrasada
  ];

  // Mesma composição usada em src/routes/index.tsx: filtra ANTES de montar o resumo.
  const resumo = getResumoAtividades(
    tarefas
      .filter((t) => !isTarefaSemAtividade(t.status))
      .map((t) => ({ dataPrevista: t.data_vencimento, natureza: "tarefa" as NaturezaAtividade })),
    hoje,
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
  // Base numa segunda (2026-01-12) — +7 dias corridos cai noutra segunda,
  // então o resultado é o mesmo com ou sem normalização de fim de semana;
  // o teste de normalização em si mora em bloco próprio mais abaixo.
  assert.equal(
    calcularProximoFollowupPorStatus("Apresentação enviada", "2026-01-12"),
    "2026-01-19",
  );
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

test("getIntervaloFollowupPreset('vencido') usa limiteVencidoAte, sem limite inferior", () => {
  // 2026-01-12 é uma SEGUNDA — o limite é a sexta anterior (09), nunca o
  // domingo (11). Corrigido de "2026-01-10" (um sábado) na auditoria de
  // 2026-09-05: naquela data o teste afirmava `ate = 2026-01-09` (sexta) para
  // um sábado, que é exatamente o off-by-one de fim de semana descoberto —
  // o limite certo num sábado é a QUINTA (08), porque a sexta ainda está "em
  // dia". Ver o bloco "LIMITE DE VENCIDO × RÉGUA POR LINHA" no fim deste arquivo.
  const segunda = getIntervaloFollowupPreset("vencido", "2026-01-12");
  assert.equal(segunda.de, null);
  assert.equal(segunda.ate, "2026-01-09");

  const sabado = getIntervaloFollowupPreset("vencido", "2026-01-10");
  assert.equal(sabado.ate, "2026-01-08", "num sábado, a sexta ainda não venceu");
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

test("classificarTarefaPorData: tarefa aberta com vencimento hoje -> só 'hoje' (e 'aberta')", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-15" }, HOJE);
  assert.deepEqual(flags, {
    vencida: false,
    hoje: true,
    futura: false,
    concluida: false,
    aberta: true,
  });
});

test("classificarTarefaPorData: tarefa aberta com vencimento no passado -> só 'vencida' (e 'aberta')", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-10" }, HOJE);
  assert.deepEqual(flags, {
    vencida: true,
    hoje: false,
    futura: false,
    concluida: false,
    aberta: true,
  });
});

test("classificarTarefaPorData: tarefa aberta com vencimento no futuro -> só 'futura' (e 'aberta')", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: "2026-03-20" }, HOJE);
  assert.deepEqual(flags, {
    vencida: false,
    hoje: false,
    futura: true,
    concluida: false,
    aberta: true,
  });
});

test("classificarTarefaPorData: sem data de vencimento -> não é hoje/vencida/futura, mas CONTINUA 'aberta' (nunca some da visão padrão)", () => {
  const flags = classificarTarefaPorData({ status: "Aberta", data_vencimento: null }, HOJE);
  assert.deepEqual(flags, {
    vencida: false,
    hoje: false,
    futura: false,
    concluida: false,
    aberta: true,
  });
});

test("classificarTarefaPorData: 'Concluída' nunca é vencida/hoje/futura/aberta, mesmo com data vencida, e conta como concluída", () => {
  const flags = classificarTarefaPorData(
    { status: "Concluída", data_vencimento: "2026-03-01" },
    HOJE,
  );
  assert.deepEqual(flags, {
    vencida: false,
    hoje: false,
    futura: false,
    concluida: true,
    aberta: false,
  });
});

test("classificarTarefaPorData: 'Cancelada' nunca é vencida/hoje/futura/aberta E não conta como concluída (só aparece na aba Todas)", () => {
  const flags = classificarTarefaPorData(
    { status: "Cancelada", data_vencimento: "2026-03-01" },
    HOJE,
  );
  assert.deepEqual(flags, {
    vencida: false,
    hoje: false,
    futura: false,
    concluida: false,
    aberta: false,
  });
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
    id: "1",
    titulo: "Ligar para o cliente",
    status: "Aberta",
    _vencida: true,
    _hoje: false,
    _futura: false,
    _concluida: false,
  };
  const limpo = removerFlagsClienteTarefa(linhaDecorada);
  assert.deepEqual(limpo, { id: "1", titulo: "Ligar para o cliente", status: "Aberta" });
});

test("removerFlagsClienteTarefa preserva campos reais de tarefas intactos", () => {
  const limpo = removerFlagsClienteTarefa({
    id: "1",
    titulo: "X",
    empresa_id: "e1",
    prioridade: "Alta",
    _concluida: true,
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

test("tarefaPertenceView: 'aberto' inclui vencida/hoje/futura E aberta-sem-data — SEMPRE que 'aberta' for true; nunca concluída/cancelada", () => {
  const base = { vencida: false, hoje: false, futura: false, concluida: false, aberta: false };
  // Vencida, hoje e futura: bug real reproduzido (card "Total" mostrava 1 tarefa
  // futura, mas a visão padrão antiga "hoje-atrasadas" nunca a incluía).
  assert.equal(tarefaPertenceView("aberto", { ...base, vencida: true, aberta: true }), true);
  assert.equal(tarefaPertenceView("aberto", { ...base, hoje: true, aberta: true }), true);
  assert.equal(tarefaPertenceView("aberto", { ...base, futura: true, aberta: true }), true);
  // Aberta sem data_vencimento (as 3 flags de data ficam false, só 'aberta' diz que
  // ainda é trabalho pendente) — nunca pode ficar invisível na visão padrão.
  assert.equal(tarefaPertenceView("aberto", { ...base, aberta: true }), true);
  // Concluída/Cancelada: aberta:false — nunca aparecem em "Em aberto".
  assert.equal(tarefaPertenceView("aberto", { ...base, concluida: true, aberta: false }), false);
  assert.equal(tarefaPertenceView("aberto", { ...base, aberta: false }), false);
});

test("tarefaPertenceView: 'concluidas' usa o flag 'concluida' (status exato 'Concluída', não 'Cancelada')", () => {
  const canceladaFlags = classificarTarefaPorData(
    { status: "Cancelada", data_vencimento: null },
    HOJE,
  );
  const concluidaFlags = classificarTarefaPorData(
    { status: "Concluída", data_vencimento: null },
    HOJE,
  );
  assert.equal(tarefaPertenceView("concluidas", canceladaFlags), false);
  assert.equal(tarefaPertenceView("concluidas", concluidaFlags), true);
});

test("tarefaPertenceView: 'todas' sempre true, independente dos flags", () => {
  assert.equal(
    tarefaPertenceView("todas", {
      vencida: false,
      hoje: false,
      futura: false,
      concluida: false,
      aberta: false,
    }),
    true,
  );
  assert.equal(
    tarefaPertenceView("todas", {
      vencida: true,
      hoje: true,
      futura: true,
      concluida: true,
      aberta: true,
    }),
    true,
  );
});

test("tarefaPertenceView: 'atrasadas'/'hoje'/'futuras' mapeiam 1:1 para o flag homônimo, nada mais", () => {
  const base = { vencida: false, hoje: false, futura: false, concluida: false, aberta: true };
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

test("(2026-08-20) 'Conectado' agenda a primeira mensagem para daqui a 2 dias — pedido explícito do usuário: 'toda vez que um contato passar para Conectado ele é agendado para aparecer em atividades depois de dois dias'", () => {
  assert.equal(calcularProximoFollowupPorStatus("Conectado", "2026-01-10"), "2026-01-12");
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("Conectado"));
});

test("(2026-08-20) ao mudar de 'Convite enviado' (cadência) para 'Conectado', proximo_followup passa a ser hoje+2 dias — nunca fica null nem herda a data antiga", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "Conectado",
  );
  assert.equal(patch.status, "Conectado");
  assert.equal(patch.proximo_followup, calcularProximoFollowupPorStatus("Conectado"));
});

test("aceite NA 2ª verificação ('Não aceitou' -> 'Conectado') também recalcula proximo_followup para +2 dias a partir de hoje", () => {
  // Mesma regra genérica de entrada na cadência (STATUS_COM_CADENCIA_AUTOMATICA
  // inclui 'Conectado' desde 2026-08-20), mas vale a prova explícita: aceite
  // depois da 1ª verificação (já em 'Não aceitou', aguardando a 2ª) precisa
  // agendar a primeira mensagem do mesmo jeito que aceite antes da 1ª.
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Não aceitou", data_primeira_abordagem: "2026-01-01" },
    "Conectado",
  );
  assert.equal(patch.status, "Conectado");
  assert.equal(patch.proximo_followup, calcularProximoFollowupPorStatus("Conectado"));
});

test("(2026-08-20) vencimento da cadência de 'Conectado' entra em Atividades corretamente (data vencida = atrasada, com tipo definido) — mesmo padrão de 'Apresentação enviada'", () => {
  const prazo = calcularProximoFollowupPorStatus("Conectado", "2020-01-01");
  const contato = { status: "Conectado", proximo_followup: prazo };
  assert.equal(isAtividadeAtrasada({ dataPrevista: contato.proximo_followup }), true);
  assert.equal(getTipoAtividadeContato(contato), "enviar_primeira_mensagem");
});

test("(2026-08-20) 'Conectado' ganha botão de reagendar cadência, igual às outras etapas com cadência automática", () => {
  assert.equal(
    getRotuloReagendarCadencia("Conectado"),
    "Ainda sem primeira mensagem — reagendar +2 dias",
  );
});

test("(6) 'Não aceitou' reagenda para exatamente 7 dias corridos (a 2ª e última verificação; era 2)", () => {
  // Régua alterada em 2026-08-04: a 2ª verificação passou de +2 para +7 dias.
  // Com +2/+2/+2 a mesma verificação voltava para "atrasadas" três vezes em seis
  // dias — origem do volume excessivo de atividades. Base numa segunda
  // (2026-01-12): +7 cai noutra segunda, mesmo resultado com ou sem
  // normalização de fim de semana (ver bloco de normalização mais abaixo).
  assert.equal(calcularProximoFollowupPorStatus("Não aceitou", "2026-01-12"), "2026-01-19");
});

test("(7) mudar para 'Não aceitou' recalcula proximo_followup a partir de hoje — remove a atividade da lista de atrasadas atual", () => {
  const patch = aplicarRegraFollowupPorStatus(
    { status: "Convite enviado", data_primeira_abordagem: "2026-01-01" },
    "Não aceitou",
  );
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
  assert.equal(
    getTipoAtividadeContato({ status: "Apresentação enviada" }),
    "verificar_resposta_apresentacao",
  );
  assert.equal(getTipoAtividadeContato({ status: "Abordado" }), null);
  // Legado — mesmo tratamento de "Abordado": nunca reaparece em Atividades.
  assert.equal(getTipoAtividadeContato({ status: "1º MENSAGEM ENVIADA" }), null);
  assert.equal(getTipoAtividadeContato({ status: "2º MENSAGEM ENVIADA" }), null);
});

test("contatoAtivoSemProximaAcao: true para status ativo sem NENHUM proximo_followup (nem passado, nem futuro)", () => {
  assert.equal(contatoAtivoSemProximaAcao({ status: "Conectado", proximo_followup: null }), true);
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Agendado", proximo_followup: null }),
    true,
    "'Agendado' não tem cadência automática — próxima ação é sempre manual",
  );
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Em proposta", proximo_followup: undefined }),
    true,
  );
});

test("contatoAtivoSemProximaAcao: false quando já existe proximo_followup, mesmo vencido (isso é 'vencido', não 'sem próxima ação')", () => {
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Conectado", proximo_followup: "2020-01-02" }),
    false,
  );
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Conectado", proximo_followup: hojeISO() }),
    false,
  );
});

test("contatoAtivoSemProximaAcao: false para 'Em nutrição' (nunca gera prazo por desenho, não é uma falha de cobertura) e para status encerrado/Ganho", () => {
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Em nutrição", proximo_followup: null }),
    false,
  );
  assert.equal(contatoAtivoSemProximaAcao({ status: "Ganho", proximo_followup: null }), false);
  assert.equal(contatoAtivoSemProximaAcao({ status: "Perdido", proximo_followup: null }), false);
});

test("contatoAtivoSemProximaAcao: false para 'Não conectado' mesmo sem proximo_followup — lead ainda não abordado é estoque normal de prospecção, não uma falha de cobertura", () => {
  assert.equal(
    contatoAtivoSemProximaAcao({ status: "Não conectado", proximo_followup: null }),
    false,
  );
});

test("STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL: contém exatamente os status ativos que a UI classifica como 'sem próxima ação' — drill-down de Indicadores/Operação depende deste array bater com a régua real, não uma segunda lista escrita à mão", () => {
  for (const status of STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL) {
    assert.equal(
      contatoAtivoSemProximaAcao({ status, proximo_followup: null }),
      true,
      `esperava que '${status}' fosse elegível a "sem próxima ação" quando proximo_followup é null`,
    );
  }
  // "Não conectado" nunca entra (estoque de prospecção, não falha de cobertura)
  assert.equal(STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL.includes("Não conectado"), false);
  // "Em nutrição" nunca entra (não gera prazo por desenho)
  assert.equal(STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL.includes("Em nutrição"), false);
  // status terminais nunca entram
  assert.equal(STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL.includes("Ganho"), false);
  assert.equal(STATUS_ATIVO_SEM_PROXIMA_ACAO_ELEGIVEL.includes("Perdido"), false);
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
  for (const statusAtual of [
    "Não abordado",
    "Conectado",
    "1º MENSAGEM ENVIADA",
    "Em conversa",
    "Oportunidade criada",
  ]) {
    const opcoes = getTransicoesValidasStatus(statusAtual);
    assert.ok(
      opcoes.includes("Perdido"),
      `Perdido deveria estar disponível a partir de "${statusAtual}"`,
    );
    assert.ok(
      !opcoes.includes("Sem interesse"),
      "'Sem interesse' deixou de ser status — agora é motivo estruturado de 'Perdido'",
    );
    assert.ok(
      !opcoes.includes("Sem fit"),
      "'Sem fit' deixou de ser status — agora é motivo estruturado de 'Perdido'",
    );
  }
});

test("(14) patch de mudança para 'Perdido' pode ser combinado com motivo_perda no mesmo objeto (persistência atômica)", () => {
  const patch = {
    ...aplicarRegraFollowupPorStatus({ status: "1º MENSAGEM ENVIADA" }, "Perdido"),
    motivo_perda: "Optou por concorrente",
  };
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
  const a = {
    dataPrevista: DATA_HOJE,
    rotuloReagendar: getRotuloReagendarCadencia("Convite enviado"),
  };
  assert.equal(isAtividadeHoje(a), true);
  assert.equal(podeReagendarCadencia(a), true);
});

test("(10) botão aparece: atividade ATRASADA + status 'Convite enviado' (comportamento já existente, preservado)", () => {
  // Datas fixas (terça -> quarta, dois dias úteis normais) — nunca DATA_ONTEM aqui:
  // se "ontem" caísse num fim de semana, isAtividadeAtrasada mudaria de resultado
  // (ver regra de 2026-08-21), tornando o teste dependente do dia real de execução.
  const a = {
    dataPrevista: "2026-02-10",
    rotuloReagendar: getRotuloReagendarCadencia("Convite enviado"),
  };
  assert.equal(isAtividadeAtrasada(a, "2026-02-11"), true);
  assert.equal(podeReagendarCadencia(a, "2026-02-11"), true);
});

test("(11) botão NÃO aparece: atividade FUTURA, mesmo com status de cadência", () => {
  const a = {
    dataPrevista: DATA_AMANHA,
    rotuloReagendar: getRotuloReagendarCadencia("Convite enviado"),
  };
  assert.equal(isAtividadeFutura(a), true);
  assert.equal(podeReagendarCadencia(a), false);
});

test("(12) botão NÃO aparece: status fora da cadência automática (rotuloReagendar null), mesmo Hoje ou Atrasada", () => {
  const hojeSemCadencia = {
    dataPrevista: DATA_HOJE,
    rotuloReagendar: getRotuloReagendarCadencia("Em conversa"),
  };
  const atrasadaSemCadencia = {
    dataPrevista: DATA_ONTEM,
    rotuloReagendar: getRotuloReagendarCadencia("Respondeu"),
  };
  assert.equal(podeReagendarCadencia(hojeSemCadencia), false);
  assert.equal(podeReagendarCadencia(atrasadaSemCadencia), false);
});

test("(13) botão NÃO aparece: sem dataPrevista (nunca é Hoje nem Atrasada)", () => {
  const a = { dataPrevista: null, rotuloReagendar: getRotuloReagendarCadencia("Convite enviado") };
  assert.equal(podeReagendarCadencia(a), false);
});

test("(15) a exibição depende da ETAPA DA CADÊNCIA, não apenas da janela — 'Apresentação enviada' habilita o botão em Hoje; 'Abordado' nunca (sem cadência)", () => {
  const apresentacaoHoje = {
    dataPrevista: DATA_HOJE,
    rotuloReagendar: getRotuloReagendarCadencia("Apresentação enviada"),
  };
  const abordadoHoje = {
    dataPrevista: DATA_HOJE,
    rotuloReagendar: getRotuloReagendarCadencia("Abordado"),
  };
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
  assert.equal(
    getRotuloReagendarCadencia("Convite enviado"),
    "Ainda não aceitou — reagendar +2 dias",
  );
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
  // Datas fixas (segunda/terça) — nunca DATA_ONTEM aqui, mesmo motivo do teste (10)/(34/39).
  const resumo = getResumoAtividades(
    [
      { dataPrevista: null, natureza: "oportunidade" as NaturezaAtividade },
      { dataPrevista: "2026-02-10", natureza: "oportunidade" as NaturezaAtividade },
      { dataPrevista: "2026-02-09", natureza: "oportunidade" as NaturezaAtividade },
    ],
    "2026-02-10",
  );
  assert.equal(resumo.totalOportunidades, 3);
  assert.equal(resumo.totalPendentes, 3);
  assert.equal(resumo.totalHoje, 1);
  assert.equal(resumo.totalAtrasadas, 1);
  assert.equal(resumo.totalFuturas, 0);
});

test("(34/39) oportunidade/negócio com data anterior a hoje entra em Atrasadas com dias de atraso calculados corretamente", () => {
  // Datas fixas de segunda a terça (dois dias úteis normais, sem fim de semana
  // no meio) — nunca DATA_ONTEM/hojeISO() real aqui, pelo mesmo motivo do teste (10).
  const atrasada = { dataPrevista: "2026-02-09" };
  assert.equal(isAtividadeAtrasada(atrasada, "2026-02-10"), true);
  assert.equal(diasDeAtraso("2026-02-09", "2026-02-10"), 1);
});

// ---------------------------------------------------------------------------
// Fim de semana nunca conta para fins de atraso (2026-08-21, a pedido
// explícito do usuário): "o CRM não pode contar sábado e domingo como dias a
// ser contados para fins de atraso, apenas de segunda a sexta-feira" — e,
// especificamente, "se o follow-up cair sábado ou domingo, ele continua
// aparecendo em atividades de HOJE até segunda-feira, não será movido para
// atividades atrasadas". Datas fixas: 2026-02-14=sábado, 02-15=domingo,
// 02-16=segunda, 02-17=terça, 02-13=sexta (ver classificarDataPrevista).
// ---------------------------------------------------------------------------

test("follow-up de SÁBADO continua 'Hoje' no sábado, no domingo E na segunda — só vira 'Atrasada' na terça", () => {
  const a = { dataPrevista: "2026-02-14" }; // sábado
  assert.equal(isAtividadeHoje(a, "2026-02-14"), true, "sábado (o próprio dia)");
  assert.equal(isAtividadeHoje(a, "2026-02-15"), true, "domingo");
  assert.equal(isAtividadeHoje(a, "2026-02-16"), true, "segunda-feira");
  assert.equal(isAtividadeAtrasada(a, "2026-02-14"), false);
  assert.equal(isAtividadeAtrasada(a, "2026-02-15"), false);
  assert.equal(isAtividadeAtrasada(a, "2026-02-16"), false);
  assert.equal(isAtividadeAtrasada(a, "2026-02-17"), true, "terça — agora sim atrasada");
  assert.equal(
    diasDeAtraso("2026-02-14", "2026-02-17"),
    1,
    "só a terça conta — segunda não é 'novo' dia útil aqui, é o prazo em si",
  );
});

test("follow-up de DOMINGO segue a mesma regra do sábado — 'Hoje' até segunda, 'Atrasada' só na terça", () => {
  const a = { dataPrevista: "2026-02-15" }; // domingo
  assert.equal(isAtividadeHoje(a, "2026-02-15"), true);
  assert.equal(isAtividadeHoje(a, "2026-02-16"), true);
  assert.equal(isAtividadeAtrasada(a, "2026-02-16"), false);
  assert.equal(isAtividadeAtrasada(a, "2026-02-17"), true);
});

test("follow-up de SEXTA (dia útil normal) não fica 'preso' no fim de semana: sexta/sábado/domingo são 'Hoje', mas a segunda JÁ conta como 1º dia útil de atraso", () => {
  const a = { dataPrevista: "2026-02-13" }; // sexta
  assert.equal(isAtividadeHoje(a, "2026-02-13"), true, "a própria sexta");
  assert.equal(isAtividadeHoje(a, "2026-02-14"), true, "sábado — nenhum dia útil passou ainda");
  assert.equal(isAtividadeHoje(a, "2026-02-15"), true, "domingo — nenhum dia útil passou ainda");
  assert.equal(
    isAtividadeAtrasada(a, "2026-02-16"),
    true,
    "segunda — 1 dia útil já passou desde sexta",
  );
  assert.equal(diasDeAtraso("2026-02-13", "2026-02-16"), 1);
  assert.equal(
    diasDeAtraso("2026-02-13", "2026-02-17"),
    2,
    "terça soma mais 1, sábado/domingo nunca somaram nada",
  );
});

test("diasDeAtraso nunca soma sábado/domingo à contagem, mesmo em atrasos de várias semanas", () => {
  // Vencido há 2 semanas de calendário (14 dias corridos), mas só 10 são úteis.
  assert.equal(diasDeAtraso("2026-02-02", "2026-02-16"), 10);
});

test("getIntervaloFollowupPreset('vencido'): o limite superior pula o fim de semana — nunca inclui um follow-up de sábado/domingo que ainda está em 'Hoje'", () => {
  // hoje = segunda (02-16): o dia útil anterior é sexta (02-13), não domingo.
  assert.equal(getIntervaloFollowupPreset("vencido", "2026-02-16").ate, "2026-02-13");
  // hoje = terça (02-17): o dia útil anterior é a própria segunda (02-16).
  assert.equal(getIntervaloFollowupPreset("vencido", "2026-02-17").ate, "2026-02-16");
});

// ---------------------------------------------------------------------------
// Auditoria de 2026-08-30 — bug real: "manhã de segunda-feira, Dashboard
// mostra Atividades atrasadas que venceram/avançaram durante sábado e
// domingo". Causa-raiz: consumidores que comparavam a data direto contra
// "hoje" (RPC dashboard_kpis_agregados, filtros de /tarefas) SEM passar pela
// classificação central (classificarDataPrevista). Esta seção fecha os dois
// ângulos do pedido: (1) prova exaustivamente que a fonte central já estava
// certa (era assim desde 2026-08-21 — nada mudou aqui) e (2) testa as duas
// primitivas novas (ehDiaUtilComercial/adicionarDiasUteis) que completam a
// "semântica única reutilizável de calendário comercial" pedida.
//
// Datas fixas (mesma semana já usada acima): 2026-02-13=sexta, 02-14=sábado,
// 02-15=domingo, 02-16=segunda, 02-17=terça.
// ---------------------------------------------------------------------------

test("cenário completo de segunda-feira pela manhã (hoje = 2026-02-16, segunda) — A a E do pedido, todos numa função só (isAtividadeHoje/isAtividadeAtrasada/isAtividadeFutura)", () => {
  const HOJE_SEGUNDA = "2026-02-16";
  const A_prazoSextaAnterior = { dataPrevista: "2026-02-13" };
  const B_prazoSabado = { dataPrevista: "2026-02-14" };
  const C_prazoDomingo = { dataPrevista: "2026-02-15" };
  const D_prazoSegunda = { dataPrevista: "2026-02-16" };
  const E_prazoTerca = { dataPrevista: "2026-02-17" };

  assert.equal(
    isAtividadeAtrasada(A_prazoSextaAnterior, HOJE_SEGUNDA),
    true,
    "A: sexta anterior -> ATRASADA",
  );
  assert.equal(isAtividadeHoje(A_prazoSextaAnterior, HOJE_SEGUNDA), false, "A nunca é Hoje");

  assert.equal(isAtividadeHoje(B_prazoSabado, HOJE_SEGUNDA), true, "B: sábado -> HOJE");
  assert.equal(
    isAtividadeAtrasada(B_prazoSabado, HOJE_SEGUNDA),
    false,
    "B nunca é Atrasada na segunda",
  );

  assert.equal(isAtividadeHoje(C_prazoDomingo, HOJE_SEGUNDA), true, "C: domingo -> HOJE");
  assert.equal(
    isAtividadeAtrasada(C_prazoDomingo, HOJE_SEGUNDA),
    false,
    "C nunca é Atrasada na segunda",
  );

  assert.equal(isAtividadeHoje(D_prazoSegunda, HOJE_SEGUNDA), true, "D: segunda -> HOJE");
  assert.equal(isAtividadeAtrasada(D_prazoSegunda, HOJE_SEGUNDA), false, "D nunca é Atrasada");

  assert.equal(isAtividadeFutura(E_prazoTerca, HOJE_SEGUNDA), true, "E: terça -> FUTURA");
  assert.equal(isAtividadeHoje(E_prazoTerca, HOJE_SEGUNDA), false, "E nunca é Hoje");
  assert.equal(isAtividadeAtrasada(E_prazoTerca, HOJE_SEGUNDA), false, "E nunca é Atrasada");
});

test("ehDiaUtilComercial/ehFimDeSemana são complementares para toda a semana", () => {
  const semana: [string, boolean][] = [
    ["2026-02-13", true], // sexta
    ["2026-02-14", false], // sábado
    ["2026-02-15", false], // domingo
    ["2026-02-16", true], // segunda
    ["2026-02-17", true], // terça
  ];
  for (const [data, util] of semana) {
    assert.equal(ehDiaUtilComercial(data), util, data);
    assert.equal(ehFimDeSemana(data), !util, data);
  }
});

test("adicionarDiasUteis: segunda +1 -> terça; quinta +1 -> sexta; sexta +1 -> segunda; sexta +2 -> terça — sábado/domingo nunca contam, mesmo no meio da contagem", () => {
  assert.equal(adicionarDiasUteis("2026-02-16", 1), "2026-02-17", "segunda +1 -> terça");
  assert.equal(adicionarDiasUteis("2026-02-12", 1), "2026-02-13", "quinta +1 -> sexta");
  assert.equal(
    adicionarDiasUteis("2026-02-13", 1),
    "2026-02-16",
    "sexta +1 -> segunda (pula sáb/dom)",
  );
  assert.equal(
    adicionarDiasUteis("2026-02-13", 2),
    "2026-02-17",
    "sexta +2 -> terça (pula sáb/dom inteiro)",
  );
});

test("proximoDiaUtil normaliza sábado/domingo para a segunda seguinte; dia útil não muda", () => {
  assert.equal(proximoDiaUtil("2026-02-14"), "2026-02-16", "sábado normalizado -> segunda");
  assert.equal(proximoDiaUtil("2026-02-15"), "2026-02-16", "domingo normalizado -> segunda");
  assert.equal(proximoDiaUtil("2026-02-16"), "2026-02-16", "segunda (dia útil) fica igual");
  assert.equal(proximoDiaUtil("2026-02-13"), "2026-02-13", "sexta (dia útil) fica igual");
});

test("virada de semana (sexta -> sábado -> domingo -> segunda) para um prazo de SEXTA: o fim de semana nunca soma atraso extra — segunda soma exatamente +1 (o dia útil real que passou), nunca +2 ou +3 por causa do sábado/domingo no meio", () => {
  const prazoSexta = "2026-02-13";
  assert.equal(
    diasDeAtraso(prazoSexta, "2026-02-14"),
    0,
    "sábado: ainda 'Hoje', 0 dias úteis de atraso",
  );
  assert.equal(
    diasDeAtraso(prazoSexta, "2026-02-15"),
    0,
    "domingo: ainda 'Hoje', 0 dias úteis de atraso",
  );
  assert.equal(
    diasDeAtraso(prazoSexta, "2026-02-16"),
    1,
    "segunda: exatamente 1 dia útil de atraso — o próprio fim de semana nunca soma nada",
  );
  assert.equal(
    diasDeAtraso(prazoSexta, "2026-02-17"),
    2,
    "terça: soma mais 1 (não 3) — cada dia útil real soma exatamente 1",
  );
});

test("virada de semana para um prazo de SÁBADO/DOMINGO (o cenário do bug real): nunca gera atraso nenhum até terça — sábado/domingo/segunda são todos 'Hoje'", () => {
  const prazoSabado = "2026-02-14";
  assert.equal(diasDeAtraso(prazoSabado, "2026-02-14"), 0, "sábado (o próprio dia)");
  assert.equal(diasDeAtraso(prazoSabado, "2026-02-15"), 0, "domingo");
  assert.equal(
    diasDeAtraso(prazoSabado, "2026-02-16"),
    0,
    "segunda — NUNCA atrasada (era o bug relatado)",
  );
  assert.equal(diasDeAtraso(prazoSabado, "2026-02-17"), 1, "terça: só agora 1 dia útil de atraso");
});

test("geração da cadência (calcularProximoFollowupPorStatus) é dias corridos puros, DE PROPÓSITO nunca normaliza o pouso final para o próximo dia útil — a correção do fim de semana mora inteiramente na leitura (classificarDataPrevista), nunca na escrita", () => {
  // Decisão explícita da auditoria de 2026-08-30: normalizar aqui foi
  // avaliado e descartado — quebraria scripts/cadenciaSync.ts (deriva um
  // NÚMERO FIXO de dias medindo esta função contra uma data-base arbitrária;
  // normalizar faria esse número variar conforme o dia da semana da base) e
  // divergiria da extensão Chrome, que replica um número fixo de dias
  // corridos e nunca recalcula "próximo dia útil" sozinha. Mesmo com o
  // resultado pousando num sábado, a LEITURA (isAtividadeHoje/
  // isAtividadeAtrasada, testado exaustivamente acima) já trata isso
  // corretamente — nunca fica "Atrasada" antes da terça.
  const baseSabado = "2026-02-07";
  assert.equal(ehFimDeSemana(baseSabado), true, "sanity check da própria fixture");
  const resultado = calcularProximoFollowupPorStatus("Em agendamento", baseSabado) as string;
  assert.equal(
    resultado,
    "2026-02-14",
    "7 dias corridos a partir de sábado = sábado seguinte, SEM normalização",
  );
  assert.equal(
    ehFimDeSemana(resultado),
    true,
    "o pouso bruto pode cair num fim de semana — é esperado e tratado na leitura",
  );
  // Prova de que a leitura absorve isso corretamente mesmo sem normalização
  // na escrita: nunca "Atrasada" antes da terça seguinte.
  assert.equal(isAtividadeHoje({ dataPrevista: resultado }, resultado), true, "o próprio sábado");
  assert.equal(
    isAtividadeHoje({ dataPrevista: resultado }, "2026-02-16"),
    true,
    "segunda seguinte",
  );
  assert.equal(
    isAtividadeAtrasada({ dataPrevista: resultado }, "2026-02-16"),
    false,
    "nunca atrasada na segunda",
  );
  assert.equal(
    isAtividadeAtrasada({ dataPrevista: resultado }, "2026-02-17"),
    true,
    "só atrasada na terça",
  );
});

// contatoTemFollowupVencido/contatoTemFollowupHoje/getAtividadesVencidas/
// getAtividadesDoDia MORARAM AQUI e foram movidas para verificacoesAceite.test.ts
// em 2026-08-14, junto com o código-fonte — ver o cabeçalho daquele arquivo.

// ---------------------------------------------------------------------------
// Guardas de consumidor — /tarefas (auditoria de 2026-08-30). Amarração
// ESTÁTICA (lê o código-fonte real, mesmo padrão de historico-integridade.test.ts):
// a view/métrica "atrasadas"/"hoje" da tela de Tarefas fazia comparação NAIVE
// contra `hoje` (`.eq("data_vencimento", hoje)` / `.lt(..., hoje)`) — bypassava
// completamente `classificarDataPrevista`/`diaUtilAnterior`, contando
// sábado/domingo como atraso (a causa-raiz relatada: "manhã de segunda,
// Dashboard mostra atrasadas que venceram no fim de semana" tinha o mesmo
// padrão em /tarefas). Corrigido usando `diaUtilAnterior(hoje)` como limite —
// nunca reimplementando a régua de fim de semana ali.
// ---------------------------------------------------------------------------

const fonteTarefasTsx = fs.readFileSync(
  path.join(process.cwd(), "src/routes/tarefas/index.tsx"),
  "utf8",
);

test("tarefas.tsx: usa limiteVencidoAte(hoje) como limite de 'atrasadas'/'hoje' — nunca compara data_vencimento direto contra `hoje` com eq()/lt() (a causa-raiz do bug de fim de semana)", () => {
  assert.match(
    fonteTarefasTsx,
    /limiteVencidoAte/,
    "sem isso, a view/métrica volta a contar sábado/domingo como atraso",
  );
  assert.doesNotMatch(
    fonteTarefasTsx,
    /diaUtilAnterior\(/,
    "diaUtilAnterior(hoje) direto é o off-by-one de fim de semana — use limiteVencidoAte",
  );
  const inicioFiltros = fonteTarefasTsx.indexOf("function aplicarFiltrosTarefas");
  assert.ok(inicioFiltros >= 0, "aplicarFiltrosTarefas precisa existir");
  const fimFiltros = fonteTarefasTsx.indexOf("\n  }\n\n", inicioFiltros);
  const corpoFiltros = fonteTarefasTsx.slice(
    inicioFiltros,
    fimFiltros === -1 ? undefined : fimFiltros,
  );
  assert.doesNotMatch(
    corpoFiltros,
    /\.eq\("data_vencimento",\s*hoje\)/,
    "'hoje' nunca pode ser `data_vencimento === hoje` — um vencimento de sábado/domingo nunca bateria com essa igualdade",
  );
  assert.doesNotMatch(
    corpoFiltros,
    /\.lt\("data_vencimento",\s*hoje\)/,
    "'atrasadas' nunca pode ser `data_vencimento < hoje` puro — conta sábado/domingo como atraso",
  );
});

test("tarefas.tsx: as métricas (chips Total/Hoje/Atrasadas) usam o MESMO limite diaUtilAnterior(hoje) que a view — nunca duas réguas divergentes na mesma tela", () => {
  // "data: metricas" (sem exigir "const {" na mesma linha): prettier pode
  // quebrar a desestruturação em múltiplas linhas quando ultrapassa a
  // largura configurada — o que importa é achar o bloco da query, nunca a
  // formatação exata numa única linha (mesmo ajuste já feito para os
  // anchors de ".insert" em oportunidadesNegocios-separacao.test.ts).
  const inicioMetricas = fonteTarefasTsx.indexOf("data: metricas");
  assert.notEqual(inicioMetricas, -1, "query de métricas não encontrada");
  const fimMetricas = fonteTarefasTsx.indexOf("\n  });", inicioMetricas);
  const corpoMetricas = fonteTarefasTsx.slice(inicioMetricas, fimMetricas);
  assert.match(
    corpoMetricas,
    /vencidoAte/,
    "as métricas precisam usar o mesmo limite calculado uma vez só",
  );
  assert.doesNotMatch(corpoMetricas, /\.eq\("data_vencimento",\s*hoje\)/);
  assert.doesNotMatch(corpoMetricas, /\.lt\("data_vencimento",\s*hoje\)/);
});

// ---------------------------------------------------------------------------
// LIMITE DE "VENCIDO" × RÉGUA POR LINHA — contrato travado dia a dia.
//
// BUG REAL que este bloco existe para impedir (encontrado em 2026-09-05, um
// SÁBADO): o limite de "vencido" era `diaUtilAnterior(hoje)`, que num sábado
// devolve a SEXTA — mas a régua canônica por linha (`isFollowupVencido`, via
// classificarDataPrevista) considera um follow-up de sexta ainda "em dia" no
// sábado e no domingo, porque nenhum DIA ÚTIL se passou. Nos fins de semana o
// filtro server-side (/leads, /contatos, /tarefas) e o KPI agregado do
// Dashboard marcavam como atrasado o que a régua por linha dizia estar em dia.
//
// A varredura abaixo cobre um ANO inteiro de "hoje" possíveis contra uma
// janela de datas ao redor de cada um — inclusive todos os sábados e domingos.
// Um teste que só rodasse com uma data fixa (ou só em dia útil) nunca pegaria
// isso: foi exatamente assim que o bug sobreviveu à auditoria anterior.
// ---------------------------------------------------------------------------

test("limiteVencidoAte concorda 100% com isFollowupVencido/isFollowupHoje em TODO dia do ano (inclui sábados e domingos)", () => {
  let diasVerificados = 0;
  let combinacoes = 0;
  let hoje = "2026-01-01";
  while (hoje <= "2026-12-31") {
    const ate = limiteVencidoAte(hoje);
    // Janela de 12 dias antes até 3 depois — cobre qualquer fim de semana e
    // feriado prolongado de calendário comercial simples.
    for (let delta = -12; delta <= 3; delta++) {
      const data = somarDias(hoje, delta);
      const dentroDoFiltro = data <= ate;
      const vencidoPelaRegua = isFollowupVencido({ proximo_followup: data }, hoje);
      assert.equal(
        dentroDoFiltro,
        vencidoPelaRegua,
        `divergência: hoje=${hoje} (${ehFimDeSemana(hoje) ? "fim de semana" : "dia útil"}) data=${data} ate=${ate} filtro=${dentroDoFiltro} régua=${vencidoPelaRegua}`,
      );
      combinacoes++;
    }
    diasVerificados++;
    hoje = somarDias(hoje, 1);
  }
  assert.equal(diasVerificados, 365, "deveria varrer o ano inteiro");
  assert.ok(combinacoes > 5000, `poucas combinações verificadas: ${combinacoes}`);
});

test("limiteVencidoAte: sábado e domingo se comportam exatamente como a sexta anterior (nenhum dia útil se passou)", () => {
  const sexta = "2026-09-04";
  const sabado = "2026-09-05";
  const domingo = "2026-09-06";
  const segunda = "2026-09-07";
  assert.equal(ehFimDeSemana(sabado), true);
  assert.equal(ehFimDeSemana(domingo), true);
  // Sexta, sábado e domingo compartilham o MESMO limite: quinta-feira.
  assert.equal(limiteVencidoAte(sexta), "2026-09-03");
  assert.equal(limiteVencidoAte(sabado), "2026-09-03");
  assert.equal(limiteVencidoAte(domingo), "2026-09-03");
  // Só na segunda a sexta passa a contar como vencida.
  assert.equal(limiteVencidoAte(segunda), "2026-09-04");
  // E a régua por linha diz o mesmo.
  assert.equal(isFollowupVencido({ proximo_followup: sexta }, sabado), false);
  assert.equal(isFollowupHoje({ proximo_followup: sexta }, sabado), true);
  assert.equal(isFollowupVencido({ proximo_followup: sexta }, segunda), true);
});

test("limiteVencidoAte: em dia útil o resultado é o dia útil anterior (nenhuma mudança de comportamento de segunda a sexta)", () => {
  // terça .. sexta -> dia anterior; segunda -> sexta anterior
  assert.equal(limiteVencidoAte("2026-09-08"), "2026-09-07"); // terça -> segunda
  assert.equal(limiteVencidoAte("2026-09-09"), "2026-09-08"); // quarta -> terça
  assert.equal(limiteVencidoAte("2026-09-10"), "2026-09-09"); // quinta -> quarta
  assert.equal(limiteVencidoAte("2026-09-11"), "2026-09-10"); // sexta -> quinta
  assert.equal(limiteVencidoAte("2026-09-07"), "2026-09-04"); // segunda -> sexta
});

test("ultimoDiaUtilAte: dia útil volta inalterado; sábado/domingo recuam para a sexta", () => {
  assert.equal(ultimoDiaUtilAte("2026-09-04"), "2026-09-04"); // sexta
  assert.equal(ultimoDiaUtilAte("2026-09-05"), "2026-09-04"); // sábado -> sexta
  assert.equal(ultimoDiaUtilAte("2026-09-06"), "2026-09-04"); // domingo -> sexta
  assert.equal(ultimoDiaUtilAte("2026-09-07"), "2026-09-07"); // segunda
});
