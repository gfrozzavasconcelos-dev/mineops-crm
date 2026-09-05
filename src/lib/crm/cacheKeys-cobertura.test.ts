// ---------------------------------------------------------------------------
// Guarda MECÂNICA de cobertura de cache.
//
// cacheKeys.test.ts prova que cada `invalidarCache*` invalida exatamente o
// conjunto que ela DECLARA. Isso não impede o erro mais comum: alguém cria uma
// `useQuery` nova, com uma queryKey nova, e esquece de registrá-la em
// cacheKeys.ts — o conjunto declarado continua consistente consigo mesmo, e a
// tela nova simplesmente nunca atualiza depois de uma escrita.
//
// Este teste fecha esse buraco lendo o CÓDIGO-FONTE: extrai toda `queryKey`
// literal usada em `useQuery`/`useQueries` de src/ e exige que cada uma seja
// alcançada por pelo menos uma função de invalidação. É a diferença entre "o
// conjunto está coerente" e "o conjunto está COMPLETO".
//
// Foi este teste, junto com cacheKeys.test.ts, que substituiu a auditoria
// manual de 2026-09-04 que encontrou 12 lacunas reais (entre elas
// `["empresas-min"]`, que NENHUMA tela invalidava).
//
// Rodar: npx tsx --test src/lib/crm/cacheKeys-cobertura.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { QueryClient } from "@tanstack/react-query";
import {
  invalidarCacheContatos,
  invalidarCacheEmpresas,
  invalidarCacheInteracoes,
  invalidarCacheNegocios,
  invalidarCacheOportunidades,
  invalidarCacheResponsaveis,
  invalidarCacheTarefas,
} from "./cacheKeys";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.join(__dirname, "../..");

const INVALIDADORES = [
  invalidarCacheContatos,
  invalidarCacheEmpresas,
  invalidarCacheTarefas,
  invalidarCacheNegocios,
  invalidarCacheOportunidades,
  invalidarCacheInteracoes,
  invalidarCacheResponsaveis,
];

/**
 * Chaves que NÃO representam cache de dado do Supabase e por isso não precisam
 * de invalidador. Toda entrada aqui é uma decisão explícita — a lista é curta
 * de propósito: se ela começar a crescer, é sinal de que alguém está usando o
 * React Query como estado local.
 */
const ISENTAS: Record<string, string> = {
  modelos: "modelos_mensagem — CRUD isolado em /modelos, nenhuma outra tela lê",
  config_listas: "config_listas — CRUD isolado em /configuracoes, nenhuma outra tela lê",
  "proxima-acao-empresa": "proxima_acao_empresa — escrita e lida só em /empresas/$id",
};

function listarArquivos(dir: string): string[] {
  const saida: string[] = [];
  for (const nome of readdirSync(dir)) {
    if (nome === "node_modules" || nome.startsWith(".")) continue;
    const completo = path.join(dir, nome);
    if (statSync(completo).isDirectory()) saida.push(...listarArquivos(completo));
    else if (/\.tsx?$/.test(nome) && !/\.test\.tsx?$/.test(nome) && nome !== "routeTree.gen.ts") {
      saida.push(completo);
    }
  }
  return saida;
}

/**
 * Extrai a chave de cache de cada `queryKey:` do código, como PREFIXO literal:
 * só os segmentos que são string literal desde o começo (["dashboard",
 * "agregados", filtros] -> ["dashboard","agregados"]). É exatamente a parte que
 * `invalidateQueries` casa por prefixo, então é a parte que importa aqui.
 * Chaves cujo PRIMEIRO segmento não é literal (ex.: [QUERY_KEY_NEGOCIO_CONTATOS])
 * são ignoradas: não dá para resolvê-las lendo texto, e o conjunto declarado em
 * cacheKeys.test.ts já as cobre nominalmente.
 */
function extrairChaves(fonte: string, arquivo: string) {
  const semComentarios = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/.*$/gm, "");
  const achados: { chave: string[]; arquivo: string }[] = [];
  const re = /queryKey:\s*\[/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(semComentarios))) {
    const resto = semComentarios.slice(m.index + m[0].length);
    const chave: string[] = [];
    let i = 0;
    // Consome segmentos enquanto forem string literal separada por vírgula.
    for (;;) {
      while (i < resto.length && /\s/.test(resto[i])) i++;
      const aspas = resto[i];
      if (aspas !== '"' && aspas !== "'") break;
      let j = i + 1;
      while (j < resto.length && resto[j] !== aspas) j++;
      chave.push(resto.slice(i + 1, j));
      i = j + 1;
      while (i < resto.length && /\s/.test(resto[i])) i++;
      if (resto[i] !== ",") break;
      i++;
    }
    if (chave.length > 0) achados.push({ chave, arquivo });
  }
  return achados;
}

function coletarChavesDoProjeto() {
  const todas: { chave: string[]; arquivo: string }[] = [];
  for (const arquivo of listarArquivos(SRC)) {
    const rel = path.relative(SRC, arquivo).replace(/\\/g, "/");
    todas.push(...extrairChaves(readFileSync(arquivo, "utf8"), rel));
  }
  return todas;
}

test("toda queryKey literal do projeto é coberta por algum invalidarCache* (ou está explicitamente isenta)", () => {
  const chaves = coletarChavesDoProjeto();
  assert.ok(
    chaves.length >= 60,
    `extração suspeita: só ${chaves.length} queryKey encontradas em src/ — o regex provavelmente quebrou`,
  );

  const descobertas: string[] = [];
  for (const { chave, arquivo } of chaves) {
    if (ISENTAS[chave[0]]) continue;

    const cobertaPor = INVALIDADORES.filter((fn) => {
      const qc = new QueryClient();
      qc.setQueryData(chave, { fake: true });
      fn(qc);
      return qc.getQueryState(chave)?.isInvalidated === true;
    });

    if (cobertaPor.length === 0) {
      descobertas.push(`${JSON.stringify(chave)}  (${arquivo})`);
    }
  }

  assert.deepEqual(
    descobertas,
    [],
    "queryKey(s) sem NENHUM invalidador — a tela que as usa nunca atualiza depois de uma escrita.\n" +
      "Registre cada uma na função de entidade correspondente em cacheKeys.ts, ou adicione-a a ISENTAS " +
      "com a justificativa de por que nenhuma mutation a afeta:\n  " +
      descobertas.join("\n  "),
  );
});

test("a lista de ISENTAS não cresce sem justificativa (cada isenção é uma tela que nenhuma escrita afeta)", () => {
  // Trava deliberada: aumentar este número é uma decisão consciente, não um
  // efeito colateral de calar o teste acima.
  assert.equal(
    Object.keys(ISENTAS).length,
    3,
    "isentar uma queryKey nova exige revisar se ela realmente não depende de nenhuma mutation",
  );
  for (const [chave, motivo] of Object.entries(ISENTAS)) {
    assert.ok(motivo.length > 20, `a isenção de "${chave}" precisa de uma justificativa real`);
  }
});
