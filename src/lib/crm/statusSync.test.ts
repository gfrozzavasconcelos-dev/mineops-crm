// ---------------------------------------------------------------------------
// Garante que "LinkedIn Profile Extension/linkedin-utils.js" NUNCA fique
// defasado em relação à fonte única real de status/prioridade
// (situacao.ts/constants.ts) — se alguém editar um lado sem rodar
// `npm run sync:extension-status`, este teste falha alto em vez de deixar a
// extensão silenciosamente com uma régua de status diferente do CRM.
//
// Rodar: npx tsx --test src/lib/crm/statusSync.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  lerFonteDeStatus,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
  gerarJson,
  MARCADOR_INICIO,
  MARCADOR_FIM,
} from "../../../scripts/statusSync";
import { STATUS_CONTATO, PRIORIDADE_CONTATO } from "./constants";
import { STATUS_ABORDAGEM_OFICIAIS } from "./situacao";
import { formatarComoArtefato } from "../../../scripts/escreverFormatado";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(__dirname, "../../..");
const caminhoLinkedinUtils = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");
const linkedinUtilsSource = readFileSync(
  path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js"),
  "utf8",
);

function extrairBlocoAtual(conteudo: string): string {
  const inicio = conteudo.indexOf(MARCADOR_INICIO);
  const fim = conteudo.indexOf(MARCADOR_FIM);
  assert.ok(
    inicio !== -1 && fim !== -1,
    "marcadores STATUS_CONTATO:GENERATED não encontrados em linkedin-utils.js",
  );
  return conteudo.slice(inicio, fim + MARCADOR_FIM.length);
}

// Comparação contra o ARTEFATO FINAL, não contra a saída crua do gerador
// (auditoria técnica, 2026-09-10): desde que `sync:extension-*` passou a gravar
// já formatado pelo Prettier (`escreverFormatado`, corrige o ping-pong
// gerador↔formatador que mantinha `npm run lint` vermelho), o texto no disco é a
// saída do gerador DEPOIS do Prettier. Comparar com a saída crua passaria a
// falhar só por formatação. Comparar contra o mesmo pipeline do sync é mais
// forte que a versão anterior: pega artefato defasado E edição manual, sem
// depender de estilo.
test("linkedin-utils.js: o bloco gerado é EXATAMENTE o que a fonte real (situacao.ts/constants.ts) produziria agora — nunca fica defasado", async () => {
  const fonte = lerFonteDeStatus();
  extrairBlocoAtual(linkedinUtilsSource); // valida que os marcadores existem
  const esperado = await formatarComoArtefato(
    caminhoLinkedinUtils,
    substituirBlocoGerado(linkedinUtilsSource, gerarBlocoLinkedinUtils(fonte)),
  );
  assert.equal(
    linkedinUtilsSource,
    esperado,
    "o bloco gerado em linkedin-utils.js está desatualizado — rode: npm run sync:extension-status",
  );
});

test("shared/status-contato.json existe e é exatamente o que a fonte real produziria agora", async () => {
  const fonte = lerFonteDeStatus();
  const caminhoJson = path.join(raiz, "shared", "status-contato.json");
  const jsonEsperado = await formatarComoArtefato(caminhoJson, gerarJson(fonte));
  const jsonAtual = readFileSync(caminhoJson, "utf8");
  assert.equal(
    jsonAtual,
    jsonEsperado,
    "shared/status-contato.json desatualizado — rode: npm run sync:extension-status",
  );
});

test("STATUS_CONTATO (constants.ts) e STATUS_ABORDAGEM_OFICIAIS (situacao.ts) continuam idênticos — a extensão sincroniza a partir de situacao.ts, então essa é a garantia de que o CRM inteiro usa 1 única régua", () => {
  assert.deepEqual([...STATUS_CONTATO], [...STATUS_ABORDAGEM_OFICIAIS]);
});

test("nenhum status válido do CRM fica ausente da extensão gerada — todos os status oficiais aparecem", () => {
  const fonte = lerFonteDeStatus();
  assert.deepEqual([...fonte.statusOficiais], [...STATUS_ABORDAGEM_OFICIAIS]);
  assert.ok(fonte.statusOficiais.includes("Conectado"), "'Conectado' não pode ficar ausente");
  // "Não aceitou" removido como status oficial (2026-08-07) — não deve aparecer.
  assert.ok(
    !fonte.statusOficiais.includes("Não aceitou"),
    "'Não aceitou' não deveria estar entre os status oficiais",
  );
});

test("nenhum status obsoleto (grafias antigas, ou status descontinuados na remoção de status obsoletos de 2026-08-07) aparece como valor oficial na extensão gerada", () => {
  const fonte = lerFonteDeStatus();
  for (const obsoleto of [
    "Mensagem enviada",
    "Segunda mensagem enviada",
    "Conversa ativa",
    "Sem fit",
    "Sem interesse",
    "Não aceitou",
    "E-mail enviado",
    "Follow-up necessário",
    "Reunião agendada",
    "Reunião realizada",
    "Oportunidade criada",
    "Cliente",
  ]) {
    assert.ok(
      !fonte.statusOficiais.includes(obsoleto),
      `"${obsoleto}" não deveria estar entre os status oficiais`,
    );
  }
});

test("prioridades da extensão geradas batem exatamente com PRIORIDADE_CONTATO (constants.ts)", () => {
  const fonte = lerFonteDeStatus();
  assert.deepEqual([...fonte.prioridadeOficiais], [...PRIORIDADE_CONTATO]);
});
