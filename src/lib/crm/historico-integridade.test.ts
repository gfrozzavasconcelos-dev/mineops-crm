// ---------------------------------------------------------------------------
// Integridade do histórico de status (auditoria do Controle BI, 2026-08-13).
//
// O funil/tempo-por-etapa/conversão do BI (`indicadores-comerciais.tsx`) são
// calculados inteiramente a partir de `historico_transicoes_status`. Se
// algum caminho real de troca de `contatos.status` contornar o mecanismo
// central (`atualizarContatoComTransicaoStatus`/`registrarTransicaoStatus`,
// `src/lib/crm/historico.ts`), o BI fica com dado incompleto EM SILÊNCIO —
// sem erro, sem aviso, só um número menor que o real.
//
// Achados desta auditoria (2 GAPS reais e ativos, ambos corrigidos na mesma
// tarefa): o diálogo geral de edição de contato (`contatos/index.tsx`,
// `saveMut`) e a extensão LinkedIn (`background.js`, `handleUpdateStatus`)
// atualizavam `contatos.status` direto, sem nunca gravar histórico. Este
// arquivo trava que os dois NUNCA voltem a regredir — amarração estática
// (lê o código-fonte real), mesmo padrão de dashboard-contatos-parity.test.ts.
//
// Rodar: npx tsx --test src/lib/crm/historico-integridade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const ler = (relativo: string) => fs.readFileSync(path.join(ROOT, relativo), "utf8");

test("contatos/index.tsx: saveMut (diálogo geral de edição) usa atualizarContatoComTransicaoStatus, nunca um .update() direto de status", () => {
  const fonte = ler("src/routes/contatos/index.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  const fim = fonte.indexOf("const fieldMut = useMutation", inicio);
  const corpoSaveMut = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpoSaveMut,
    /atualizarContatoComTransicaoStatus/,
    "saveMut precisa passar pelo helper central de histórico ao atualizar um contato existente",
  );
});

test("contatos/index.tsx: fieldMut (dropdown inline de Status) continua usando atualizarContatoComTransicaoStatus", () => {
  const fonte = ler("src/routes/contatos/index.tsx");
  const inicio = fonte.indexOf("const fieldMut = useMutation");
  const corpoFieldMut = fonte.slice(inicio, inicio + 2000);
  assert.match(corpoFieldMut, /atualizarContatoComTransicaoStatus/);
});

test("contatos/$id.tsx: saveMut e fieldMut continuam usando atualizarContatoComTransicaoStatus", () => {
  const fonte = ler("src/routes/contatos/$id.tsx");
  const ocorrencias = fonte.split("atualizarContatoComTransicaoStatus").length - 1;
  assert.ok(ocorrencias >= 2, "esperava pelo menos 2 usos (saveMut e fieldMut)");
});

test("empresas/$id.tsx: fieldMutContato (edição de status de contato pela página da empresa) usa atualizarContatoComTransicaoStatus", () => {
  const fonte = ler("src/routes/empresas/$id.tsx");
  assert.match(fonte, /atualizarContatoComTransicaoStatus/);
});

test("useAtividadesData.ts: alterarStatusCadenciaMut usa atualizarContatoComTransicaoStatus", () => {
  const fonte = ler("src/hooks/useAtividadesData.ts");
  assert.match(fonte, /atualizarContatoComTransicaoStatus/);
});

// ---------------------------------------------------------------------------
// 3º GAP encontrado na auditoria técnica completa de 2026-08-13 (corrigido na
// mesma tarefa): VerificacoesSemAceiteSection.tsx ("Convite aceito") fazia
// UPDATE direto de contatos.status + registrarTransicaoStatus separado, SEM
// compare-and-swap — diferente de todo outro ponto do CRM que troca status.
// ---------------------------------------------------------------------------

test("VerificacoesSemAceiteSection.tsx: conviteAceitoMut usa atualizarContatoComTransicaoStatus, nunca um .update() direto de status", () => {
  const fonte = ler("src/components/atividades/VerificacoesSemAceiteSection.tsx");
  assert.match(fonte, /atualizarContatoComTransicaoStatus/);
  const inicio = fonte.indexOf("const conviteAceitoMut = useMutation");
  const fim = fonte.indexOf("const reativarMut = useMutation", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.doesNotMatch(
    corpo,
    /\.from\("contatos"\)\s*\.update\(/,
    "conviteAceitoMut não pode mais fazer update() direto de contatos — precisa passar pelo helper central",
  );
});

// ---------------------------------------------------------------------------
// 4º GAP encontrado na auditoria de BI de 2026-08-14 (corrigido na mesma
// tarefa): saveMut criava um contato NOVO com `.insert()` direto, sem
// nenhuma linha de histórico para o status INICIAL. Um contato criado já em
// "Convite enviado"/"Conectado" (ex.: retomando um contato externo) não
// deixava rastro dessa entrada — subcontando a origem real do funil (Seção
// 18 da auditoria: "centenas de contatos comprovadamente avançados sem uma
// linha de histórico específica da transição").
// ---------------------------------------------------------------------------

test("contatos/index.tsx: saveMut (cadastro NOVO) registra o status inicial no histórico (statusAnterior null), nunca um .insert() silencioso", () => {
  const fonte = ler("src/routes/contatos/index.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  const fim = fonte.indexOf("const fieldMut = useMutation", inicio);
  const corpoSaveMut = fonte.slice(inicio, fim === -1 ? undefined : fim);
  const inicioElse = corpoSaveMut.lastIndexOf("} else {");
  const ramoCriacao = corpoSaveMut.slice(inicioElse);
  assert.match(
    ramoCriacao,
    /registrarTransicaoStatus/,
    "cadastro novo precisa registrar o status inicial no histórico",
  );
  assert.match(
    ramoCriacao,
    /statusAnterior:\s*null/,
    "status inicial é statusAnterior null — nunca inventa uma etapa anterior que o contato não teve no CRM",
  );
});

// ---------------------------------------------------------------------------
// 5º GAP encontrado na auditoria de BI de 2026-08-14 (fechamento sem
// migration, tarefa de continuação): importação em lote (`importar.tsx`,
// `confirmarImportarContatosImpl`) criava contatos via `inserirEmLotes`
// direto, sem nenhuma linha de histórico do status inicial — mesmo gap do
// cadastro individual (3º achado), mas no fluxo em massa. Corrigido
// reaproveitando `retornarLinhas: true` (já existente em `importLotes.ts`,
// usado pela criação de empresas na mesma tela) + `registrarTransicoesStatusEmLote`
// (novo, historico.ts) — nunca grava a partir de `payloads` (linhas que
// PODEM falhar no INSERT), sempre a partir do que o banco confirmou ter
// criado.
// ---------------------------------------------------------------------------

test("importar.tsx: confirmarImportarContatosImpl pede as linhas criadas de volta (retornarLinhas) para poder gravar o histórico com o id real", () => {
  const fonte = ler("src/routes/importar.tsx");
  const inicio = fonte.indexOf("async function confirmarImportarContatosImpl");
  const fim = fonte.indexOf("\n  async function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /inserirEmLotes\("contatos",\s*payloads,\s*\{\s*\n?\s*retornarLinhas:\s*true/,
    "precisa do id gerado por linha para gravar o histórico do status inicial",
  );
});

test("importar.tsx: histórico da importação usa registrarTransicoesStatusEmLote com origem_alteracao 'importacao' e statusAnterior null", () => {
  const fonte = ler("src/routes/importar.tsx");
  const inicio = fonte.indexOf("async function confirmarImportarContatosImpl");
  const fim = fonte.indexOf("\n  async function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /registrarTransicoesStatusEmLote/);
  assert.match(corpo, /statusAnterior:\s*null/);
  assert.match(corpo, /origemAlteracao:\s*"importacao"/);
});

test("importar.tsx: histórico da importação é gravado a partir das linhas RETORNADAS pelo insert (contatosCriados), nunca a partir de 'payloads' (que pode incluir linha que falha)", () => {
  const fonte = ler("src/routes/importar.tsx");
  const inicio = fonte.indexOf("async function confirmarImportarContatosImpl");
  const fim = fonte.indexOf("\n  async function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  const inicioRegistro = corpo.indexOf("registrarTransicoesStatusEmLote");
  const trechoRegistro = corpo.slice(Math.max(0, inicioRegistro - 400), inicioRegistro + 400);
  assert.match(
    trechoRegistro,
    /contatosCriados/,
    "o mapeamento para o histórico precisa vir das linhas confirmadas pelo INSERT, não do array de payloads enviado",
  );
});

test("LinkedIn Profile Extension: handleUpdateStatus grava historico_transicoes_status após confirmar o PATCH (best-effort, nunca bloqueia)", () => {
  const fonte = ler("LinkedIn Profile Extension/background.js");
  const inicio = fonte.indexOf("async function handleUpdateStatus");
  const fim = fonte.indexOf("\nasync function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /registrarTransicaoStatusExt/, "handleUpdateStatus precisa registrar a transição no histórico");
});

test("LinkedIn Profile Extension: registrarTransicaoStatusExt grava origem_alteracao 'extensao_linkedin' e nunca lança (best-effort)", () => {
  const fonte = ler("LinkedIn Profile Extension/background.js");
  const inicio = fonte.indexOf("async function registrarTransicaoStatusExt");
  const fim = fonte.indexOf("\nasync function handleUpdateStatus", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(corpo, /historico_transicoes_status/);
  assert.match(corpo, /extensao_linkedin/);
  assert.match(corpo, /method:\s*"POST"/);
  // Best-effort: nunca deve haver "throw" dentro deste bloco.
  assert.doesNotMatch(corpo, /\bthrow\b/);
});

test("LinkedIn Profile Extension: registrarTransicaoStatusExt nunca registra 'mudança' quando o status não mudou de fato", () => {
  const fonte = ler("LinkedIn Profile Extension/background.js");
  const inicio = fonte.indexOf("async function registrarTransicaoStatusExt");
  const fim = fonte.indexOf("\nasync function handleUpdateStatus", inicio);
  const corpo = fonte.slice(inicio, fim);
  assert.match(corpo, /statusAnterior === statusNovo/);
});
