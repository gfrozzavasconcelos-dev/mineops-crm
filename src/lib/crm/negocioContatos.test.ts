// ---------------------------------------------------------------------------
// Testes de queryKeyNegocioContatos/queryKeyNegocioContatosPorPagina e
// substituirVinculosNegocioContato() — unificação da chave de cache
// negocios-contatos/negocio-contatos e correção do delete-sem-verificação-de-
// erro em negocios_contatos. Usa um fake mínimo do client Supabase (só o
// encadeamento .from().delete().eq() / .from().insert() realmente chamados),
// sem rede.
//
// Rodar: npx tsx --test src/lib/crm/negocioContatos.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  QUERY_KEY_NEGOCIO_CONTATOS,
  queryKeyNegocioContatos,
  queryKeyNegocioContatosPorPagina,
  substituirVinculosNegocioContato,
} from "./negocioContatos";

function supabaseFake({
  erroDelete = null,
  erroInsert = null,
}: { erroDelete?: { message: string } | null; erroInsert?: { message: string } | null } = {}) {
  const chamadas: {
    tipo: "delete" | "insert";
    tabela: string;
    negocioId?: string;
    linhas?: unknown;
  }[] = [];
  const client = {
    from(tabela: string) {
      return {
        delete() {
          return {
            eq: async (_coluna: string, negocioId: string) => {
              chamadas.push({ tipo: "delete", tabela, negocioId });
              return { error: erroDelete };
            },
          };
        },
        insert: async (linhas: unknown) => {
          chamadas.push({ tipo: "insert", tabela, linhas });
          return { error: erroInsert };
        },
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, chamadas };
}

test("queryKeyNegocioContatos e queryKeyNegocioContatosPorPagina compartilham o mesmo prefixo — invalidar QUERY_KEY_NEGOCIO_CONTATOS cobre as duas telas", () => {
  assert.equal(queryKeyNegocioContatos("n1")[0], QUERY_KEY_NEGOCIO_CONTATOS);
  assert.equal(queryKeyNegocioContatosPorPagina(["n1", "n2"])[0], QUERY_KEY_NEGOCIO_CONTATOS);
});

test("queryKeyNegocioContatos: chave inclui o id do negócio", () => {
  assert.deepEqual(queryKeyNegocioContatos("abc"), ["negocio-contatos", "abc"]);
});

test("queryKeyNegocioContatosPorPagina: chave inclui a lista de ids da página", () => {
  assert.deepEqual(queryKeyNegocioContatosPorPagina(["a", "b"]), [
    "negocio-contatos",
    "por-pagina",
    ["a", "b"],
  ]);
});

test("substituirVinculosNegocioContato: remove vínculos antigos e insere os novos, nessa ordem", async () => {
  const { client, chamadas } = supabaseFake();
  await substituirVinculosNegocioContato(client, "n1", ["c1", "c2"]);
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[0].tipo, "delete");
  assert.equal(chamadas[0].negocioId, "n1");
  assert.equal(chamadas[1].tipo, "insert");
  assert.deepEqual(chamadas[1].linhas, [
    { negocio_id: "n1", contato_id: "c1" },
    { negocio_id: "n1", contato_id: "c2" },
  ]);
});

test("substituirVinculosNegocioContato: lista vazia remove os vínculos antigos e NUNCA chama insert (negócio sem contatos é um estado válido)", async () => {
  const { client, chamadas } = supabaseFake();
  await substituirVinculosNegocioContato(client, "n1", []);
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].tipo, "delete");
});

test("substituirVinculosNegocioContato: falha no delete lança erro e NUNCA chega a chamar insert (correção do bug original)", async () => {
  const { client, chamadas } = supabaseFake({ erroDelete: { message: "RLS negou" } });
  await assert.rejects(
    () => substituirVinculosNegocioContato(client, "n1", ["c1"]),
    /falha ao remover vínculos antigos/,
  );
  assert.equal(chamadas.length, 1, "insert nunca deve ser chamado depois de um delete que falhou");
});

test("substituirVinculosNegocioContato: falha no insert lança erro que deixa claro que os vínculos antigos já foram removidos", async () => {
  const { client } = supabaseFake({ erroInsert: { message: "constraint violada" } });
  await assert.rejects(
    () => substituirVinculosNegocioContato(client, "n1", ["c1"]),
    /Vínculos antigos foram removidos, mas os novos contatos não puderam ser gravados/,
  );
});

// ---------------------------------------------------------------------------
// Achado da auditoria de 2026-08-13: a mensagem lançada interpolava
// erroDelete.message/erroInsert.message CRU — como mensagemErroAmigavel
// (format.ts) só filtra erro com `.code` (Postgres), um Error sem `.code`
// vazava esse texto técnico direto pro toast do usuário (ex.: nome de
// constraint do banco). Corrigido: a mensagem lançada nunca mais inclui o
// texto original do driver.
// ---------------------------------------------------------------------------

test("substituirVinculosNegocioContato: a mensagem de erro NUNCA inclui o texto cru do driver Postgres (nunca vaza pro toast do usuário)", async () => {
  const textoTecnicoDoDriver =
    'violates foreign key constraint "negocios_contatos_contato_id_fkey"';
  const { client } = supabaseFake({ erroDelete: { message: textoTecnicoDoDriver } });
  try {
    await substituirVinculosNegocioContato(client, "n1", ["c1"]);
    assert.fail("deveria ter lançado");
  } catch (e) {
    const mensagem = (e as Error).message;
    assert.ok(
      !mensagem.includes(textoTecnicoDoDriver),
      "a mensagem de erro não pode conter o texto cru do Postgres",
    );
    assert.ok(
      !("code" in (e as Error)),
      "o erro lançado precisa ser um Error puro (sem .code) — senão mensagemErroAmigavel mudaria de comportamento",
    );
  }
});
