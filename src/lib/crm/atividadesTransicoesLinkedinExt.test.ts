// ---------------------------------------------------------------------------
// Transições de status disparadas pela LinkedIn Profile Extension: paridade
// com a fonte única real (atividades.ts / situacao.ts).
//
// Este arquivo cobria `transicaoRelacionamentoValidaExt` (linkedin-utils.js),
// um validador de transições que existia SÓ para a detecção automática de
// relacionamento — a extensão decidia sozinha, a partir do DOM do LinkedIn,
// mover um contato para "Convite enviado"/"Conectado". Essa automação foi
// REMOVIDA em 2026-09-08 (decisão de produto: aceite é confirmação manual),
// e com ela o validador.
//
// O risco de paridade que este arquivo protege mudou de lugar, mas continua
// existindo: a extensão NÃO pode voltar a ter uma tabela de transições
// própria (que divergiria silenciosamente de getTransicoesValidasStatus), e
// os destinos que ela oferece ao usuário precisam ser status oficiais do CRM.
// A validação de "esta transição é permitida" é do servidor, numa única RPC.
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const pastaExtensao = path.join(raiz, "LinkedIn Profile Extension");
const fonteUtils = readFileSync(path.join(pastaExtensao, "linkedin-utils.js"), "utf8");
const fonteContent = readFileSync(path.join(pastaExtensao, "content.js"), "utf8");
const fonteBackground = readFileSync(path.join(pastaExtensao, "background.js"), "utf8");

function carregarUtils() {
  const sandbox: Record<string, unknown> = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(fonteUtils, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(
    "this.STATUS_OFICIAIS = STATUS_OFICIAIS;" +
      "this.transicaoRelacionamentoValidaExt = typeof transicaoRelacionamentoValidaExt === 'function' ? transicaoRelacionamentoValidaExt : undefined;",
    sandbox,
  );
  return sandbox as { STATUS_OFICIAIS: string[]; transicaoRelacionamentoValidaExt?: unknown };
}

const utils = carregarUtils();

test("a extensão não tem mais nenhum validador próprio de transição de status (nada para divergir de getTransicoesValidasStatus)", () => {
  assert.equal(
    typeof utils.transicaoRelacionamentoValidaExt,
    "undefined",
    "o validador só existia para a detecção automática removida",
  );
  for (const [arquivo, fonte] of Object.entries({
    "linkedin-utils.js": fonteUtils,
    "content.js": fonteContent,
    "background.js": fonteBackground,
  })) {
    const emCodigo = fonte
      .split("\n")
      .filter((linha) =>
        /transicaoRelacionamentoValida|TRANSICOES_VALIDAS|REL_ORIGEM_VALIDA/.test(linha),
      )
      .filter((linha) => {
        const t = linha.trim();
        return !t.startsWith("//") && !t.startsWith("*") && !t.startsWith("/*");
      });
    assert.deepEqual(emCodigo, [], `${arquivo} não pode ter tabela/validador de transição próprio`);
  }
});

test("toda transição de status da extensão passa pela RPC canônica crm_transicao_status_contato", () => {
  const chamadas = fonteBackground
    .split("\n")
    .map((linha) => linha.trim())
    .filter((linha) => linha.includes("crm_transicao_status_contato"))
    .filter((linha) => !linha.startsWith("//") && !linha.startsWith("*"));

  assert.equal(
    chamadas.length,
    1,
    `deveria existir exatamente UM ponto de transição de status; encontrado: ${chamadas.join(" | ")}`,
  );
  assert.match(chamadas[0], /supabaseRequest\("rpc\/crm_transicao_status_contato"/);
  // Nenhum PATCH direto na coluna status: isso escaparia da validação e do
  // histórico que a RPC escreve na mesma transação.
  assert.ok(
    !/"contatos\?[^"]*"[^\n]*\n[^\n]*method: "PATCH"[^\n]*\n[^\n]*status:/.test(fonteBackground),
    "status nunca pode ser alterado por PATCH direto na tabela",
  );
});

test("os destinos de status oferecidos pelo painel são exatamente os status oficiais do CRM", () => {
  // O painel monta um botão por status de STATUS_OFICIAIS (espelho gerado em
  // linkedin-utils.js) com data-action="status:<destino>"; o clique só
  // repassa esse destino (ver onPanelBodyClick). Nenhum destino é inventado
  // em outro lugar do arquivo.
  assert.deepEqual([...utils.STATUS_OFICIAIS], [...STATUS_ABORDAGEM_OFICIAIS]);

  const destinosLiterais = Array.from(fonteContent.matchAll(/data-action="status:([^"$]+)"/g)).map(
    (m) => m[1],
  );
  for (const destino of destinosLiterais) {
    assert.ok(
      STATUS_ABORDAGEM_OFICIAIS.includes(destino as (typeof STATUS_ABORDAGEM_OFICIAIS)[number]),
      `destino de status "${destino}" não é oficial no CRM`,
    );
  }
});

test("nenhum status é decidido sem clique: 'status:' só é lido de um data-action do próprio painel", () => {
  const leituras = fonteContent
    .split("\n")
    .map((linha, i) => ({ linha: linha.trim(), n: i + 1 }))
    .filter(({ linha }) => linha.includes('"status:"') || linha.includes('startsWith("status:")'))
    .filter(({ linha }) => !linha.startsWith("//"));

  assert.ok(leituras.length > 0, "o painel deveria ler o prefixo status: em algum lugar");
  for (const { linha, n } of leituras) {
    assert.ok(
      /acao/.test(linha),
      `linha ${n} lê "status:" fora da ação de clique (acao): ${linha}`,
    );
  }
});
