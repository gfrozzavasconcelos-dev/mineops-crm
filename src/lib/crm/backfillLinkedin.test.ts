// ---------------------------------------------------------------------------
// Testes da análise pura do backfill de contatos.linkedin_normalizado — nunca
// toca rede/Supabase, só classifica um array de contatos já em memória. Cobre
// em especial o gap encontrado na auditoria desta tarefa: colisão de um
// candidato novo contra um slug que já está em uso por um contato JÁ
// normalizado (a versão anterior do script só comparava candidatos entre si).
//
// Rodar: npx tsx --test src/lib/crm/backfillLinkedin.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { analisarBackfillLinkedin } from "./backfillLinkedin";

test("classifica corretamente: já normalizado, sem linkedin, inválido e candidato seguro", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "a",
        nome: "Já Normalizado",
        linkedin: "https://www.linkedin.com/in/ja-normalizado",
        linkedin_normalizado: "ja-normalizado",
      },
      { id: "b", nome: "Sem LinkedIn", linkedin: null },
      { id: "c", nome: "LinkedIn Inválido", linkedin: "https://www.linkedin.com/company/acme" },
      {
        id: "d",
        nome: "Candidato Seguro",
        linkedin: "https://www.linkedin.com/in/candidato-seguro/?trk=x",
      },
    ],
    true,
  );

  assert.equal(resultado.totalAnalisado, 4);
  assert.equal(resultado.jaNormalizados, 1);
  assert.equal(resultado.semLinkedin, 1);
  assert.equal(resultado.invalidos.length, 1);
  assert.equal(resultado.invalidos[0].id, "c");
  assert.equal(resultado.pendentes, 2); // 1 inválido + 1 candidato
  assert.equal(resultado.atualizacoesPrevistas.length, 1);
  assert.deepEqual(resultado.atualizacoesPrevistas[0], {
    id: "d",
    nome: "Candidato Seguro",
    slug: "candidato-seguro",
    correcoes: [],
  });
  assert.equal(resultado.colisoes.length, 0);
  assert.deepEqual(resultado.erros, []);
});

test("nunca sobrescreve um contato que já tem linkedin_normalizado preenchido", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "a",
        nome: "X",
        linkedin: "https://www.linkedin.com/in/outro-slug",
        linkedin_normalizado: "slug-antigo",
      },
    ],
    true,
  );
  assert.equal(resultado.jaNormalizados, 1);
  assert.equal(resultado.atualizacoesPrevistas.length, 0);
});

test("colisão entre duas linhas AINDA não normalizadas com o mesmo slug — nenhuma das duas entra em atualizacoesPrevistas", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "a",
        nome: "Capstone Copper",
        linkedin: "http://www.linkedin.com/in/carzinocelsolopes123",
      },
      {
        id: "b",
        nome: "Carzino Celso Lopes",
        linkedin: "https://www.linkedin.com/in/carzinocelsolopes123",
      },
    ],
    true,
  );
  assert.equal(resultado.colisoes.length, 1);
  assert.equal(resultado.colisoes[0].tipo, "slug");
  assert.equal(resultado.colisoes[0].chave, "carzinocelsolopes123");
  assert.equal(resultado.colisoes[0].contatos.length, 2);
  assert.equal(resultado.atualizacoesPrevistas.length, 0);
  assert.equal(resultado.pendentes, 2);
});

test("colisão de um candidato novo contra um slug JÁ usado por um contato normalizado (gap corrigido nesta auditoria)", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "existente",
        nome: "Já Cadastrado",
        linkedin: "https://www.linkedin.com/in/mesmo-slug",
        linkedin_normalizado: "mesmo-slug",
      },
      { id: "novo", nome: "Linha Nova", linkedin: "https://www.linkedin.com/in/mesmo-slug/?trk=y" },
    ],
    true,
  );
  assert.equal(resultado.jaNormalizados, 1);
  assert.equal(resultado.colisoes.length, 1);
  assert.equal(resultado.colisoes[0].tipo, "slug");
  assert.equal(resultado.colisoes[0].chave, "mesmo-slug");
  assert.deepEqual(resultado.colisoes[0].contatos.map((c) => c.id).sort(), ["existente", "novo"]);
  assert.equal(
    resultado.atualizacoesPrevistas.length,
    0,
    "a linha nova nunca deveria ser marcada como segura para atualizar — colidiria com o contato já normalizado",
  );
});

test("colisão de CHAVE agressiva (slugs diferentes, mesma identidade após normalização — Seção 16) — nenhum dos dois entra em atualizacoesPrevistas", () => {
  const resultado = analisarBackfillLinkedin(
    [
      { id: "a", nome: "Fulano Um", linkedin: "https://www.linkedin.com/in/joao-silva" },
      { id: "b", nome: "Fulano Dois", linkedin: "https://www.linkedin.com/in/joao.silva" },
    ],
    true,
  );
  assert.equal(resultado.colisoes.length, 1);
  assert.equal(resultado.colisoes[0].tipo, "chave");
  assert.equal(resultado.colisoes[0].chave, "joaosilva");
  assert.equal(resultado.atualizacoesPrevistas.length, 0);
});

test("diagnóstico (correcoes) reporta o encoding decodificado quando o valor salvo precisou de correção", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "a",
        nome: "Adilson Júnior",
        linkedin: "https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231",
      },
    ],
    true,
  );
  assert.equal(resultado.atualizacoesPrevistas.length, 1);
  assert.equal(resultado.atualizacoesPrevistas[0].slug, "adilson-júnior-5941b2231");
  assert.ok(
    resultado.atualizacoesPrevistas[0].correcoes.length > 0,
    "deveria reportar que o encoding foi decodificado",
  );
});

test("colunaExiste=false: nunca trata nenhuma linha como já normalizada (mesmo com linkedin_normalizado presente no objeto)", () => {
  const resultado = analisarBackfillLinkedin(
    [
      {
        id: "a",
        nome: "X",
        linkedin: "https://www.linkedin.com/in/algum-slug",
        linkedin_normalizado: "algum-slug",
      },
    ],
    false,
  );
  assert.equal(resultado.jaNormalizados, 0);
  assert.equal(resultado.atualizacoesPrevistas.length, 1);
});

test("nunca grava nada — resultado é puramente descritivo (erros sempre vazio, sem efeito colateral)", () => {
  const contatos = [{ id: "a", nome: "X", linkedin: "https://www.linkedin.com/in/x" }];
  const copiaAntes = JSON.parse(JSON.stringify(contatos));
  analisarBackfillLinkedin(contatos, true);
  assert.deepEqual(contatos, copiaAntes, "a análise nunca deveria mutar a lista de entrada");
});

test("lista vazia produz um resultado zerado, sem lançar", () => {
  const resultado = analisarBackfillLinkedin([], true);
  assert.equal(resultado.totalAnalisado, 0);
  assert.equal(resultado.pendentes, 0);
  assert.equal(resultado.atualizacoesPrevistas.length, 0);
  assert.equal(resultado.colisoes.length, 0);
});
