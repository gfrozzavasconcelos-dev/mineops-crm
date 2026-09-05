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

// A query de histórico saiu de indicadores-comerciais.tsx e virou o hook
// compartilhado `useHistoricoTransicoes` (consolidação de 2026-09-05 — as 3
// telas que varriam a mesma tabela passaram a dividir uma chave só). A
// invariante continua valendo, só mudou de arquivo: o guard segue a query.
const fonteHookHistorico = fs.readFileSync(
  path.join(process.cwd(), "src", "hooks", "useHistoricoTransicoes.ts"),
  "utf8",
);

test("useHistoricoTransicoes NUNCA engole erro de leitura (nunca um try/catch devolvendo [] em silêncio)", () => {
  assert.doesNotMatch(fonteHookHistorico, /try\s*{/, "a query não pode capturar o próprio erro");
  assert.doesNotMatch(
    fonteHookHistorico,
    /catch/,
    "erro de leitura precisa propagar para isError, nunca ser engolido",
  );
});

test("indicadores-comerciais.tsx consome o hook compartilhado de histórico — nunca refaz a varredura com uma queryKey própria", () => {
  assert.match(fonte, /useHistoricoTransicoes\(\)/);
  assert.doesNotMatch(
    fonte,
    /queryKey: \["indicadores-historico"\]/,
    "a chave duplicada não pode voltar",
  );
});

test("indicadores-execucoes-cadencia NUNCA engole erro de leitura", () => {
  const corpo = corpoDaQuery("indicadores-execucoes-cadencia");
  assert.doesNotMatch(corpo, /try\s*{/);
  assert.doesNotMatch(corpo, /catch/);
});

// Âncoras do dispatch de renderização por aba (correção de 2026-08-31: a aba
// "funil" virou "performance" e passaram a existir 4 abas — resumo, performance,
// operacao, qualidade — além das flags `precisa*` no topo do componente que
// também contêm a substring `aba === "qualidade"`/`aba === "operacao"`. Âncoras
// pelo guard completo do bloco JSX (`&& aba === "X" && (`) para nunca colidir
// com essas outras ocorrências.)
//
// A âncora é REGEX com espaço flexível, não busca literal (2026-09-05): o guard
// de cada aba é uma cadeia de condições que o Prettier quebra em várias linhas
// assim que ela cresce — foi o que aconteceu ao entrar `!universoVazio &&`. O
// que este teste protege é a INTENÇÃO (existe um bloco JSX guardado por
// `aba === "X"`), nunca a formatação dele; casar por texto literal fazia uma
// simples requebra de linha derrubar a guarda sem que nada de real mudasse.
const ancoraDaAba = (nomeAba: string) => new RegExp(`&&\\s*aba === "${nomeAba}"\\s*&&\\s*\\(`);

function blocoDaAba(nomeAba: string, proximoNomeAba: string): string {
  const inicioMatch = fonte.match(ancoraDaAba(nomeAba));
  assert.notEqual(inicioMatch?.index ?? -1, -1, `bloco JSX de "${nomeAba}" não encontrado`);
  const inicio = inicioMatch!.index!;
  const resto = fonte.slice(inicio);
  const proximaMatch = resto.match(ancoraDaAba(proximoNomeAba));
  assert.notEqual(
    proximaMatch?.index ?? -1,
    -1,
    `bloco JSX de "${proximoNomeAba}" não encontrado após "${nomeAba}"`,
  );
  return resto.slice(0, proximaMatch!.index!);
}

test("a aba Performance Comercial mostra estado de erro explícito quando o histórico falha — nunca renderiza AbaFunilConversao com [] fingindo sucesso", () => {
  assert.match(
    fonte,
    /historicoError\s*\?/,
    'precisa haver um branch condicional em "historicoError"',
  );
  const blocoPerformance = blocoDaAba("performance", "operacao");
  assert.match(blocoPerformance, /historicoError/);
  assert.match(
    blocoPerformance,
    /refetchHistorico/,
    "precisa oferecer retry, não só uma mensagem sem saída",
  );
});

test("a aba Operação mostra estado de erro explícito quando histórico OU execução de cadência falham", () => {
  // Mesma âncora tolerante a quebra de linha do bloco de Performance: hoje o
  // guard de Operação ainda cabe numa linha só, mas é a mesma cadeia de
  // condições e quebraria do mesmo jeito ao crescer mais um `&&`.
  const inicioMatch = fonte.match(ancoraDaAba("operacao"));
  assert.notEqual(inicioMatch?.index ?? -1, -1);
  const inicio = inicioMatch!.index!;
  // Depois do bloco de Operação vem o segundo `{aba === "qualidade" && (` (o
  // primeiro, mais cedo no arquivo, é só o aviso "esta aba sempre mostra a base
  // inteira" — não o componente <AbaQualidadeDados>).
  const marcadorQualidade = 'aba === "qualidade" && (';
  const fim = fonte.indexOf(marcadorQualidade, inicio);
  assert.notEqual(fim, -1, "bloco <AbaQualidadeDados> não encontrado após Operação");
  const blocoOperacao = fonte.slice(inicio, fim);
  assert.match(blocoOperacao, /historicoError \|\| execucoesCadenciaError/);
  assert.match(blocoOperacao, /refetchHistorico/);
  assert.match(blocoOperacao, /refetchExecucoesCadencia/);
});

test("Qualidade dos Dados SEMPRE renderiza (nunca fica bloqueada por historicoError como as outras 3 abas) — 'Reversão de etapa' (auditoria de métricas, 2026-09-02) passa historicoError adiante para se degradar sozinha, mas nunca depende de execucoesCadenciaError (que ela nunca usou)", () => {
  // lastIndexOf: existem 2 ocorrências de 'aba === "qualidade" && (' — a
  // primeira (mais cedo no arquivo) é só o aviso "esta aba sempre mostra a
  // base inteira"; a segunda (a última) é o bloco JSX real que renderiza
  // <AbaQualidadeDados>.
  const marcadorQualidade = 'aba === "qualidade" && (';
  const inicio = fonte.lastIndexOf(marcadorQualidade);
  assert.notEqual(inicio, -1);
  const blocoQualidade = fonte.slice(inicio, inicio + 400);
  assert.doesNotMatch(
    blocoQualidade,
    /historicoError\s*\?/,
    "diferente das outras 3 abas, o render de <AbaQualidadeDados> nunca pode ser condicionado a `historicoError ? <erro> : <Aba...>` — ela sempre renderiza, e se degrada sozinha por dentro (duplicidade/responsável/status não dependem de histórico)",
  );
  assert.match(
    blocoQualidade,
    /historicoError=\{historicoError\}/,
    "precisa passar historicoError adiante — 'Reversão de etapa' depende de histórico e nunca pode mostrar 0 como se a consulta tivesse funcionado",
  );
  assert.doesNotMatch(
    blocoQualidade,
    /execucoesCadenciaError/,
    "Qualidade dos Dados nunca usou execução de cadência — nunca deveria depender dela",
  );
});
