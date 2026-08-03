import test from "node:test";
import assert from "node:assert/strict";

import {
  triarLinhaColhida,
  triarLote,
  ordenarParaTriagem,
  type LinhaColhida,
  type LinhaTriada,
} from "./triagemProspeccao.ts";

function aceita(linha: LinhaColhida): LinhaTriada {
  const r = triarLinhaColhida(linha);
  assert.equal(r.aceita, true, `esperava aceita, veio ${r.aceita === false ? r.motivo : "?"}`);
  return r as LinhaTriada;
}

// ---------------------------------------------------------------------------
// Rejeição do lixo que as extensões arquivadas produzem de fato.
// ---------------------------------------------------------------------------

test("descarta a linha placeholder que linkedin-scr-v2 empurra para todo link não casado (Etapa 4)", () => {
  const r = triarLinhaColhida({ nome: "—", cargo: "—", link: "https://www.linkedin.com/in/alguem" });
  assert.equal(r.aceita, false);
  assert.equal(r.aceita === false && r.motivo, "NOME_PLACEHOLDER");
});

test("descarta card que na verdade era bloco de interface do LinkedIn", () => {
  for (const texto of ["Pessoas que você talvez conheça", "Seguir", "Conectar", "Sign in"]) {
    const r = triarLinhaColhida({ nome: texto, link: "https://www.linkedin.com/in/x-y-z" });
    assert.equal(r.aceita, false, `"${texto}" deveria ser descartado`);
    assert.equal(r.aceita === false && r.motivo, "NOME_NAO_E_PESSOA");
  }
});

test("descarta 'LinkedIn Member' (perfil fora da rede, sem nome real)", () => {
  const r = triarLinhaColhida({ nome: "LinkedIn Member", link: "https://www.linkedin.com/in/abc-def" });
  assert.equal(r.aceita === false && r.motivo, "NOME_PLACEHOLDER");
});

test("descarta linha sem URL de perfil — sem identidade não existe contato", () => {
  const r = triarLinhaColhida({ nome: "João Silva", cargo: "Gerente de Operações", link: "" });
  assert.equal(r.aceita === false && r.motivo, "SEM_LINKEDIN");
});

test("descarta URL que não é perfil de pessoa (ex.: página de empresa)", () => {
  const r = triarLinhaColhida({ nome: "Vale", link: "https://www.linkedin.com/company/vale/" });
  assert.equal(r.aceita === false && r.motivo, "LINKEDIN_INVALIDO");
});

test("descarta perfil com URN opaco — identidade instável geraria duplicata no CRM", () => {
  const r = triarLinhaColhida({
    nome: "João Silva",
    cargo: "Gerente de Manutenção",
    link: "https://www.linkedin.com/in/ACwAAAB1c2VyaWQ",
  });
  assert.equal(r.aceita === false && r.motivo, "PERFIL_OPACO");
});

test("nome real longo com hífens NÃO é confundido com URN opaco", () => {
  const r = aceita({
    nome: "Maria da Conceição Albuquerque",
    cargo: "Diretora de Operações",
    link: "https://www.linkedin.com/in/maria-da-conceicao-albuquerque-12345",
  });
  assert.equal(r.slug, "maria-da-conceicao-albuquerque-12345");
});

// ---------------------------------------------------------------------------
// Classificação: delega à régua oficial, nunca reimplementa.
// ---------------------------------------------------------------------------

test("liderança em área operacional vira prioridade Alta (régua oficial de crm-negocio.md)", () => {
  const r = aceita({
    nome: "João Silva",
    cargo: "Gerente de Manutenção",
    empresa: "Vale",
    link: "https://www.linkedin.com/in/joao-silva",
  });
  assert.equal(r.prioridade, "Alta");
  assert.equal(r.senioridade, "Gerente");
});

test("diretor NÃO é descartado — o filtro fixo 'gerente' da eexxx perdia justamente este perfil", () => {
  const r = aceita({
    nome: "Ana Souza",
    cargo: "Diretora de Planejamento e Projetos",
    link: "https://www.linkedin.com/in/ana-souza",
  });
  assert.equal(r.senioridade, "Diretor");
  assert.equal(r.prioridade, "Alta");
});

test("superintendente também é capturado como liderança", () => {
  const r = aceita({
    nome: "Carlos Lima",
    cargo: "Superintendente de Operações",
    link: "https://www.linkedin.com/in/carlos-lima",
  });
  assert.equal(r.senioridade, "Superintendente");
});

test("cargo de RH cai em Descartar pela régua oficial", () => {
  const r = aceita({
    nome: "Paula Reis",
    cargo: "Analista de Recursos Humanos",
    link: "https://www.linkedin.com/in/paula-reis",
  });
  assert.equal(r.prioridade, "Descartar");
});

test("linha SEM cargo é aceita mas sinaliza que a prioridade é provisória", () => {
  const r = aceita({ nome: "Pedro Alves", cargo: "", link: "https://www.linkedin.com/in/pedro-alves" });
  assert.equal(r.cargo, null);
  assert.ok(
    r.sinais.some((s) => /provis[óo]ria|revisar manualmente/i.test(s)),
    "deveria avisar que o veredito é provisório sem cargo",
  );
});

test("cargo placeholder '—' não alimenta a classificação, mas não descarta a pessoa", () => {
  const r = aceita({ nome: "Rita Nunes", cargo: "—", link: "https://www.linkedin.com/in/rita-nunes" });
  assert.equal(r.cargo, null);
});

test("sinais sempre explicam o veredito — nunca só o rótulo", () => {
  const r = aceita({
    nome: "João Silva",
    cargo: "Gerente de Operações",
    empresa: "Vale",
    link: "https://www.linkedin.com/in/joao-silva",
  });
  assert.ok(r.sinais.some((s) => s.includes("Gerente de Operações")));
  assert.ok(r.sinais.some((s) => s.startsWith("senioridade:")));
  assert.ok(r.sinais.some((s) => s.startsWith("área:")));
  assert.ok(r.sinais.some((s) => s.includes("Vale")));
});

// ---------------------------------------------------------------------------
// Identidade e normalização.
// ---------------------------------------------------------------------------

test("URL é canonizada e o slug vira o valor de linkedin_normalizado", () => {
  const r = aceita({
    nome: "João Silva",
    cargo: "Gerente",
    link: "https://br.linkedin.com/in/joao-silva/?originalSubdomain=br&trk=abc",
  });
  assert.equal(r.linkedin, "https://www.linkedin.com/in/joao-silva");
  assert.equal(r.slug, "joao-silva");
});

test("chaveEmpresa usa o normalizador oficial de empresa (acento/caixa não importam)", () => {
  const a = aceita({ nome: "A A", cargo: "Gerente", empresa: "Fresenius Kabi", link: "https://www.linkedin.com/in/a-a" });
  const b = aceita({ nome: "B B", cargo: "Gerente", empresa: "FRESÉNIUS KABI", link: "https://www.linkedin.com/in/b-b" });
  assert.equal(a.chaveEmpresa, b.chaveEmpresa);
});

// ---------------------------------------------------------------------------
// Lote: deduplicação e resumos.
// ---------------------------------------------------------------------------

test("dedupe do lote pega variações de URL que as extensões arquivadas tratariam como pessoas diferentes", () => {
  const lote = triarLote([
    { nome: "João Silva", cargo: "Gerente", link: "https://www.linkedin.com/in/joao-silva" },
    { nome: "João Silva", cargo: "Gerente", link: "https://www.linkedin.com/in/joao-silva/" },
    { nome: "João Silva", cargo: "Gerente", link: "https://br.linkedin.com/in/joao-silva?trk=x" },
  ]);
  assert.equal(lote.aceitas.length, 1);
  assert.equal(lote.duplicadasNoLote.length, 2);
});

test("duplicadas nunca desaparecem em silêncio — ficam auditáveis", () => {
  const lote = triarLote([
    { nome: "A", cargo: "Gerente", link: "https://www.linkedin.com/in/mesma-pessoa" },
    { nome: "A", cargo: "Gerente", link: "https://www.linkedin.com/in/mesma-pessoa/" },
  ]);
  assert.equal(lote.duplicadasNoLote.length, 1);
  assert.equal(lote.duplicadasNoLote[0].nome, "A");
});

test("resumo por motivo de descarte e por prioridade alimenta a UI de triagem", () => {
  const lote = triarLote([
    { nome: "—", cargo: "—", link: "https://www.linkedin.com/in/x-y" },
    { nome: "Seguir", link: "https://www.linkedin.com/in/z-w" },
    { nome: "Sem link", cargo: "Gerente", link: "" },
    { nome: "João Silva", cargo: "Gerente de Operações", link: "https://www.linkedin.com/in/joao-silva" },
    { nome: "Paula Reis", cargo: "Analista de Recursos Humanos", link: "https://www.linkedin.com/in/paula-reis" },
  ]);
  assert.equal(lote.aceitas.length, 2);
  assert.equal(lote.resumoDescartes.NOME_PLACEHOLDER, 1);
  assert.equal(lote.resumoDescartes.NOME_NAO_E_PESSOA, 1);
  assert.equal(lote.resumoDescartes.SEM_LINKEDIN, 1);
  assert.equal(lote.resumoPrioridades.Alta, 1);
  assert.equal(lote.resumoPrioridades.Descartar, 1);
});

test("triarLote nunca lança com entrada vazia, nula ou linhas malformadas", () => {
  assert.equal(triarLote([]).aceitas.length, 0);
  assert.equal(triarLote(undefined as unknown as LinhaColhida[]).aceitas.length, 0);
  const lote = triarLote([{}, { nome: null, cargo: null, link: null }] as LinhaColhida[]);
  assert.equal(lote.aceitas.length, 0);
  assert.equal(lote.descartadas.length, 2);
});

test("ordenarParaTriagem coloca Alta primeiro e é estável por nome dentro da mesma prioridade", () => {
  const lote = triarLote([
    { nome: "Zulmira Alves", cargo: "Gerente de Operações", link: "https://www.linkedin.com/in/zulmira" },
    { nome: "Paula Reis", cargo: "Analista de Recursos Humanos", link: "https://www.linkedin.com/in/paula-reis" },
    { nome: "Ana Souza", cargo: "Diretora de Manutenção", link: "https://www.linkedin.com/in/ana-souza" },
  ]);
  const ordenadas = ordenarParaTriagem(lote.aceitas);
  assert.equal(ordenadas[0].prioridade, "Alta");
  assert.equal(ordenadas[0].nome, "Ana Souza"); // alfabético dentro de Alta
  assert.equal(ordenadas[1].nome, "Zulmira Alves");
  assert.equal(ordenadas[ordenadas.length - 1].prioridade, "Descartar");
});

test("ordenarParaTriagem não muta o array recebido", () => {
  const lote = triarLote([
    { nome: "Zulmira", cargo: "Analista de RH", link: "https://www.linkedin.com/in/zulmira" },
    { nome: "Ana", cargo: "Diretora de Operações", link: "https://www.linkedin.com/in/ana" },
  ]);
  const antes = lote.aceitas.map((l) => l.nome);
  ordenarParaTriagem(lote.aceitas);
  assert.deepEqual(
    lote.aceitas.map((l) => l.nome),
    antes,
  );
});
