// ---------------------------------------------------------------------------
// Testes de registrarTransicaoStatus() e atualizarContatoComTransicaoStatus()
// — histórico de transições de status (tabela historico_transicoes_status) e
// a proteção de concorrência (compare-and-swap) usada por toda troca de
// status de contato (contatos/index.tsx, contatos/$id.tsx, empresas/$id.tsx,
// useAtividadesData.ts). Usa um fake mínimo do client Supabase (só o
// encadeamento .from().update().eq().select() / .from().insert() que as
// funções realmente chamam), sem rede.
//
// Rodar: npx tsx --test src/lib/crm/historico.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { registrarTransicaoStatus, atualizarContatoComTransicaoStatus } from "./historico";

function supabaseFake({ erro = null }: { erro?: { message: string } | null } = {}) {
  const chamadas: { tabela: string; linha: unknown }[] = [];
  const client = {
    from(tabela: string) {
      return {
        insert: async (linha: unknown) => {
          chamadas.push({ tabela, linha });
          return { error: erro };
        },
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, chamadas };
}

test("registrarTransicaoStatus: grava na tabela historico_transicoes_status com os campos corretos", async () => {
  const { client, chamadas } = supabaseFake();
  await registrarTransicaoStatus(client, {
    contatoId: "c1",
    empresaId: "e1",
    statusAnterior: "Não abordado",
    statusNovo: "Convite enviado",
    origemAlteracao: "pagina_contato",
  });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].tabela, "historico_transicoes_status");
  assert.deepEqual(chamadas[0].linha, {
    contato_id: "c1",
    empresa_id: "e1",
    status_anterior: "Não abordado",
    status_novo: "Convite enviado",
    responsavel_id: null,
    origem_alteracao: "pagina_contato",
    observacao: null,
  });
});

test("registrarTransicaoStatus: nunca registra quando status anterior e novo são iguais (não é uma transição real)", async () => {
  const { client, chamadas } = supabaseFake();
  await registrarTransicaoStatus(client, {
    contatoId: "c1",
    statusAnterior: "Conectado",
    statusNovo: "Conectado",
    origemAlteracao: "pagina_empresa",
  });
  assert.equal(chamadas.length, 0);
});

test("registrarTransicaoStatus: registra normalmente quando statusAnterior é null (primeira transição conhecida)", async () => {
  const { client, chamadas } = supabaseFake();
  await registrarTransicaoStatus(client, {
    contatoId: "c1",
    statusAnterior: null,
    statusNovo: "Não abordado",
    origemAlteracao: "importacao",
  });
  assert.equal(chamadas.length, 1);
  assert.equal((chamadas[0].linha as { status_anterior: string | null }).status_anterior, null);
});

test("registrarTransicaoStatus: uma falha ao gravar (error do Supabase) nunca lança — best-effort", async () => {
  const { client } = supabaseFake({ erro: { message: "RLS negou" } });
  await assert.doesNotReject(() =>
    registrarTransicaoStatus(client, {
      contatoId: "c1",
      statusAnterior: "Não abordado",
      statusNovo: "Conectado",
      origemAlteracao: "atividades_hoje",
    }),
  );
});

test("registrarTransicaoStatus: preserva a origem informada (pagina_contato/pagina_empresa/atividades_hoje/etc.)", async () => {
  const { client, chamadas } = supabaseFake();
  for (const origem of ["pagina_contato", "pagina_empresa", "atividades_hoje", "extensao_linkedin", "automacao", "importacao", "manual", "verificacoes_sem_aceite"] as const) {
    await registrarTransicaoStatus(client, {
      contatoId: "c1",
      statusAnterior: "Não abordado",
      statusNovo: "Conectado",
      origemAlteracao: origem,
    });
  }
  assert.deepEqual(chamadas.map((c) => (c.linha as { origem_alteracao: string }).origem_alteracao), [
    "pagina_contato",
    "pagina_empresa",
    "atividades_hoje",
    "extensao_linkedin",
    "automacao",
    "importacao",
    "manual",
    "verificacoes_sem_aceite",
  ]);
});

// ---------------------------------------------------------------------------
// atualizarContatoComTransicaoStatus — compare-and-swap (Seção 17 do pedido de
// consolidação: protege contra clique duplo/resposta fora de ordem
// sobrescrevendo uma transição mais nova ou duplicando histórico).
//
// `statusAtual` simula o valor real já gravado no banco no momento do UPDATE
// — o fake só "afeta" a linha quando o filtro `.eq("status", ...)` (se
// presente) bate com esse valor, do mesmo jeito que um UPDATE real com WHERE
// status = X só afeta linhas onde isso é verdade.
// ---------------------------------------------------------------------------
function supabaseContatoFake({
  statusAtual = null as string | null,
  erroUpdate = null as { message: string } | null,
}: { statusAtual?: string | null; erroUpdate?: { message: string } | null } = {}) {
  const chamadas: { tipo: "update" | "insert-historico"; patch?: unknown; filtros?: Record<string, unknown>; linha?: unknown }[] = [];
  const client = {
    from(tabela: string) {
      if (tabela === "historico_transicoes_status") {
        return {
          insert: async (linha: unknown) => {
            chamadas.push({ tipo: "insert-historico", linha });
            return { error: null };
          },
        };
      }
      return {
        update(patch: unknown) {
          const filtros: Record<string, unknown> = {};
          const builder = {
            eq(coluna: string, valor: unknown) {
              filtros[coluna] = valor;
              return builder;
            },
            select: async (_colunas: string) => {
              chamadas.push({ tipo: "update", patch, filtros });
              if (erroUpdate) return { data: null, error: erroUpdate };
              if ("status" in filtros && filtros.status !== statusAtual) return { data: [], error: null };
              return { data: [{ id: filtros.id }], error: null };
            },
          };
          return builder;
        },
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, chamadas };
}

test("atualizarContatoComTransicaoStatus: sem transição, atualiza sem CAS e nunca grava histórico (campo comum, não é troca de status)", async () => {
  const { client, chamadas } = supabaseContatoFake();
  await atualizarContatoComTransicaoStatus(client, { id: "c1", patch: { prioridade: "Alta" } });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].tipo, "update");
  assert.equal((chamadas[0].filtros as Record<string, unknown>).status, undefined);
});

test("atualizarContatoComTransicaoStatus: com transição e status ainda igual ao lido na tela, aplica o UPDATE e grava o histórico", async () => {
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Não abordado" });
  await atualizarContatoComTransicaoStatus(client, {
    id: "c1",
    patch: { status: "Convite enviado" },
    transicao: { statusAnterior: "Não abordado", statusNovo: "Convite enviado", empresaId: "e1", origemAlteracao: "pagina_contato" },
  });
  assert.equal(chamadas.length, 2);
  assert.equal(chamadas[0].tipo, "update");
  assert.equal((chamadas[0].filtros as Record<string, unknown>).status, "Não abordado");
  assert.equal(chamadas[1].tipo, "insert-historico");
});

test("atualizarContatoComTransicaoStatus: status já mudou por outra ação (CAS falha) — lança erro claro e NUNCA grava histórico duplicado", async () => {
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Convite enviado" });
  await assert.rejects(
    () =>
      atualizarContatoComTransicaoStatus(client, {
        id: "c1",
        patch: { status: "Conectado" },
        transicao: { statusAnterior: "Não abordado", statusNovo: "Conectado", empresaId: "e1", origemAlteracao: "pagina_contato" },
      }),
    /já foi atualizado por outra ação/,
  );
  assert.equal(chamadas.length, 1, "nunca deve chegar a gravar histórico depois de um CAS que falhou");
});

test("atualizarContatoComTransicaoStatus: erro do Supabase no UPDATE propaga e nunca é engolido silenciosamente", async () => {
  const { client } = supabaseContatoFake({ erroUpdate: { message: "RLS negou" } });
  await assert.rejects(() =>
    atualizarContatoComTransicaoStatus(client, {
      id: "c1",
      patch: { status: "Conectado" },
      transicao: { statusAnterior: "Não abordado", statusNovo: "Conectado", empresaId: null, origemAlteracao: "pagina_contato" },
    }),
  );
});
