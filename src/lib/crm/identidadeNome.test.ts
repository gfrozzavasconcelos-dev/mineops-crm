// ---------------------------------------------------------------------------
// Testes de normalização de nomes (Seção 6 do pedido de reconstrução da
// detecção de contatos) — cobre em especial a decisão deliberada de NUNCA
// remover Júnior/Filho/Neto (sufixos genealógicos ambíguos que também
// funcionam como sobrenome real — caso real desta tarefa).
//
// Rodar: npx tsx --test src/lib/crm/identidadeNome.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalizarNomeEstrito,
  tokensSignificativosNome,
  removerTitulosAcademicos,
  primeiroUltimoNome,
  assinaturaReduzida,
  similaridadeNomes,
  nomesIguais,
  nomesMuitoDiferentes,
} from "./identidadeNome";

test("removerTitulosAcademicos: remove MSc/MBA/PhD/Dr./Eng./PMP/CSc. mas NUNCA Júnior/Filho/Neto/Jr.", () => {
  assert.equal(removerTitulosAcademicos("Fabio Rodrigues, MBA, PMP®"), "Fabio Rodrigues");
  assert.equal(
    removerTitulosAcademicos("Bernardo Prado Dias Silva Araújo, PMP"),
    "Bernardo Prado Dias Silva Araújo",
  );
  assert.equal(removerTitulosAcademicos("Dr. João Silva"), "João Silva");
  assert.equal(removerTitulosAcademicos("João Silva, MSc."), "João Silva");
  assert.equal(
    removerTitulosAcademicos("Adilson Júnior"),
    "Adilson Júnior",
    "Júnior é sobrenome real, nunca removido",
  );
  assert.equal(
    removerTitulosAcademicos("Carlos Silva Filho"),
    "Carlos Silva Filho",
    "Filho é sobrenome real, nunca removido",
  );
  assert.equal(
    removerTitulosAcademicos("Pedro Souza Neto"),
    "Pedro Souza Neto",
    "Neto é sobrenome real, nunca removido",
  );
  assert.equal(
    removerTitulosAcademicos("Ricardo Alves Jr."),
    "Ricardo Alves Jr.",
    "Jr. é sobrenome real, nunca removido",
  );
});

test("normalizarNomeEstrito: remove acento, pontuação decorativa, baixa a caixa, colapsa espaço", () => {
  assert.equal(normalizarNomeEstrito("João  da   Silva"), "joao da silva");
  assert.equal(normalizarNomeEstrito('"João Silva"'), "joao silva");
});

test("tokensSignificativosNome: exclui conectores (de/da/do/dos/das/e) e iniciais soltas", () => {
  assert.deepEqual(tokensSignificativosNome("Maria de Souza e Silva"), ["maria", "souza", "silva"]);
});

test("nomesIguais: true só para o MESMO nome após normalização + remoção de títulos", () => {
  assert.equal(nomesIguais("Adilson Júnior", "adilson júnior"), true);
  assert.equal(nomesIguais("Fabio Rodrigues, MBA", "Fabio Rodrigues"), true);
  assert.equal(nomesIguais("Adilson Júnior", "Adilson Silva"), false);
  assert.equal(
    nomesIguais("Adilson Júnior", "Adilson"),
    false,
    "sobrenome faltando nunca conta como igual",
  );
});

test("similaridadeNomes: 1 para nomes idênticos após normalização, 0 para nomes sem tokens em comum", () => {
  assert.equal(similaridadeNomes("Adilson Júnior", "Adilson Junior"), 1);
  assert.equal(similaridadeNomes("Adilson Júnior", "Carlos Souza"), 0);
});

test("similaridadeNomes: intermediária quando há sobreposição parcial de tokens", () => {
  const sim = similaridadeNomes("Maria Souza Silva", "Maria Silva");
  assert.ok(sim > 0 && sim < 1, `esperava similaridade intermediária, obteve ${sim}`);
});

test("nomesMuitoDiferentes: true só quando NENHUM token significativo é compartilhado", () => {
  assert.equal(nomesMuitoDiferentes("Adilson Júnior", "Carlos Souza"), true);
  assert.equal(
    nomesMuitoDiferentes("Adilson Júnior", "Adilson Silva"),
    false,
    "compartilham 'adilson' — não é 'muito diferente'",
  );
});

test("nomesMuitoDiferentes: dado insuficiente (nome vazio) NUNCA conta como divergência", () => {
  assert.equal(nomesMuitoDiferentes("Adilson Júnior", ""), false);
  assert.equal(nomesMuitoDiferentes("", "Adilson Júnior"), false);
  assert.equal(nomesMuitoDiferentes(null, "Adilson Júnior"), false);
});

test("primeiroUltimoNome: extrai o primeiro e o último token significativo", () => {
  assert.deepEqual(primeiroUltimoNome("Maria de Souza Silva"), {
    primeiro: "maria",
    ultimo: "silva",
  });
  assert.equal(primeiroUltimoNome(""), null);
  assert.equal(primeiroUltimoNome(null), null);
});

test("assinaturaReduzida: inicial do primeiro nome + último token", () => {
  assert.equal(assinaturaReduzida("Adilson Júnior"), "a.junior");
  assert.equal(assinaturaReduzida("Maria de Souza Silva"), "m.silva");
});
