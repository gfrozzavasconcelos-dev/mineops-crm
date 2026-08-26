// ---------------------------------------------------------------------------
// Testes reais de inserirEmLotes (grava em lotes de 200, refaz o lote
// linha a linha quando o INSERT em massa falha) — antes desta tarefa a
// função não tinha NENHUM teste próprio, apesar de ser o caminho de escrita
// compartilhado entre a importação geral (/importar) e a importação de
// contatos por empresa. Um bug aqui pode inflar/perder contagem ok/fail ou
// perder linhas quando 1 registro inválido está no meio de um lote válido.
//
// supabase real (rede) nunca entra aqui — mesmo mecanismo de fetchAll.test.ts
// (mock.module + --experimental-test-module-mocks, registrado 1x por
// processo; cada teste troca o estado mutável lido pelo fake).
//
// Rodar: npx tsx --test --experimental-test-module-mocks src/lib/crm/importLotes.test.ts
// ---------------------------------------------------------------------------
import { test, mock } from "node:test";
import assert from "node:assert/strict";

type Chamada = { tabela: string; payload: unknown };

type EstadoFake = {
  chamadas: Chamada[];
  /** Lote (array) falha no INSERT em massa quando o predicado devolve true. */
  loteFalha: (lote: Record<string, unknown>[]) => boolean;
  /** Depois do fallback linha a linha, cada item individual falha quando o predicado devolve true. */
  linhaFalha: (item: Record<string, unknown>) => boolean;
};

const estadoAtivo: { current: EstadoFake } = {
  current: { chamadas: [], loteFalha: () => false, linhaFalha: () => false },
};

let proximoId = 0;

function criarSupabaseFake() {
  return {
    from(tabela: string) {
      return {
        insert(payload: Record<string, unknown> | Record<string, unknown>[]) {
          const estado = estadoAtivo.current;
          estado.chamadas.push({ tabela, payload });
          const ehLote = Array.isArray(payload);
          const falhou = ehLote ? estado.loteFalha(payload) : estado.linhaFalha(payload);
          // supabase-js SEMPRE devolve `data` como array em .insert().select(),
          // mesmo para um único objeto inserido — replicar isso é o que importa
          // aqui (não é sobre o formato do PAYLOAD, que pode ser objeto solto).
          const itens = ehLote ? payload : [payload];
          const dados = falhou ? null : itens.map((p) => ({ ...p, id: `id-${proximoId++}` }));
          const resultado = { data: dados, error: falhou ? { message: "insert falhou" } : null };
          return {
            ...resultado,
            // Encadeável (retornarLinhas: true) — mesma forma { data, error }.
            select() {
              return Promise.resolve(resultado);
            },
            // `await supabase.from(t).insert(x)` sem .select(): o builder em
            // si precisa ser "then-ável" (thenable), exatamente como o
            // supabase-js real — um objeto plano só resolveria via await se
            // não fosse encadeado antes, então expomos .then() também.
            then(resolve: (v: typeof resultado) => void) {
              resolve(resultado);
            },
          };
        },
      };
    },
  };
}

// `exports` (não `namedExports`, deprecado) — @types/node 22.x ainda não tem
// esse campo tipado (API experimental do Node 24); mesma justificativa de
// fetchAll.test.ts.
mock.module("@/integrations/supabase/client", {
  exports: { supabase: criarSupabaseFake() },
} as never);
const { inserirEmLotes } = await import("./importLotes.ts");

function novoEstado(opts: Partial<Omit<EstadoFake, "chamadas">> = {}): EstadoFake {
  const estado: EstadoFake = {
    chamadas: [],
    loteFalha: opts.loteFalha ?? (() => false),
    linhaFalha: opts.linhaFalha ?? (() => false),
  };
  estadoAtivo.current = estado;
  return estado;
}

function gerarPayloads(n: number): Record<string, unknown>[] {
  return Array.from({ length: n }, (_, i) => ({ nome: `Item ${i}`, indice: i }));
}

test("inserirEmLotes: lote vazio não faz nenhuma chamada e devolve zeros", async () => {
  const estado = novoEstado();
  const resultado = await inserirEmLotes("contatos", []);
  assert.deepEqual(resultado, { ok: 0, fail: 0, linhas: [] });
  assert.equal(estado.chamadas.length, 0);
});

test("inserirEmLotes: payload abaixo do tamanho do lote (200) faz 1 único INSERT em massa", async () => {
  const estado = novoEstado();
  const resultado = await inserirEmLotes("contatos", gerarPayloads(50));
  assert.deepEqual(resultado, { ok: 50, fail: 0, linhas: [] });
  assert.equal(estado.chamadas.length, 1);
  assert.equal((estado.chamadas[0].payload as unknown[]).length, 50);
});

test("inserirEmLotes: EXATAMENTE 200 (tamanho do lote) faz 1 único INSERT — nunca um 2º lote vazio", async () => {
  const estado = novoEstado();
  const resultado = await inserirEmLotes("contatos", gerarPayloads(200));
  assert.equal(resultado.ok, 200);
  assert.equal(estado.chamadas.length, 1);
});

test("inserirEmLotes: 201 (1 a mais que o tamanho do lote) faz 2 INSERTs — o 2º com 1 item só (lote final parcial)", async () => {
  const estado = novoEstado();
  const resultado = await inserirEmLotes("contatos", gerarPayloads(201));
  assert.equal(resultado.ok, 201);
  assert.equal(estado.chamadas.length, 2);
  assert.equal((estado.chamadas[0].payload as unknown[]).length, 200);
  assert.equal((estado.chamadas[1].payload as unknown[]).length, 1);
});

test("inserirEmLotes: 450 itens = 3 lotes (200+200+50), todos ok, nenhum item perdido/duplicado", async () => {
  const estado = novoEstado();
  const payloads = gerarPayloads(450);
  const resultado = await inserirEmLotes("contatos", payloads);
  assert.equal(resultado.ok, 450);
  assert.equal(resultado.fail, 0);
  assert.equal(estado.chamadas.length, 3);
  const totalEnviado = estado.chamadas.reduce((acc, c) => acc + (c.payload as unknown[]).length, 0);
  assert.equal(
    totalEnviado,
    450,
    "soma de todos os lotes enviados precisa bater com o total, sem perda nem duplicata",
  );
});

test("inserirEmLotes: 1 lote com 1 item inválido no meio — refaz SÓ esse lote linha a linha, mantém as válidas e conta a inválida como fail (nunca derruba o lote inteiro)", async () => {
  const estado = novoEstado({
    loteFalha: (lote) => lote.some((p) => p.indice === 5),
    linhaFalha: (item) => item.indice === 5,
  });
  const resultado = await inserirEmLotes("contatos", gerarPayloads(10));
  assert.equal(
    resultado.ok,
    9,
    "9 válidas do lote de 10, mesmo com o INSERT em massa tendo falhado por causa de 1",
  );
  assert.equal(resultado.fail, 1);
  // 1 chamada em massa (falhou) + 10 chamadas individuais de fallback.
  assert.equal(estado.chamadas.length, 11);
});

test("inserirEmLotes: falha em massa num lote NUNCA afeta outro lote (lotes são independentes)", async () => {
  const estado = novoEstado({
    // Lote 1 (índices 0-199) tem o item inválido; lote 2 (200-249) é limpo.
    loteFalha: (lote) => lote.some((p) => p.indice === 3),
    linhaFalha: (item) => item.indice === 3,
  });
  const resultado = await inserirEmLotes("contatos", gerarPayloads(250));
  assert.equal(resultado.ok, 249);
  assert.equal(resultado.fail, 1);
  // Lote 1: 1 tentativa em massa (falha) + 200 individuais. Lote 2: 1 em massa (ok).
  assert.equal(estado.chamadas.length, 1 + 200 + 1);
});

test("inserirEmLotes: retornarLinhas=false (default) nunca popula `linhas`, mesmo com sucesso total", async () => {
  novoEstado();
  const resultado = await inserirEmLotes("contatos", gerarPayloads(30));
  assert.deepEqual(resultado.linhas, []);
});

test("inserirEmLotes: retornarLinhas=true devolve as linhas criadas (com id), uma por payload, na mesma quantidade do sucesso", async () => {
  novoEstado();
  const resultado = await inserirEmLotes("empresas", gerarPayloads(30), { retornarLinhas: true });
  assert.equal(resultado.ok, 30);
  assert.equal(resultado.linhas.length, 30);
  assert.ok(resultado.linhas.every((l) => typeof l.id === "string" && l.id.length > 0));
});

test("inserirEmLotes: retornarLinhas=true + fallback linha a linha também traz as linhas das que tiveram sucesso no fallback", async () => {
  novoEstado({
    loteFalha: (lote) => lote.some((p) => p.indice === 1),
    linhaFalha: (item) => item.indice === 1,
  });
  const resultado = await inserirEmLotes("empresas", gerarPayloads(5), { retornarLinhas: true });
  assert.equal(resultado.ok, 4);
  assert.equal(resultado.fail, 1);
  assert.equal(
    resultado.linhas.length,
    4,
    "as 4 que tiveram sucesso no fallback linha a linha devem trazer id",
  );
});

test("inserirEmLotes: cada chamada usa a tabela pedida (nunca uma tabela errada por engano de fechamento/reuso entre lotes)", async () => {
  const estado = novoEstado();
  await inserirEmLotes("oportunidades", gerarPayloads(250));
  assert.ok(estado.chamadas.every((c) => c.tabela === "oportunidades"));
});
