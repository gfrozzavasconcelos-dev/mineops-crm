// ---------------------------------------------------------------------------
// Testes da atribuição assistida — ver src/lib/crm/atribuicaoAssistida.ts.
//
// As duas regras que precisam ficar provadas: contato que JÁ TEM responsável
// nunca é sobrescrito, e filtro vazio significa "não filtra", nunca "nada
// passa". Nenhuma função aqui grava — o módulo inteiro é puro.
//
// Rodar: npx tsx --test src/lib/crm/atribuicaoAssistida.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  simularAtribuicao,
  contatoDentroDoFiltro,
  montarLotesAtribuicao,
  resumirExecucao,
  idsParaReverter,
  FILTROS_ATRIBUICAO_VAZIO,
  TAMANHO_LOTE_ATRIBUICAO,
  TAMANHO_AMOSTRA,
  type ContatoAtribuivel,
  type ResultadoLoteAtribuicao,
} from "./atribuicaoAssistida";

const c = (o: Partial<ContatoAtribuivel> & { id: string }): ContatoAtribuivel => ({
  nome: `Contato ${o.id}`,
  status: "Não abordado",
  ...o,
});

const BASE: ContatoAtribuivel[] = [
  c({ id: "1", empresa_id: "e1", empresaNome: "Vale", area: "Operações", prioridade: "Alta" }),
  c({ id: "2", empresa_id: "e1", empresaNome: "Vale", area: "Manutenção", prioridade: "Média" }),
  c({ id: "3", empresa_id: "e2", empresaNome: "Klabin", area: "Operações", prioridade: "Alta" }),
  c({ id: "4", empresa_id: "e2", empresaNome: "Klabin", responsavel_id: "r-existente" }),
];

// ---------------------------------------------------------------------------
// A regra que não pode quebrar
// ---------------------------------------------------------------------------

test("contato que JÁ TEM responsável nunca entra na atribuição", () => {
  // Sobrescrever atribuição alheia em massa é irreversível na prática: a
  // informação anterior deixa de existir.
  const p = simularAtribuicao(BASE, FILTROS_ATRIBUICAO_VAZIO);
  assert.equal(p.afetados.length, 3);
  assert.ok(!p.afetados.some((x) => x.id === "4"));
  assert.equal(p.excluidos.ja_tem_responsavel, 1);
});

test("filtro vazio significa NÃO FILTRAR, nunca 'nada passa'", () => {
  // O erro inverso zeraria o resultado em silêncio e pareceria "base limpa".
  const p = simularAtribuicao(BASE, FILTROS_ATRIBUICAO_VAZIO);
  assert.equal(p.excluidos.fora_do_filtro, 0);
  assert.equal(p.afetados.length + p.excluidos.ja_tem_responsavel, BASE.length);
});

test("nada é atribuído: a simulação só descreve", () => {
  // Prova estrutural — nenhum contato de entrada é mutado.
  const entrada = BASE.map((x) => ({ ...x }));
  simularAtribuicao(entrada, FILTROS_ATRIBUICAO_VAZIO);
  assert.deepEqual(entrada, BASE);
});

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

test("filtro por empresa restringe o universo", () => {
  const p = simularAtribuicao(BASE, { ...FILTROS_ATRIBUICAO_VAZIO, empresas: ["e1"] });
  assert.deepEqual(
    p.afetados.map((x) => x.id),
    ["1", "2"],
  );
  assert.equal(p.excluidos.fora_do_filtro, 2);
});

test("filtros combinados são E, não OU", () => {
  const p = simularAtribuicao(BASE, {
    ...FILTROS_ATRIBUICAO_VAZIO,
    empresas: ["e1"],
    areas: ["Operações"],
  });
  assert.deepEqual(
    p.afetados.map((x) => x.id),
    ["1"],
  );
});

test("valor ausente nunca passa num filtro que exige valor", () => {
  // Contato sem área não pode entrar num filtro "área = Operações" — seria
  // atribuir por um critério que ele não atende.
  const semArea = c({ id: "9" });
  assert.equal(
    contatoDentroDoFiltro(semArea, { ...FILTROS_ATRIBUICAO_VAZIO, areas: ["Operações"] }),
    false,
  );
});

test("filtro por origem, status, prioridade e senioridade funciona igual", () => {
  const lista = [
    c({
      id: "a",
      fonte: "PRM Minitab",
      status: "Conectado",
      prioridade: "Alta",
      senioridade: "Gerente",
    }),
    c({
      id: "b",
      fonte: "LinkedIn",
      status: "Conectado",
      prioridade: "Alta",
      senioridade: "Gerente",
    }),
  ];
  assert.deepEqual(
    simularAtribuicao(lista, { ...FILTROS_ATRIBUICAO_VAZIO, fontes: ["PRM Minitab"] }).afetados.map(
      (x) => x.id,
    ),
    ["a"],
  );
  assert.deepEqual(
    simularAtribuicao(lista, {
      ...FILTROS_ATRIBUICAO_VAZIO,
      senioridades: ["Gerente"],
    }).afetados.map((x) => x.id),
    ["a", "b"],
  );
});

// ---------------------------------------------------------------------------
// O que o operador vê antes de decidir
// ---------------------------------------------------------------------------

test("a amostra é limitada e sai dos próprios afetados", () => {
  const muitos = Array.from({ length: 100 }, (_, i) => c({ id: `x${i}` }));
  const p = simularAtribuicao(muitos, FILTROS_ATRIBUICAO_VAZIO);
  assert.equal(p.afetados.length, 100);
  assert.equal(p.amostra.length, TAMANHO_AMOSTRA);
  assert.equal(p.amostra[0].id, p.afetados[0].id);
});

test("a distribuição mostra onde o filtro pegou", () => {
  const p = simularAtribuicao(BASE, FILTROS_ATRIBUICAO_VAZIO);
  assert.deepEqual(p.porEmpresa, [
    { chave: "Vale", quantidade: 2 },
    { chave: "Klabin", quantidade: 1 },
  ]);
  assert.deepEqual(
    p.porArea,
    [
      { chave: "Manutenção", quantidade: 1 },
      { chave: "Operações", quantidade: 2 },
    ].sort((a, b) => b.quantidade - a.quantidade || a.chave.localeCompare(b.chave)),
  );
});

test("contato sem empresa ou sem área aparece como tal, nunca sumido", () => {
  const p = simularAtribuicao([c({ id: "z" })], FILTROS_ATRIBUICAO_VAZIO);
  assert.deepEqual(p.porEmpresa, [{ chave: "Sem empresa", quantidade: 1 }]);
  assert.deepEqual(p.porArea, [{ chave: "Sem área", quantidade: 1 }]);
});

test("base vazia não quebra e não sugere nada", () => {
  const p = simularAtribuicao([], FILTROS_ATRIBUICAO_VAZIO);
  assert.equal(p.afetados.length, 0);
  assert.equal(p.lotes, 0);
});

// ---------------------------------------------------------------------------
// Contrato de execução — pronto, não executado
// ---------------------------------------------------------------------------

test("os lotes são pequenos e preservam a ordem", () => {
  const muitos = Array.from({ length: 120 }, (_, i) => c({ id: `x${i}` }));
  const lotes = montarLotesAtribuicao(muitos);
  assert.equal(lotes.length, Math.ceil(120 / TAMANHO_LOTE_ATRIBUICAO));
  assert.equal(lotes[0].ids[0], "x0");
  assert.equal(lotes[0].ids.length, TAMANHO_LOTE_ATRIBUICAO);
  // Nenhum id perdido nem repetido entre lotes.
  const todos = lotes.flatMap((l) => l.ids);
  assert.equal(todos.length, 120);
  assert.equal(new Set(todos).size, 120);
});

test("tamanho de lote inválido nunca gera lote vazio infinito", () => {
  const lotes = montarLotesAtribuicao([c({ id: "a" }), c({ id: "b" })], 0);
  assert.equal(lotes.length, 2);
});

test("o resumo é por contato, nunca só um total", () => {
  const lotes: ResultadoLoteAtribuicao[] = [
    {
      indice: 0,
      itens: [
        { contatoId: "1", estado: "atribuido" },
        { contatoId: "2", estado: "ja_tinha" },
        { contatoId: "3", estado: "erro", erro: "timeout" },
      ],
    },
  ];
  const r = resumirExecucao(lotes);
  assert.equal(r.total, 3);
  assert.equal(r.atribuidos, 1);
  assert.equal(r.jaTinham, 1);
  assert.equal(r.erros.length, 1);
  // A retentativa nunca reprocessa quem já deu certo.
  assert.deepEqual(r.idsParaRetentar, ["3"]);
});

test("a reversão devolve SÓ o que esta execução atribuiu", () => {
  // Reverter quem já tinha responsável antes apagaria dado de outra pessoa;
  // reverter quem falhou mexeria em quem não mudou.
  const lotes: ResultadoLoteAtribuicao[] = [
    {
      indice: 0,
      itens: [
        { contatoId: "1", estado: "atribuido" },
        { contatoId: "2", estado: "ja_tinha" },
        { contatoId: "3", estado: "erro" },
        { contatoId: "4", estado: "atribuido" },
      ],
    },
  ];
  assert.deepEqual(idsParaReverter(lotes), ["1", "4"]);
});
