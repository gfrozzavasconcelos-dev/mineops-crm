// ---------------------------------------------------------------------------
// Testes de registrarTransicaoStatus() — histórico de transições de status
// (tabela historico_transicoes_status). Usa um fake mínimo do client Supabase
// (só o encadeamento .from().insert() que a função realmente chama), sem rede.
//
// Rodar: npx tsx --test src/lib/crm/historico.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { registrarTransicaoStatus } from "./historico";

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
