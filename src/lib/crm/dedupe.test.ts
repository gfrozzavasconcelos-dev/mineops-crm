// ---------------------------------------------------------------------------
// Testes focados nas normalizações usadas para reconhecer um contato já
// cadastrado (LinkedIn/nome/e-mail) — cobre em especial `extrairSlugLinkedin`
// (nova nesta tarefa), pois é a chave gravada em `contatos.linkedin_normalizado`
// no momento da importação (scripts/import-contatos.ts), a mesma coluna que a
// extensão Chrome usa para reconhecer um contato já cadastrado (ver
// "LinkedIn Profile Extension/linkedin-utils.js": normalizeLinkedinUrl + extrairSlugLinkedin).
// Os vetores de teste abaixo espelham os de "LinkedIn Profile Extension/linkedin-utils.test.mjs"
// de propósito — as duas implementações precisam concordar bit a bit.
//
// Rodar: npx tsx --test src/lib/crm/dedupe.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  extrairSlugLinkedin,
  normalizeLinkedinUrl,
  normalizeNomeChave,
  normalizeEmailChave,
  normalizarServicosProduto,
  analisarContatosParaImportar,
} from "./dedupe";

test("extrairSlugLinkedin retorna só o slug, sem protocolo/domínio/query/barra final, em minúsculas", () => {
  assert.equal(
    extrairSlugLinkedin("https://www.linkedin.com/in/Nome-Pessoa/?trk=abc"),
    "nome-pessoa",
  );
  assert.equal(extrairSlugLinkedin("https://linkedin.com/in/nome-pessoa/"), "nome-pessoa");
  assert.equal(extrairSlugLinkedin("https://www.linkedin.com/in/nome-pessoa"), "nome-pessoa");
  assert.equal(
    extrairSlugLinkedin("https://www.linkedin.com/in/nome-pessoa#section"),
    "nome-pessoa",
  );
});

test("extrairSlugLinkedin: duas variações de formato da MESMA URL normalizam para o mesmo slug (achado real do bug)", () => {
  const a = extrairSlugLinkedin("https://www.linkedin.com/in/joao-silva/");
  const b = extrairSlugLinkedin("https://linkedin.com/in/JOAO-SILVA?trk=nav");
  assert.equal(a, b);
  assert.equal(a, "joao-silva");
});

test("extrairSlugLinkedin: retorna null para qualquer URL que não seja perfil de pessoa (empresa, domínio errado, inválida)", () => {
  assert.equal(extrairSlugLinkedin("https://www.linkedin.com/company/ec-projetos"), null);
  assert.equal(extrairSlugLinkedin("https://www.google.com/in/nome-pessoa"), null);
  assert.equal(extrairSlugLinkedin(""), null);
  assert.equal(extrairSlugLinkedin(null), null);
  assert.equal(extrairSlugLinkedin(undefined), null);
  assert.equal(extrairSlugLinkedin("não é uma url"), null);
});

test("normalizeLinkedinUrl (dedupe da tela /importar): delega ao normalizador canônico — devolve a chave agressiva de comparação", () => {
  assert.equal(normalizeLinkedinUrl("https://www.linkedin.com/in/joao-silva/"), "joaosilva");
  assert.equal(normalizeLinkedinUrl("http://linkedin.com/in/joao-silva"), "joaosilva");
});

test("normalizeLinkedinUrl: encoding diferente da MESMA URL normaliza para a mesma chave (achado real do bug — ver linkedinIdentity.ts)", () => {
  const codificado = normalizeLinkedinUrl(
    "https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231",
  );
  const decodificado = normalizeLinkedinUrl(
    "https://www.linkedin.com/in/adilson-júnior-5941b2231/",
  );
  assert.equal(codificado, decodificado);
  assert.equal(codificado, "adilsonjunior5941b2231");
});

test("normalizeLinkedinUrl: retorna null para valor vazio", () => {
  assert.equal(normalizeLinkedinUrl(null), null);
  assert.equal(normalizeLinkedinUrl(""), null);
  assert.equal(normalizeLinkedinUrl("   "), null);
});

test("normalizeNomeChave remove acentos, baixa a caixa e colapsa espaços", () => {
  assert.equal(normalizeNomeChave("João  da   Silva"), "joao da silva");
  assert.equal(normalizeNomeChave("JOÃO DA SILVA"), "joao da silva");
});

test("normalizeEmailChave só faz trim + lowercase (nunca reescreve o e-mail)", () => {
  assert.equal(normalizeEmailChave(" Fulano@Exemplo.com "), "fulano@exemplo.com");
  assert.equal(normalizeEmailChave(null), null);
});

test("analisarContatosParaImportar: reconhece contato existente por LinkedIn mesmo com URL em formato diferente", () => {
  const resultado = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: "João Silva",
        linkedin: "https://linkedin.com/in/joao-silva?trk=x",
        email: null,
        empresaId: "e1",
      },
    ],
    [
      {
        id: "c1",
        nome: "João Silva",
        linkedin: "https://www.linkedin.com/in/joao-silva/",
        email: null,
        empresa_id: "e1",
      },
    ],
  );
  assert.equal(resultado[0].acao, "existente");
  assert.equal(resultado[0].metodo, "linkedin");
  assert.equal(resultado[0].contatoExistenteId, "c1");
});

test("analisarContatosParaImportar: reconhece contato existente mesmo com encoding diferente entre CSV e CRM (Seção 17/26 — achado real do bug)", () => {
  const resultado = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: "Adilson Júnior",
        linkedin: "https://www.linkedin.com/in/adilson-júnior-5941b2231/",
        email: null,
        empresaId: "e1",
      },
    ],
    [
      {
        id: "c1",
        nome: "Adilson Júnior",
        linkedin: "https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231",
        email: null,
        empresa_id: "e1",
      },
    ],
  );
  assert.equal(
    resultado[0].acao,
    "existente",
    "nunca deveria criar um duplicado só por causa do encoding diferente",
  );
  assert.equal(resultado[0].metodo, "linkedin");
  assert.equal(resultado[0].contatoExistenteId, "c1");
});

test("analisarContatosParaImportar: fallback nome+empresa só quando LinkedIn/e-mail estão ausentes", () => {
  const resultado = analisarContatosParaImportar(
    [{ linha: 2, nome: "Maria Souza", linkedin: null, email: null, empresaId: "e1" }],
    [{ id: "c2", nome: "Maria Souza", linkedin: null, email: null, empresa_id: "e1" }],
  );
  assert.equal(resultado[0].acao, "existente");
  assert.equal(resultado[0].metodo, "nome+empresa");
});

test("analisarContatosParaImportar: nunca casa nome+empresa entre empresas diferentes (evita falso positivo entre homônimos)", () => {
  const resultado = analisarContatosParaImportar(
    [{ linha: 2, nome: "Maria Souza", linkedin: null, email: null, empresaId: "e-outra" }],
    [{ id: "c2", nome: "Maria Souza", linkedin: null, email: null, empresa_id: "e1" }],
  );
  assert.equal(resultado[0].acao, "novo");
});

test("analisarContatosParaImportar: marca ambíguo quando 2+ contatos já cadastrados batem no mesmo critério (nunca escolhe um sozinho)", () => {
  const resultado = analisarContatosParaImportar(
    [{ linha: 2, nome: "Homonimo", linkedin: null, email: null, empresaId: "e1" }],
    [
      { id: "c1", nome: "Homonimo", linkedin: null, email: null, empresa_id: "e1" },
      { id: "c2", nome: "Homonimo", linkedin: null, email: null, empresa_id: "e1" },
    ],
  );
  assert.equal(resultado[0].acao, "ambiguo");
});

test("analisarContatosParaImportar: mesmo LinkedIn cadastrado em OUTRA empresa vira 'conflito' (nunca troca a empresa sozinho)", () => {
  const resultado = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: "Ana Paula",
        linkedin: "https://linkedin.com/in/ana-paula",
        email: null,
        empresaId: "e-nova",
      },
    ],
    [
      {
        id: "c1",
        nome: "Ana Paula",
        linkedin: "https://linkedin.com/in/ana-paula",
        email: null,
        empresa_id: "e-antiga",
      },
    ],
  );
  assert.equal(resultado[0].acao, "conflito");
  assert.equal(resultado[0].contatoExistenteId, "c1");
});

test("analisarContatosParaImportar: mesmo LinkedIn na MESMA empresa continua 'existente' (não é conflito)", () => {
  const resultado = analisarContatosParaImportar(
    [
      {
        linha: 2,
        nome: "Ana Paula",
        linkedin: "https://linkedin.com/in/ana-paula",
        email: null,
        empresaId: "e1",
      },
    ],
    [
      {
        id: "c1",
        nome: "Ana Paula",
        linkedin: "https://linkedin.com/in/ana-paula",
        email: null,
        empresa_id: "e1",
      },
    ],
  );
  assert.equal(resultado[0].acao, "existente");
});

test("normalizarServicosProduto: aceita SIMUL8/Consultoria em qualquer caixa e sempre persiste a grafia oficial", () => {
  assert.deepEqual(normalizarServicosProduto("simul8"), { valores: ["SIMUL8"], invalidos: [] });
  assert.deepEqual(normalizarServicosProduto("SIMUL8"), { valores: ["SIMUL8"], invalidos: [] });
  assert.deepEqual(normalizarServicosProduto("Simul8"), { valores: ["SIMUL8"], invalidos: [] });
  assert.deepEqual(normalizarServicosProduto("consultoria"), {
    valores: ["Consultoria"],
    invalidos: [],
  });
  assert.deepEqual(normalizarServicosProduto("CONSULTORIA"), {
    valores: ["Consultoria"],
    invalidos: [],
  });
});

test("normalizarServicosProduto: célula vazia é válida (sem definição) e nunca marca inválido", () => {
  assert.deepEqual(normalizarServicosProduto(null), { valores: [], invalidos: [] });
  assert.deepEqual(normalizarServicosProduto(undefined), { valores: [], invalidos: [] });
  assert.deepEqual(normalizarServicosProduto("   "), { valores: [], invalidos: [] });
});

test("normalizarServicosProduto: valor não reconhecido vai para invalidos e nunca inventa um valor aproximado", () => {
  const r = normalizarServicosProduto("Software");
  assert.deepEqual(r.valores, []);
  assert.deepEqual(r.invalidos, ["Software"]);
});

test("normalizarServicosProduto: aceita múltiplos valores separados por ; ou , em qualquer ordem, sempre devolve na ordem oficial", () => {
  assert.deepEqual(normalizarServicosProduto("SIMUL8; Consultoria"), {
    valores: ["SIMUL8", "Consultoria"],
    invalidos: [],
  });
  assert.deepEqual(normalizarServicosProduto("Consultoria; SIMUL8"), {
    valores: ["SIMUL8", "Consultoria"],
    invalidos: [],
  });
  assert.deepEqual(normalizarServicosProduto("SIMUL8, Consultoria"), {
    valores: ["SIMUL8", "Consultoria"],
    invalidos: [],
  });
  assert.deepEqual(normalizarServicosProduto("consultoria;simul8"), {
    valores: ["SIMUL8", "Consultoria"],
    invalidos: [],
  });
});

test("normalizarServicosProduto: nunca duplica quando o mesmo valor aparece 2x na célula", () => {
  assert.deepEqual(normalizarServicosProduto("SIMUL8; SIMUL8"), {
    valores: ["SIMUL8"],
    invalidos: [],
  });
});

test("normalizarServicosProduto: mistura de valor válido e inválido preserva o válido e reporta o inválido", () => {
  const r = normalizarServicosProduto("SIMUL8; Software");
  assert.deepEqual(r.valores, ["SIMUL8"]);
  assert.deepEqual(r.invalidos, ["Software"]);
});
