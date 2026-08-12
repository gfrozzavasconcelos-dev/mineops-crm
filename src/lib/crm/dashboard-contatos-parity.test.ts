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
  STATUS_EM_CONVERSA,
  STATUS_MENSAGEM_OU_ALEM,
  STATUS_COMUNICACAO_ATIVA_ENVIADA,
  STATUS_SEM_ABORDAGEM_COMERCIAL,
  isConversaAtiva,
  isEmConversa,
  isComunicacaoAtivaEnviada,
  isSemAbordagemComercial,
} from "./situacao";

const ROTAS = path.join(process.cwd(), "src", "routes");
const ler = (arquivo: string) => fs.readFileSync(path.join(ROTAS, arquivo), "utf8");

/** Todos os status oficiais — a varredura nunca é por amostra. */
const TODOS: readonly string[] = STATUS_ABORDAGEM_OFICIAIS;

// ---------------------------------------------------------------------------
// 1. Equivalência de régua
// ---------------------------------------------------------------------------

test('card "Em conversa" usa a MESMA régua ESTRITA de /em-conversa (2026-08-12 — não mais isConversaAtiva/STATUS_CONVERSA_ATIVA)', () => {
  // Dashboard: contatos.filter((c) => isEmConversa(c.status))
  // /em-conversa: q.in("status", STATUS_EM_CONVERSA)
  for (const status of TODOS) {
    assert.equal(
      isEmConversa(status),
      (STATUS_EM_CONVERSA as readonly string[]).includes(status),
      `divergência em "${status}": o card contaria diferente da lista`,
    );
  }
});

test("STATUS_EM_CONVERSA (régua do card 'Em conversa') é sempre subconjunto de STATUS_CONVERSA_ATIVA (régua ampla de isConversaAtiva, ainda usada por /responderam)", () => {
  for (const status of STATUS_EM_CONVERSA) {
    assert.ok(
      isConversaAtiva(status),
      `"${status}" está em STATUS_EM_CONVERSA mas isConversaAtiva não reconhece`,
    );
  }
});

/**
 * "Sem interesse"/"Sem fit" deixaram de ser status e viraram motivos de
 * "Perdido"; continuam nas listas só como rede de segurança até o backfill
 * (ver STATUS_ENCERRADO e scripts/backfill-perdidos-contatos.ts). Os demais
 * deixaram de ser status oficiais na remoção de status obsoletos (2026-08-07)
 * ou na reestruturação de ponta a ponta da régua comercial (2026-08-08) —
 * "Abordado" (substituído por "Em nutrição") e os extintos "1º/2º MENSAGEM
 * ENVIADA", "E-mail enviado", "Follow-up necessário", "Respondeu", "Em
 * conversa" (ambíguos), "Reunião agendada", "Reunião realizada",
 * "Oportunidade criada", "Cliente" implicavam evidência de comunicação, por
 * isso continuam em STATUS_MENSAGEM_OU_ALEM como leitura de dado legado. São
 * os ÚNICOS valores legados tolerados — a lista fechada aqui impede que um
 * status novo entre por engano como se fosse legado.
 */
const LEGADOS_TOLERADOS = [
  "Sem interesse",
  "Sem fit",
  // Removida como status oficial/selecionável em 2026-08-11 — funde para "Em
  // agendamento" (mesma cadência 7+7), continua tolerada aqui como leitura de
  // compatibilidade.
  "Apresentação enviada",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Follow-up necessário",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];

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

test("/em-conversa filtra por STATUS_EM_CONVERSA (régua estrita do card), não por lista própria", () => {
  const fonte = ler("em-conversa.tsx");
  assert.match(fonte, /STATUS_EM_CONVERSA/);
  assert.match(fonte, /q\.in\("status", STATUS_EM_CONVERSA\)/);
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

test("o Dashboard não reescreve a régua de 'Em conversa' à mão", () => {
  // Um `["Em agendamento", "Agendado", "Em proposta"]` solto aqui reintroduziria
  // exatamente a classe de divergência já corrigida antes (card com régua
  // própria, diferente da página de destino).
  const fonte = ler("index.tsx");
  assert.match(fonte, /isEmConversa\(c\.status\)/);
  assert.ok(
    !/status\s*===\s*"Respondeu"/.test(fonte),
    "comparação literal de status no Dashboard — use a régua de situacao.ts",
  );
});

test("o card 'Responderam' foi removido do Dashboard (métrica preservada em /responderam, isConversaAtiva inalterada)", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /label="Responderam"/);
  // Chamada de função, não a menção em comentário explicando a distinção
  // (legítima) — o que importa é o Dashboard não CALCULAR mais nada com ela.
  assert.doesNotMatch(
    fonte,
    /isConversaAtiva\(/,
    "o Dashboard não deve mais chamar isConversaAtiva — só isEmConversa",
  );
});

// ---------------------------------------------------------------------------
// CONTROLE DE CONTATOS — binário canônico de abordagem (reestruturação de
// status/abordagem/cadência; substitui a régua ternária D9 anterior).
//
// A regra mais fácil de quebrar: convite/conexão sem comunicação posterior
// NUNCA é abordagem. Cada card tem uma rota de destino que aplica a mesma
// lista no servidor; se as duas se soltarem, o card diz um número e a lista
// mostra outro, e o operador para de confiar nos dois.
// ---------------------------------------------------------------------------

test("isComunicacaoAtivaEnviada e isSemAbordagemComercial nunca concordam ao mesmo tempo", () => {
  // Binário: um status nunca é as duas coisas — ter evidência de comunicação
  // e estar "sem abordagem comercial" ao mesmo tempo seria contraditório.
  for (const status of TODOS) {
    assert.ok(
      !(isComunicacaoAtivaEnviada(status) && isSemAbordagemComercial(status)),
      `"${status}" não pode ser comunicação enviada E sem abordagem comercial`,
    );
  }
});

test("convite, aceite e conexão sem mensagem NUNCA contam como comunicação ativa enviada", () => {
  // Critério de aceitação explícito do produto (Seção 3).
  for (const status of ["Não abordado", "Convite enviado", "Conectado", "Não aceitou"]) {
    assert.ok(
      !(STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(status),
      `"${status}" não pode contar como comunicação ativa enviada`,
    );
  }
});

test("Abordado e Apresentação enviada contam como comunicação ativa enviada", () => {
  for (const status of [
    "Abordado",
    "Apresentação enviada",
    "E-mail enviado",
    "Follow-up necessário",
  ]) {
    assert.ok(
      (STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(status),
      `"${status}" deveria contar como comunicação ativa enviada`,
    );
  }
});

test("/sem-abordagem-comercial filtra pela constante DERIVADA", () => {
  // Derivada, nunca redigitada: um status novo entra sozinho no conjunto certo.
  const fonte = ler("sem-abordagem-comercial.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_SEM_ABORDAGEM_COMERCIAL\)/);
});

test("/conectados-sem-mensagem redireciona para /sem-abordagem-comercial (mesma população, sem duplicar card)", () => {
  const fonte = ler("conectados-sem-mensagem.tsx");
  assert.match(fonte, /redirect\(\{\s*to:\s*"\/sem-abordagem-comercial"/);
});

test("/abordagem-confirmada e /abordagem-indeterminada foram removidas (modelo ternário retirado)", () => {
  assert.ok(!fs.existsSync(path.join(ROTAS, "abordagem-confirmada.tsx")));
  assert.ok(!fs.existsSync(path.join(ROTAS, "abordagem-indeterminada.tsx")));
});

test("/sem-responsavel filtra por responsavel_id nulo no SERVIDOR", () => {
  // `.is(null)` no servidor, nunca um filtro em memória sobre a página — este
  // é o card de 3.063 contatos.
  const fonte = ler("sem-responsavel.tsx");
  assert.match(fonte, /q\.is\("responsavel_id", null\)/);
});

test("/origem-prm usa a constante canônica da fonte, não a string solta", () => {
  const fonte = ler("origem-prm.tsx");
  assert.match(fonte, /q\.eq\("fonte", FONTE_PRM_MINITAB\)/);
});

test("o Dashboard conta 'sem abordagem comercial' pela mesma constante DERIVADA", () => {
  const fonte = ler("index.tsx");
  assert.match(fonte, /STATUS_SEM_ABORDAGEM_COMERCIAL as readonly string\[\]/);
  assert.match(fonte, /c\.fonte === FONTE_PRM_MINITAB/);
});

test("o Dashboard busca responsavel_id e fonte — sem isso os cards contariam zero", () => {
  const fonte = ler("index.tsx");
  assert.match(fonte, /status,prioridade,proximo_followup,empresa_id,responsavel_id,fonte/);
});

test("cada card novo aponta para uma rota que existe", () => {
  const fonte = ler("index.tsx");
  const rotas = ["/sem-abordagem-comercial", "/sem-responsavel", "/origem-prm"];
  for (const rota of rotas) {
    assert.match(fonte, new RegExp(`to="${rota}"`), `nenhum card aponta para ${rota}`);
    // O arquivo de rota precisa existir de fato — um `to` para rota inexistente
    // quebra só em runtime, no clique do operador.
    assert.ok(
      fs.existsSync(path.join(ROTAS, `${rota.slice(1)}.tsx`)),
      `rota ${rota} não existe em src/routes`,
    );
  }
});

test("verificações sem aceite continua fora da contagem normal de atividades", () => {
  // A categoria especial sai da cadência ativa; contá-la de novo no card de
  // atrasadas duplicaria o mesmo contato em duas filas.
  const fonte = ler("index.tsx");
  assert.match(
    fonte,
    /estaNaCategoriaEspecialVerificacao\(c\.verificacoes_convite \?\? 0, c\.status\)/,
  );
});

// ---------------------------------------------------------------------------
// Reorganização do Dashboard (2026-08-07): "Em conversa ativa" (contatos) sai
// de "Oportunidades e conversão" e entra em "Controle de contatos";
// "Comunicação em andamento" (empresas) removido do Dashboard.
// ---------------------------------------------------------------------------

test("'Em conversa' (contatos) está na seção 'Controle de contatos', não em 'Oportunidades e conversão'", () => {
  const fonte = ler("index.tsx");
  const secaoControle = fonte.slice(
    fonte.indexOf('title="Controle de contatos"'),
    fonte.indexOf("</KpiSection>", fonte.indexOf('title="Controle de contatos"')),
  );
  const secaoOportunidades = fonte.slice(
    fonte.indexOf('title="Oportunidades e conversão"'),
    fonte.indexOf("</KpiSection>", fonte.indexOf('title="Oportunidades e conversão"')),
  );
  assert.match(secaoControle, /label="Em conversa"/);
  assert.doesNotMatch(secaoOportunidades, /label="Em conversa"/);
});

test("'Oportunidades abertas' permanece em 'Oportunidades e conversão'", () => {
  const fonte = ler("index.tsx");
  const secaoOportunidades = fonte.slice(
    fonte.indexOf('title="Oportunidades e conversão"'),
    fonte.indexOf("</KpiSection>", fonte.indexOf('title="Oportunidades e conversão"')),
  );
  assert.match(secaoOportunidades, /label="Oportunidades abertas"/);
});

test("'Comunicação em andamento' foi removido do Dashboard", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Comunicação em andamento/);
});

test("'Sem abordagem em andamento' não aparece mais; 'Sem abordagem' (empresas) aparece", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Sem abordagem em andamento/);
  assert.match(fonte, /label="Sem abordagem"/);
});

test("'Abordagem confirmada'/'Abordagem indeterminada' continuam ausentes do Dashboard", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Abordagem confirmada/);
  assert.doesNotMatch(fonte, /Abordagem indeterminada/);
});
