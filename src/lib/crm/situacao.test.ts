// ---------------------------------------------------------------------------
// Testes do status "Em conversa", da revisão de status de abordagem (renomeação
// de "Mensagem enviada"/"Segunda mensagem enviada") e da régua ÚNICA e ampla de
// conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA) — usada por /responderam,
// pelo badge "Em conversa ativa" de contatos/$id.tsx, pelos indicadores de
// empresa e por /contatos?view=conversa-ativa. A régua mais estreita que
// existia antes (STATUS_INDICA_RESPOSTA_EXPLICITA/isContatoEmConversa, só "Em
// conversa"/"Respondeu", usada apenas pelo Dashboard/em-conversa) foi removida
// numa tarefa anterior — unificação pedida explicitamente (nunca duas réguas de
// conversa ativa divergentes no mesmo produto).
//
// 2026-08-12: o card "Em conversa" do Dashboard (e a página /em-conversa, seu
// destino) passou a usar uma régua NOVA e mais ESTRITA — testada em bloco
// dedicado mais abaixo. isConversaAtiva NÃO foi alterada — continua a régua
// ampla dos demais consumidores listados acima. O card "Responderam" do
// Dashboard foi removido (métrica preservada em /responderam, inalterada).
//
// 2026-08-20 (a pedido explícito do usuário): o card foi renomeado para "Em
// agendamento" e a régua estreitada de novo — STATUS_EM_AGENDAMENTO/
// isEmAgendamento agora só reconhece o literal "Em agendamento" ("Agendado"
// e "Em proposta" saíram do bucket, cada um com tratamento próprio no
// Controle BI).
//
// Rodar: npx tsx --test src/lib/crm/situacao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { STATUS_CONTATO } from "./constants";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  getOpcoesStatusComLegado,
  STATUS_CONVERSA_ATIVA,
  STATUS_EM_AGENDAMENTO,
  STATUS_MENSAGEM_OU_ALEM,
  normalizarStatusAbordagem,
  isConversaAtiva,
  isEmAgendamento,
  isContatoEmConversaAtiva,
  isEmpresaSemContatos,
  isEmpresaNaoMapeada,
  resolverIdsPorStatusContato,
  isContatoComunicacaoEmAndamento,
  isContatoAindaNaoAbordado,
  isContatoConectado,
  isContatoJaAbordado,
  isMensagemEnviadaOuAlem,
  isComunicacaoAtivaEnviada,
  isSemAbordagemComercial,
  isContatoConectadoOuAbordado,
  STATUS_SEM_ABORDAGEM_COMERCIAL,
  STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA,
  STATUS_COMUNICACAO_ATIVA_ENVIADA,
  STATUS_JA_ABORDADO,
  STATUS_AINDA_NAO_ABORDADO,
  isContatoAbordadoEncerrado,
  STATUS_ABORDADO_ENCERRADO,
  STATUS_PROPOSTA_COMERCIAL_OBJETIVA,
  isContatoIniciado,
  situacaoComercialPorStatus,
  SITUACOES_COMERCIAIS,
  resolverIdsPorViewAgregada,
  VIEWS_EMPRESA_COM_AGREGACAO,
  agruparContatosEmpresa,
  isPerdaMotivosValido,
  MOTIVOS_PERDA,
  isEncerrado,
  statusComercialEmpresa,
  isEmpresaSemAbordagemAtual,
  isEmpresaSemAgendamentoAtual,
  isEmpresaSemConexao,
  empresaPossuiContatoNoStatusAtual,
  resolverIdsEmpresasSemAbordagemAtual,
  resolverIdsEmpresasSemAgendamentoAtual,
  resolverIdsEmpresasSemConexao,
} from "./situacao";

// "Em conversa"/"Respondeu" deixaram de ser status oficiais na reestruturação
// de ponta a ponta da régua comercial (2026-08-08) — mapeamento AMBÍGUO (não
// dizem se o lead está sendo nutrido ou já indo para agendamento), então NÃO
// entram em nenhum alias de normalizarStatusAbordagem (cai no fallback "Não
// conectado" quando visto isoladamente). Continuam reconhecidos LITERALMENTE
// nas listas de classificação (conversa ativa, comunicação enviada) — dado
// real (8 contatos em "Respondeu") não desaparece dos cards/contadores.

test("'Em conversa' NÃO está mais na régua oficial de status (STATUS_ABORDAGEM_OFICIAIS/STATUS_CONTATO)", () => {
  assert.ok(!STATUS_ABORDAGEM_OFICIAIS.includes("Em conversa" as never));
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Em conversa"));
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

test("'Em conversa' não aparece em nenhuma lista oficial (removido, 2026-08-08)", () => {
  const ocorrenciasAbordagem = (STATUS_ABORDAGEM_OFICIAIS as readonly string[]).filter(
    (s) => s === "Em conversa",
  ).length;
  const ocorrenciasContato = (STATUS_CONTATO as readonly string[]).filter(
    (s) => s === "Em conversa",
  ).length;
  assert.equal(ocorrenciasAbordagem, 0);
  assert.equal(ocorrenciasContato, 0);
});

test("normalizarStatusAbordagem('Em conversa') cai no fallback 'Não conectado' — mapeamento ambíguo, nunca inventado", () => {
  assert.equal(normalizarStatusAbordagem("Em conversa"), "Não conectado");
  assert.equal(normalizarStatusAbordagem("em conversa"), "Não conectado");
  assert.equal(normalizarStatusAbordagem("EM CONVERSA"), "Não conectado");
});

test("'Em conversa' continua reconhecido LITERALMENTE na régua ampla de conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA) — leitura de dado legado, nunca opção nova", () => {
  assert.ok((STATUS_CONVERSA_ATIVA as readonly string[]).includes("Em conversa"));
  assert.equal(isConversaAtiva("Em conversa"), true);
  assert.equal(isContatoEmConversaAtiva({ status: "Em conversa" }), true);
});

test("/responderam usa a régua ampla isConversaAtiva/STATUS_CONVERSA_ATIVA (preservada após a remoção do card 'Responderam' do Dashboard)", () => {
  const contatos = [
    { status: "Respondeu" },
    { status: "Em conversa" },
    { status: "Convite enviado" },
    { status: "Não conectado" },
  ];
  const doCard = contatos.filter((c) => isConversaAtiva(c.status)).length;
  const daPaginaDedicada = contatos.filter((c) =>
    (STATUS_CONVERSA_ATIVA as readonly string[]).includes(c.status),
  ).length;
  assert.equal(doCard, daPaginaDedicada);
  assert.equal(doCard, 2);
});

// ---------------------------------------------------------------------------
// Reestruturação de status/abordagem/cadência: "1º MENSAGEM ENVIADA" e
// "2º MENSAGEM ENVIADA" extintos, fundidos em "Abordado". As grafias antigas
// (incluindo as duas extintas) continuam reconhecidas por
// normalizarStatusAbordagem como alias de leitura, nunca como opção nova.
// ---------------------------------------------------------------------------

test("'1º/2º MENSAGEM ENVIADA'/'Abordado' não aparecem mais como opção nova em STATUS_CONTATO/STATUS_ABORDAGEM_OFICIAIS (substituídos comercialmente por 'Em nutrição', 2026-08-08)", () => {
  for (const antigo of [
    "Mensagem enviada",
    "Segunda mensagem enviada",
    "1º MENSAGEM ENVIADA",
    "2º MENSAGEM ENVIADA",
    "Abordado",
  ]) {
    assert.ok(!(STATUS_CONTATO as readonly string[]).includes(antigo));
    assert.ok(!STATUS_ABORDAGEM_OFICIAIS.includes(antigo as never));
  }
});

test("'Em nutrição' aparece na régua oficial", () => {
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Em nutrição"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Em nutrição"));
});

test("getOpcoesStatusComLegado: valor legado real (contato ainda não normalizado) sempre aparece como opção, sem duplicar quando já é oficial", () => {
  const comLegado = getOpcoesStatusComLegado("1º MENSAGEM ENVIADA");
  assert.ok(
    comLegado.includes("1º MENSAGEM ENVIADA"),
    "Select nunca pode ficar em branco para o valor real do registro",
  );
  assert.ok(comLegado.includes("Em nutrição"), "opção nova continua disponível");
  assert.equal(
    getOpcoesStatusComLegado("Em nutrição").length,
    STATUS_ABORDAGEM_OFICIAIS.length,
    "não duplica quando o valor já é oficial",
  );
  assert.deepEqual(
    [...getOpcoesStatusComLegado(null)],
    [...STATUS_ABORDAGEM_OFICIAIS],
    "sem valor atual, devolve a régua oficial pura (contato novo)",
  );
});

test("normalizarStatusAbordagem reconhece as grafias ANTIGAS (incluindo os dois status extintos e 'Abordado') como alias de leitura para 'Em nutrição'", () => {
  assert.equal(normalizarStatusAbordagem("Mensagem enviada"), "Em nutrição");
  assert.equal(normalizarStatusAbordagem("Segunda mensagem enviada"), "Em nutrição");
  assert.equal(normalizarStatusAbordagem("1º MENSAGEM ENVIADA"), "Em nutrição");
  assert.equal(normalizarStatusAbordagem("2º MENSAGEM ENVIADA"), "Em nutrição");
  assert.equal(normalizarStatusAbordagem("Abordado"), "Em nutrição");
});

test("normalizarStatusAbordagem reconhece o nome NOVO (round-trip)", () => {
  assert.equal(normalizarStatusAbordagem("Em nutrição"), "Em nutrição");
});

test("STATUS_MENSAGEM_OU_ALEM usa o nome novo 'Em nutrição' e ainda tolera 'Abordado'/os dois extintos (dado legado real)", () => {
  assert.ok(STATUS_MENSAGEM_OU_ALEM.includes("Em nutrição"));
  assert.ok(STATUS_MENSAGEM_OU_ALEM.includes("Abordado"));
  assert.ok(STATUS_MENSAGEM_OU_ALEM.includes("1º MENSAGEM ENVIADA"));
  assert.ok(STATUS_MENSAGEM_OU_ALEM.includes("2º MENSAGEM ENVIADA"));
  assert.ok(!(STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes("Mensagem enviada"));
});

// ---------------------------------------------------------------------------
// Régua ÚNICA e AMPLA de conversa ativa (isConversaAtiva/STATUS_CONVERSA_ATIVA)
// — usada por /responderam, indicadores de empresa, badge de contatos/$id.tsx
// e /contatos?view=conversa-ativa (NÃO mais pelo card "Em agendamento" do
// Dashboard, que usa a régua estrita isEmAgendamento desde 2026-08-12
// (renomeada/restringida em 2026-08-20) — ver bloco dedicado mais abaixo).
// Todos os testes abaixo confirmam que os estágios
// comerciais avançados (Reunião agendada/realizada, Apresentação enviada,
// E-mail enviado, Follow-up necessário, Oportunidade criada) TAMBÉM contam
// nesta régua ampla, em qualquer consumidor dela.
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

test("9b. isConversaAtiva/STATUS_CONVERSA_ATIVA continuam concordando entre si em qualquer cenário (régua ampla, usada por /responderam)", () => {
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
// "Em agendamento" (card do Dashboard/Controle BI e /em-conversa — renomeado
// de "Em conversa" e RESTRINGIDO em 2026-08-20, a pedido explícito do
// usuário): régua ESTRITA (STATUS_EM_AGENDAMENTO/isEmAgendamento), agora só o
// literal "Em agendamento" — "Agendado" e "Em proposta" SAÍRAM deste bucket
// (cada um ganhou tratamento/card próprio no Controle BI). TODO legado que
// conta em isConversaAtiva (Apresentação enviada, Respondeu, Em conversa,
// E-mail enviado, Follow-up necessário, Reunião agendada/realizada,
// Oportunidade criada) continua DE FORA aqui — é exatamente essa diferença
// que este bloco prova.
// ---------------------------------------------------------------------------

test("'Em agendamento' conta em Em agendamento", () => {
  assert.equal(isEmAgendamento("Em agendamento"), true);
});

test("nenhum outro status conta em Em agendamento — nem 'Agendado'/'Em proposta' (saíram do bucket em 2026-08-20), nem os oficiais anteriores, nem nenhum legado da régua ampla", () => {
  for (const status of [
    "Não conectado",
    "Convite enviado",
    "Conectado",
    "Em nutrição",
    "Agendado",
    "Em proposta",
    "Perdido",
    "Ganho",
    // Legados que CONTAM em isConversaAtiva (régua ampla) — não devem contar aqui.
    "Apresentação enviada",
    "Respondeu",
    "Em conversa",
    "E-mail enviado",
    "Follow-up necessário",
    "Reunião agendada",
    "Reunião realizada",
    "Oportunidade criada",
  ]) {
    assert.equal(
      isEmAgendamento(status),
      false,
      `"${status}" não deveria contar em Em agendamento`,
    );
  }
});

test("STATUS_EM_AGENDAMENTO é um subconjunto estrito de STATUS_CONVERSA_ATIVA (nenhum valor fora da régua ampla)", () => {
  for (const status of STATUS_EM_AGENDAMENTO) {
    assert.ok(
      (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status),
      `"${status}" está em STATUS_EM_AGENDAMENTO mas não em STATUS_CONVERSA_ATIVA`,
    );
  }
  assert.ok(
    STATUS_EM_AGENDAMENTO.length < STATUS_CONVERSA_ATIVA.length,
    "a régua estrita precisa ser estritamente menor que a ampla",
  );
});

test("um contato com múltiplas interações/transições de histórico não é contado duas vezes em Em agendamento — filter() sobre lista única por id", () => {
  const contatos = [
    { id: "c1", status: "Em agendamento" },
    { id: "c1", status: "Em agendamento" }, // duplicata acidental (ex.: join malformado com interações/histórico)
    { id: "c2", status: "Em agendamento" },
  ];
  const idsUnicos = new Set(contatos.filter((c) => isEmAgendamento(c.status)).map((c) => c.id));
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
// BINÁRIO CANÔNICO DE ABORDAGEM (reestruturação de status/abordagem/cadência)
//
// UM CONTATO É ABORDADO QUANDO EXISTE EVIDÊNCIA DE COMUNICAÇÃO ATIVA ENVIADA
// PELA EC. Substitui a régua ternária anterior (confirmada/indeterminada/sem —
// "decisão D9"). Não existe mais categoria "indeterminada": os testes abaixo
// confirmam que todo status oficial cai em exatamente um dos dois lados.
// ---------------------------------------------------------------------------

test("'Abordado' e 'Apresentação enviada' CONTAM como comunicação ativa enviada", () => {
  assert.equal(isContatoJaAbordado({ status: "Abordado" }), true);
  assert.equal(isContatoAindaNaoAbordado({ status: "Abordado" }), false);
  assert.equal(isContatoJaAbordado({ status: "Apresentação enviada" }), true);
  assert.equal(isContatoAindaNaoAbordado({ status: "Apresentação enviada" }), false);
});

test("legado '1º/2º MENSAGEM ENVIADA' CONTA como comunicação ativa enviada (interpretado como 'Abordado')", () => {
  assert.equal(isContatoJaAbordado({ status: "1º MENSAGEM ENVIADA" }), true);
  assert.equal(isContatoJaAbordado({ status: "2º MENSAGEM ENVIADA" }), true);
});

test("'Não abordado'/'Convite enviado'/'Conectado'/'Não aceitou' nunca contam como comunicação ativa enviada", () => {
  for (const status of ["Não abordado", "Convite enviado", "Conectado", "Não aceitou"]) {
    assert.equal(
      isContatoAindaNaoAbordado({ status }),
      true,
      `${status} deveria ser sem abordagem`,
    );
    assert.equal(isContatoJaAbordado({ status }), false, `${status} não deveria ser abordado`);
  }
});

test("reunião, oportunidade e cliente contam como comunicação ativa enviada", () => {
  for (const status of STATUS_PROPOSTA_COMERCIAL_OBJETIVA) {
    assert.equal(isContatoJaAbordado({ status }), true, `${status} deveria ser abordado`);
    assert.equal(isContatoAindaNaoAbordado({ status }), false);
  }
});

test("e-mail, follow-up, respondeu e em conversa contam como comunicação ativa enviada (não existe mais 'indeterminada')", () => {
  for (const status of ["E-mail enviado", "Follow-up necessário", "Respondeu", "Em conversa"]) {
    assert.equal(isContatoJaAbordado({ status }), true, `${status} deveria contar como abordado`);
  }
});

test("'Perdido' NÃO conta como comunicação ativa enviada (status alcançável sem nenhuma comunicação prévia)", () => {
  assert.equal(isComunicacaoAtivaEnviada("Perdido"), false);
});

test("isContatoJaAbordado e isContatoAindaNaoAbordado são exatamente complementares (binário, sem sobra nem sobreposição)", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    const c = { status };
    assert.notEqual(
      isContatoJaAbordado(c),
      isContatoAindaNaoAbordado(c),
      `"${status}" deveria cair em exatamente um dos dois`,
    );
  }
});

test("isMensagemEnviadaOuAlem continua incluindo a apresentação (é mensagem, sim)", () => {
  // A régua de "Mensagens enviadas" NÃO muda: uma apresentação é uma mensagem
  // enviada.
  assert.equal(isMensagemEnviadaOuAlem("Abordado"), true);
  assert.equal(isMensagemEnviadaOuAlem("Conectado"), false);
  assert.equal(isMensagemEnviadaOuAlem("Convite enviado"), false);
});

// ---------------------------------------------------------------------------
// "Sem abordagem comercial" (definição corrigida): contato JÁ CONECTADO e SEM
// nenhuma evidência de comunicação ativa enviada pela EC. Diferente de
// isContatoAindaNaoAbordado (mais amplo — inclui quem nunca foi convidado).
// ---------------------------------------------------------------------------

test("'Sem abordagem comercial' exige conectado — não convidado e convite pendente NÃO entram", () => {
  for (const status of ["Não abordado", "Convite enviado", "Não aceitou"]) {
    assert.equal(isSemAbordagemComercial(status), false, `${status} não deveria entrar`);
  }
});

test("'Conectado' sem nenhuma comunicação ENTRA em 'Sem abordagem comercial'", () => {
  assert.equal(isSemAbordagemComercial("Conectado"), true);
});

test("qualquer evidência de comunicação retira o contato de 'Sem abordagem comercial'", () => {
  for (const status of ["Abordado", "Apresentação enviada", "E-mail enviado", "Respondeu"]) {
    assert.equal(isSemAbordagemComercial(status), false, `${status} não deveria entrar`);
  }
});

test("universo de conectados = Conectado + Abordado (e tudo que vem depois)", () => {
  assert.equal(isContatoConectadoOuAbordado("Conectado"), true);
  assert.equal(isContatoConectadoOuAbordado("Abordado"), true);
  assert.equal(isContatoConectadoOuAbordado("Apresentação enviada"), true);
  assert.equal(isContatoConectadoOuAbordado("Convite enviado"), false);
  assert.equal(isContatoConectadoOuAbordado("Não abordado"), false);
});

test("situação comercial (D9) derivada do status — régua nova (reestruturação de ponta a ponta, 2026-08-08)", () => {
  const esperado: Record<string, string> = {
    "Não conectado": "Sem abordagem comercial",
    "Convite enviado": "Sem abordagem comercial",
    Conectado: "Sem abordagem comercial",
    "Em nutrição": "Abordado",
    "Apresentação enviada": "Sem abordagem comercial",
    "Em agendamento": "Abordado",
    Agendado: "Reunião agendada",
    "Em proposta": "Convertido em oportunidade",
    Perdido: "Encerrado",
    Ganho: "Cliente",
  };
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(situacaoComercialPorStatus(status), esperado[status], `situação de "${status}"`);
  }
});

test("situação comercial (D9) derivada do status legado — leitura de compatibilidade", () => {
  const esperado: Record<string, string> = {
    "Não aceitou": "Sem abordagem comercial",
    Abordado: "Sem abordagem comercial",
    "E-mail enviado": "Sem abordagem comercial",
    "Follow-up necessário": "Sem abordagem comercial",
    Respondeu: "Em conversa",
    "Em conversa": "Em conversa",
    "Reunião agendada": "Reunião agendada",
    "Reunião realizada": "Em qualificação",
    "Oportunidade criada": "Convertido em oportunidade",
    Cliente: "Cliente",
  };
  for (const [status, situacao] of Object.entries(esperado)) {
    assert.equal(situacaoComercialPorStatus(status), situacao, `situação de "${status}"`);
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

test("isContatoIniciado é sobre ter saído de 'Não conectado', não sobre abordagem", () => {
  assert.equal(isContatoIniciado("Não conectado"), false);
  assert.equal(isContatoIniciado("Convite enviado"), true);
  // E não pode ser confundido com abordagem comercial:
  assert.equal(isContatoJaAbordado({ status: "Convite enviado" }), false);
});

// ---------------------------------------------------------------------------
// Empresas — mesma função central, sem régua divergente.
//
// isEmpresaEmConversaAtiva/isEmpresaSemConversaAtiva/isEmpresaComAbordagemEmAndamento/
// isEmpresaSemAbordagem/isEmpresaComConexao/isEmpresaSemConexao/
// isEmpresaComAgendamento/isEmpresaSemAgendamento (e os testes que só existiam
// para elas, antes aqui) foram REMOVIDAS de situacao.ts (2026-09-12, a pedido
// explícito do usuário) — eram os agrupamentos genéricos por trás das views
// "Abordagem em andamento"/"Sem abordagem"/"Com conversa ativa"/"Sem conversa
// ativa"/"Sem conexão"/"Sem agendamento" da listagem de Empresas, substituídas
// por um filtro real de multisseleção sobre STATUS_ABORDAGEM_OFICIAIS (ver
// resolverIdsPorStatusContato, testado mais abaixo).
// ---------------------------------------------------------------------------

test("isEmpresaSemContatos: só true para lista vazia de contatos", () => {
  assert.equal(isEmpresaSemContatos([]), true);
  assert.equal(isEmpresaSemContatos([{ status: "Não abordado" }]), false);
});

// ---------------------------------------------------------------------------
// resolverIdsPorViewAgregada — só "sem-contatos" resta (2026-09-12, ver nota
// acima); qualquer outra `view` (inclusive as removidas) devolve `null`.
// ---------------------------------------------------------------------------

const CONTATOS_POR_EMPRESA_FIXTURE: Record<string, { status: string }[]> = {
  "emp-nao-abordado": [{ status: "Não abordado" }],
  "emp-conectado": [{ status: "Conectado" }],
};
const TODOS_IDS_FIXTURE = [
  ...Object.keys(CONTATOS_POR_EMPRESA_FIXTURE),
  "emp-sem-contatos-a",
  "emp-sem-contatos-b",
];

test("resolverIdsPorViewAgregada: retorna null para qualquer view que não seja 'sem-contatos' (inclusive as removidas — não filtra por engano)", () => {
  for (const view of [
    "prioridade-alta",
    "geral",
    "sem-abordagem",
    "conversa-ativa",
    "sem-conversa-ativa",
    "abordagem-em-andamento",
    "sem-conexao",
    "sem-agendamento",
  ]) {
    assert.equal(
      resolverIdsPorViewAgregada(view, CONTATOS_POR_EMPRESA_FIXTURE, TODOS_IDS_FIXTURE),
      null,
      `"${view}" não deveria mais ser uma view agregada`,
    );
  }
});

test("resolverIdsPorViewAgregada('sem-contatos'): empresas ausentes do mapa de contatos, nunca as que têm contatos", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-contatos",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(new Set(ids), new Set(["emp-sem-contatos-a", "emp-sem-contatos-b"]));
});

test("resolverIdsPorViewAgregada: mapa vazio + universo vazio não lança erro, devolve lista vazia", () => {
  assert.deepEqual(resolverIdsPorViewAgregada("sem-contatos", {}, []), []);
});

// ---------------------------------------------------------------------------
// resolverIdsPorStatusContato (2026-09-12, semântica de "Não conectado"
// corrigida em 2026-09-16 — decisão explícita do usuário) — filtro da coluna
// "Situação" da listagem de Empresas, renomeada visualmente para "Status" no
// mesmo dia (2026-09-16, decisão de simplificação de tabela; implementação
// nunca mudou, só o rótulo exibido) — multisseleção sobre os 9 status oficiais reais
// (STATUS_ABORDAGEM_OFICIAIS), nunca uma categoria própria. Semântica OR
// (qualquer status selecionado) e de EXISTÊNCIA (pelo menos um contato) para
// as 8 opções "positivas"; "Não conectado" é `isEmpresaSemConexao` (empresa
// SEM NENHUMA evidência de conexão, atual ou histórica) — NUNCA
// `contato.status === "Não conectado"` isolado, o bug real desta tarefa.
// ---------------------------------------------------------------------------

const CONTATOS_POR_EMPRESA_STATUS: Record<string, { status: string }[]> = {
  "e-nao-conectado": [{ status: "Não conectado" }],
  "e-conectado": [{ status: "Conectado" }],
  "e-em-nutricao": [{ status: "Em nutrição" }],
  // BUG REAL corrigido nesta tarefa: "e-multi" tem um contato "Não conectado"
  // E um contato "Conectado"/"Ganho" — a fórmula antiga (literal) marcava esta
  // empresa como "Não conectado" por engano; a corrigida NÃO marca (existe
  // evidência clara de conexão na própria empresa).
  "e-multi": [{ status: "Não conectado" }, { status: "Conectado" }, { status: "Ganho" }],
  // "1º MENSAGEM ENVIADA" normaliza para "Em nutrição" (STATUS_ABORDAGEM_ALIASES,
  // mesma régua de statusComercialEmpresa — ver teste abaixo).
  "e-legado": [{ status: "1º MENSAGEM ENVIADA" }],
};

test("um único status selecionado: só empresas com pelo menos um contato nesse status", () => {
  const ids = resolverIdsPorStatusContato(["Conectado"], CONTATOS_POR_EMPRESA_STATUS);
  assert.deepEqual(new Set(ids), new Set(["e-conectado", "e-multi"]));
});

test("vários status selecionados combinam como OU — empresa com contato em QUALQUER um deles entra", () => {
  const ids = resolverIdsPorStatusContato(
    ["Não conectado", "Em nutrição"],
    CONTATOS_POR_EMPRESA_STATUS,
  );
  // "e-legado" entra também: seu único contato ("1º MENSAGEM ENVIADA") normaliza
  // para "Em nutrição", um dos status selecionados. "e-multi" NÃO entra mais
  // por "Não conectado" (tem evidência clara de conexão — ver fixture acima).
  assert.deepEqual(new Set(ids), new Set(["e-nao-conectado", "e-em-nutricao", "e-legado"]));
});

test("empresa com múltiplos contatos em status diferentes conta uma única vez, mesmo casando mais de um status selecionado", () => {
  const ids = resolverIdsPorStatusContato(
    ["Convite enviado", "Conectado", "Ganho"],
    CONTATOS_POR_EMPRESA_STATUS,
  );
  assert.equal(ids.filter((id) => id === "e-multi").length, 1);
});

test("status normalizado — grafia legada do contato ('1º MENSAGEM ENVIADA') casa com o status oficial correspondente ('Em nutrição'), nunca uma segunda leitura do literal cru", () => {
  const ids = resolverIdsPorStatusContato(["Em nutrição"], CONTATOS_POR_EMPRESA_STATUS);
  assert.ok(ids.includes("e-legado"));
  assert.ok(ids.includes("e-em-nutricao"));
});

test("empresa sem NENHUM contato no(s) status selecionado(s) nunca entra", () => {
  const ids = resolverIdsPorStatusContato(["Agendado"], CONTATOS_POR_EMPRESA_STATUS);
  assert.deepEqual(ids, []);
});

test("empresa sem nenhum contato nunca pode casar, em NENHUMA opção (inclusive 'Não conectado' — mesma guarda de isEmpresaSemConexao)", () => {
  const ids = resolverIdsPorStatusContato(STATUS_ABORDAGEM_OFICIAIS as unknown as string[], {
    ...CONTATOS_POR_EMPRESA_STATUS,
    "e-sem-contatos": [],
  });
  assert.ok(!ids.includes("e-sem-contatos"));
});

test("lista de status vazia não casa nenhuma empresa (chamador nunca invoca com lista vazia, mas a função não deve quebrar)", () => {
  assert.deepEqual(resolverIdsPorStatusContato([], CONTATOS_POR_EMPRESA_STATUS), []);
});

// ---------------------------------------------------------------------------
// "Não conectado" — REGRA ESPECIAL (bug real corrigido em 2026-09-16, decisão
// explícita do usuário): NUNCA "existe contato com status literal 'Não
// conectado'". Significa "a empresa não tem NENHUM contato com evidência de
// conexão" — mesma função do card "Empresas sem conexão" (isEmpresaSemConexao).
// ---------------------------------------------------------------------------

test("'Não conectado': empresa com 1 contato 'Não conectado' e outro 'Conectado' NÃO aparece (existe evidência de conexão na empresa)", () => {
  const contatosPorEmpresa = {
    "e-a": [{ status: "Não conectado" }, { status: "Conectado" }],
  };
  const ids = resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa);
  assert.deepEqual(ids, []);
});

test("'Não conectado': empresa com 1 contato 'Não conectado' e outro em etapa POSTERIOR que pressupõe conexão (ex.: 'Em nutrição') NÃO aparece", () => {
  const contatosPorEmpresa = {
    "e-a": [{ status: "Não conectado" }, { status: "Em nutrição" }],
  };
  const ids = resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa);
  assert.deepEqual(ids, []);
});

test("'Não conectado': empresa com 'Não conectado' + 'Convite enviado', nenhuma evidência de conexão -> aparece", () => {
  const contatosPorEmpresa = {
    "e-b": [{ status: "Não conectado" }, { status: "Convite enviado" }],
  };
  const ids = resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa);
  assert.deepEqual(ids, ["e-b"]);
});

test("'Não conectado': evidência HISTÓRICA (contato hoje 'Perdido' que já conectou antes) também tira a empresa do filtro, não só evidência atual", () => {
  const contatosPorEmpresa = { "e-a": [{ status: "Perdido" }] };
  const idsComEvidencia = new Set(["e-a"]);
  assert.deepEqual(
    resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa, idsComEvidencia),
    [],
  );
  assert.deepEqual(resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa, new Set()), [
    "e-a",
  ]);
});

test("'Não conectado' + outro status combinam como OR (nunca AND) — empresa que satisfaz qualquer um dos dois entra", () => {
  const contatosPorEmpresa = {
    // só bate "Não conectado".
    "e-nao-conectada": [{ status: "Não conectado" }],
    // só bate "Em agendamento" (tem conexão — não bateria "Não conectado" sozinho).
    "e-agendamento": [{ status: "Em agendamento" }],
    // não bate nenhum dos dois.
    "e-fora": [{ status: "Conectado" }],
  };
  const ids = resolverIdsPorStatusContato(["Não conectado", "Em agendamento"], contatosPorEmpresa);
  assert.deepEqual(new Set(ids), new Set(["e-nao-conectada", "e-agendamento"]));
});

// ---------------------------------------------------------------------------
// Cenários EXATOS pedidos na tarefa (empresas com MÚLTIPLOS contatos) —
// EMPRESA A/B/C/D/E.
// ---------------------------------------------------------------------------

test("EMPRESA A (João=Não conectado, Maria=Em agendamento): aparece em 'Em agendamento'; NÃO aparece em 'Não conectado' (Em agendamento pressupõe conexão)", () => {
  const contatosPorEmpresa = {
    "empresa-a": [{ status: "Não conectado" }, { status: "Em agendamento" }],
  };
  assert.deepEqual(resolverIdsPorStatusContato(["Em agendamento"], contatosPorEmpresa), [
    "empresa-a",
  ]);
  assert.deepEqual(resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa), []);
});

test("EMPRESA B (João=Não conectado, Maria=Convite enviado, sem evidência de conexão): aparece em 'Convite enviado' e em 'Não conectado'", () => {
  const contatosPorEmpresa = {
    "empresa-b": [{ status: "Não conectado" }, { status: "Convite enviado" }],
  };
  assert.deepEqual(resolverIdsPorStatusContato(["Convite enviado"], contatosPorEmpresa), [
    "empresa-b",
  ]);
  assert.deepEqual(resolverIdsPorStatusContato(["Não conectado"], contatosPorEmpresa), [
    "empresa-b",
  ]);
});

test("EMPRESA C (contato1=Em nutrição, contato2=Em proposta): aparece em Em nutrição e Em proposta; NÃO aparece em Sem abordagem", () => {
  const contatosPorEmpresa = {
    "empresa-c": [{ status: "Em nutrição" }, { status: "Em proposta" }],
  };
  assert.deepEqual(resolverIdsPorStatusContato(["Em nutrição"], contatosPorEmpresa), ["empresa-c"]);
  assert.deepEqual(resolverIdsPorStatusContato(["Em proposta"], contatosPorEmpresa), ["empresa-c"]);
  assert.equal(isEmpresaSemAbordagemAtual(contatosPorEmpresa["empresa-c"]), false);
});

test("EMPRESA D (contato1=Agendado, contato2=Em proposta): aparece em Agendado e Em proposta; NÃO aparece em Em agendamento; aparece em Sem agendamento", () => {
  const contatosPorEmpresa = { "empresa-d": [{ status: "Agendado" }, { status: "Em proposta" }] };
  assert.deepEqual(resolverIdsPorStatusContato(["Agendado"], contatosPorEmpresa), ["empresa-d"]);
  assert.deepEqual(resolverIdsPorStatusContato(["Em proposta"], contatosPorEmpresa), ["empresa-d"]);
  assert.deepEqual(resolverIdsPorStatusContato(["Em agendamento"], contatosPorEmpresa), []);
  assert.equal(isEmpresaSemAgendamentoAtual(contatosPorEmpresa["empresa-d"]), true);
});

test("EMPRESA E (nenhum contato Em nutrição): aparece em Sem abordagem", () => {
  const contatosPorEmpresa = { "empresa-e": [{ status: "Não conectado" }, { status: "Perdido" }] };
  assert.equal(isEmpresaSemAbordagemAtual(contatosPorEmpresa["empresa-e"]), true);
});

test("empresa com 10 contatos e apenas 1 no status selecionado ainda entra (some(), nunca soma/limite)", () => {
  const contatos = Array.from({ length: 9 }, () => ({ status: "Não conectado" }));
  contatos.push({ status: "Em agendamento" });
  const contatosPorEmpresa = { "empresa-10": contatos };
  assert.deepEqual(resolverIdsPorStatusContato(["Em agendamento"], contatosPorEmpresa), [
    "empresa-10",
  ]);
});

test("contatos de empresas diferentes não se contaminam entre si", () => {
  const contatosPorEmpresa = {
    "e-1": [{ status: "Em nutrição" }],
    "e-2": [{ status: "Não conectado" }],
  };
  const ids = resolverIdsPorStatusContato(["Em nutrição"], contatosPorEmpresa);
  assert.deepEqual(ids, ["e-1"]);
});

test("mesma empresa nunca aparece duplicada, mesmo com vários contatos batendo a mesma seleção múltipla", () => {
  const contatosPorEmpresa = {
    "e-1": [{ status: "Em nutrição" }, { status: "Em agendamento" }, { status: "Em proposta" }],
  };
  const ids = resolverIdsPorStatusContato(
    ["Em nutrição", "Em agendamento", "Em proposta"],
    contatosPorEmpresa,
  );
  assert.deepEqual(ids, ["e-1"]);
});

// ---------------------------------------------------------------------------
// INVARIANTES DE PARIDADE (obrigatórios) — trava explícita entre filtro e
// cards, sobre a MESMA população-base de contatosPorEmpresa.
// ---------------------------------------------------------------------------

const POPULACAO_BASE_PARIDADE: Record<string, { status: string }[]> = {
  "e-nao-conectada": [{ status: "Não conectado" }],
  "e-conectada-hoje": [{ status: "Conectado" }],
  "e-em-nutricao": [{ status: "Em nutrição" }],
  "e-em-agendamento": [{ status: "Em agendamento" }],
  "e-agendado": [{ status: "Agendado" }],
  "e-perdida-com-evidencia": [{ status: "Perdido" }],
  "e-perdida-sem-evidencia": [{ status: "Perdido" }],
  "e-multi-conexao-oculta": [{ status: "Não conectado" }, { status: "Ganho" }],
};
const IDS_COM_EVIDENCIA_HISTORICA_PARIDADE = new Set(["e-perdida-com-evidencia"]);

test("PARIDADE: conjunto(card 'Empresas sem conexão') === conjunto(filtro 'Não conectado'), na mesma população-base", () => {
  const doCard = resolverIdsEmpresasSemConexao(
    POPULACAO_BASE_PARIDADE,
    IDS_COM_EVIDENCIA_HISTORICA_PARIDADE,
  );
  const doFiltro = resolverIdsPorStatusContato(
    ["Não conectado"],
    POPULACAO_BASE_PARIDADE,
    IDS_COM_EVIDENCIA_HISTORICA_PARIDADE,
  );
  assert.deepEqual(new Set(doCard), new Set(doFiltro));
  assert.deepEqual(new Set(doCard), new Set(["e-nao-conectada", "e-perdida-sem-evidencia"]));
});

test("PARIDADE: conjunto(card 'Empresas sem abordagem') === complemento empresarial do filtro 'Em nutrição', na mesma população-base", () => {
  const doCard = new Set(resolverIdsEmpresasSemAbordagemAtual(POPULACAO_BASE_PARIDADE));
  const doFiltroEmNutricao = new Set(
    resolverIdsPorStatusContato(["Em nutrição"], POPULACAO_BASE_PARIDADE),
  );
  const todasAsIds = new Set(Object.keys(POPULACAO_BASE_PARIDADE));
  const complemento = new Set([...todasAsIds].filter((id) => !doFiltroEmNutricao.has(id)));
  assert.deepEqual(doCard, complemento);
});

test("PARIDADE: conjunto(card 'Empresas sem agendamento') === complemento empresarial do filtro 'Em agendamento', na mesma população-base", () => {
  const doCard = new Set(resolverIdsEmpresasSemAgendamentoAtual(POPULACAO_BASE_PARIDADE));
  const doFiltroEmAgendamento = new Set(
    resolverIdsPorStatusContato(["Em agendamento"], POPULACAO_BASE_PARIDADE),
  );
  const todasAsIds = new Set(Object.keys(POPULACAO_BASE_PARIDADE));
  const complemento = new Set([...todasAsIds].filter((id) => !doFiltroEmAgendamento.has(id)));
  assert.deepEqual(doCard, complemento);
  // "Agendado" (e-agendado) não é "Em agendamento" — confirma que o
  // complemento inclui e-agendado em "sem agendamento", nunca confundido.
  assert.ok(doCard.has("e-agendado"));
});

test("PARIDADE: os 3 resolvers nunca devolvem id duplicado — o contador do card (`.length`) é sempre a quantidade exata do drill-down (ver dashboard-empresas-sem-*.test.ts para a amarração de que o Dashboard usa `.length` do MESMO array)", () => {
  const idsConexao = resolverIdsEmpresasSemConexao(
    POPULACAO_BASE_PARIDADE,
    IDS_COM_EVIDENCIA_HISTORICA_PARIDADE,
  );
  const idsAbordagem = resolverIdsEmpresasSemAbordagemAtual(POPULACAO_BASE_PARIDADE);
  const idsAgendamento = resolverIdsEmpresasSemAgendamentoAtual(POPULACAO_BASE_PARIDADE);
  assert.equal(new Set(idsConexao).size, idsConexao.length);
  assert.equal(new Set(idsAbordagem).size, idsAbordagem.length);
  assert.equal(new Set(idsAgendamento).size, idsAgendamento.length);
});

test("empresaPossuiContatoNoStatusAtual: fonte única reaproveitada por isEmpresaSemAbordagemAtual/isEmpresaSemAgendamentoAtual — nunca uma segunda comparação de string", () => {
  assert.equal(empresaPossuiContatoNoStatusAtual([{ status: "Em nutrição" }], "Em nutrição"), true);
  assert.equal(
    empresaPossuiContatoNoStatusAtual([{ status: "Abordado" }], "Em nutrição"),
    true,
    "legado 'Abordado' normaliza para 'Em nutrição'",
  );
  assert.equal(
    empresaPossuiContatoNoStatusAtual([{ status: "Agendado" }], "Em agendamento"),
    false,
    "'Agendado' NUNCA é 'Em agendamento'",
  );
});

// ---------------------------------------------------------------------------
// "Empresas sem abordagem/conexão/agendamento" (2026-09-16, DECISÃO DE
// PRODUTO EXPLÍCITA que substitui qualquer versão anterior conflitante) —
// fonte única usada pelos 3 cards do Dashboard (routes/index.tsx) e pelas 3
// views homônimas da listagem de Empresas (routes/empresas/index.tsx, ver
// dashboard-empresas-sem-conexao.test.ts/dashboard-empresas-sem-abordagem-
// agendamento.test.ts para as amarrações estáticas). Contador e drill-down
// SEMPRE chamam estas mesmas funções — nunca uma regra na rota e outra no
// helper.
//
// "sem abordagem"/"sem agendamento" são ESTADO ATUAL puro (um único literal
// de status, nunca histórico de passagem — ver isEmpresaSemAbordagemAtual/
// isEmpresaSemAgendamentoAtual). "sem conexão" é conceitualmente diferente:
// usa isContatoConectadoOuAbordado (fonte canônica já existente para "status
// atual pressupõe conexão") + evidência histórica persistente para quem está
// "Perdido" hoje (calculada por quem chama, via
// filtrarContatosQueAlcancaramEtapa/indicadores.ts — nunca duplicada aqui).
// ---------------------------------------------------------------------------

test("isEmpresaSemAbordagemAtual: contato ATUAL em 'Em nutrição' tira a empresa do card, mesmo entre outros contatos", () => {
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Em nutrição" }]), false);
  assert.equal(
    isEmpresaSemAbordagemAtual([{ status: "Não conectado" }, { status: "Em nutrição" }]),
    false,
  );
});

test("isEmpresaSemAbordagemAtual: nenhum contato atual em 'Em nutrição' -> empresa está sem abordagem", () => {
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Não conectado" }]), true);
});

test("isEmpresaSemAbordagemAtual: empresa sem NENHUM contato nunca entra (população-base preservada — mesma guarda de isEmpresaSemConexao)", () => {
  assert.equal(isEmpresaSemAbordagemAtual([]), false);
});

test("isEmpresaSemAbordagemAtual: histórico de ter passado por 'Em nutrição' NÃO conta — só o status ATUAL decide (o chamador nem recebe histórico aqui, de propósito)", () => {
  // Contato hoje "Em agendamento" (avançou) ou "Perdido" (regrediu/encerrou)
  // depois de ter passado por "Em nutrição": em nenhum dos dois casos o
  // literal atual é "Em nutrição" — a função não tem acesso a histórico
  // nenhum, então não há como ela "confundir" passagem antiga com estado
  // atual (teste de garantia de assinatura/contrato, não só de valor).
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Em agendamento" }]), true);
  assert.equal(isEmpresaSemAbordagemAtual([{ status: "Perdido" }]), true);
});

test("isEmpresaSemAgendamentoAtual: contato ATUAL em 'Em agendamento' tira a empresa do card, mesmo entre vários contatos", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em agendamento" }]), false);
  assert.equal(
    isEmpresaSemAgendamentoAtual([
      { status: "Em proposta" },
      { status: "Não conectado" },
      { status: "Em agendamento" },
    ]),
    false,
  );
});

test("isEmpresaSemAgendamentoAtual: 'Agendado'/'Em proposta'/'Ganho' são etapas POSTERIORES e NUNCA contam como 'Em agendamento' ativo", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Agendado" }]), true);
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em proposta" }]), true);
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Ganho" }]), true);
});

test("isEmpresaSemAgendamentoAtual: passagem histórica por 'Em agendamento' não é considerada aqui (a função só recebe status atual) — nenhum contato atual em 'Em agendamento' -> dentro do card", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([{ status: "Em nutrição" }]), true);
});

test("isEmpresaSemAgendamentoAtual: empresa sem NENHUM contato nunca entra (população-base preservada — mesma guarda de isEmpresaSemConexao)", () => {
  assert.equal(isEmpresaSemAgendamentoAtual([]), false);
});

test("isEmpresaSemConexao: contato inequivocamente conectado (status 'Conectado') tira a empresa do card, sem precisar de evidência histórica", () => {
  assert.equal(isEmpresaSemConexao([{ status: "Conectado" }], false), false);
});

test("isEmpresaSemConexao: contato em etapa POSTERIOR que pressupõe conexão (Em nutrição/Em agendamento/Agendado/Em proposta/Ganho) tira a empresa do card", () => {
  for (const status of ["Em nutrição", "Em agendamento", "Agendado", "Em proposta", "Ganho"]) {
    assert.equal(
      isEmpresaSemConexao([{ status }], false),
      false,
      `"${status}" deveria contar como conexão`,
    );
  }
});

test("isEmpresaSemConexao: múltiplos contatos, pelo menos 1 conectado -> fora do card (some(), nunca soma)", () => {
  assert.equal(
    isEmpresaSemConexao(
      [{ status: "Não conectado" }, { status: "Convite enviado" }, { status: "Conectado" }],
      false,
    ),
    false,
  );
});

test("isEmpresaSemConexao: nenhum contato com evidência de conexão (nem atual, nem histórica) -> dentro do card", () => {
  assert.equal(
    isEmpresaSemConexao([{ status: "Não conectado" }, { status: "Convite enviado" }], false),
    true,
  );
});

test("isEmpresaSemConexao: evidência histórica persistente (contato hoje 'Perdido' que já conectou antes) tira a empresa do card mesmo sem nenhum status atual provando conexão", () => {
  assert.equal(isEmpresaSemConexao([{ status: "Perdido" }], true), false);
});

test("isEmpresaSemConexao: 'Perdido' sem evidência histórica (nunca conectou) continua dentro do card", () => {
  assert.equal(isEmpresaSemConexao([{ status: "Perdido" }], false), true);
});

// --- resolvers (empresa -> ids, mesma população do contador) ---------------

const CONTATOS_POR_EMPRESA_ESTADO_ATUAL: Record<string, { status: string }[]> = {
  "e-nutricao": [{ status: "Em nutrição" }],
  "e-agendamento": [{ status: "Em agendamento" }],
  "e-agendado": [{ status: "Agendado" }],
  "e-nao-conectado": [{ status: "Não conectado" }],
  "e-multi-com-nutricao": [{ status: "Não conectado" }, { status: "Em nutrição" }],
};

test("resolverIdsEmpresasSemAbordagemAtual: só devolve empresas sem NENHUM contato atual em 'Em nutrição', empresa contada uma única vez", () => {
  const ids = resolverIdsEmpresasSemAbordagemAtual(CONTATOS_POR_EMPRESA_ESTADO_ATUAL);
  assert.deepEqual(new Set(ids), new Set(["e-agendamento", "e-agendado", "e-nao-conectado"]));
  assert.equal(ids.filter((id) => id === "e-agendamento").length, 1);
});

test("resolverIdsEmpresasSemAgendamentoAtual: 'Agendado' não é confundido com 'Em agendamento' — a empresa 'e-agendado' entra no card", () => {
  const ids = resolverIdsEmpresasSemAgendamentoAtual(CONTATOS_POR_EMPRESA_ESTADO_ATUAL);
  assert.ok(ids.includes("e-agendado"));
  assert.ok(!ids.includes("e-agendamento"));
});

test("resolverIdsEmpresasSemConexao: combina estado atual + evidência histórica por empresa, empresas diferentes não se contaminam", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-conectada-hoje": [{ status: "Conectado" }],
    "e-perdida-com-evidencia": [{ status: "Perdido" }],
    "e-perdida-sem-evidencia": [{ status: "Perdido" }],
    "e-nunca-conectou": [{ status: "Não conectado" }],
  };
  const idsComEvidencia = new Set(["e-perdida-com-evidencia"]);
  const ids = resolverIdsEmpresasSemConexao(contatosPorEmpresa, idsComEvidencia);
  assert.deepEqual(new Set(ids), new Set(["e-perdida-sem-evidencia", "e-nunca-conectou"]));
});

test("resolverIdsEmpresasSemAbordagemAtual/SemAgendamentoAtual/SemConexao: empresa sem NENHUM contato nunca entra (população-base preservada da implementação anterior — RPC exigia total_contatos > 0) — a função só itera as chaves de contatosPorEmpresa, que por construção nunca inclui empresa sem contato", () => {
  const contatosPorEmpresa: Record<string, { status: string }[]> = {
    "e-com-contato": [{ status: "Não conectado" }],
  };
  assert.ok(!resolverIdsEmpresasSemAbordagemAtual(contatosPorEmpresa).includes("e-sem-contato"));
  assert.ok(!resolverIdsEmpresasSemAgendamentoAtual(contatosPorEmpresa).includes("e-sem-contato"));
  assert.ok(
    !resolverIdsEmpresasSemConexao(contatosPorEmpresa, new Set()).includes("e-sem-contato"),
  );
});

test("resolverIdsEmpresasSemAbordagemAtual/SemAgendamentoAtual/SemConexao: mapa vazio nunca lança, devolve lista vazia", () => {
  assert.deepEqual(resolverIdsEmpresasSemAbordagemAtual({}), []);
  assert.deepEqual(resolverIdsEmpresasSemAgendamentoAtual({}), []);
  assert.deepEqual(resolverIdsEmpresasSemConexao({}, new Set()), []);
});

// ---------------------------------------------------------------------------
// CONECTADO / NÃO ACEITOU / agrupamento da página da Empresa / justificativa de
// perda — testes mínimos exigidos pela tarefa de reorganização dos grupos de
// contato da Empresa e cadência.
// ---------------------------------------------------------------------------

test("'Conectado' faz parte da régua oficial de status; 'Não aceitou' foi removido (2026-08-07)", () => {
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Conectado"));
  assert.ok(!(STATUS_CONTATO as readonly string[]).includes("Não aceitou"));
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Conectado"));
  assert.ok(!(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes("Não aceitou"));
  assert.equal(normalizarStatusAbordagem("Não aceitou"), "Convite enviado");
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

test("(11) e (12): status LEGADOS de 'conversa ativa' antiga não entram mais em 'emAgendamento' (restringido em 2026-08-20) — caem em abordadosAtivos; status encerrados nunca entram em nenhum dos dois", () => {
  const grupos = agruparContatosEmpresa([
    { status: "Reunião agendada" },
    { status: "Respondeu" },
    { status: "Oportunidade criada" },
    { status: "Perdido" },
    { status: "Sem interesse" },
    { status: "Cliente" },
  ]);
  assert.equal(grupos.emAgendamento.length, 0, "nenhum destes é o literal exato 'Em agendamento'");
  assert.equal(
    grupos.abordadosAtivos.length,
    3,
    "os 3 legados de comunicação em andamento caem aqui agora",
  );
  assert.equal(
    grupos.abordadosEncerrados.length,
    3,
    "Perdido/Sem interesse/Cliente continuam encerrados",
  );
});

test("'Em agendamento' (literal exato) é o único status que entra em emAgendamento", () => {
  const grupos = agruparContatosEmpresa([
    { status: "Em agendamento" },
    { status: "Agendado" },
    { status: "Em proposta" },
  ]);
  assert.equal(grupos.emAgendamento.length, 1);
  assert.equal(grupos.emAgendamento[0].status, "Em agendamento");
  assert.equal(
    grupos.abordadosAtivos.length,
    2,
    "'Agendado'/'Em proposta' saíram de emAgendamento e caem aqui",
  );
});

test("agruparContatosEmpresa: partição completa e sem sobreposição para todos os status oficiais", () => {
  const contatos = STATUS_ABORDAGEM_OFICIAIS.map((status) => ({ status }));
  const grupos = agruparContatosEmpresa(contatos);
  const total =
    grupos.naoAbordados.length +
    grupos.conectados.length +
    grupos.abordadosAtivos.length +
    grupos.abordadosEncerrados.length +
    grupos.emAgendamento.length;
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
  for (const antigo of [
    "Sem fit",
    "Fora do perfil",
    "Sem sinergia",
    "Sem interesse",
    "Não tem interesse",
    "Não demonstrou interesse",
  ]) {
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

test("(13) MOTIVOS_PERDA contém exatamente os 11 motivos oficiais pedidos (inclui 'retornar_depois', 2026-08-08)", () => {
  assert.deepEqual(
    [...MOTIVOS_PERDA],
    [
      "sem_fit",
      "sem_interesse",
      "sem_resposta",
      "concorrente",
      "orcamento_cancelado",
      "projeto_suspenso",
      "saiu_da_empresa",
      "nao_e_decisor",
      "solucao_interna",
      "retornar_depois",
      "outro",
    ],
  );
});

test("(13) STATUS_ENCERRADO reconhece 'Perdido' e, defensivamente, os valores legados 'Sem interesse'/'Sem fit' até o backfill rodar", () => {
  assert.ok(isEncerrado("Perdido"));
  assert.ok(isEncerrado("Sem interesse"));
  assert.ok(isEncerrado("Sem fit"));
  assert.ok(!isEncerrado("Em conversa"));
});

// ---------------------------------------------------------------------------
// EMPRESAS NÃO MAPEADAS — isEmpresaNaoMapeada, única sobrevivente do antigo
// bloco "Novos cards/filtros do Dashboard" (os cenários de abordagem em
// andamento/conversa ativa/sem abordagem testavam as funções removidas em
// 2026-09-12 — ver nota acima).
// ---------------------------------------------------------------------------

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

test("(13) agruparContatosEmpresa (página da Empresa): abordadosAtivos/emAgendamento batem exatamente com os predicados de contato usados internamente (isContatoComunicacaoEmAndamento/isConversaAtiva/isEmAgendamento)", () => {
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

  // "abordadosAtivos" (exceto emAgendamento/Conectado/Perdido, tratados antes
  // no loop) é isContatoComunicacaoEmAndamento OU isConversaAtiva — a segunda
  // metade cobre os literais legados de conversaAtiva (Respondeu/Em conversa/
  // Reunião agendada/Oportunidade criada/etc.) que isContatoComunicacaoEmAndamento
  // sempre excluiu de propósito (ver comentário em agruparContatosEmpresa,
  // 2026-08-20). Sem o OR, esses literais cairiam incorretamente em
  // abordadosEncerrados.
  const viaGrupo = new Set(grupos.abordadosAtivos.map((c) => c.status));
  const viaPredicado = new Set(
    contatosDaEmpresa
      .filter((c) => isContatoComunicacaoEmAndamento(c.status) || isConversaAtiva(c.status))
      .map((c) => c.status),
  );
  assert.deepEqual(viaGrupo, viaPredicado);

  // Idem para emAgendamento vs. isEmAgendamento (grupo restringido em 2026-08-20 —
  // NUNCA mais isConversaAtiva aqui, que continua sendo a régua AMPLA de um
  // indicador diferente, sem relação com este grupo).
  const agendamentoViaGrupo = new Set(grupos.emAgendamento.map((c) => c.status));
  const agendamentoViaPredicado = new Set(
    contatosDaEmpresa.filter((c) => isEmAgendamento(c.status)).map((c) => c.status),
  );
  assert.deepEqual(agendamentoViaGrupo, agendamentoViaPredicado);
});

test("(8) VIEWS_EMPRESA_COM_AGREGACAO só contém 'sem-contatos' — nenhum card do Dashboard aponta mais para uma view agregada removida", () => {
  // "Empresas sem abordagem"/"sem conexão"/"sem agendamento" (src/routes/index.tsx)
  // pararam de passar `search={{view: ...}}` nesta mudança (2026-09-12): o
  // número do card continua vindo da RPC dashboard_kpis_agregados, só o
  // destino do clique deixou de apontar para uma view que não existe mais.
  assert.deepEqual(VIEWS_EMPRESA_COM_AGREGACAO, new Set(["sem-contatos"]));
});

// ---------------------------------------------------------------------------
// statusComercialEmpresa — coluna "Status" da listagem de Empresas (renomeada
// visualmente de "Situação" em 2026-09-16 — mesma implementação) e badge
// da página individual (substitui `classificarSituacaoEmpresa`, removida no
// fechamento da taxonomia canônica de 2026-09-04: "EM CONVERSA"/"EM
// ABORDAGEM"/"SEM ABORDAGEM" era um vocabulário PRÓPRIO que podia divergir do
// texto exato do status canônico exibido ao lado — ver princípio fundamental
// no topo da tarefa: "não podem existir duas taxonomias comerciais
// concorrentes"). Devolve o PRÓPRIO status oficial (normalizado) do contato
// mais avançado na cadência linear (mesma ordem de ORDEM_ETAPAS_ABORDAGEM/
// rankEtapa do funil, indicadores.ts) — nunca uma palavra nova inventada.
// ---------------------------------------------------------------------------

test("(21) empresa sem contatos -> sem_contatos", () => {
  assert.equal(statusComercialEmpresa([]), "sem_contatos");
});

test("(22) empresa com contatos não abordados -> status literal mais avançado entre eles (nunca uma palavra nova)", () => {
  // "Não abordado" normaliza para "Não conectado" (rank 0); "Convite
  // enviado" é rank 1 — o mais avançado vence, aparece literalmente.
  assert.equal(
    statusComercialEmpresa([{ status: "Não abordado" }, { status: "Convite enviado" }]),
    "Convite enviado",
  );
});

test("(23) empresa com 1 contato 'em abordagem' -> literal 'Em nutrição' (nunca 'Em abordagem', palavra que deixou de existir)", () => {
  // "1º MENSAGEM ENVIADA" normaliza para "Em nutrição" (STATUS_ABORDAGEM_ALIASES).
  assert.equal(statusComercialEmpresa([{ status: "1º MENSAGEM ENVIADA" }]), "Em nutrição");
});

test("(24) empresa com vários contatos no mesmo estágio -> mesmo literal (nunca duplicado/alterado por repetição)", () => {
  const situacao = statusComercialEmpresa([
    { status: "1º MENSAGEM ENVIADA" },
    { status: "2º MENSAGEM ENVIADA" },
  ]);
  assert.equal(situacao, "Em nutrição");
});

test("(25) empresa com 1 contato mais avançado -> literal do status oficial correspondente (nunca 'Em conversa', palavra que deixou de existir)", () => {
  // "Reunião agendada" normaliza para "Agendado" (STATUS_ABORDAGEM_ALIASES).
  assert.equal(statusComercialEmpresa([{ status: "Reunião agendada" }]), "Agendado");
});

test("(26) empresa com vários contatos -> vence o de rank mais alto na cadência linear", () => {
  // "Respondeu"/"Em conversa" são ambíguos (sem alias unívoco) -> caem no
  // fallback "Não conectado" (rank 0); "Oportunidade criada" normaliza para
  // "Em proposta" (rank 6) -> vence.
  const situacao = statusComercialEmpresa([
    { status: "Respondeu" },
    { status: "Em conversa" },
    { status: "Oportunidade criada" },
  ]);
  assert.equal(situacao, "Em proposta");
});

test("(27) rank mais alto sempre vence, independente da ordem no array", () => {
  const situacao = statusComercialEmpresa([
    { status: "1º MENSAGEM ENVIADA" }, // "Em nutrição", rank 3
    { status: "Respondeu" }, // fallback "Não conectado", rank 0
  ]);
  assert.equal(situacao, "Em nutrição");
});

test("(28) empresa só com contatos perdidos -> 'Perdido' literal (nunca 'Sem abordagem' — perder pressupõe abordagem prévia)", () => {
  // "Sem interesse" normaliza para "Perdido" (STATUS_ABORDAGEM_ALIASES).
  assert.equal(
    statusComercialEmpresa([{ status: "Perdido" }, { status: "Sem interesse" }]),
    "Perdido",
  );
});

test("(29) 1 contato ativo mais avançado nunca fica escondido por outro contato perdido isolado", () => {
  const situacao = statusComercialEmpresa([{ status: "Perdido" }, { status: "Em agendamento" }]);
  assert.equal(situacao, "Em agendamento");
});

test("(30) régua de prioridade é exatamente STATUS_ABORDAGEM_OFICIAIS sem 'Perdido' (mesma fonte de ORDEM_ETAPAS_ABORDAGEM do funil) — varredura completa, par a par", () => {
  const ordem = STATUS_ABORDAGEM_OFICIAIS.filter((s) => s !== "Perdido");
  for (let i = 0; i < ordem.length; i++) {
    for (let j = 0; j < ordem.length; j++) {
      const situacao = statusComercialEmpresa([{ status: ordem[i] }, { status: ordem[j] }]);
      const esperado = i >= j ? ordem[i] : ordem[j];
      assert.equal(
        situacao,
        esperado,
        `[${ordem[i]}, ${ordem[j]}] deveria resolver para "${esperado}"`,
      );
    }
  }
});

test("(31) só devolve um dos 9 status oficiais ou 'sem_contatos' — nunca uma palavra fora da régua canônica", () => {
  const amostras = [
    [],
    [{ status: "Não abordado" }],
    [{ status: "1º MENSAGEM ENVIADA" }],
    [{ status: "Respondeu" }],
    [{ status: "Perdido" }],
  ];
  const valores = [...STATUS_ABORDAGEM_OFICIAIS, "sem_contatos"];
  for (const contatos of amostras) {
    const situacao = statusComercialEmpresa(contatos);
    assert.ok(valores.includes(situacao as never), `"${situacao}" não é um valor canônico`);
  }
});

// ---------------------------------------------------------------------------
// PARIDADE CARD ↔ LINK (revisão de 2026-08-05)
//
// Defeito real corrigido: o card "Ainda não abordados" passou a contar por
// isContatoAindaNaoAbordado (que inclui 1º MENSAGEM e Apresentação enviada), mas
// o link continuava filtrando a lista antiga de 4 status. O número dizia uma
// coisa e o clique abria outra.
//
// Atualizado em 2026-08-20: desde que "Perdido" passou a contar sempre como
// já abordado (isContatoJaAbordado/isContatoAindaNaoAbordado), essas duas
// constantes DEIXARAM de ser o mesmo conjunto por design — ver comentário em
// situacao.ts acima de STATUS_JA_ABORDADO/STATUS_AINDA_NAO_ABORDADO.
// STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA continua sendo o complemento estrito
// de isComunicacaoAtivaEnviada (usado por outros consumidores que não devem
// tratar "Perdido" como abordagem); STATUS_AINDA_NAO_ABORDADO é a régua nova
// que casa com isContatoAindaNaoAbordado — usada pelos links da página da
// Empresa.
// ---------------------------------------------------------------------------

test("STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA é exatamente o complemento de isComunicacaoAtivaEnviada", () => {
  const porPredicado = STATUS_ABORDAGEM_OFICIAIS.filter((s) => !isComunicacaoAtivaEnviada(s));
  assert.deepEqual([...STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA], [...porPredicado]);
});

test("STATUS_AINDA_NAO_ABORDADO é exatamente o conjunto de isContatoAindaNaoAbordado (inclui 'Perdido' fora, ao contrário de STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA)", () => {
  const porPredicado = STATUS_ABORDAGEM_OFICIAIS.filter((s) =>
    isContatoAindaNaoAbordado({ status: s }),
  );
  assert.deepEqual([...STATUS_AINDA_NAO_ABORDADO], [...porPredicado]);
  assert.ok(!porPredicado.includes("Perdido"));
});

test("isContatoAbordadoEncerrado: 'Perdido' é sempre encerrado, 'Em agendamento'/'Conectado' nunca são, e legado 'Respondeu' (conversaAtiva) não conta como encerrado", () => {
  assert.equal(isContatoAbordadoEncerrado("Perdido"), true);
  assert.equal(isContatoAbordadoEncerrado("Em agendamento"), false);
  assert.equal(isContatoAbordadoEncerrado("Conectado"), false);
  assert.equal(isContatoAbordadoEncerrado("Respondeu"), false);
  assert.equal(isContatoAbordadoEncerrado("Não conectado"), false);
});

test("STATUS_ABORDADO_ENCERRADO (link do card 'Encerrados') é exatamente o conjunto de isContatoAbordadoEncerrado — mesma régua usada em agruparContatosEmpresa.abordadosEncerrados", () => {
  const porPredicado = STATUS_ABORDAGEM_OFICIAIS.filter((s) => isContatoAbordadoEncerrado(s));
  assert.deepEqual([...STATUS_ABORDADO_ENCERRADO], [...porPredicado]);
  assert.ok(STATUS_ABORDADO_ENCERRADO.includes("Perdido"));
});

test("STATUS_SEM_ABORDAGEM_COMERCIAL é exatamente o conjunto de isSemAbordagemComercial (mais estreito — exige conectado)", () => {
  const porPredicado = STATUS_ABORDAGEM_OFICIAIS.filter((s) => isSemAbordagemComercial(s));
  assert.deepEqual([...STATUS_SEM_ABORDAGEM_COMERCIAL], [...porPredicado]);
  // Mais estreito que STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA: não convidado
  // conta como "sem comunicação" mas não como "sem abordagem comercial".
  assert.ok(!(STATUS_SEM_ABORDAGEM_COMERCIAL as readonly string[]).includes("Não conectado"));
  assert.ok((STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes("Não conectado"));
});

test("STATUS_COMUNICACAO_ATIVA_ENVIADA e STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA particionam os status OFICIAIS (sem sobra nem sobreposição) — a primeira ainda tolera 12 legados fora da régua oficial", () => {
  for (const s of STATUS_ABORDAGEM_OFICIAIS) {
    const emComunicacao = (STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(s);
    const emSemComunicacao = (STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(
      s,
    );
    assert.notEqual(
      emComunicacao,
      emSemComunicacao,
      `"${s}" deveria estar em exatamente uma das duas listas`,
    );
  }
  // 12 legados não são status oficiais, mas continuam em
  // STATUS_COMUNICACAO_ATIVA_ENVIADA (dado real ainda existe ou pode existir):
  // "Apresentação enviada" (removida como opção nova em 2026-08-11),
  // "Abordado"/"1º/2º MENSAGEM ENVIADA" e, desde a remoção de status obsoletos
  // de 2026-08-07, "E-mail enviado", "Follow-up necessário", "Respondeu", "Em
  // conversa", "Reunião agendada", "Reunião realizada", "Oportunidade
  // criada", "Cliente".
  assert.equal(
    STATUS_COMUNICACAO_ATIVA_ENVIADA.length,
    STATUS_ABORDAGEM_OFICIAIS.length - STATUS_SEM_COMUNICACAO_ATIVA_ENVIADA.length + 12,
  );
});

test("isContatoComunicacaoEmAndamento mede COMUNICAÇÃO em andamento (ainda não é conversa nem encerramento) — inclui o legado", () => {
  assert.equal(isContatoComunicacaoEmAndamento("1º MENSAGEM ENVIADA"), true);
  assert.equal(isContatoComunicacaoEmAndamento("2º MENSAGEM ENVIADA"), true);
  assert.equal(isContatoComunicacaoEmAndamento("Abordado"), true);
  assert.equal(isContatoComunicacaoEmAndamento("Conectado"), false);
  assert.equal(isContatoComunicacaoEmAndamento("Convite enviado"), false);
});

// contarContatosPorStatusOficial (Pipeline → Leads, 2026-08-27) foi removida
// na auditoria de métricas de 2026-09-02 — implementação DUPLICADA, nunca
// consumida em produção (nem por /leads, que sempre contou cada coluna via
// `count:"exact",head:true` server-side), da mesma régua já implementada e
// já em uso real como `contarContatosPorStatusAtual` (indicadores.ts). Essa
// cobertura de teste (>1000 registros, percentual, invariante de
// mover-1-contato) foi portada para indicadores.test.ts junto com a função
// que continua viva — ver comentário em situacao.ts no lugar desta seção.
