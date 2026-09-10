// ---------------------------------------------------------------------------
// Garante que a CADÊNCIA da extensão nunca fique defasada em relação à fonte
// única real do CRM (src/lib/crm/atividades.ts) — mesmo padrão de
// statusSync.test.ts e areaSync.test.ts.
//
// Por que passou a ser gerada: os prazos estavam escritos à mão nos dois lados
// e já tinham divergido. "Não aceitou" fazia parte da cadência do CRM (+7 dias)
// e faltava na da extensão. Mudar o status por lá não agendava follow-up
// nenhum — e, quando o status anterior estava na cadência, o campo ainda era
// LIMPO. O contato sumia de Atividades sem ninguém perceber; pela mesma
// mudança feita no CRM, ele reaparecia em 7 dias.
//
// Dois níveis de verificação:
//   1. o bloco gerado no arquivo é EXATAMENTE o que a fonte produziria agora;
//   2. as FUNÇÕES da extensão, executadas num sandbox `vm`, devolvem o mesmo
//      que as do CRM para todo status oficial — o bloco pode estar em dia e
//      alguém ter mexido na função que o lê.
//
// Rodar: npx tsx --test src/lib/crm/cadenciaSync.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";
import {
  lerFonteDeCadencia,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
  gerarJson,
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/cadenciaSync";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";
import { formatarComoArtefato } from "../../../scripts/escreverFormatado";
import {
  calcularProximoFollowupPorStatus,
  aplicarRegraFollowupPorStatus,
  getRotuloReagendarCadencia,
  STATUS_COM_CADENCIA_AUTOMATICA,
  hojeISO,
} from "./atividades";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const CAMINHO_UTILS = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const fonteUtils = readFileSync(CAMINHO_UTILS, "utf8");

/** Data-base fixa: o teste nunca pode depender de que dia é hoje. */
const BASE = "2026-08-05";

function carregarSandbox() {
  const sandbox: Record<string, unknown> = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(fonteUtils, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(
    "this.calcularProximoFollowupPorStatus = calcularProximoFollowupPorStatus;" +
      "this.aplicarRegraFollowupPorStatus = aplicarRegraFollowupPorStatus;" +
      "this.getRotuloReagendarCadencia = getRotuloReagendarCadencia;" +
      "this.STATUS_COM_CADENCIA_AUTOMATICA = STATUS_COM_CADENCIA_AUTOMATICA;",
    sandbox,
  );
  return sandbox as {
    calcularProximoFollowupPorStatus: (s: string, base?: string) => string | null;
    aplicarRegraFollowupPorStatus: (
      anterior: string | null,
      novo: string,
      base?: string,
    ) => string | null | undefined;
    getRotuloReagendarCadencia: (s: string) => string | null;
    STATUS_COM_CADENCIA_AUTOMATICA: string[];
  };
}

const ext = carregarSandbox();

// ---------------------------------------------------------------------------
// 1. O bloco gerado está em dia
// ---------------------------------------------------------------------------

// Comparação contra o ARTEFATO FINAL, não contra a saída crua do gerador
// (auditoria técnica, 2026-09-10): desde que `sync:extension-*` grava já
// formatado pelo Prettier (`escreverFormatado`, corrige o ping-pong
// gerador↔formatador que mantinha `npm run lint` vermelho), o texto no disco é
// a saída do gerador DEPOIS do Prettier. Comparar o arquivo inteiro com o
// mesmo pipeline do sync é mais forte que comparar só o bloco: pega bloco
// defasado E edição manual dentro dele, sem depender de estilo.
test("linkedin-utils.js é exatamente o que `npm run sync:extension-cadencia` produziria agora", async () => {
  const inicio = fonteUtils.indexOf(MARCADOR_INICIO);
  const fim = fonteUtils.indexOf(MARCADOR_FIM);
  assert.ok(inicio !== -1 && fim !== -1, "marcadores CADENCIA_CONTATO:GENERATED não encontrados");
  const esperado = await formatarComoArtefato(
    CAMINHO_UTILS,
    substituirBlocoGerado(fonteUtils, gerarBlocoLinkedinUtils(lerFonteDeCadencia())),
  );
  assert.equal(fonteUtils, esperado, "bloco defasado — rode: npm run sync:extension-cadencia");
});

test("shared/cadencia-contato.json está em dia", async () => {
  const json = readFileSync(path.join(raiz, "shared", "cadencia-contato.json"), "utf8");
  assert.equal(json, gerarJson(lerFonteDeCadencia()), "rode: npm run sync:extension-cadencia");
});

test("a lista de status com cadência é a mesma dos dois lados", () => {
  assert.deepEqual([...ext.STATUS_COM_CADENCIA_AUTOMATICA], [...STATUS_COM_CADENCIA_AUTOMATICA]);
});

test('"Não aceitou" está na cadência — foi exatamente o que faltava na extensão', () => {
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("Não aceitou"));
  assert.ok(ext.STATUS_COM_CADENCIA_AUTOMATICA.includes("Não aceitou"));
  assert.equal(ext.calcularProximoFollowupPorStatus("Não aceitou", BASE), "2026-08-12");
});

// ---------------------------------------------------------------------------
// 2. As funções concordam sobre TODO status oficial
// ---------------------------------------------------------------------------

test("calcularProximoFollowupPorStatus concorda em todo status oficial", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(
      ext.calcularProximoFollowupPorStatus(status, BASE),
      calcularProximoFollowupPorStatus(status, BASE),
      `prazo divergente para "${status}"`,
    );
  }
});

test("getRotuloReagendarCadencia concorda em todo status oficial", () => {
  for (const status of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(
      ext.getRotuloReagendarCadencia(status),
      getRotuloReagendarCadencia(status),
      `rótulo divergente para "${status}"`,
    );
  }
});

/**
 * O CRM devolve um PATCH (`{status, proximo_followup?}`) e a extensão devolve
 * só a decisão sobre o campo. A comparação precisa alinhar as duas formas —
 * e distinguir os três resultados: uma data, `null` (limpar) e `undefined`
 * (não mexer). Confundir `null` com `undefined` apaga uma data que o usuário
 * definiu à mão.
 */
function decisaoDoCrm(anterior: string | null, novo: string): string | null | undefined {
  const patch = aplicarRegraFollowupPorStatus({ status: anterior ?? undefined }, novo);
  return "proximo_followup" in patch ? patch.proximo_followup : undefined;
}

test("aplicarRegraFollowupPorStatus concorda em TODA transição possível", () => {
  // N x N transições, N = STATUS_ABORDAGEM_OFICIAIS.length (15 desde a fusão de
  // "1º/2º MENSAGEM ENVIADA" em "Abordado"). `hojeISO()` dos dois lados: o CRM
  // calcula sempre a partir de hoje (não aceita data-base), então é essa a base
  // comparável.
  const hoje = hojeISO();
  for (const anterior of STATUS_ABORDAGEM_OFICIAIS) {
    for (const novo of STATUS_ABORDAGEM_OFICIAIS) {
      assert.equal(
        ext.aplicarRegraFollowupPorStatus(anterior, novo, hoje),
        decisaoDoCrm(anterior, novo),
        `divergência na transição "${anterior}" -> "${novo}"`,
      );
    }
  }
});

test("sem status anterior, a decisão também concorda", () => {
  const hoje = hojeISO();
  for (const novo of STATUS_ABORDAGEM_OFICIAIS) {
    assert.equal(
      ext.aplicarRegraFollowupPorStatus(null, novo, hoje),
      decisaoDoCrm(null, novo),
      `divergência ao entrar em "${novo}" sem status anterior`,
    );
  }
});

test("status desconhecido não inventa prazo em nenhum dos dois", () => {
  assert.equal(ext.calcularProximoFollowupPorStatus("Status Inventado", BASE), null);
  assert.equal(calcularProximoFollowupPorStatus("Status Inventado", BASE), null);
  assert.equal(ext.getRotuloReagendarCadencia("Status Inventado"), null);
});
