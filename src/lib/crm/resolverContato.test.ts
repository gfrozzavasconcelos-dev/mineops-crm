// ---------------------------------------------------------------------------
// Testes do resolvedor robusto de contato — ver src/lib/crm/resolverContato.ts.
//
// A regra que precisa ficar provada: NÃO depender de URL idêntica, e NUNCA
// vincular automaticamente quando houver conflito.
//
// Rodar: npx tsx --test src/lib/crm/resolverContato.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolverContato, normalizarTelefoneChave, type ContatoCandidato } from "./resolverContato";

const JOAO: ContatoCandidato = {
  id: "c1",
  nome: "João Silva",
  linkedin: "https://www.linkedin.com/in/joao-silva",
  email: "joao@vale.com",
  telefone: "+55 (31) 98888-7777",
  cargo: "Gerente de Operações",
  empresaNome: "Vale",
};
const ANA: ContatoCandidato = {
  id: "c2",
  nome: "Ana Souza",
  linkedin: "https://www.linkedin.com/in/ana-souza",
  email: "ana@norac.com",
  cargo: "Coordenadora de Manutenção",
  empresaNome: "Norac Foods",
};
const BASE = [JOAO, ANA];

// ---------------------------------------------------------------------------
// Não depender de URL idêntica
// ---------------------------------------------------------------------------

test("URL com querystring, subdomínio e barra final casa com o mesmo contato", () => {
  for (const url of [
    "https://www.linkedin.com/in/joao-silva",
    "https://www.linkedin.com/in/joao-silva/",
    "https://br.linkedin.com/in/joao-silva?trk=abc&originalSubdomain=br",
    "https://www.linkedin.com/in/JOAO-SILVA",
    "linkedin.com/in/joao-silva#foo",
  ]) {
    const r = resolverContato({ linkedin: url, nome: "João Silva" }, BASE);
    assert.equal(r.confianca, "confirmado", `falhou para ${url}`);
    assert.equal(r.contatoId, "c1");
    assert.equal(r.exigeConfirmacao, false);
  }
});

test("sem LinkedIn, o e-mail identifica sozinho", () => {
  const r = resolverContato({ email: "JOAO@VALE.COM", nome: "João Silva" }, BASE);
  assert.equal(r.confianca, "confirmado");
  assert.equal(r.contatoId, "c1");
});

test("telefone com DDI e formatação diferente ainda casa", () => {
  const r = resolverContato({ telefone: "31988887777", nome: "João Silva" }, BASE);
  assert.ok(r.candidatos.length > 0);
  assert.equal(r.candidatos[0].contatoId, "c1");
  assert.match(r.candidatos[0].evidencias.join(" "), /telefone/);
});

test("nome + empresa identifica quando não há LinkedIn nem e-mail", () => {
  const r = resolverContato({ nome: "João Silva", empresaNome: "VALE S.A." }, BASE);
  assert.equal(r.candidatos[0].contatoId, "c1");
  assert.equal(r.confianca, "provavel", "nome+empresa não é forte o bastante para automático");
  assert.equal(r.exigeConfirmacao, true);
});

// ---------------------------------------------------------------------------
// Conflito bloqueia o automático
// ---------------------------------------------------------------------------

test("slug igual com nome totalmente diferente NÃO vincula automaticamente", () => {
  // Perfil reciclado ou colagem errada — sobrescrever a pessoa errada é pior
  // do que pedir confirmação.
  const r = resolverContato(
    { linkedin: "https://www.linkedin.com/in/joao-silva", nome: "Roberto Carvalho Neto" },
    BASE,
  );
  assert.equal(r.contatoId, null);
  assert.equal(r.exigeConfirmacao, true);
  assert.match(r.candidatos[0].conflitos.join(" "), /nome completamente diferente/);
});

test("e-mail divergente vira conflito e bloqueia", () => {
  const r = resolverContato(
    {
      linkedin: "https://www.linkedin.com/in/joao-silva",
      nome: "João Silva",
      email: "outro@x.com",
    },
    BASE,
  );
  assert.equal(r.contatoId, null);
  assert.equal(r.exigeConfirmacao, true);
  assert.match(r.candidatos[0].conflitos.join(" "), /e-mail diferente/);
});

test("empresa diferente é conflito registrado, não vínculo silencioso", () => {
  const r = resolverContato(
    {
      linkedin: "https://www.linkedin.com/in/joao-silva",
      nome: "João Silva",
      empresaNome: "Outra Mineradora",
    },
    BASE,
  );
  assert.equal(r.contatoId, null);
  assert.match(r.candidatos[0].conflitos.join(" "), /empresa diferente/);
});

test("dois contatos igualmente plausíveis = ambíguo, nunca escolhe", () => {
  const gemeos: ContatoCandidato[] = [
    { id: "a", nome: "Carlos Lima", empresaNome: "Vale" },
    { id: "b", nome: "Carlos Lima", empresaNome: "Vale" },
  ];
  const r = resolverContato({ nome: "Carlos Lima", empresaNome: "Vale" }, gemeos);
  assert.equal(r.confianca, "ambiguo");
  assert.equal(r.contatoId, null);
  assert.equal(r.exigeConfirmacao, true);
  assert.equal(r.candidatos.length, 2);
});

// ---------------------------------------------------------------------------
// Não encontrar é resposta válida
// ---------------------------------------------------------------------------

test("perfil desconhecido não inventa candidato", () => {
  const r = resolverContato(
    { linkedin: "https://www.linkedin.com/in/pessoa-nova-123", nome: "Pessoa Nova" },
    BASE,
  );
  assert.equal(r.confianca, "nao_encontrado");
  assert.equal(r.candidatos.length, 0);
  assert.equal(r.exigeConfirmacao, false);
});

test("base vazia devolve não encontrado sem quebrar", () => {
  const r = resolverContato({ nome: "Qualquer" }, []);
  assert.equal(r.confianca, "nao_encontrado");
});

test("perfil sem nenhum sinal não casa com ninguém", () => {
  const r = resolverContato({}, BASE);
  assert.equal(r.confianca, "nao_encontrado");
});

test("cargo igual sozinho nunca identifica", () => {
  const r = resolverContato({ cargo: "Gerente de Operações" }, BASE);
  assert.equal(r.confianca, "nao_encontrado", "cargo não é identidade");
});

// ---------------------------------------------------------------------------
// Evidência sempre presente
// ---------------------------------------------------------------------------

test("todo candidato traz evidência legível e score válido", () => {
  const r = resolverContato(
    { linkedin: "https://www.linkedin.com/in/joao-silva", nome: "João Silva" },
    BASE,
  );
  for (const c of r.candidatos) {
    assert.ok(c.evidencias.length > 0, "candidato sem evidência");
    assert.ok(c.score > 0 && c.score <= 1);
  }
});

test("normalizarTelefoneChave compara pelos 8 últimos dígitos", () => {
  assert.equal(normalizarTelefoneChave("+55 (31) 98888-7777"), "88887777");
  assert.equal(normalizarTelefoneChave("31988887777"), "88887777");
  assert.equal(normalizarTelefoneChave("123"), null, "curto demais não vira chave");
  assert.equal(normalizarTelefoneChave(null), null);
});
