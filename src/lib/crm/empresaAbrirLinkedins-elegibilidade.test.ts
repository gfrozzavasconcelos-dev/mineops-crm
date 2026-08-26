// ---------------------------------------------------------------------------
// "Abrir LinkedIns" na seção "Contatos ainda não abordados" da página da
// Empresa (empresas/$id.tsx) — regra nova: SÓ contatos "Não conectado" podem
// consumir vaga no lote. Achado real: essa seção reúne "Não conectado" E
// "Convite enviado" (mesma régua de isContatoAindaNaoAbordado/naoAbordados,
// situacao.ts — correta para o QUE APARECE na lista), mas reabrir o LinkedIn
// de quem já recebeu convite não faz sentido — o botão "Abrir LinkedIns"
// dessa seção específica precisa de uma régua mais estreita.
//
// AbrirLinkedinsButton/linkedinBatch.ts são deliberadamente status-agnósticos
// (ContatoParaLinkedin nem tem campo `status` — ver linkedinBatch.ts) — "quem
// chama já aplicou filtro" é o próprio contrato documentado do componente.
// Por isso a correção é na CHAMADA (empresas/$id.tsx), nunca dentro do
// componente reutilizável (usado também por outras 4 seções que nunca contêm
// "Não conectado" e não devem mudar de comportamento).
//
// Duas camadas de verificação:
//   1. AMARRAÇÃO ESTÁTICA — só a seção "Contatos ainda não abordados" recebe
//      a prop nova; as outras 4 seções com `abrirLinkedins` continuam exatamente
//      como estavam.
//   2. COMPORTAMENTO REAL — reproduz o exemplo do pedido (15 contatos: 6 "Não
//      conectado" + 9 "Convite enviado" → "Abrir 10" abre só os 6) usando a
//      MESMA função `isContatoIniciado` (situacao.ts) que a página usa.
//
// Rodar: npx tsx --test src/lib/crm/empresaAbrirLinkedins-elegibilidade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { isContatoIniciado } from "./situacao";
import { coletarLinkedinsUnicos, dividirEmLotes, TAMANHO_LOTE_LINKEDIN } from "./linkedinBatch";

const fonte = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "empresas", "$id.tsx"),
  "utf8",
);

/** Extrai o bloco JSX de UM <ContatoSection ... /> a partir do título — mesma técnica de outros testes deste repo que verificam prop wiring por texto-fonte. */
function blocoContatoSection(titulo: string): string {
  const inicio = fonte.indexOf(`titulo="${titulo}"`);
  assert.notEqual(inicio, -1, `<ContatoSection titulo="${titulo}"> não encontrado`);
  const fimTag = fonte.indexOf("/>", inicio);
  assert.notEqual(fimTag, -1, `fechamento de <ContatoSection titulo="${titulo}"> não encontrado`);
  return fonte.slice(inicio, fimTag);
}

test("guarda: a fonte de empresas/$id.tsx tem as 5 seções abrirLinkedins esperadas (nenhum título mudou por baixo)", () => {
  for (const titulo of [
    "Contatos em agendamento",
    "Contato conectado",
    "Contatos em nutrição",
    "Contatos encerrados / fechados / perdidos",
    "Contatos ainda não abordados",
  ]) {
    assert.match(fonte, new RegExp(`titulo="${titulo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  }
});

test("SÓ 'Contatos ainda não abordados' recebe linkedinsSoNaoConectado", () => {
  const bloco = blocoContatoSection("Contatos ainda não abordados");
  assert.match(bloco, /\blinkedinsSoNaoConectado\b/);
  assert.match(bloco, /\babrirLinkedins\b/);
});

test("as outras 4 seções com abrirLinkedins NÃO recebem linkedinsSoNaoConectado — comportamento inalterado", () => {
  for (const titulo of [
    "Contatos em agendamento",
    "Contato conectado",
    "Contatos em nutrição",
    "Contatos encerrados / fechados / perdidos",
  ]) {
    const bloco = blocoContatoSection(titulo);
    assert.match(bloco, /\babrirLinkedins\b/, `${titulo} deveria continuar com abrirLinkedins`);
    assert.doesNotMatch(
      bloco,
      /\blinkedinsSoNaoConectado\b/,
      `${titulo} nunca teve "Não conectado" na sua partição — não deve ganhar a restrição`,
    );
  }
});

test("ContatoSection filtra por !isContatoIniciado(status) quando linkedinsSoNaoConectado está ativo — mesma função já testada em situacao.test.ts, nunca uma comparação de string solta nova", () => {
  assert.match(
    fonte,
    /linkedinsSoNaoConectado\s*\?\s*filtrados\.filter\(\(c\)\s*=>\s*!isContatoIniciado\(c\.status\)\)/,
  );
});

// ---------------------------------------------------------------------------
// Comportamento real — reproduz o exemplo literal do pedido.
// ---------------------------------------------------------------------------

type ContatoTeste = { id: string; nome: string; linkedin: string | null; status: string };

/** Mesma regra aplicada em empresas/$id.tsx quando linkedinsSoNaoConectado está ativo. */
function elegiveisParaAbrirLinkedin(contatos: ContatoTeste[]): ContatoTeste[] {
  return contatos.filter((c) => !isContatoIniciado(c.status));
}

function gerarContatos(qtdNaoConectado: number, qtdConviteEnviado: number): ContatoTeste[] {
  const naoConectado = Array.from({ length: qtdNaoConectado }, (_, i) => ({
    id: `nc-${i}`,
    nome: `Não Conectado ${i}`,
    linkedin: `https://www.linkedin.com/in/nao-conectado-${i}`,
    status: "Não conectado",
  }));
  const conviteEnviado = Array.from({ length: qtdConviteEnviado }, (_, i) => ({
    id: `ce-${i}`,
    nome: `Convite Enviado ${i}`,
    linkedin: `https://www.linkedin.com/in/convite-enviado-${i}`,
    status: "Convite enviado",
  }));
  return [...naoConectado, ...conviteEnviado];
}

test("só 'Não conectado' entra na lista elegível", () => {
  const contatos = gerarContatos(6, 9);
  const elegiveis = elegiveisParaAbrirLinkedin(contatos);
  assert.equal(elegiveis.length, 6);
  assert.ok(elegiveis.every((c) => c.status === "Não conectado"));
});

test("'Convite enviado' é ignorado (nunca entra na lista elegível)", () => {
  const contatos = gerarContatos(6, 9);
  const elegiveis = elegiveisParaAbrirLinkedin(contatos);
  assert.ok(!elegiveis.some((c) => c.status === "Convite enviado"));
});

for (const statusExcluido of [
  "Convite enviado",
  "Conectado",
  "Em nutrição",
  "Agendado",
  "Em proposta",
  "Perdido",
  "Ganho",
]) {
  test(`status '${statusExcluido}' nunca é elegível para abertura em lote`, () => {
    const elegiveis = elegiveisParaAbrirLinkedin([
      { id: "1", nome: "X", linkedin: "https://www.linkedin.com/in/x", status: statusExcluido },
    ]);
    assert.deepEqual(elegiveis, []);
  });
}

test("exemplo literal do pedido: 15 contatos (6 'Não conectado' + 9 'Convite enviado') — 'Abrir 10' abre só os 6 elegíveis, nunca 10", () => {
  const contatos = gerarContatos(6, 9);
  const elegiveis = elegiveisParaAbrirLinkedin(contatos);
  const coleta = coletarLinkedinsUnicos(elegiveis);
  const lotes = dividirEmLotes(coleta.validos, TAMANHO_LOTE_LINKEDIN);
  assert.equal(coleta.validos.length, 6, "só os 6 'Não conectado' viram links válidos");
  assert.equal(lotes.length, 1, "6 elegíveis cabem num único lote (< 10)");
  assert.equal(lotes[0].length, 6);
});

test("contador exibido (total de links válidos) corresponde exatamente aos elegíveis, nunca ao total da seção", () => {
  const contatos = gerarContatos(6, 9);
  const elegiveis = elegiveisParaAbrirLinkedin(contatos);
  const coleta = coletarLinkedinsUnicos(elegiveis);
  assert.equal(coleta.validos.length, 6);
  assert.notEqual(coleta.validos.length, contatos.length, "nunca o total bruto da seção (15)");
});

test("'abrir todos' com mais de 10 elegíveis: todos os lotes juntos cobrem exatamente os elegíveis, nunca os não elegíveis", () => {
  const contatos = gerarContatos(23, 40); // seção grande, mistura realista
  const elegiveis = elegiveisParaAbrirLinkedin(contatos);
  const coleta = coletarLinkedinsUnicos(elegiveis);
  const lotes = dividirEmLotes(coleta.validos, TAMANHO_LOTE_LINKEDIN);
  const todosAbertos = lotes.flat();
  assert.equal(todosAbertos.length, 23);
  assert.ok(todosAbertos.every((c) => c.id.startsWith("nc-")));
  assert.equal(lotes.length, 3, "23 elegíveis = lotes de 10+10+3");
});

test("contato que muda para 'Convite enviado' sai IMEDIATAMENTE do próximo cálculo de elegíveis — a régua é recomputada a cada chamada, nunca cacheada por identidade antiga", () => {
  const antes: ContatoTeste[] = [
    { id: "1", nome: "A", linkedin: "https://www.linkedin.com/in/a", status: "Não conectado" },
    { id: "2", nome: "B", linkedin: "https://www.linkedin.com/in/b", status: "Não conectado" },
  ];
  assert.equal(elegiveisParaAbrirLinkedin(antes).length, 2);

  // Mesmo array, mas o contato "1" avançou de status (ex.: usuário confirmou
  // convite enviado depois de abrir o LinkedIn) — nova chamada, novo resultado.
  const depois: ContatoTeste[] = [{ ...antes[0], status: "Convite enviado" }, antes[1]];
  const elegiveisDepois = elegiveisParaAbrirLinkedin(depois);
  assert.equal(elegiveisDepois.length, 1);
  assert.equal(elegiveisDepois[0].id, "2");
});
