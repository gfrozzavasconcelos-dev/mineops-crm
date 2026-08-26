// ---------------------------------------------------------------------------
// PARTE 12 (auditoria Raio-X, 2026-08-26) — proteção estrutural sustentável
// contra uma regressão silenciosa numa chamada de RPC atômica: alguém edita
// um call-site de crm_transicao_tarefa/etapa_oportunidade/status_negocio/
// status_contato e esquece de passar o parâmetro "anterior" pareado com o
// "novo" (ou vice-versa) — o CAS da RPC vira, na prática, uma escrita sem
// proteção de concorrência, sem NENHUM erro de teste/tipo avisando, porque
// esses parâmetros são opcionais na assinatura SQL (default null) de
// propósito, para servir também o caso de patch sem transição de status
// (reagendar tarefa não muda status; ver crm_transicao_tarefa).
//
// Two guardas, nenhuma delas por regex frágil de texto livre:
//
//   1. CONTAGEM FECHADA de call-sites por RPC — scan real do repositório
//      (mesmo helper de codigoObsoleto.test.ts), nunca uma lista escrita à
//      mão que poderia ficar desatualizada. Um call-site novo (ou um
//      removido) muda a contagem e quebra este teste — força revisão
//      deliberada, mesmo padrão já usado em verificacoesAceite.test.ts
//      ("só três lugares escrevem verificacoes_convite, e todos são
//      deliberados").
//
//   2. PAREAMENTO ESTRUTURAL — para cada call-site, faz parsing real do
//      bloco de argumentos (balanceamento de chaves, não um índexOf até a
//      próxima "}" que quebraria com objetos aninhados) e verifica que todo
//      par "anterior"/"novo" aparece INTEIRO ou está INTEIRAMENTE ausente —
//      nunca só metade. Isso é o que captura a classe de regressão real
//      (parâmetro esquecido), independente de qual for o texto exato do
//      call-site.
//
// Rodar: npx tsx --test src/lib/crm/rpcTransicaoCas-integridade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = process.cwd();
const IGNORAR = new Set([
  "node_modules",
  ".git",
  ".output",
  ".wrangler",
  ".local-backups",
  "dist",
  "build",
  "coverage",
]);

function arquivosDeCodigo(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") && e.name !== ".") return [];
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) return IGNORAR.has(e.name) ? [] : arquivosDeCodigo(completo);
    return /\.(tsx?|mjs|cjs|js)$/.test(e.name) ? [completo] : [];
  });
}

const TODOS = arquivosDeCodigo(RAIZ);
const rel = (f: string) => path.relative(RAIZ, f).split(path.sep).join("/");

type CallSite = { arquivo: string; rpc: string; corpo: string };

/**
 * Extrai o bloco de argumentos `{ ... }` de toda chamada
 * `.rpc("nomeDaRpc", { ... })` de um arquivo, via balanceamento real de
 * chaves — não `indexOf` até a próxima "}", que erraria em qualquer valor
 * aninhado (ex.: `(x ? {a} : {b})` dentro do próprio literal de argumentos).
 */
function extrairCallSitesRpc(
  fonte: string,
  arquivo: string,
  nomesRpc: readonly string[],
): CallSite[] {
  const sites: CallSite[] = [];
  for (const rpc of nomesRpc) {
    const marcador = `.rpc("${rpc}", {`;
    let pos = fonte.indexOf(marcador);
    while (pos !== -1) {
      const inicioChave = pos + marcador.length - 1; // aponta pro "{"
      let profundidade = 0;
      let fim = -1;
      for (let i = inicioChave; i < fonte.length; i++) {
        if (fonte[i] === "{") profundidade++;
        else if (fonte[i] === "}") {
          profundidade--;
          if (profundidade === 0) {
            fim = i;
            break;
          }
        }
      }
      assert.notEqual(
        fim,
        -1,
        `chave de "${marcador}" nunca fechou em ${arquivo} — parsing quebrado ou sintaxe inesperada`,
      );
      sites.push({ arquivo, rpc, corpo: fonte.slice(inicioChave, fim + 1) });
      pos = fonte.indexOf(marcador, fim);
    }
  }
  return sites;
}

const NOMES_RPC = [
  "crm_transicao_tarefa",
  "crm_transicao_etapa_oportunidade",
  "crm_transicao_status_negocio",
  "crm_transicao_status_contato",
] as const;

const TODOS_CALL_SITES: CallSite[] = TODOS.flatMap((f) =>
  extrairCallSitesRpc(fs.readFileSync(f, "utf8"), rel(f), NOMES_RPC),
);

test("guarda: a varredura encontra o repositório e pelo menos 1 call-site conhecido (nunca um teste que passa vazio)", () => {
  assert.ok(TODOS.length > 100, `varredura achou só ${TODOS.length} arquivos`);
  assert.ok(TODOS_CALL_SITES.some((c) => c.rpc === "crm_transicao_tarefa"));
});

test("contagem FECHADA de call-sites por RPC — mudar exige atualizar este teste de propósito (nenhum call-site novo passa despercebido)", () => {
  const porRpc = Object.fromEntries(
    NOMES_RPC.map((r) => [r, TODOS_CALL_SITES.filter((c) => c.rpc === r).length]),
  );
  assert.deepEqual(porRpc, {
    crm_transicao_tarefa: 7,
    crm_transicao_etapa_oportunidade: 2,
    crm_transicao_status_negocio: 2,
    crm_transicao_status_contato: 1,
  });
});

/** Pares "anterior"/"novo" que, se um aparece no call-site, o outro TEM que aparecer também. */
const PARES_CAS: Record<string, [string, string][]> = {
  crm_transicao_tarefa: [
    ["p_status_anterior", "p_status_novo"],
    ["p_data_vencimento_anterior", "p_data_vencimento_nova"],
  ],
  crm_transicao_etapa_oportunidade: [["p_etapa_anterior", "p_etapa_nova"]],
  crm_transicao_status_negocio: [["p_status_anterior", "p_status_novo"]],
  crm_transicao_status_contato: [["p_status_anterior", "p_status_novo"]],
};

test("todo call-site respeita o pareamento CAS: 'anterior' e 'novo' aparecem JUNTOS ou NENHUM dos dois — nunca só metade", () => {
  for (const site of TODOS_CALL_SITES) {
    for (const [chaveAnterior, chaveNova] of PARES_CAS[site.rpc]) {
      const temAnterior = site.corpo.includes(`${chaveAnterior}:`);
      const temNova = site.corpo.includes(`${chaveNova}:`);
      assert.equal(
        temAnterior,
        temNova,
        `${site.arquivo} (${site.rpc}): "${chaveAnterior}" e "${chaveNova}" precisam aparecer JUNTOS — um sem o outro desprotege o CAS silenciosamente`,
      );
    }
  }
});

test("todo call-site de crm_transicao_tarefa/etapa_oportunidade/status_negocio referencia pelo menos UM par CAS completo (nunca chama a RPC sem NENHUMA proteção de concorrência)", () => {
  // crm_transicao_status_contato fica de fora deste teste: seu único
  // call-site (historico.ts) só dispara quando `transicao` está presente,
  // e o TYPE ParametrosAtualizarContatoComStatus já exige os 4 campos como
  // obrigatórios — proteção estrutural de nível de TIPO, mais forte que
  // este teste de texto-fonte, então redundante checar aqui de novo.
  for (const site of TODOS_CALL_SITES) {
    if (site.rpc === "crm_transicao_status_contato") continue;
    const pares = PARES_CAS[site.rpc];
    const temAlgumParCompleto = pares.some(
      ([anterior, nova]) => site.corpo.includes(`${anterior}:`) && site.corpo.includes(`${nova}:`),
    );
    assert.ok(
      temAlgumParCompleto,
      `${site.arquivo} (${site.rpc}): call-site sem NENHUM par CAS completo — a RPC estaria sendo chamada sem proteção de concorrência`,
    );
  }
});

test("todo call-site inclui o id da linha-alvo (nunca chama a RPC sem dizer QUAL linha)", () => {
  const chaveId: Record<string, string> = {
    crm_transicao_tarefa: "p_tarefa_id",
    crm_transicao_etapa_oportunidade: "p_oportunidade_id",
    crm_transicao_status_negocio: "p_negocio_id",
    crm_transicao_status_contato: "p_contato_id",
  };
  for (const site of TODOS_CALL_SITES) {
    assert.ok(
      site.corpo.includes(`${chaveId[site.rpc]}:`),
      `${site.arquivo} (${site.rpc}): call-site sem "${chaveId[site.rpc]}"`,
    );
  }
});

test("todo call-site informa p_origem_alteracao (auditoria de quem/onde disparou a transição, nunca omitida)", () => {
  for (const site of TODOS_CALL_SITES) {
    assert.ok(
      site.corpo.includes("p_origem_alteracao:"),
      `${site.arquivo} (${site.rpc}): sem p_origem_alteracao`,
    );
  }
});
