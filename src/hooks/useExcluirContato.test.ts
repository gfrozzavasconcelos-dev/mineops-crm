// ---------------------------------------------------------------------------
// Regressão do erro 406 (achado da validação manual pós-migration): excluir um
// contato pela página de detalhe disparava um refetch de ["contato", id] com
// `.single()` sobre um registro que acabou de deixar de existir. Usa
// `MutationObserver` (mesmo motor interno de `useMutation`, sem React/DOM) para
// exercitar o ciclo real onMutate -> mutationFn -> onSuccess/onError contra um
// `QueryClient` de verdade — ver `docs/claude/testes.md` (política de teste
// sem jsdom no projeto).
//
// Rodar: npx tsx --test src/hooks/useExcluirContato.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { QueryClient, MutationObserver } from "@tanstack/react-query";
import { criarOpcoesExcluirContato } from "./useExcluirContato.ts";

function criarQueryClientDeTeste() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
}

function espiarInvalidateQueries(qc: QueryClient) {
  const chamadas: unknown[][] = [];
  const original = qc.invalidateQueries.bind(qc);
  qc.invalidateQueries = ((filtro?: { queryKey?: unknown[] }) => {
    chamadas.push(filtro?.queryKey ?? []);
    return original(filtro as never);
  }) as typeof qc.invalidateQueries;
  return chamadas;
}

function espiarCancelQueries(qc: QueryClient) {
  const chamadas: unknown[][] = [];
  const original = qc.cancelQueries.bind(qc);
  qc.cancelQueries = ((filtro?: { queryKey?: unknown[] }) => {
    chamadas.push(filtro?.queryKey ?? []);
    return original(filtro as never);
  }) as typeof qc.cancelQueries;
  return chamadas;
}

test("exclusão bem-sucedida: chama o delete, remove o contato do cache e avisa onSuccess", async () => {
  const qc = criarQueryClientDeTeste();
  const id = "contato-123";
  qc.setQueryData(["contato", id], { id, nome: "Fulano" });
  qc.setQueryData(["contato", id, "ultima-perda"], { data_transicao: "2026-01-01" });

  const deletarChamadas: string[] = [];
  let onSuccessChamadoCom: string | null = null;
  const opcoes = criarOpcoesExcluirContato(
    qc,
    {
      onSuccess: (idExcluido) => {
        onSuccessChamadoCom = idExcluido;
      },
    },
    async (idParam) => {
      deletarChamadas.push(idParam);
    },
  );

  const observer = new MutationObserver(qc, opcoes);
  const resultado = await observer.mutate(id);

  assert.equal(resultado, id);
  assert.deepEqual(deletarChamadas, [id]);
  assert.equal(onSuccessChamadoCom, id);
  // Cache do registro excluído (e do sub-registro "ultima-perda") removido —
  // nenhum observer consegue mais refazer o fetch de um contato que não existe.
  assert.equal(qc.getQueryData(["contato", id]), undefined);
  assert.equal(qc.getQueryData(["contato", id, "ultima-perda"]), undefined);
});

test('invalida listas e contadores relevantes, nunca o prefixo genérico ["contato"]', async () => {
  const qc = criarQueryClientDeTeste();
  const id = "contato-456";
  const invalidadas = espiarInvalidateQueries(qc);

  const opcoes = criarOpcoesExcluirContato(qc, undefined, async () => {});
  const observer = new MutationObserver(qc, opcoes);
  await observer.mutate(id);

  const prefixos = invalidadas.map((k) => k[0]);
  for (const esperado of [
    "contatos",
    "contatos-dedicado",
    "contatos-sem-empresa-count",
    "contatos-atividade-vencida-count",
    "dashboard",
    "atividades",
    "alta-prioridade",
    "contatos-min-nome",
    "contatos-por-empresa",
  ]) {
    assert.ok(prefixos.includes(esperado), `esperava invalidar algo prefixado por "${esperado}"`);
  }
  // Regressão do 406: nunca mais invalidar ["contato"] sozinho (sem id) — era
  // isso que forçava o refetch de .single() sobre o registro já excluído
  // enquanto a página de detalhe ainda estava montada.
  assert.ok(!invalidadas.some((k) => k.length === 1 && k[0] === "contato"));
});

test('cancela o fetch de ["contato", id] (e do sub-registro) antes de excluir', async () => {
  const qc = criarQueryClientDeTeste();
  const id = "contato-789";
  const cancelamentos = espiarCancelQueries(qc);

  const opcoes = criarOpcoesExcluirContato(qc, undefined, async () => {});
  const observer = new MutationObserver(qc, opcoes);
  await observer.mutate(id);

  assert.deepEqual(cancelamentos, [["contato", id]]);
});

test("erro ao excluir: propaga o erro, não navega como sucesso e preserva o cache", async () => {
  const qc = criarQueryClientDeTeste();
  const id = "contato-999";
  qc.setQueryData(["contato", id], { id, nome: "Fulano" });

  let onSuccessChamado = false;
  const opcoes = criarOpcoesExcluirContato(
    qc,
    {
      onSuccess: () => {
        onSuccessChamado = true;
      },
    },
    async () => {
      throw new Error("Falha de rede ao excluir");
    },
  );

  const observer = new MutationObserver(qc, opcoes);
  await assert.rejects(() => observer.mutate(id), /Falha de rede ao excluir/);

  assert.equal(onSuccessChamado, false);
  assert.deepEqual(qc.getQueryData(["contato", id]), { id, nome: "Fulano" });
});

test("duas exclusões concorrentes do mesmo id nunca deixam o cache do contato de pé", async () => {
  // Não substitui o guard de UI (`disabled={excluirMut.isPending}`, já presente
  // no botão de confirmação) — cobre a garantia de nível de dado: mesmo que a
  // mutation seja disparada duas vezes para o mesmo id (dois cliques antes do
  // primeiro re-render desabilitar o botão), o resultado final do cache é
  // consistente (contato removido), nunca uma exclusão "perdida" reescrevendo
  // um contato que a outra já tinha apagado.
  const qc = criarQueryClientDeTeste();
  const id = "contato-duplo-clique";
  qc.setQueryData(["contato", id], { id, nome: "Fulano" });

  let deletarChamadas = 0;
  const opcoes = criarOpcoesExcluirContato(qc, undefined, async () => {
    deletarChamadas++;
  });

  const observerA = new MutationObserver(qc, opcoes);
  const observerB = new MutationObserver(qc, opcoes);
  await Promise.all([observerA.mutate(id), observerB.mutate(id)]);

  assert.equal(deletarChamadas, 2);
  assert.equal(qc.getQueryData(["contato", id]), undefined);
});
