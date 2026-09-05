// ---------------------------------------------------------------------------
// Testes reais de fetchAllRows (paginação de 1000 em 1000, contornando o
// limite padrão do PostgREST) — antes desta tarefa a função não tinha NENHUM
// teste próprio, apesar de ser chamada por Dashboard, Empresas, Oportunidades,
// Tarefas, Interações, Negócios e Importar/Exportar (ver comentário da própria
// função). Um bug de offset/limite aqui afeta silenciosamente todas essas
// telas ao mesmo tempo.
//
// supabase real (rede) nunca entra aqui: o cliente é substituído por um fake
// via mock.module (node:test, --experimental-test-module-mocks — ligado em
// "test:crm" no package.json só para isto) ANTES do 1º import de fetchAll.ts,
// e o fake reaplica a MESMA lógica de offset/limit/count que o PostgREST real
// aplicaria sobre um array em memória — não uma sequência de respostas
// pré-roteirizadas, para que o teste também prove a matemática de paginação
// da própria função, não só que ela "chama supabase 2x".
//
// Rodar: npx tsx --test --experimental-test-module-mocks src/lib/crm/fetchAll.test.ts
// ---------------------------------------------------------------------------
import { test, mock } from "node:test";
import assert from "node:assert/strict";

type Linha = { id: number; status?: string };

type EstadoFake = {
  linhas: Linha[];
  /** offset que, se pedido, devolve { error } em vez de dados (simula falha no meio do stream). */
  falharNoOffset: number | null;
  chamadasRange: { offset: number; comCount: boolean; filtros: Record<string, unknown> }[];
  /** Chamadas `head:true` sem `.range()` — só existem com `opts.parallelCount`. */
  chamadasHead: { filtros: Record<string, unknown> }[];
};

// mock.module só pode registrar CADA especificador uma vez por processo —
// então o fake é registrado UMA vez, lendo o estado de uma referência mutável
// (estadoAtivo), e cada teste troca o CONTEÚDO de estadoAtivo.current antes de
// chamar fetchAllRows, em vez de re-registrar o mock.
const estadoAtivo: { current: EstadoFake } = {
  current: { linhas: [], falharNoOffset: null, chamadasRange: [], chamadasHead: [] },
};

function criarSupabaseFake() {
  return {
    from(_tabela: string) {
      return {
        select(_select: string, opts?: { count?: string; head?: boolean }) {
          const filtros: Record<string, unknown> = {};
          const contarFiltradas = () => {
            let filtradas = estadoAtivo.current.linhas;
            for (const [coluna, valor] of Object.entries(filtros)) {
              filtradas = filtradas.filter(
                (l) => (l as Record<string, unknown>)[coluna] === valor,
              );
            }
            return filtradas;
          };
          const builder = {
            eq(coluna: string, valor: unknown) {
              filtros[coluna] = valor;
              return builder;
            },
            range(from: number, to: number) {
              const estado = estadoAtivo.current;
              estado.chamadasRange.push({
                offset: from,
                comCount: opts?.count === "exact",
                filtros: { ...filtros },
              });
              if (estado.falharNoOffset !== null && from === estado.falharNoOffset) {
                return Promise.resolve({
                  data: null,
                  error: { message: "falha simulada" },
                  count: null,
                });
              }
              const filtradas = contarFiltradas();
              const slice = filtradas.slice(from, to + 1);
              return Promise.resolve({
                data: slice,
                error: null,
                count: opts?.count === "exact" ? filtradas.length : null,
              });
            },
            // Awaitável diretamente, sem `.range()` — mesmo padrão do
            // supabase-js real, usado pelas requisições `head:true` de
            // `parallelCount` (ver fetchAll.ts): nunca transfere linhas,
            // só resolve o `count` via `Prefer: count=exact`.
            then(
              resolve: (v: { data: null; error: null; count: number }) => void,
            ) {
              estadoAtivo.current.chamadasHead.push({ filtros: { ...filtros } });
              resolve({ data: null, error: null, count: contarFiltradas().length });
            },
          };
          return builder;
        },
      };
    },
  };
}

// `exports` (não `namedExports`, deprecado) — @types/node 22.x ainda não tem
// esse campo tipado (API experimental do Node 24), daí o `as never` só na
// opção; o mock em si funciona normalmente (confirmado rodando os testes).
mock.module("@/integrations/supabase/client", {
  exports: { supabase: criarSupabaseFake() },
} as never);
const { fetchAllRows } = await import("./fetchAll.ts");

function novoEstado(linhas: Linha[], falharNoOffset: number | null = null): EstadoFake {
  const estado: EstadoFake = { linhas, falharNoOffset, chamadasRange: [], chamadasHead: [] };
  estadoAtivo.current = estado;
  return estado;
}

function gerarLinhas(n: number, statusPar = "ativo", statusImpar = "inativo"): Linha[] {
  return Array.from({ length: n }, (_, i) => ({
    id: i,
    status: i % 2 === 0 ? statusPar : statusImpar,
  }));
}

test("fetchAllRows: lote vazio devolve array vazio, numa única chamada", async () => {
  const estado = novoEstado([]);
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.deepEqual(resultado, []);
  assert.equal(
    estado.chamadasRange.length,
    1,
    "0 linhas não deveria disparar nenhuma página extra",
  );
});

test("fetchAllRows: 1 única página (bem abaixo de 1000) faz exatamente 1 chamada", async () => {
  const estado = novoEstado(gerarLinhas(37));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(resultado.length, 37);
  assert.deepEqual(
    resultado.map((l) => l.id),
    estado.linhas.map((l) => l.id),
  );
  assert.equal(estado.chamadasRange.length, 1);
});

test("fetchAllRows: EXATAMENTE 1000 linhas (limite da 1ª página) não dispara 2ª página — total <= pageSize encerra", async () => {
  const estado = novoEstado(gerarLinhas(1000));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(resultado.length, 1000);
  assert.equal(
    estado.chamadasRange.length,
    1,
    "1000 linhas cabem inteiras na 1ª página — nunca uma 2ª chamada desnecessária",
  );
});

test("fetchAllRows: 1001 linhas (1 a mais que o limite da página) busca a 2ª página com exatamente 1 linha", async () => {
  const estado = novoEstado(gerarLinhas(1001));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(resultado.length, 1001);
  assert.equal(estado.chamadasRange.length, 2);
  assert.equal(estado.chamadasRange[1].offset, 1000);
});

test("fetchAllRows: múltiplas páginas com a última PARCIAL (2500 linhas = 1000+1000+500) — nenhuma linha perdida, nenhuma duplicada, ordem preservada", async () => {
  const estado = novoEstado(gerarLinhas(2500));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(resultado.length, 2500);
  assert.deepEqual(
    resultado.map((l) => l.id),
    estado.linhas.map((l) => l.id),
    "ordem e identidade exatas, sem lacuna/duplicata",
  );
  assert.equal(new Set(resultado.map((l) => l.id)).size, 2500, "nenhum id duplicado");
  assert.equal(estado.chamadasRange.length, 3, "3 páginas: 0-999, 1000-1999, 2000-2499");
});

test("fetchAllRows: páginas restantes são buscadas em paralelo, não em série (Promise.all) — todas de uma vez, nos offsets certos", async () => {
  const estado = novoEstado(gerarLinhas(3500));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(resultado.length, 3500);
  assert.deepEqual(
    estado.chamadasRange.map((c) => c.offset),
    [0, 1000, 2000, 3000],
  );
});

test("fetchAllRows: erro na 1ª página propaga (throw) e nunca busca páginas seguintes", async () => {
  const estado = novoEstado(gerarLinhas(2500), 0);
  // O erro real propagado é o objeto cru do PostgREST ({message: ...}), não
  // um Error — assert.rejects com regex faz String(reason), que dá
  // "[object Object]" em vez do texto; validamos a forma real com uma função.
  await assert.rejects(
    () => fetchAllRows<Linha>("contatos", "id,status"),
    (err: unknown) => (err as { message: string }).message === "falha simulada",
  );
  assert.equal(
    estado.chamadasRange.length,
    1,
    "erro na 1ª página não pode disparar páginas seguintes",
  );
});

test("fetchAllRows: erro no MEIO do stream (numa página que não é a 1ª) também propaga (throw), nunca retorna dado parcial como se fosse completo", async () => {
  const estado = novoEstado(gerarLinhas(2500), 2000);
  await assert.rejects(
    () => fetchAllRows<Linha>("contatos", "id,status"),
    (err: unknown) => (err as { message: string }).message === "falha simulada",
  );
  // As 3 páginas já tinham sido disparadas em paralelo antes do erro ser visto.
  assert.equal(estado.chamadasRange.length, 3);
});

test("fetchAllRows: applyFilter é aplicado em TODAS as páginas (1ª e as seguintes), reduzindo o volume igualmente em todas", async () => {
  const linhas = gerarLinhas(2200, "ativo", "inativo");
  const estado = novoEstado(linhas);
  const resultado = await fetchAllRows<Linha>("contatos", "id,status", (q) =>
    q.eq("status", "ativo"),
  );
  const esperados = linhas.filter((l) => l.status === "ativo");
  assert.equal(resultado.length, esperados.length);
  assert.deepEqual(
    resultado.map((l) => l.id),
    esperados.map((l) => l.id),
  );
  assert.ok(
    estado.chamadasRange.every((c) => c.filtros.status === "ativo"),
    "toda página, inclusive as seguintes, precisa levar o mesmo filtro",
  );
});

test("fetchAllRows: 1ª chamada pede count exact; as páginas seguintes NÃO pedem count (economia — o total já é conhecido)", async () => {
  const estado = novoEstado(gerarLinhas(2500));
  await fetchAllRows<Linha>("contatos", "id,status");
  assert.equal(estado.chamadasRange[0].comCount, true);
  assert.ok(estado.chamadasRange.slice(1).every((c) => c.comCount === false));
});

// ---------------------------------------------------------------------------
// `opts.parallelCount` (auditoria de performance transversal) — opt-in,
// nunca o default (os 10 testes acima continuam cobrindo o comportamento sem
// `opts`, inalterado). Contagem via `head:true` isolada da 1ª página de
// dados, as duas disparadas juntas — ver comentário em fetchAll.ts.
// ---------------------------------------------------------------------------

test("fetchAllRows(parallelCount): tabela pequena — 1 chamada head + 1 chamada range, dado correto", async () => {
  const estado = novoEstado(gerarLinhas(37));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status", undefined, {
    parallelCount: true,
  });
  assert.equal(resultado.length, 37);
  assert.deepEqual(
    resultado.map((l) => l.id),
    estado.linhas.map((l) => l.id),
  );
  assert.equal(estado.chamadasHead.length, 1, "1 chamada head (contagem)");
  assert.equal(estado.chamadasRange.length, 1, "1 chamada range (dado da única página)");
  assert.equal(estado.chamadasRange[0].comCount, false, "a página de dado NUNCA pede count junto (isso é o objetivo)");
});

test("fetchAllRows(parallelCount): múltiplas páginas (3500 linhas) — 1 head + TODAS as páginas de dado em paralelo (nunca a 1ª isolada)", async () => {
  const estado = novoEstado(gerarLinhas(3500));
  const resultado = await fetchAllRows<Linha>("contatos", "id,status", undefined, {
    parallelCount: true,
  });
  assert.equal(resultado.length, 3500);
  assert.deepEqual(
    resultado.map((l) => l.id),
    estado.linhas.map((l) => l.id),
    "ordem e identidade exatas, sem lacuna/duplicata",
  );
  assert.equal(estado.chamadasHead.length, 1);
  assert.deepEqual(
    estado.chamadasRange.map((c) => c.offset),
    [0, 1000, 2000, 3000],
  );
  assert.ok(
    estado.chamadasRange.every((c) => c.comCount === false),
    "nenhuma página de dado pede count — só a chamada head pede",
  );
});

test("fetchAllRows(parallelCount): applyFilter aplicado tanto na chamada head quanto em todas as páginas de dado", async () => {
  const linhas = gerarLinhas(2200, "ativo", "inativo");
  const estado = novoEstado(linhas);
  const resultado = await fetchAllRows<Linha>(
    "contatos",
    "id,status",
    (q) => q.eq("status", "ativo"),
    { parallelCount: true },
  );
  const esperados = linhas.filter((l) => l.status === "ativo");
  assert.equal(resultado.length, esperados.length);
  assert.deepEqual(
    resultado.map((l) => l.id),
    esperados.map((l) => l.id),
  );
  assert.equal(estado.chamadasHead[0]?.filtros.status, "ativo");
  assert.ok(estado.chamadasRange.every((c) => c.filtros.status === "ativo"));
});

test("fetchAllRows(parallelCount): erro na 1ª página de dado propaga (throw), mesmo com a contagem tendo respondido", async () => {
  const estado = novoEstado(gerarLinhas(2500), 0);
  await assert.rejects(
    () =>
      fetchAllRows<Linha>("contatos", "id,status", undefined, { parallelCount: true }),
    (err: unknown) => (err as { message: string }).message === "falha simulada",
  );
  assert.equal(estado.chamadasHead.length, 1, "a contagem já tinha sido disparada em paralelo");
});

test("fetchAllRows(parallelCount): resultado idêntico ao modo default para o mesmo dataset (só muda o formato das requisições, nunca o dado)", async () => {
  const linhasA = gerarLinhas(2700);
  novoEstado(linhasA);
  const viaDefault = await fetchAllRows<Linha>("contatos", "id,status");

  const linhasB = gerarLinhas(2700);
  novoEstado(linhasB);
  const viaParallelCount = await fetchAllRows<Linha>("contatos", "id,status", undefined, {
    parallelCount: true,
  });

  assert.deepEqual(
    viaParallelCount.map((l) => l.id),
    viaDefault.map((l) => l.id),
  );
});
