// ---------------------------------------------------------------------------
// Paridade entre os cards de CONTATO do Dashboard (src/routes/index.tsx) e a
// tela para onde cada card leva.
//
// Complementa dashboard-empresas-parity.test.ts, que cobre só os cards de
// empresa. O risco aqui é o mesmo, e já se materializou uma vez: o card conta
// com um predicado em memória e a tela de destino filtra no servidor com uma
// lista de status. Se as duas expressões deixarem de ser equivalentes, o
// operador clica num card que diz 47 e cai numa lista com 45 — e passa a não
// confiar em nenhum dos dois números.
//
// Duas camadas de verificação, porque nenhuma sozinha basta:
//
//   1. EQUIVALÊNCIA DE RÉGUA — o predicado do card e a lista usada no filtro
//      concordam sobre TODO status oficial, não sobre uma amostra.
//   2. AMARRAÇÃO ESTÁTICA — cada rota de destino realmente usa a constante de
//      domínio esperada. Sem isso, alguém troca `STATUS_CONVERSA_ATIVA` por uma
//      lista escrita à mão na rota, os dois testes de régua continuam passando
//      e a divergência volta.
//
// Rodar: npx tsx --test src/lib/crm/dashboard-contatos-parity.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  STATUS_CONVERSA_ATIVA,
  STATUS_EM_AGENDAMENTO,
  STATUS_MENSAGEM_OU_ALEM,
  STATUS_COMUNICACAO_ATIVA_ENVIADA,
  STATUS_SEM_ABORDAGEM_COMERCIAL,
  isConversaAtiva,
  isEmAgendamento,
  isComunicacaoAtivaEnviada,
  isSemAbordagemComercial,
} from "./situacao";

const ROTAS = path.join(process.cwd(), "src", "routes");
const ler = (arquivo: string) => fs.readFileSync(path.join(ROTAS, arquivo), "utf8");

/** Todos os status oficiais — a varredura nunca é por amostra. */
const TODOS: readonly string[] = STATUS_ABORDAGEM_OFICIAIS;

// ---------------------------------------------------------------------------
// 1. Equivalência de régua
// ---------------------------------------------------------------------------

test('card "Em conversa" usa a MESMA régua ESTRITA de /em-conversa (2026-08-12 — não mais isConversaAtiva/STATUS_CONVERSA_ATIVA)', () => {
  // Dashboard: contatos.filter((c) => isEmAgendamento(c.status))
  // /em-conversa: q.in("status", STATUS_EM_AGENDAMENTO)
  for (const status of TODOS) {
    assert.equal(
      isEmAgendamento(status),
      (STATUS_EM_AGENDAMENTO as readonly string[]).includes(status),
      `divergência em "${status}": o card contaria diferente da lista`,
    );
  }
});

test("STATUS_EM_AGENDAMENTO (régua do card 'Em conversa') é sempre subconjunto de STATUS_CONVERSA_ATIVA (régua ampla de isConversaAtiva, ainda usada por /responderam)", () => {
  for (const status of STATUS_EM_AGENDAMENTO) {
    assert.ok(
      isConversaAtiva(status),
      `"${status}" está em STATUS_EM_AGENDAMENTO mas isConversaAtiva não reconhece`,
    );
  }
});

/**
 * "Sem interesse"/"Sem fit" deixaram de ser status e viraram motivos de
 * "Perdido"; continuam nas listas só como rede de segurança até o backfill
 * (ver STATUS_ENCERRADO e scripts/backfill-perdidos-contatos.ts). Os demais
 * deixaram de ser status oficiais na remoção de status obsoletos (2026-08-07)
 * ou na reestruturação de ponta a ponta da régua comercial (2026-08-08) —
 * "Abordado" (substituído por "Em nutrição") e os extintos "1º/2º MENSAGEM
 * ENVIADA", "E-mail enviado", "Follow-up necessário", "Respondeu", "Em
 * conversa" (ambíguos), "Reunião agendada", "Reunião realizada",
 * "Oportunidade criada", "Cliente" implicavam evidência de comunicação, por
 * isso continuam em STATUS_MENSAGEM_OU_ALEM como leitura de dado legado. São
 * os ÚNICOS valores legados tolerados — a lista fechada aqui impede que um
 * status novo entre por engano como se fosse legado.
 */
const LEGADOS_TOLERADOS = [
  "Sem interesse",
  "Sem fit",
  // Removida como status oficial/selecionável em 2026-08-11 — funde para "Em
  // agendamento" (mesma cadência 7+7), continua tolerada aqui como leitura de
  // compatibilidade.
  "Apresentação enviada",
  "Abordado",
  "1º MENSAGEM ENVIADA",
  "2º MENSAGEM ENVIADA",
  "E-mail enviado",
  "Follow-up necessário",
  "Respondeu",
  "Em conversa",
  "Reunião agendada",
  "Reunião realizada",
  "Oportunidade criada",
  "Cliente",
];

test('card "Mensagens enviadas" bate com /mensagens-enviadas em todo status', () => {
  // As duas pontas já usam STATUS_MENSAGEM_OU_ALEM; o teste trava que a lista
  // continue sendo a régua dos dois lados, e que ela só contenha status
  // oficiais (um valor inventado nela nunca casaria com nada no banco).
  for (const status of STATUS_MENSAGEM_OU_ALEM) {
    assert.ok(
      TODOS.includes(status) || LEGADOS_TOLERADOS.includes(status),
      `"${status}" está em STATUS_MENSAGEM_OU_ALEM mas não é status oficial nem legado conhecido`,
    );
  }
});

test('"Convite enviado" continua sendo um status oficial exato', () => {
  // Card e /convites-enviados comparam pela string literal; se o vocabulário
  // mudar, os dois passam a contar zero em silêncio.
  assert.ok(TODOS.includes("Convite enviado"));
});

test('"Perdido" continua sendo um status oficial exato', () => {
  // Card "Contatos perdidos" -> /contatos?view=perdidos, os dois por igualdade.
  assert.ok(TODOS.includes("Perdido"));
});

test("conversa ativa e mensagem-ou-além não se contradizem", () => {
  // Todo contato em conversa ativa já enviou pelo menos uma mensagem. Se
  // alguém adicionar um status a STATUS_CONVERSA_ATIVA sem colocá-lo em
  // STATUS_MENSAGEM_OU_ALEM, "Responderam" passa a ser maior que "Mensagens
  // enviadas" — um número impossível, e o operador vê isso na mesma tela.
  for (const status of STATUS_CONVERSA_ATIVA) {
    assert.ok(
      (STATUS_MENSAGEM_OU_ALEM as readonly string[]).includes(status),
      `"${status}" conta como conversa ativa mas não como mensagem enviada`,
    );
  }
});

// ---------------------------------------------------------------------------
// 2. Amarração estática — a rota usa a constante, não uma cópia
// ---------------------------------------------------------------------------

test("/em-conversa filtra por STATUS_EM_AGENDAMENTO (régua estrita do card), não por lista própria", () => {
  const fonte = ler("em-conversa.tsx");
  assert.match(fonte, /STATUS_EM_AGENDAMENTO/);
  assert.match(fonte, /q\.in\("status", STATUS_EM_AGENDAMENTO\)/);
});

test("/mensagens-enviadas filtra por STATUS_MENSAGEM_OU_ALEM", () => {
  const fonte = ler("mensagens-enviadas.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_MENSAGEM_OU_ALEM\)/);
});

test("/responderam filtra por STATUS_CONVERSA_ATIVA", () => {
  const fonte = ler("responderam.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_CONVERSA_ATIVA\)/);
});

test("/convites-enviados usa o estoque ACUMULADO (HistoricoEtapaView sem período), não mais o status literal do dia (2026-08-22, corrigido para bater com Indicadores Comerciais)", () => {
  const fonte = ler("convites-enviados.tsx");
  assert.match(fonte, /etapa="Convite enviado"/);
  assert.match(fonte, /HistoricoEtapaView/);
  assert.doesNotMatch(fonte, /q\.eq\("status", "Convite enviado"\)/);
});

test("o Dashboard não reescreve a régua de 'Em conversa' à mão", () => {
  // Desde a agregação server-side (2026-08-26, fecha o P1 "Dashboard carrega
  // tabelas inteiras e agrega no cliente" da auditoria Raio-X), index.tsx não
  // calcula mais nenhum card de status em memória — delega inteiramente a
  // construirParametrosDashboardAgregado (dashboardAgregacao.ts), que É quem
  // chama isEmAgendamento de verdade contra o domínio real de status (nunca
  // um array escrito à mão em nenhum dos dois arquivos).
  const indexFonte = ler("index.tsx");
  assert.match(
    indexFonte,
    /construirParametrosDashboardAgregado/,
    "index.tsx precisa delegar a classificação de status para dashboardAgregacao.ts, nunca recalcular em memória",
  );
  assert.ok(
    !/status\s*===\s*"Respondeu"/.test(indexFonte),
    "comparação literal de status no Dashboard — use a régua de situacao.ts",
  );
  const agregacaoFonte = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "crm", "dashboardAgregacao.ts"),
    "utf8",
  );
  assert.match(
    agregacaoFonte,
    /isEmAgendamento\(s\)/,
    "dashboardAgregacao.ts precisa chamar a função real isEmAgendamento, nunca uma lista de status reescrita",
  );
});

test("o card 'Responderam' foi removido do Dashboard (métrica preservada em /responderam, isConversaAtiva inalterada)", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /label="Responderam"/);
  // Chamada de função, não a menção em comentário explicando a distinção
  // (legítima) — o que importa é o Dashboard não CALCULAR mais nada com ela.
  assert.doesNotMatch(
    fonte,
    /isConversaAtiva\(/,
    "o Dashboard não deve mais chamar isConversaAtiva — só isEmAgendamento",
  );
});

// ---------------------------------------------------------------------------
// CONTROLE DE CONTATOS — binário canônico de abordagem (reestruturação de
// status/abordagem/cadência; substitui a régua ternária D9 anterior).
//
// A regra mais fácil de quebrar: convite/conexão sem comunicação posterior
// NUNCA é abordagem. Cada card tem uma rota de destino que aplica a mesma
// lista no servidor; se as duas se soltarem, o card diz um número e a lista
// mostra outro, e o operador para de confiar nos dois.
// ---------------------------------------------------------------------------

test("isComunicacaoAtivaEnviada e isSemAbordagemComercial nunca concordam ao mesmo tempo", () => {
  // Binário: um status nunca é as duas coisas — ter evidência de comunicação
  // e estar "sem abordagem comercial" ao mesmo tempo seria contraditório.
  for (const status of TODOS) {
    assert.ok(
      !(isComunicacaoAtivaEnviada(status) && isSemAbordagemComercial(status)),
      `"${status}" não pode ser comunicação enviada E sem abordagem comercial`,
    );
  }
});

test("convite, aceite e conexão sem mensagem NUNCA contam como comunicação ativa enviada", () => {
  // Critério de aceitação explícito do produto (Seção 3).
  for (const status of ["Não abordado", "Convite enviado", "Conectado", "Não aceitou"]) {
    assert.ok(
      !(STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(status),
      `"${status}" não pode contar como comunicação ativa enviada`,
    );
  }
});

test("Abordado e Apresentação enviada contam como comunicação ativa enviada", () => {
  for (const status of [
    "Abordado",
    "Apresentação enviada",
    "E-mail enviado",
    "Follow-up necessário",
  ]) {
    assert.ok(
      (STATUS_COMUNICACAO_ATIVA_ENVIADA as readonly string[]).includes(status),
      `"${status}" deveria contar como comunicação ativa enviada`,
    );
  }
});

test("/sem-abordagem-comercial filtra pela constante DERIVADA", () => {
  // Derivada, nunca redigitada: um status novo entra sozinho no conjunto certo.
  const fonte = ler("sem-abordagem-comercial.tsx");
  assert.match(fonte, /q\.in\("status", STATUS_SEM_ABORDAGEM_COMERCIAL\)/);
});

test("/conectados-sem-mensagem redireciona para /sem-abordagem-comercial (mesma população, sem duplicar card)", () => {
  const fonte = ler("conectados-sem-mensagem.tsx");
  assert.match(fonte, /redirect\(\{\s*to:\s*"\/sem-abordagem-comercial"/);
});

test("/abordagem-confirmada e /abordagem-indeterminada foram removidas (modelo ternário retirado)", () => {
  assert.ok(!fs.existsSync(path.join(ROTAS, "abordagem-confirmada.tsx")));
  assert.ok(!fs.existsSync(path.join(ROTAS, "abordagem-indeterminada.tsx")));
});

test("/sem-responsavel filtra por responsavel_id nulo no SERVIDOR", () => {
  // `.is(null)` no servidor, nunca um filtro em memória sobre a página — este
  // é o card de 3.063 contatos.
  const fonte = ler("sem-responsavel.tsx");
  assert.match(fonte, /q\.is\("responsavel_id", null\)/);
});

test("/origem-prm usa a constante canônica da fonte, não a string solta", () => {
  const fonte = ler("origem-prm.tsx");
  assert.match(fonte, /q\.eq\("fonte", FONTE_PRM_MINITAB\)/);
});

test("o Dashboard conta 'leads do PRM Minitab' pela mesma constante FONTE_PRM_MINITAB", () => {
  // Desde a agregação server-side (2026-08-26), a contagem em si roda dentro
  // da RPC dashboard_kpis_agregados — dashboardAgregacao.ts é quem monta o
  // parâmetro p_fonte_prm a partir da constante real, nunca index.tsx.
  const fonte = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "crm", "dashboardAgregacao.ts"),
    "utf8",
  );
  assert.match(fonte, /p_fonte_prm:\s*FONTE_PRM_MINITAB/);
});

test("o Dashboard NÃO busca mais responsavel_id/fonte de contatos — a agregação (fonte, verificações, prioridade etc.) roda inteira no servidor", () => {
  // Achado real corrigido nesta auditoria (P1 "Dashboard carrega tabelas
  // inteiras e agrega no cliente"): index.tsx buscava responsavel_id/fonte só
  // para recalcular em memória o que agora vem pronto de
  // dashboard_kpis_agregados. A consulta de contatos deste arquivo fica
  // restrita a id+status+empresa_id (empresa_id acrescentado em 2026-09-15
  // — correção real do card "Empresas sem conexão", ver
  // dashboard-empresas-sem-conexao.test.ts) — o único uso client-side além
  // disso é Convites enviados/Perdidos após agendamento, que dependem da
  // SEQUÊNCIA real do histórico, não de responsavel_id/fonte.
  const fonte = ler("index.tsx");
  assert.match(fonte, /fetchAllRows<ContatoMin>\("contatos",\s*"id,status,empresa_id"/);
  assert.doesNotMatch(
    fonte,
    /"id,status,prioridade,proximo_followup,empresa_id,responsavel_id,fonte"/,
    "index.tsx não deveria mais buscar a linha inteira de contatos — a agregação roda no servidor",
  );
});

test("o Dashboard usa uma queryKey PRÓPRIA para contatos — nunca ['dashboard','contatos'], que é de empresas/index.tsx (select bem mais largo)", () => {
  // Regressão real quase introduzida nesta mesma auditoria (2026-08-26): ao
  // estreitar o select do Dashboard para id+status, a chave original
  // ["dashboard","contatos"] continuou igual por um instante — TanStack Query
  // dedupe só pela CHAVE, nunca pelo select, então empresas/index.tsx (que
  // usa a MESMA chave esperando status+prioridade+proximo_followup+
  // empresa_id+verificações) passaria a herdar silenciosamente o shape
  // estreito do Dashboard sempre que o Dashboard buscasse primeiro —
  // quebrando os indicadores por linha/views da tela de Empresas sem
  // nenhum erro visível. Corrigido com uma chave dedicada
  // (["dashboard","contatos-status"]) antes de esta auditoria terminar.
  const fonteIndex = ler("index.tsx");
  const fonteEmpresas = ler(path.join("empresas", "index.tsx"));
  assert.match(fonteIndex, /queryKey:\s*\["dashboard",\s*"contatos-status"\]/);
  assert.doesNotMatch(
    fonteIndex,
    /queryKey:\s*\["dashboard",\s*"contatos"\]/,
    "o Dashboard não pode voltar a usar a chave larga de empresas/index.tsx com um select estreito",
  );
  assert.match(fonteEmpresas, /queryKey:\s*\["dashboard",\s*"contatos"\]/);
  assert.doesNotMatch(
    fonteEmpresas,
    /queryKey:\s*\["dashboard",\s*"contatos-status"\]/,
    "empresas/index.tsx precisa continuar na chave larga original, nunca migrar para a estreita do Dashboard",
  );
});

test("invalidarCacheContatos invalida as TRÊS chaves de contatos do Dashboard (a larga de empresas/index.tsx, a de index.tsx e a agregação server-side)", () => {
  const fonte = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "crm", "cacheKeys.ts"),
    "utf8",
  );
  assert.match(fonte, /\["dashboard",\s*"contatos"\]/);
  assert.match(fonte, /\["dashboard",\s*"contatos-status"\]/);
  // Achado desta auditoria (2026-09-03): ["dashboard","agregados"]
  // (dashboard_kpis_agregados, migration 20260826100000) é a fonte real dos
  // KpiCards Contatos/Empresas/Oportunidades/Negócios — as duas chaves acima
  // são ANTERIORES a essa migration e nunca cobriram o card agregado.
  // Excluir/importar/mudar status de contato refletia em toda parte, MENOS
  // no card "Contatos" do Dashboard, até esta chave ser adicionada aqui.
  assert.match(
    fonte,
    /\["dashboard",\s*"agregados"\]/,
    'invalidarCacheContatos precisa invalidar ["dashboard","agregados"] — sem isso o card Contatos do Dashboard fica desatualizado após excluir/importar/mudar status',
  );
});

test("cada card novo aponta para uma rota que existe", () => {
  const fonte = ler("index.tsx");
  // "/sem-responsavel" e "/sem-abordagem-comercial" saíram do Dashboard em
  // 2026-08-22 (cards "Contatos sem responsável"/"Sem abordagem comercial"
  // removidos/movidos) — as rotas em si continuam existindo, só não são mais
  // linkadas a partir do Dashboard.
  const rotas = ["/perdidos-apos-agendamento", "/origem-prm"];
  for (const rota of rotas) {
    assert.match(fonte, new RegExp(`to="${rota}"`), `nenhum card aponta para ${rota}`);
    // O arquivo de rota precisa existir de fato — um `to` para rota inexistente
    // quebra só em runtime, no clique do operador.
    assert.ok(
      fs.existsSync(path.join(ROTAS, `${rota.slice(1)}.tsx`)),
      `rota ${rota} não existe em src/routes`,
    );
  }
});

test("verificações sem aceite continua fora da contagem normal de atividades", () => {
  // A categoria especial sai da cadência ativa; contá-la de novo no card de
  // atrasadas duplicaria o mesmo contato em duas filas. Desde a agregação
  // server-side (2026-08-26), a exclusão roda dentro da RPC
  // dashboard_kpis_agregados (migration 20260826100000) — mesmo teto por
  // status (getMaxVerificacoesAceite) montado em dashboardAgregacao.ts, nunca
  // hardcoded em SQL.
  const migracao = fs.readFileSync(
    path.join(
      process.cwd(),
      "supabase",
      "migrations",
      "20260826100000_dashboard_agregacao_server_side.sql",
    ),
    "utf8",
  );
  assert.match(
    migracao,
    /coalesce\(verificacoes_convite, 0\) < coalesce\(\(p_max_verificacoes_por_status->>status\)::int, 0\)/,
    "contatos_atividade_hoje/atrasadas precisa excluir quem já está na categoria especial de verificação",
  );
  const agregacaoFonte = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "crm", "dashboardAgregacao.ts"),
    "utf8",
  );
  assert.match(
    agregacaoFonte,
    /getMaxVerificacoesAceite\(s\)/,
    "o teto de verificações precisa vir da função real, nunca um número hardcoded",
  );
});

// ---------------------------------------------------------------------------
// Reorganização do Dashboard (2026-08-07, seções renomeadas em 2026-08-22 e
// reagrupadas por PERGUNTA executiva em 2026-09-05 — Seção 7 do redesign
// "Precision Enterprise", ver dashboard-redundancia.test.ts): "Em agendamento"
// (contatos, renomeado de "Em conversa" em 2026-08-20) é uma dimensão de
// ENGAJAMENTO DE CONTATO, nunca a mesma coisa que "Oportunidades"/"Negócios"
// (pipeline comercial) — as seções mudaram de nome/composição, mas as duas
// dimensões nunca podem voltar a compartilhar a mesma seção.
// "Comunicação em andamento" (empresas) removido do Dashboard.
// ---------------------------------------------------------------------------

function secaoKpi(fonte: string, tituloSecao: string): string {
  const marcador = `title="${tituloSecao}"`;
  const inicio = fonte.indexOf(marcador);
  assert.notEqual(inicio, -1, `KpiSection "${tituloSecao}" não encontrada em index.tsx`);
  return fonte.slice(inicio, fonte.indexOf("</KpiSection>", inicio));
}

test("'Em agendamento' (contatos) está na seção 'Engajamento', nunca na mesma seção de 'Oportunidades'/'Negócios' (pipeline é outra dimensão)", () => {
  const fonte = ler("index.tsx");
  const secaoEngajamento = secaoKpi(fonte, "Engajamento");
  const secaoBasePipeline = secaoKpi(fonte, "Base e pipeline");
  assert.match(secaoEngajamento, /label="Em agendamento"/);
  assert.doesNotMatch(secaoBasePipeline, /label="Em agendamento"/);
});

test("'Oportunidades' (renomeado de 'Oportunidades abertas' em 2026-08-22) e 'Negócios' continuam na MESMA seção (pipeline comercial), hoje 'Base e pipeline'", () => {
  const fonte = ler("index.tsx");
  const secaoBasePipeline = secaoKpi(fonte, "Base e pipeline");
  assert.match(secaoBasePipeline, /label="Oportunidades"/);
  assert.match(secaoBasePipeline, /label="Negócios"/);
});

test("'Comunicação em andamento' foi removido do Dashboard", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Comunicação em andamento/);
});

test("'Sem abordagem em andamento' não aparece mais; 'Empresas sem abordagem' aparece", () => {
  // Auditoria de redundância (2026-09-02): o card curto `label="Sem abordagem"`
  // de "Ações prioritárias" foi removido — duplicava exatamente o mesmo
  // `agregados.empresas_sem_abordagem`/mesmo link de "Empresas sem abordagem"
  // em "Empresas — abordagem e conexão", sem nenhuma dimensão nova. Esta
  // continua sendo a ÚNICA representação da métrica no Dashboard.
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Sem abordagem em andamento/);
  assert.match(fonte, /label="Empresas sem abordagem"/);
});

test("'Abordagem confirmada'/'Abordagem indeterminada' continuam ausentes do Dashboard", () => {
  const fonte = ler("index.tsx");
  assert.doesNotMatch(fonte, /Abordagem confirmada/);
  assert.doesNotMatch(fonte, /Abordagem indeterminada/);
});
