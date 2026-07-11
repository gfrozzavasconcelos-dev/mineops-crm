// ---------------------------------------------------------------------------
// Testes do status "Em conversa" e da revisão de status de abordagem (renomeação
// de "Mensagem enviada"/"Segunda mensagem enviada" e regra central
// isContatoEmConversa — considera SOMENTE status de resposta/conversa explícita
// do próprio contato ("Em conversa", "Respondeu"), nunca vínculo a
// negócio/oportunidade nem estágios comerciais avançados sem resposta explícita.
// Esta é a reversão de uma versão anterior que incluía indevidamente esses casos.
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
  STATUS_INDICA_RESPOSTA_EXPLICITA,
  normalizarStatusAbordagem,
  isConversaAtiva,
  isContatoEmConversaAtiva,
  isContatoEmConversa,
  isEmpresaEmConversaAtiva,
  isEmpresaSemAbordagem,
  isEmpresaSemContatos,
  isEmpresaSemConversaAtiva,
} from "./situacao";

test("'Em conversa' está na régua oficial de status (STATUS_ABORDAGEM_OFICIAIS e STATUS_CONTATO)", () => {
  assert.ok(STATUS_ABORDAGEM_OFICIAIS.includes("Em conversa"));
  assert.ok((STATUS_CONTATO as readonly string[]).includes("Em conversa"));
});

test("não existe grafia alternativa de 'Em conversa' na régua oficial", () => {
  const variantesProibidas = ["Em Conversa", "EM CONVERSA", "Em conversa ativa", "em conversa"];
  for (const variante of variantesProibidas) {
    assert.ok(!STATUS_ABORDAGEM_OFICIAIS.includes(variante as never), `"${variante}" não deveria estar na régua oficial`);
    assert.ok(!(STATUS_CONTATO as readonly string[]).includes(variante), `"${variante}" não deveria estar em STATUS_CONTATO`);
  }
});

test("'Em conversa' aparece exatamente uma vez em cada lista oficial", () => {
  const ocorrenciasAbordagem = STATUS_ABORDAGEM_OFICIAIS.filter((s) => s === "Em conversa").length;
  const ocorrenciasContato = (STATUS_CONTATO as readonly string[]).filter((s) => s === "Em conversa").length;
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
  const contatos = [{ status: "Respondeu" }, { status: "Em conversa" }, { status: "Convite enviado" }, { status: "Não abordado" }];
  const doCard = contatos.filter((c) => isConversaAtiva(c.status)).length;
  const daPaginaDedicada = contatos.filter((c) => (STATUS_CONVERSA_ATIVA as readonly string[]).includes(c.status)).length;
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
// Regra central isContatoEmConversa() — TESTES DA REVERSÃO da regra "Em conversa".
// Regra final: SOMENTE "Em conversa" e "Respondeu" (STATUS_INDICA_RESPOSTA_EXPLICITA)
// contam, nunca vínculo a negócio/oportunidade nem estágio comercial avançado sem
// resposta explícita do contato.
// ---------------------------------------------------------------------------

test("1. 'Em conversa' entra em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Em conversa" }), true);
});

test("2. 'Respondeu' entra em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Respondeu" }), true);
});

test("3. 'Proposta enviada' (estágio de negócio) não entra em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Proposta enviada" }), false);
});

test("4. 'Em negociação' (estágio de negócio) não entra em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Em negociação" }), false);
});

test("5. Vínculo com negócio não inclui automaticamente em 'Em conversa' — a função não recebe mais esse parâmetro", () => {
  // isContatoEmConversa agora é de um único argumento — não há como um vínculo a
  // negócio (ativo ou não) influenciar o resultado; só o status do próprio contato importa.
  assert.equal(isContatoEmConversa.length, 1);
  assert.equal(isContatoEmConversa({ status: "Não abordado" }), false);
  assert.equal(isContatoEmConversa({ status: "Convite enviado" }), false);
});

test("6. Vínculo com oportunidade não inclui automaticamente em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Oportunidade criada" }), false);
});

test("7. Status negativo não entra em 'Em conversa'", () => {
  assert.equal(isContatoEmConversa({ status: "Sem interesse" }), false);
  assert.equal(isContatoEmConversa({ status: "Sem fit" }), false);
  assert.equal(isContatoEmConversa({ status: "Perdido" }), false);
});

test("8. Um contato nunca é contado duas vezes — filter() sobre lista única deduplicada por id", () => {
  const contatos = [
    { id: "c1", status: "Respondeu" },
    { id: "c2", status: "Em conversa" },
    { id: "c1", status: "Respondeu" }, // duplicata acidental (mesmo id)
  ];
  const idsUnicos = new Set(contatos.filter((c) => isContatoEmConversa(c)).map((c) => c.id));
  assert.equal(idsUnicos.size, 2); // c1 e c2 — a duplicata de c1 não conta duas vezes
});

test("9. Total do card 'Em conversa ativa' coincide com o total da página dedicada /em-conversa (mesma regra)", () => {
  const contatos = [
    { status: "Em conversa" }, { status: "Respondeu" }, { status: "Proposta enviada" },
    { status: "Em negociação" }, { status: "Reunião agendada" }, { status: "Não abordado" },
    { status: "Sem interesse" },
  ];
  const totalCard = contatos.filter((c) => isContatoEmConversa(c)).length;
  // Página dedicada usa `q.in("status", STATUS_INDICA_RESPOSTA_EXPLICITA)` — mesma régua.
  const totalPagina = contatos.filter((c) => (STATUS_INDICA_RESPOSTA_EXPLICITA as readonly string[]).includes(c.status)).length;
  assert.equal(totalCard, totalPagina);
  assert.equal(totalCard, 2); // só "Em conversa" e "Respondeu"
});

test("Outros estágios comerciais avançados (Reunião realizada, Apresentação enviada, Cliente) também não entram sozinhos", () => {
  assert.equal(isContatoEmConversa({ status: "Reunião realizada" }), false);
  assert.equal(isContatoEmConversa({ status: "Apresentação enviada" }), false);
  assert.equal(isContatoEmConversa({ status: "Cliente" }), false);
});

test("STATUS_INDICA_RESPOSTA_EXPLICITA contém somente 'Em conversa' e 'Respondeu'", () => {
  assert.deepEqual([...STATUS_INDICA_RESPOSTA_EXPLICITA].sort(), ["Em conversa", "Respondeu"].sort());
});

// ---------------------------------------------------------------------------
// Empresas — mesma função central, sem régua divergente.
// ---------------------------------------------------------------------------

test("/empresas-sem-abordagem, /empresas-sem-contatos e /empresas-sem-conversa usam os mesmos critérios do Dashboard", () => {
  const semContatos: { status: string }[] = [];
  const comApenasNaoAbordado = [{ status: "Não abordado" }];
  const comConversaAtiva = [{ status: "Em conversa" }];

  assert.equal(isEmpresaSemContatos(semContatos), true);
  assert.equal(isEmpresaSemAbordagem(comApenasNaoAbordado), true);
  assert.equal(isEmpresaSemConversaAtiva(comApenasNaoAbordado), true);
  assert.equal(isEmpresaSemConversaAtiva(comConversaAtiva), false);
});

test("10. Empresas sem conversa ativa usam a mesma regra central isContatoEmConversa() — vínculo a negócio não conta", () => {
  // Empresa cujo único contato está vinculado a um negócio "Proposta enviada" mas
  // com status próprio neutro — não conta como "com conversa ativa" nesta reversão.
  const contatosVinculadoANegocio = [{ status: "Não abordado" }];
  assert.equal(isEmpresaEmConversaAtiva(contatosVinculadoANegocio), false);
  assert.equal(isEmpresaSemConversaAtiva(contatosVinculadoANegocio), true);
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
