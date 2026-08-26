// ---------------------------------------------------------------------------
// Testes da classificação pura de importação mínima de contatos (nome,
// cargo, empresa, e-mail e/ou telefone) usada por
// scripts/import-contatos.ts --minimo. Cobre os 22 cenários pedidos na
// tarefa. Nenhum teste aqui toca rede/Supabase — só a função pura
// classificarLoteMinimo() e seus normalizadores.
//
// Rodar: npx tsx --test src/lib/crm/importMinimo.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  classificarLoteMinimo,
  normalizarEmailMinimo,
  normalizarTelefoneMinimo,
  normalizarEmpresaMinimo,
  nomesMuitoDiferentes,
  resolverCabecalhosMinimo,
  type LinhaBrutaMinima,
  type ContatoExistenteMinimo,
  type EmpresaExistenteMinima,
  type ResultadoLinhaMinima,
} from "./importMinimo";

function linha(over: Partial<LinhaBrutaMinima>): LinhaBrutaMinima {
  return {
    linha: 1,
    arquivoOrigem: "teste.csv",
    nome: "",
    cargo: "",
    empresa: "",
    email: "",
    telefone: "",
    ...over,
  };
}

// Helpers de type-narrowing tipado (sem `as any`) — cada um afirma o `tipo`
// esperado via assert.equal (falha com mensagem clara se for outro) e devolve
// o valor já estreitado para o subtipo correspondente.
function comoNovo(r: ResultadoLinhaMinima) {
  assert.equal(r.tipo, "novo");
  if (r.tipo !== "novo") throw new Error("inalcançável");
  return r;
}
function comoAtualizacao(r: ResultadoLinhaMinima) {
  assert.equal(r.tipo, "atualizacao");
  if (r.tipo !== "atualizacao") throw new Error("inalcançável");
  return r;
}
function comoBloqueado(r: ResultadoLinhaMinima) {
  assert.equal(r.tipo, "bloqueado");
  if (r.tipo !== "bloqueado") throw new Error("inalcançável");
  return r;
}

// (1) importa nome
test("classificarLoteMinimo: contato novo carrega o nome normalizado", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "  Ana   Paula  Souza ", email: "ana@empresa.com" })],
    [],
    [],
  );
  assert.equal(resultados.length, 1);
  assert.equal(comoNovo(resultados[0]).nome, "Ana Paula Souza");
});

// (2) importa cargo
test("classificarLoteMinimo: contato novo carrega o cargo normalizado", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", cargo: "  Gerente   de Operações ", email: "ana@empresa.com" })],
    [],
    [],
  );
  assert.equal(comoNovo(resultados[0]).cargo, "Gerente de Operações");
});

// (3) importa empresa (vínculo com empresa existente, e caso de empresa nova)
test("classificarLoteMinimo: contato novo vincula empresa já existente (case-insensitive)", () => {
  const empresas: EmpresaExistenteMinima[] = [{ id: "emp-1", nome: "Vale" }];
  const { resultados, empresasNovas } = classificarLoteMinimo(
    [linha({ nome: "Ana", empresa: "  vale  ", email: "ana@empresa.com" })],
    [],
    empresas,
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.empresaId, "emp-1");
  assert.equal(r.empresaNovaNome, null);
  assert.deepEqual(empresasNovas, []);
});

test("classificarLoteMinimo: empresa sem correspondência segura entra em empresasNovas com a grafia original", () => {
  const { resultados, empresasNovas } = classificarLoteMinimo(
    [linha({ nome: "Ana", empresa: "Cummins Brasil", email: "ana@empresa.com" })],
    [],
    [],
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.empresaId, null);
  assert.equal(r.empresaNovaNome, "Cummins Brasil");
  assert.deepEqual(empresasNovas, ["Cummins Brasil"]);
});

test("classificarLoteMinimo: campo empresa vazio nunca cria 'Sem Empresa Cadastrada'", () => {
  const { resultados, empresasNovas } = classificarLoteMinimo(
    [linha({ nome: "Ana", empresa: "", email: "ana@empresa.com" })],
    [],
    [],
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.empresaId, null);
  assert.equal(r.empresaNovaNome, null);
  assert.deepEqual(empresasNovas, []);
});

// (4) importa e-mail
test("classificarLoteMinimo: contato novo carrega o e-mail normalizado (trim + lowercase)", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", email: "  ANA@Empresa.COM  " })],
    [],
    [],
  );
  assert.equal(comoNovo(resultados[0]).email, "ana@empresa.com");
});

// (5) importa telefone
test("classificarLoteMinimo: contato novo carrega o telefone (versão legível preservada)", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", telefone: "+55 (11) 99999-8888" })],
    [],
    [],
  );
  assert.equal(comoNovo(resultados[0]).telefone, "+55 (11) 99999-8888");
});

// (6) aceita contato com somente e-mail
test("classificarLoteMinimo: aceita contato só com e-mail (sem telefone)", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", email: "ana@empresa.com" })],
    [],
    [],
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.email, "ana@empresa.com");
  assert.equal(r.telefone, null);
});

// (7) aceita contato com somente telefone
test("classificarLoteMinimo: aceita contato só com telefone (sem e-mail)", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", telefone: "11999998888" })],
    [],
    [],
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.telefone, "11999998888");
  assert.equal(r.email, null);
});

// (8) bloqueia contato sem e-mail e telefone
test("classificarLoteMinimo: bloqueia contato sem e-mail e sem telefone", () => {
  const { resultados } = classificarLoteMinimo([linha({ nome: "Ana" })], [], []);
  assert.equal(comoBloqueado(resultados[0]).motivo, "sem_dado_de_contato");
});

test("classificarLoteMinimo: e-mail inválido é descartado, mas telefone válido ainda salva o registro", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", email: "nao-e-email", telefone: "11999998888" })],
    [],
    [],
  );
  const r = comoNovo(resultados[0]);
  assert.equal(r.email, null);
  assert.equal(r.telefone, "11999998888");
});

// (9) deduplica por e-mail
test("classificarLoteMinimo: e-mail já cadastrado vira atualização, nunca um novo contato", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com" })],
    existentes,
    [],
  );
  const r = comoAtualizacao(resultados[0]);
  assert.equal(r.contatoExistenteId, "c-1");
  assert.equal(r.nivelConfianca, "email");
});

// (10) deduplica por telefone
test("classificarLoteMinimo: telefone já cadastrado (sem e-mail) vira atualização por telefone", () => {
  // empresa_id diferente do que a linha do CSV resolveria (CSV não informa empresa) garante que
  // a chave nome+empresa NÃO coincida por acidente — isolando o match como sendo só por telefone.
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: null,
      telefone: "11999998888",
      cargo: null,
      empresa_id: "emp-999",
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", telefone: "11999998888" })],
    existentes,
    [],
  );
  const r = comoAtualizacao(resultados[0]);
  assert.equal(r.contatoExistenteId, "c-1");
  assert.equal(r.nivelConfianca, "telefone");
});

test("classificarLoteMinimo: telefone com código de país no CSV não casa com o mesmo número salvo sem código de país (nunca inventa/remove código de país na comparação)", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: null,
      telefone: "11999998888",
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", telefone: "+55 11 99999-8888" })],
    existentes,
    [],
  );
  // Cai para nome+empresa (ambos sem empresa) em vez de telefone — comportamento correto, não um bug:
  // comparar telefones com/sem DDI exigiria inventar/normalizar código de país, o que a tarefa proíbe.
  assert.equal(comoAtualizacao(resultados[0]).nivelConfianca, "nome_empresa");
});

// (11) deduplica por nome + empresa
test("classificarLoteMinimo: nome + empresa já cadastrados (sem e-mail/telefone em comum) vira atualização", () => {
  const empresas: EmpresaExistenteMinima[] = [{ id: "emp-1", nome: "Vale" }];
  const existentes: ContatoExistenteMinimo[] = [
    { id: "c-1", nome: "Ana Souza", email: null, telefone: null, cargo: null, empresa_id: "emp-1" },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", empresa: "Vale", email: "novo-email-ana@empresa.com" })],
    existentes,
    empresas,
  );
  const r = comoAtualizacao(resultados[0]);
  assert.equal(r.contatoExistenteId, "c-1");
  assert.equal(r.nivelConfianca, "nome_empresa");
});

test("classificarLoteMinimo: mesmo nome em empresas diferentes NÃO deduplica automaticamente", () => {
  const empresas: EmpresaExistenteMinima[] = [
    { id: "emp-1", nome: "Vale" },
    { id: "emp-2", nome: "Samarco" },
  ];
  const existentes: ContatoExistenteMinimo[] = [
    { id: "c-1", nome: "Ana Souza", email: null, telefone: null, cargo: null, empresa_id: "emp-1" },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", empresa: "Samarco", email: "ana.samarco@empresa.com" })],
    existentes,
    empresas,
  );
  comoNovo(resultados[0]);
});

// (12) não duplica contato existente (duas linhas do lote apontando pro mesmo e-mail cadastrado)
test("classificarLoteMinimo: duas linhas do lote com o mesmo e-mail já cadastrado geram 2 atualizações, nunca uma criação", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [
      linha({ linha: 2, nome: "Ana Souza", email: "ana@empresa.com", arquivoOrigem: "a.csv" }),
      linha({ linha: 5, nome: "Ana Souza", email: "ana@empresa.com", arquivoOrigem: "b.csv" }),
    ],
    existentes,
    [],
  );
  assert.equal(resultados.length, 2);
  resultados.forEach(comoAtualizacao);
});

test("classificarLoteMinimo: duas linhas do lote com o mesmo e-mail (nenhuma no banco) mesclam num único 'novo'", () => {
  const { resultados } = classificarLoteMinimo(
    [
      linha({
        linha: 2,
        nome: "Ana Souza",
        email: "ana@empresa.com",
        cargo: "",
        arquivoOrigem: "a.csv",
      }),
      linha({
        linha: 9,
        nome: "Ana Souza",
        email: "ana@empresa.com",
        cargo: "Gerente",
        arquivoOrigem: "b.csv",
      }),
    ],
    [],
    [],
  );
  const novos = resultados.filter((r) => r.tipo === "novo");
  const mesclados = resultados.filter((r) => r.tipo === "mesclado_no_lote");
  assert.equal(novos.length, 1);
  assert.equal(mesclados.length, 1);
  assert.equal(comoNovo(novos[0]).cargo, "Gerente"); // campo vindo da 2ª linha completa o que a 1ª não tinha
});

// (13) preenche e-mail vazio
test("classificarLoteMinimo: contato existente sem e-mail recebe o e-mail do CSV em camposAPreencher", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: null,
      telefone: "11999998888",
      cargo: "Gerente",
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", telefone: "11999998888", email: "ana@empresa.com" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.email, "ana@empresa.com");
});

// (14) preenche telefone vazio
test("classificarLoteMinimo: contato existente sem telefone recebe o telefone do CSV em camposAPreencher", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: "Gerente",
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", telefone: "11999998888" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.telefone, "11999998888");
});

// (15) preenche cargo vazio
test("classificarLoteMinimo: contato existente sem cargo recebe o cargo do CSV em camposAPreencher", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", cargo: "Gerente de Operações" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.cargo, "Gerente de Operações");
});

test("classificarLoteMinimo: cargo placeholder '—' também é tratado como vazio para preenchimento", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: "—",
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", cargo: "Gerente" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.cargo, "Gerente");
});

// (16) vincula empresa quando vazia
test("classificarLoteMinimo: contato existente sem empresa recebe o vínculo quando o CSV tem empresa segura", () => {
  const empresas: EmpresaExistenteMinima[] = [{ id: "emp-1", nome: "Vale" }];
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", empresa: "Vale" })],
    existentes,
    empresas,
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.empresa_id, "emp-1");
});

test("classificarLoteMinimo: contato existente sem empresa NÃO recebe vínculo quando a empresa do CSV é nova (sem correspondência segura)", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", empresa: "Empresa Nunca Vista" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.empresa_id, undefined);
});

// (17) não sobrescreve dado existente
test("classificarLoteMinimo: contato existente com e-mail já preenchido nunca é sobrescrito por outro e-mail do CSV", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana.antigo@empresa.com",
      telefone: "11999998888",
      cargo: "Gerente",
      empresa_id: null,
    },
  ];
  // dedup encontra o contato por telefone (o e-mail do CSV é diferente do já cadastrado)
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", telefone: "11999998888", email: "outro-email@empresa.com" })],
    existentes,
    [],
  );
  assert.equal(comoAtualizacao(resultados[0]).camposAPreencher.email, undefined);
});

test("classificarLoteMinimo: contato existente com cargo/telefone já preenchidos permanece sem nenhum campo a preencher", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: "11999998888",
      cargo: "Gerente",
      empresa_id: "emp-1",
    },
  ];
  const empresas: EmpresaExistenteMinima[] = [{ id: "emp-1", nome: "Vale" }];
  const { resultados } = classificarLoteMinimo(
    [
      linha({
        nome: "Ana Souza",
        email: "ana@empresa.com",
        telefone: "11888887777",
        cargo: "Outro cargo",
        empresa: "Vale",
      }),
    ],
    existentes,
    empresas,
  );
  assert.deepEqual(comoAtualizacao(resultados[0]).camposAPreencher, {});
});

// (18) não altera status / (19) não altera área / (20) não altera observações
test("classificarLoteMinimo: nenhum resultado (novo ou atualização) contém status, área, prioridade ou observações", () => {
  const empresas: EmpresaExistenteMinima[] = [{ id: "emp-1", nome: "Vale" }];
  const existentes: ContatoExistenteMinimo[] = [
    { id: "c-1", nome: "Ana Souza", email: null, telefone: null, cargo: null, empresa_id: null },
  ];
  const { resultados } = classificarLoteMinimo(
    [
      linha({ nome: "Ana Souza", email: "ana@empresa.com" }),
      linha({ linha: 2, nome: "Bruno Lima", email: "bruno@empresa.com", empresa: "Vale" }),
    ],
    existentes,
    empresas,
  );
  for (const r of resultados) {
    const chaves = Object.keys(r).concat(
      r.tipo === "atualizacao" ? Object.keys(r.camposAPreencher) : [],
    );
    for (const proibido of [
      "status",
      "area",
      "área",
      "prioridade",
      "observacoes",
      "observações",
      "fonte",
      "tags",
    ]) {
      assert.equal(
        chaves.includes(proibido),
        false,
        `campo "${proibido}" não deveria aparecer em um resultado de ${r.tipo}`,
      );
    }
  }
});

// (21) não cria tarefa — nenhum tipo de resultado desta classificação tem qualquer relação com tarefas/follow-up/próxima ação.
test("classificarLoteMinimo: nenhum tipo de resultado referencia tarefa, follow-up ou próxima ação", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana", email: "ana@empresa.com" })],
    [],
    [],
  );
  const serializado = JSON.stringify(resultados).toLowerCase();
  for (const termo of ["tarefa", "task", "followup", "follow-up", "proximaacao", "próxima ação"]) {
    assert.equal(serializado.includes(termo.toLowerCase()), false);
  }
});

// Conflitos explícitos (Seção 4)
test("classificarLoteMinimo: e-mail e telefone apontando para contatos diferentes é bloqueado como conflito", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "ana@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
    {
      id: "c-2",
      nome: "Ana Souza",
      email: null,
      telefone: "11999998888",
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "ana@empresa.com", telefone: "11999998888" })],
    existentes,
    [],
  );
  assert.equal(comoBloqueado(resultados[0]).motivo, "email_e_telefone_em_contatos_diferentes");
});

test("classificarLoteMinimo: e-mail já cadastrado ligado a nome muito diferente é bloqueado como conflito", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ricardo Almeida",
      email: "contato@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Fernanda Torres", email: "contato@empresa.com" })],
    existentes,
    [],
  );
  assert.equal(comoBloqueado(resultados[0]).motivo, "email_associado_a_nome_muito_diferente");
});

test("classificarLoteMinimo: e-mail já ambíguo no banco (2+ contatos com o mesmo e-mail) é bloqueado", () => {
  const existentes: ContatoExistenteMinimo[] = [
    {
      id: "c-1",
      nome: "Ana Souza",
      email: "duplicado@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
    {
      id: "c-2",
      nome: "Ana Souza Silva",
      email: "duplicado@empresa.com",
      telefone: null,
      cargo: null,
      empresa_id: null,
    },
  ];
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "Ana Souza", email: "duplicado@empresa.com" })],
    existentes,
    [],
  );
  assert.equal(comoBloqueado(resultados[0]).motivo, "email_ja_ambiguo_no_banco");
});

test("classificarLoteMinimo: bloqueia linha sem nome, mesmo com e-mail válido", () => {
  const { resultados } = classificarLoteMinimo(
    [linha({ nome: "  ", email: "ana@empresa.com" })],
    [],
    [],
  );
  assert.equal(comoBloqueado(resultados[0]).motivo, "nome_ausente");
});

// Normalizadores individuais
test("normalizarEmailMinimo: trim + lowercase + valida formato", () => {
  assert.deepEqual(normalizarEmailMinimo("  Ana@Empresa.COM "), {
    valor: "ana@empresa.com",
    valido: true,
  });
  assert.deepEqual(normalizarEmailMinimo("nao-e-email"), { valor: "nao-e-email", valido: false });
  assert.deepEqual(normalizarEmailMinimo(""), { valor: null, valido: false });
});

test("normalizarTelefoneMinimo: preserva versão legível, gera chave só com dígitos/+, valida por tamanho", () => {
  const r = normalizarTelefoneMinimo("+55 (11) 99999-8888");
  assert.equal(r.legivel, "+55 (11) 99999-8888");
  assert.equal(r.chave, "+5511999998888");
  assert.equal(r.valido, true);
  assert.equal(normalizarTelefoneMinimo("123").valido, false);
  assert.deepEqual(normalizarTelefoneMinimo(""), { legivel: null, chave: null, valido: false });
});

test("normalizarEmpresaMinimo: trim + colapsa espaços, chave em minúsculas, nunca inventa nome para campo vazio", () => {
  assert.deepEqual(normalizarEmpresaMinimo("  União   Química "), {
    exibicao: "União Química",
    chave: "união química",
  });
  assert.deepEqual(normalizarEmpresaMinimo(""), { exibicao: null, chave: null });
});

test("nomesMuitoDiferentes: verdadeiro só quando não há nenhuma palavra significativa em comum", () => {
  assert.equal(nomesMuitoDiferentes("Ana Paula Souza", "Ana Souza"), false);
  assert.equal(nomesMuitoDiferentes("Ricardo Almeida", "Fernanda Torres"), true);
  assert.equal(nomesMuitoDiferentes("Ana", ""), false); // dado insuficiente nunca é "muito diferente"
});

test("nomesMuitoDiferentes: nunca diverge por acentuação (bug real corrigido — reexportado de identidadeNome.ts)", () => {
  // Antes desta correção, importMinimo.ts tinha sua própria implementação sem
  // remoção de acento — "José Silva" x "Jose Silva" batia como "muito
  // diferentes" aqui, mesmo sendo o mesmo nome, porque "josé" !== "jose".
  assert.equal(nomesMuitoDiferentes("José Silva", "Jose Silva"), false);
});

test("resolverCabecalhosMinimo: reconhece variações de nome de coluna (PT/EN, com/sem acento e hífen)", () => {
  const headers = ["Nome", "Função", "Empresa", "E-mail", "Celular", "País", "Observações"];
  const r = resolverCabecalhosMinimo(headers);
  assert.equal(r.nome, "Nome");
  assert.equal(r.cargo, "Função");
  assert.equal(r.empresa, "Empresa");
  assert.equal(r.email, "E-mail");
  assert.equal(r.telefone, "Celular");
});

test("resolverCabecalhosMinimo: cabeçalho ausente vira null, nunca lança", () => {
  const r = resolverCabecalhosMinimo(["Apenas Uma Coluna Qualquer"]);
  assert.equal(r.nome, null);
  assert.equal(r.email, null);
});
