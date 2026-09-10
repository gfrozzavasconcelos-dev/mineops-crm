// ---------------------------------------------------------------------------
// Card "Alta prioridade" do Dashboard — consolida contatos, empresas e tarefas
// (as 3 únicas entidades com coluna `prioridade` confirmadas no schema, ver
// src/integrations/supabase/types.ts; negocios/oportunidades NÃO têm essa
// coluna e nunca devem ser inventadas aqui). calcularTotalAltaPrioridade
// (card) e obterItensAltaPrioridade (listagem /alta-prioridade) reusam as
// MESMAS 3 funções booleanas — nunca podem divergir em total.
//
// Rodar: npx tsx --test src/lib/crm/altaPrioridade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isContatoAltaPrioridadeAtiva,
  isEmpresaAltaPrioridadeAtiva,
  isTarefaAltaPrioridadeAtiva,
  calcularTotalAltaPrioridade,
  obterItensAltaPrioridade,
} from "./altaPrioridade";

// ---------------------------------------------------------------------------
// (20) Inclusão/exclusão por entidade — cada uma com sua PRÓPRIA regra de
// ativo/encerrado (nunca uma régua genérica única).
// ---------------------------------------------------------------------------

test("(20) contato Alta + status ativo -> incluído; contato Alta + 'Cliente'/'Perdido'/'Sem interesse'/'Sem fit' -> excluído (regra de contato: isContatoSemAtividade)", () => {
  assert.equal(isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Não abordado" }), true);
  assert.equal(isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Em conversa" }), true);
  assert.equal(isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Cliente" }), false);
  assert.equal(isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Perdido" }), false);
  assert.equal(
    isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Sem interesse" }),
    false,
  );
  assert.equal(isContatoAltaPrioridadeAtiva({ prioridade: "Alta", status: "Sem fit" }), false);
});

test("(21) empresa Alta + status ativo -> incluída; empresa Alta + 'Cliente'/'Sem fit' -> excluída (regra própria de empresa: isEmpresaSemAtividadeComercial, distinta da de contato)", () => {
  assert.equal(isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Em mapeamento" }), true);
  assert.equal(
    isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Em relacionamento" }),
    true,
  );
  assert.equal(isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Cliente" }), false);
  assert.equal(isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Sem fit" }), false);
  // "Pausada" não é um desfecho terminal (nem ganho nem perdido) — continua ativa.
  assert.equal(isEmpresaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Pausada" }), true);
});

test("(22) tarefa Alta + status ativo -> incluída; tarefa Alta + 'Concluída'/'Cancelada' -> excluída (regra própria de tarefa: isTarefaSemAtividade)", () => {
  assert.equal(isTarefaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Aberta" }), true);
  assert.equal(isTarefaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Em andamento" }), true);
  assert.equal(isTarefaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Concluída" }), false);
  assert.equal(isTarefaAltaPrioridadeAtiva({ prioridade: "Alta", status: "Cancelada" }), false);
});

test("(23) só conta prioridade === 'Alta' (valor exato do enum oficial) — 'Média'/'Baixa'/'Descartar' nunca contam, mesmo ativos", () => {
  for (const prioridade of ["Média", "Baixa", "Descartar", "alta", "ALTA", ""]) {
    assert.equal(
      isContatoAltaPrioridadeAtiva({ prioridade, status: "Não abordado" }),
      false,
      `prioridade "${prioridade}" não deveria contar`,
    );
    assert.equal(
      isEmpresaAltaPrioridadeAtiva({ prioridade, status: "Em mapeamento" }),
      false,
      `prioridade "${prioridade}" não deveria contar`,
    );
    assert.equal(
      isTarefaAltaPrioridadeAtiva({ prioridade, status: "Aberta" }),
      false,
      `prioridade "${prioridade}" não deveria contar`,
    );
  }
});

// ---------------------------------------------------------------------------
// (24) calcularTotalAltaPrioridade — total do card = soma das 3 entidades,
// cada uma contada só quando Alta E ativa.
// ---------------------------------------------------------------------------

test("(24) calcularTotalAltaPrioridade soma as 3 entidades corretamente, excluindo os encerrados/convertidos de cada uma", () => {
  const dados = {
    contatos: [
      { prioridade: "Alta", status: "Não abordado" }, // conta
      { prioridade: "Alta", status: "Cliente" }, // não conta
      { prioridade: "Média", status: "Não abordado" }, // não conta
    ],
    empresas: [
      { prioridade: "Alta", status: "Em relacionamento" }, // conta
      { prioridade: "Alta", status: "Sem fit" }, // não conta
    ],
    tarefas: [
      { prioridade: "Alta", status: "Aberta" }, // conta
      { prioridade: "Alta", status: "Em andamento" }, // conta
      { prioridade: "Alta", status: "Concluída" }, // não conta
    ],
  };
  const totais = calcularTotalAltaPrioridade(dados);
  assert.deepEqual(totais, { contatos: 1, empresas: 1, tarefas: 2, total: 4 });
});

test("(25) negocios/oportunidades nunca entram no total — não têm campo prioridade (calcularTotalAltaPrioridade não aceita essas chaves)", () => {
  // Confirma que a assinatura da função só existe para contatos/empresas/tarefas —
  // qualquer tentativa de somar negocios/oportunidades exigiria alterar esta função
  // central (nunca um filtro solto em outro componente).
  const totais = calcularTotalAltaPrioridade({ contatos: [], empresas: [], tarefas: [] });
  assert.deepEqual(totais, { contatos: 0, empresas: 0, tarefas: 0, total: 0 });
});

// ---------------------------------------------------------------------------
// (26)-(28) obterItensAltaPrioridade — listagem consolidada; mesmo total do card.
// ---------------------------------------------------------------------------

const EMPRESA_MAP = { e1: "EC Projetos Cliente A", e2: "Mineradora B" };
const RESP_MAP = { r1: "Ana", r2: "Bruno" };

test("(26) obterItensAltaPrioridade monta os itens certos, com nome/empresa/responsável/status/data resolvidos via os maps", () => {
  const itens = obterItensAltaPrioridade({
    contatos: [
      {
        id: "c1",
        nome: "João Silva",
        status: "Não abordado",
        prioridade: "Alta",
        empresa_id: "e1",
        proximo_followup: "2026-02-01",
        responsavel_id: "r1",
      },
    ],
    empresas: [
      {
        id: "e2",
        nome: "Mineradora B",
        status: "Em relacionamento",
        prioridade: "Alta",
        responsavel_id: "r2",
      },
    ],
    tarefas: [
      {
        id: "t1",
        titulo: "Preparar proposta",
        status: "Aberta",
        prioridade: "Alta",
        empresa_id: "e2",
        data_vencimento: "2026-02-05",
        responsavel_id: "r1",
      },
    ],
    empresaMap: EMPRESA_MAP,
    respMap: RESP_MAP,
  });
  assert.equal(itens.length, 3);
  const contato = itens.find((i) => i.tipo === "contato")!;
  assert.equal(contato.nome, "João Silva");
  assert.equal(contato.empresaNome, "EC Projetos Cliente A");
  assert.equal(contato.responsavelNome, "Ana");
  assert.equal(contato.proximaAcaoOuVencimento, "2026-02-01");

  const empresa = itens.find((i) => i.tipo === "empresa")!;
  assert.equal(empresa.nome, "Mineradora B");
  assert.equal(empresa.empresaNome, null); // empresa não tem "empresa vinculada" própria
  assert.equal(empresa.responsavelNome, "Bruno");

  const tarefa = itens.find((i) => i.tipo === "tarefa")!;
  assert.equal(tarefa.nome, "Preparar proposta");
  assert.equal(tarefa.empresaNome, "Mineradora B");
  assert.equal(tarefa.proximaAcaoOuVencimento, "2026-02-05");
});

test("(27) obterItensAltaPrioridade exclui os mesmos registros que calcularTotalAltaPrioridade excluiria — card e listagem sempre com o MESMO total", () => {
  const dados = {
    contatos: [
      {
        id: "c1",
        nome: "A",
        status: "Não abordado",
        prioridade: "Alta",
        empresa_id: null,
        proximo_followup: null,
        responsavel_id: null,
      },
      {
        id: "c2",
        nome: "B",
        status: "Cliente",
        prioridade: "Alta",
        empresa_id: null,
        proximo_followup: null,
        responsavel_id: null,
      },
    ],
    empresas: [
      { id: "e1", nome: "C", status: "Em mapeamento", prioridade: "Alta", responsavel_id: null },
      { id: "e2", nome: "D", status: "Sem fit", prioridade: "Alta", responsavel_id: null },
    ],
    tarefas: [
      {
        id: "t1",
        titulo: "E",
        status: "Aberta",
        prioridade: "Alta",
        empresa_id: null,
        data_vencimento: null,
        responsavel_id: null,
      },
      {
        id: "t2",
        titulo: "F",
        status: "Cancelada",
        prioridade: "Alta",
        empresa_id: null,
        data_vencimento: null,
        responsavel_id: null,
      },
    ],
  };
  const totalCard = calcularTotalAltaPrioridade(dados).total;
  const totalListagem = obterItensAltaPrioridade({ ...dados, empresaMap: {}, respMap: {} }).length;
  assert.equal(totalCard, totalListagem);
  assert.equal(totalCard, 3); // c1, e1, t1 — os outros 3 estão encerrados/convertidos
});

test("(28) obterItensAltaPrioridade deduplica por tipo+id — mesma linha aparecendo 2x (ex.: join acidental) conta uma única vez; ids iguais em tipos diferentes NUNCA colidem", () => {
  const itens = obterItensAltaPrioridade({
    contatos: [
      {
        id: "dup",
        nome: "X",
        status: "Não abordado",
        prioridade: "Alta",
        empresa_id: null,
        proximo_followup: null,
        responsavel_id: null,
      },
      {
        id: "dup",
        nome: "X",
        status: "Não abordado",
        prioridade: "Alta",
        empresa_id: null,
        proximo_followup: null,
        responsavel_id: null,
      },
    ],
    empresas: [
      // mesmo id "dup" que o contato acima — tipos diferentes, não deve ser tratado como duplicata.
      { id: "dup", nome: "Y", status: "Em mapeamento", prioridade: "Alta", responsavel_id: null },
    ],
    tarefas: [],
    empresaMap: {},
    respMap: {},
  });
  assert.equal(itens.length, 2); // 1 contato (deduplicado) + 1 empresa (id igual, tipo diferente)
  assert.equal(itens.filter((i) => i.tipo === "contato").length, 1);
  assert.equal(itens.filter((i) => i.tipo === "empresa").length, 1);
});

test("(29) obterItensAltaPrioridade nunca inclui negocios/oportunidades — a função não aceita essas chaves no input", () => {
  const itens = obterItensAltaPrioridade({
    contatos: [],
    empresas: [],
    tarefas: [],
    empresaMap: {},
    respMap: {},
  });
  assert.equal(itens.length, 0);
  assert.ok(
    !itens.some((i) => (i.tipo as string) === "negocio" || (i.tipo as string) === "oportunidade"),
  );
});

test("(30) responsavelNome cai para '—' quando responsavel_id é null/ausente do mapa (nunca undefined/crash)", () => {
  const itens = obterItensAltaPrioridade({
    contatos: [
      {
        id: "c1",
        nome: "A",
        status: "Não abordado",
        prioridade: "Alta",
        empresa_id: null,
        proximo_followup: null,
        responsavel_id: null,
      },
    ],
    empresas: [],
    tarefas: [],
    empresaMap: {},
    respMap: {},
  });
  assert.equal(itens[0].responsavelNome, "—");
});
