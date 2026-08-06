// ---------------------------------------------------------------------------
// Paridade entre os cards de CONTATO do Dashboard (src/routes/index.tsx) e a
// tela para onde cada card leva.
//
// Complementa dashboard-empresas-parity.test.ts, que cobre só os cards de
// empresa. O risco aqui é o mesmo, e já se materializou uma vez: o card conta
// com um predicado em memória e a tela de destino filtra no servidor com uma
// lista de status. Se as duas expressões deixarem de ser equivalentes, o
// operador clica num card que diz 47 e cai numa lista com 45 — e passa a não
// confiar em nenhum dos dois números.
//
// Duas camadas de verificação, porque nenhuma sozinha basta:
//
//   1. EQUIVALÊNCIA DE RÉGUA — o predicado do card e a lista usada no filtro
//      concordam sobre TODO status oficial, não sobre uma amostra.
//   2. AMARRAÇÃO ESTÁTICA — cada rota de destino realmente usa a constante de
//      domínio esperada. Sem isso, alguém troca `STATUS_CONVERSA_ATIVA` por uma
//      lista escrita à mão na rota, os dois testes de régua continuam passando
//      e a divergência volta.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-contatos-parity.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  STATUS_CONVERSA_ATIVA,
  STATUS_MENSAGEM_OU_ALEM,
  isConversaAtiva,
} from "./situacao";

const ROTAS = path.join(process.cwd(), "src", "routes");
const ler = (arquivo: string) => fs.readFileSync(path.join(ROTAS, arquivo), "utf8");

/** Todos os status oficiais — a varredura nunca é por amostra. */
const TODOS: readonly string[] = STATUS_ABORDAGEM_OFICIAIS;

// ---------------------------------------------------------------------------
// 1. Equivalência de régua
// ---------------------------------------------------------------------------

test('card "Responderam" e "Em conversa ativa" usam a MESMA régua de /em-conversa', () => {
  // Dashboard: contatos.filter((c) => isConversaAtiva(c.status))
  // /em-conversa: q.in("status", STATUS_CONVERSA_ATIVA)
  for (const status of TODOS) {
    assert.equal(
      isConversaAtiva(status),
      (STATUS_CONVERSA_ATIVA as readonly string[]).includes(status),
      `divergência em "${status}": o card contaria diferente da lista`,
    );
  }
});

/**
 * "Sem interesse"/"Sem fit" deixaram de ser status e viraram motivos de
 * "Perdido"; continuam nas listas só como rede de segurança até o backfill
 * (ver STATUS_ENCERRADO e scripts/backfill-perdidos-contatos.ts). São os ÚNICOS
 * valores legados tolerados — a lista fechada aqui impede que um status novo
 * entre por engano como se fosse legado.
 */
const LEGADOS_TOLERADOS = ["Sem interesse", "Sem fit"];

test('card "Mensagens enviadas" bate com /mensagens-enviadas em todo status', () => {
  // As duas pontas já usam STATUS_MENSAGEM_OU_ALEM; o teste trava que a lista
  // continue sendo a régua dos dois lados, e que ela só contenha status
  // oficiais (um valor inventado nela nunca casaria com nada no banco).
  for (const status of STATUS_MENSAGEM_OU_ALEM) {
    assert.ok(
      TODOS.includes(status) || LEGADOS_TOLERADOS.includes(status),
      `"${status}" está em STATUS_MENSAGEM_OU_ALEM mas não é status oficial nem legado conhecido`,
    );
  }
});

test('"Convite enviado" continua sendo um status oficial exato', () => {
  // Card e /convites-enviados comparam pela string literal; se o vocabulário
  // mudar, os dois passam a contar zero em silêncio.
  assert.ok(TODOS.includes("Convite enviado"));
});

test('"Perdido" continua sendo um status oficial exato', () => {
  // Card "Contatos perdidos" -> /contatos?view=perdidos, os dois por igualdade.
  assert.ok(TODOS.includes("Perdido"));
});

test("conversa ativa e mensagem-ou-além não se contradizem", () => {
  // Todo contato em conversa ativa já enviou pelo menos uma mensagem. Se
  // alguém adicionar um status a STATUS_CONVERSA_ATIVA sem colocá-lo em
  // STATUS_MENSAGEM_OU_ALEM, "Responderam" passa a ser maior que "Mensagens
  // enviadas" — um número impossível, e o operador vê isso na mesma tela.
  for (const status of STATUS_CONVERSA_ATIVA) {
    assert.ok(
      (STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(status),
      `"${status}" conta como conversa ativa mas não como mensagem enviada`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. Amarração estática — a rota usa a constante, não uma cópia
// ---------------------------------------------------------------------------

test("/em-conversa filtra por STATUS_CONVERSA_ATIVA, não por lista própria", () => {
  const fonte = ler("em-conversa.tsx");
  assert.match(fonte, /STATUS_CONVERSA_ATIVA/);
  assert.match(fonte, /q\.in\("status", STATUS_CONVERSA_ATIVA\)/);
});

test("/mensagens-enviadas filtra por STATUS_MENSAGEM_OU_ALEM", () => {
  const fonte = ler("mensagens-enviadas.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_MENSAGEM_OU_ALEM\)/);
});

test("/responderam filtra por STATUS_CONVERSA_ATIVA", () => {
  const fonte = ler("responderam.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_CONVERSA_ATIVA\)/);
});

test("/convites-enviados filtra pelo status exato do card", () => {
  const fonte = ler("convites-enviados.tsx");
  assert.match(fonte, /q\.eq\("status", "Convite enviado"\)/);
});

test("o Dashboard não reescreve a régua de conversa ativa à mão", () => {
  // Um `["Respondeu", "Em conversa"]` solto aqui foi exatamente a divergência
  // corrigida antes: o card usava uma régua mais estreita que a página.
  const fonte = ler("index.tsx");
  assert.match(fonte, /isConversaAtiva\(c\.status\)/);
  assert.ok(
    !/status\s*===\s*"Respondeu"/.test(fonte),
    "comparação literal de status no Dashboard — use a régua de situacao.ts",
  );
});
