// ---------------------------------------------------------------------------
// Segmentação comercial dos Indicadores (2026-09-05) — Serviço/Produto, Setor,
// Cargo/Função e Senioridade. Trava a semântica OU-dentro / E-entre, o fato de
// nenhuma dimensão inventar dado (setor de contato sem empresa, cargo de texto
// livre) e — depois da correção de semântica — que Cargo/Função e Senioridade
// são EIXOS SEPARADOS, nunca sinônimos.
//
// Rodar: npx tsx --test src/lib/crm/segmentacaoIndicadores.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SEGMENTACAO_VAZIA,
  alternarSegmentacao,
  chipsSegmentacao,
  contarFiltrosSegmentacaoAtivos,
  contatoPassaNaSegmentacao,
  filtrarContatosPorSegmentacao,
  haSegmentacaoAtiva,
  lerSegmentacaoDaUrl,
  areaDoContato,
  senioridadeDoContato,
  DIMENSOES_SEGMENTACAO,
  OPCOES_SEGMENTACAO,
  ROTULO_DIMENSAO,
  type ContatoSegmentavel,
  type FiltrosSegmentacao,
} from "./segmentacaoIndicadores";
import { AREAS, SEGMENTOS, SENIORIDADES, SERVICOS_PRODUTOS_CONTATO } from "./constants";

const SETORES = new Map<string, string | null>([
  ["e-min", "Mineração"],
  ["e-cel", "Indústria de Celulose"],
  ["e-sid", "Siderurgia"],
  ["e-sem", null], // empresa sem setor preenchido
]);

function c(over: Partial<ContatoSegmentavel> = {}): ContatoSegmentavel {
  return { empresa_id: "e-min", cargo: "Gerente de Mina", servicos_produtos: ["SIMUL8"], ...over };
}

const f = (over: Partial<FiltrosSegmentacao> = {}): FiltrosSegmentacao => ({
  ...SEGMENTACAO_VAZIA,
  ...over,
});

// --- 1. nenhum filtro -------------------------------------------------------

test("1. sem nenhum filtro, todo contato passa e a lista devolvida é a MESMA referência (custo zero)", () => {
  const lista = [c(), c({ empresa_id: null }), c({ cargo: "" })];
  const r = filtrarContatosPorSegmentacao(lista, SEGMENTACAO_VAZIA, SETORES);
  assert.equal(r, lista, "sem filtro não deve nem copiar o array");
  assert.equal(haSegmentacaoAtiva(SEGMENTACAO_VAZIA), false);
  assert.equal(contarFiltrosSegmentacaoAtivos(SEGMENTACAO_VAZIA), 0);
});

// --- 2/3. Serviço -----------------------------------------------------------

test("2. um Serviço: só passa quem tem esse serviço", () => {
  const filtros = f({ servicos: ["SIMUL8"] });
  assert.equal(
    contatoPassaNaSegmentacao(c({ servicos_produtos: ["SIMUL8"] }), filtros, SETORES),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(c({ servicos_produtos: ["Consultoria"] }), filtros, SETORES),
    false,
  );
  assert.equal(contatoPassaNaSegmentacao(c({ servicos_produtos: [] }), filtros, SETORES), false);
  assert.equal(contatoPassaNaSegmentacao(c({ servicos_produtos: null }), filtros, SETORES), false);
});

test("3. dois Serviços: OU dentro da dimensão (basta ter um deles)", () => {
  const filtros = f({ servicos: ["SIMUL8", "Consultoria"] });
  assert.equal(
    contatoPassaNaSegmentacao(c({ servicos_produtos: ["SIMUL8"] }), filtros, SETORES),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(c({ servicos_produtos: ["Consultoria"] }), filtros, SETORES),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ servicos_produtos: ["SIMUL8", "Consultoria"] }),
      filtros,
      SETORES,
    ),
    true,
    "contato com os DOIS entra uma vez só, nunca duplicado",
  );
  assert.equal(contatoPassaNaSegmentacao(c({ servicos_produtos: [] }), filtros, SETORES), false);
});

// --- 4/5. Setor -------------------------------------------------------------

test("4. um Setor: usa o segmento da EMPRESA do contato", () => {
  const filtros = f({ setores: ["Mineração"] });
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-min" }), filtros, SETORES), true);
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-sid" }), filtros, SETORES), false);
});

test("5. dois Setores: OU dentro da dimensão", () => {
  const filtros = f({ setores: ["Mineração", "Indústria de Celulose"] });
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-min" }), filtros, SETORES), true);
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-cel" }), filtros, SETORES), true);
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-sid" }), filtros, SETORES), false);
});

test("5b. Setor ativo: contato SEM empresa (ou de empresa sem setor) nunca entra — não se inventa setor", () => {
  const filtros = f({ setores: ["Mineração"] });
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: null }), filtros, SETORES), false);
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: undefined }), filtros, SETORES), false);
  assert.equal(contatoPassaNaSegmentacao(c({ empresa_id: "e-sem" }), filtros, SETORES), false);
  assert.equal(
    contatoPassaNaSegmentacao(c({ empresa_id: "e-inexistente" }), filtros, SETORES),
    false,
    "empresa fora do mapa também não vira setor inventado",
  );
});

test("5c. contato SEM empresa continua entrando quando o filtro de Setor NÃO está ativo", () => {
  assert.equal(
    contatoPassaNaSegmentacao(c({ empresa_id: null }), f({ servicos: ["SIMUL8"] }), SETORES),
    true,
  );
});

// --- 6/7. Senioridade (nível hierárquico) -----------------------------------------------------

test("6. uma Senioridade: classifica o texto livre pela régua oficial do CRM", () => {
  const filtros = f({ senioridades: ["Gerente"] });
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ cargo: "Gerente de Manutenção", senioridade: null }),
      filtros,
      SETORES,
    ),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ cargo: "Analista de Processos", senioridade: null }),
      filtros,
      SETORES,
    ),
    false,
  );
});

test("7. múltiplas Senioridades: OU dentro da dimensão", () => {
  const filtros = f({ senioridades: ["Diretor", "Gerente"] });
  assert.equal(
    contatoPassaNaSegmentacao(c({ cargo: "Diretor Industrial" }), filtros, SETORES),
    true,
  );
  assert.equal(contatoPassaNaSegmentacao(c({ cargo: "Gerente de Mina" }), filtros, SETORES), true);
  assert.equal(contatoPassaNaSegmentacao(c({ cargo: "Estagiário" }), filtros, SETORES), false);
});

test("senioridadeDoContato: respeita a senioridade GRAVADA quando é valor oficial", () => {
  assert.equal(
    senioridadeDoContato({ cargo: "Gerente de Mina", senioridade: "Diretor" }),
    "Diretor",
  );
});

test("senioridadeDoContato: senioridade legada/fora da lista oficial cai no classificador do cargo", () => {
  // "Gerência" é grafia legada real do banco (204 contatos) — não é valor oficial.
  assert.equal(
    senioridadeDoContato({ cargo: "Gerente de Mina", senioridade: "Gerência" }),
    "Gerente",
  );
  assert.equal(senioridadeDoContato({ cargo: "Gerente de Mina", senioridade: "" }), "Gerente");
  assert.equal(senioridadeDoContato({ cargo: "Gerente de Mina", senioridade: null }), "Gerente");
});

test("senioridadeDoContato: sempre devolve um valor OFICIAL, mesmo com cargo vazio ou irreconhecível", () => {
  for (const cargo of ["", null, undefined, "asdkjhasd", "🙂"]) {
    const nivel = senioridadeDoContato({ cargo: cargo as string | null });
    assert.ok(
      (SENIORIDADES as readonly string[]).includes(nivel),
      `"${cargo}" produziu "${nivel}", fora de SENIORIDADES`,
    );
  }
});

// --- 8..11. Combinações (E entre dimensões) ---------------------------------

test("8. Serviço + Setor: E entre dimensões", () => {
  const filtros = f({ servicos: ["SIMUL8"], setores: ["Mineração"] });
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-min", servicos_produtos: ["SIMUL8"] }),
      filtros,
      SETORES,
    ),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-sid", servicos_produtos: ["SIMUL8"] }),
      filtros,
      SETORES,
    ),
    false,
    "setor errado reprova mesmo com o serviço certo",
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-min", servicos_produtos: ["Consultoria"] }),
      filtros,
      SETORES,
    ),
    false,
    "serviço errado reprova mesmo com o setor certo",
  );
});

test("9. Serviço + Cargo: E entre dimensões", () => {
  const filtros = f({ servicos: ["SIMUL8"], senioridades: ["Gerente"] });
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ cargo: "Gerente de Mina", servicos_produtos: ["SIMUL8"] }),
      filtros,
      SETORES,
    ),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ cargo: "Analista", servicos_produtos: ["SIMUL8"] }),
      filtros,
      SETORES,
    ),
    false,
  );
});

test("10. Setor + Cargo: E entre dimensões", () => {
  const filtros = f({ setores: ["Indústria de Celulose"], senioridades: ["Diretor"] });
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-cel", cargo: "Diretor de Operações" }),
      filtros,
      SETORES,
    ),
    true,
  );
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-min", cargo: "Diretor de Operações" }),
      filtros,
      SETORES,
    ),
    false,
  );
});

test("11. as três dimensões combinadas: (A ou B) E (C ou D) E (E)", () => {
  const filtros = f({
    setores: ["Mineração", "Indústria de Celulose"],
    senioridades: ["Diretor", "Gerente"],
    servicos: ["SIMUL8"],
  });
  const passa = [
    c({ empresa_id: "e-min", cargo: "Gerente de Mina", servicos_produtos: ["SIMUL8"] }),
    c({
      empresa_id: "e-cel",
      cargo: "Diretor Industrial",
      servicos_produtos: ["SIMUL8", "Consultoria"],
    }),
  ];
  const reprova = [
    c({ empresa_id: "e-sid", cargo: "Gerente de Mina", servicos_produtos: ["SIMUL8"] }), // setor fora
    c({ empresa_id: "e-min", cargo: "Analista", servicos_produtos: ["SIMUL8"] }), // cargo fora
    c({ empresa_id: "e-min", cargo: "Gerente de Mina", servicos_produtos: ["Consultoria"] }), // serviço fora
  ];
  for (const x of passa) assert.equal(contatoPassaNaSegmentacao(x, filtros, SETORES), true);
  for (const x of reprova) assert.equal(contatoPassaNaSegmentacao(x, filtros, SETORES), false);
  assert.equal(contarFiltrosSegmentacaoAtivos(filtros), 5, "conta VALORES, não dimensões");
});

// --- 12/13. Limpar ----------------------------------------------------------

test("12. limpar UMA dimensão mantém as outras", () => {
  const filtros = f({ setores: ["Mineração"], senioridades: ["Gerente"] });
  const patch = alternarSegmentacao(filtros, "setores", "Mineração"); // desmarca o único valor
  assert.deepEqual(patch, { setor: undefined }, "dimensão vazia sai da URL, nunca vira 'setor='");
  assert.deepEqual(filtros.senioridades, ["Gerente"], "a outra dimensão não é tocada");
});

test("13. limpar TODAS zera as três de uma vez", () => {
  const depois = lerSegmentacaoDaUrl({
    servico: undefined,
    setor: undefined,
    senioridade: undefined,
  });
  assert.deepEqual(depois, SEGMENTACAO_VAZIA);
  assert.equal(haSegmentacaoAtiva(depois), false);
});

// --- 18. Zero resultados ----------------------------------------------------

test("18. combinação sem nenhum contato devolve lista vazia (empty state), nunca a lista inteira", () => {
  const lista = [c({ empresa_id: "e-min", cargo: "Gerente de Mina" })];
  const r = filtrarContatosPorSegmentacao(lista, f({ setores: ["Siderurgia"] }), SETORES);
  assert.deepEqual(r, []);
});

// --- URL / chips / opções ---------------------------------------------------

test("estado na URL: lista separada por vírgula, ida e volta", () => {
  const filtros = lerSegmentacaoDaUrl({
    servico: "SIMUL8",
    setor: "Mineração,Siderurgia",
    area: "Engenharia",
    senioridade: "Diretor",
  });
  assert.deepEqual(filtros, {
    servicos: ["SIMUL8"],
    setores: ["Mineração", "Siderurgia"],
    areas: ["Engenharia"],
    senioridades: ["Diretor"],
  });
  assert.deepEqual(alternarSegmentacao(filtros, "setores", "Indústria de Celulose"), {
    setor: "Mineração,Siderurgia,Indústria de Celulose",
  });
});

test("alternarSegmentacao mexe SÓ na dimensão alvo (patch de URL mínimo)", () => {
  const filtros = f({ servicos: ["SIMUL8"], setores: ["Mineração"], senioridades: ["Diretor"] });
  assert.deepEqual(Object.keys(alternarSegmentacao(filtros, "senioridades", "Gerente")), [
    "senioridade",
  ]);
  assert.deepEqual(Object.keys(alternarSegmentacao(filtros, "servicos", "Consultoria")), [
    "servico",
  ]);
});

test("chips: um por VALOR, rotulado pela dimensão, com key estável", () => {
  const chips = chipsSegmentacao(
    f({ setores: ["Mineração", "Siderurgia"], senioridades: ["Diretor"] }),
  );
  assert.deepEqual(
    chips.map((x) => x.label),
    ["Setor: Mineração", "Setor: Siderurgia", "Senioridade: Diretor"],
  );
  assert.deepEqual(
    chips.map((x) => x.key),
    ["setores:Mineração", "setores:Siderurgia", "senioridades:Diretor"],
  );
});

test("opções vêm das taxonomias canônicas, na ordem oficial — nunca uma lista redigitada", () => {
  assert.deepEqual(
    OPCOES_SEGMENTACAO.servicos.map((o) => o.value),
    [...SERVICOS_PRODUTOS_CONTATO],
  );
  assert.deepEqual(
    OPCOES_SEGMENTACAO.setores.map((o) => o.value),
    [...SEGMENTOS],
  );
  assert.deepEqual(
    OPCOES_SEGMENTACAO.senioridades.map((o) => o.value),
    [...SENIORIDADES],
  );
});

test("'Indústria de Celulose' está disponível como Setor (taxonomia canônica, sem lista própria)", () => {
  assert.ok(OPCOES_SEGMENTACAO.setores.some((o) => o.value === "Indústria de Celulose"));
  assert.equal(
    contatoPassaNaSegmentacao(
      c({ empresa_id: "e-cel" }),
      f({ setores: ["Indústria de Celulose"] }),
      SETORES,
    ),
    true,
  );
});

// ---------------------------------------------------------------------------
// CARGO/FUNÇÃO × SENIORIDADE — a correção de semântica de 2026-09-05.
//
// Estes testes existem para impedir a regressão que motivou a correção: uma
// dimensão rotulada "Cargo" que, por baixo, classificava senioridade. Provam
// que os dois eixos são independentes e que o MESMO cargo produz respostas
// diferentes em cada um.
// ---------------------------------------------------------------------------

test("Cargo/Função NÃO é Senioridade: o mesmo cargo cai em eixos independentes", () => {
  const contato = { cargo: "Gerente de Engenharia" };
  assert.equal(areaDoContato(contato), "Engenharia", "o eixo de função enxerga Engenharia");
  assert.equal(senioridadeDoContato(contato), "Gerente", "o eixo hierárquico enxerga Gerente");
  assert.notEqual(
    areaDoContato(contato),
    senioridadeDoContato(contato),
    "se um dia estes dois voltarem a coincidir, a dimensão foi colapsada de novo",
  );
});

test("Cargo/Função e Senioridade variam de forma ORTOGONAL (mesma função, níveis diferentes; mesmo nível, funções diferentes)", () => {
  // Mesma função, hierarquias diferentes.
  assert.equal(areaDoContato({ cargo: "Analista de Projetos" }), "Projetos");
  assert.equal(areaDoContato({ cargo: "Diretor de Projetos" }), "Projetos");
  assert.notEqual(
    senioridadeDoContato({ cargo: "Analista de Projetos" }),
    senioridadeDoContato({ cargo: "Diretor de Projetos" }),
  );
  // Mesma hierarquia, funções diferentes.
  assert.equal(senioridadeDoContato({ cargo: "Gerente de Projetos" }), "Gerente");
  assert.equal(senioridadeDoContato({ cargo: "Gerente de TI" }), "Gerente");
  assert.notEqual(
    areaDoContato({ cargo: "Gerente de Projetos" }),
    areaDoContato({ cargo: "Gerente de TI" }),
  );
});

test("as duas dimensões filtram de forma independente: função sem nível e nível sem função", () => {
  const engGerente = c({ cargo: "Gerente de Engenharia", area: null, senioridade: null });
  const engAnalista = c({ cargo: "Analista de Engenharia", area: null, senioridade: null });
  const projGerente = c({ cargo: "Gerente de Projetos", area: null, senioridade: null });

  const soFuncao = f({ areas: ["Engenharia"] });
  assert.equal(contatoPassaNaSegmentacao(engGerente, soFuncao, SETORES), true);
  assert.equal(
    contatoPassaNaSegmentacao(engAnalista, soFuncao, SETORES),
    true,
    "nível não importa",
  );
  assert.equal(contatoPassaNaSegmentacao(projGerente, soFuncao, SETORES), false);

  const soNivel = f({ senioridades: ["Gerente"] });
  assert.equal(contatoPassaNaSegmentacao(engGerente, soNivel, SETORES), true);
  assert.equal(
    contatoPassaNaSegmentacao(projGerente, soNivel, SETORES),
    true,
    "função não importa",
  );
  assert.equal(contatoPassaNaSegmentacao(engAnalista, soNivel, SETORES), false);

  // E juntas: AND real, não redundância.
  const ambas = f({ areas: ["Engenharia"], senioridades: ["Gerente"] });
  assert.equal(contatoPassaNaSegmentacao(engGerente, ambas, SETORES), true);
  assert.equal(contatoPassaNaSegmentacao(engAnalista, ambas, SETORES), false);
  assert.equal(contatoPassaNaSegmentacao(projGerente, ambas, SETORES), false);
});

test("areaDoContato: respeita a área GRAVADA quando é valor oficial; senão classifica pelo cargo", () => {
  assert.equal(
    areaDoContato({ cargo: "Gerente de Engenharia", area: "TI/Inovação" }),
    "TI/Inovação",
    "classificação já persistida ganha do classificador",
  );
  assert.equal(
    areaDoContato({ cargo: "Gerente de Engenharia", area: "Departamento Inventado" }),
    "Engenharia",
    "valor fora de AREAS cai no classificador, nunca vaza para o filtro",
  );
  assert.equal(areaDoContato({ cargo: "Gerente de Engenharia", area: "" }), "Engenharia");
  assert.equal(areaDoContato({ cargo: "Gerente de Engenharia", area: null }), "Engenharia");
});

test("areaDoContato sempre devolve um valor OFICIAL de AREAS, mesmo com cargo vazio ou irreconhecível", () => {
  for (const cargo of ["", null, undefined, "asdfgh", "???", "Colaborador"]) {
    const area = areaDoContato({ cargo: cargo as string | null });
    assert.ok(
      (AREAS as readonly string[]).includes(area),
      `"${cargo}" precisa cair numa área oficial, veio "${area}"`,
    );
  }
});

test("as 4 dimensões combinadas: Setor E Função E Senioridade E Serviço", () => {
  const filtros = f({
    servicos: ["SIMUL8"],
    setores: ["Mineração"],
    areas: ["Engenharia"],
    senioridades: ["Gerente"],
  });
  const alvo = c({
    empresa_id: "e-min",
    cargo: "Gerente de Engenharia",
    area: null,
    senioridade: null,
    servicos_produtos: ["SIMUL8"],
  });
  assert.equal(contatoPassaNaSegmentacao(alvo, filtros, SETORES), true);
  // Cada dimensão sozinha derruba o contato — nenhuma é decorativa.
  assert.equal(
    contatoPassaNaSegmentacao({ ...alvo, empresa_id: "e-sid" }, filtros, SETORES),
    false,
    "setor",
  );
  assert.equal(
    contatoPassaNaSegmentacao({ ...alvo, cargo: "Gerente de TI" }, filtros, SETORES),
    false,
    "função",
  );
  assert.equal(
    contatoPassaNaSegmentacao({ ...alvo, cargo: "Analista de Engenharia" }, filtros, SETORES),
    false,
    "senioridade",
  );
  assert.equal(
    contatoPassaNaSegmentacao({ ...alvo, servicos_produtos: ["Consultoria"] }, filtros, SETORES),
    false,
    "serviço",
  );
});

test("opções de Cargo/Função e Senioridade vêm de AREAS e SENIORIDADES — listas diferentes, nenhuma redigitada", () => {
  assert.deepEqual(
    OPCOES_SEGMENTACAO.areas.map((o) => o.value),
    [...AREAS],
  );
  assert.deepEqual(
    OPCOES_SEGMENTACAO.senioridades.map((o) => o.value),
    [...SENIORIDADES],
  );
  assert.notDeepEqual([...AREAS], [...SENIORIDADES], "são vocabulários distintos, por definição");
});

test("rótulos das dimensões: nenhuma chamada de 'Cargo' sozinha (o rótulo ambíguo que causou a confusão)", () => {
  assert.equal(ROTULO_DIMENSAO.areas, "Cargo / Função");
  assert.equal(ROTULO_DIMENSAO.senioridades, "Senioridade");
  assert.notEqual(ROTULO_DIMENSAO.senioridades, "Cargo");
  assert.deepEqual([...DIMENSOES_SEGMENTACAO], ["servicos", "setores", "areas", "senioridades"]);
});
