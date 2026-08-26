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
import {
  registrarTransicaoStatus,
  atualizarContatoComTransicaoStatus,
  registrarTransicoesStatusEmLote,
} from "./historico";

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
// atualizarContatoComTransicaoStatus — ATÔMICO desde 2026-08-25 (fechamento
// definitivo do histórico operacional): com `transicao`, delega inteiramente
// à RPC `crm_transicao_status_contato` (migration
// 20260825220000_transicao_status_contato_atomica.sql, homologada contra o
// banco real — ver relatório da tarefa). Sem `transicao`, continua um
// `.update()` comum via PostgREST, sem CAS nem histórico, sem mudança de
// comportamento.
//
// `statusAtual` simula o valor real já gravado no banco: o fake RPC só
// "sucede" quando `p_status_anterior` bate com esse valor — mesmo
// comportamento do CAS real dentro da função Postgres.
// ---------------------------------------------------------------------------
function supabaseContatoFake({
  statusAtual = null as string | null,
  erroUpdate = null as { message: string } | null,
}: { statusAtual?: string | null; erroUpdate?: { message: string } | null } = {}) {
  const chamadas: { tipo: "update" | "rpc"; patch?: unknown; args?: Record<string, unknown> }[] = [];
  const client = {
    from(_tabela: string) {
      return {
        update(patch: unknown) {
          return {
            eq: async (_coluna: string, _valor: unknown) => {
              chamadas.push({ tipo: "update", patch });
              return { error: null };
            },
          };
        },
      };
    },
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chamadas.push({ tipo: "rpc", args });
      if (nome !== "crm_transicao_status_contato") throw new Error(`RPC inesperada: ${nome}`);
      if (erroUpdate) return { data: null, error: erroUpdate };
      if (args.p_status_anterior !== statusAtual) {
        return { data: null, error: { message: "P0001: CONCORRENCIA: contato já foi atualizado" } };
      }
      return { data: { ok: true }, error: null };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, chamadas };
}

test("atualizarContatoComTransicaoStatus: sem transição, faz UPDATE comum via PostgREST — nunca chama a RPC", async () => {
  const { client, chamadas } = supabaseContatoFake();
  await atualizarContatoComTransicaoStatus(client, { id: "c1", patch: { prioridade: "Alta" } });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].tipo, "update");
});

test("atualizarContatoComTransicaoStatus: com transição e status ainda igual ao lido na tela, chama a RPC atômica com os parâmetros corretos", async () => {
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Não abordado" });
  await atualizarContatoComTransicaoStatus(client, {
    id: "c1",
    patch: { status: "Convite enviado" },
    transicao: { statusAnterior: "Não abordado", statusNovo: "Convite enviado", empresaId: "e1", origemAlteracao: "pagina_contato" },
  });
  assert.equal(chamadas.length, 1, "tudo numa única chamada de RPC — nunca 2 round-trips separados");
  assert.equal(chamadas[0].tipo, "rpc");
  assert.deepEqual(chamadas[0].args, {
    p_contato_id: "c1",
    p_patch: { status: "Convite enviado" },
    p_status_anterior: "Não abordado",
    p_status_novo: "Convite enviado",
    p_empresa_id: "e1",
    p_origem_alteracao: "pagina_contato",
  });
});

test("atualizarContatoComTransicaoStatus: status já mudou por outra ação (CAS falha dentro da RPC) — lança erro claro", async () => {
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
  assert.equal(chamadas.length, 1, "uma única chamada de RPC — a atomicidade do rollback é garantida pelo Postgres, não por 2 chamadas client-side");
});

test("atualizarContatoComTransicaoStatus: erro genérico do Supabase na RPC propaga e nunca é engolido silenciosamente", async () => {
  const { client } = supabaseContatoFake({ statusAtual: "Não abordado", erroUpdate: { message: "RLS negou" } });
  await assert.rejects(() =>
    atualizarContatoComTransicaoStatus(client, {
      id: "c1",
      patch: { status: "Conectado" },
      transicao: { statusAnterior: "Outro status qualquer", statusNovo: "Conectado", empresaId: null, origemAlteracao: "pagina_contato" },
    }),
  );
});

// ---------------------------------------------------------------------------
// registrarTransicoesStatusEmLote — audit trail da importação em lote (Seção
// 1 da auditoria de 2026-08-14). UM único INSERT com N linhas — nunca N
// round-trips sequenciais; mesmo contrato best-effort da versão singular.
// ---------------------------------------------------------------------------
function supabaseLoteFake({ erro = null }: { erro?: { message: string } | null } = {}) {
  const chamadas: { tabela: string; linhas: unknown[] }[] = [];
  const client = {
    from(tabela: string) {
      return {
        insert: async (linhas: unknown[]) => {
          chamadas.push({ tabela, linhas });
          return { error: erro };
        },
      };
    },
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { client: client as any, chamadas };
}

test("registrarTransicoesStatusEmLote: contato novo importado gera exatamente 1 evento de histórico inicial (statusAnterior null)", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    { contatoId: "c1", empresaId: "e1", statusAnterior: null, statusNovo: "Não conectado", origemAlteracao: "importacao" },
  ]);
  assert.equal(chamadas.length, 1, "um único INSERT, não um por contato");
  assert.equal(chamadas[0].tabela, "historico_transicoes_status");
  assert.deepEqual(chamadas[0].linhas, [
    {
      contato_id: "c1",
      empresa_id: "e1",
      status_anterior: null,
      status_novo: "Não conectado",
      responsavel_id: null,
      origem_alteracao: "importacao",
      observacao: null,
    },
  ]);
});

test("registrarTransicoesStatusEmLote: múltiplos contatos do mesmo lote geram 1 INSERT com N linhas, cada uma com seu próprio contato/status", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    { contatoId: "c1", empresaId: "e1", statusAnterior: null, statusNovo: "Não conectado", origemAlteracao: "importacao" },
    { contatoId: "c2", empresaId: "e1", statusAnterior: null, statusNovo: "Convite enviado", origemAlteracao: "importacao" },
    { contatoId: "c3", empresaId: "e2", statusAnterior: null, statusNovo: "Conectado", origemAlteracao: "importacao" },
  ]);
  assert.equal(chamadas.length, 1, "N contatos em UM único INSERT, nunca N round-trips");
  assert.equal(chamadas[0].linhas.length, 3);
  assert.deepEqual(
    (chamadas[0].linhas as { contato_id: string; status_novo: string }[]).map((l) => [l.contato_id, l.status_novo]),
    [["c1", "Não conectado"], ["c2", "Convite enviado"], ["c3", "Conectado"]],
  );
});

test("registrarTransicoesStatusEmLote: status inicial DIFERENTE do padrão (contato importado já em 'Convite enviado'/'Conectado') é preservado tal como veio, nunca forçado a 'Não conectado'", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    { contatoId: "c1", empresaId: null, statusAnterior: null, statusNovo: "Conectado", origemAlteracao: "importacao" },
  ]);
  assert.equal((chamadas[0].linhas[0] as { status_novo: string }).status_novo, "Conectado");
});

test("registrarTransicoesStatusEmLote: entradas com statusAnterior === statusNovo são descartadas (nunca é uma transição real), mesmo dentro de um lote com outras válidas", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    { contatoId: "c1", empresaId: null, statusAnterior: "Conectado", statusNovo: "Conectado", origemAlteracao: "importacao" },
    { contatoId: "c2", empresaId: null, statusAnterior: null, statusNovo: "Não conectado", origemAlteracao: "importacao" },
  ]);
  assert.equal(chamadas[0].linhas.length, 1, "só a transição real de c2 é gravada");
  assert.equal((chamadas[0].linhas[0] as { contato_id: string }).contato_id, "c2");
});

test("registrarTransicoesStatusEmLote: lista vazia nunca chama o banco (nenhum contato criado -> nenhum INSERT desnecessário)", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, []);
  assert.equal(chamadas.length, 0);
});

test("registrarTransicoesStatusEmLote: erro do Supabase no INSERT do lote nunca lança — best-effort, mesmo contrato da versão singular", async () => {
  const { client } = supabaseLoteFake({ erro: { message: "RLS negou" } });
  await assert.doesNotReject(() =>
    registrarTransicoesStatusEmLote(client, [
      { contatoId: "c1", empresaId: null, statusAnterior: null, statusNovo: "Não conectado", origemAlteracao: "importacao" },
    ]),
  );
});

test("registrarTransicoesStatusEmLote: preserva origem_alteracao 'importacao' em cada linha do lote", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    { contatoId: "c1", empresaId: null, statusAnterior: null, statusNovo: "Não conectado", origemAlteracao: "importacao" },
  ]);
  assert.equal((chamadas[0].linhas[0] as { origem_alteracao: string }).origem_alteracao, "importacao");
});
