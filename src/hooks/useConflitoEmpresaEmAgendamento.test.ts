// ---------------------------------------------------------------------------
// Guarda estrutural — "um contato por empresa em Em agendamento" (auditoria
// de 2026-09-03, Seção 5). A DECISÃO pura (encontrarConflitoUmPorEmpresa) já
// tem cobertura comportamental completa em conflitoEmpresa.test.ts, sem
// nenhum mock de rede. Este arquivo prova duas coisas que aquele não cobre:
// (1) o hook nunca reimplementa a regra de conflito à mão — sempre delega
// para a função pura central, e monta a consulta certa (mesma empresa, mesmo
// status, nunca o próprio contato); (2) os 6 pontos de entrada reais que hoje
// podem mudar o status de um contato para "Em agendamento" de fato passam
// pelo gate antes de aplicar a transição — nunca um 7º ponto esquecido.
//
// Mesmo padrão de useLeadsPipeline.test.ts: amarração ESTÁTICA (lê o
// código-fonte real), não um teste de comportamento via mock da cadeia
// encadeável do Supabase (frágil e de baixo valor para este gate — a
// decisão em si já está coberta puramente).
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const fonteHook = fs.readFileSync(
  path.join(ROOT, "src/hooks/useConflitoEmpresaEmAgendamento.ts"),
  "utf8",
);

test("useConflitoEmpresaEmAgendamento: delega a decisão para a função pura central, nunca reimplementa a comparação à mão", () => {
  assert.match(fonteHook, /encontrarConflitoUmPorEmpresa\(/);
  assert.match(fonteHook, /from "@\/lib\/crm\/conflitoEmpresa"/);
});

test("useConflitoEmpresaEmAgendamento: a consulta busca contatos da MESMA empresa, no MESMO novoStatus, excluindo o PRÓPRIO contato — nunca todos os contatos nem outra empresa", () => {
  assert.match(fonteHook, /\.eq\("empresa_id",\s*params\.empresaId\)/);
  assert.match(fonteHook, /\.eq\("status",\s*params\.novoStatus\)/);
  assert.match(fonteHook, /\.neq\("id",\s*params\.contatoId\)/);
});

test("useConflitoEmpresaEmAgendamento: uma falha na checagem (rede/RLS) segue sem o aviso — nunca bloqueia a transição normal (nunca é uma trava de integridade)", () => {
  const corpoCatch = fonteHook.slice(
    fonteHook.indexOf("} catch"),
    fonteHook.indexOf("} finally") + 1,
  );
  assert.match(
    corpoCatch,
    /prosseguir\(\)/,
    "erro na checagem precisa seguir para prosseguir(), nunca travar",
  );
  assert.doesNotMatch(
    corpoCatch,
    /\bthrow\b/,
    "o catch não pode relançar para fora do hook — só decide, nunca propaga erro de checagem acessória para o chamador",
  );
});

test("useConflitoEmpresaEmAgendamento: 'Cancelar' nunca persiste nada — só descarta o estado pendente, nunca chama prosseguir()", () => {
  const inicio = fonteHook.indexOf("function cancelar()");
  const corpo = fonteHook.slice(inicio, fonteHook.indexOf("\n  }", inicio));
  assert.doesNotMatch(corpo, /prosseguir/);
});

const ENTRYPOINTS = [
  {
    arquivo: "src/routes/contatos/index.tsx",
    rotulo: "listagem de contatos (InlineBadgeSelect de status)",
  },
  {
    arquivo: "src/routes/contatos/$id.tsx",
    rotulo: "perfil do contato (diálogo de edição + editor inline)",
    minimoOcorrencias: 2,
  },
  {
    arquivo: "src/routes/empresas/$id.tsx",
    rotulo: "página da empresa (mudarStatusContato)",
  },
  {
    arquivo: "src/routes/leads.tsx",
    rotulo: "Kanban de /leads (moverParaStatus, drag-and-drop)",
  },
  {
    arquivo: "src/components/atividades/AtividadesJanelaFixaView.tsx",
    rotulo: "Central de Atividades (mudarStatusCadencia)",
  },
];

for (const { arquivo, rotulo, minimoOcorrencias } of ENTRYPOINTS) {
  test(`${rotulo}: importa e usa useConflitoEmpresaEmAgendamento antes de aplicar a transição de status`, () => {
    const fonte = fs.readFileSync(path.join(ROOT, arquivo), "utf8");
    assert.match(
      fonte,
      /from "@\/hooks\/useConflitoEmpresaEmAgendamento"/,
      `${arquivo} precisa importar o hook central — nunca uma checagem própria duplicada`,
    );
    assert.match(
      fonte,
      /<ConflitoEmpresaDialog/,
      `${arquivo} precisa renderizar o diálogo de aviso`,
    );
    const ocorrencias = fonte.match(/\.solicitarTransicao\(/g) ?? [];
    assert.ok(
      ocorrencias.length >= (minimoOcorrencias ?? 1),
      `${arquivo} precisa chamar solicitarTransicao pelo menos ${minimoOcorrencias ?? 1}x (achou ${ocorrencias.length}) — todo caminho que muda o status para "Em agendamento" precisa passar pelo gate`,
    );
  });
}

test("a transição para 'Perdido' nunca passa pelo gate de conflito de empresa — motivo de perda é um fluxo à parte, não uma entrada em 'Em agendamento'", () => {
  // Amostragem: contatos/index.tsx é o ponto de entrada mais usado do CRM
  // para trocar status — confirma que o ramo "Perdido" continua saindo direto
  // para o MotivoPerdaDialog, sem passar por solicitarTransicao.
  //
  // Refatoração de performance (2026-09-05, memoização de linha —
  // <ContatoRow>/-ContatoRow.tsx): o `onSave` do dropdown inline agora só
  // chama `actions.onMudarStatus(c, v)`; a lógica real (o ramo "Perdido"
  // retornando ANTES de chegar em solicitarTransicao) foi relocada para o
  // handler nomeado `onMudarStatus` dentro do bundle `rowActions`, ainda em
  // index.tsx — mesmo comportamento, outro endereço no arquivo.
  const fonte = fs.readFileSync(path.join(ROOT, "src/routes/contatos/index.tsx"), "utf8");
  const inicio = fonte.indexOf("onMudarStatus: (c, v) => {");
  assert.ok(
    inicio >= 0,
    "handler onMudarStatus não encontrado — ajuste este teste se a estrutura mudou",
  );
  const fim = fonte.indexOf("}}", fonte.indexOf("conflitoEmpresa.solicitarTransicao", inicio));
  const corpo = fonte.slice(inicio, fim);
  const idxPerdido = corpo.indexOf('"Perdido"');
  const idxSolicitar = corpo.indexOf("solicitarTransicao");
  assert.ok(
    idxPerdido >= 0 && idxSolicitar >= 0 && idxPerdido < idxSolicitar,
    "o ramo 'Perdido' precisa retornar ANTES de chegar em solicitarTransicao",
  );
});
