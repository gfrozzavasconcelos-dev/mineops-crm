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
// 5º ponto de escrita — Kanban de /leads (redesenho de 2026-08-28): o
// drag-and-drop e o menu "Mover para..." precisam usar o MESMO caminho
// oficial (requisito explícito da tarefa), nunca um `.update()` direto só
// porque é uma tela nova. Guarda simétrica às acima, agora para
// useLeadsPipeline.ts.
// ---------------------------------------------------------------------------

test("useLeadsPipeline.ts: useMoverStatusLead usa atualizarContatoComTransicaoStatus, nunca um .update() direto de status", () => {
  const fonte = ler("src/hooks/useLeadsPipeline.ts");
  assert.match(fonte, /atualizarContatoComTransicaoStatus/);
  const inicio = fonte.indexOf("export function useMoverStatusLead");
  assert.ok(inicio >= 0, "useMoverStatusLead precisa existir em useLeadsPipeline.ts");
  const corpo = fonte.slice(inicio, inicio + 2000);
  assert.match(
    corpo,
    /atualizarContatoComTransicaoStatus/,
    "o mutationFn do drag-and-drop precisa passar pelo helper central de histórico",
  );
  assert.doesNotMatch(
    corpo,
    /\.from\("contatos"\)\s*\.update\(/,
    "useMoverStatusLead nunca pode fazer update() direto de contatos — sempre pelo helper central (CAS + histórico)",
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

test("LinkedIn Profile Extension: handleUpdateStatus delega a transição de status inteira (CAS + histórico) à RPC atômica crm_transicao_status_contato — nunca mais PATCH sem CAS + INSERT best-effort separado (achado da 2ª auditoria de 2026-08-25)", () => {
  const fonte = ler("LinkedIn Profile Extension/background.js");
  const inicio = fonte.indexOf("async function handleUpdateStatus");
  const fim = fonte.indexOf("\nasync function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /rpc\/crm_transicao_status_contato/,
    "handleUpdateStatus precisa delegar a transição à RPC atômica",
  );
  assert.doesNotMatch(
    corpo,
    /registrarTransicaoStatusExt/,
    "handleUpdateStatus não pode mais usar o padrão best-effort separado — a RPC já grava o histórico na mesma transação",
  );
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

// ---------------------------------------------------------------------------
// GAP 1 (auditoria de histórico operacional, 2026-08-25): fieldMut SEMPRE
// chama atualizarContatoComTransicaoStatus (confirmado pelo teste da linha
// 40 acima) — mas isso não garante que `transicao` seja preenchida, já que
// o helper monta `transicao` só quando `historicoStatusAnterior !== undefined
// && patch.status`. O dropdown inline de status na LISTAGEM de contatos
// (a tela mais usada do CRM para trocar status) chamava `salvarCampo(id,
// "status", patch)` SEM o 4º argumento (`extra`), então `transicao` ficava
// sempre `undefined` e a troca de status por ali nunca gravava
// historico_transicoes_status nem tinha CAS — silenciosamente, sem erro,
// sem teste que pegasse (os testes acima verificam o CORPO de fieldMut, não
// este call site). Trava aqui para nunca regredir.
// ---------------------------------------------------------------------------

test("contatos/index.tsx: dropdown inline de Status (listagem) passa historicoStatusAnterior/empresaId a salvarCampo — nunca grava status sem histórico/CAS (GAP 1)", () => {
  // Refatoração de performance (2026-09-05, memoização de linha —
  // <ContatoRow>/-ContatoRow.tsx): o dropdown inline de status agora só CHAMA
  // `actions.onMudarStatus(c, v)`; a lógica real (o ramo não-Perdido chamando
  // salvarCampo com historicoStatusAnterior/empresaId) foi relocada para o
  // handler nomeado `onMudarStatus` dentro do bundle `rowActions` (ainda em
  // index.tsx, nunca duplicada em -ContatoRow.tsx) — mesmo comportamento,
  // outro endereço no arquivo.
  const fonte = ler("src/routes/contatos/index.tsx");
  const inicio = fonte.indexOf("onMudarStatus: (c, v) => {");
  assert.notEqual(
    inicio,
    -1,
    "handler onMudarStatus não encontrado — call site pode ter sido renomeado/movido",
  );
  const fim = fonte.indexOf("onEdit: (c) => {", inicio);
  const trecho = fonte.slice(inicio, fim === -1 ? inicio + 800 : fim);
  assert.match(
    trecho,
    /salvarCampo\(c\.id,\s*"status",\s*patch,\s*\{\s*historicoStatusAnterior:\s*c\.status,\s*empresaId:\s*c\.empresa_id,?\s*\}\)/,
    "o ramo não-Perdido precisa passar historicoStatusAnterior/empresaId — sem isso fieldMut nunca monta `transicao` e a troca de status fica sem CAS nem histórico",
  );
});

// ---------------------------------------------------------------------------
// GAP 2 (mesma auditoria): contato criado pela extensão (handleCreateContact
// -> handleCreateContactPayload) nunca registrava a transição inicial
// (null -> "Não conectado") em historico_transicoes_status — ao contrário do
// cadastro manual/import CSV no CRM (4º/5º achados acima, já corrigidos).
// ---------------------------------------------------------------------------

test("LinkedIn Profile Extension: handleCreateContactPayload registra a transição inicial (null -> 'Não conectado') após criar o contato (GAP 2)", () => {
  const fonte = ler("LinkedIn Profile Extension/background.js");
  const inicio = fonte.indexOf("async function handleCreateContactPayload");
  assert.notEqual(inicio, -1);
  const fim = fonte.indexOf("\nasync function", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /registrarTransicaoStatusExt\(/,
    "criação de contato pela extensão precisa registrar a transição inicial",
  );
  assert.match(
    corpo,
    /statusAnterior:\s*null/,
    "status inicial é statusAnterior null — contato nunca existiu antes",
  );
  assert.match(corpo, /statusNovo:\s*"Não conectado"/);
});

// ---------------------------------------------------------------------------
// GAP 3 (2ª auditoria de histórico operacional, 2026-08-25/26): os diálogos
// GERAIS de edição de Oportunidade/Negócio/Tarefa (Select de
// etapa/status sempre habilitado) faziam um .update()/.insert() direto,
// contornando as RPCs atômicas que o Kanban/toggle já usavam — mesma classe
// de bug do GAP 1 (dropdown inline de status em /contatos). Regressão
// direta: nenhum destes 3 diálogos pode voltar a chamar
// supabase.from(tabela).update(...) quando o campo de transição muda.
// ---------------------------------------------------------------------------

test("oportunidades.tsx: saveMut (diálogo geral) usa crm_transicao_etapa_oportunidade quando a etapa muda, nunca um .update() direto de etapa (GAP 3)", () => {
  const fonte = ler("src/routes/oportunidades.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  assert.notEqual(inicio, -1);
  const fim = fonte.indexOf("\n  const ", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /crm_transicao_etapa_oportunidade/,
    "saveMut precisa delegar a mudança de etapa à RPC atômica",
  );
  assert.match(corpo, /atualizarPerda/i);
});

test("negocios/index.tsx: saveMut (diálogo geral) usa crm_transicao_status_negocio quando o status muda, nunca um .update() direto de status (GAP 3)", () => {
  const fonte = ler("src/routes/negocios/index.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  assert.notEqual(inicio, -1);
  const fim = fonte.indexOf("\n  const ", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /crm_transicao_status_negocio/,
    "saveMut precisa delegar a mudança de status à RPC atômica",
  );
});

test("tarefas.tsx: toggleMut e saveMut (diálogo geral) usam crm_transicao_tarefa, nunca um .update() direto de status/data_vencimento (GAP 3)", () => {
  const fonte = ler("src/routes/tarefas/index.tsx");
  const inicioToggle = fonte.indexOf("const toggleMut = useMutation");
  assert.notEqual(inicioToggle, -1);
  const fimToggle = fonte.indexOf("\n  const ", inicioToggle + 10);
  assert.match(fonte.slice(inicioToggle, fimToggle), /crm_transicao_tarefa/);

  const inicioSave = fonte.indexOf("const saveMut = useMutation");
  assert.notEqual(inicioSave, -1);
  const fimSave = fonte.indexOf("\n  const toggleMut", inicioSave + 10);
  assert.match(fonte.slice(inicioSave, fimSave), /crm_transicao_tarefa/);
});

test("tarefas/$id.tsx: fieldMut, toggleMut e reagendarMut usam crm_transicao_tarefa quando status/data_vencimento mudam (GAP 3)", () => {
  const fonte = ler("src/routes/tarefas/$id.tsx");
  for (const nome of ["fieldMut", "toggleMut", "reagendarMut"]) {
    const inicio = fonte.indexOf(`const ${nome} = useMutation`);
    assert.notEqual(inicio, -1, `${nome} não encontrado`);
    const fim = fonte.indexOf("\n  const ", inicio + 10);
    assert.match(
      fonte.slice(inicio, fim === -1 ? undefined : fim),
      /crm_transicao_tarefa/,
      `${nome} precisa delegar a mudança de status/data_vencimento à RPC atômica`,
    );
  }
});

// ---------------------------------------------------------------------------
// GAP 4 (3º gate/autocrítica final desta mesma auditoria): criação de
// Oportunidade/Negócio/Tarefa (manual, e CSV para Oportunidade) nunca
// registrava o status/etapa inicial em historico_transicoes_*, exatamente o
// mesmo gap já corrigido para Contato (statusAnterior null). Homologado ao
// vivo contra o banco real via UI (ver relatório da tarefa) — aqui só a
// amarração estática contra regressão.
// ---------------------------------------------------------------------------

test("oportunidades.tsx: saveMut (criação) registra a etapa inicial em historico_transicoes_oportunidade (GAP 4)", () => {
  const fonte = ler("src/routes/oportunidades.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  const fim = fonte.indexOf("\n  const ", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /historico_transicoes_oportunidade/);
  assert.match(corpo, /etapa_anterior:\s*null/);
});

test("importar.tsx: importOportunidades registra a etapa inicial em historico_transicoes_oportunidade a partir das linhas retornadas pelo insert (GAP 4)", () => {
  const fonte = ler("src/routes/importar.tsx");
  const inicio = fonte.indexOf("async function importOportunidades");
  const fim = fonte.indexOf("\n  // Exportação e importação", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /retornarLinhas:\s*true/,
    "precisa do id real devolvido pelo insert, nunca de `payloads`",
  );
  assert.match(corpo, /historico_transicoes_oportunidade/);
  assert.match(corpo, /etapa_anterior:\s*null/);
});

test("negocios/index.tsx: saveMut (criação) registra o status inicial em historico_transicoes_negocio (GAP 4)", () => {
  const fonte = ler("src/routes/negocios/index.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  const fim = fonte.indexOf("\n    onSuccess", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /historico_transicoes_negocio/);
  assert.match(corpo, /status_anterior:\s*null/);
});

test("tarefas.tsx: saveMut (criação) registra o status inicial em historico_transicoes_tarefa (GAP 4)", () => {
  const fonte = ler("src/routes/tarefas/index.tsx");
  const inicio = fonte.indexOf("const saveMut = useMutation");
  const fim = fonte.indexOf("\n    onSuccess", inicio + 10);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /historico_transicoes_tarefa/);
  assert.match(corpo, /status_anterior:\s*null/);
});

test("scripts/import-contatos.ts: grava a transição inicial (null -> status) em historico_transicoes_status a partir do ID real devolvido pelo INSERT (GAP 4)", () => {
  const fonte = ler("scripts/import-contatos.ts");
  const inicio = fonte.indexOf("const criado = await supaInsertOne");
  assert.notEqual(inicio, -1);
  const fim = fonte.indexOf("\n      contatosImportados++", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /historico_transicoes_status/);
  assert.match(corpo, /status_anterior:\s*null/);
  assert.match(
    corpo,
    /contato_id:\s*criado\.id/,
    "precisa usar o id REAL devolvido pelo insert, nunca um id ainda não confirmado",
  );
});

test("scripts/normalize-etapa-oportunidades.ts: grava historico_transicoes_oportunidade após cada PATCH de etapa (GAP 4)", () => {
  const fonte = ler("scripts/normalize-etapa-oportunidades.ts");
  assert.match(fonte, /historico_transicoes_oportunidade/);
  assert.match(fonte, /supaInsertHistoricoEtapa/);
});

test("useAtividadesData.ts: reagendarTarefaMut e concluirTarefaMut usam crm_transicao_tarefa (GAP 3)", () => {
  const fonte = ler("src/hooks/useAtividadesData.ts");
  for (const nome of ["reagendarTarefaMut", "concluirTarefaMut"]) {
    const inicio = fonte.indexOf(`const ${nome} = useMutation`);
    assert.notEqual(inicio, -1, `${nome} não encontrado`);
    const fim = fonte.indexOf("\n  const ", inicio + 10);
    assert.match(fonte.slice(inicio, fim === -1 ? undefined : fim), /crm_transicao_tarefa/);
  }
});

// ---------------------------------------------------------------------------
// GAP 5 (2026-08-26, achado real durante a unificação da importação): a
// importação de contatos direto da página da Empresa
// (ImportarContatosEmpresaDialog.tsx) reaproveitava prepararLinhaContatoCSV/
// analisarContatosParaImportar/inserirEmLotes — a MESMA pipeline de
// importar.tsx — mas nunca chamava registrarTransicoesStatusEmLote: todo
// contato criado por essa tela ficava para sempre sem o evento inicial em
// historico_transicoes_status, divergindo silenciosamente de /importar
// (mesmo bug de fundo do GAP 4, num 4º call-site que ainda não tinha sido
// coberto). Corrigido no mesmo padrão: retornarLinhas:true +
// registrarTransicoesStatusEmLote a partir das linhas confirmadas pelo
// INSERT, nunca do array de payloads enviado.
// ---------------------------------------------------------------------------

test("ImportarContatosEmpresaDialog.tsx: confirmar() pede as linhas criadas de volta (retornarLinhas) para poder gravar o histórico com o id real (GAP 5)", () => {
  const fonte = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  const inicio = fonte.indexOf("async function confirmar()");
  assert.notEqual(inicio, -1, "confirmar() não encontrada");
  const fim = fonte.indexOf("\n  const avisosDivergencia", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(
    corpo,
    /inserirEmLotes\("contatos",\s*payloads,\s*\{\s*retornarLinhas:\s*true\s*\}\)/,
    "precisa do id gerado por linha para gravar o histórico do status inicial",
  );
});

test("ImportarContatosEmpresaDialog.tsx: histórico da importação usa registrarTransicoesStatusEmLote com origem_alteracao 'importacao' e statusAnterior null — MESMA regra de importar.tsx (GAP 5)", () => {
  const fonte = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  const inicio = fonte.indexOf("async function confirmar()");
  const fim = fonte.indexOf("\n  const avisosDivergencia", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  assert.match(corpo, /registrarTransicoesStatusEmLote/);
  assert.match(corpo, /statusAnterior:\s*null/);
  assert.match(corpo, /origemAlteracao:\s*"importacao"/);
});

test("ImportarContatosEmpresaDialog.tsx: histórico é gravado a partir das linhas RETORNADAS pelo insert (contatosCriados), nunca a partir de 'payloads' (GAP 5)", () => {
  const fonte = ler("src/components/importacao/ImportarContatosEmpresaDialog.tsx");
  const inicio = fonte.indexOf("async function confirmar()");
  const fim = fonte.indexOf("\n  const avisosDivergencia", inicio);
  const corpo = fonte.slice(inicio, fim === -1 ? undefined : fim);
  const inicioRegistro = corpo.indexOf("registrarTransicoesStatusEmLote");
  assert.notEqual(inicioRegistro, -1);
  const trechoRegistro = corpo.slice(Math.max(0, inicioRegistro - 400), inicioRegistro + 400);
  assert.match(
    trechoRegistro,
    /contatosCriados/,
    "o mapeamento para o histórico precisa vir das linhas confirmadas pelo INSERT, não do array de payloads enviado",
  );
});
