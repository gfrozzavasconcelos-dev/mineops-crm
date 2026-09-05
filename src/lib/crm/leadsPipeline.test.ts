import { test } from "node:test";
import assert from "node:assert/strict";
import {
  filtroCategoriaAtencaoParaStatus,
  contatoPertenceCategoriaAtencao,
  ORDENACOES_LEADS,
  LABEL_ORDENACAO_LEADS,
  CAMPO_SERVIDOR_POR_ORDENACAO,
  MOTIVO_ORDENACAO_REMOVIDA,
  CATEGORIAS_ATENCAO_LEADS,
  type ContatoParaAtencaoLeads,
  type CategoriaAtencaoLeads,
} from "./leadsPipeline";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";
import { getMaxVerificacoesAceite } from "./verificacoesAceite";
import { hojeISO, somarDias, getIntervaloFollowupPreset } from "./atividades";

// ---------------------------------------------------------------------------
// filtroCategoriaAtencaoParaStatus — classificação por STATUS (não por
// linha), mesmo princípio de dashboardAgregacao.ts: decide contra o domínio
// pequeno/estático dos 9 status oficiais, nunca contra a população.
//
// `HOJE` usa `hojeISO()` real (não uma data fixa): o ORÁCULO
// (contatoPertenceCategoriaAtencao, via contatoTemFollowupComercialVencido/
// contatoTemVerificacaoAceiteVencida) chama `hojeISO()` internamente e não
// aceita uma data injetada — para o cross-check comparar as duas
// implementações de verdade, as DUAS precisam concordar sobre "hoje". Todo
// fixture de data abaixo é relativo a `VENCIDO_ATE` (o limite real calculado
// por `getIntervaloFollowupPreset`, a mesma régua já usada por /contatos) —
// nunca uma data-calendário fixa, senão o teste ficaria dependente do dia em
// que roda.
// ---------------------------------------------------------------------------

const HOJE = hojeISO();
const VENCIDO_ATE_ESPERADO = getIntervaloFollowupPreset("vencido", HOJE).ate as string;

test("agendamento-sem-proxima-acao: aplica-se a EXATAMENTE 'Em agendamento' entre os 9 status oficiais", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    const filtro = filtroCategoriaAtencaoParaStatus("agendamento-sem-proxima-acao", status, HOJE);
    if (status === "Em agendamento") {
      assert.deepEqual(filtro, { tipo: "sem-proxima-acao" }, status);
    } else {
      assert.equal(filtro, null, `"${status}" nunca deveria gerar filtro para esta categoria`);
    }
  }
});

test("aguardando-aceite: aplica-se a EXATAMENTE 'Convite enviado' entre os 9 status oficiais ('Não aceitou' também é elegível na régua geral, mas não é status oficial de /leads)", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    const filtro = filtroCategoriaAtencaoParaStatus("aguardando-aceite", status, HOJE);
    if (status === "Convite enviado") {
      assert.deepEqual(filtro, {
        tipo: "vencido",
        ate: VENCIDO_ATE_ESPERADO,
        teto: getMaxVerificacoesAceite("Convite enviado"),
      });
    } else {
      assert.equal(filtro, null, `"${status}" nunca é verificação de aceite`);
    }
  }
});

test("followup-atrasado: aplica-se aos status COMERCIAIS (têm atividade pendente E não são verificação de aceite) — nunca 'Convite enviado' (aguardando-aceite) nem status encerrado/sem atividade automática", () => {
  const elegiveis = new Set([
    "Não conectado",
    "Conectado",
    "Em agendamento",
    "Agendado",
    "Em proposta",
  ]);
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    const filtro = filtroCategoriaAtencaoParaStatus("followup-atrasado", status, HOJE);
    if (elegiveis.has(status)) {
      assert.deepEqual(filtro, {
        tipo: "vencido",
        ate: VENCIDO_ATE_ESPERADO,
        teto: getMaxVerificacoesAceite(status),
      });
    } else {
      assert.equal(
        filtro,
        null,
        `"${status}" não deveria gerar filtro de followup-atrasado (Convite enviado é verificação de aceite; Em nutrição/Perdido/Ganho não têm atividade automática pendente)`,
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Cross-check contra o oráculo por linha (contatoPertenceCategoriaAtencao,
// delega para as funções canônicas de verificacoesAceite.ts/atividades.ts) —
// prova que "aplicar o filtro que vira SQL" concorda 100% com "avaliar a
// regra oficial linha a linha", para toda combinação relevante de
// status/proximo_followup/verificacoes_convite. Nunca as duas
// implementações divergindo silenciosamente.
// ---------------------------------------------------------------------------

/** Mesma comparação TRIVIAL que o servidor faz (`.lte()`/`.lt()`/`.is()`) —
 * não é regra de negócio, só mecânica de filtro; a regra em si vem de
 * `filtroCategoriaAtencaoParaStatus`. */
function passaNoFiltroServidor(
  contato: ContatoParaAtencaoLeads,
  filtro: ReturnType<typeof filtroCategoriaAtencaoParaStatus>,
): boolean {
  if (!filtro) return false;
  if (filtro.tipo === "sem-proxima-acao") return !contato.proximo_followup;
  if (!contato.proximo_followup || contato.proximo_followup > filtro.ate) return false;
  return (contato.verificacoes_convite ?? 0) < filtro.teto;
}

const PROXIMOS_FOLLOWUP = [
  null,
  somarDias(VENCIDO_ATE_ESPERADO, -30), // bem no passado — sempre vencido
  VENCIDO_ATE_ESPERADO, // exatamente o limite — inclusive, vencido
  somarDias(VENCIDO_ATE_ESPERADO, 1), // dia seguinte ao limite (pode cair num fim de semana) — nunca vencido
  somarDias(HOJE, 30), // bem no futuro — nunca vencido
];
const VERIFICACOES = [0, 1, 2, 3];

test("filtroCategoriaAtencaoParaStatus + filtro servidor concordam 100% com o oráculo por linha, para toda combinação de status × proximo_followup × verificacoes_convite × categoria", () => {
  let combinacoesTestadas = 0;
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    for (const proximo_followup of PROXIMOS_FOLLOWUP) {
      for (const verificacoes_convite of VERIFICACOES) {
        const contato: ContatoParaAtencaoLeads = {
          id: "c1",
          status,
          proximo_followup,
          verificacoes_convite,
        };
        for (const categoria of CATEGORIAS_ATENCAO_LEADS) {
          const filtro = filtroCategoriaAtencaoParaStatus(categoria, status, HOJE);
          const viaServidor = passaNoFiltroServidor(contato, filtro);
          const viaOraculo = contatoPertenceCategoriaAtencao(contato, categoria);
          assert.equal(
            viaServidor,
            viaOraculo,
            `divergência em status=${status} categoria=${categoria} proximo_followup=${proximo_followup} verificacoes_convite=${verificacoes_convite}: servidor=${viaServidor} oráculo=${viaOraculo}`,
          );
          combinacoesTestadas++;
        }
      }
    }
  }
  assert.equal(
    combinacoesTestadas,
    STATUS_ABORDAGEM_OFICIAIS.length *
      PROXIMOS_FOLLOWUP.length *
      VERIFICACOES.length *
      CATEGORIAS_ATENCAO_LEADS.length,
  );
});

// ---------------------------------------------------------------------------
// Ordenação — só critérios genuinamente globais permanecem (auditoria de
// 2026-08-28, fechamento). Prioridade/Empresa deixaram de baixar a etapa
// inteira: Prioridade agora pagina por bucket (useLeadsPipeline.ts),
// Empresa/tempo-parado/interacao-recente/entrada-etapa foram REMOVIDAS.
// ---------------------------------------------------------------------------

test("ORDENACOES_LEADS contém EXATAMENTE prioridade/cargo/prazo — nenhum critério que exija baixar a etapa inteira ou uma coluna sem ORDER BY server-side real", () => {
  assert.deepEqual([...ORDENACOES_LEADS].sort(), ["cargo", "prazo", "prioridade"].sort());
});

test("cada critério mantido tem rótulo — e o rótulo de 'prazo' descreve o campo real ordenado (proximo_followup), nunca a frase de getProximaAcaoContato (que não tem relação com essa data)", () => {
  for (const o of ORDENACOES_LEADS) assert.ok(LABEL_ORDENACAO_LEADS[o], o);
  assert.doesNotMatch(
    LABEL_ORDENACAO_LEADS.prazo,
    /^Próxima ação$/,
    "rótulo antigo sugeria ordenar pela frase do card — o campo real é a data de follow-up",
  );
});

test("CAMPO_SERVIDOR_POR_ORDENACAO (ORDER BY real) contém EXATAMENTE cargo/prazo — 'prioridade' nunca aqui (não tem coluna alfabética utilizável; usa paginação por bucket, ver useLeadsPipeline.ts)", () => {
  assert.deepEqual(Object.keys(CAMPO_SERVIDOR_POR_ORDENACAO).sort(), ["cargo", "prazo"]);
  assert.equal(CAMPO_SERVIDOR_POR_ORDENACAO.prazo?.coluna, "proximo_followup");
  assert.equal(CAMPO_SERVIDOR_POR_ORDENACAO.cargo?.coluna, "cargo");
});

test("todo critério removido nesta rodada (empresa/tempo-parado/interacao-recente/entrada-etapa) tem um motivo documentado — nunca reintroduzido silenciosamente sem justificar por que não é mais 'somente cards carregados' com aviso", () => {
  for (const removido of ["empresa", "tempo-parado", "interacao-recente", "entrada-etapa"]) {
    assert.ok(MOTIVO_ORDENACAO_REMOVIDA[removido], removido);
    assert.ok(
      !(ORDENACOES_LEADS as readonly string[]).includes(removido),
      `"${removido}" tem motivo de remoção documentado mas ainda está em ORDENACOES_LEADS — inconsistente`,
    );
  }
});

// ---------------------------------------------------------------------------
// Categorias de Atenção — rótulos continuam existindo para as 3 categorias
// oficiais (nenhuma nova inventada, nenhuma removida).
// ---------------------------------------------------------------------------

test("CATEGORIAS_ATENCAO_LEADS continua com exatamente as 3 categorias oficiais", () => {
  assert.deepEqual(
    [...CATEGORIAS_ATENCAO_LEADS].sort(),
    ["agendamento-sem-proxima-acao", "aguardando-aceite", "followup-atrasado"].sort(),
  );
});

test("categoria sem regra aplicável (ex.: id de categoria desconhecida em runtime) nunca quebra — TypeScript já impede isso estaticamente, mas o switch é exaustivo", () => {
  for (const categoria of CATEGORIAS_ATENCAO_LEADS as readonly CategoriaAtencaoLeads[]) {
    assert.doesNotThrow(() => filtroCategoriaAtencaoParaStatus(categoria, "Ganho", HOJE));
  }
});
