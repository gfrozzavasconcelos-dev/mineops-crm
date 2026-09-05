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
  isEmpresaEmConversaAtiva,
  isEmpresaSemAbordagem,
  isEmpresaComConexao,
  isEmpresaSemConexao,
  isEmpresaComAgendamento,
  isEmpresaSemAgendamento,
  isEmpresaComAbordagemEmAndamento,
  isEmpresaSemContatos,
  isEmpresaSemConversaAtiva,
  isEmpresaNaoMapeada,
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
  assert.equal(isEmpresaEmConversaAtiva([{ status: "Em conversa" }]), true);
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
// ---------------------------------------------------------------------------

test("/empresas?view=sem-abordagem|nao-mapeadas|sem-conversa-ativa usam os mesmos critérios do Dashboard", () => {
  const semContatos: { status: string }[] = [];
  const comApenasNaoAbordado = [{ status: "Não abordado" }];
  const comConversaAtiva = [{ status: "Em conversa" }];

  assert.equal(isEmpresaSemContatos(semContatos), true);
  assert.equal(isEmpresaSemAbordagem(comApenasNaoAbordado), true);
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
// "Empresas sem conexão" (card do Dashboard) — reusa isContatoConectadoOuAbordado
// (universo de "conectados", Seção 5), nunca o literal status === "Conectado".
// ---------------------------------------------------------------------------

test("empresa sem nenhum contato NUNCA entra em 'com conexão' nem 'sem conexão' (vacuamente fora das duas, como em isEmpresaSemAbordagem/isEmpresaSemConversaAtiva)", () => {
  assert.equal(isEmpresaComConexao([]), false);
  assert.equal(isEmpresaSemConexao([]), false);
});

test("empresa com todos os contatos não conectados conta como 'sem conexão'", () => {
  const contatos = [{ status: "Não abordado" }, { status: "Convite enviado" }];
  assert.equal(isEmpresaComConexao(contatos), false);
  assert.equal(isEmpresaSemConexao(contatos), true);
});

test("empresa com pelo menos um contato no status literal 'Conectado' conta como 'com conexão', mesmo sem nenhuma comunicação ativa enviada ainda", () => {
  const contatos = [{ status: "Conectado" }];
  assert.equal(isEmpresaComConexao(contatos), true);
  assert.equal(isEmpresaSemConexao(contatos), false);
  // E, ao mesmo tempo, é "sem abordagem" — as duas métricas são independentes:
  // conectado não implica abordado.
  assert.equal(isEmpresaSemAbordagem(contatos), true);
});

test("contato que avançou de 'Conectado' para um status posterior (ex.: '1º MENSAGEM ENVIADA') continua contando como conectado — não presume literal 'Conectado'", () => {
  const contatos = [{ status: "1º MENSAGEM ENVIADA" }];
  assert.equal(isContatoConectadoOuAbordado("1º MENSAGEM ENVIADA"), true);
  assert.equal(isEmpresaComConexao(contatos), true);
  assert.equal(isEmpresaSemConexao(contatos), false);
});

test("empresa com múltiplos contatos em status diferentes conta 'com conexão' se pelo menos um estiver conectado (some(), não soma ocorrências)", () => {
  const contatos = [
    { status: "Não abordado" },
    { status: "Convite enviado" },
    { status: "Conectado" },
  ];
  assert.equal(isEmpresaComConexao(contatos), true);
  assert.equal(isEmpresaSemConexao(contatos), false);
});

test("DOCUMENTADO: contato 'Perdido' conta como não conectado (limitação já existente e deliberada de isContatoConectadoOuAbordado — 'Perdido' é alcançável de qualquer etapa, inclusive sem nunca ter conectado)", () => {
  const contatos = [{ status: "Perdido" }];
  assert.equal(isContatoConectadoOuAbordado("Perdido"), false);
  assert.equal(isEmpresaSemConexao(contatos), true);
});

// ---------------------------------------------------------------------------
// isEmpresaComAgendamento/isEmpresaSemAgendamento — card "Empresas sem
// agendamento" (Dashboard, 2026-08-22). Mesmo padrão de
// isEmpresaComConexao/isEmpresaSemConexao: empresa sem NENHUM contato fica
// vacuamente fora das duas (nunca "sem agendamento" só por não ter contato).
// ---------------------------------------------------------------------------

test("empresa sem nenhum contato NUNCA entra em 'com agendamento' nem 'sem agendamento' (vacuamente fora das duas)", () => {
  assert.equal(isEmpresaComAgendamento([]), false);
  assert.equal(isEmpresaSemAgendamento([]), false);
});

test("empresa com contatos mas nenhum em 'Em agendamento' conta como SEM agendamento", () => {
  const contatos = [{ status: "Conectado" }, { status: "Em nutrição" }];
  assert.equal(isEmpresaComAgendamento(contatos), false);
  assert.equal(isEmpresaSemAgendamento(contatos), true);
});

test("empresa com pelo menos um contato literalmente 'Em agendamento' conta como COM agendamento, mesmo com outros contatos em status diferentes", () => {
  const contatos = [{ status: "Não conectado" }, { status: "Em agendamento" }];
  assert.equal(isEmpresaComAgendamento(contatos), true);
  assert.equal(isEmpresaSemAgendamento(contatos), false);
});

test("régua ESTRITA (isEmAgendamento) — 'Agendado'/'Em proposta' NÃO contam como agendamento para este card (restrição de 2026-08-20, mesma régua do card 'Em agendamento' de contato)", () => {
  assert.equal(isEmpresaComAgendamento([{ status: "Agendado" }]), false);
  assert.equal(isEmpresaSemAgendamento([{ status: "Agendado" }]), true);
  assert.equal(isEmpresaComAgendamento([{ status: "Em proposta" }]), false);
  assert.equal(isEmpresaSemAgendamento([{ status: "Em proposta" }]), true);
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

test("resolverIdsPorViewAgregada('sem-abordagem'): só empresas COM contatos mapeados e SEM nenhuma evidência de comunicação ativa (binário canônico, reestruturação de status/abordagem/cadência) — 'Convite enviado' isolado não caracteriza abordagem", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-abordagem",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(
    new Set(ids),
    new Set(["emp-sem-abordagem", "emp-abordagem-iniciada", "emp-encerrada"]),
  );
  // "1º MENSAGEM ENVIADA" (legado, interpretado como "Abordado") É evidência —
  // a empresa sai de 'sem-abordagem' com um único contato assim.
  assert.ok(!ids?.includes("emp-mensagem-enviada"));
  // "Em conversa"/"Respondeu" também são evidência de comunicação (binário
  // canônico não distingue "em andamento" de "em conversa" — ambos contam).
  assert.ok(!ids?.includes("emp-em-conversa"));
  assert.ok(!ids?.includes("emp-respondeu"));
  // Empresa SEM NENHUM contato cadastrado NUNCA entra (Seção 12 da
  // reestruturação) — diferente da régua antiga (isEmpresaSemAbordagemEmAndamento),
  // que era vacuamente verdadeira para lista vazia.
  assert.ok(!ids?.includes("emp-sem-contatos-a"));
  assert.ok(!ids?.includes("emp-sem-contatos-b"));
});

test("'sem-abordagem' (binário canônico) e 'abordagem-em-andamento'/'conversa-ativa' (régua ternária antiga, ainda usada pela coluna Situação) NÃO são mais um particionamento exato — são indicadores independentes com semânticas diferentes", () => {
  // Documentado de propósito: antes da reestruturação, sem-abordagem era o
  // complemento exato de (abordagem-em-andamento ∪ conversa-ativa). Isso
  // deixou de valer porque 'sem-abordagem' agora usa o binário canônico
  // (isComunicacaoAtivaEnviada, que inclui "Em conversa"/"Respondeu" como
  // evidência) e exige `length > 0` — as duas empresas sem contato cadastrado
  // saem de 'sem-abordagem' mas não entram em nenhuma das outras duas.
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
  assert.ok(
    semAbordagem.length + emAndamento.length + emConversa.length < TODOS_IDS_FIXTURE.length,
    "as duas empresas sem contato ficam de fora das três — não há mais soma = total",
  );
  assert.equal(semAbordagem.filter((id) => emAndamento.includes(id)).length, 0);
  assert.equal(semAbordagem.filter((id) => emConversa.includes(id)).length, 0);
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

test("resolverIdsPorViewAgregada('sem-conexao'): empresas com contatos mapeados, mas nenhum conectado (isContatoConectadoOuAbordado) — nunca o literal status 'Conectado'", () => {
  const ids = resolverIdsPorViewAgregada(
    "sem-conexao",
    CONTATOS_POR_EMPRESA_FIXTURE,
    TODOS_IDS_FIXTURE,
  );
  assert.deepEqual(
    new Set(ids),
    new Set(["emp-sem-abordagem", "emp-abordagem-iniciada", "emp-encerrada"]),
  );
  // "Em conversa"/"Respondeu"/"1º MENSAGEM ENVIADA" já implicam conexão prévia
  // (status igual ou posterior a "Abordado") — saem de 'sem-conexao'.
  assert.ok(!ids?.includes("emp-em-conversa"));
  assert.ok(!ids?.includes("emp-respondeu"));
  assert.ok(!ids?.includes("emp-mensagem-enviada"));
  // Empresa sem nenhum contato cadastrado nunca entra (mesma correção de
  // vacuidade já aplicada a 'sem-abordagem').
  assert.ok(!ids?.includes("emp-sem-contatos-a"));
  assert.ok(!ids?.includes("emp-sem-contatos-b"));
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

// ---------------------------------------------------------------------------
// "Sem abordagem" (Seção 12 da reestruturação de status/abordagem/cadência) —
// binário canônico: empresa COM contatos mapeados e SEM nenhuma evidência de
// comunicação ativa (isComunicacaoAtivaEnviada), nunca uma régua própria de
// empresa. Substitui "Sem abordagem em andamento"/isEmpresaSemAbordagemEmAndamento
// (removida) para este indicador — a coluna "Situação" da listagem de
// Empresas (classificarSituacaoEmpresa, testada separadamente acima) preserva
// sua régua ternária antiga, sem alteração.
// ---------------------------------------------------------------------------

test("(37) empresa com contatos mapeados e QUALQUER um deles abordado NÃO entra em SEM ABORDAGEM — basta um único contato", () => {
  const contatosDaEmpresa = [{ status: "Não abordado" }, { status: "Abordado" }];
  assert.equal(isEmpresaSemAbordagem(contatosDaEmpresa), false);
});

test("legado '1º/2º MENSAGEM ENVIADA' também tira a empresa de SEM ABORDAGEM (interpretado como Abordado)", () => {
  assert.equal(isEmpresaSemAbordagem([{ status: "1º MENSAGEM ENVIADA" }]), false);
  assert.equal(isEmpresaSemAbordagem([{ status: "2º MENSAGEM ENVIADA" }]), false);
});

test("(37) empresa com contatos e ZERO abordados entra em SEM ABORDAGEM (inclui Convite enviado/Conectado/Não aceitou)", () => {
  assert.equal(isEmpresaSemAbordagem([{ status: "Não abordado" }]), true);
  assert.equal(isEmpresaSemAbordagem([{ status: "Convite enviado" }]), true);
  assert.equal(isEmpresaSemAbordagem([{ status: "Conectado" }]), true);
  assert.equal(isEmpresaSemAbordagem([{ status: "Não aceitou" }]), true);
});

test("(39) empresa SEM NENHUM contato mapeado NUNCA entra em SEM ABORDAGEM (diferente da régua antiga, vacuamente verdadeira)", () => {
  assert.equal(isEmpresaSemAbordagem([]), false);
});

test("(41) convite enviado isolado NÃO torna a empresa abordada — continua em SEM ABORDAGEM", () => {
  assert.equal(
    isEmpresaSemAbordagem([{ status: "Convite enviado" }, { status: "Não abordado" }]),
    true,
  );
});

test("empresa com um contato 'Perdido' NUNCA entra em SEM ABORDAGEM — regra geral do CRM (2026-08-20, a pedido explícito do usuário): perder pressupõe abordagem prévia, mesmo sem uma mensagem especificamente registrada", () => {
  assert.equal(isEmpresaSemAbordagem([{ status: "Sem interesse" }, { status: "Perdido" }]), false);
  assert.equal(isEmpresaSemAbordagem([{ status: "Perdido" }]), false);
});

test("empresa só com 'Sem interesse' (sem NENHUM 'Perdido' e sem evidência de comunicação) continua em SEM ABORDAGEM — 'Sem interesse' isolado não é 'Perdido' nem prova comunicação por si só", () => {
  assert.equal(isEmpresaSemAbordagem([{ status: "Sem interesse" }]), true);
});

test("'Em conversa'/'Respondeu' TAMBÉM são evidência de comunicação — tiram a empresa de SEM ABORDAGEM (binário canônico não distingue 'em andamento' de 'em conversa')", () => {
  assert.equal(isEmpresaSemAbordagem([{ status: "Em conversa" }]), false);
  assert.equal(isEmpresaSemAbordagem([{ status: "Respondeu" }]), false);
  assert.equal(isEmpresaSemAbordagem([{ status: "Reunião agendada" }]), false);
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
  // NUNCA mais isEmpresaEmConversaAtiva/isConversaAtiva aqui, que continuam
  // sendo a régua AMPLA de um indicador diferente, sem relação com este grupo).
  const agendamentoViaGrupo = new Set(grupos.emAgendamento.map((c) => c.status));
  const agendamentoViaPredicado = new Set(
    contatosDaEmpresa.filter((c) => isEmAgendamento(c.status)).map((c) => c.status),
  );
  assert.deepEqual(agendamentoViaGrupo, agendamentoViaPredicado);

  // E a empresa como um todo bate com o booleano agregado usado no Dashboard.
  assert.equal(
    isEmpresaComAbordagemEmAndamento(contatosDaEmpresa),
    grupos.abordadosAtivos.length > 0,
  );
});

test("(8) as views abertas pelos cards do Dashboard existem na régua agregada de Empresas (VIEWS_EMPRESA_COM_AGREGACAO) — nenhum link morto", () => {
  // Cards atuais da seção "Empresas" do Dashboard que dependem de agregação de
  // contatos (ver src/routes/index.tsx) — "Empresas não mapeadas" fica de fora
  // de propósito: usa view="nao-mapeadas", que filtra direto por
  // `empresas.mapeada` e não passa por VIEWS_EMPRESA_COM_AGREGACAO.
  for (const view of ["sem-abordagem", "sem-conexao"]) {
    assert.ok(
      VIEWS_EMPRESA_COM_AGREGACAO.has(view),
      `"${view}" deveria estar em VIEWS_EMPRESA_COM_AGREGACAO`,
    );
  }
});

// ---------------------------------------------------------------------------
// statusComercialEmpresa — coluna "Situação" da listagem de Empresas e badge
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
  const situacao = statusComercialEmpresa([
    { status: "Perdido" },
    { status: "Em agendamento" },
  ]);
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
