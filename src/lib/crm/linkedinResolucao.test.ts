// ---------------------------------------------------------------------------
// Testes do motor de resolução de identidade (Seções 8, 9, 19, 24, 25 do
// pedido de reconstrução da detecção de contatos) — cobre pontuação
// explicável, as faixas de confiança e, em especial, o CASO REAL
// anonimizado (Seção 25) que motivou esta tarefa.
//
// Rodar: npx tsx --test src/lib/crm/linkedinResolucao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizarUrlLinkedin } from "./linkedinIdentity";
import {
  pontuarCandidato,
  resolverContato,
  classificarNivelPorScore,
  FAIXAS_CONFIANCA,
  type PerfilParaResolucao,
  type CandidatoParaResolucao,
} from "./linkedinResolucao";

function perfilDe(url: string, extra: Partial<PerfilParaResolucao> = {}): PerfilParaResolucao {
  const n = normalizarUrlLinkedin(url);
  return { slugCanonico: n.slugCanonico, chaveComparacao: n.chaveComparacao, nome: null, ...extra };
}

test("classificarNivelPorScore: respeita as 4 faixas (exato >= 95, seguro >= 80, possível >= 40, abaixo = não encontrado)", () => {
  assert.equal(classificarNivelPorScore(100), "exato");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.EXATO_MIN), "exato");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.EXATO_MIN - 1), "seguro");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.SEGURO_MIN), "seguro");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.SEGURO_MIN - 1), "possivel");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.POSSIVEL_MIN), "possivel");
  assert.equal(classificarNivelPorScore(FAIXAS_CONFIANCA.POSSIVEL_MIN - 1), "nao_encontrado");
  assert.equal(classificarNivelPorScore(0), "nao_encontrado");
  assert.equal(classificarNivelPorScore(-100), "nao_encontrado");
});

// ---------------------------------------------------------------------------
// Seção 25 — caso real anonimizado (nomes/IDs fictícios; a estrutura do caso
// — LinkedIn armazenado com encoding diferente, linkedin_normalizado vazio —
// é exatamente a do bug real diagnosticado nesta tarefa).
// ---------------------------------------------------------------------------
test("CASO REAL (anonimizado): perfil 'usuario-junior-12345' com LinkedIn salvo com encoding diferente é reconhecido com confiança EXATA", () => {
  const perfilAtual = "https://www.linkedin.com/in/usuario-junior-12345/";
  const linkedinSalvoNoCrm = "https://www.linkedin.com/in/usuario-j%C3%BAnior-12345"; // mesmo perfil, encoding diferente

  const perfil = perfilDe(perfilAtual, { nome: "Usuário Júnior", cargo: "Analista", empresaTexto: "Empresa Exemplo" });
  const candidato: CandidatoParaResolucao = {
    id: "contato-1",
    nome: "Usuário Júnior",
    cargo: "Analista",
    linkedin: linkedinSalvoNoCrm,
    linkedinNormalizado: null, // ainda não normalizado — caso real
    empresaId: "empresa-1",
    empresaNome: "Empresa Exemplo",
  };

  const decisao = resolverContato(perfil, [candidato]);
  assert.equal(decisao.status, "exact_linkedin");
  assert.equal(decisao.contatoId, "contato-1");
  assert.equal(decisao.pontuacoes[0].nivel, "exato");
  assert.ok(decisao.pontuacoes[0].score >= FAIXAS_CONFIANCA.EXATO_MIN);
  // Nenhum formulário de novo cadastro nem revisão manual — resolvido direto.
  assert.notEqual(decisao.status, "not_found");
  assert.notEqual(decisao.status, "possible_match");
  assert.notEqual(decisao.status, "ambiguous");
});

test("pontuarCandidato: slug_canonico_igual (linkedin_normalizado já preenchido) vale mais que url_normalizada_igual (fallback via linkedin bruto)", () => {
  const perfil = perfilDe("https://www.linkedin.com/in/joao-silva");
  const viaNormalizado = pontuarCandidato(perfil, { id: "a", nome: "João Silva", linkedinNormalizado: "joao-silva" });
  const viaBruto = pontuarCandidato(perfil, { id: "b", nome: "João Silva", linkedin: "https://www.linkedin.com/in/joao-silva/" });
  assert.ok(viaNormalizado.score > viaBruto.score, `${viaNormalizado.score} deveria ser maior que ${viaBruto.score}`);
  assert.equal(viaNormalizado.sinaisPositivos[0].sinal, "slug_canonico_igual");
  assert.equal(viaBruto.sinaisPositivos[0].sinal, "url_normalizada_igual");
});

test("pontuarCandidato: LinkedIn conflitante (candidato tem OUTRO linkedin válido e diferente) é penalizado, nunca ignorado", () => {
  const perfil = perfilDe("https://www.linkedin.com/in/joao-silva", { nome: "João Silva" });
  const resultado = pontuarCandidato(perfil, {
    id: "a",
    nome: "João Silva",
    linkedinNormalizado: "outro-perfil-completamente-diferente",
  });
  assert.ok(resultado.sinaisNegativos.some((s) => s.sinal === "linkedin_conflitante"));
  assert.ok(resultado.score < FAIXAS_CONFIANCA.POSSIVEL_MIN, "conflito de LinkedIn nunca deveria sequer sugerir o candidato");
});

test("resolverContato: NUNCA confirma automaticamente por nome quando há homônimos (Seção 8 — 'nunca usar apenas nome como confirmação automática')", () => {
  const perfil: PerfilParaResolucao = { slugCanonico: null, chaveComparacao: null, nome: "Carlos Souza" };
  const homonimo1: CandidatoParaResolucao = { id: "a", nome: "Carlos Souza", empresaId: "empresa-a" };
  const homonimo2: CandidatoParaResolucao = { id: "b", nome: "Carlos Souza", empresaId: "empresa-b" };
  const decisao = resolverContato(perfil, [homonimo1, homonimo2]);
  assert.equal(decisao.status, "ambiguous");
  assert.equal(decisao.contatoId, null);
  assert.ok(decisao.conflitos.length > 0);
});

test("resolverContato: homônimo ÚNICO (nome forte, sem empresa, sem LinkedIn) vira 'possible_match' — nunca 'not_found', nunca confirma sozinho (Nível F)", () => {
  const perfil: PerfilParaResolucao = { slugCanonico: null, chaveComparacao: null, nome: "Carlos Souza" };
  const candidato: CandidatoParaResolucao = { id: "a", nome: "Carlos Souza" };
  const decisao = resolverContato(perfil, [candidato]);
  assert.equal(decisao.status, "possible_match");
  assert.equal(decisao.contatoId, "a");
});

test("resolverContato: nome + empresa combinados (Nível D/E), único candidato -> correspondência segura", () => {
  const perfil: PerfilParaResolucao = { slugCanonico: null, chaveComparacao: null, nome: "Maria Oliveira", empresaTexto: "Empresa Alfa", cargo: "Gerente de Projetos" };
  const candidato: CandidatoParaResolucao = { id: "a", nome: "Maria Oliveira", empresaId: "e1", empresaNome: "Empresa Alfa", cargo: "Gerente de Projetos Industriais" };
  const decisao = resolverContato(perfil, [candidato]);
  assert.equal(decisao.status, "exact_name_and_company");
  assert.equal(decisao.contatoId, "a");
});

test("resolverContato: nome+empresa com empresa DIVERGENTE nunca confirma — mesmo nome exato em empresas diferentes não é a mesma pessoa", () => {
  const perfil: PerfilParaResolucao = { slugCanonico: null, chaveComparacao: null, nome: "Maria Oliveira", empresaTexto: "Empresa Alfa" };
  const candidato: CandidatoParaResolucao = { id: "a", nome: "Maria Oliveira", empresaId: "e2", empresaNome: "Empresa Beta" };
  const decisao = resolverContato(perfil, [candidato]);
  assert.notEqual(decisao.status, "exact_name_and_company");
  assert.notEqual(decisao.status, "exact_linkedin");
});

test("resolverContato: nenhum candidato -> not_found", () => {
  const perfil = perfilDe("https://www.linkedin.com/in/ninguem-cadastrado", { nome: "Ninguém Cadastrado" });
  const decisao = resolverContato(perfil, []);
  assert.equal(decisao.status, "not_found");
  assert.equal(decisao.contatoId, null);
});

test("resolverContato: e-mail igual é sinal máximo (nível exato), mesmo sem LinkedIn", () => {
  const perfil: PerfilParaResolucao = { slugCanonico: null, chaveComparacao: null, nome: "Pedro Lima", email: "pedro.lima@example.com" };
  const candidato: CandidatoParaResolucao = { id: "a", nome: "Pedro Lima", email: "PEDRO.LIMA@example.com" };
  const decisao = resolverContato(perfil, [candidato]);
  assert.equal(decisao.status, "exact_linkedin"); // via sinal "email_igual", mesmo nível de confiança máxima
  assert.equal(decisao.contatoId, "a");
});
