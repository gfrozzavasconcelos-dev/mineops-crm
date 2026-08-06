// ---------------------------------------------------------------------------
// Testes da detecção de duplicados — ver src/lib/crm/duplicados.ts.
//
// Regras centrais sob teste: nome sozinho NUNCA agrupa (homônimo é comum), e
// conflito impede "confirmado". Nada aqui mescla, exclui ou arquiva.
//
// Rodar: npx tsx --test src/lib/crm/duplicados.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  detectarDuplicados,
  sugerirPrincipal,
  simularMesclagem,
  resumirDuplicados,
  LABEL_CLASSIFICACAO_DUPLICADO,
  type ContatoDuplicavel,
} from "./duplicados";

const c = (o: Partial<ContatoDuplicavel> & { id: string; nome: string }): ContatoDuplicavel => o;

test("mesmo LinkedIn em URLs diferentes agrupa e confirma", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "João Silva", linkedin: "https://www.linkedin.com/in/joao-silva" }),
    c({ id: "2", nome: "Joao Silva", linkedin: "https://br.linkedin.com/in/joao-silva/?trk=x" }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].classificacao, "confirmado");
  assert.match(g[0].evidencias.join(" "), /LinkedIn/);
  assert.equal(g[0].contatos.length, 2);
});

test("mesmo e-mail confirma mesmo sem LinkedIn", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Ana Souza", email: "ana@vale.com" }),
    c({ id: "2", nome: "Ana P. Souza", email: "ANA@VALE.COM" }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].classificacao, "confirmado");
});

test("telefone igual com formatação diferente agrupa como provável", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Carlos Lima", telefone: "+55 (31) 98888-7777" }),
    c({ id: "2", nome: "Carlos A. Lima", telefone: "31988887777" }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].classificacao, "provavel");
});

test("NOME sozinho não agrupa — homônimo encheria a fila de ruído", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "João Silva" }),
    c({ id: "2", nome: "João Silva" }),
  ]);
  assert.equal(g.length, 0, "sem empresa nem contato, nome igual não é sinal");
});

test("empresas diferentes viram CONFLITO registrado, nunca confirmação", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "João Silva", empresaNome: "Vale", email: "j@vale.com" }),
    c({ id: "2", nome: "João Silva", empresaNome: "Norac Foods", email: "j@vale.com" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].conflitos.join(" "), /empresas diferentes/);
  assert.notEqual(g[0].classificacao, "confirmado");
});

test("mesmo nome na MESMA empresa agrupa", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Maria Santos", empresaNome: "Vale" }),
    c({ id: "2", nome: "Maria Santos", empresaNome: "VALE S.A." }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].evidencias.join(" "), /mesma empresa/);
});

test("variação de acento/grafia na mesma empresa agrupa", () => {
  // O caso real de duplicata: mesma pessoa cadastrada duas vezes com grafias
  // diferentes (importação sem acento vs. digitação manual).
  const g = detectarDuplicados([
    c({ id: "1", nome: "João Gonçalves", empresaNome: "Vale" }),
    c({ id: "2", nome: "Joao Goncalves", empresaNome: "Vale" }),
  ]);
  assert.equal(g.length, 1, "acento não pode separar a mesma pessoa");
});

test("sufixo geracional NÃO agrupa — pai e filho na mesma empresa é real", () => {
  // Limiar de similaridade em 0.85 de propósito. "Roberto Carvalho" e
  // "Roberto Carvalho Neto" dão 0.67 e ficam separados: agrupá-los sugeriria
  // fundir duas pessoas diferentes, erro pior que deixar passar uma duplicata
  // (que o usuário ainda encontra por LinkedIn, e-mail ou telefone).
  const g = detectarDuplicados([
    c({ id: "1", nome: "Roberto Carvalho", empresaNome: "Vale" }),
    c({ id: "2", nome: "Roberto Carvalho Neto", empresaNome: "Vale" }),
  ]);
  assert.equal(g.length, 0);
});

test("conflito de e-mail impede confirmação mesmo com telefone igual", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Ana Souza", telefone: "31988887777", email: "a1@x.com" }),
    c({ id: "2", nome: "Ana Souza", telefone: "31988887777", email: "a2@x.com" }),
  ]);
  assert.equal(g.length, 1);
  assert.match(g[0].conflitos.join(" "), /e-mails diferentes/);
  assert.notEqual(g[0].classificacao, "confirmado");
});

test("contatos distintos não viram grupo", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Ana Souza", email: "a@x.com", empresaNome: "Vale" }),
    c({ id: "2", nome: "Bruno Costa", email: "b@y.com", empresaNome: "Norac" }),
  ]);
  assert.equal(g.length, 0);
});

test("grupo de três é unido transitivamente (A~B por e-mail, B~C por telefone)", () => {
  const g = detectarDuplicados([
    c({ id: "1", nome: "Ana Souza", email: "a@x.com" }),
    c({ id: "2", nome: "Ana Souza", email: "a@x.com", telefone: "31988887777" }),
    c({ id: "3", nome: "A. Souza", telefone: "31988887777" }),
  ]);
  assert.equal(g.length, 1);
  assert.equal(g[0].contatos.length, 3);
});

test("chave do grupo é estável (menor id), para a decisão local não se perder", () => {
  const entrada = [
    c({ id: "z9", nome: "Ana", email: "a@x.com" }),
    c({ id: "a1", nome: "Ana", email: "a@x.com" }),
  ];
  const g1 = detectarDuplicados(entrada);
  const g2 = detectarDuplicados([...entrada].reverse());
  assert.equal(g1[0].chave, g2[0].chave);
  assert.equal(g1[0].chave, "a1");
});

// ---------------------------------------------------------------------------
// Simulação — nada é gravado
// ---------------------------------------------------------------------------

test("sugerirPrincipal prefere quem tem mais vínculos comerciais", () => {
  const grupo = detectarDuplicados([
    c({ id: "1", nome: "Ana", email: "a@x.com" }),
    c({ id: "2", nome: "Ana", email: "a@x.com", responsavel_id: "r1" }),
  ])[0];
  const p = sugerirPrincipal(grupo, {
    "1": { interacoes: 5, tarefas: 0, oportunidades: 0, negocios: 0 },
    "2": { interacoes: 0, tarefas: 0, oportunidades: 0, negocios: 0 },
  });
  assert.equal(p.id, "1", "vínculo pesa mais que ter responsável");
});

test("sem vínculos, prefere quem tem responsável e mais campos", () => {
  const grupo = detectarDuplicados([
    c({ id: "1", nome: "Ana", email: "a@x.com" }),
    c({ id: "2", nome: "Ana", email: "a@x.com", responsavel_id: "r1", cargo: "Gerente" }),
  ])[0];
  assert.equal(sugerirPrincipal(grupo).id, "2");
});

test("simularMesclagem descreve o impacto sem executar nada", () => {
  const grupo = detectarDuplicados([
    c({ id: "1", nome: "Ana", email: "a@x.com", cargo: "Gerente" }),
    c({ id: "2", nome: "Ana", email: "a@x.com", cargo: "Coordenadora" }),
  ])[0];
  const imp = simularMesclagem(grupo, "1", {
    "2": { interacoes: 3, tarefas: 1, oportunidades: 0, negocios: 2 },
  });
  assert.equal(imp.principalId, "1");
  assert.equal(imp.duplicadosIds.length, 1);
  assert.equal(imp.duplicadosIds[0], "2");
  assert.equal(imp.interacoesMovidas, 3);
  assert.equal(imp.negociosMovidos, 2);
  // Campo divergente precisa de decisão explícita no merge — nunca sobrescrever.
  const cargo = imp.camposEmConflito.find((x) => x.campo === "cargo");
  assert.ok(cargo, "cargo divergente deveria aparecer como conflito");
  assert.equal(cargo.valores.length, 2);
});

test("campo igual nos dois não vira conflito", () => {
  const grupo = detectarDuplicados([
    c({ id: "1", nome: "Ana", email: "a@x.com", cargo: "Gerente" }),
    c({ id: "2", nome: "Ana", email: "a@x.com", cargo: "Gerente" }),
  ])[0];
  const imp = simularMesclagem(grupo, "1");
  assert.equal(
    imp.camposEmConflito.find((x) => x.campo === "cargo"),
    undefined,
  );
});

test("resumo conta grupos e contatos envolvidos", () => {
  const grupos = detectarDuplicados([
    c({ id: "1", nome: "Ana", email: "a@x.com" }),
    c({ id: "2", nome: "Ana", email: "a@x.com" }),
    c({ id: "3", nome: "Bruno", telefone: "31911112222" }),
    c({ id: "4", nome: "Bruno", telefone: "31911112222" }),
  ]);
  const r = resumirDuplicados(grupos);
  assert.equal(r.grupos, 2);
  assert.equal(r.contatosEnvolvidos, 4);
});

test("toda classificação possível tem rótulo legível", () => {
  for (const k of ["confirmado", "provavel", "possivel", "homonimo", "nao_duplicado"] as const) {
    assert.ok(LABEL_CLASSIFICACAO_DUPLICADO[k]);
  }
});

test("base vazia ou de um contato não quebra", () => {
  assert.equal(detectarDuplicados([]).length, 0);
  assert.equal(detectarDuplicados([c({ id: "1", nome: "Ana" })]).length, 0);
});
