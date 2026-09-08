// ---------------------------------------------------------------------------
// Teste mínimo e isolado para background.js (desta pasta) — mesmo padrão
// de linkedin-utils.test.mjs (node:vm, sem rede real). Cobre só as
// propriedades ESTÁTICAS do arquivo (nomes de coluna, roteamento de
// mensagens) que não exigem chamar fetch/chrome.storage de verdade — a
// lógica que fala com o Supabase continua fora deste arquivo de propósito
// (mesma nota de linkedin-utils.test.mjs).
//
// Regressão direta do achado real: CONTATOS_SELECT chegou a incluir uma
// coluna "empresa" que nunca existiu no schema (só "empresa_id", FK para
// empresas.id) — toda consulta/cadastro da extensão quebrava com
// "column contatos.empresa does not exist" assim que testada contra um
// Supabase real. Este teste garante que isso não volte a acontecer.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const linkedinUtilsSource = readFileSync(path.join(__dirname, "linkedin-utils.js"), "utf8");
const backgroundSource = readFileSync(path.join(__dirname, "background.js"), "utf8");

// Mesma chave/formato de STORAGE_KEY_AUTH_SESSION em background.js — usada
// como valor padrão do mock de chrome.storage.local.get abaixo, para que os
// testes já existentes (escritos antes da autenticação da extensão) continuem
// exercitando supabaseRequest normalmente, sem precisar de sessão explícita
// em cada um. Testes que precisam simular "sem sessão"/"sessão expirada"
// sobrescrevem chrome.storage.local.get por conta própria (ver seção de
// testes de autenticação, mais abaixo).
const CHAVE_SESSAO_TESTE = "mineops_crm_auth_session";
const SESSAO_VALIDA_TESTE = {
  access_token: "token-teste",
  refresh_token: "refresh-teste",
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  email: "teste@ecprojetos.com.br",
};

function carregarSandbox({
  onActionClicked,
  onTabsUpdated,
  onTabsActivated,
  onRuntimeMessage,
} = {}) {
  // onActionClicked/onTabsUpdated/onTabsActivated (opcionais): capturam a
  // função registrada pelo respectivo chrome.*.addListener no momento em que
  // background.js carrega — precisa ser passado ANTES de vm.runInContext
  // rodar o arquivo (top-level lets/consts não podem ser redeclarados
  // rodando o mesmo source 2x no mesmo contexto, então nunca recarregamos o
  // módulo depois).
  const sandbox = {
    URL: globalThis.URL,
    // background.js roda como service worker MV3 de verdade — aqui só
    // precisamos que carregar o arquivo não lance exceção; nenhuma destas
    // chamadas é exercitada pelos testes abaixo (só inspecionam constantes).
    chrome: {
      runtime: {
        onMessage: { addListener: onRuntimeMessage || (() => {}) },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
      },
      action: {
        onClicked: {
          addListener: onActionClicked || (() => {}),
        },
        setBadgeText: (opts) => {
          sandbox.__ultimoBadgeTexto = opts.text;
        },
        setBadgeBackgroundColor: (opts) => {
          sandbox.__ultimaBadgeCor = opts.color;
        },
      },
      storage: {
        local: {
          get: async () => ({ [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE }),
          set: async () => {},
          remove: async () => {},
        },
      },
      tabs: {
        onUpdated: { addListener: onTabsUpdated || (() => {}) },
        onActivated: { addListener: onTabsActivated || (() => {}) },
        sendMessage: (_tabId, _msg, cb) => cb && cb(undefined),
        get: async () => ({}),
        query: async () => [],
      },
      scripting: {
        executeScript: async () => [],
        insertCSS: async () => {},
      },
    },
    importScripts: () => {
      vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
    },
    fetch: async () => {
      throw new Error(
        "rede desabilitada neste teste — background.js não deve ser exercitado via rede aqui",
      );
    },
    AbortController: globalThis.AbortController,
    setTimeout: globalThis.setTimeout,
    clearTimeout: globalThis.clearTimeout,
    atob: globalThis.atob,
  };
  vm.createContext(sandbox);
  vm.runInContext(backgroundSource, sandbox, { filename: "background.js" });
  vm.runInContext(
    "this.CONTATOS_SELECT = CONTATOS_SELECT;" +
      "this.handleGetContactJourney = handleGetContactJourney;" +
      "this.handleRegistrarVerificacaoAceite = handleRegistrarVerificacaoAceite;" +
      "this.handleRegistrarInteracao = handleRegistrarInteracao;" +
      "this.EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL = EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL;" +
      "this.supabaseRequest = supabaseRequest;" +
      "this.handleMessage = handleMessage;",
    sandbox,
  );
  return sandbox;
}

test("CONTATOS_SELECT nunca seleciona a coluna inexistente 'contatos.empresa' (regressão)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  // Garante que não há "empresa" como coluna solta (nem no início, nem cercada
  // por vírgulas) — só "empresa_id" e o embed "empresas(...)" são aceitáveis.
  const colunas = CONTATOS_SELECT.split(",");
  assert.ok(
    !colunas.includes("empresa"),
    `CONTATOS_SELECT não deveria conter a coluna solta "empresa": ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT usa empresa_id (FK real) para vincular empresa", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.ok(
    CONTATOS_SELECT.split(",").includes("empresa_id"),
    `CONTATOS_SELECT deveria incluir "empresa_id": ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT traz o nome da empresa via embed do relacionamento (sem query extra)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.match(
    CONTATOS_SELECT,
    /empresas\(id,nome\)/,
    `CONTATOS_SELECT deveria embutir empresas(id,nome): ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT traz o responsável via embed do relacionamento", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.match(
    CONTATOS_SELECT,
    /responsaveis\(id,nome\)/,
    `CONTATOS_SELECT deveria embutir responsaveis(id,nome): ${CONTATOS_SELECT}`,
  );
});

test("CONTATOS_SELECT inclui prioridade e proximo_followup", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  const colunas = CONTATOS_SELECT.split(",");
  assert.ok(colunas.includes("prioridade"));
  assert.ok(colunas.includes("proximo_followup"));
});

test("CONTATOS_SELECT inclui observacoes (mesma consulta usada em todo o painel — sem request separado)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.ok(
    CONTATOS_SELECT.split(",").includes("observacoes"),
    `CONTATOS_SELECT deveria incluir "observacoes": ${CONTATOS_SELECT}`,
  );
});

test("chrome.runtime.onMessage: mensagem com sender.id de outra extensão é ignorada (achado da auditoria de segurança — defesa em profundidade)", () => {
  let listenerRegistrado = null;
  carregarSandbox({
    onRuntimeMessage: (fn) => {
      listenerRegistrado = fn;
    },
  });
  let respostaRecebida = "NUNCA_CHAMADO";
  assert.doesNotThrow(() =>
    listenerRegistrado({ type: "LIST_EMPRESAS" }, { id: "outra-extensao-qualquer" }, (r) => {
      respostaRecebida = r;
    }),
  );
  assert.equal(
    respostaRecebida,
    "NUNCA_CHAMADO",
    "sendResponse nunca deveria ser chamado para um sender.id diferente do próprio runtime.id",
  );
});

test("roteamento de mensagens inclui UPDATE_CONTACT_OBSERVACOES", () => {
  assert.match(backgroundSource, /case "UPDATE_CONTACT_OBSERVACOES":/);
});

test("handleUpdateObservacoes: PATCH inclui select= (confirma no próprio corpo da resposta, nunca precisa de SELECT separado)", () => {
  const trecho = backgroundSource.slice(
    backgroundSource.indexOf("async function handleUpdateObservacoes"),
  );
  const fimFuncao = trecho.indexOf("\nasync function", 1);
  const corpo = fimFuncao === -1 ? trecho : trecho.slice(0, fimFuncao);
  assert.match(corpo, /method: "PATCH"/);
  assert.match(corpo, /CONTATOS_SELECT/);
});

// ---------------------------------------------------------------------------
// Auditoria "extensão: status/edição/performance" — eliminação do N+1: cada
// update fazia PATCH + um SELECT de confirmação SEPARADO (e handleUpdateStatus/
// handleReagendarFollowup ainda faziam um SELECT prévio antes disso). Como o
// PATCH já pede `Prefer: return=representation` (supabaseRequest), adicionar
// `select=` na própria URL do PATCH faz a resposta já vir com a linha
// atualizada + embeds — nunca precisa reconsultar depois. Testes abaixo
// contam requisições HTTP reais (fetch mockado), não só leem o código-fonte.
// ---------------------------------------------------------------------------

test("handleUpdateObservacoes: 1 única requisição HTTP (antes eram 2 — PATCH + SELECT de confirmação)", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url, opts) => {
    chamadas++;
    assert.equal(opts.method, "PATCH");
    assert.match(String(url), /select=/);
    return { ok: true, status: 200, json: async () => [{ id: "c1", observacoes: "novo texto" }] };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_OBSERVACOES",
    id: "c1",
    observacoes: "novo texto",
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas, 1, "deveria fazer só 1 requisição HTTP");
});

test("handleUpdatePrioridade: 1 única requisição HTTP (antes eram 2)", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url, opts) => {
    chamadas++;
    assert.equal(opts.method, "PATCH");
    return { ok: true, status: 200, json: async () => [{ id: "c1", prioridade: "Alta" }] };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_PRIORIDADE",
    id: "c1",
    prioridade: "Alta",
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas, 1);
});

// ---------------------------------------------------------------------------
// ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico operacional,
// 2ª auditoria desta mesma tarefa): handleUpdateStatus tinha ficado para trás
// na 1ª passagem — só handleReagendarFollowup/handleRegistrarVerificacaoAceite
// haviam sido migrados para RPC, e handleUpdateStatus continuava com o PATCH
// (sem CAS nenhuma!) + INSERT best-effort separado. Corrigido para delegar
// inteiramente à mesma RPC crm_transicao_status_contato usada pelo CRM web
// (src/lib/crm/historico.ts) — 1 única requisição, atômica, com CAS real.
// ---------------------------------------------------------------------------

test("handleUpdateStatus: COM statusAnterior informado — 1 única chamada de RPC (nunca PATCH+INSERT separados)", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({
      url: String(url),
      method: opts.method,
      body: opts.body ? JSON.parse(opts.body) : null,
    });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        contato: { id: "c1", status: "Conectado", empresa_id: "e1", linkedin_normalizado: "x" },
      }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Conectado",
    statusAnterior: "Convite enviado",
    dataPrimeiraAbordagemAnterior: null,
    empresaId: "e1",
    responsavelId: "r1",
  });
  assert.equal(resp.ok, true);
  assert.equal(
    chamadas.length,
    1,
    "tudo numa única chamada de RPC — nunca PATCH + INSERT separados",
  );
  assert.equal(chamadas[0].method, "POST");
  assert.match(chamadas[0].url, /rpc\/crm_transicao_status_contato/);
  assert.equal(chamadas[0].body.p_contato_id, "c1");
  assert.equal(chamadas[0].body.p_status_anterior, "Convite enviado");
  assert.equal(chamadas[0].body.p_status_novo, "Conectado");
  assert.equal(chamadas[0].body.p_empresa_id, "e1");
  assert.equal(chamadas[0].body.p_responsavel_id, "r1");
  assert.equal(chamadas[0].body.p_origem_alteracao, "extensao_linkedin");
  assert.equal(chamadas[0].body.p_patch.status, "Conectado");
});

test("handleUpdateStatus: SEM statusAnterior (fallback de compatibilidade) — 1 GET de contatos + 1 chamada de RPC", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url, opts) => {
    chamadas++;
    if (opts.method === "GET") {
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            id: "c1",
            status: "Convite enviado",
            data_primeira_abordagem: null,
            linkedin_normalizado: "x",
            empresa_id: "e1",
            responsavel_id: "r1",
          },
        ],
      };
    }
    assert.match(String(url), /rpc\/crm_transicao_status_contato/);
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, contato: { id: "c1", status: "Conectado" } }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Conectado",
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas, 2);
});

test("handleUpdateStatus: CAS perde a corrida na RPC (erro CONCORRENCIA) -> erro de concorrência real, nunca sucesso silencioso (diferente da detecção automática, que perde a corrida graciosamente)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      code: "P0001",
      message: "CONCORRENCIA: contato c1 já foi atualizado por outra ação",
    }),
  });
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Conectado",
    statusAnterior: "Convite enviado",
    dataPrimeiraAbordagemAnterior: null,
  });
  assert.equal(
    resp.ok,
    false,
    "mudança manual de status é ação do usuário — CONCORRENCIA precisa aparecer como erro real, nunca um falso sucesso",
  );
  assert.equal(resp.code, "CONCORRENCIA");
});

// ---------------------------------------------------------------------------
// Reorganização de status/motivos de perda — "Perdido" exige perdaMotivos (1+
// motivo oficial); background.js valida de novo (2ª camada de defesa, nunca
// confia só na UI do content.js).
// ---------------------------------------------------------------------------

test("UPDATE_CONTACT_STATUS: status='Perdido' SEM perdaMotivos é rejeitado, nenhuma requisição HTTP é feita", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async () => {
    chamadas++;
    return { ok: true, status: 200, json: async () => [] };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Perdido",
    statusAnterior: "Em conversa",
    dataPrimeiraAbordagemAnterior: "2026-01-01",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
  assert.equal(chamadas, 0);
});

test("UPDATE_CONTACT_STATUS: status='Perdido' com perdaMotivos vazio ([]) é rejeitado", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Perdido",
    statusAnterior: "Em conversa",
    dataPrimeiraAbordagemAnterior: "2026-01-01",
    perdaMotivos: [],
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("UPDATE_CONTACT_STATUS: status='Perdido' com 1+ motivo oficial válido é aceito e grava motivo_perda (observação) dentro do p_patch da RPC", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), body: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        contato: { id: "c1", status: "Perdido", empresa_id: "e1", linkedin_normalizado: "x" },
      }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Perdido",
    statusAnterior: "Em conversa",
    dataPrimeiraAbordagemAnterior: "2026-01-01",
    perdaMotivos: ["sem_fit", "sem_resposta"],
    motivoPerda: "Não respondeu após 3 tentativas.",
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas.length, 1, "tudo numa única chamada de RPC");
  assert.equal(chamadas[0].body.p_patch.motivo_perda, "Não respondeu após 3 tentativas.");
});

test("UPDATE_CONTACT_STATUS: 'perda_motivos' vai dentro do p_patch da RPC agora que PERDA_MOTIVOS_DISPONIVEL é true — migration 20260713100000 aplicada em 2026-07-14 (confirmado empiricamente: coluna existe, 200 OK)", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), body: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        contato: { id: "c1", status: "Perdido", empresa_id: "e1", linkedin_normalizado: "x" },
      }),
    };
  };
  await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Perdido",
    statusAnterior: "Em conversa",
    dataPrimeiraAbordagemAnterior: "2026-01-01",
    perdaMotivos: ["sem_fit"],
  });
  assert.deepEqual(
    chamadas[0].body.p_patch.perda_motivos,
    ["sem_fit"],
    "perda_motivos deveria estar no p_patch da RPC agora que a coluna existe",
  );
});

test("UPDATE_CONTACT_STATUS: motivo fora da lista oficial (MOTIVOS_PERDA) é filtrado — nunca grava texto livre no lugar do motivo estruturado", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_STATUS",
    id: "c1",
    status: "Perdido",
    statusAnterior: "Em conversa",
    dataPrimeiraAbordagemAnterior: "2026-01-01",
    perdaMotivos: ["motivo-inventado-qualquer"],
  });
  assert.equal(
    resp.ok,
    false,
    "só motivo inválido -> lista fica vazia -> rejeitado, igual a não enviar nenhum",
  );
});

// ---------------------------------------------------------------------------
// ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico operacional):
// handleReagendarFollowup delega inteiramente à RPC
// crm_reagendar_followup_contato (migration 20260825200000, homologada
// contra o banco real — ver relatório da tarefa) via
// POST rest/v1/rpc/crm_reagendar_followup_contato. Substitui o par
// PATCH(CAS)+POST(interacoes) best-effort anterior por 1 única requisição.
// ---------------------------------------------------------------------------

test("handleReagendarFollowup: COM statusAtual informado — 1 única chamada de RPC, nunca 2 requisições separadas", async () => {
  const sandbox = carregarSandbox();
  // Achado desta investigação: o mock abaixo tinha uma data ABSOLUTA
  // hardcoded, que só batia com calcularProximoFollowupPorStatus (hoje + 7
  // dias) no dia em que o teste foi escrito — quebra a cada dia que passa
  // (não é bug de produção, é fragilidade do teste). Corrigido para computar
  // a data esperada com as MESMAS funções que o código real usa.
  const dataEsperada = sandbox.calcularProximoFollowupPorStatus(
    "Apresentação enviada",
    sandbox.hojeISO(),
  );
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: opts.method, corpo: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        ja_processado: false,
        contato: {
          id: "c1",
          proximo_followup: dataEsperada,
          empresa_id: "e1",
          responsavel_id: "r1",
        },
        interacao_id: "int-1",
      }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "REAGENDAR_FOLLOWUP",
    id: "c1",
    statusAtual: "Apresentação enviada",
  });
  assert.equal(resp.ok, true);
  assert.equal(
    chamadas.length,
    1,
    "tudo numa única chamada de RPC — nunca 2 requisições separadas por retry/duplo clique",
  );
  assert.equal(chamadas[0].method, "POST");
  assert.match(chamadas[0].url, /rpc\/crm_reagendar_followup_contato/);
  assert.equal(chamadas[0].corpo.p_contato_id, "c1");
  assert.equal(chamadas[0].corpo.p_novo_prazo, dataEsperada);
  assert.equal(
    chamadas[0].corpo.p_prazo_anterior,
    null,
    "sem proximoFollowupAtual informado, nunca inventa prazo anterior",
  );
  assert.equal(chamadas[0].corpo.p_origem, "extensao_linkedin");
});

test("handleReagendarFollowup: COM proximoFollowupAtual/empresaId/responsavelId — todos repassados como parâmetros da RPC", async () => {
  const sandbox = carregarSandbox();
  const dataEsperada = sandbox.calcularProximoFollowupPorStatus(
    "Apresentação enviada",
    sandbox.hojeISO(),
  );
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: opts.method, corpo: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ja_processado: false, contato: { id: "c1" } }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "REAGENDAR_FOLLOWUP",
    id: "c1",
    statusAtual: "Apresentação enviada",
    proximoFollowupAtual: "2026-08-20",
    empresaId: "e1",
    responsavelId: "r1",
  });
  assert.equal(resp.ok, true);
  assert.equal(
    chamadas[0].corpo.p_prazo_anterior,
    "2026-08-20",
    "prazo vigente antes desta ação, mesmo valor exibido pelo painel",
  );
  assert.equal(chamadas[0].corpo.p_empresa_id, "e1");
  assert.equal(chamadas[0].corpo.p_responsavel_id, "r1");
});

test("handleReagendarFollowup: proximoFollowupAtual null (contato nunca teve prazo) — enviado como null, nunca omitido nem inventado", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: opts.method, corpo: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ja_processado: false, contato: { id: "c1" } }),
    };
  };
  const resp = await sandbox.handleMessage({
    type: "REAGENDAR_FOLLOWUP",
    id: "c1",
    statusAtual: "Apresentação enviada",
    proximoFollowupAtual: null,
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas[0].corpo.p_prazo_anterior, null);
});

test("handleReagendarFollowup: CAS perde a corrida na RPC (erro CONCORRENCIA) -> erro de concorrência, nunca sucesso", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      code: "P0001",
      message: "CONCORRENCIA: contato c1 já foi atualizado por outra ação",
    }),
  });
  const resp = await sandbox.handleMessage({
    type: "REAGENDAR_FOLLOWUP",
    id: "c1",
    statusAtual: "Apresentação enviada",
    proximoFollowupAtual: "2026-08-20",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "CONCORRENCIA");
});

test("handleReagendarFollowup: SEM statusAtual (fallback) — 1 GET de contatos + 1 chamada de RPC", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url, opts) => {
    chamadas++;
    if (opts.method === "GET") {
      return {
        ok: true,
        status: 200,
        json: async () => [{ id: "c1", status: "Apresentação enviada" }],
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, ja_processado: false, contato: { id: "c1" } }),
    };
  };
  const resp = await sandbox.handleMessage({ type: "REAGENDAR_FOLLOWUP", id: "c1" });
  assert.equal(resp.ok, true);
  assert.equal(chamadas, 2);
});

// ---------------------------------------------------------------------------
// Novos handlers desta auditoria: LIST_RESPONSAVEIS e UPDATE_CONTACT_FIELDS
// (área/empresa/responsável/follow-up manual — campos que não existiam em
// lugar nenhum do painel antes).
// ---------------------------------------------------------------------------

test("LIST_RESPONSAVEIS: consulta responsaveis?select=id,nome&order=nome e devolve a lista", async () => {
  const sandbox = carregarSandbox();
  let urlChamada = null;
  sandbox.fetch = async (url) => {
    urlChamada = String(url);
    return { ok: true, status: 200, json: async () => [{ id: "r1", nome: "Fulano" }] };
  };
  const resp = await sandbox.handleMessage({ type: "LIST_RESPONSAVEIS" });
  assert.equal(resp.ok, true);
  assert.deepEqual(resp.responsaveis, [{ id: "r1", nome: "Fulano" }]);
  assert.match(urlChamada, /responsaveis\?select=id,nome&order=nome/);
});

test("LIST_EMPRESAS/LIST_RESPONSAVEIS: 2ª chamada dentro do TTL reaproveita o cache de chrome.storage.local, sem repetir a requisição HTTP (achado da auditoria de performance — antes cada aba consultava de novo)", async () => {
  const sandbox = carregarSandbox();
  let chamadasFetch = 0;
  sandbox.fetch = async () => {
    chamadasFetch++;
    return { ok: true, status: 200, json: async () => [{ id: "e1", nome: "Empresa 1" }] };
  };
  const armazenado = { [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.set = async (valores) => Object.assign(armazenado, valores);

  const primeira = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  const segunda = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });

  assert.equal(primeira.ok, true);
  assert.deepEqual(primeira.empresas, [{ id: "e1", nome: "Empresa 1" }]);
  assert.deepEqual(segunda.empresas, primeira.empresas);
  assert.equal(
    chamadasFetch,
    1,
    "a 2ª chamada dentro do TTL não deveria disparar uma nova requisição HTTP",
  );
});

test("LIST_EMPRESAS: cache expirado (fora do TTL) dispara uma nova requisição HTTP", async () => {
  const sandbox = carregarSandbox();
  let chamadasFetch = 0;
  sandbox.fetch = async () => {
    chamadasFetch++;
    return { ok: true, status: 200, json: async () => [{ id: "e1", nome: "Empresa 1" }] };
  };
  // Cache já presente, mas com timestamp muito antigo (fora do TTL de 90s).
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: {
      at: Date.now() - 200_000,
      data: [{ id: "velho", nome: "Desatualizado" }],
    },
  });
  sandbox.chrome.storage.local.set = async () => {};

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(chamadasFetch, 1, "cache expirado deveria disparar uma nova requisição");
  assert.deepEqual(resp.empresas, [{ id: "e1", nome: "Empresa 1" }]);
});

test("UPDATE_CONTACT_FIELDS: atualiza área/empresa/responsável/follow-up manual de uma vez, em 1 única requisição", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  let bodyEnviado = null;
  sandbox.fetch = async (url, opts) => {
    chamadas++;
    bodyEnviado = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "c1",
          area: "Operações",
          empresa_id: "e1",
          responsavel_id: "r1",
          proximo_followup: "2026-08-01",
        },
      ],
    };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_FIELDS",
    id: "c1",
    area: "Operações",
    empresaId: "e1",
    responsavelId: "r1",
    proximoFollowup: "2026-08-01",
  });
  assert.equal(resp.ok, true);
  assert.equal(chamadas, 1);
  assert.deepEqual(bodyEnviado, {
    area: "Operações",
    empresa_id: "e1",
    responsavel_id: "r1",
    proximo_followup: "2026-08-01",
  });
});

test("UPDATE_CONTACT_FIELDS: data de follow-up em formato inválido é rejeitada sem chamar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria chamar fetch para um payload inválido");
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_FIELDS",
    id: "c1",
    proximoFollowup: "01/08/2026",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test('UPDATE_CONTACT_FIELDS: permite limpar follow-up (string vazia -> null) e responsável ("" -> sem responsável)', async () => {
  const sandbox = carregarSandbox();
  let bodyEnviado = null;
  sandbox.fetch = async (url, opts) => {
    bodyEnviado = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => [{ id: "c1" }] };
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_FIELDS",
    id: "c1",
    proximoFollowup: "",
    responsavelId: "",
  });
  assert.equal(resp.ok, true);
  assert.deepEqual(bodyEnviado, { responsavel_id: null, proximo_followup: null });
});

test("UPDATE_CONTACT_FIELDS: nenhum campo reconhecido no payload -> erro de validação, nunca chama a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria chamar fetch sem nenhum campo reconhecido");
  };
  const resp = await sandbox.handleMessage({
    type: "UPDATE_CONTACT_FIELDS",
    id: "c1",
    campoInventado: "x",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("roteamento de mensagens inclui LIST_RESPONSAVEIS e UPDATE_CONTACT_FIELDS", () => {
  assert.match(backgroundSource, /case "LIST_RESPONSAVEIS":/);
  assert.match(backgroundSource, /case "UPDATE_CONTACT_FIELDS":/);
});

test("CONTATOS_SELECT inclui 'area' (campo já existia no schema — achado desta auditoria: nunca era selecionado pela extensão)", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  assert.ok(CONTATOS_SELECT.split(",").includes("area"));
});

test("roteamento de mensagens inclui os novos tipos (LIST_EMPRESAS, UPDATE_CONTACT_PRIORIDADE, REAGENDAR_FOLLOWUP)", () => {
  // Checagem estática de texto — evita chamar handleMessage de verdade (exigiria
  // mockar fetch/chrome.storage, fora do escopo deste arquivo de teste).
  assert.match(backgroundSource, /case "LIST_EMPRESAS":/);
  assert.match(backgroundSource, /case "UPDATE_CONTACT_PRIORIDADE":/);
  assert.match(backgroundSource, /case "REAGENDAR_FOLLOWUP":/);
});

test("handleCreateContact nunca monta payload com a chave 'empresa:' (só 'empresa_id:')", () => {
  // Garante que a correção não regrida por reintrodução do campo antigo no
  // payload de INSERT — busca literalmente por "empresa:" (dois pontos logo
  // depois, como chave de objeto), que não deveria aparecer em nenhum lugar
  // do arquivo (só "empresa_id:").
  const temChaveEmpresaTexto = /(?<!_id)\bempresa\s*:/.test(
    backgroundSource.replace(/empresa_id\s*:/g, ""),
  );
  assert.equal(
    temChaveEmpresaTexto,
    false,
    "background.js não deveria montar um payload com a chave 'empresa:' (coluna inexistente)",
  );
});

test("getConfig() nunca fica vazio — extensão funciona logo após carregar, sem configuração manual", async () => {
  // Simula instalação nova (chrome.storage.local vazio, nada salvo ainda) —
  // getConfig() deve resolver para DEFAULT_CONFIG, nunca para string vazia.
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({});
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
  assert.ok(
    config.key && config.key.length > 0,
    "key não deveria ficar vazia sem configuração manual",
  );
  assert.ok(
    !config.key.startsWith("sb_secret_"),
    "default nunca deve ser uma service_role/secret key",
  );
  // Default de produção — nunca um servidor de dev. Numa instalação nova o
  // botão "Abrir no CRM" tem que levar ao CRM real, não a um localhost que
  // provavelmente não está rodando.
  assert.equal(config.crmAppUrl, "https://crm.ecprojetos.com.br");
  assert.ok(
    !config.crmAppUrl.includes("localhost"),
    "default de crmAppUrl nunca deve ser um servidor local",
  );
});

test("getConfig() respeita configuração salva manualmente (options.html continua funcionando para override)", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://outro-projeto.supabase.co",
    crm_supabase_key: "sb_publishable_outra_chave",
    crm_app_url: "https://crm-producao.exemplo.com",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://outro-projeto.supabase.co");
  assert.equal(config.key, "sb_publishable_outra_chave");
  assert.equal(config.crmAppUrl, "https://crm-producao.exemplo.com");
});

// ---------------------------------------------------------------------------
// Auditoria final (nova tarefa): projeto Supabase antigo nunca é usado, nem
// silenciosamente por configuração já salva antes da migração de projeto.
// ---------------------------------------------------------------------------

test("getConfig() ignora URL salva do projeto antigo fhsjmfpivwlvamuiwqqd e cai no default oficial", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://fhsjmfpivwlvamuiwqqd.supabase.co",
    crm_supabase_key: "chave-do-projeto-antigo",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
  // A CHAVE salva ao lado da URL proibida também tem que ser descartada
  // (correção 2026-08-03): URL e chave são gravadas em par, então uma chave
  // salva junto de uma URL de projeto antigo é do MESMO projeto antigo.
  // Mantê-la produzia "URL nova + chave velha", que o Supabase responde com
  // 401/403 — o "erro de permissão" genérico que mandava investigar RLS
  // quando a causa real era configuração obsoleta.
  assert.equal(
    config.key,
    "sb_publishable_kRAQeHbHsaXM-qsHcdBUeQ_hgS0HESj",
    "chave do projeto antigo nunca deve sobreviver ao descarte da URL antiga",
  );
  assert.notEqual(config.key, "chave-do-projeto-antigo");
});

test("getConfig() ignora URL salva do outro projeto antigo kiokoitfuruyzlmshkza", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://kiokoitfuruyzlmshkza.supabase.co",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://biwzcyeziuggvnsvyyks.supabase.co");
});

test("handleSaveConfig rejeita URL de projeto antigo mesmo se o usuário tentar salvar manualmente", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleSaveConfig({
    url: "https://fhsjmfpivwlvamuiwqqd.supabase.co",
    key: "sb_publishable_x",
  });
  assert.equal(resp.ok, false);
});

// ---------------------------------------------------------------------------
// PARTE 12 (auditoria Raio-X, 2026-08-26) — proteção estrutural contra a
// extensão passar a usar uma chave service_role/secret. A cobertura anterior
// só travava que o DEFAULT_CONFIG nunca começa com "sb_secret_" — nunca
// exercitava de verdade a guarda em tempo de execução (pareceChaveSensivel/
// handleSaveConfig) que bloqueia um USUÁRIO tentando salvar essa chave
// manualmente em options.html. Comportamental (chama a função real dentro do
// sandbox), não regex sobre o texto-fonte — mais forte contra regressão
// silenciosa do que só ler o código.
// ---------------------------------------------------------------------------

test("handleSaveConfig REJEITA uma chave 'sb_secret_...' (service-role/secret) mesmo com URL válida", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleSaveConfig({
    url: "https://biwzcyeziuggvnsvyyks.supabase.co",
    key: "sb_secret_abcdefghijklmnop",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
  assert.match(resp.message, /service_role|secret/i);
});

test('handleSaveConfig REJEITA um JWT cujo payload tem "role":"service_role" (formato antigo de service key)', async () => {
  const sandbox = carregarSandbox();
  const payload = Buffer.from(
    JSON.stringify({ role: "service_role", ref: "biwzcyeziuggvnsvyyks" }),
  ).toString("base64url");
  const jwtServiceRole = `eyJhbGciOiJIUzI1NiJ9.${payload}.assinatura-falsa`;
  const resp = await sandbox.handleSaveConfig({
    url: "https://biwzcyeziuggvnsvyyks.supabase.co",
    key: jwtServiceRole,
  });
  assert.equal(resp.ok, false);
  assert.match(resp.message, /service_role|secret/i);
});

test("handleSaveConfig ACEITA uma chave publicável/anon normal (guarda não é falso positivo em chave legítima)", async () => {
  const sandbox = carregarSandbox();
  const payload = Buffer.from(
    JSON.stringify({ role: "anon", ref: "biwzcyeziuggvnsvyyks" }),
  ).toString("base64url");
  const jwtAnon = `eyJhbGciOiJIUzI1NiJ9.${payload}.assinatura-falsa`;
  const resp = await sandbox.handleSaveConfig({
    url: "https://biwzcyeziuggvnsvyyks.supabase.co",
    key: jwtAnon,
  });
  assert.equal(resp.ok, true);
});

test("handleSaveConfig ACEITA a chave publicável nova (formato 'sb_publishable_...', não é 'sb_secret_')", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleSaveConfig({
    url: "https://biwzcyeziuggvnsvyyks.supabase.co",
    key: "sb_publishable_abcdefghijklmnop",
  });
  assert.equal(resp.ok, true);
});

test("uma chave service_role NUNCA chega a ser persistida em chrome.storage — handleSaveConfig bloqueia ANTES do set()", async () => {
  const sandbox = carregarSandbox();
  let setChamado = false;
  sandbox.chrome.storage.local.set = async () => {
    setChamado = true;
  };
  await sandbox.handleSaveConfig({
    url: "https://biwzcyeziuggvnsvyyks.supabase.co",
    key: "sb_secret_naopode",
  });
  assert.equal(
    setChamado,
    false,
    "chrome.storage.local.set nunca pode ser chamado com uma chave sensível",
  );
});

test("RESET_EXTENSION_CONFIG limpa a configuração salva (options.html: botão Restaurar configuração oficial)", async () => {
  const sandbox = carregarSandbox();
  let removidos = null;
  sandbox.chrome.storage.local.remove = async (chaves) => {
    removidos = chaves;
  };
  const resp = await sandbox.handleMessage({ type: "RESET_EXTENSION_CONFIG" });
  assert.equal(resp.ok, true);
  // 6 chaves: as 3 atuais (mineops_...) + as 3 legado (pré-renomeação) — sem
  // remover as legado também, getConfig() voltaria a usar um override antigo
  // salvo antes da troca de nome (ver comentário em handleResetConfig).
  assert.ok(Array.isArray(removidos) && removidos.length === 6);
});

test("TEST_SUPABASE_CONNECTION faz uma consulta mínima somente leitura (options.html: botão Testar conexão)", async () => {
  const sandbox = carregarSandbox();
  let urlChamada = null;
  sandbox.fetch = async (url, opts) => {
    urlChamada = String(url);
    assert.equal((opts && opts.method) || "GET", "GET");
    return { ok: true, status: 200, json: async () => [{ id: "x" }] };
  };
  const resp = await sandbox.handleMessage({ type: "TEST_SUPABASE_CONNECTION" });
  assert.equal(resp.ok, true);
  assert.match(urlChamada, /empresas\?select=id&limit=1/);
});

test("roteamento de mensagens inclui RESET_EXTENSION_CONFIG e TEST_SUPABASE_CONNECTION", () => {
  assert.match(backgroundSource, /case "RESET_EXTENSION_CONFIG":/);
  assert.match(backgroundSource, /case "TEST_SUPABASE_CONNECTION":/);
});

// ---------------------------------------------------------------------------
// Auditoria final: duplicidade real de linkedin_normalizado (não é índice
// único — ver supabase/migrations/20260710150000_*.sql, que documenta 1
// colisão já confirmada no dataset atual). Nunca escolher [0] sozinho.
// ---------------------------------------------------------------------------

test("handleGetContact: 2+ linhas com o mesmo linkedin_normalizado sem nome para desambiguar retornam status:'ambiguous' (nunca escolhe [0] sozinho)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    if (String(url).includes("/rest/v1/contatos")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: "a", nome: "Carlos A", linkedin_normalizado: "carzinocelsolopes123" },
          { id: "b", nome: "Carlos B", linkedin_normalizado: "carzinocelsolopes123" },
        ],
      };
    }
    throw new Error(`fetch inesperado: ${url}`);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/carzinocelsolopes123",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "ambiguous");
  assert.equal(resp.contact, null);
  assert.equal(resp.candidates.length, 2);
});

test("handleGetContact: 2+ linhas com o mesmo linkedin_normalizado, nome do perfil desambigua para exatamente 1 -> status:'linkedin_and_name'", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    if (String(url).includes("/rest/v1/contatos")) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: "a", nome: "Carlos Alberto Lopes", linkedin_normalizado: "carzinocelsolopes123" },
          { id: "b", nome: "Celso Lopes", linkedin_normalizado: "carzinocelsolopes123" },
        ],
      };
    }
    throw new Error(`fetch inesperado: ${url}`);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/carzinocelsolopes123",
    nome: "Celso Lopes",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "linkedin_and_name");
  assert.equal(resp.contact.id, "b");
});

test("handleCreateContact: bloqueia cadastro quando já há duplicidade (nunca cria um 3º registro ambíguo)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url, opts) => {
    if (
      (!opts || !opts.method || opts.method === "GET") &&
      String(url).includes("/rest/v1/contatos")
    ) {
      return {
        ok: true,
        status: 200,
        json: async () => [
          { id: "a", nome: "Carlos A" },
          { id: "b", nome: "Carlos B" },
        ],
      };
    }
    throw new Error(
      `não deveria tentar criar (POST) um contato quando já há duplicidade: ${JSON.stringify({ url: String(url), method: opts && opts.method })}`,
    );
  };
  const resp = await sandbox.handleCreateContact({
    nome: "Novo Nome",
    linkedinUrl: "https://www.linkedin.com/in/carzinocelsolopes123",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "CONTACT_DUPLICATE");
});

test("handleCreateContact: contato criado com sucesso registra a transição inicial null->'Não conectado' em historico_transicoes_status (GAP 2 da auditoria de histórico operacional, 2026-08-25)", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    chamadas.push({
      url: String(url),
      method: metodo,
      corpo: opts && opts.body ? JSON.parse(opts.body) : null,
    });
    if (metodo === "GET") return { ok: true, status: 200, json: async () => [] };
    if (metodo === "POST" && String(url).includes("/rest/v1/contatos")) {
      return { ok: true, status: 201, json: async () => [{ id: "novo-1", empresa_id: "e1" }] };
    }
    if (metodo === "POST" && String(url).includes("historico_transicoes_status")) {
      return { ok: true, status: 201, json: async () => [{ id: "hist-1" }] };
    }
    throw new Error(`fetch inesperado: ${url} ${metodo}`);
  };
  const resp = await sandbox.handleCreateContact({
    nome: "Fulano",
    linkedinUrl: "https://www.linkedin.com/in/fulano-teste",
  });
  assert.equal(resp.ok, true);
  const registroHistorico = chamadas.find(
    (c) => c.method === "POST" && c.url.includes("historico_transicoes_status"),
  );
  assert.ok(
    registroHistorico,
    "cadastro pela extensão deve gravar a transição inicial em historico_transicoes_status",
  );
  assert.equal(registroHistorico.corpo.contato_id, "novo-1");
  assert.equal(registroHistorico.corpo.empresa_id, "e1");
  assert.equal(registroHistorico.corpo.status_anterior, null);
  assert.equal(registroHistorico.corpo.status_novo, "Não conectado");
  assert.equal(registroHistorico.corpo.origem_alteracao, "extensao_linkedin");
});

// ---------------------------------------------------------------------------
// Auditoria (fluxo LinkedIn -> CRM): corrida entre chamadas concorrentes de
// CREATE_CONTACT_IF_NOT_EXISTS para o MESMO perfil (duas abas, ou um clique
// duplo que escape ao guard de state.busy do content.js) — achado CRÍTICO
// desta auditoria, já que contatos.linkedin_normalizado não tem índice único
// no banco (ver README). Corrigido com um mapa em memória (por slug) em
// background.js.
// ---------------------------------------------------------------------------

test("handleCreateContact: duas chamadas quase simultâneas para o MESMO slug nunca criam dois contatos (guard de corrida)", async () => {
  const sandbox = carregarSandbox();
  let chamadasPost = 0;
  sandbox.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    if (metodo === "GET") return { ok: true, status: 200, json: async () => [] };
    if (metodo === "POST" && String(url).includes("/rest/v1/contatos")) {
      chamadasPost++;
      // INSERT deliberadamente lento — dá tempo da 2ª chamada chegar antes da 1ª terminar.
      await new Promise((resolve) => setTimeout(resolve, 30));
      return {
        ok: true,
        status: 201,
        json: async () => [{ id: "novo-1", nome: "Fulano", linkedin_normalizado: "fulano-teste" }],
      };
    }
    throw new Error(`fetch inesperado: ${url} ${metodo}`);
  };

  const msg = { nome: "Fulano", linkedinUrl: "https://www.linkedin.com/in/fulano-teste" };
  const [r1, r2] = await Promise.all([
    sandbox.handleCreateContact(msg),
    sandbox.handleCreateContact(msg),
  ]);

  assert.equal(chamadasPost, 1, "só deveria haver 1 INSERT, mesmo com 2 chamadas concorrentes");
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(r1.contact.id, "novo-1");
  assert.equal(
    r2.contact.id,
    "novo-1",
    "a 2ª chamada deve reaproveitar o resultado da 1ª, nunca criar um 2º registro",
  );
});

test("handleCreateContact: chamadas concorrentes para slugs DIFERENTES não se bloqueiam entre si", async () => {
  const sandbox = carregarSandbox();
  const posts = [];
  let seq = 0;
  sandbox.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    if (metodo === "GET") return { ok: true, status: 200, json: async () => [] };
    if (metodo === "POST" && String(url).includes("/rest/v1/contatos")) {
      posts.push(String(url));
      seq++;
      const meuId = `id-${seq}`; // capturado JÁ (antes do delay), nunca relido depois
      await new Promise((resolve) => setTimeout(resolve, 10));
      return { ok: true, status: 201, json: async () => [{ id: meuId }] };
    }
    // POST em historico_transicoes_status (registro best-effort da transição
    // inicial null->"Não conectado", 2026-08-25) — nunca conta como um INSERT
    // de contato neste teste, e uma falha aqui é best-effort (nunca derruba
    // handleCreateContact).
    if (metodo === "POST") return { ok: true, status: 201, json: async () => [{}] };
    throw new Error("fetch inesperado");
  };
  const [r1, r2] = await Promise.all([
    sandbox.handleCreateContact({ nome: "A", linkedinUrl: "https://www.linkedin.com/in/pessoa-a" }),
    sandbox.handleCreateContact({ nome: "B", linkedinUrl: "https://www.linkedin.com/in/pessoa-b" }),
  ]);
  assert.equal(posts.length, 2, "slugs diferentes devem gerar 2 INSERTs independentes de contato");
  assert.notEqual(r1.contact.id, r2.contact.id);
});

test("handleCreateContact: o guard libera o slug após concluir (uma chamada seguinte, não concorrente, roda normalmente)", async () => {
  const sandbox = carregarSandbox();
  let chamadasPost = 0;
  sandbox.fetch = async (url, opts) => {
    const metodo = (opts && opts.method) || "GET";
    if (metodo === "GET") return { ok: true, status: 200, json: async () => [] };
    if (metodo === "POST" && String(url).includes("/rest/v1/contatos")) {
      chamadasPost++;
      return { ok: true, status: 201, json: async () => [{ id: `id-${chamadasPost}` }] };
    }
    if (metodo === "POST") return { ok: true, status: 201, json: async () => [{}] };
    throw new Error("fetch inesperado");
  };
  const msg = { nome: "A", linkedinUrl: "https://www.linkedin.com/in/pessoa-c" };
  await sandbox.handleCreateContact(msg);
  await sandbox.handleCreateContact(msg);
  assert.equal(
    chamadasPost,
    2,
    "depois que a 1ª operação termina, o slug não deveria ficar bloqueado para sempre",
  );
});

// ---------------------------------------------------------------------------
// Auditoria (tratamento de erros): 404 do Supabase tinha o MESMO código de
// "extensão sem URL configurada" (SUPABASE_NOT_CONFIGURED) — content.js trata
// esse código como erro de permissão ("Verifique RLS/chave"), uma mensagem
// enganosa para quem na verdade tem a URL/projeto errado configurado.
// ---------------------------------------------------------------------------

test("supabaseRequest: 404 vira SUPABASE_NOT_FOUND, nunca o código de 'extensão não configurada'", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 404,
    json: async () => {
      throw new Error("sem corpo");
    },
  });
  const resp = await sandbox.supabaseRequest("empresas?select=id&limit=1");
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "SUPABASE_NOT_FOUND");
  assert.notEqual(resp.code, "SUPABASE_NOT_CONFIGURED");
  assert.match(resp.message, /404/);
});

test("logExtensionEvent nunca recebe a chave do Supabase em nenhuma chamada do arquivo", () => {
  const chamadas = backgroundSource.match(/logExtensionEvent\(\{[\s\S]*?\}\);/g) || [];
  assert.ok(chamadas.length > 5, "deveria haver várias chamadas a logExtensionEvent no arquivo");
  for (const chamada of chamadas) {
    assert.ok(!/\bkey\b/i.test(chamada), `logExtensionEvent não deveria incluir "key": ${chamada}`);
  }
});

// ---------------------------------------------------------------------------
// Injeção programática de fallback (auditoria "launcher não aparece no
// LinkedIn", estratégia resiliente) — ensureLinkedInContentScript nunca
// injeta duas vezes (PING primeiro), e só injeta linkedin-utils.js +
// content.js na ordem certa quando não há resposta.
// ---------------------------------------------------------------------------

test("ensureLinkedInContentScript: PING respondido -> não injeta nada (content script já ativo)", async () => {
  const sandbox = carregarSandbox();
  let executeScriptChamado = false;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => cb({ ok: true, widgetMounted: true });
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };

  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );

  assert.equal(resultado.ok, true);
  assert.equal(resultado.jaAtivo, true);
  assert.equal(executeScriptChamado, false, "não deveria injetar quando o PING já respondeu");
});

test("ensureLinkedInContentScript: sem resposta ao PING -> injeta linkedin-utils.js e content.js, NESSA ordem", async () => {
  const sandbox = carregarSandbox();
  let chamadasPing = 0;
  let arquivosInjetados = null;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => {
    chamadasPing++;
    // 1ª chamada (antes de injetar): sem receptor. 2ª chamada (depois de
    // injetar): já responde — confirma que a injeção "funcionou".
    if (chamadasPing === 1) cb(undefined);
    else cb({ ok: true, widgetMounted: true });
  };
  sandbox.chrome.scripting.executeScript = async ({ target, files }) => {
    arquivosInjetados = files;
    assert.equal(target.tabId, 42);
    return [];
  };

  const resultado = await sandbox.ensureLinkedInContentScript(
    42,
    "https://www.linkedin.com/in/joao-silva/",
  );

  assert.equal(resultado.ok, true);
  assert.equal(resultado.injetado, true);
  // Objetos criados DENTRO do vm.createContext têm um Array/Object diferente
  // do realm externo — assert.deepEqual falha por identidade de protótipo
  // mesmo com valores iguais; comparação campo a campo evita esse falso negativo.
  assert.equal(arquivosInjetados.length, 2);
  assert.equal(arquivosInjetados[0], "linkedin-utils.js");
  assert.equal(arquivosInjetados[1], "content.js");
  assert.equal(chamadasPing, 2, "deveria confirmar com um 2º PING depois de injetar");
});

test("ensureLinkedInContentScript: injeta panel.css via chrome.scripting.insertCSS antes do executeScript (restauração desta tarefa — sem Shadow DOM, o CSS declarativo do manifest não se aplica a uma injeção programática)", async () => {
  const sandbox = carregarSandbox();
  let cssInjetado = null;
  let jsInjetadoAntesDoCss = false;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => cb(undefined);
  sandbox.chrome.scripting.insertCSS = async ({ target, files }) => {
    cssInjetado = files;
    assert.equal(target.tabId, 1);
  };
  sandbox.chrome.scripting.executeScript = async ({ files }) => {
    // `func:` sem `files` é a SONDA de marca de instância
    // (instanciaJaAtivaNestaAba), não a injeção do content script — ela roda
    // antes do CSS de propósito, para nem chegar a injetar numa aba que já
    // tem instância.
    if (!files) return [{ result: false }];
    if (cssInjetado === null) jsInjetadoAntesDoCss = true;
    return [];
  };
  await sandbox.ensureLinkedInContentScript(1, "https://www.linkedin.com/in/joao-silva/");
  assert.deepEqual([...cssInjetado], ["panel.css"]);
  assert.equal(jsInjetadoAntesDoCss, false, "CSS deveria ser injetado antes do JS");
});

test("ensureLinkedInContentScript: aba com a MARCA de instância nunca é injetada de novo, mesmo sem resposta ao PING (corrida com document_idle)", async () => {
  // Achado da homologação de navegador real (2026-09-08): o PING sozinho não
  // prova que a aba está limpa — o listener é registrado no FIM de
  // content.js, então existe uma janela em que o arquivo já executou suas
  // declarações de topo e ainda não responde. Injetar nessa janela quebra com
  // "Identifier ... has already been declared" no console da página.
  const sandbox = carregarSandbox();
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => cb(undefined); // PING sem resposta
  const chamadas = [];
  sandbox.chrome.scripting.executeScript = async ({ files }) => {
    chamadas.push(files ? { files } : { sonda: true });
    // A sonda encontra a marca: a 1ª cópia já declarou tudo nesta aba.
    if (!files) return [{ result: true }];
    return [];
  };
  let cssInjetado = false;
  sandbox.chrome.scripting.insertCSS = async () => {
    cssInjetado = true;
  };

  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );

  assert.equal(resultado.ok, true);
  assert.equal(resultado.jaAtivo, true);
  assert.equal(
    resultado.viaMarca,
    true,
    "o sucesso deveria ter vindo da marca, não de uma injeção",
  );
  assert.deepEqual(
    chamadas,
    [{ sonda: true }],
    "só a sonda pode rodar; nenhum arquivo pode ser injetado numa aba já marcada",
  );
  assert.equal(cssInjetado, false, "nem o CSS precisa ser reinjetado numa aba já marcada");
});

test("ensureLinkedInContentScript: aba SEM a marca e sem PING é injetada normalmente (o guard não pode impedir a 1ª injeção)", async () => {
  const sandbox = carregarSandbox();
  let chamadasPing = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => {
    chamadasPing++;
    if (chamadasPing === 1) cb(undefined);
    else cb({ ok: true, widgetMounted: true });
  };
  let arquivos = null;
  sandbox.chrome.scripting.executeScript = async ({ files }) => {
    if (!files) return [{ result: false }]; // sonda: aba limpa
    arquivos = files;
    return [];
  };
  sandbox.chrome.scripting.insertCSS = async () => {};

  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );

  assert.equal(resultado.ok, true);
  assert.equal(resultado.injetado, true);
  assert.deepEqual([...arquivos], ["linkedin-utils.js", "content.js"]);
});

test("ensureLinkedInContentScript: sonda de marca que lança (aba fechada/navegando) nunca bloqueia a injeção", async () => {
  const sandbox = carregarSandbox();
  let chamadasPing = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => {
    chamadasPing++;
    if (chamadasPing === 1) cb(undefined);
    else cb({ ok: true, widgetMounted: true });
  };
  let arquivos = null;
  sandbox.chrome.scripting.executeScript = async ({ files }) => {
    if (!files) throw new Error("Frame with ID 0 was removed");
    arquivos = files;
    return [];
  };
  sandbox.chrome.scripting.insertCSS = async () => {};

  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );

  assert.equal(resultado.ok, true, "falha na sonda é 'não sei' — segue o comportamento anterior");
  assert.deepEqual([...arquivos], ["linkedin-utils.js", "content.js"]);
});

test("a marca de instância é gravada na PRIMEIRA linha executável de content.js (antes de qualquer declaração que possa colidir)", () => {
  const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");
  const executaveis = contentSource
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("//") && !l.startsWith("*") && !l.startsWith("/*"));

  assert.match(
    executaveis[0],
    /^const EC_CRM_MARCA_INSTANCIA = "__ecCrmProfileInstanciaAtiva";$/,
    `a marca precisa ser a 1ª linha executável; veio: ${executaveis[0]}`,
  );
  // E o nome tem de ser exatamente o que a sonda do background procura.
  assert.ok(
    readFileSync(path.join(__dirname, "background.js"), "utf8").includes(
      "globalThis.__ecCrmProfileInstanciaAtiva",
    ),
    "a sonda do background precisa ler a MESMA marca",
  );
});

test("ensureLinkedInContentScript: falha ao injetar panel.css (insertCSS lança) não impede a injeção do JS nem o sucesso final", async () => {
  const sandbox = carregarSandbox();
  let arquivosInjetados = null;
  let chamadasPing = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => {
    chamadasPing++;
    // 1ª chamada (antes de injetar): sem receptor. 2ª (depois de injetar): responde.
    if (chamadasPing === 1) cb(undefined);
    else cb({ ok: true, widgetMounted: true });
  };
  sandbox.chrome.scripting.insertCSS = async () => {
    throw new Error("falha simulada ao injetar CSS");
  };
  sandbox.chrome.scripting.executeScript = async ({ files }) => {
    arquivosInjetados = files;
    return [];
  };
  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );
  assert.equal(resultado.ok, true, "a falha de CSS não deveria impedir o sucesso da injeção do JS");
  assert.equal(
    arquivosInjetados.length,
    2,
    "o JS deveria continuar sendo injetado mesmo com falha no CSS",
  );
});

test("ensureLinkedInContentScript: URL que não é perfil de pessoa -> não injeta, retorna PROFILE_INVALID", async () => {
  const sandbox = carregarSandbox();
  let executeScriptChamado = false;
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };
  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/company/acme/",
  );
  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "PROFILE_INVALID");
  assert.equal(executeScriptChamado, false);
});

// ---------------------------------------------------------------------------
// Auditoria "Dashboard preso em skeleton/hydration mismatch" — Seção 3: a
// extensão nunca pode agir em http://localhost:8080 (URL de dev do próprio
// CRM — era o DEFAULT_CONFIG.crmUrl até 2026-07-29, hoje o default é o CRM de
// produção; a URL de dev continua sendo testada aqui porque continua em uso
// real por quem desenvolve, via override em options.html) nem em qualquer
// origem que não seja linkedin.com. Testes dedicados com essa URL EXATA, além
// dos já existentes com URLs do LinkedIn de seção errada.
// ---------------------------------------------------------------------------

test("ensureLinkedInContentScript: http://localhost:8080/ (URL de dev do próprio CRM) -> nunca faz PING nem injeta nada", async () => {
  const sandbox = carregarSandbox();
  let pingChamado = false;
  let executeScriptChamado = false;
  let insertCssChamado = false;
  sandbox.chrome.tabs.sendMessage = () => {
    pingChamado = true;
  };
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };
  sandbox.chrome.scripting.insertCSS = async () => {
    insertCssChamado = true;
  };

  const resultado = await sandbox.ensureLinkedInContentScript(1, "http://localhost:8080/");

  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "PROFILE_INVALID");
  assert.equal(pingChamado, false, "nunca deveria enviar PING para uma aba do CRM local");
  assert.equal(executeScriptChamado, false, "nunca deveria injetar JS no CRM local");
  assert.equal(insertCssChamado, false, "nunca deveria injetar CSS no CRM local");
});

test("chrome.tabs.onUpdated: aba completando carregamento em http://localhost:8080/ nunca injeta nada (listener real registrado no carregamento do módulo)", async () => {
  let listenerOnUpdated = null;
  const sandbox = carregarSandbox({
    onTabsUpdated: (fn) => {
      listenerOnUpdated = fn;
    },
  });
  let executeScriptChamado = false;
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };

  assert.ok(
    typeof listenerOnUpdated === "function",
    "deveria ter capturado o listener de onUpdated",
  );
  await listenerOnUpdated(1, { status: "complete" }, { id: 1, url: "http://localhost:8080/" });

  assert.equal(executeScriptChamado, false);
});

test("chrome.tabs.onActivated: usuário troca para uma aba em http://localhost:8080/ nunca injeta nada", async () => {
  let listenerOnActivated = null;
  const sandbox = carregarSandbox({
    onTabsActivated: (fn) => {
      listenerOnActivated = fn;
    },
  });
  sandbox.chrome.tabs.get = async () => ({ id: 1, url: "http://localhost:8080/" });
  let executeScriptChamado = false;
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };

  await listenerOnActivated({ tabId: 1 });

  assert.equal(executeScriptChamado, false);
});

test("chrome.action.onClicked: clique com a aba em http://localhost:8080/ -> abre as opções, nunca injeta nem envia mensagem", async () => {
  let listenerRegistrado = null;
  let abriuOpcoes = false;
  let executeScriptChamado = false;
  let sendMessageChamado = false;
  const sandbox = carregarSandbox({
    onActionClicked: (fn) => {
      listenerRegistrado = fn;
    },
  });
  sandbox.chrome.runtime.openOptionsPage = () => {
    abriuOpcoes = true;
  };
  sandbox.chrome.scripting.executeScript = async () => {
    executeScriptChamado = true;
    return [];
  };
  sandbox.chrome.tabs.sendMessage = () => {
    sendMessageChamado = true;
  };

  await listenerRegistrado({ id: 1, url: "http://localhost:8080/" });

  assert.equal(abriuOpcoes, true);
  assert.equal(executeScriptChamado, false);
  assert.equal(sendMessageChamado, false);
});

test("ensureLinkedInContentScript: injeção executada mas aba não responde ao 2º PING -> INJECT_NO_RESPONSE (nunca finge sucesso)", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => cb(undefined); // nunca responde, nem antes nem depois
  sandbox.chrome.scripting.executeScript = async () => [];
  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );
  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "INJECT_NO_RESPONSE");
});

test("ensureLinkedInContentScript: chrome.scripting.executeScript lançando não propaga — retorna INJECT_FAILED", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => cb(undefined);
  sandbox.chrome.scripting.executeScript = async () => {
    throw new Error("aba fechada durante a injeção");
  };
  const resultado = await sandbox.ensureLinkedInContentScript(
    1,
    "https://www.linkedin.com/in/joao-silva/",
  );
  assert.equal(resultado.ok, false);
  assert.equal(resultado.code, "INJECT_FAILED");
});

test("pingTab: chrome.runtime.lastError (sem receptor) resolve {ok:false}, nunca rejeita", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.tabs.sendMessage = (_tabId, _msg, cb) => {
    sandbox.chrome.runtime.lastError = { message: "Could not establish connection." };
    cb(undefined);
    sandbox.chrome.runtime.lastError = undefined;
  };
  const resultado = await sandbox.pingTab(1);
  assert.equal(resultado.ok, false);
});

test("roteamento de eventos: onUpdated/onActivated/onInstalled/onStartup/action.onClicked estão todos registrados", () => {
  assert.match(backgroundSource, /chrome\.tabs\.onUpdated\.addListener/);
  assert.match(backgroundSource, /chrome\.tabs\.onActivated\.addListener/);
  assert.match(backgroundSource, /chrome\.runtime\.onInstalled\.addListener/);
  assert.match(backgroundSource, /chrome\.runtime\.onStartup\.addListener/);
  assert.match(backgroundSource, /chrome\.action\.onClicked\.addListener/);
});

test("ensureAllOpenLinkedinTabs: consulta só abas do LinkedIn (nunca chrome.tabs.query sem filtro de URL)", async () => {
  const sandbox = carregarSandbox();
  let filtroUsado = null;
  sandbox.chrome.tabs.query = async (filtro) => {
    filtroUsado = filtro;
    return [{ id: 1, url: "https://www.linkedin.com/in/joao-silva/" }];
  };
  let ensureChamadoCom = null;
  sandbox.ensureLinkedInContentScript = async (tabId, url) => {
    ensureChamadoCom = { tabId, url };
    return { ok: true };
  };
  await sandbox.ensureAllOpenLinkedinTabs();
  assert.ok(
    filtroUsado && filtroUsado.url,
    "chrome.tabs.query deveria filtrar por URL do LinkedIn",
  );
  assert.deepEqual(ensureChamadoCom, { tabId: 1, url: "https://www.linkedin.com/in/joao-silva/" });
});

test("ensureAllOpenLinkedinTabs: chrome.tabs.query lançando não propaga (nunca derruba onInstalled/onStartup)", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.tabs.query = async () => {
    throw new Error("permissão negada");
  };
  await assert.doesNotReject(() => sandbox.ensureAllOpenLinkedinTabs());
});

test("chrome.action.onClicked: aba do LinkedIn -> garante o content script e pede abertura do painel (EC_CRM_OPEN_PANEL)", async () => {
  let listenerRegistrado = null;
  let mensagensEnviadas = [];
  let abriuOpcoes = false;
  const sandbox = carregarSandbox({
    onActionClicked: (fn) => {
      listenerRegistrado = fn;
    },
  });
  sandbox.chrome.tabs.sendMessage = (_tabId, msg, cb) => {
    mensagensEnviadas.push(msg.type);
    if (msg.type === "EC_CRM_PING") cb({ ok: true, widgetMounted: true });
    else cb({ ok: true });
  };
  sandbox.chrome.runtime.openOptionsPage = () => {
    abriuOpcoes = true;
  };

  assert.ok(
    typeof listenerRegistrado === "function",
    "deveria ter capturado o listener registrado no carregamento do módulo",
  );
  await listenerRegistrado({ id: 7, url: "https://www.linkedin.com/in/joao-silva/" });

  assert.ok(mensagensEnviadas.includes("EC_CRM_PING"));
  assert.ok(mensagensEnviadas.includes("EC_CRM_OPEN_PANEL"));
  assert.equal(abriuOpcoes, false);
});

test("chrome.action.onClicked: aba fora do LinkedIn -> abre as opções, nunca tenta injetar/enviar mensagem", async () => {
  let listenerRegistrado = null;
  let abriuOpcoes = false;
  let sendMessageChamado = false;
  const sandbox = carregarSandbox({
    onActionClicked: (fn) => {
      listenerRegistrado = fn;
    },
  });
  sandbox.chrome.runtime.openOptionsPage = () => {
    abriuOpcoes = true;
  };
  sandbox.chrome.tabs.sendMessage = () => {
    sendMessageChamado = true;
  };

  await listenerRegistrado({ id: 7, url: "https://www.linkedin.com/feed/" });

  assert.equal(abriuOpcoes, true);
  assert.equal(sendMessageChamado, false);
});

test("chaves de storage usam o prefixo mineops_ (evita ambiguidade com a extensão 'EC Projetos — Extrator LinkedIn' instalada no mesmo navegador)", () => {
  assert.match(backgroundSource, /STORAGE_KEY_URL = "mineops_crm_supabase_url"/);
  assert.match(backgroundSource, /STORAGE_KEY_KEY = "mineops_crm_supabase_key"/);
  assert.match(backgroundSource, /STORAGE_KEY_LOGS = "mineops_crm_extension_logs"/);
});

test("getConfig() usa a chave nova quando presente, mesmo com um valor legado também salvo", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    mineops_crm_supabase_url: "https://novo-projeto.supabase.co",
    crm_supabase_url: "https://projeto-antigo.supabase.co",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://novo-projeto.supabase.co");
});

test("getConfig() cai no valor LEGADO quando a chave nova nunca foi salva nesta instalação (nunca perde configuração já feita antes da renomeação)", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({
    crm_supabase_url: "https://projeto-configurado-antes.supabase.co",
    crm_supabase_key: "sb_publishable_antiga",
  });
  const config = await sandbox.getConfig();
  assert.equal(config.url, "https://projeto-configurado-antes.supabase.co");
  assert.equal(config.key, "sb_publishable_antiga");
});

// ---------------------------------------------------------------------------
// Busca em 4 níveis + resultado tipado (handleGetContact) — caso real
// anonimizado (mesmo formato técnico do caso que motivou esta tarefa: nome
// em caixa alta com sufixo acadêmico, LinkedIn salvo sem barra final, slug
// idêntico ao do perfil aberto, linkedin_normalizado nem sempre preenchido).
// Nenhum dado pessoal real nesta fixture.
// ---------------------------------------------------------------------------

const CONTATO_FIXTURE = {
  id: "id-perfil-teste",
  nome: "ANA BEATRIZ SILVEIRA MSc.",
  cargo: "Gerente de Suprimentos",
  empresa_id: "empresa-1",
  status: "Não abordado",
  prioridade: "Média",
  empresas: { id: "empresa-1", nome: "Empresa Mineração" },
};

function fetchContatosMock(linhasPorConsulta) {
  let chamada = 0;
  return async (url) => {
    const path = String(url);
    if (!path.includes("/rest/v1/contatos")) throw new Error(`fetch inesperado: ${path}`);
    const linhas = linhasPorConsulta[chamada] ?? [];
    chamada++;
    return { ok: true, status: 200, json: async () => linhas };
  };
}

test("handleGetContact: nível 1 — linkedin_normalizado preenchido encontra o contato em 1 única chamada (status:'exact_linkedin')", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url) => {
    chamadas++;
    assert.match(String(url), /linkedin_normalizado=eq\.perfil-teste/);
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          ...CONTATO_FIXTURE,
          linkedin_normalizado: "perfil-teste",
          linkedin: "https://www.linkedin.com/in/perfil-teste",
        },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "exact_linkedin");
  assert.equal(resp.confianca, "alta");
  assert.equal(resp.contact.id, "id-perfil-teste");
  assert.ok(resp.verificadoEm, "deveria vir com o horário da verificação");
  assert.equal(chamadas, 1, "nível 1 encontrando já deveria bastar — nunca cai para o nível 2");
});

test("handleGetContact: nível 2 — linkedin_normalizado vazio, mas campo linkedin original bate (status:'linkedin_original_match'), corrige automaticamente linkedin_normalizado em 3 chamadas (nunca exige 'Sincronizar LinkedIn' manual — Seção 10/12)", async () => {
  const variacoes = [
    "https://www.linkedin.com/in/perfil-teste", // sem barra final
    "https://www.linkedin.com/in/perfil-teste/", // com barra final
    "https://www.linkedin.com/in/perfil-teste?trk=abc123", // query string
    "https://br.linkedin.com/in/perfil-teste/", // subdomínio regional
    "https://www.linkedin.com/in/Perfil-Teste", // caixa diferente
    "https://www.linkedin.com/in/perfil-teste", // acento codificado (ver linkedinIdentity.ts) — usa o mesmo slug ascii puro aqui só para caber na fixture
  ];
  for (const linkedinSalvo of variacoes) {
    const sandbox = carregarSandbox();
    const fetchMock = fetchContatosMock([
      [], // nível 1: linkedin_normalizado=eq.perfil-teste -> nada
      [{ ...CONTATO_FIXTURE, linkedin_normalizado: null, linkedin: linkedinSalvo }], // nível 2
      [
        {
          ...CONTATO_FIXTURE,
          linkedin_normalizado: "perfil-teste",
          linkedin: "https://www.linkedin.com/in/perfil-teste",
        },
      ], // PATCH de auto-correção (Seção 10/12)
    ]);
    let chamadas = 0;
    const metodos = [];
    sandbox.fetch = async (url, options) => {
      chamadas++;
      metodos.push(options && options.method ? options.method : "GET");
      return fetchMock(url, options);
    };
    const resp = await sandbox.handleGetContact({
      linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    });
    assert.equal(resp.ok, true, `variação: ${linkedinSalvo}`);
    assert.equal(resp.status, "linkedin_original_match", `variação: ${linkedinSalvo}`);
    assert.equal(resp.contact.id, "id-perfil-teste", `variação: ${linkedinSalvo}`);
    assert.equal(
      resp.contact.linkedin_normalizado,
      "perfil-teste",
      `variação: ${linkedinSalvo} — linkedin_normalizado deveria vir corrigido, sem exigir clique manual`,
    );
    assert.equal(
      chamadas,
      3,
      `variação: ${linkedinSalvo} — nível 1 vazio + nível 2 + PATCH de auto-correção`,
    );
    assert.equal(
      metodos[2],
      "PATCH",
      `variação: ${linkedinSalvo} — a 3ª chamada deveria ser o PATCH de auto-correção`,
    );
  }
});

test("o ÚNICO caminho de escrita AUTOMÁTICO da extensão (auto-correção de linkedin, nível 2) nunca toca campo comercial", async () => {
  // Reauditoria de 2026-09-08: depois da remoção da detecção de
  // relacionamento, `autoCorrigirLinkedinSeSeguro` é a única escrita que o
  // ciclo de vida dispara sem clique do usuário (abrir um perfil basta). É
  // legítima — cura a identidade do contato (linkedin_normalizado vazio) —
  // mas o corpo do PATCH precisa ficar travado: se um dia ela passar a
  // carregar status/contador/prazo, a extensão volta a ter escrita comercial
  // automática por outro nome. Este teste falha nesse instante.
  const sandbox = carregarSandbox();
  const fetchMock = fetchContatosMock([
    [], // nível 1: nada com esse slug
    [
      {
        ...CONTATO_FIXTURE,
        linkedin_normalizado: null,
        linkedin: "https://www.linkedin.com/in/perfil-teste?trk=abc",
        status: "Convite enviado",
        verificacoes_convite: 1,
        verificacao_convite_em: "2026-09-01T10:00:00.000Z",
        proximo_followup: "2026-09-08",
      },
    ], // nível 2: bate pelo campo bruto
    [
      {
        ...CONTATO_FIXTURE,
        linkedin_normalizado: "perfil-teste",
        linkedin: "https://www.linkedin.com/in/perfil-teste",
        status: "Convite enviado",
        verificacoes_convite: 1,
      },
    ], // resposta do PATCH
  ]);

  const escritas = [];
  sandbox.fetch = async (url, options) => {
    const metodo = (options && options.method) || "GET";
    if (metodo !== "GET") {
      escritas.push({
        metodo,
        url: String(url),
        corpo: options && options.body ? JSON.parse(options.body) : null,
      });
    }
    return fetchMock(url, options);
  };

  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    somenteSlug: true,
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "linkedin_original_match");

  assert.equal(escritas.length, 1, "abrir um perfil pode gerar no máximo ESTA escrita");
  const [escrita] = escritas;
  assert.equal(escrita.metodo, "PATCH");
  assert.deepEqual(
    Object.keys(escrita.corpo).sort(),
    ["linkedin", "linkedin_normalizado"],
    `o patch automático só pode carregar campos de identidade; veio: ${JSON.stringify(escrita.corpo)}`,
  );
  for (const campoComercial of [
    "status",
    "verificacoes_convite",
    "verificacao_convite_em",
    "proximo_followup",
    "data_primeira_abordagem",
    "prioridade",
    "responsavel_id",
    "empresa_id",
    "area",
    "observacoes",
  ]) {
    assert.ok(
      !(campoComercial in escrita.corpo),
      `campo comercial "${campoComercial}" nunca pode entrar num patch automático`,
    );
  }
  // E nunca uma RPC: as RPCs de transição/verificação são exclusivas dos
  // gatilhos manuais.
  assert.ok(!escrita.url.includes("/rpc/"), "nenhuma RPC pode ser chamada por caminho automático");
});

test("handleGetContact: somenteSlug:true resolve pelo Nível 1 sem nunca ler nome/empresa (identificação automática, sem DOM)", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async (url) => {
    chamadas++;
    assert.match(String(url), /linkedin_normalizado=eq\.perfil-teste/);
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          ...CONTATO_FIXTURE,
          linkedin_normalizado: "perfil-teste",
          linkedin: "https://www.linkedin.com/in/perfil-teste",
        },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    somenteSlug: true,
    nome: null,
    empresa: null,
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "exact_linkedin");
  assert.equal(resp.contact.id, "id-perfil-teste");
  assert.equal(chamadas, 1);
});

test("handleGetContact: somenteSlug:true NUNCA alcança os Níveis 3/4, mesmo se nome/empresa vierem preenchidos na mensagem (defesa contra chamador incorreto)", async () => {
  const sandbox = carregarSandbox();
  const fetchMock = fetchContatosMock([
    [], // nível 1: vazio
    [], // nível 2: vazio
  ]);
  let chamadas = 0;
  sandbox.fetch = async (...args) => {
    chamadas++;
    return fetchMock(...args);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    somenteSlug: true,
    // Preenchidos de propósito — somenteSlug deve forçá-los a null internamente,
    // nunca alcançando os níveis 3/4 (que exigem nome/empresa do DOM).
    nome: "Ana Beatriz Silveira",
    empresa: "Empresa Mineração",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "not_found");
  assert.equal(
    chamadas,
    2,
    "somenteSlug deveria parar depois do Nível 2 — Níveis 3/4 nunca deveriam rodar",
  );
});

test("handleGetContact: nome com pontuação/caixa e empresa com caixa diferente ainda casam no nível 3 (status:'exact_name_and_company')", async () => {
  const sandbox = carregarSandbox();
  const fetchMock = fetchContatosMock([
    [], // nível 1
    [], // nível 2
    [{ ...CONTATO_FIXTURE, linkedin: null, linkedin_normalizado: null }], // nível 3
  ]);
  let chamadas = 0;
  sandbox.fetch = async (...args) => {
    chamadas++;
    return fetchMock(...args);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "ana beatriz silveira msc.", // caixa diferente da fixture
    empresa: "empresa mineração", // caixa diferente da fixture
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "exact_name_and_company");
  assert.equal(resp.confianca, "media");
  assert.equal(resp.contact.id, "id-perfil-teste");
  assert.equal(chamadas, 3);
});

test("handleGetContact: homônimos em empresas distintas — nome+empresa nunca confunde a pessoa errada", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    const path = String(url);
    if (path.includes("linkedin_normalizado=eq."))
      return { ok: true, status: 200, json: async () => [] };
    if (path.includes("linkedin=ilike")) return { ok: true, status: 200, json: async () => [] };
    // Nível 3: o filtro por empresa (empresas.nome_normalizado) já reduz no
    // servidor — só o candidato da empresa certa volta nesta consulta.
    assert.match(path, /empresas\.nome_normalizado=eq\.empresa%20minera/);
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "id-empresa-certa",
          nome: "Ana Beatriz Silveira",
          cargo: "Gerente",
          empresa_id: "empresa-1",
          linkedin: null,
          status: "Não abordado",
        },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Ana Beatriz Silveira",
    empresa: "Empresa Mineração",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "exact_name_and_company");
  assert.equal(resp.contact.id, "id-empresa-certa");
});

// ---------------------------------------------------------------------------
// Nível 3 com `empresaId` (nova tarefa) — o painel agora pode enviar a
// empresa ESCOLHIDA pelo usuário no seletor, não só o texto extraído do DOM.
// buscarContatosPorNomeEmpresa já preferia empresaId a empresaTexto quando os
// dois vinham preenchidos (query `empresa_id=eq.` em vez de
// `empresas.nome_normalizado=eq.`) — o que faltava era handleGetContact
// aceitar/repassar esse campo e não exigir `empresa` (texto) quando
// `empresaId` já basta.
// ---------------------------------------------------------------------------

test("handleGetContact: empresaId sozinho (sem texto de empresa extraído do DOM) já alcança o Nível 3 e usa empresa_id=eq. na query", async () => {
  const sandbox = carregarSandbox();
  const urls = [];
  sandbox.fetch = async (url) => {
    const path = String(url);
    urls.push(path);
    if (path.includes("linkedin_normalizado=eq."))
      return { ok: true, status: 200, json: async () => [] };
    if (path.includes("linkedin=ilike")) return { ok: true, status: 200, json: async () => [] };
    return {
      ok: true,
      status: 200,
      json: async () => [
        { ...CONTATO_FIXTURE, empresas: undefined, linkedin: null, linkedin_normalizado: null },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "ana beatriz silveira msc.",
    empresa: "", // nada extraído do DOM — só a seleção manual
    empresaId: "emp-1",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "exact_name_and_company");
  assert.equal(resp.contact.id, "id-perfil-teste");
  const urlNivel3 = urls[urls.length - 1];
  assert.match(
    urlNivel3,
    /empresa_id=eq\.emp-1/,
    "Nível 3 precisa usar empresa_id=eq., a query mais precisa, quando empresaId vem preenchido",
  );
});

test("handleGetContact: empresaId (seleção explícita) tem prioridade sobre o texto extraído do DOM — usa empresa_id=eq., nunca nome_normalizado, quando os dois vêm preenchidos", async () => {
  const sandbox = carregarSandbox();
  const urls = [];
  sandbox.fetch = async (url) => {
    const path = String(url);
    urls.push(path);
    if (path.includes("linkedin_normalizado=eq."))
      return { ok: true, status: 200, json: async () => [] };
    if (path.includes("linkedin=ilike")) return { ok: true, status: 200, json: async () => [] };
    return {
      ok: true,
      status: 200,
      json: async () => [
        { ...CONTATO_FIXTURE, empresas: undefined, linkedin: null, linkedin_normalizado: null },
      ],
    };
  };
  await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "ana beatriz silveira msc.",
    empresa: "Um Texto Qualquer Extraído Do DOM",
    empresaId: "emp-2",
  });
  const urlNivel3 = urls[urls.length - 1];
  assert.doesNotMatch(
    urlNivel3,
    /nome_normalizado/,
    "com empresaId presente, nunca deveria cair no caminho de texto",
  );
  assert.match(urlNivel3, /empresa_id=eq\.emp-2/);
});

test("handleGetContact: empresaId com exatamente 1 candidato -> reconhece automaticamente (status:'exact_name_and_company', mesma regra de auto-reconhecimento do Nível 3)", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    const path = String(url);
    if (path.includes("linkedin_normalizado=eq.") || path.includes("linkedin=ilike"))
      return { ok: true, status: 200, json: async () => [] };
    return {
      ok: true,
      status: 200,
      json: async () => [
        { ...CONTATO_FIXTURE, empresas: undefined, linkedin: null, linkedin_normalizado: null },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "ana beatriz silveira msc.",
    empresaId: "emp-1",
  });
  assert.equal(resp.status, "exact_name_and_company");
  assert.equal(resp.contact.id, "id-perfil-teste");
});

test("handleGetContact: empresaId sem NENHUM candidato -> cai para o Nível 4 (nome só), nunca trava em erro", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    const path = String(url);
    if (path.includes("nome=ilike")) return { ok: true, status: 200, json: async () => [] }; // Nível 4 também vazio
    return { ok: true, status: 200, json: async () => [] }; // Níveis 1/2/3, todos vazios
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Ninguém Cadastrado Ainda",
    empresaId: "emp-vazia",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "not_found");
});

test("handleGetContact: empresaId com 2+ candidatos -> status:'ambiguous', nunca escolhe um sozinho", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    const path = String(url);
    if (path.includes("linkedin_normalizado=eq.") || path.includes("linkedin=ilike"))
      return { ok: true, status: 200, json: async () => [] };
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "dup-1",
          nome: "Carlos Souza",
          empresa_id: "emp-3",
          linkedin: null,
          status: "Não abordado",
        },
        {
          id: "dup-2",
          nome: "Carlos Souza",
          empresa_id: "emp-3",
          linkedin: null,
          status: "Não abordado",
        },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/carlos-souza/",
    nome: "Carlos Souza",
    empresaId: "emp-3",
  });
  assert.equal(resp.status, "ambiguous");
  assert.equal(resp.contact, null);
  // Array.from (do realm do TESTE, não do vm sandbox) — resp.candidates é um
  // array construído dentro do sandbox; comparar direto com deepEqual falha
  // por "not reference-equal" mesmo com conteúdo idêntico (protótipo de
  // Array diferente entre realms).
  assert.deepEqual(Array.from(resp.candidates, (c) => c.id).sort(), ["dup-1", "dup-2"]);
});

test("handleGetContact: LinkedIn exato (Nível 1) mantém precedência sobre empresaId — nunca chega ao Nível 3 quando o Nível 1 já resolveu", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async () => {
    chamadas++;
    return {
      ok: true,
      status: 200,
      json: async () => [
        { id: "id-nivel-1", nome: "Contato Já Vinculado", linkedin_normalizado: "perfil-teste" },
      ],
    };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Contato Já Vinculado",
    empresaId: "emp-qualquer", // presente, mas nunca deveria ser necessário
  });
  assert.equal(resp.status, "exact_linkedin");
  assert.equal(resp.contact.id, "id-nivel-1");
  assert.equal(
    chamadas,
    1,
    "Nível 1 resolveu sozinho — nenhuma chamada extra para os níveis seguintes",
  );
});

test("handleGetContact: somenteSlug:true ignora empresaId também (mesma defesa já existente para nome/empresa/cargo — checagem automática de troca de perfil nunca tem seleção manual)", async () => {
  const sandbox = carregarSandbox();
  let chamadas = 0;
  sandbox.fetch = async () => {
    chamadas++;
    return { ok: true, status: 200, json: async () => [] };
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Nome Que Não Deveria Ser Usado",
    empresaId: "emp-que-nao-deveria-ser-usado",
    somenteSlug: true,
  });
  assert.equal(resp.status, "not_found");
  // Só os Níveis 1/2 rodam com somenteSlug — nunca o 3 (que exigiria nome/empresaId).
  assert.equal(chamadas, 2);
});

test("handleGetContact: dois contatos com o mesmo slug e nome do perfil ausente -> status:'ambiguous' (nunca escolhe [0])", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [
      { id: "id-1", nome: "Ana Beatriz Silveira", linkedin_normalizado: "perfil-teste" },
      { id: "id-2", nome: "Ana Beatriz Souza", linkedin_normalizado: "perfil-teste" },
    ],
  });
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "ambiguous");
  assert.equal(resp.contact, null);
  assert.equal(resp.candidates.length, 2);
  assert.equal(resp.conflitos.length, 1);
  assert.equal(resp.conflitos[0], "LINKEDIN_DUPLICADO");
});

test("handleGetContact: nível 4 — somente nome (sem empresa), 1 candidato -> status:'possible_match', NUNCA 'exact_*' (nome sozinho não confirma)", async () => {
  const sandbox = carregarSandbox();
  const fetchMock = fetchContatosMock([
    [], // nível 1
    [], // nível 2
    // nível 3 nem roda (sem empresa) — próxima chamada real é o nível 4
    [
      {
        id: "id-nome-so",
        nome: "Ana Beatriz Silveira",
        cargo: "Gerente",
        empresa_id: null,
        linkedin: null,
        status: "Não abordado",
      },
    ],
  ]);
  let chamadas = 0;
  sandbox.fetch = async (...args) => {
    chamadas++;
    return fetchMock(...args);
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Ana Beatriz Silveira",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "possible_match");
  assert.equal(resp.confianca, "baixa");
  assert.equal(resp.contact.id, "id-nome-so");
  assert.equal(chamadas, 3, "sem empresa: nível 3 nunca dispara fetch — só níveis 1, 2 e 4");
});

test("handleGetContact: nível 4 — somente nome, 2+ candidatos -> status:'ambiguous', nunca escolhe um sozinho", async () => {
  const sandbox = carregarSandbox();
  const fetchMock = fetchContatosMock([
    [],
    [],
    [
      {
        id: "id-a",
        nome: "Ana Beatriz Silveira",
        empresa_id: null,
        linkedin: null,
        status: "Não abordado",
      },
      {
        id: "id-b",
        nome: "Ana Beatriz Silveira",
        empresa_id: null,
        linkedin: null,
        status: "Não abordado",
      },
    ],
  ]);
  sandbox.fetch = fetchMock;
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Ana Beatriz Silveira",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "ambiguous");
  assert.equal(resp.conflitos.length, 1);
  assert.equal(resp.conflitos[0], "NOME_AMBIGUO");
});

test("handleGetContact: nenhum nível encontra nada -> status:'not_found'", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({ ok: true, status: 200, json: async () => [] });
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    nome: "Alguém Sem Contato",
    empresa: "Empresa Qualquer",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.status, "not_found");
});

for (const [codigo, status] of [
  ["401", 401],
  ["403", 403],
  ["500", 500],
]) {
  test(`handleGetContact: resposta HTTP ${codigo} nunca vira 'not_found' — erro é diferenciado`, async () => {
    const sandbox = carregarSandbox();
    sandbox.fetch = async () => ({
      ok: false,
      status,
      json: async () => ({ message: `erro ${codigo}` }),
    });
    const resp = await sandbox.handleGetContact({
      linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
    });
    assert.equal(resp.ok, false);
    assert.notEqual(resp.status, "not_found");
    assert.ok(resp.code, "deveria ter um código de erro identificável");
  });
}

test("handleGetContact: timeout (fetch lança AbortError/'TIMEOUT') nunca vira 'not_found'", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    const err = new Error("aborted");
    err.name = "AbortError";
    throw err;
  };
  const resp = await sandbox.handleGetContact({
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "TIMEOUT");
});

// ---------------------------------------------------------------------------
// SYNC_LINKEDIN_AND_OPEN — preenche só o que falta, nunca mescla, nunca troca
// um LinkedIn diferente já existente.
// ---------------------------------------------------------------------------

test("handleSyncLinkedin: contato sem linkedin nenhum -> preenche linkedin + linkedin_normalizado, só isso", async () => {
  const sandbox = carregarSandbox();
  const chamadasPatch = [];
  sandbox.fetch = async (url, opts) => {
    const path = String(url);
    if (opts?.method === "PATCH") {
      chamadasPatch.push(JSON.parse(opts.body));
      return {
        ok: true,
        status: 200,
        json: async () => [
          {
            ...CONTATO_FIXTURE,
            linkedin: "https://www.linkedin.com/in/perfil-teste",
            linkedin_normalizado: "perfil-teste",
          },
        ],
      };
    }
    assert.match(path, /select=id,linkedin,linkedin_normalizado/);
    return {
      ok: true,
      status: 200,
      json: async () => [{ id: "id-perfil-teste", linkedin: null, linkedin_normalizado: null }],
    };
  };
  const resp = await sandbox.handleSyncLinkedin({
    id: "id-perfil-teste",
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.code, "LINKEDIN_SYNCED");
  assert.equal(chamadasPatch.length, 1);
  assert.deepEqual(Object.keys(chamadasPatch[0]).sort(), ["linkedin", "linkedin_normalizado"]);
});

test("handleSyncLinkedin: LinkedIn diferente já cadastrado -> LINKEDIN_CONFLICT, nunca sobrescreve", async () => {
  const sandbox = carregarSandbox();
  let patchChamado = false;
  sandbox.fetch = async (url, opts) => {
    if (opts?.method === "PATCH") {
      patchChamado = true;
      return { ok: true, status: 200, json: async () => [] };
    }
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "id-perfil-teste",
          linkedin: "https://www.linkedin.com/in/outra-pessoa",
          linkedin_normalizado: "outra-pessoa",
        },
      ],
    };
  };
  const resp = await sandbox.handleSyncLinkedin({
    id: "id-perfil-teste",
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "LINKEDIN_CONFLICT");
  assert.equal(patchChamado, false, "nunca deveria chamar PATCH em conflito");
});

test("handleSyncLinkedin: já sincronizado (linkedin e linkedin_normalizado já preenchidos e iguais) -> confirma sem PATCH", async () => {
  const sandbox = carregarSandbox();
  let patchChamado = false;
  sandbox.fetch = async (url, opts) => {
    if (opts?.method === "PATCH") {
      patchChamado = true;
      return { ok: true, status: 200, json: async () => [] };
    }
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "id-perfil-teste",
          linkedin: "https://www.linkedin.com/in/perfil-teste",
          linkedin_normalizado: "perfil-teste",
        },
      ],
    };
  };
  const resp = await sandbox.handleSyncLinkedin({
    id: "id-perfil-teste",
    linkedinUrl: "https://www.linkedin.com/in/perfil-teste/",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.code, "CONTACT_ALREADY_SYNCED");
  assert.equal(patchChamado, false);
});

// ---------------------------------------------------------------------------
// Autenticação da extensão (Supabase Auth) — achado crítico da auditoria de
// segurança: a extensão usava a chave anônima como Authorization, dando a
// qualquer instalação o mesmo acesso irrestrito de um visitante não logado.
// ---------------------------------------------------------------------------

test("supabaseRequest: sem sessão (chrome.storage.local vazio) nunca chama fetch — retorna AUTH_REQUIRED direto", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({});
  let chamouFetch = false;
  sandbox.fetch = async () => {
    chamouFetch = true;
    return { ok: true, status: 200, json: async () => [] };
  };
  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "AUTH_REQUIRED");
  assert.equal(
    chamouFetch,
    false,
    "sem sessão, nenhuma chamada de rede deveria acontecer (nunca fallback anônimo)",
  );
});

test("AUTH_SIGN_IN: login válido salva a sessão e libera operações de dados em seguida", async () => {
  const sandbox = carregarSandbox();
  const armazenado = {};
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.set = async (valores) => Object.assign(armazenado, valores);
  let tokenEnviadoNaChamadaDeDados = null;
  sandbox.fetch = async (url, opts) => {
    if (String(url).includes("/auth/v1/token")) {
      const body = JSON.parse(opts.body);
      assert.equal(body.email, "usuario@ecprojetos.com.br");
      assert.equal(body.password, "senha-correta");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "access-real",
          refresh_token: "refresh-real",
          expires_in: 3600,
          user: { email: "usuario@ecprojetos.com.br" },
        }),
      };
    }
    tokenEnviadoNaChamadaDeDados = opts.headers.Authorization;
    return { ok: true, status: 200, json: async () => [{ id: "e1", nome: "Empresa 1" }] };
  };

  const loginResp = await sandbox.handleMessage({
    type: "AUTH_SIGN_IN",
    email: "usuario@ecprojetos.com.br",
    password: "senha-correta",
  });
  assert.equal(loginResp.ok, true);
  assert.equal(loginResp.email, "usuario@ecprojetos.com.br");

  const dadosResp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(dadosResp.ok, true);
  assert.equal(
    tokenEnviadoNaChamadaDeDados,
    "Bearer access-real",
    "a chamada de dados deveria usar o access_token da sessão, nunca a anon key",
  );
});

test("AUTH_SIGN_IN: login inválido (400 do Supabase) devolve erro claro, nenhuma sessão é salva", async () => {
  const sandbox = carregarSandbox();
  let salvouAlgo = false;
  sandbox.chrome.storage.local.get = async () => ({});
  sandbox.chrome.storage.local.set = async () => {
    salvouAlgo = true;
  };
  sandbox.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error_description: "Invalid login credentials" }),
  });

  const resp = await sandbox.handleMessage({
    type: "AUTH_SIGN_IN",
    email: "usuario@ecprojetos.com.br",
    password: "senha-errada",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "AUTH_INVALID_CREDENTIALS");
  assert.equal(salvouAlgo, false, "login que falhou nunca deveria gravar nada em storage");
});

test("AUTH_SIGN_IN: e-mail ou senha vazios são rejeitados sem chamar a rede", async () => {
  const sandbox = carregarSandbox();
  let chamouFetch = false;
  sandbox.fetch = async () => {
    chamouFetch = true;
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const resp1 = await sandbox.handleMessage({ type: "AUTH_SIGN_IN", email: "", password: "x" });
  const resp2 = await sandbox.handleMessage({
    type: "AUTH_SIGN_IN",
    email: "a@b.com",
    password: "",
  });
  assert.equal(resp1.ok, false);
  assert.equal(resp2.ok, false);
  assert.equal(chamouFetch, false);
});

test("AUTH_GET_STATUS: sessão persistida é restaurada (extensão reaberta) sem exigir login de novo", async () => {
  const sandbox = carregarSandbox(); // default do sandbox já inclui SESSAO_VALIDA_TESTE
  const resp = await sandbox.handleMessage({ type: "AUTH_GET_STATUS" });
  assert.equal(resp.ok, true);
  assert.equal(resp.authenticated, true);
  assert.equal(resp.email, SESSAO_VALIDA_TESTE.email);
});

test("AUTH_GET_STATUS: sem sessão salva -> authenticated:false", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.storage.local.get = async () => ({});
  const resp = await sandbox.handleMessage({ type: "AUTH_GET_STATUS" });
  assert.equal(resp.ok, true);
  assert.equal(resp.authenticated, false);
});

test("AUTH_SIGN_OUT: limpa a sessão E o cache de empresas/responsáveis (dado comercial não deveria sobreviver à troca de usuário)", async () => {
  const sandbox = carregarSandbox();
  const armazenado = {
    mineops_crm_auth_session: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: { at: Date.now(), data: [{ id: "e1" }] },
    mineops_crm_cache_responsaveis: { at: Date.now(), data: [{ id: "r1" }] },
  };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  let chavesRemovidas = null;
  sandbox.chrome.storage.local.remove = async (chaves) => {
    chavesRemovidas = chaves;
    chaves.forEach((k) => delete armazenado[k]);
  };
  sandbox.fetch = async (url) => {
    assert.match(String(url), /\/auth\/v1\/logout/);
    return { ok: true, status: 204, json: async () => ({}) };
  };

  const resp = await sandbox.handleMessage({ type: "AUTH_SIGN_OUT" });
  assert.equal(resp.ok, true);
  assert.ok(chavesRemovidas.includes("mineops_crm_auth_session"));
  assert.ok(chavesRemovidas.includes("mineops_crm_cache_empresas"));
  assert.ok(chavesRemovidas.includes("mineops_crm_cache_responsaveis"));
});

test("AUTH_SIGN_OUT: revogação remota falhando não impede o logout local (best-effort)", async () => {
  const sandbox = carregarSandbox();
  let removeuLocal = false;
  sandbox.chrome.storage.local.remove = async () => {
    removeuLocal = true;
  };
  sandbox.fetch = async () => {
    throw new Error("rede indisponível");
  };
  const resp = await sandbox.handleMessage({ type: "AUTH_SIGN_OUT" });
  assert.equal(resp.ok, true);
  assert.equal(removeuLocal, true);
});

test("supabaseRequest: sessão expirada, sem refresh_token válido -> AUTH_REQUIRED, nenhuma chamada de dados é feita", async () => {
  const sandbox = carregarSandbox();
  const armazenado = {
    mineops_crm_auth_session: {
      access_token: "access-velho",
      refresh_token: "refresh-velho",
      expires_at: Math.floor(Date.now() / 1000) - 10, // já expirado
      email: "usuario@ecprojetos.com.br",
    },
  };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.set = async (valores) => Object.assign(armazenado, valores);
  sandbox.chrome.storage.local.remove = async (chaves) =>
    chaves.forEach((k) => delete armazenado[k]);

  let chamouDados = false;
  sandbox.fetch = async (url) => {
    if (String(url).includes("/auth/v1/token")) {
      return {
        ok: false,
        status: 400,
        json: async () => ({ error_description: "Invalid Refresh Token" }),
      };
    }
    chamouDados = true;
    return { ok: true, status: 200, json: async () => [] };
  };

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "AUTH_REQUIRED");
  assert.equal(chamouDados, false);
  assert.equal(
    armazenado["mineops_crm_auth_session"],
    undefined,
    "sessão inválida deveria ser limpa",
  );
});

test("supabaseRequest: access_token perto de expirar é renovado automaticamente via refresh_token, requisição de dados usa o NOVO token", async () => {
  const sandbox = carregarSandbox();
  const armazenado = {
    mineops_crm_auth_session: {
      access_token: "access-quase-vencido",
      refresh_token: "refresh-valido",
      expires_at: Math.floor(Date.now() / 1000) + 10, // dentro da margem de renovação (60s)
      email: "usuario@ecprojetos.com.br",
    },
  };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.set = async (valores) => Object.assign(armazenado, valores);

  let tokenUsadoNaChamadaDeDados = null;
  sandbox.fetch = async (url, opts) => {
    if (String(url).includes("/auth/v1/token?grant_type=refresh_token")) {
      const body = JSON.parse(opts.body);
      assert.equal(body.refresh_token, "refresh-valido");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "access-renovado",
          refresh_token: "refresh-novo",
          expires_in: 3600,
          user: { email: "usuario@ecprojetos.com.br" },
        }),
      };
    }
    tokenUsadoNaChamadaDeDados = opts.headers.Authorization;
    return { ok: true, status: 200, json: async () => [] };
  };

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(resp.ok, true);
  assert.equal(tokenUsadoNaChamadaDeDados, "Bearer access-renovado");
  assert.equal(armazenado["mineops_crm_auth_session"].access_token, "access-renovado");
});

test("supabaseRequest: 2 chamadas concorrentes com token perto de expirar disparam só 1 refresh (nunca 2 refreshes simultâneos)", async () => {
  const sandbox = carregarSandbox();
  const armazenado = {
    mineops_crm_auth_session: {
      access_token: "access-quase-vencido",
      refresh_token: "refresh-valido",
      expires_at: Math.floor(Date.now() / 1000) + 10,
      email: "usuario@ecprojetos.com.br",
    },
  };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.set = async (valores) => Object.assign(armazenado, valores);

  let chamadasRefresh = 0;
  sandbox.fetch = async (url) => {
    if (String(url).includes("grant_type=refresh_token")) {
      chamadasRefresh++;
      await new Promise((r) => setTimeout(r, 20));
      return {
        ok: true,
        status: 200,
        json: async () => ({
          access_token: "access-renovado",
          refresh_token: "refresh-novo",
          expires_in: 3600,
          user: { email: "x@y.com" },
        }),
      };
    }
    return { ok: true, status: 200, json: async () => [] };
  };

  const [r1, r2] = await Promise.all([
    sandbox.handleMessage({ type: "LIST_EMPRESAS" }),
    sandbox.handleMessage({ type: "LIST_RESPONSAVEIS" }),
  ]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.equal(
    chamadasRefresh,
    1,
    "2 chamadas concorrentes com token perto de expirar deveriam compartilhar 1 único refresh",
  );
});

test("supabaseRequest: resposta 401 do PostgREST limpa a sessão e pede login de novo (nunca retry automático repetindo a mesma chamada)", async () => {
  const sandbox = carregarSandbox();
  const armazenado = { mineops_crm_auth_session: SESSAO_VALIDA_TESTE };
  sandbox.chrome.storage.local.get = async (chaves) =>
    Object.fromEntries(chaves.filter((k) => k in armazenado).map((k) => [k, armazenado[k]]));
  sandbox.chrome.storage.local.remove = async (chaves) =>
    chaves.forEach((k) => delete armazenado[k]);
  let chamadasFetch = 0;
  sandbox.fetch = async () => {
    chamadasFetch++;
    return { ok: false, status: 401, json: async () => ({ message: "JWT expired" }) };
  };

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "AUTH_REQUIRED");
  assert.equal(chamadasFetch, 1, "um 401 nunca deveria disparar retry automático da mesma chamada");
  assert.equal(armazenado["mineops_crm_auth_session"], undefined);
});

test("supabaseRequest: resposta 403 (RLS negou) nunca é tratada como sucesso", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 403,
    json: async () => ({ message: "permission denied" }),
  });
  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "SUPABASE_FORBIDDEN_RLS");
});

test("Autenticação: nenhuma chamada de console.* em background.js inclui token, senha, access_token ou refresh_token", () => {
  // Mesma verificação estática já usada para a chave do Supabase — agora
  // estendida às credenciais/sessão de autenticação. Varre todas as chamadas
  // de log literais do arquivo-fonte (não em runtime), então cobre também
  // qualquer log futuro adicionado sem teste dedicado.
  const chamadasDeLog = backgroundSource.match(/console\.(log|warn|error|info)\([^)]*\)/g) || [];
  for (const chamada of chamadasDeLog) {
    assert.ok(!/\bpassword\b/i.test(chamada), `log não deveria incluir "password": ${chamada}`);
    assert.ok(
      !/\baccess_token\b/i.test(chamada),
      `log não deveria incluir "access_token": ${chamada}`,
    );
    assert.ok(
      !/\brefresh_token\b/i.test(chamada),
      `log não deveria incluir "refresh_token": ${chamada}`,
    );
  }
});

test("roteamento de mensagens inclui AUTH_SIGN_IN, AUTH_SIGN_OUT e AUTH_GET_STATUS", () => {
  assert.match(backgroundSource, /case "AUTH_SIGN_IN":/);
  assert.match(backgroundSource, /case "AUTH_SIGN_OUT":/);
  assert.match(backgroundSource, /case "AUTH_GET_STATUS":/);
});

test("supabaseRequest nunca usa a anon key como Authorization — usa o access_token da sessão autenticada", () => {
  // Regressão direta do achado crítico: antes, o Authorization usava a mesma
  // anon key pública, dando à extensão o mesmo acesso de um visitante
  // anônimo. Confirma estaticamente que o Authorization agora vem de
  // getValidAccessToken(), nunca de config.key.
  assert.doesNotMatch(backgroundSource, /Authorization: `Bearer \$\{config\.key\}`/);
  assert.match(backgroundSource, /Authorization: `Bearer \$\{accessToken\}`/);
});

// ---------------------------------------------------------------------------
// OPEN_OPTIONS_PAGE — contraparte do fix de "Abrir configurações não abre
// nada". Só um contexto de extensão (este service worker) pode abrir a página
// de opções; o content script pede por mensagem. Ver content.test.mjs.
// ---------------------------------------------------------------------------

test("OPEN_OPTIONS_PAGE: abre a página de opções e responde ok", async () => {
  const sandbox = carregarSandbox();
  let chamou = 0;
  sandbox.chrome.runtime.openOptionsPage = async () => {
    chamou++;
  };
  const resp = await sandbox.handleMessage({ type: "OPEN_OPTIONS_PAGE" });
  assert.equal(resp.ok, true);
  assert.equal(chamou, 1);
});

test("OPEN_OPTIONS_PAGE: se openOptionsPage falhar, abre options.html numa aba (usuário nunca fica sem caminho para o login)", async () => {
  const sandbox = carregarSandbox();
  const abertas = [];
  sandbox.chrome.runtime.openOptionsPage = async () => {
    throw new Error("indisponível");
  };
  sandbox.chrome.runtime.getURL = (p) => `chrome-extension://fake/${p}`;
  sandbox.chrome.tabs.create = async ({ url }) => {
    abertas.push(url);
    return { id: 1 };
  };
  const resp = await sandbox.handleMessage({ type: "OPEN_OPTIONS_PAGE" });
  assert.equal(resp.ok, true);
  assert.equal(resp.viaAba, true);
  assert.deepEqual(abertas, ["chrome-extension://fake/options.html"]);
});

test("OPEN_OPTIONS_PAGE: se os DOIS caminhos falharem, devolve erro explicando como abrir à mão", async () => {
  const sandbox = carregarSandbox();
  sandbox.chrome.runtime.openOptionsPage = async () => {
    throw new Error("indisponível");
  };
  sandbox.chrome.runtime.getURL = (p) => p;
  sandbox.chrome.tabs.create = async () => {
    throw new Error("sem permissão");
  };
  const resp = await sandbox.handleMessage({ type: "OPEN_OPTIONS_PAGE" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "OPTIONS_PAGE_FAILED");
  assert.match(resp.message, /Opções/);
});

test("OPEN_OPTIONS_PAGE: ausência da função (não só exceção) também cai no fallback de aba", async () => {
  const sandbox = carregarSandbox();
  // Simula o cenário do bug original, mas no lado do background: a função
  // simplesmente não existe no contexto.
  delete sandbox.chrome.runtime.openOptionsPage;
  const abertas = [];
  sandbox.chrome.runtime.getURL = (p) => `ext://${p}`;
  sandbox.chrome.tabs.create = async ({ url }) => {
    abertas.push(url);
    return { id: 1 };
  };
  const resp = await sandbox.handleMessage({ type: "OPEN_OPTIONS_PAGE" });
  assert.equal(resp.ok, true);
  assert.deepEqual(abertas, ["ext://options.html"]);
});

// ---------------------------------------------------------------------------
// SINCRONIZAÇÃO SOB DEMANDA (2026-08-05) — refresh forçado ao abrir seletor,
// coalescência de requisições e broadcast para as abas abertas.
//
// Sintoma que originou: empresa criada no CRM web só aparecia na extensão
// depois de até 90s (TTL do cache), e abrir o seletor não forçava nada.
// Nenhuma alteração no Supabase é necessária para isto.
// ---------------------------------------------------------------------------

test("LIST_EMPRESAS com forcar:true ignora o cache FRESCO e busca o dado atual", async () => {
  const sandbox = carregarSandbox();
  let chamadasFetch = 0;
  sandbox.fetch = async () => {
    chamadasFetch++;
    return { ok: true, status: 200, json: async () => [{ id: "novo", nome: "Empresa Nova" }] };
  };
  // Cache RECÉM gravado (dentro do TTL) — sem forcar, não haveria requisição.
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: { at: Date.now(), data: [{ id: "velho", nome: "Desatualizado" }] },
  });
  sandbox.chrome.storage.local.set = async () => {};

  const semForcar = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.equal(chamadasFetch, 0, "cache fresco não deveria disparar requisição");
  assert.deepEqual(semForcar.empresas, [{ id: "velho", nome: "Desatualizado" }]);

  const comForcar = await sandbox.handleMessage({ type: "LIST_EMPRESAS", forcar: true });
  assert.equal(chamadasFetch, 1, "forcar deveria ignorar o TTL e buscar");
  assert.deepEqual(comForcar.empresas, [{ id: "novo", nome: "Empresa Nova" }]);
});

test("cache EXPIRADO nunca devolve o valor velho a quem está esperando", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [{ id: "atual", nome: "Atual" }],
  });
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: {
      at: Date.now() - 200_000,
      data: [{ id: "velho", nome: "Velho" }],
    },
  });
  sandbox.chrome.storage.local.set = async () => {};

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  assert.deepEqual(resp.empresas, [{ id: "atual", nome: "Atual" }]);
});

test("COALESCÊNCIA: N chamadas concorrentes fazem UMA requisição só", async () => {
  const sandbox = carregarSandbox();
  let chamadasFetch = 0;
  sandbox.fetch = async () => {
    chamadasFetch++;
    // Resolve no próximo tick: garante que as 5 chamadas se sobreponham.
    await new Promise((r) => setTimeout(r, 10));
    return { ok: true, status: 200, json: async () => [{ id: "e1", nome: "Empresa 1" }] };
  };
  sandbox.chrome.storage.local.get = async () => ({ [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE });
  sandbox.chrome.storage.local.set = async () => {};

  const respostas = await Promise.all(
    Array.from({ length: 5 }, () => sandbox.handleMessage({ type: "LIST_EMPRESAS" })),
  );
  assert.equal(
    chamadasFetch,
    1,
    `5 chamadas simultâneas deveriam virar 1 requisição, foram ${chamadasFetch}`,
  );
  for (const r of respostas) assert.deepEqual(r.empresas, [{ id: "e1", nome: "Empresa 1" }]);
});

test("BROADCAST: lista que MUDOU avisa as abas do LinkedIn", async () => {
  const sandbox = carregarSandbox();
  const avisos = [];
  sandbox.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [{ id: "novo", nome: "Nova" }],
  });
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: {
      at: Date.now() - 200_000,
      data: [{ id: "velho", nome: "Velha" }],
    },
  });
  sandbox.chrome.storage.local.set = async () => {};
  sandbox.chrome.tabs.query = async () => [{ id: 1 }, { id: 2 }];
  sandbox.chrome.tabs.sendMessage = async (tabId, msg) => {
    avisos.push({ tabId, msg });
  };

  await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  // O aviso é best-effort e disparado sem await — dá um tick para ele acontecer.
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(avisos.length, 2, "as duas abas deveriam ser avisadas");
  assert.equal(avisos[0].msg.type, "LISTAS_ATUALIZADAS");
});

test("BROADCAST: lista IGUAL não gera aviso (nunca repinta painel sem novidade)", async () => {
  const sandbox = carregarSandbox();
  const avisos = [];
  const mesmaLista = [{ id: "e1", nome: "Empresa 1" }];
  sandbox.fetch = async () => ({ ok: true, status: 200, json: async () => mesmaLista });
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: { at: Date.now() - 200_000, data: mesmaLista },
  });
  sandbox.chrome.storage.local.set = async () => {};
  sandbox.chrome.tabs.query = async () => [{ id: 1 }];
  sandbox.chrome.tabs.sendMessage = async (tabId, msg) => avisos.push({ tabId, msg });

  await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(avisos.length, 0, "conteúdo idêntico não deveria avisar ninguém");
});

test("aba que rejeita a mensagem (sem content script) nunca derruba a resposta", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [{ id: "novo", nome: "Nova" }],
  });
  sandbox.chrome.storage.local.get = async () => ({
    [CHAVE_SESSAO_TESTE]: SESSAO_VALIDA_TESTE,
    mineops_crm_cache_empresas: { at: Date.now() - 200_000, data: [{ id: "v", nome: "Velha" }] },
  });
  sandbox.chrome.storage.local.set = async () => {};
  sandbox.chrome.tabs.query = async () => [{ id: 1 }];
  sandbox.chrome.tabs.sendMessage = async () => {
    throw new Error("Could not establish connection. Receiving end does not exist.");
  };

  const resp = await sandbox.handleMessage({ type: "LIST_EMPRESAS" });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(resp.ok, true);
  assert.deepEqual(resp.empresas, [{ id: "novo", nome: "Nova" }]);
});

test("a extensão NÃO pede a permissão 'tabs' (host_permissions do LinkedIn bastam)", async () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  assert.ok(
    !manifest.permissions.includes("tabs"),
    "tabs.query filtrado por url funciona com host_permissions — pedir 'tabs' amplia o acesso sem necessidade",
  );
  assert.ok(manifest.host_permissions.some((h) => h.includes("linkedin.com")));
});

test("o content script reage a LISTAS_ATUALIZADAS recarregando as listas", () => {
  const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");
  const semComentarios = contentSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  assert.match(semComentarios, /LISTAS_ATUALIZADAS/);
  assert.match(
    semComentarios,
    /LISTAS_ATUALIZADAS[\s\S]{0,400}garantirEmpresasCarregadas\(/,
    "receber o aviso precisa recarregar a lista",
  );
});

test("abrir o painel/seletor força atualização (forcar: true) em todos os pontos", () => {
  const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");
  const ocorrencias = (
    contentSource.match(/garantirEmpresasCarregadas\(\{\s*forcar:\s*true/g) || []
  ).length;
  assert.ok(
    ocorrencias >= 4,
    `esperado forcar:true nos pontos de abertura de painel/seletor, encontrado ${ocorrencias}`,
  );
});

// ---------------------------------------------------------------------------
// JORNADA COMERCIAL, VERIFICAÇÃO DE ACEITE e REGISTRO DE INTERAÇÃO
//
// A equivalência da REGRA com o CRM é provada em
// src/lib/crm/modeloComercialSync.test.ts (sandbox vm comparando as duas
// implementações). O que estes testes cobrem é o que só existe aqui: a
// consulta montada, o tratamento de falha e o bloqueio da gravação.
// ---------------------------------------------------------------------------

test("GET_CONTACT_JOURNEY: uma única consulta a interacoes, filtrada pelo contato", async () => {
  const sandbox = carregarSandbox();
  const urls = [];
  sandbox.fetch = async (url) => {
    urls.push(String(url));
    return { ok: true, status: 200, json: async () => [] };
  };
  const resp = await sandbox.handleGetContactJourney({
    id: "c1",
    status: "1º MENSAGEM ENVIADA",
  });
  assert.equal(resp.ok, true);
  assert.equal(urls.length, 1, "jornada nunca pode virar N consultas");
  assert.match(urls[0], /\/rest\/v1\/interacoes\?contato_id=eq\.c1/);
  assert.match(urls[0], /order=data\.asc/);
  assert.match(urls[0], /limit=\d+/, "sem limite, um contato patológico derruba o service worker");
});

test("GET_CONTACT_JOURNEY: sem interações, o modelo vem do status e diz isso", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({ ok: true, status: 200, json: async () => [] });
  const resp = await sandbox.handleGetContactJourney({ id: "c1", status: "1º MENSAGEM ENVIADA" });
  assert.equal(resp.ok, true);
  assert.equal(resp.interacoes.length, 0);
  // Apresentação deduzida do status legado — sem data e sem responsável.
  assert.equal(resp.modelo.apresentacao.ocorreu, true);
  assert.equal(resp.modelo.apresentacao.origem, "status");
  assert.equal(resp.modelo.apresentacao.em, null);
  // E apresentação NUNCA vira abordagem.
  assert.equal(resp.modelo.abordagem.ocorreu, false);
});

test("GET_CONTACT_JOURNEY: falha de leitura NUNCA vira ausência de histórico", async () => {
  // A mentira mais cara possível aqui: o operador concluiria que ninguém
  // falou com o lead e abordaria de novo.
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const resp = await sandbox.handleGetContactJourney({ id: "c1", status: "Conectado" });
  assert.equal(resp.ok, false);
  assert.equal(resp.modelo, undefined);
});

test("GET_CONTACT_JOURNEY: interações reconhecidas produzem marcos com data e origem evento", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [
      {
        id: "i1",
        contato_id: "c1",
        tipo: "apresentacao_enviada",
        data: "2026-07-05T10:00:00Z",
        canal: "LinkedIn",
        responsavel_id: "r1",
      },
      {
        id: "i2",
        contato_id: "c1",
        tipo: "abordagem_comercial_enviada",
        data: "2026-07-10T10:00:00Z",
        canal: null,
        responsavel_id: "r1",
      },
    ],
  });
  const resp = await sandbox.handleGetContactJourney({ id: "c1", status: "Conectado" });
  assert.equal(resp.ok, true);
  assert.equal(resp.modelo.apresentacao.origem, "evento");
  assert.equal(resp.modelo.apresentacao.em, "2026-07-05T10:00:00Z");
  assert.equal(resp.modelo.abordagem.ocorreu, true);
  assert.equal(resp.interacoes[0].rotulo, "Mensagem de apresentação enviada");
});

test("GET_CONTACT_JOURNEY: contato inválido é recusado sem tocar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria consultar");
  };
  const resp = await sandbox.handleGetContactJourney({ id: "" });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("REGISTRAR_VERIFICACAO_ACEITE: status não elegível é recusado sem tocar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria gravar");
  };
  for (const status of ["Conectado", "1º MENSAGEM ENVIADA", "Em conversa"]) {
    const resp = await sandbox.handleRegistrarVerificacaoAceite({
      id: "c1",
      status,
      contagemAtual: 0,
    });
    assert.equal(resp.ok, false, `${status} não é elegível`);
    assert.equal(resp.code, "STATUS_NAO_ELEGIVEL");
  }
});

test("REGISTRAR_VERIFICACAO_ACEITE: mensagem de status não elegível cita os 4 status realmente aceitos (bug real corrigido — antes omitia 'Não aceitou')", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Conectado",
    contagemAtual: 0,
  });
  assert.equal(resp.ok, false);
  for (const statusEsperado of [
    "Convite enviado",
    "Não aceitou",
    "Em agendamento",
    "Apresentação enviada",
  ]) {
    assert.ok(
      resp.message.includes(statusEsperado),
      `mensagem deveria citar "${statusEsperado}": ${resp.message}`,
    );
  }
});

// ---------------------------------------------------------------------------
// ATÔMICO desde 2026-08-25 (fechamento definitivo do histórico operacional):
// handleRegistrarVerificacaoAceite delega inteiramente à RPC
// crm_registrar_verificacao_aceite_contato (migration 20260825200000,
// homologada contra o banco real) via
// POST rest/v1/rpc/crm_registrar_verificacao_aceite_contato. O patch em si
// (nova contagem, se exige nova data) continua decidido em JS puro
// (registrarVerificacaoAceiteExt) — a RPC só executa atomicamente.
// ---------------------------------------------------------------------------

test("REGISTRAR_VERIFICACAO_ACEITE: contagem atual vai como parâmetro da RPC (trava contra clique duplo)", async () => {
  const sandbox = carregarSandbox();
  let urlUsada = "";
  let corpo = null;
  sandbox.fetch = async (url, opts) => {
    urlUsada = String(url);
    corpo = JSON.parse(opts.body);
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, contato: { id: "c1", verificacoes_convite: 1 } }),
    };
  };
  const resp = await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Convite enviado",
    contagemAtual: 0,
  });
  assert.equal(resp.ok, true);
  assert.match(urlUsada, /rpc\/crm_registrar_verificacao_aceite_contato/);
  assert.equal(corpo.p_contagem_atual, 0, "sem esta trava, dois cliques contam duas vezes");
  assert.equal(corpo.p_nova_contagem, 1);
  assert.equal(corpo.p_atualizar_proximo_followup, true, "a 1ª verificação reagenda");
});

test("REGISTRAR_VERIFICACAO_ACEITE: a última verificação (família convite, teto 2 desde 2026-08-14) não reagenda", async () => {
  const sandbox = carregarSandbox();
  let corpo = null;
  sandbox.fetch = async (url, opts) => {
    corpo = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ ok: true, contato: { id: "c1" } }) };
  };
  await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Não aceitou",
    contagemAtual: 1,
  });
  assert.equal(corpo.p_nova_contagem, 2);
  // Corrigido em 2026-08-26: a última verificação ZERA o follow-up de
  // propósito (nunca deixa a data antiga residual na coluna) — p_atualizar_
  // proximo_followup precisa ser true (a chave "proximo_followup" existe no
  // patch com valor null; ausência de chave é diferente de "zerar").
  assert.equal(corpo.p_atualizar_proximo_followup, true);
  assert.equal(corpo.p_novo_proximo_followup, null);
});

test("REGISTRAR_VERIFICACAO_ACEITE: 1ª verificação (família convite) reagenda +7 dias — NUNCA +2 de novo", async () => {
  const sandbox = carregarSandbox();
  let corpo = null;
  sandbox.fetch = async (url, opts) => {
    corpo = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ ok: true, contato: { id: "c1" } }) };
  };
  await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Convite enviado",
    contagemAtual: 0,
  });
  assert.equal(corpo.p_nova_contagem, 1);
  assert.equal(corpo.p_novo_proximo_followup, sandbox.somarDias(sandbox.hojeISO(), 7));
});

test("REGISTRAR_VERIFICACAO_ACEITE: RPC recebe contato/empresa/responsável/próximo prazo/resultado corretos", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: opts.method, corpo: JSON.parse(opts.body) });
    return {
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        contato: { id: "c1", empresa_id: "e1", responsavel_id: "r1" },
      }),
    };
  };
  await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Convite enviado",
    contagemAtual: 0,
    empresaId: "e1",
    responsavelId: "r1",
  });
  assert.equal(chamadas.length, 1, "tudo numa única chamada de RPC");
  const chamada = chamadas[0];
  assert.equal(chamada.method, "POST");
  assert.match(chamada.url, /rpc\/crm_registrar_verificacao_aceite_contato/);
  assert.equal(chamada.corpo.p_contato_id, "c1");
  assert.equal(chamada.corpo.p_empresa_id, "e1");
  assert.equal(chamada.corpo.p_responsavel_id, "r1");
  assert.equal(chamada.corpo.p_novo_proximo_followup, sandbox.somarDias(sandbox.hojeISO(), 7));
  assert.match(chamada.corpo.p_resultado, /verificação 1 de 2/);
  assert.equal(
    chamada.corpo.p_prazo_anterior,
    null,
    "sem proximoFollowupAtual informado, nunca inventa prazo anterior",
  );
});

test("REGISTRAR_VERIFICACAO_ACEITE: proximoFollowupAtual informado vira p_prazo_anterior da RPC (prazo capturado no momento da ação)", async () => {
  const sandbox = carregarSandbox();
  const chamadas = [];
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ corpo: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, contato: { id: "c1" } }) };
  };
  await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Convite enviado",
    contagemAtual: 0,
    proximoFollowupAtual: "2026-08-15",
  });
  assert.equal(chamadas[0].corpo.p_prazo_anterior, "2026-08-15");
});

test("REGISTRAR_VERIFICACAO_ACEITE: a última verificação (família agendamento, teto 2) não reagenda — inalterado", async () => {
  const sandbox = carregarSandbox();
  let corpo = null;
  sandbox.fetch = async (url, opts) => {
    corpo = JSON.parse(opts.body);
    return { ok: true, status: 200, json: async () => ({ ok: true, contato: { id: "c1" } }) };
  };
  await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Em agendamento",
    contagemAtual: 1,
  });
  assert.equal(corpo.p_nova_contagem, 2);
  // Corrigido em 2026-08-26 (mesma correção da família convite acima): a
  // última verificação ZERA o follow-up de propósito — p_atualizar_
  // proximo_followup precisa ser true, com p_novo_proximo_followup null.
  assert.equal(corpo.p_atualizar_proximo_followup, true);
  assert.equal(corpo.p_novo_proximo_followup, null);
});

test("REGISTRAR_VERIFICACAO_ACEITE: CAS falha na RPC (erro CONCORRENCIA) vira erro de concorrência, nunca sucesso", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 400,
    json: async () => ({
      code: "P0001",
      message: "CONCORRENCIA: contato c1 já foi atualizado por outra ação",
    }),
  });
  const resp = await sandbox.handleRegistrarVerificacaoAceite({
    id: "c1",
    status: "Convite enviado",
    contagemAtual: 0,
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "CONCORRENCIA");
});

// ---------------------------------------------------------------------------
// Modelos de mensagem personalizados (Seção 4 do pedido, nova tarefa) — CRUD
// mínimo sobre `modelos_mensagem` (MESMA tabela de `/modelos` no CRM web,
// nenhuma segunda fonte de verdade). Overrides são identificados por um
// `tipo` RESERVADO ("conexao_padrao"/"primeiro_contato"/"convite_reuniao") +
// a coluna `idioma` já existente — nenhuma migration.
// ---------------------------------------------------------------------------

test("GET_MODELOS_MENSAGEM_OVERRIDES: consulta só os 3 tipos reservados, devolve o que existir", async () => {
  const urls = [];
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url) => {
    urls.push(String(url));
    return {
      ok: true,
      status: 200,
      json: async () => [
        {
          id: "m1",
          tipo: "conexao_padrao",
          idioma: "Português",
          texto: "Olá {NOME}, personalizado!",
        },
      ],
    };
  };
  const resp = await sandbox.handleGetModelosMensagemOverrides();
  assert.equal(resp.ok, true);
  assert.equal(resp.modelos.length, 1);
  assert.equal(resp.modelos[0].tipo, "conexao_padrao");
  assert.match(urls[0], /tipo=in\.\(conexao_padrao,primeiro_contato,convite_reuniao\)/);
});

test("SAVE_MODELO_MENSAGEM_OVERRIDE: tipo desconhecido é rejeitado sem tocar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria chamar a rede para um tipo inválido");
  };
  const resp = await sandbox.handleSaveModeloMensagemOverride({
    tipo: "tipo_inventado",
    idioma: "Português",
    texto: "x",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("SAVE_MODELO_MENSAGEM_OVERRIDE: idioma desconhecido é rejeitado sem tocar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria chamar a rede para um idioma inválido");
  };
  const resp = await sandbox.handleSaveModeloMensagemOverride({
    tipo: "conexao_padrao",
    idioma: "Alemão",
    texto: "x",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("SAVE_MODELO_MENSAGEM_OVERRIDE: texto vazio (ou só espaço) é rejeitado — nunca salva um botão que copiaria string vazia", async () => {
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleSaveModeloMensagemOverride({
    tipo: "conexao_padrao",
    idioma: "Português",
    texto: "   ",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("SAVE_MODELO_MENSAGEM_OVERRIDE: (tipo,idioma) SEM linha existente -> INSERT com nome amigável, canal LinkedIn", async () => {
  const chamadas = [];
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url, opts) => {
    chamadas.push({
      url: String(url),
      method: (opts && opts.method) || "GET",
      body: opts && opts.body ? JSON.parse(opts.body) : null,
    });
    if ((opts && opts.method) === "POST") {
      return {
        ok: true,
        status: 201,
        json: async () => [{ id: "novo-id", ...JSON.parse(opts.body) }],
      };
    }
    return { ok: true, status: 200, json: async () => [] }; // consulta "já existe?" -> não existe
  };
  const resp = await sandbox.handleSaveModeloMensagemOverride({
    tipo: "convite_reuniao",
    idioma: "Espanhol",
    texto: "Hola {NOME}, ¿tienes tiempo para una reunión?",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.id, "novo-id");
  const insert = chamadas.find((c) => c.method === "POST");
  assert.ok(insert, "precisa ter feito um INSERT");
  assert.equal(insert.body.tipo, "convite_reuniao");
  assert.equal(insert.body.idioma, "Espanhol");
  assert.equal(insert.body.canal, "LinkedIn");
  assert.equal(insert.body.texto, "Hola {NOME}, ¿tienes tiempo para una reunión?");
  assert.match(insert.body.nome, /Convite de reunião/);
});

test("SAVE_MODELO_MENSAGEM_OVERRIDE: (tipo,idioma) COM linha já existente -> PATCH por id, nunca cria uma 2ª linha", async () => {
  const chamadas = [];
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url, opts) => {
    const method = (opts && opts.method) || "GET";
    chamadas.push({ url: String(url), method });
    if (method === "GET")
      return { ok: true, status: 200, json: async () => [{ id: "existente-id" }] };
    assert.equal(
      method,
      "PATCH",
      "com linha já existente, precisa ser PATCH, nunca POST (evitaria duplicar)",
    );
    return {
      ok: true,
      status: 200,
      json: async () => [{ id: "existente-id", texto: JSON.parse(opts.body).texto }],
    };
  };
  const resp = await sandbox.handleSaveModeloMensagemOverride({
    tipo: "conexao_padrao",
    idioma: "Português",
    texto: "Novo texto editado",
  });
  assert.equal(resp.ok, true);
  assert.equal(resp.id, "existente-id");
  assert.ok(chamadas.some((c) => c.method === "PATCH" && c.url.includes("id=eq.existente-id")));
  assert.ok(
    !chamadas.some((c) => c.method === "POST"),
    "nunca um INSERT quando já existe linha para o par",
  );
});

test("RESTORE_MODELO_MENSAGEM_PADRAO: apaga a linha do override — DELETE filtrado por tipo+idioma", async () => {
  const chamadas = [];
  const sandbox = carregarSandbox();
  sandbox.fetch = async (url, opts) => {
    chamadas.push({ url: String(url), method: (opts && opts.method) || "GET" });
    return { ok: true, status: 200, json: async () => [] };
  };
  const resp = await sandbox.handleRestoreModeloMensagemPadrao({
    tipo: "primeiro_contato",
    idioma: "Inglês",
  });
  assert.equal(resp.ok, true);
  const del = chamadas.find((c) => c.method === "DELETE");
  assert.ok(del, "precisa ter feito um DELETE");
  assert.match(del.url, /tipo=eq\.primeiro_contato/);
  assert.match(del.url, /idioma=eq\.Ingl%C3%AAs/);
});

test("RESTORE_MODELO_MENSAGEM_PADRAO: tipo/idioma inválidos são rejeitados sem tocar a rede", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("não deveria chamar a rede");
  };
  const resp = await sandbox.handleRestoreModeloMensagemPadrao({
    tipo: "invalido",
    idioma: "Português",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
});

test("REGISTRAR_INTERACAO: gravação bloqueada, mas o payload previsto é devolvido", async () => {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => {
    throw new Error("NENHUMA gravação de interação pode sair da extensão hoje");
  };
  assert.equal(sandbox.EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL, false);
  const resp = await sandbox.handleRegistrarInteracao({
    contatoId: "c1",
    tipo: "apresentacao_enviada",
    data: "2026-08-05T12:00:00.000Z",
    responsavelId: "r1",
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "GRAVACAO_DESABILITADA");
  // O contrato existe e está correto — só não é executado.
  assert.equal(resp.payloadPrevisto.tipo, "apresentacao_enviada");
  assert.equal(resp.payloadPrevisto.responsavel_id, "r1");
  assert.equal(resp.payloadPrevisto.canal, null, "canal nunca é inferido");
  assert.ok(resp.chaveIdempotencia.includes("2026-08-05"));
});

test("REGISTRAR_INTERACAO: sem responsável é recusado ANTES do bloqueio", async () => {
  // A recusa por responsável precisa continuar valendo quando a gravação for
  // liberada — por isso é verificada primeiro, e com código próprio.
  const sandbox = carregarSandbox();
  const resp = await sandbox.handleRegistrarInteracao({
    contatoId: "c1",
    tipo: "apresentacao_enviada",
    data: "2026-08-05T12:00:00.000Z",
    responsavelId: null,
  });
  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
  assert.equal(resp.campo, "responsavel");
});

test("CONTATOS_SELECT traz senioridade, fonte e as colunas de verificação", () => {
  const { CONTATOS_SELECT } = carregarSandbox();
  for (const coluna of ["senioridade", "fonte", "verificacoes_convite", "verificacao_convite_em"]) {
    assert.ok(CONTATOS_SELECT.includes(coluna), `${coluna} precisa vir no SELECT`);
  }
});

// ---------------------------------------------------------------------------
// 401 NEM SEMPRE E SESSAO INVALIDA — regressao encontrada na validacao em
// Chrome real (2026-08-06).
//
// A versao anterior apagava a sessao em QUALQUER 401. Efeito reproduzido ao
// vivo: uma chamada ao root do PostgREST respondeu
// {"message":"Secret API key required"} e, a partir dali, TODAS as consultas
// viraram AUTH_REQUIRED — o operador era deslogado no meio do trabalho por um
// erro que nao tinha relacao com o login dele.
//
// Os corpos abaixo sao os REAIS do Supabase deste projeto, capturados durante
// a validacao — nao inventados.
// ---------------------------------------------------------------------------

/** Sandbox com sessao valida e uma resposta 401 controlada. */
function sandbox401(corpo401) {
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => corpo401,
    text: async () => JSON.stringify(corpo401),
  });
  return sandbox;
}

test("401 por JWT invalido: limpa a sessao e pede login de novo", async () => {
  const sandbox = sandbox401({
    code: "PGRST301",
    details: null,
    hint: null,
    message: "JWT cryptographic operation failed",
  });
  let limpou = false;
  sandbox.chrome.storage.local.remove = async () => {
    limpou = true;
  };
  const r = await sandbox.supabaseRequest("contatos?select=id");
  assert.equal(r.ok, false);
  assert.equal(r.code, "AUTH_REQUIRED", "JWT invalido precisa mandar refazer login");
});

test("401 por OUTRO motivo NAO desloga o operador", async () => {
  // Corpo real capturado no Supabase deste projeto.
  const sandbox = sandbox401({
    message: "Secret API key required",
    hint: "Only secret API keys can be used for this endpoint.",
  });
  const r = await sandbox.supabaseRequest("");
  assert.equal(r.ok, false);
  assert.equal(
    r.code,
    "SUPABASE_UNAUTHORIZED",
    "401 que nao e de JWT nao pode virar AUTH_REQUIRED",
  );
  assert.match(r.message, /Secret API key required/);
});

test("401 sem corpo JSON nao desloga por precaucao", async () => {
  // Sem evidencia de problema de JWT, o conservador e PRESERVAR a sessao:
  // deslogar por engano custa o trabalho em andamento; nao deslogar apenas
  // mostra um erro de permissao que o operador consegue interpretar.
  const sandbox = carregarSandbox();
  sandbox.fetch = async () => ({
    ok: false,
    status: 401,
    json: async () => {
      throw new Error("corpo nao e JSON");
    },
    text: async () => "<html>erro</html>",
  });
  const r = await sandbox.supabaseRequest("contatos?select=id");
  assert.equal(r.code, "SUPABASE_UNAUTHORIZED");
});

test("qualquer code da familia PGRST3xx conta como problema de sessao", async () => {
  for (const code of ["PGRST300", "PGRST301", "PGRST302", "PGRST303"]) {
    const sandbox = sandbox401({ code, message: "erro de autenticacao" });
    const r = await sandbox.supabaseRequest("contatos?select=id");
    assert.equal(r.code, "AUTH_REQUIRED", `${code} deveria ser tratado como sessao invalida`);
  }
});

test("mensagem que cita JWT conta como problema de sessao mesmo sem code", async () => {
  const sandbox = sandbox401({ message: "JWT expired" });
  const r = await sandbox.supabaseRequest("contatos?select=id");
  assert.equal(r.code, "AUTH_REQUIRED");
});

test("o painel ja trata SUPABASE_UNAUTHORIZED como erro de permissao", () => {
  // Sem isto, o codigo novo cairia no ramo generico e mostraria uma mensagem
  // pior que a anterior.
  const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");
  assert.match(contentSource, /CODES_PERMISSAO = new Set\(\[\s*\n\s*"SUPABASE_UNAUTHORIZED"/);
});

// ---------------------------------------------------------------------------
// AUSÊNCIA DE VERIFICAÇÃO AUTOMÁTICA DE ACEITE (decisão de produto, 2026-09-08)
//
// Substitui a antiga seção de handleSyncRelationshipObservation. O ponto não é
// mais "a observação de DOM decide certo", é "NENHUM caminho automático do
// service worker consegue registrar verificação de aceite ou transicionar
// status". Aceite/não-aceite passou a ser exclusivamente ação explícita do
// usuário no painel (UPDATE_CONTACT_STATUS / REGISTRAR_VERIFICACAO_ACEITE).
// ---------------------------------------------------------------------------

const ESCRITAS_DE_ACEITE = ["REGISTRAR_VERIFICACAO_ACEITE", "UPDATE_CONTACT_STATUS"];

test("dispatcher: SYNC_RELATIONSHIP_OBSERVATION deixou de existir — resposta é INVALID_PAYLOAD e nenhuma chamada de rede acontece", async () => {
  const sandbox = carregarSandbox();
  let chamadasDeRede = 0;
  sandbox.fetch = async () => {
    chamadasDeRede++;
    return { ok: true, status: 200, json: async () => [] };
  };

  const resp = await sandbox.handleMessage({
    type: "SYNC_RELATIONSHIP_OBSERVATION",
    id: "c1",
    statusAtual: "Convite enviado",
    observado: "CONNECTED",
    verificacoesConvite: 0,
    proximoFollowup: null,
  });

  assert.equal(resp.ok, false);
  assert.equal(resp.code, "INVALID_PAYLOAD");
  assert.match(resp.message, /desconhecido/i);
  assert.equal(chamadasDeRede, 0, "um tipo desconhecido nunca pode tocar a rede");
});

test("background.js: nenhum símbolo do pipeline automático de relacionamento sobrou no fonte", () => {
  for (const simbolo of [
    "handleSyncRelationshipObservation",
    "handleTransicaoRelacionamento",
    "relRegistrarResultado",
    "relAtualizarBadge",
    "verificacaoAceiteDevidaExt",
    "transicaoRelacionamentoValidaExt",
    "REL_ORIGEM_VALIDA",
    "REL_LOTE_INATIVIDADE_MS",
  ]) {
    // Comentários explicando a remoção são permitidos; código, não.
    const linhasComSimbolo = backgroundSource
      .split("\n")
      .filter((linha) => linha.includes(simbolo))
      .filter((linha) => !linha.trim().startsWith("//") && !linha.trim().startsWith("*"));
    assert.deepEqual(
      linhasComSimbolo,
      [],
      `${simbolo} deveria existir no máximo em comentário, nunca em código`,
    );
  }
});

test("handleRegistrarVerificacaoAceite tem UM único ponto de entrada no background: o case REGISTRAR_VERIFICACAO_ACEITE", () => {
  const chamadas = backgroundSource
    .split("\n")
    .map((linha, i) => ({ linha: linha.trim(), n: i + 1 }))
    .filter(({ linha }) => /\bhandleRegistrarVerificacaoAceite\s*\(/.test(linha))
    .filter(({ linha }) => !linha.startsWith("//") && !linha.startsWith("*"))
    // A própria declaração da função não é um ponto de entrada.
    .filter(({ linha }) => !linha.startsWith("async function"));

  assert.equal(
    chamadas.length,
    1,
    `só o dispatcher pode chamar handleRegistrarVerificacaoAceite; encontrado em: ${chamadas
      .map((c) => `linha ${c.n}: ${c.linha}`)
      .join(" | ")}`,
  );
  assert.match(chamadas[0].linha, /^return handleRegistrarVerificacaoAceite\(msg\);$/);

  // E o case imediatamente acima dessa chamada é o do gatilho manual.
  const linhas = backgroundSource.split("\n");
  assert.match(linhas[chamadas[0].n - 2].trim(), /^case "REGISTRAR_VERIFICACAO_ACEITE":$/);
});

test("nenhuma escrita de aceite é alcançável por timer no background (setInterval/setTimeout nunca as chamam)", () => {
  // Varredura textual do corpo de cada setInterval/setTimeout do arquivo: se
  // algum dia um agendador voltar a chamar transição/verificação, este teste
  // quebra antes de chegar ao usuário.
  const regexTimer = /\b(setInterval|setTimeout)\s*\(/g;
  let m;
  let encontrados = 0;
  while ((m = regexTimer.exec(backgroundSource))) {
    encontrados++;
    const corpo = backgroundSource.slice(m.index, m.index + 1200);
    for (const proibido of [
      "handleRegistrarVerificacaoAceite",
      "crm_registrar_verificacao_aceite_contato",
      "crm_transicao_status_contato",
    ]) {
      assert.ok(
        !corpo.includes(proibido),
        `timer em ${m[1]} (offset ${m.index}) não pode alcançar ${proibido}`,
      );
    }
  }
  assert.ok(encontrados > 0, "o arquivo deveria ter ao menos um timer (sanidade da varredura)");
});

test("ciclo de vida de abas (onUpdated 'complete') em um perfil real: garante o content script, mas NUNCA escreve no CRM", async () => {
  let listenerOnUpdated = null;
  const sandbox = carregarSandbox({
    onTabsUpdated: (fn) => {
      listenerOnUpdated = fn;
    },
  });
  const mensagensEnviadas = [];
  let chamadasDeRede = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, msg, cb) => {
    mensagensEnviadas.push(msg);
    // Responde ao PING como um content script já ativo faria.
    if (cb) cb(msg && msg.type === "EC_CRM_PING" ? { ok: true, widgetMounted: true } : undefined);
  };
  sandbox.fetch = async () => {
    chamadasDeRede++;
    return { ok: true, status: 200, json: async () => [] };
  };

  await listenerOnUpdated(
    7,
    { status: "complete" },
    { id: 7, url: "https://www.linkedin.com/in/joao-silva/" },
  );

  assert.equal(chamadasDeRede, 0, "abrir/recarregar um perfil nunca pode falar com o Supabase");
  assert.deepEqual(
    mensagensEnviadas.map((m) => m.type),
    ["EC_CRM_PING"],
    "o único efeito de onUpdated é confirmar o content script",
  );
});

test("ciclo de vida de abas (onActivated — voltar para a aba do perfil) NUNCA escreve no CRM", async () => {
  let listenerOnActivated = null;
  const sandbox = carregarSandbox({
    onTabsActivated: (fn) => {
      listenerOnActivated = fn;
    },
  });
  sandbox.chrome.tabs.get = async () => ({
    id: 7,
    url: "https://www.linkedin.com/in/joao-silva/",
  });
  const mensagensEnviadas = [];
  let chamadasDeRede = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, msg, cb) => {
    mensagensEnviadas.push(msg);
    if (cb) cb({ ok: true, widgetMounted: true });
  };
  sandbox.fetch = async () => {
    chamadasDeRede++;
    return { ok: true, status: 200, json: async () => [] };
  };

  await listenerOnActivated({ tabId: 7 });

  assert.equal(chamadasDeRede, 0);
  assert.deepEqual(
    mensagensEnviadas.filter((m) => ESCRITAS_DE_ACEITE.includes(m.type)),
    [],
  );
});

test("clique no ícone da extensão sobre um perfil: só pede abertura do painel, nunca registra aceite", async () => {
  let listenerRegistrado = null;
  const sandbox = carregarSandbox({
    onActionClicked: (fn) => {
      listenerRegistrado = fn;
    },
  });
  const mensagensEnviadas = [];
  let chamadasDeRede = 0;
  sandbox.chrome.tabs.sendMessage = (_tabId, msg, cb) => {
    mensagensEnviadas.push(msg);
    if (cb) cb({ ok: true, widgetMounted: true });
  };
  sandbox.fetch = async () => {
    chamadasDeRede++;
    return { ok: true, status: 200, json: async () => [] };
  };

  await listenerRegistrado({ id: 7, url: "https://www.linkedin.com/in/joao-silva/" });

  assert.equal(chamadasDeRede, 0);
  assert.deepEqual(
    mensagensEnviadas.map((m) => m.type),
    ["EC_CRM_PING", "EC_CRM_OPEN_PANEL"],
  );
});

test("protocolo content -> background: todo tipo de mensagem que o painel envia tem case no dispatcher", () => {
  const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");
  // Tipos que o content script envia via enviarMensagem({ type: "..." }).
  const tiposEnviados = new Set(
    Array.from(contentSource.matchAll(/\btype:\s*"([A-Z_]+)"/g)).map((m) => m[1]),
  );
  // Mensagens que vão na direção contrária (background -> content) não passam
  // pelo dispatcher e por isso não entram nesta conferência.
  for (const recebida of ["EC_CRM_PING", "EC_CRM_OPEN_PANEL", "LISTAS_ATUALIZADAS"]) {
    tiposEnviados.delete(recebida);
  }
  const casesDoDispatcher = new Set(
    Array.from(backgroundSource.matchAll(/case "([A-Z_]+)":/g)).map((m) => m[1]),
  );

  const semHandler = [...tiposEnviados].filter((t) => !casesDoDispatcher.has(t)).sort();
  assert.deepEqual(semHandler, [], `tipos enviados pelo painel sem handler: ${semHandler}`);

  assert.ok(
    !casesDoDispatcher.has("SYNC_RELATIONSHIP_OBSERVATION"),
    "o dispatcher não pode voltar a aceitar a observação automática",
  );
  assert.ok(
    !tiposEnviados.has("SYNC_RELATIONSHIP_OBSERVATION"),
    "o painel não pode voltar a enviar a observação automática",
  );
});
