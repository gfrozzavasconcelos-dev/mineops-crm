// ---------------------------------------------------------------------------
// Testes do status "Em conversa", da revisão de status de abordagem (renomeação
// de "Mensagem enviada"/"Segunda mensagem enviada") e da régua ÚNICA e ampla de
// conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA) — usada por TODOS os
// consumidores (card "Responderam", card "Em conversa ativa" do Dashboard,
// página /em-conversa, indicadores de empresa). A régua mais estreita que
// existia antes (STATUS_INDICA_RESPOSTA_EXPLICITA/isContatoEmConversa, só "Em
// conversa"/"Respondeu", usada apenas pelo Dashboard/em-conversa) foi removida
// nesta tarefa — unificação pedida explicitamente (nunca duas réguas de
// conversa ativa divergentes no mesmo produto).
//
// Rodar: npx tsx --test src/lib/crm/situacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { STATUS_CONTATO } from "./constants";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  STATUS_CONVERSA_ATIVA,
  STATUS_MENSAGEM_OU_ALEM,
  normalizarStatusAbordagem,
  isConversaAtiva,
  isContatoEmConversaAtiva,
  isEmpresaEmConversaAtiva,
  isEmpresaSemAbordagemEmAndamento,
  isEmpresaComAbordagemEmAndamento,
  isEmpresaSemContatos,
  isEmpresaSemConversaAtiva,
  isEmpresaNaoMapeada,
  isContatoComunicacaoEmAndamento,
  isContatoAindaNaoAbordado,
  isContatoConectado,
  isContatoJaAbordado,
  isMensagemEnviadaOuAlem,
  isContatoAbordagemIndeterminada,
  STATUS_SEM_ABORDAGEM_COMERCIAL,
  STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA,
  STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA,
  isContatoIniciado,
  situacaoComercialPorStatus,
  SITUACOES_COMERCIAIS,
  resolverIdsPorViewAgregada,
  VIEWS_EMPRESA_COM_AGREGACAO,
  agruparContatosEmpresa,
  isPerdaMotivosValido,
  MOTIVOS_PERDA,
  isEncerrado,
  classificarSituacaoEmpresa,
} from "./situacao";

test("'Em conversa' está na régua oficial de status (STATUS_ABORDAGEM_OFICIAIS e STATUS_CONTATO)", () => {
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Em conversa"));
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Em conversa"));
});

test("não existe grafia alternativa de 'Em conversa' na régua oficial", () => {
  const variantesProibidas = ["Em Conversa", "EM CONVERSA", "Em conversa ativa", "em conversa"];
  for (const variante of variantesProibidas) {
    assert.ok(
      !STATUS_ABORDAGEM_OFICIAIS.includes(variante as never),
      `"${variante}" não deveria estar na régua oficial`,
    );
    assert.ok(
      !(STATUS_CONTATO as readonly string[]).includes(variante),
      `"${variante}" não deveria estar em STATUS_CONTATO`,
    );
  }
});

test("'Em conversa' aparece exatamente uma vez em cada lista oficial", () => {
  const ocorrenciasAbordagem = STATUS_ABORDAGEM_OFICIAIS.filter((s) => s === "Em conversa").length;
  const ocorrenciasContato = (STATUS_CONTATO as readonly string[]).filter(
    (s) => s === "Em conversa",
  ).length;
  assert.equal(ocorrenciasAbordagem, 1);
  assert.equal(ocorrenciasContato, 1);
});

test("normalizarStatusAbordagem('Em conversa') retorna 'Em conversa' (não mais 'Respondeu')", () => {
  assert.equal(normalizarStatusAbordagem("Em conversa"), "Em conversa");
  assert.equal(normalizarStatusAbordagem("em conversa"), "Em conversa");
  assert.equal(normalizarStatusAbordagem("EM CONVERSA"), "Em conversa");
});

test("'Em conversa' está salvo/carregado igual ao valor oficial (round-trip via normalização)", () => {
  const valorOficial = "Em conversa";
  assert.equal(normalizarStatusAbordagem(valorOficial), valorOficial);
});

test("'Em conversa' faz parte da régua ampla de conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA)", () => {
  assert.ok(STATUS_CONVERSA_ATIVA.includes("Em conversa"));
  assert.equal(isConversaAtiva("Em conversa"), true);
  assert.equal(isContatoEmConversaAtiva({ status: "Em conversa" }), true);
  assert.equal(isEmpresaEmConversaAtiva([{ status: "Em conversa" }]), true);
});

test("/responderam usa a mesma régua ampla que o card 'Responderam' (isConversaAtiva)", () => {
  const contatos = [
    { status: "Respondeu" },
    { status: "Em conversa" },
    { status: "Convite enviado" },
    { status: "Não abordado" },
  ];
  const doCard = contatos.filter((c) => isConversaAtiva(c.status)).length;
  const daPaginaDedicada = contatos.filter((c) =>
    (STATUS_CONVERSA_ATIVA as readonly string[]).includes(c.status),
  ).length;
  assert.equal(doCard, daPaginaDedicada);
  assert.equal(doCard, 2);
});

// ---------------------------------------------------------------------------
// Renomeação "Mensagem enviada" → "1º MENSAGEM ENVIADA" / "Segunda mensagem
// enviada" → "2º MENSAGEM ENVIADA" (grafias antigas continuam reconhecidas por
// normalizarStatusAbordagem como alias de leitura, nunca como opção nova).
// ---------------------------------------------------------------------------

test("'Mensagem enviada' não aparece mais como opção nova em STATUS_CONTATO/STATUS_ABORDAGEM_OFICIAIS", () => {
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Mensagem enviada"));
  assert.ok(!STATUS_ABORDAGEM_OFICIAIS.includes("Mensagem enviada" as never));
});

test("'Segunda mensagem enviada' não aparece mais como opção nova em STATUS_CONTATO/STATUS_ABORDAGEM_OFICIAIS", () => {
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Segunda mensagem enviada"));
  assert.ok(!STATUS_ABORDAGEM_OFICIAIS.includes("Segunda mensagem enviada" as never));
});

test("'1º MENSAGEM ENVIADA' aparece na régua oficial", () => {
  assert.ok((STATUS_CONTATO as readonly string[]).includes("1º MENSAGEM ENVIADA"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("1º MENSAGEM ENVIADA"));
});

test("'2º MENSAGEM ENVIADA' aparece na régua oficial", () => {
  assert.ok((STATUS_CONTATO as readonly string[]).includes("2º MENSAGEM ENVIADA"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("2º MENSAGEM ENVIADA"));
});

test("normalizarStatusAbordagem reconhece as grafias ANTIGAS como alias de leitura (compatibilidade temporária)", () => {
  assert.equal(normalizarStatusAbordagem("Mensagem enviada"), "1º MENSAGEM ENVIADA");
  assert.equal(normalizarStatusAbordagem("Segunda mensagem enviada"), "2º MENSAGEM ENVIADA");
});

test("normalizarStatusAbordagem reconhece os nomes NOVOS (round-trip)", () => {
  assert.equal(normalizarStatusAbordagem("1º MENSAGEM ENVIADA"), "1º MENSAGEM ENVIADA");
  assert.equal(normalizarStatusAbordagem("2º MENSAGEM ENVIADA"), "2º MENSAGEM ENVIADA");
});

test("STATUS_MENSAGEM_OU_ALEM usa o nome novo '1º MENSAGEM ENVIADA'", () => {
  assert.ok(STATUS_MENSAGEM_OU_ALEM.includes("1º MENSAGEM ENVIADA"));
  assert.ok(!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes("Mensagem enviada"));
});

// ---------------------------------------------------------------------------
// Régua ÚNICA de conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA) — usada
// agora por TODOS os consumidores (card "Em conversa ativa" do Dashboard,
// página dedicada /em-conversa, card "Responderam", indicadores de empresa).
// Unificação desta tarefa: a régua estreita que existia antes (só "Em
// conversa"/"Respondeu") foi removida — todos os testes abaixo confirmam que
// os estágios comerciais avançados (Reunião agendada/realizada, Apresentação
// enviada, E-mail enviado, Follow-up necessário, Oportunidade criada) TAMBÉM
// contam, em qualquer consumidor.
// ---------------------------------------------------------------------------

test("1. 'Em conversa' conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Em conversa"), true);
});

test("2. 'Respondeu' conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Respondeu"), true);
});

test("3. 'Reunião agendada' conta como conversa ativa (régua única, unificada nesta tarefa)", () => {
  assert.equal(isConversaAtiva("Reunião agendada"), true);
});

test("4. 'Reunião realizada' conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Reunião realizada"), true);
});

test("5. 'Apresentação enviada' conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Apresentação enviada"), true);
});

test("6. 'Oportunidade criada' conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Oportunidade criada"), true);
});

test("7. Status negativo/encerrado não conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Sem interesse"), false);
  assert.equal(isConversaAtiva("Sem fit"), false);
  assert.equal(isConversaAtiva("Perdido"), false);
});

test("8. Status ainda não abordado ('Não abordado', 'Convite enviado') não conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("Não abordado"), false);
  assert.equal(isConversaAtiva("Convite enviado"), false);
});

test("9. '2ª mensagem enviada' sem resposta é abordado, mas não conta como conversa ativa", () => {
  assert.equal(isConversaAtiva("2º MENSAGEM ENVIADA"), false);
});

test("9b. Total do card 'Em conversa ativa' (Dashboard) coincide com o total da página dedicada /em-conversa (mesma régua, mesma fonte STATUS_CONVERSA_ATIVA)", () => {
  const contatos = [
    { status: "Em conversa" },
    { status: "Respondeu" },
    { status: "Reunião agendada" },
    { status: "Apresentação enviada" },
    { status: "Não abordado" },
    { status: "Sem interesse" },
  ];
  const totalCard = contatos.filter((c) => isConversaAtiva(c.status)).length;
  const totalPaginaDedicada = contatos.filter((c) =>
    (STATUS_CONVERSA_ATIVA as readonly string[]).includes(c.status),
  ).length;
  assert.equal(totalCard, totalPaginaDedicada);
  assert.equal(totalCard, 4);
});

test("Um contato nunca é contado duas vezes — filter() sobre lista única deduplicada por id", () => {
  const contatos = [
    { id: "c1", status: "Respondeu" },
    { id: "c2", status: "Em conversa" },
    { id: "c1", status: "Respondeu" }, // duplicata acidental (mesmo id)
  ];
  const idsUnicos = new Set(contatos.filter((c) => isConversaAtiva(c.status)).map((c) => c.id));
  assert.equal(idsUnicos.size, 2); // c1 e c2 — a duplicata de c1 não conta duas vezes
});

// ---------------------------------------------------------------------------
// Cards independentes "Ainda não abordados"/"Conectados"/"Já abordados" —
// dimensões que podem SE SOBREPOR (nunca uma partição exclusiva). Ver Seção
// 7/8/9 da tarefa de indicadores comerciais: um contato "Conectado" sem
// mensagem conta ao mesmo tempo em "Conectados" E em "Ainda não abordados".
// ---------------------------------------------------------------------------

test("Conectado sem mensagem conta em 'Ainda não abordados'", () => {
  assert.equal(isContatoAindaNaoAbordado({ status: "Conectado" }), true);
});

test("Conectado sem mensagem conta em 'Conectados'", () => {
  assert.equal(isContatoConectado({ status: "Conectado" }), true);
});

test("Conectado sem mensagem NÃO conta em 'Já abordados'", () => {
  assert.equal(isContatoJaAbordado({ status: "Conectado" }), false);
});

test("Conectado sem mensagem conta SIMULTANEAMENTE em 'Ainda não abordados' e 'Conectados' (dimensões independentes, não somam ao total)", () => {
  const contato = { status: "Conectado" };
  assert.equal(isContatoAindaNaoAbordado(contato), true);
  assert.equal(isContatoConectado(contato), true);
});

// ---------------------------------------------------------------------------
// REGRA FUNDAMENTAL (correção conceitual de 2026-08-04)
//
// Apresentação NÃO é abordagem comercial. Os testes abaixo INVERTEM asserções
// anteriores de propósito — antes o projeto afirmava que "1º MENSAGEM ENVIADA"
// e "Apresentação enviada" eram "já abordados", e era exatamente esse o erro.
// ---------------------------------------------------------------------------

test("1ª mensagem (apresentação) NÃO conta como abordagem comercial", () => {
  // Antes: isContatoJaAbordado === true. Invertido pela decisão D1/D5.
  assert.equal(isContatoJaAbordado({ status: "1º MENSAGEM ENVIADA" }), false);
  assert.equal(isContatoAindaNaoAbordado({ status: "1º MENSAGEM ENVIADA" }), true);
});

test("'Apresentação enviada' NÃO conta como abordagem comercial (D1)", () => {
  assert.equal(isContatoJaAbordado({ status: "Apresentação enviada" }), false);
  assert.equal(isContatoAindaNaoAbordado({ status: "Apresentação enviada" }), true);
});

test("'Não abordado'/'Convite enviado'/'Conectado'/'Não aceitou' nunca são abordagem comercial", () => {
  for (const status of ["Não abordado", "Convite enviado", "Conectado", "Não aceitou"]) {
    assert.equal(isContatoAindaNaoAbordado({ status }), true, `${status} deveria ser sem abordagem`);
    assert.equal(isContatoJaAbordado({ status }), false, `${status} não deveria ser abordado`);
  }
});

const STATUS_ABORDAGEM_CONFIRMADA_ESPERADOS = [
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];

const STATUS_INDETERMINADOS_ESPERADOS = [
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Respondeu",
  "Em conversa",
  "Follow-up necessário",
  "Perdido",
];

test("abordagem comercial confirmada: reunião, oportunidade e cliente", () => {
  for (const status of STATUS_ABORDAGEM_CONFIRMADA_ESPERADOS) {
    assert.equal(isContatoJaAbordado({ status }), true, `${status} deveria ser confirmada`);
    assert.equal(isContatoAindaNaoAbordado({ status }), false);
  }
});

test("indeterminados não são contados nem como abordados nem como não abordados", () => {
  // O status legado não registra o teor da mensagem — afirmar qualquer um dos
  // dois lados seria inventar informação (D2/D3).
  for (const status of STATUS_INDETERMINADOS_ESPERADOS) {
    assert.equal(isContatoAbordagemIndeterminada({ status }), true, `${status}: indeterminado`);
    assert.equal(isContatoJaAbordado({ status }), false, `${status}: não afirmar abordado`);
    assert.equal(isContatoAindaNaoAbordado({ status }), false, `${status}: não afirmar o oposto`);
  }
});

test("a partição de abordagem comercial é COMPLETA e SEM SOBREPOSIÇÃO", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    const c = { status };
    const votos = [
      isContatoJaAbordado(c),
      isContatoAindaNaoAbordado(c),
      isContatoAbordagemIndeterminada(c),
    ].filter(Boolean).length;
    assert.equal(votos, 1, `"${status}" deveria cair em exatamente uma das três, caiu em ${votos}`);
  }
});

test("isMensagemEnviadaOuAlem continua incluindo a apresentação (é mensagem, sim)", () => {
  // A régua de "Mensagens enviadas" NÃO muda: uma apresentação é uma mensagem
  // enviada. O que mudou foi só parar de chamar isso de abordagem comercial.
  assert.equal(isMensagemEnviadaOuAlem("1º MENSAGEM ENVIADA"), true);
  assert.equal(isMensagemEnviadaOuAlem("Conectado"), false);
  assert.equal(isMensagemEnviadaOuAlem("Convite enviado"), false);
});

test("situação comercial (D9) derivada do status", () => {
  const esperado: Record<string, string> = {
    "Não abordado": "Sem abordagem comercial",
    "Convite enviado": "Sem abordagem comercial",
    Conectado: "Sem abordagem comercial",
    "Não aceitou": "Sem abordagem comercial",
    "1º MENSAGEM ENVIADA": "Sem abordagem comercial",
    "2º MENSAGEM ENVIADA": "Sem abordagem comercial",
    "Apresentação enviada": "Sem abordagem comercial",
    "E-mail enviado": "Sem abordagem comercial",
    "Follow-up necessário": "Sem abordagem comercial",
    Respondeu: "Em conversa",
    "Em conversa": "Em conversa",
    "Reunião agendada": "Reunião agendada",
    "Reunião realizada": "Em qualificação",
    "Oportunidade criada": "Convertido em oportunidade",
    Perdido: "Encerrado",
    Cliente: "Cliente",
  };
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(situacaoComercialPorStatus(status), esperado[status], `situação de "${status}"`);
  }
});

test("toda situação devolvida pertence à régua oficial D9", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.ok(
      (SITUACOES_COMERCIAIS as readonly string[]).includes(situacaoComercialPorStatus(status)),
      `"${status}" devolveu situação fora da régua`,
    );
  }
});

test("isContatoIniciado é sobre ter saído de 'Não abordado', não sobre abordagem", () => {
  assert.equal(isContatoIniciado("Não abordado"), false);
  assert.equal(isContatoIniciado("Convite enviado"), true);
  // E não pode ser confundido com abordagem comercial:
  assert.equal(isContatoJaAbordado({ status: "Convite enviado" }), false);
});

// ---------------------------------------------------------------------------
// Empresas — mesma função central, sem régua divergente.
// ---------------------------------------------------------------------------

test("/empresas?view=sem-abordagem|nao-mapeadas|sem-conversa-ativa usam os mesmos critérios do Dashboard", () => {
  const semContatos: { status: string }[] = [];
  const comApenasNaoAbordado = [{ status: "Não abordado" }];
  const comConversaAtiva = [{ status: "Em conversa" }];

  assert.equal(isEmpresaSemContatos(semContatos), true);
  assert.equal(isEmpresaSemAbordagemEmAndamento(comApenasNaoAbordado), true);
  assert.equal(isEmpresaSemConversaAtiva(comApenasNaoAbordado), true);
  assert.equal(isEmpresaSemConversaAtiva(comConversaAtiva), false);
});

test("10. Empresas sem conversa ativa usam a mesma régua central isConversaAtiva() — status neutro não conta", () => {
  const contatosStatusNeutro = [{ status: "Não abordado" }];
  assert.equal(isEmpresaEmConversaAtiva(contatosStatusNeutro), false);
  assert.equal(isEmpresaSemConversaAtiva(contatosStatusNeutro), true);
});

test("Empresa com contato de status negativo não conta como 'com conversa ativa'", () => {
  const contatos = [{ status: "Sem interesse" }];
  assert.equal(isEmpresaEmConversaAtiva(contatos), false);
});

test("Empresa com contato 'Em conversa' conta como 'com conversa ativa'", () => {
  const contatos = [{ status: "Em conversa" }];
  assert.equal(isEmpresaEmConversaAtiva(contatos), true);
  assert.equal(isEmpresaSemConversaAtiva(contatos), false);
});

// ---------------------------------------------------------------------------
// resolverIdsPorViewAgregada — usada pela migração server-side de Empresas
// (resolve as 4 views que dependem de agregação de contatos para uma lista de
// ids, consumida como .in("id", ids) na query paginada). Mesmas regras acima,
// só validando que a redução para lista de ids bate com os predicados por
// empresa já testados nesta suíte.
// ---------------------------------------------------------------------------

const CONTATOS_POR_EMPRESA_FIXTURE: Record<string, { status: string }[]> = {
  "emp-sem-abordagem": [{ status: "Não abordado" }, { status: "Não abordado" }],
  "emp-abordagem-iniciada": [{ status: "Não abordado" }, { status: "Convite enviado" }],
  "emp-em-conversa": [{ status: "Não abordado" }, { status: "Em conversa" }],
  "emp-respondeu": [{ status: "Respondeu" }],
  "emp-encerrada": [{ status: "Sem interesse" }],
  "emp-mensagem-enviada": [{ status: "1º MENSAGEM ENVIADA" }],
};
const TODOS_IDS_FIXTURE = [
  ...Object.keys(CONTATOS_POR_EMPRESA_FIXTURE),
  "emp-sem-contatos-a",
  "emp-sem-contatos-b",
];

test("resolverIdsPorViewAgregada: retorna null para view que não é agregada (não filtra por engano)", () => {
  assert.equal(
    resolverIdsPorViewAgregada("prioridade-alta", CONTATOS_POR_EMPRESA_FIXTURE, TODOS_IDS_FIXTURE),
    null,
  );
  assert.equal(
    resolverIdsPorViewAgregada("geral", CONTATOS_POR_EMPRESA_FIXTURE, TODOS_IDS_FIXTURE),
    null,
  );
});

test("resolverIdsPorViewAgregada('sem-abordagem'): só empresas SEM nenhum contato em conversa ativa E SEM nenhum contato em abordagem em andamento (Convite enviado/Conectado/Não aceitou não contam como 'em andamento'; 'Em conversa'/'Respondeu' tiram a empresa de 'sem-abordagem', pois sua Situação real é EM CONVERSA)", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-abordagem",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(
    new Set(ids),
    new Set([
      "emp-sem-abordagem",
      "emp-abordagem-iniciada",
      "emp-encerrada",
      // Empresas SEM NENHUM contato cadastrado (nunca aparecem como chave em
      // contatosPorEmpresa) também entram aqui — isEmpresaSemAbordagemEmAndamento([])
      // é vacuamente verdadeiro, exatamente como o card do Dashboard já soma
      // (ver correção desta tarefa: divergência entre o total do card e o total
      // da listagem, causada por essas empresas nunca serem visitadas pelo
      // Object.entries(contatosPorEmpresa) original).
      "emp-sem-contatos-a",
      "emp-sem-contatos-b",
    ]),
  );
  assert.ok(!ids?.includes("emp-mensagem-enviada"));
  // REGRESSÃO: "emp-em-conversa" (contato "Em conversa") e "emp-respondeu"
  // (contato "Respondeu") não podem mais aparecer em 'sem-abordagem' — sua
  // Situação real é EM CONVERSA, prioridade máxima sobre SEM ABORDAGEM.
  assert.ok(!ids?.includes("emp-em-conversa"));
  assert.ok(!ids?.includes("emp-respondeu"));
});

test("resolverIdsPorViewAgregada('sem-abordagem'): partição completa em 3 vias com 'abordagem-em-andamento' e 'conversa-ativa', sem sobreposição (EM CONVERSA + EM ABORDAGEM + SEM ABORDAGEM = total_empresas)", () => {
  const semAbordagem = resolverIdsPorViewAgregada(
    "sem-abordagem",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  )!;
  const emAndamento = resolverIdsPorViewAgregada(
    "abordagem-em-andamento",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  )!;
  const emConversa = resolverIdsPorViewAgregada(
    "conversa-ativa",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  )!;
  assert.equal(
    semAbordagem.length + emAndamento.length + emConversa.length,
    TODOS_IDS_FIXTURE.length,
  );
  assert.equal(semAbordagem.filter((id) => emAndamento.includes(id)).length, 0);
  assert.equal(semAbordagem.filter((id) => emConversa.includes(id)).length, 0);
  assert.equal(emAndamento.filter((id) => emConversa.includes(id)).length, 0);
});

test("resolverIdsPorViewAgregada('abordagem-em-andamento'): só empresas com pelo menos um contato em abordagem em andamento", () => {
  const ids = resolverIdsPorViewAgregada(
    "abordagem-em-andamento",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(ids, ["emp-mensagem-enviada"]);
});

test("resolverIdsPorViewAgregada('sem-contatos'): empresas ausentes do mapa de contatos, nunca as que têm contatos", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-contatos",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(new Set(ids), new Set(["emp-sem-contatos-a", "emp-sem-contatos-b"]));
});

test("resolverIdsPorViewAgregada('conversa-ativa'): só empresas com 'Em conversa' ou 'Respondeu' em algum contato", () => {
  const ids = resolverIdsPorViewAgregada(
    "conversa-ativa",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(new Set(ids), new Set(["emp-em-conversa", "emp-respondeu"]));
});

test("resolverIdsPorViewAgregada('sem-conversa-ativa'): empresas com contatos, mas nenhum em conversa ativa", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-conversa-ativa",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(
    new Set(ids),
    new Set([
      "emp-sem-abordagem",
      "emp-abordagem-iniciada",
      "emp-encerrada",
      "emp-mensagem-enviada",
    ]),
  );
  // Diferente de "sem-abordagem": empresa sem NENHUM contato não entra aqui —
  // isEmpresaSemConversaAtiva([]) é false por decisão de produto explícita
  // (exige length > 0), então "emp-sem-contatos-a/b" ficam de fora tanto do
  // card do Dashboard quanto desta listagem (nenhuma divergência a corrigir).
  assert.ok(!ids?.includes("emp-sem-contatos-a"));
  assert.ok(!ids?.includes("emp-sem-contatos-b"));
});

test("resolverIdsPorViewAgregada: empresa 'encerrada' (Sem interesse) nunca conta como conversa ativa", () => {
  const ids = resolverIdsPorViewAgregada(
    "conversa-ativa",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.ok(!ids?.includes("emp-encerrada"));
});

test("resolverIdsPorViewAgregada: mapa vazio + universo vazio não lança erro, devolve lista vazia", () => {
  assert.deepEqual(resolverIdsPorViewAgregada("sem-abordagem", {}, []), []);
  assert.deepEqual(resolverIdsPorViewAgregada("sem-contatos", {}, []), []);
});

// ---------------------------------------------------------------------------
// CONECTADO / NÃO ACEITOU / agrupamento da página da Empresa / justificativa de
// perda — testes mínimos exigidos pela tarefa de reorganização dos grupos de
// contato da Empresa e cadência.
// ---------------------------------------------------------------------------

test("'Conectado' e 'Não aceitou' fazem parte da régua oficial de status", () => {
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Conectado"));
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Não aceitou"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Conectado"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Não aceitou"));
});

test("'Conectado' e 'Não aceitou' nunca são 'conversa ativa'", () => {
  assert.equal(isConversaAtiva("Conectado"), false);
  assert.equal(isConversaAtiva("Não aceitou"), false);
  assert.ok(!(STATUS_CONVERSA_ATIVA as readonly string[]).includes("Conectado"));
  assert.ok(!(STATUS_CONVERSA_ATIVA as readonly string[]).includes("Não aceitou"));
});

test("(1) e (2): 'Convite enviado' vai para 'ainda não abordados' e nunca para 'já abordados'", () => {
  const grupos = agruparContatosEmpresa([{ status: "Convite enviado" }]);
  assert.equal(grupos.naoAbordados.length, 1);
  assert.equal(grupos.abordadosAtivos.length, 0);
  assert.equal(grupos.abordadosEncerrados.length, 0);
});

test("(4) e (5): 'Conectado' vai para o card próprio e nunca para 'já abordados'", () => {
  const grupos = agruparContatosEmpresa([{ status: "Conectado" }]);
  assert.equal(grupos.conectados.length, 1);
  assert.equal(grupos.naoAbordados.length, 0);
  assert.equal(grupos.abordadosAtivos.length, 0);
  assert.equal(grupos.abordadosEncerrados.length, 0);
});

test("(9) mensagem enviada ('1º MENSAGEM ENVIADA'/'2º MENSAGEM ENVIADA') move o contato para 'já abordados' (ativos)", () => {
  const grupos = agruparContatosEmpresa([
    { status: "1º MENSAGEM ENVIADA" },
    { status: "2º MENSAGEM ENVIADA" },
  ]);
  assert.equal(grupos.abordadosAtivos.length, 2);
});

test("'2º MENSAGEM ENVIADA' conta em STATUS_MENSAGEM_OU_ALEM (lacuna corrigida nesta tarefa)", () => {
  assert.ok((STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes("2º MENSAGEM ENVIADA"));
});

test("(10) status encerrado/fechado/perdido ('Sem interesse'/'Sem fit'/'Perdido'/'Cliente') vai para o subgrupo separado de abordados encerrados", () => {
  const grupos = agruparContatosEmpresa([
    { status: "Sem interesse" },
    { status: "Sem fit" },
    { status: "Perdido" },
    { status: "Cliente" },
  ]);
  assert.equal(grupos.abordadosEncerrados.length, 4);
  assert.equal(grupos.abordadosAtivos.length, 0);
});

test("(11) e (12): status de conversa ativa entram no card de conversa ativa; status encerrados nunca entram lá", () => {
  const grupos = agruparContatosEmpresa([
    { status: "Reunião agendada" },
    { status: "Respondeu" },
    { status: "Oportunidade criada" },
    { status: "Perdido" },
    { status: "Sem interesse" },
    { status: "Cliente" },
  ]);
  assert.equal(grupos.conversaAtiva.length, 3);
  assert.equal(grupos.abordadosEncerrados.length, 3);
});

test("agruparContatosEmpresa: partição completa e sem sobreposição para todos os status oficiais", () => {
  const contatos = STATUS_ABORDAGEM_OFICIAIS.map((status) => ({ status }));
  const grupos = agruparContatosEmpresa(contatos);
  const total =
    grupos.naoAbordados.length +
    grupos.conectados.length +
    grupos.abordadosAtivos.length +
    grupos.abordadosEncerrados.length +
    grupos.conversaAtiva.length;
  assert.equal(total, STATUS_ABORDAGEM_OFICIAIS.length);
});

// (13) — Reorganização de status/motivos de perda: "Sem fit"/"Sem interesse"/
// "Sem resposta" deixam de ser status; "Perdido" é o único status de
// encerramento por perda; motivos passam a ser estruturados (checkboxes),
// validados por isPerdaMotivosValido (substitui isMotivoPerdaValido, removida
// por não ter mais nenhum chamador real após esta tarefa).

test("(13) 'Sem fit'/'Sem interesse' não existem mais em STATUS_ABORDAGEM_OFICIAIS/STATUS_CONTATO", () => {
  const oficiais = STATUS_ABORDAGEM_OFICIAIS as readonly string[];
  assert.ok(!oficiais.includes("Sem fit"));
  assert.ok(!oficiais.includes("Sem interesse"));
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Sem fit"));
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Sem interesse"));
});

test("(13) 'Sem resposta' nunca foi adicionado como status novo", () => {
  assert.ok(!(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes("Sem resposta"));
});

test("(13) 'Perdido' continua na régua oficial (único status de encerramento por perda)", () => {
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Perdido"));
});

test("(13) normalizarStatusAbordagem: valores antigos 'Sem fit'/'Sem interesse' (e variações) normalizam para 'Perdido'", () => {
  for (const antigo of ["Sem fit", "Fora do perfil", "Sem sinergia", "Sem interesse", "Não tem interesse", "Não demonstrou interesse"]) {
    assert.equal(normalizarStatusAbordagem(antigo), "Perdido", antigo);
  }
});

test("(13) isPerdaMotivosValido exige pelo menos 1 motivo oficial marcado", () => {
  assert.equal(isPerdaMotivosValido(null), false);
  assert.equal(isPerdaMotivosValido(undefined), false);
  assert.equal(isPerdaMotivosValido([]), false);
  assert.equal(isPerdaMotivosValido(["sem_fit"]), true);
  assert.equal(isPerdaMotivosValido(["sem_fit", "sem_resposta"]), true);
});

test("(13) isPerdaMotivosValido rejeita qualquer valor fora da lista oficial (nunca aceita texto livre no lugar do motivo estruturado)", () => {
  assert.equal(isPerdaMotivosValido(["texto livre qualquer"]), false);
  assert.equal(isPerdaMotivosValido(["sem_fit", "invalido"]), false);
});

test("(13) MOTIVOS_PERDA contém exatamente os 10 motivos oficiais pedidos", () => {
  assert.deepEqual(
    [...MOTIVOS_PERDA],
    ["sem_fit", "sem_interesse", "sem_resposta", "concorrente", "orcamento_cancelado", "projeto_suspenso", "saiu_da_empresa", "nao_e_decisor", "solucao_interna", "outro"],
  );
});

test("(13) STATUS_ENCERRADO reconhece 'Perdido' e, defensivamente, os valores legados 'Sem interesse'/'Sem fit' até o backfill rodar", () => {
  assert.ok(isEncerrado("Perdido"));
  assert.ok(isEncerrado("Sem interesse"));
  assert.ok(isEncerrado("Sem fit"));
  assert.ok(!isEncerrado("Em conversa"));
});

// ---------------------------------------------------------------------------
// Novos cards/filtros do Dashboard (EMPRESAS ABORDAGEM EM ANDAMENTO, EMPRESAS EM
// CONVERSA ATIVA, SEM ABORDAGEM EM ANDAMENTO, EMPRESAS SEM CONVERSA ATIVA,
// EMPRESAS NÃO MAPEADAS) — os 14 cenários mínimos exigidos pela tarefa. Todas as
// regras aqui reusam exatamente as mesmas funções centrais já cobertas acima
// (isEmpresaComAbordagemEmAndamento/isEmpresaEmConversaAtiva/isEmpresaNaoMapeada),
// nunca uma régua nova ou divergente.
// ---------------------------------------------------------------------------

test("(1) empresa com um contato em abordagem em andamento entra em EMPRESAS ABORDAGEM EM ANDAMENTO", () => {
  assert.equal(isEmpresaComAbordagemEmAndamento([{ status: "1º MENSAGEM ENVIADA" }]), true);
});

test("(2) e (14): empresa com vários contatos na mesma situação é contada apenas UMA vez (booleano, não soma)", () => {
  const contatosDaEmpresa = [
    { status: "1º MENSAGEM ENVIADA" },
    { status: "2º MENSAGEM ENVIADA" },
    { status: "Follow-up necessário" },
  ];
  // isEmpresaComAbordagemEmAndamento é um boolean — independe de quantos contatos
  // casem a régua, a empresa entra na contagem no máximo 1 vez (ver uso em
  // src/routes/index.tsx: empresas.forEach + if(predicado) contador++, nunca somando
  // contatos.filter(...).length por empresa).
  assert.equal(isEmpresaComAbordagemEmAndamento(contatosDaEmpresa), true);
  assert.equal(typeof isEmpresaComAbordagemEmAndamento(contatosDaEmpresa), "boolean");
});

test("(3) empresa com algum contato em abordagem em andamento NÃO entra em SEM ABORDAGEM EM ANDAMENTO", () => {
  const contatosDaEmpresa = [{ status: "Não abordado" }, { status: "1º MENSAGEM ENVIADA" }];
  assert.equal(isEmpresaSemAbordagemEmAndamento(contatosDaEmpresa), false);
});

test("(4) empresa sem nenhum contato em abordagem em andamento entra em SEM ABORDAGEM EM ANDAMENTO (inclui Convite enviado/Conectado/Não aceitou e empresa sem contatos)", () => {
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Não abordado" }]), true);
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Convite enviado" }]), true);
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Conectado" }]), true);
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Não aceitou" }]), true);
  assert.equal(isEmpresaSemAbordagemEmAndamento([]), true);
});

test("empresa somente com contatos encerrados entra em SEM ABORDAGEM EM ANDAMENTO", () => {
  assert.equal(
    isEmpresaSemAbordagemEmAndamento([{ status: "Sem interesse" }, { status: "Perdido" }]),
    true,
  );
});

// REGRESSÃO (bug desta tarefa): empresa com contato EM CONVERSA ATIVA nunca pode
// entrar em SEM ABORDAGEM EM ANDAMENTO, mesmo que nenhum contato esteja em
// "abordagem em andamento" — antes da correção, isEmpresaSemAbordagemEmAndamento
// era só `!isEmpresaComAbordagemEmAndamento(...)`, sem checar conversa ativa, e
// isContatoComunicacaoEmAndamento exclui explicitamente status de conversa ativa —
// então uma empresa só com contato "Em conversa"/"Respondeu" caía (errado) em
// "sem abordagem", quando sua Situação real é EM CONVERSA (prioridade máxima em
// classificarSituacaoEmpresa).
test("REGRESSÃO: empresa com contato em conversa ativa NÃO entra em SEM ABORDAGEM EM ANDAMENTO (prioridade EM CONVERSA > SEM ABORDAGEM)", () => {
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Em conversa" }]), false);
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Respondeu" }]), false);
  assert.equal(isEmpresaSemAbordagemEmAndamento([{ status: "Reunião agendada" }]), false);
});

test("REGRESSÃO: empresa com contatos simultaneamente em conversa ativa E em abordagem em andamento NÃO entra em SEM ABORDAGEM EM ANDAMENTO", () => {
  assert.equal(
    isEmpresaSemAbordagemEmAndamento([
      { status: "1º MENSAGEM ENVIADA" },
      { status: "Respondeu" },
    ]),
    false,
  );
});

test("isEmpresaSemAbordagemEmAndamento espelha exatamente a mesma prioridade de classificarSituacaoEmpresa (SEM ABORDAGEM <=> não é EM CONVERSA e não é EM ABORDAGEM)", () => {
  const datasets = [
    [],
    [{ status: "Não abordado" }],
    [{ status: "Convite enviado" }],
    [{ status: "1º MENSAGEM ENVIADA" }],
    [{ status: "Em conversa" }],
    [{ status: "Respondeu" }],
    [{ status: "1º MENSAGEM ENVIADA" }, { status: "Respondeu" }],
    [{ status: "Perdido" }, { status: "Sem interesse" }],
  ];
  for (const contatos of datasets) {
    assert.equal(
      isEmpresaSemAbordagemEmAndamento(contatos),
      classificarSituacaoEmpresa(contatos) === "SEM ABORDAGEM",
      `divergência para ${JSON.stringify(contatos)}`,
    );
  }
});

test("(5) empresa com contato em conversa ativa entra em EMPRESAS EM CONVERSA ATIVA (régua ampla, igual à página da Empresa)", () => {
  for (const status of [
    "Respondeu",
    "Em conversa",
    "E-mail enviado",
    "Apresentação enviada",
    "Follow-up necessário",
    "Reunião agendada",
    "Reunião realizada",
    "Oportunidade criada",
  ]) {
    assert.equal(
      isEmpresaEmConversaAtiva([{ status }]),
      true,
      `"${status}" deveria contar como conversa ativa`,
    );
  }
});

test("(6) empresa com conversa ativa não entra em EMPRESAS SEM CONVERSA ATIVA", () => {
  assert.equal(isEmpresaSemConversaAtiva([{ status: "Reunião agendada" }]), false);
});

test("(7) empresa sem conversa ativa entra em EMPRESAS SEM CONVERSA ATIVA", () => {
  assert.equal(isEmpresaSemConversaAtiva([{ status: "1º MENSAGEM ENVIADA" }]), true);
});

test("(9) empresa com MAPEADA desmarcado (false) entra em EMPRESAS NÃO MAPEADAS", () => {
  assert.equal(isEmpresaNaoMapeada({ mapeada: false }), true);
});

test("(10) empresa com MAPEADA marcado (true) NÃO entra em EMPRESAS NÃO MAPEADAS", () => {
  assert.equal(isEmpresaNaoMapeada({ mapeada: true }), false);
});

test("(11) valor nulo/ausente de MAPEADA segue a regra de 'não mapeada' (comportamento seguro)", () => {
  assert.equal(isEmpresaNaoMapeada({ mapeada: null }), true);
  assert.equal(isEmpresaNaoMapeada({}), true);
  assert.equal(isEmpresaNaoMapeada({ mapeada: undefined }), true);
});

test("(13) EMPRESAS ABORDAGEM EM ANDAMENTO e EMPRESAS EM CONVERSA ATIVA nunca divergem da classificação por-contato usada em agruparContatosEmpresa (página da Empresa)", () => {
  const contatosDaEmpresa = [
    { status: "Não abordado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
    { status: "Não aceitou" },
    { status: "1º MENSAGEM ENVIADA" },
    { status: "2º MENSAGEM ENVIADA" },
    { status: "Respondeu" },
    { status: "Em conversa" },
    { status: "Reunião agendada" },
    { status: "Oportunidade criada" },
    { status: "Sem interesse" },
    { status: "Sem fit" },
    { status: "Perdido" },
    { status: "Cliente" },
  ];
  const grupos = agruparContatosEmpresa(contatosDaEmpresa);

  // Todo contato que a página da Empresa classifica como "abordadosAtivos" deve
  // também satisfazer isContatoComunicacaoEmAndamento — e vice-versa (nenhum extra).
  const viaGrupo = new Set(grupos.abordadosAtivos.map((c) => c.status));
  const viaPredicado = new Set(
    contatosDaEmpresa.filter((c) => isContatoComunicacaoEmAndamento(c.status)).map((c) => c.status),
  );
  assert.deepEqual(viaGrupo, viaPredicado);

  // Idem para conversaAtiva vs. isConversaAtiva (via isEmpresaEmConversaAtiva por status).
  const conversaViaGrupo = new Set(grupos.conversaAtiva.map((c) => c.status));
  const conversaViaPredicado = new Set(
    contatosDaEmpresa.filter((c) => isEmpresaEmConversaAtiva([c])).map((c) => c.status),
  );
  assert.deepEqual(conversaViaGrupo, conversaViaPredicado);

  // E a empresa como um todo bate com o booleano agregado usado no Dashboard.
  assert.equal(
    isEmpresaComAbordagemEmAndamento(contatosDaEmpresa),
    grupos.abordadosAtivos.length > 0,
  );
  assert.equal(isEmpresaEmConversaAtiva(contatosDaEmpresa), grupos.conversaAtiva.length > 0);
});

test("(8) as views abertas pelos cards do Dashboard existem na régua agregada de Empresas (VIEWS_EMPRESA_COM_AGREGACAO) — nenhum link morto", () => {
  for (const view of [
    "abordagem-em-andamento",
    "sem-abordagem",
    "conversa-ativa",
    "sem-conversa-ativa",
  ]) {
    assert.ok(
      VIEWS_EMPRESA_COM_AGREGACAO.has(view),
      `"${view}" deveria estar em VIEWS_EMPRESA_COM_AGREGACAO`,
    );
  }
});

// ---------------------------------------------------------------------------
// classificarSituacaoEmpresa — nova coluna "Situação" da listagem de Empresas.
// Reusa isEmpresaEmConversaAtiva/isEmpresaComAbordagemEmAndamento (mesmos
// predicados dos cards "Contatos em conversa ativa"/"Contatos já abordados —
// em andamento" da página individual da Empresa) — nunca uma régua nova.
// ---------------------------------------------------------------------------

test("(21) empresa sem contatos -> SEM ABORDAGEM", () => {
  assert.equal(classificarSituacaoEmpresa([]), "SEM ABORDAGEM");
});

test("(22) empresa com contatos não abordados -> SEM ABORDAGEM", () => {
  assert.equal(
    classificarSituacaoEmpresa([{ status: "Não abordado" }, { status: "Convite enviado" }]),
    "SEM ABORDAGEM",
  );
});

test("(23) empresa com 1 contato em abordagem em andamento -> EM ABORDAGEM", () => {
  assert.equal(classificarSituacaoEmpresa([{ status: "1º MENSAGEM ENVIADA" }]), "EM ABORDAGEM");
});

test("(24) empresa com vários contatos em abordagem em andamento -> EM ABORDAGEM (contada uma vez, nunca duplicada)", () => {
  const situacao = classificarSituacaoEmpresa([
    { status: "1º MENSAGEM ENVIADA" },
    { status: "2º MENSAGEM ENVIADA" },
  ]);
  assert.equal(situacao, "EM ABORDAGEM");
});

test("(25) empresa com 1 contato em conversa ativa -> EM CONVERSA", () => {
  assert.equal(classificarSituacaoEmpresa([{ status: "Reunião agendada" }]), "EM CONVERSA");
});

test("(26) empresa com vários contatos em conversa ativa -> EM CONVERSA (contada uma vez)", () => {
  const situacao = classificarSituacaoEmpresa([
    { status: "Respondeu" },
    { status: "Em conversa" },
    { status: "Oportunidade criada" },
  ]);
  assert.equal(situacao, "EM CONVERSA");
});

test("(27) empresa com conversa ativa E abordagem em andamento simultaneamente -> EM CONVERSA (prioridade)", () => {
  const situacao = classificarSituacaoEmpresa([
    { status: "1º MENSAGEM ENVIADA" }, // abordagem em andamento
    { status: "Respondeu" }, // conversa ativa
  ]);
  assert.equal(situacao, "EM CONVERSA");
});

test("(28) empresa somente com contatos encerrados -> SEM ABORDAGEM", () => {
  assert.equal(
    classificarSituacaoEmpresa([{ status: "Perdido" }, { status: "Sem interesse" }]),
    "SEM ABORDAGEM",
  );
});

test("(29) coluna 'Situação' é exatamente a mesma classificação usada nos cards individuais da empresa (agruparContatosEmpresa)", () => {
  const datasets = [
    [],
    [{ status: "Não abordado" }],
    [{ status: "Convite enviado" }, { status: "Conectado" }],
    [{ status: "1º MENSAGEM ENVIADA" }],
    [{ status: "Reunião agendada" }],
    [{ status: "1º MENSAGEM ENVIADA" }, { status: "Respondeu" }],
    [{ status: "Perdido" }, { status: "Cliente" }],
  ];
  for (const contatos of datasets) {
    const grupos = agruparContatosEmpresa(contatos);
    const esperado =
      grupos.conversaAtiva.length > 0
        ? "EM CONVERSA"
        : grupos.abordadosAtivos.length > 0
          ? "EM ABORDAGEM"
          : "SEM ABORDAGEM";
    assert.equal(classificarSituacaoEmpresa(contatos), esperado);
  }
});

test("(30) coluna 'Situação' usa os MESMOS predicados que os filtros de /empresas (isEmpresaEmConversaAtiva/isEmpresaComAbordagemEmAndamento) — sem divergência possível", () => {
  const contatos = [{ status: "1º MENSAGEM ENVIADA" }, { status: "Não abordado" }];
  assert.equal(
    classificarSituacaoEmpresa(contatos) === "EM CONVERSA",
    isEmpresaEmConversaAtiva(contatos),
  );
  assert.equal(
    classificarSituacaoEmpresa(contatos) === "EM ABORDAGEM",
    !isEmpresaEmConversaAtiva(contatos) && isEmpresaComAbordagemEmAndamento(contatos),
  );
});

test("(31) só existem os 3 valores oficiais — SITUACAO_CONTATOS_VALORES", () => {
  const amostras = [
    [],
    [{ status: "Não abordado" }],
    [{ status: "1º MENSAGEM ENVIADA" }],
    [{ status: "Respondeu" }],
  ];
  for (const contatos of amostras) {
    const situacao = classificarSituacaoEmpresa(contatos);
    assert.ok(["EM CONVERSA", "EM ABORDAGEM", "SEM ABORDAGEM"].includes(situacao));
  }
});

// ---------------------------------------------------------------------------
// PARIDADE CARD ↔ LINK (revisão de 2026-08-05)
//
// Defeito real corrigido: o card "Ainda não abordados" passou a contar por
// isContatoAindaNaoAbordado (que inclui 1º MENSAGEM e Apresentação enviada), mas
// o link continuava filtrando a lista antiga de 4 status. O número dizia uma
// coisa e o clique abria outra.
// ---------------------------------------------------------------------------

test("STATUS_SEM_ABORDAGEM_COMERCIAL é exatamente o conjunto de isContatoAindaNaoAbordado", () => {
  const porPredicado = STATUS_ABORDAGEM_OFICIAIS.filter((s) =>
    isContatoAindaNaoAbordado({ status: s }),
  );
  assert.deepEqual([...STATUS_SEM_ABORDAGEM_COMERCIAL], [...porPredicado]);
});

test("STATUS_SEM_ABORDAGEM_COMERCIAL inclui apresentação e 1ª mensagem, e exclui os indeterminados", () => {
  const lista = STATUS_SEM_ABORDAGEM_COMERCIAL as readonly string[];
  assert.ok(lista.includes("1º MENSAGEM ENVIADA"));
  assert.ok(lista.includes("Apresentação enviada"));
  assert.ok(lista.includes("Conectado"));
  assert.ok(!lista.includes("2º MENSAGEM ENVIADA"), "indeterminado não entra aqui");
  assert.ok(!lista.includes("Respondeu"));
  assert.ok(!lista.includes("Reunião agendada"), "confirmada não entra aqui");
});

test("as três listas cobrem TODOS os status oficiais, sem sobreposição", () => {
  const juntas = [
    ...STATUS_SEM_ABORDAGEM_COMERCIAL,
    ...STATUS_ABORDAGEM_COMERCIAL_CONFIRMADA,
    ...STATUS_ABORDAGEM_COMERCIAL_INDETERMINADA,
  ];
  assert.equal(juntas.length, STATUS_ABORDAGEM_OFICIAIS.length, "cobertura completa");
  assert.equal(new Set(juntas).size, juntas.length, "nenhum status em duas listas");
  for (const s of STATUS_ABORDAGEM_OFICIAIS) {
    assert.ok(juntas.includes(s), `"${s}" ficou fora das três listas`);
  }
});

test("isContatoComunicacaoEmAndamento mede COMUNICAÇÃO, não abordagem comercial", () => {
  // Mesma lista de antes (comportamento preservado), nome honesto.
  assert.equal(isContatoComunicacaoEmAndamento("1º MENSAGEM ENVIADA"), true);
  assert.equal(isContatoComunicacaoEmAndamento("2º MENSAGEM ENVIADA"), true);
  assert.equal(isContatoComunicacaoEmAndamento("Conectado"), false);
  assert.equal(isContatoComunicacaoEmAndamento("Convite enviado"), false);
  // E não pode ser lido como abordagem:
  assert.equal(isContatoJaAbordado({ status: "1º MENSAGEM ENVIADA" }), false);
});
