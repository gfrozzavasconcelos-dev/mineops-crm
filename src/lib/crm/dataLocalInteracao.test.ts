// ---------------------------------------------------------------------------
// Bug de fuso corrigido em 2026-08-13: `data_ultima_interacao` (e o prefill de
// "agora" do formulário de interação) passavam por
// `new Date(...).toISOString().slice(0, N)` — isso reinterpreta um texto local
// como um INSTANTE e devolve o dia/hora em UTC, adiantando o relógio (e, perto
// da meia-noite, o próprio DIA) em qualquer fuso negativo — Brasil (UTC-3)
// sempre adiantava 3h. Achado durante validação manual: uma interação
// registrada as 23:22 (horário de Brasília) foi gravada com
// data_ultima_interacao do dia SEGUINTE.
//
// Correção: nunca mais `Date`/`toISOString()` para extrair um dia de
// calendário local — só corte de string (normalizarParaData) ou getters
// locais do Date (agoraParaDatetimeLocal, mesmo padrão de hojeISO() em
// atividades.ts).
//
// Não duplica: registrarInteracao.test.ts (demais regras de
// prepararRegistroInteracao já cobertas).
//
// Rodar: npx tsx --test src/lib/crm/dataLocalInteracao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  normalizarParaData,
  agoraParaDatetimeLocal,
  prepararRegistroInteracao,
} from "./registrarInteracao";
import { hojeISO } from "./atividades";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// ---------------------------------------------------------------------------
// normalizarParaData: corte de string, nunca Date — o dia LOCAL nunca muda.
// ---------------------------------------------------------------------------

test("horário normal (meio do dia): dia local preservado", () => {
  assert.equal(normalizarParaData("2026-08-12T14:30"), "2026-08-12");
});

test("interação próxima de 23:59 (local): dia local preservado, nunca rola para o dia seguinte", () => {
  assert.equal(normalizarParaData("2026-08-12T23:59:00"), "2026-08-12");
});

test("interação próxima de 00:00 (local): dia local preservado, nunca volta para o dia anterior", () => {
  assert.equal(normalizarParaData("2026-08-13T00:05:00"), "2026-08-13");
});

test("timestamp com offset explícito (-03:00) perto da meia-noite: normalizarParaData preserva o dia LOCAL — prova do bug antigo, reproduzível em QUALQUER fuso da máquina que roda o teste (o offset está explícito na string, então new Date(...) é determinístico)", () => {
  const comOffset = "2026-08-12T23:30:00-03:00";
  assert.equal(
    normalizarParaData(comOffset),
    "2026-08-12",
    "dia local correto — nunca deslocado por conversão UTC",
  );

  // Prova de que o cálculo ANTIGO (buggy) realmente deslocava o dia: mesma
  // entrada, passando pelo caminho antigo (new Date(...).toISOString()).
  const diaComOCalculoAntigoBugado = new Date(comOffset).toISOString().slice(0, 10);
  assert.equal(
    diaComOCalculoAntigoBugado,
    "2026-08-13",
    "o cálculo antigo rolava para o dia seguinte em UTC — exatamente o bug relatado e corrigido",
  );
  assert.notEqual(
    normalizarParaData(comOffset),
    diaComOCalculoAntigoBugado,
    "a versão corrigida precisa divergir do cálculo antigo justamente neste cenário de fronteira",
  );
});

test("garantia geral: para uma bateria de horários (madrugada, meio-dia, quase meia-noite), o dia devolvido é SEMPRE o prefixo literal do texto — nunca passa por conversão de fuso", () => {
  const casos = [
    ["2026-01-15T00:00:00", "2026-01-15"],
    ["2026-01-15T00:01:00", "2026-01-15"],
    ["2026-01-15T12:00:00", "2026-01-15"],
    ["2026-01-15T23:59:59", "2026-01-15"],
    ["2026-12-31T23:59:59", "2026-12-31"],
    ["2026-01-01T00:00:01", "2026-01-01"],
  ] as const;
  for (const [entrada, esperado] of casos) {
    assert.equal(normalizarParaData(entrada), esperado, `entrada "${entrada}"`);
  }
});

// ---------------------------------------------------------------------------
// agoraParaDatetimeLocal: getters locais, nunca toISOString().
// ---------------------------------------------------------------------------

test("agoraParaDatetimeLocal devolve o formato esperado por <input type=datetime-local>", () => {
  assert.match(agoraParaDatetimeLocal(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
});

test("agoraParaDatetimeLocal: o dia (10 primeiros caracteres) é EXATAMENTE hojeISO() (atividades.ts) — mesma fonte de 'hoje local', nunca UTC", () => {
  assert.equal(agoraParaDatetimeLocal().slice(0, 10), hojeISO());
});

test("agoraParaDatetimeLocal nunca usa new Date().toISOString() internamente — getters locais (getFullYear/getMonth/getDate/getHours/getMinutes)", () => {
  assert.equal(agoraParaDatetimeLocal.toString().includes("toISOString"), false);
});

// ---------------------------------------------------------------------------
// Nenhuma ocorrência do padrão antigo restou no fluxo de Interações.
// ---------------------------------------------------------------------------

test("interacoes.tsx não usa mais new Date(...).toISOString().slice(...) em nenhum ponto — nem no prefill de 'agora', nem em data_ultima_interacao", () => {
  const fonte = ler("src", "routes", "interacoes.tsx");
  assert.ok(
    !/toISOString\(\)\.slice\(/.test(fonte),
    "não pode restar nenhum corte de toISOString() nesta tela",
  );
  assert.match(
    fonte,
    /agoraParaDatetimeLocal\(\)/,
    "o prefill de 'agora' precisa usar o helper local-safe",
  );
  assert.match(
    fonte,
    /normalizarParaData\(validado\.payload\.data\)/,
    "data_ultima_interacao precisa usar normalizarParaData, nunca new Date(...).toISOString()",
  );
});

test("registrarInteracao.ts (o módulo de domínio) também não usa toISOString() para extrair dia de calendário", () => {
  const fonte = ler("src", "lib", "crm", "registrarInteracao.ts");
  assert.ok(
    !/normalizarParaData[\s\S]{0,200}toISOString/.test(fonte),
    "normalizarParaData não pode usar toISOString internamente",
  );
});

// ---------------------------------------------------------------------------
// Raio e fluxo normal usam EXATAMENTE a mesma regra de data (mesma constante
// EMPTY, mesmo saveMut) — nunca duas réguas.
// ---------------------------------------------------------------------------

test("o raio (AcoesRapidasContato) não grava/calcula data própria — só navega; quem decide 'agora' é sempre EMPTY em interacoes.tsx, para os dois pontos de entrada", () => {
  const raio = ler("src", "components", "comercial", "AcoesRapidasContato.tsx");
  assert.ok(
    !/toISOString|agoraParaDatetimeLocal|new Date\(/.test(raio),
    "o raio não deveria calcular nenhuma data — isso é responsabilidade de /interacoes",
  );

  const interacoes = ler("src", "routes", "interacoes.tsx");
  // A mesma constante EMPTY alimenta tanto o botão "Nova interação" quanto o
  // useEffect que abre o diálogo quando chega pelo raio (?novo=1) — uma única
  // fonte para "agora", nunca duas.
  const ocorrenciasDeEmpty = interacoes.match(/\.\.\.EMPTY/g) ?? [];
  assert.ok(
    ocorrenciasDeEmpty.length >= 2,
    "EMPTY precisa alimentar tanto o botão normal quanto o auto-open do raio",
  );
});

// ---------------------------------------------------------------------------
// prepararRegistroInteracao continua aceitando normalmente datas nos três
// cenários de fronteira (sanity — não regride a validação já existente).
// ---------------------------------------------------------------------------

test("prepararRegistroInteracao aceita normalmente datas perto da meia-noite/23:59, sem rejeitar por causa da correção de fuso", () => {
  for (const data of ["2026-08-12T23:59:00", "2026-08-13T00:05:00", "2026-08-12T23:30:00-03:00"]) {
    const r = prepararRegistroInteracao({
      contatoId: "contato-1",
      tipo: "ligacao_realizada",
      data,
      responsavelId: "resp-1",
    });
    assert.equal(r.ok, true, `data "${data}" deveria ser aceita`);
  }
});
