// ---------------------------------------------------------------------------
// Regressão do P1 "Indicadores Comerciais engole falha de leitura de
// histórico/interações e transforma erro real em 'sem dados'" (auditoria
// Raio-X do MineOps CRM, 2026-08-26).
//
// Achado original: `indicadores-historico`/`indicadores-execucoes-cadencia`
// envolviam a query real num try/catch que devolvia `[]` em qualquer falha
// (rede, RLS, timeout) — para o React Query isso é SUCESSO com resultado
// vazio, `isError` nunca fica `true`, e o único log existia atrás de
// `import.meta.env.DEV` (produção ficava muda). O funil de conversão e a
// Qualidade da Operação passavam a mostrar 0%/"dados insuficientes" como se a
// consulta tivesse funcionado.
//
// Este arquivo trava que a correção não regrida: nenhuma das duas queries
// pode voltar a engolir erro, e cada uma precisa de um estado de erro
// explícito, com retry, no bloco que realmente depende dela.
//
// Rodar: npx tsx --test src/lib/crm/indicadores-comerciais-erro-silencioso.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const fonte = fs.readFileSync(
  path.join(process.cwd(), "src", "routes", "indicadores-comerciais.tsx"),
  "utf8",
);

function corpoDaQuery(chave: string): string {
  const inicio = fonte.indexOf(`queryKey: ["${chave}"]`);
  assert.notEqual(inicio, -1, `queryKey "${chave}" não encontrada`);
  // Volta até o "useQuery({" mais próximo antes da chave, avança até o "});" que fecha o useQuery.
  const inicioUseQuery = fonte.lastIndexOf("useQuery({", inicio);
  const fimUseQuery = fonte.indexOf("});", inicio);
  return fonte.slice(inicioUseQuery, fimUseQuery);
}

test("indicadores-historico NUNCA engole erro de leitura (nunca um try/catch devolvendo [] em silêncio)", () => {
  const corpo = corpoDaQuery("indicadores-historico");
  assert.doesNotMatch(corpo, /try\s*{/, "a query não pode mais capturar o próprio erro");
  assert.doesNotMatch(
    corpo,
    /catch/,
    "erro de leitura precisa propagar para isError, nunca ser engolido",
  );
});

test("indicadores-execucoes-cadencia NUNCA engole erro de leitura", () => {
  const corpo = corpoDaQuery("indicadores-execucoes-cadencia");
  assert.doesNotMatch(corpo, /try\s*{/);
  assert.doesNotMatch(corpo, /catch/);
});

test("a aba Funil & Conversão mostra estado de erro explícito quando o histórico falha — nunca renderiza AbaFunilConversao com [] fingindo sucesso", () => {
  assert.match(
    fonte,
    /historicoError\s*\?/,
    'precisa haver um branch condicional em "historicoError"',
  );
  const inicio = fonte.indexOf('aba === "funil"');
  const fim = fonte.indexOf('aba === "operacao"', inicio);
  const blocoFunil = fonte.slice(inicio, fim);
  assert.match(blocoFunil, /historicoError/);
  assert.match(
    blocoFunil,
    /refetchHistorico/,
    "precisa oferecer retry, não só uma mensagem sem saída",
  );
});

test("a aba Qualidade da Operação mostra estado de erro explícito quando histórico OU execução de cadência falham", () => {
  const inicio = fonte.indexOf('aba === "operacao"');
  const fim = fonte.indexOf('aba === "qualidade"', inicio);
  const blocoOperacao = fonte.slice(inicio, fim);
  assert.match(blocoOperacao, /historicoError \|\| execucoesCadenciaError/);
  assert.match(blocoOperacao, /refetchHistorico/);
  assert.match(blocoOperacao, /refetchExecucoesCadencia/);
});

test("Qualidade dos Dados continua renderizando independente de historicoError/execucoesCadenciaError (não depende desses dados)", () => {
  const inicio = fonte.indexOf('aba === "qualidade"');
  assert.notEqual(inicio, -1);
  const blocoQualidade = fonte.slice(inicio, inicio + 400);
  assert.doesNotMatch(
    blocoQualidade,
    /historicoError|execucoesCadenciaError/,
    "Qualidade dos Dados nunca deveria ficar bloqueada por uma falha de histórico/execução de cadência que ela não usa",
  );
});
