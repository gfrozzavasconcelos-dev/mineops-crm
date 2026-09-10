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
  marcarTransicaoComoCorretiva,
  simularMarcosEfetivos,
  ETAPAS_COM_MARCO_UNICO,
  type TentativaTransicao,
} from "./historico";
import { CORRECAO_TRANSICAO_STATUS_DISPONIVEL } from "./schemaFlags";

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
  for (const origem of [
    "pagina_contato",
    "pagina_empresa",
    "atividades_hoje",
    "extensao_linkedin",
    "automacao",
    "importacao",
    "manual",
    "verificacoes_sem_aceite",
  ] as const) {
    await registrarTransicaoStatus(client, {
      contatoId: "c1",
      statusAnterior: "Não abordado",
      statusNovo: "Conectado",
      origemAlteracao: origem,
    });
  }
  assert.deepEqual(
    chamadas.map((c) => (c.linha as { origem_alteracao: string }).origem_alteracao),
    [
      "pagina_contato",
      "pagina_empresa",
      "atividades_hoje",
      "extensao_linkedin",
      "automacao",
      "importacao",
      "manual",
      "verificacoes_sem_aceite",
    ],
  );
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
  const chamadas: { tipo: "update" | "rpc"; patch?: unknown; args?: Record<string, unknown> }[] =
    [];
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
    transicao: {
      statusAnterior: "Não abordado",
      statusNovo: "Convite enviado",
      empresaId: "e1",
      origemAlteracao: "pagina_contato",
    },
  });
  assert.equal(
    chamadas.length,
    1,
    "tudo numa única chamada de RPC — nunca 2 round-trips separados",
  );
  assert.equal(chamadas[0].tipo, "rpc");
  assert.deepEqual(chamadas[0].args, {
    p_contato_id: "c1",
    p_patch: { status: "Convite enviado" },
    p_status_anterior: "Não abordado",
    p_status_novo: "Convite enviado",
    p_empresa_id: "e1",
    p_origem_alteracao: "pagina_contato",
    // Sempre presente desde a consolidação de 2026-09-05 (null quando não há
    // correção) — a assinatura canônica é única, então mandar o parâmetro
    // nunca pode causar ambiguidade de overload.
    p_anula_transicao_id: null,
  });
});

test("atualizarContatoComTransicaoStatus: status já mudou por outra ação (CAS falha dentro da RPC) — lança erro claro", async () => {
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Convite enviado" });
  await assert.rejects(
    () =>
      atualizarContatoComTransicaoStatus(client, {
        id: "c1",
        patch: { status: "Conectado" },
        transicao: {
          statusAnterior: "Não abordado",
          statusNovo: "Conectado",
          empresaId: "e1",
          origemAlteracao: "pagina_contato",
        },
      }),
    /já foi atualizado por outra ação/,
  );
  assert.equal(
    chamadas.length,
    1,
    "uma única chamada de RPC — a atomicidade do rollback é garantida pelo Postgres, não por 2 chamadas client-side",
  );
});

test("atualizarContatoComTransicaoStatus: erro genérico do Supabase na RPC propaga e nunca é engolido silenciosamente", async () => {
  const { client } = supabaseContatoFake({
    statusAtual: "Não abordado",
    erroUpdate: { message: "RLS negou" },
  });
  await assert.rejects(() =>
    atualizarContatoComTransicaoStatus(client, {
      id: "c1",
      patch: { status: "Conectado" },
      transicao: {
        statusAnterior: "Outro status qualquer",
        statusNovo: "Conectado",
        empresaId: null,
        origemAlteracao: "pagina_contato",
      },
    }),
  );
});

// ---------------------------------------------------------------------------
// Correção operacional — CORRECAO_TRANSICAO_STATUS_DISPONIVEL passou a `true`
// em 2026-09-05, quando a migration de CONSOLIDAÇÃO
// (20260905120000_consolidar_crm_transicao_status_contato.sql) foi aplicada ao
// banco vivo, deixando UMA assinatura canônica de 9 args com idempotência de
// marco + correção operacional. Estes testes travam o caminho HABILITADO: a
// RPC passa a receber `p_anula_transicao_id` sempre (null quando não há
// correção), e `marcarTransicaoComoCorretiva` chama a RPC de verdade.
//
// A versão anterior destes testes travava o caminho DESLIGADO (recusa clara) e
// o próprio comentário pedia que fossem reescritos quando a flag virasse
// `true` — é o que está feito aqui.
// ---------------------------------------------------------------------------

test("atualizarContatoComTransicaoStatus: com a flag ligada, anulaTransicaoId chega à RPC como p_anula_transicao_id", async () => {
  assert.equal(
    CORRECAO_TRANSICAO_STATUS_DISPONIVEL,
    true,
    "ajustar este teste se a flag voltar a false (rollback da consolidação)",
  );
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Conectado" });
  await atualizarContatoComTransicaoStatus(client, {
    id: "c1",
    patch: { status: "Em nutrição" },
    transicao: {
      statusAnterior: "Conectado",
      statusNovo: "Em nutrição",
      empresaId: null,
      origemAlteracao: "pagina_contato",
      anulaTransicaoId: "r1",
    },
  });
  assert.equal(chamadas.length, 1);
  assert.deepEqual(chamadas[0].args, {
    p_contato_id: "c1",
    p_patch: { status: "Em nutrição" },
    p_status_anterior: "Conectado",
    p_status_novo: "Em nutrição",
    p_empresa_id: null,
    p_origem_alteracao: "pagina_contato",
    p_anula_transicao_id: "r1",
  });
});

test("atualizarContatoComTransicaoStatus: sem anulaTransicaoId, a RPC recebe p_anula_transicao_id NULL — nunca omitido (assinatura canônica única, sem ambiguidade de overload)", async () => {
  const { client, chamadas } = supabaseContatoFake({ statusAtual: "Não abordado" });
  await atualizarContatoComTransicaoStatus(client, {
    id: "c1",
    patch: { status: "Convite enviado" },
    transicao: {
      statusAnterior: "Não abordado",
      statusNovo: "Convite enviado",
      empresaId: "e1",
      origemAlteracao: "pagina_contato",
    },
  });
  assert.deepEqual(chamadas[0].args, {
    p_contato_id: "c1",
    p_patch: { status: "Convite enviado" },
    p_status_anterior: "Não abordado",
    p_status_novo: "Convite enviado",
    p_empresa_id: "e1",
    p_origem_alteracao: "pagina_contato",
    p_anula_transicao_id: null,
  });
});

test("atualizarContatoComTransicaoStatus: devolve o historico_id retornado pela RPC (base para o botão Desfazer imediato)", async () => {
  const { client } = supabaseContatoFake({ statusAtual: "Não abordado" });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (client as any).rpc = async () => ({ data: { ok: true, historico_id: "h123" }, error: null });
  const resultado = await atualizarContatoComTransicaoStatus(client, {
    id: "c1",
    patch: { status: "Convite enviado" },
    transicao: {
      statusAnterior: "Não abordado",
      statusNovo: "Convite enviado",
      empresaId: "e1",
      origemAlteracao: "pagina_contato",
    },
  });
  assert.deepEqual(resultado, { historicoId: "h123" });
});

test("marcarTransicaoComoCorretiva: com a flag ligada, chama crm_marcar_transicao_como_corretiva com os 3 parâmetros", async () => {
  const chamadas: { nome: string; args: Record<string, unknown> }[] = [];
  const client = {
    rpc: async (nome: string, args: Record<string, unknown>) => {
      chamadas.push({ nome, args });
      return { data: { ok: true }, error: null };
    },
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  await marcarTransicaoComoCorretiva(client, {
    contatoId: "c1",
    transicaoCorretivaId: "r2",
    transicaoCorrigidaId: "r1",
  });
  assert.equal(chamadas.length, 1);
  assert.equal(chamadas[0].nome, "crm_marcar_transicao_como_corretiva");
  assert.deepEqual(chamadas[0].args, {
    p_contato_id: "c1",
    p_transicao_corretiva_id: "r2",
    p_transicao_corrigida_id: "r1",
  });
});

test("marcarTransicaoComoCorretiva: AMBIGUO vira mensagem de usuário (nunca o texto cru do Postgres)", async () => {
  const client = {
    rpc: async () => ({
      data: null,
      error: { message: "P0001: AMBIGUO: existem transições reais entre as duas" },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  await assert.rejects(
    () =>
      marcarTransicaoComoCorretiva(client, {
        contatoId: "c1",
        transicaoCorretivaId: "r2",
        transicaoCorrigidaId: "r1",
      }),
    /existem mudanças reais entre as duas transições/,
  );
});

test("marcarTransicaoComoCorretiva: CORRECAO_INVALIDA vira mensagem de usuário", async () => {
  const client = {
    rpc: async () => ({
      data: null,
      error: { message: "P0001: CORRECAO_INVALIDA: transição já foi corrigida antes" },
    }),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
  await assert.rejects(
    () =>
      marcarTransicaoComoCorretiva(client, {
        contatoId: "c1",
        transicaoCorretivaId: "r2",
        transicaoCorrigidaId: "r1",
      }),
    /verifique se ela já não foi corrigida/,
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
    {
      contatoId: "c1",
      empresaId: "e1",
      statusAnterior: null,
      statusNovo: "Não conectado",
      origemAlteracao: "importacao",
    },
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
    {
      contatoId: "c1",
      empresaId: "e1",
      statusAnterior: null,
      statusNovo: "Não conectado",
      origemAlteracao: "importacao",
    },
    {
      contatoId: "c2",
      empresaId: "e1",
      statusAnterior: null,
      statusNovo: "Convite enviado",
      origemAlteracao: "importacao",
    },
    {
      contatoId: "c3",
      empresaId: "e2",
      statusAnterior: null,
      statusNovo: "Conectado",
      origemAlteracao: "importacao",
    },
  ]);
  assert.equal(chamadas.length, 1, "N contatos em UM único INSERT, nunca N round-trips");
  assert.equal(chamadas[0].linhas.length, 3);
  assert.deepEqual(
    (chamadas[0].linhas as { contato_id: string; status_novo: string }[]).map((l) => [
      l.contato_id,
      l.status_novo,
    ]),
    [
      ["c1", "Não conectado"],
      ["c2", "Convite enviado"],
      ["c3", "Conectado"],
    ],
  );
});

test("registrarTransicoesStatusEmLote: status inicial DIFERENTE do padrão (contato importado já em 'Convite enviado'/'Conectado') é preservado tal como veio, nunca forçado a 'Não conectado'", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    {
      contatoId: "c1",
      empresaId: null,
      statusAnterior: null,
      statusNovo: "Conectado",
      origemAlteracao: "importacao",
    },
  ]);
  assert.equal((chamadas[0].linhas[0] as { status_novo: string }).status_novo, "Conectado");
});

test("registrarTransicoesStatusEmLote: entradas com statusAnterior === statusNovo são descartadas (nunca é uma transição real), mesmo dentro de um lote com outras válidas", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    {
      contatoId: "c1",
      empresaId: null,
      statusAnterior: "Conectado",
      statusNovo: "Conectado",
      origemAlteracao: "importacao",
    },
    {
      contatoId: "c2",
      empresaId: null,
      statusAnterior: null,
      statusNovo: "Não conectado",
      origemAlteracao: "importacao",
    },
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
      {
        contatoId: "c1",
        empresaId: null,
        statusAnterior: null,
        statusNovo: "Não conectado",
        origemAlteracao: "importacao",
      },
    ]),
  );
});

test("registrarTransicoesStatusEmLote: preserva origem_alteracao 'importacao' em cada linha do lote", async () => {
  const { client, chamadas } = supabaseLoteFake();
  await registrarTransicoesStatusEmLote(client, [
    {
      contatoId: "c1",
      empresaId: null,
      statusAnterior: null,
      statusNovo: "Não conectado",
      origemAlteracao: "importacao",
    },
  ]);
  assert.equal(
    (chamadas[0].linhas[0] as { origem_alteracao: string }).origem_alteracao,
    "importacao",
  );
});

// ---------------------------------------------------------------------------
// IDEMPOTÊNCIA DE MARCO (auditoria de fechamento integral, 2026-09-04) —
// prova a lógica de `simularMarcosEfetivos` (mesma regra da RPC preparada em
// supabase/migrations/20260904150000_idempotencia_marco_transicao_status.sql,
// NÃO aplicada) antes de qualquer autorização de aplicação no banco vivo.
// ---------------------------------------------------------------------------

function t(statusAnterior: string | null, statusNovo: string): TentativaTransicao {
  return { statusAnterior, statusNovo };
}

test("simularMarcosEfetivos: primeira chegada a uma etapa grava marco", () => {
  const r = simularMarcosEfetivos([t("Não conectado", "Convite enviado")]);
  assert.equal(r[0].gravouMarco, true);
});

test("simularMarcosEfetivos: reentrada na MESMA etapa nunca grava um segundo marco", () => {
  const r = simularMarcosEfetivos([
    t("Não conectado", "Convite enviado"),
    t("Convite enviado", "Conectado"),
    t("Conectado", "Convite enviado"), // regressão — muda status, não é a etapa "Convite enviado" de novo? é sim
    t("Convite enviado", "Conectado"), // retorno a "Conectado" — já tem marco
  ]);
  assert.deepEqual(
    r.map((x) => x.gravouMarco),
    [true, true, false, false],
  );
  assert.equal(r[2].motivoPulo, "marco_ja_existe_para_esta_etapa");
  assert.equal(r[3].motivoPulo, "marco_ja_existe_para_esta_etapa");
});

test("TESTE CRÍTICO DE IDEMPOTÊNCIA (pedido explícito da tarefa) — CRM e extensão intercalados: Convite enviado=1 marco, Conectado=1 marco, nunca 3/4", () => {
  // Estado inicial: Não conectado.
  const tentativas: TentativaTransicao[] = [
    t("Não conectado", "Convite enviado"), // 1. CRM
    t("Convite enviado", "Conectado"), // 2. CRM
    t("Conectado", "Convite enviado"), // 3. Extensão (regressão real ou detecção equivocada)
    t("Convite enviado", "Conectado"), // 4. Extensão
    t("Conectado", "Convite enviado"), // 5. CRM
    t("Convite enviado", "Conectado"), // 6. CRM
    t("Conectado", "Conectado"), // 7. Extensão — reconfirma o que já é fato (no-op de status)
  ];
  const r = simularMarcosEfetivos(tentativas);
  const marcosConviteEnviado = r.filter((x) => x.statusNovo === "Convite enviado" && x.gravouMarco);
  const marcosConectado = r.filter((x) => x.statusNovo === "Conectado" && x.gravouMarco);
  assert.equal(marcosConviteEnviado.length, 1, "Convite enviado = 1 marco efetivo, nunca 3");
  assert.equal(marcosConectado.length, 1, "Conectado = 1 marco efetivo, nunca 4");
  // Passo 7 (Conectado -> Conectado) nem chega a ser uma transição real.
  assert.equal(r[6].motivoPulo, "status_nao_mudou");
});

test("TESTE INVERSO (pedido explícito da tarefa) — extensão primeiro, CRM depois: resultado semanticamente idêntico (a origem não altera o domínio)", () => {
  const tentativasExtensaoPrimeiro: TentativaTransicao[] = [
    t("Não conectado", "Convite enviado"), // extensão
    t("Convite enviado", "Conectado"), // extensão
    t("Conectado", "Convite enviado"), // CRM
    t("Convite enviado", "Conectado"), // CRM
  ];
  const rExtensaoPrimeiro = simularMarcosEfetivos(tentativasExtensaoPrimeiro);
  const marcosCE = rExtensaoPrimeiro.filter(
    (x) => x.statusNovo === "Convite enviado" && x.gravouMarco,
  );
  const marcosC = rExtensaoPrimeiro.filter((x) => x.statusNovo === "Conectado" && x.gravouMarco);
  assert.equal(marcosCE.length, 1);
  assert.equal(marcosC.length, 1);
  // Mesmo total de marcos efetivos do teste crítico acima (1+1), independente de qual lado começou.
});

test("simularMarcosEfetivos: sequência completa da cadência (Convite enviado -> Conectado -> Em nutrição -> Em agendamento -> Agendado -> Em proposta) grava exatamente 1 marco por etapa", () => {
  const tentativas: TentativaTransicao[] = [
    t("Não conectado", "Convite enviado"),
    t("Convite enviado", "Conectado"),
    t("Conectado", "Em nutrição"),
    t("Em nutrição", "Em agendamento"),
    t("Em agendamento", "Agendado"),
    t("Agendado", "Em proposta"),
  ];
  const r = simularMarcosEfetivos(tentativas);
  assert.ok(r.every((x) => x.gravouMarco));
  assert.equal(new Set(r.map((x) => x.statusNovo)).size, ETAPAS_COM_MARCO_UNICO.length);
});

test("simularMarcosEfetivos: 'Perdido' SEMPRE grava marco novo, mesmo repetido (encerramento pode se repetir após reativação, nunca deduplicado)", () => {
  const tentativas: TentativaTransicao[] = [
    t("Conectado", "Perdido"),
    t("Perdido", "Não conectado"), // reativação
    t("Não conectado", "Perdido"), // perdido de novo
  ];
  const r = simularMarcosEfetivos(tentativas);
  assert.ok(
    r.every((x) => x.gravouMarco),
    "Perdido/Não conectado nunca entram na dedup de marco único",
  );
});

test("simularMarcosEfetivos: 'Não conectado' nunca entra na dedup de marco único (população-base, sempre readquirível)", () => {
  const tentativas: TentativaTransicao[] = [
    t("Convite enviado", "Não conectado"),
    t("Convite enviado", "Não conectado"), // hipotético segundo contato/segunda regressão — sem dedup aqui
  ];
  const r = simularMarcosEfetivos(tentativas);
  assert.ok(r.every((x) => x.gravouMarco));
});

test("simularMarcosEfetivos: idempotência ≠ bloquear status — TODA tentativa de transição é considerada uma mudança de status válida, mesmo quando o marco de histórico é pulado", () => {
  const r = simularMarcosEfetivos([
    t("Não conectado", "Convite enviado"),
    t("Convite enviado", "Conectado"),
    t("Conectado", "Convite enviado"), // regressão — status MUDA (a função não impede isso, só decide sobre o histórico)
  ]);
  // As 3 tentativas são status_anterior !== status_novo — nenhuma seria bloqueada
  // pela regra de idempotência (ela só decide sobre o INSERT de histórico).
  assert.ok(r.every((x) => x.statusAnterior !== x.statusNovo));
});

test("simularMarcosEfetivos: nunca reordena — quem chega PRIMEIRO no array grava o marco, o segundo é quem é pulado (exatamente como o SELECT...FOR UPDATE real decidiria sob concorrência real entre CRM e extensão)", () => {
  // Duas tentativas concorrentes de "alcançar Conectado pela primeira vez" —
  // só a ordem de chegada muda entre os dois cenários.
  const crmPrimeiro: TentativaTransicao[] = [
    t("Convite enviado", "Conectado"), // CRM chega primeiro
    t("Convite enviado", "Conectado"), // extensão chega depois, mesmo marco
  ];
  const extensaoPrimeiro: TentativaTransicao[] = [
    t("Convite enviado", "Conectado"), // extensão chega primeiro
    t("Convite enviado", "Conectado"), // CRM chega depois, mesmo marco
  ];
  for (const cenario of [crmPrimeiro, extensaoPrimeiro]) {
    const r = simularMarcosEfetivos(cenario);
    assert.equal(r[0].gravouMarco, true, "quem chega primeiro sempre grava");
    assert.equal(r[1].gravouMarco, false, "quem chega depois nunca duplica");
  }
});
