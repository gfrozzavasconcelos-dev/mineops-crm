// ---------------------------------------------------------------------------
// Tarefa de 2026-08-13 (duas partes) — cobertura dedicada dos cenários que
// ainda não tinham asserção própria:
//
// PARTE A — remoção de "Abordado" como status: a régua oficial já não tinha
// mais "Abordado" e a normalização já existia ANTES desta tarefa (ver
// reestruturacaoReguaComercial.test.ts, indicadores.test.ts) — aqui cobrimos
// só o que faltava: Empresas e Contatos usando a MESMA régua com legado, e a
// invariância do KPI "Contatos abordados" sob o backfill Abordado->Em nutrição
// (script: scripts/backfill-abordado-para-em-nutricao.ts, executado com 116
// contatos convertidos, histórico gravado 116/116 — ver relatório da tarefa).
//
// PARTE B — nova função do raio ("Registrar interação"): taxonomia de Tipo
// reformulada (12 valores oficiais), separação Tipo/Canal/Resultado,
// compatibilidade com dado antigo, e a correção do bug em que o raio ficava
// bloqueado por não achar o responsável do USUÁRIO logado mesmo com o
// CONTATO tendo responsável — a validação passou a viver só no salvar
// (/interacoes), nunca na abertura do formulário.
//
// Não duplica: modeloComercial.test.ts (vocabulário/derivação já cobertos),
// registrarInteracao.test.ts (ACOES_RAPIDAS/idempotência já cobertos),
// indicadores.test.ts (contatoAlcancouAbordagemBI/calcularContatosAbordados
// já cobertos para o caso "Abordado" isolado).
//
// Rodar: npx tsx --test src/lib/crm/removerAbordadoERaioInteracao.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  STATUS_ABORDAGEM_OFICIAIS,
  normalizarStatusAbordagem,
  getOpcoesStatusComLegado,
  isComunicacaoAtivaEnviada,
} from "./situacao";
import {
  contatoAlcancouAbordagemBI,
  calcularContatosAbordados,
  type SequenciaContato,
} from "./indicadores";
import {
  TIPOS_INTERACAO_OFICIAIS,
  TIPO_INTERACAO,
  RESULTADO_INTERACAO,
  RESULTADOS_POR_TIPO,
  resultadosParaTipo,
  TIPOS_INTERACAO_GENERICOS,
  LABEL_EVENTO_COMERCIAL,
} from "./constants";
import {
  TIPOS_POS_ABORDAGEM,
  TIPOS_COMUNICACAO_AMBIGUA,
  getOpcoesTipoInteracaoComLegado,
  derivarModeloComercial,
  rotuloTipoInteracao,
} from "./modeloComercial";
import { prepararRegistroInteracao } from "./registrarInteracao";

const RAIZ = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(RAIZ, ...p), "utf8");

// ---------------------------------------------------------------------------
// PARTE A — status "Abordado" removido, mesma régua em Empresas e Contatos.
// ---------------------------------------------------------------------------

test("'Abordado' não é mais status oficial em nenhum lugar — Empresas e Contatos leem a MESMA régua oficial+legado", () => {
  assert.ok(!(STATUS_ABORDAGEM_OFICIAIS as readonly string[]).includes("Abordado" as never));
  // As duas telas precisam chamar a MESMA função (getOpcoesStatusComLegado) —
  // nunca uma lista de status redigitada à parte, ou as duas régua divergem
  // silenciosamente no dia em que uma delas for editada e a outra não.
  const empresas = ler("src", "routes", "empresas", "$id.tsx");
  const contatos = ler("src", "routes", "contatos", "index.tsx");
  assert.match(
    empresas,
    /getOpcoesStatusComLegado/,
    "empresas/$id.tsx precisa usar getOpcoesStatusComLegado",
  );
  assert.match(
    contatos,
    /getOpcoesStatusComLegado/,
    "contatos/index.tsx precisa usar getOpcoesStatusComLegado",
  );
});

test("getOpcoesStatusComLegado nunca deixa o Select em branco para um contato com status 'Abordado' ainda não convertido", () => {
  const opcoes = getOpcoesStatusComLegado("Abordado");
  assert.ok(
    opcoes.includes("Abordado"),
    "precisa aparecer a opção atual, mesmo fora da lista oficial",
  );
  assert.ok(
    !STATUS_ABORDAGEM_OFICIAIS.includes("Abordado" as never),
    "mas 'Abordado' continua fora da lista OFICIAL",
  );
});

test("KPI 'Contatos abordados': o binário é IDÊNTICO para 'Abordado' (legado) e 'Em nutrição' (pós-backfill) — a conversão não muda a métrica", () => {
  // Prova direta de "sem duplicar contagem": se o backfill mudasse o
  // resultado da métrica, contatos convertidos apareceriam/desapareceriam do
  // KPI só por causa da migração de dado — o que nunca pode acontecer.
  assert.equal(isComunicacaoAtivaEnviada("Abordado"), isComunicacaoAtivaEnviada("Em nutrição"));
  assert.equal(isComunicacaoAtivaEnviada("Abordado"), true);
  assert.equal(contatoAlcancouAbordagemBI("Abordado"), contatoAlcancouAbordagemBI("Em nutrição"));
  assert.equal(contatoAlcancouAbordagemBI("Abordado"), true);
});

test("calcularContatosAbordados: contagem TOTAL é igual antes e depois do backfill, para os MESMOS contatos", () => {
  const seq = (
    contatoId: string,
    eventos: { status: string; data: string }[],
  ): SequenciaContato => ({
    contatoId,
    statusAtual: eventos[eventos.length - 1].status,
    eventos,
  });

  // Cenário "antes": um contato já nascido em nutrição + um ainda com o
  // status legado "Abordado" (ainda não convertido).
  const antes = [
    { id: "c1", status: "Em nutrição" },
    { id: "c2", status: "Abordado" },
  ];
  const sequenciasAntes = new Map([
    ["c1", seq("c1", [{ status: "Em nutrição", data: "2026-07-01" }])],
    ["c2", seq("c2", [{ status: "Abordado", data: "2026-07-02" }])],
  ]);

  // Cenário "depois": mesmos dois contatos, ambos já convertidos para "Em
  // nutrição" pelo backfill — nenhum "Abordado" restante.
  const depois = [
    { id: "c1", status: "Em nutrição" },
    { id: "c2", status: "Em nutrição" },
  ];
  const sequenciasDepois = new Map([
    ["c1", seq("c1", [{ status: "Em nutrição", data: "2026-07-01" }])],
    ["c2", seq("c2", [{ status: "Em nutrição", data: "2026-07-02" }])],
  ]);

  const desde = new Date("2026-01-01");
  const ate = new Date("2026-12-31");
  const rAntes = calcularContatosAbordados(antes, sequenciasAntes, desde, ate);
  const rDepois = calcularContatosAbordados(depois, sequenciasDepois, desde, ate);

  assert.equal(rAntes.totalSnapshot, 2);
  assert.equal(
    rDepois.totalSnapshot,
    rAntes.totalSnapshot,
    "o backfill não pode mudar o total — mesmos contatos, mesma contagem",
  );
  assert.equal(rAntes.noPeriodo, rDepois.noPeriodo);
  assert.equal(rAntes.semDataConhecida, rDepois.semDataConhecida);
});

// ---------------------------------------------------------------------------
// PARTE B — taxonomia de Tipo reformulada (Tipo/Canal/Resultado separados).
// ---------------------------------------------------------------------------

test("TIPOS_INTERACAO_OFICIAIS tem exatamente os 12 valores pedidos, na ordem pedida", () => {
  assert.deepEqual(
    TIPOS_INTERACAO_OFICIAIS.map((o) => o.label),
    [
      "Convite de conexão",
      "Abordagem inicial",
      "Follow-up",
      "Resposta recebida",
      "Envio de material",
      "Ligação",
      "Reunião",
      "Demonstração",
      "Proposta",
      "Negociação",
      "Contato de relacionamento",
      "Outro",
    ],
  );
});

test("todo valor de TIPOS_INTERACAO_OFICIAIS é aceito por TIPO_INTERACAO (nenhum Tipo novo fora do vocabulário persistido)", () => {
  for (const o of TIPOS_INTERACAO_OFICIAIS) {
    assert.ok(
      (TIPO_INTERACAO as readonly string[]).includes(o.value),
      `"${o.value}" deveria estar em TIPO_INTERACAO`,
    );
  }
});

test("os 4 canônicos relabeled têm o rótulo NOVO (Tipo passou a significar só o que aconteceu comercialmente)", () => {
  assert.equal(LABEL_EVENTO_COMERCIAL.convite_enviado, "Convite de conexão");
  assert.equal(LABEL_EVENTO_COMERCIAL.abordagem_comercial_enviada, "Abordagem inicial");
  assert.equal(LABEL_EVENTO_COMERCIAL.ligacao_realizada, "Ligação");
  assert.equal(LABEL_EVENTO_COMERCIAL.material_enviado, "Envio de material");
});

test("'Negociação' e 'Contato de relacionamento' são genéricos reconhecidos — nunca eventos canônicos novos", () => {
  assert.ok((TIPOS_INTERACAO_GENERICOS as readonly string[]).includes("Negociação"));
  assert.ok((TIPOS_INTERACAO_GENERICOS as readonly string[]).includes("Contato de relacionamento"));
  // Negociação só pode ter acontecido depois de uma abordagem comercial.
  const negociacao = derivarModeloComercial({ status: "Conectado" }, [
    { tipo: "Negociação", data: "2026-08-10" },
  ]);
  assert.equal(
    negociacao.abordagem.ocorreu,
    true,
    "Negociação deveria comprovar abordagem, como Reunião/Demonstração/Proposta",
  );
  // Contato de relacionamento é comunicação ambígua — conta no binário, nunca como abordagem direta.
  const relacionamento = derivarModeloComercial({ status: "Conectado" }, [
    { tipo: "Contato de relacionamento", data: "2026-08-10" },
  ]);
  assert.equal(
    relacionamento.abordagem.ocorreu,
    false,
    "Contato de relacionamento não é abordagem direta",
  );
  assert.equal(relacionamento.abordado, true, "mas é evidência objetiva de comunicação");
});

test("compatibilidade histórica: getOpcoesTipoInteracaoComLegado nunca deixa o Select em branco ao editar um tipo antigo fora da lista oficial nova", () => {
  for (const legado of [
    "apresentacao_enviada",
    "portfolio_enviado",
    "Mensagem LinkedIn",
    "1º MENSAGEM ENVIADA",
  ]) {
    const opcoes = getOpcoesTipoInteracaoComLegado(legado);
    assert.ok(
      opcoes.some((o) => o.value === legado),
      `"${legado}" precisa continuar selecionável ao editar`,
    );
    assert.notEqual(
      rotuloTipoInteracao(legado),
      "—",
      `"${legado}" precisa ter rótulo legível, nunca em branco`,
    );
  }
  // Um valor já oficial não ganha entrada duplicada.
  assert.equal(
    getOpcoesTipoInteracaoComLegado("convite_enviado").length,
    TIPOS_INTERACAO_OFICIAIS.length,
  );
});

test("Resultado é CONTEXTUAL por Tipo (Ligação/Reunião/Abordagem inicial/Follow-up) e cai no fallback geral para os demais", () => {
  assert.deepEqual(resultadosParaTipo("ligacao_realizada"), RESULTADOS_POR_TIPO.ligacao_realizada);
  assert.deepEqual(resultadosParaTipo("Reunião"), RESULTADOS_POR_TIPO["Reunião"]);
  assert.deepEqual(
    resultadosParaTipo("abordagem_comercial_enviada"),
    RESULTADOS_POR_TIPO.abordagem_comercial_enviada,
  );
  assert.deepEqual(resultadosParaTipo("Follow-up"), RESULTADOS_POR_TIPO["Follow-up"]);
  // Tipo sem lista própria (ex.: "Outro", "Negociação") cai no fallback geral.
  assert.deepEqual(resultadosParaTipo("Outro"), RESULTADO_INTERACAO);
  assert.deepEqual(resultadosParaTipo(null), RESULTADO_INTERACAO);
  assert.deepEqual(resultadosParaTipo(undefined), RESULTADO_INTERACAO);
});

test("RESULTADO_INTERACAO (fallback geral) passou a incluir 'Conexão aceita' e 'Portfólio solicitado'", () => {
  assert.ok((RESULTADO_INTERACAO as readonly string[]).includes("Conexão aceita"));
  assert.ok((RESULTADO_INTERACAO as readonly string[]).includes("Portfólio solicitado"));
});

// ---------------------------------------------------------------------------
// PARTE B — o raio: navegação pura, nunca bloqueia por responsável do USUÁRIO.
// ---------------------------------------------------------------------------

test("AcoesRapidasContato (o raio) só navega para /interacoes — nunca abre menu/diálogo próprio nem depende de responsável do usuário logado", () => {
  const fonte = ler("src", "components", "comercial", "AcoesRapidasContato.tsx");
  assert.match(fonte, /to:\s*"\/interacoes"/, "o raio precisa navegar para /interacoes");
  assert.match(
    fonte,
    /search:\s*\{\s*novo:\s*"1",\s*contatoId\s*\}/,
    "precisa levar novo=1 e o contatoId na URL",
  );
  assert.ok(
    !/DropdownMenu/.test(fonte),
    "o menu de ações rápidas antigo não pode mais existir aqui",
  );
  assert.ok(
    !/RegistrarInteracaoDialog/.test(fonte),
    "não pode reabrir o formulário paralelo antigo",
  );
  assert.ok(
    !/from ["']@\/hooks\/useRegistrarInteracao["']/.test(fonte),
    "o raio não pode importar o hook de responsável para ABRIR o formulário — isso é o bug antigo",
  );
});

test("RegistrarInteracaoDialog (formulário paralelo antigo) foi removido — só existe o formulário oficial de /interacoes", () => {
  assert.ok(
    !fs.existsSync(
      path.join(RAIZ, "src", "components", "comercial", "RegistrarInteracaoDialog.tsx"),
    ),
    "o arquivo do formulário paralelo precisa ter sido removido",
  );
});

test("/interacoes: a página aceita ?novo=1&contatoId=... (validateSearch) e abre 'Nova interação' automaticamente", () => {
  const fonte = ler("src", "routes", "interacoes.tsx");
  assert.match(fonte, /validateSearch/, "a rota precisa validar os query params do raio");
  assert.match(fonte, /novo\?:\s*string/, "precisa aceitar o parâmetro novo");
  assert.match(fonte, /contatoId\?:\s*string/, "precisa aceitar o parâmetro contatoId");
  assert.match(
    fonte,
    /setOpenDlg\(true\)/,
    "precisa abrir o diálogo automaticamente ao chegar pelo raio",
  );
});

test("/interacoes: a validação do responsável ao SALVAR usa a mesma regra centralizada de registrarInteracao.ts — nunca uma segunda régua duplicada", () => {
  const fonte = ler("src", "routes", "interacoes.tsx");
  assert.match(
    fonte,
    /prepararRegistroInteracao/,
    "o create precisa reaproveitar a validação centralizada, não reescrevê-la",
  );
});

test("prepararRegistroInteracao: responsável é obrigatório para SALVAR, mas isso nunca é confundido com poder ABRIR o formulário — aceita o responsável do CONTATO, não exige ser o do usuário logado", () => {
  const RESPONSAVEL_DO_CONTATO = "resp-do-contato-não-o-usuário-logado";
  const r = prepararRegistroInteracao({
    contatoId: "contato-1",
    tipo: "ligacao_realizada",
    data: "2026-08-13T10:00:00.000Z",
    responsavelId: RESPONSAVEL_DO_CONTATO,
  });
  assert.equal(
    r.ok,
    true,
    "basta HAVER um responsável confiável — não precisa ser o do usuário autenticado",
  );
  if (r.ok) assert.equal(r.payload.responsavel_id, RESPONSAVEL_DO_CONTATO);
});

test("prepararRegistroInteracao: sem responsável, o erro é claro e aponta o campo — mensagem que a UI de /interacoes exibe ao SALVAR, nunca ao abrir", () => {
  const r = prepararRegistroInteracao({
    contatoId: "contato-1",
    tipo: "ligacao_realizada",
    data: "2026-08-13T10:00:00.000Z",
    responsavelId: null,
  });
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.equal(r.campo, "responsavel");
    assert.match(r.erro, /responsável/i);
  }
});

// ---------------------------------------------------------------------------
// PARTE B — impacto no Controle BI: interacoes.tsx e AcoesRapidasContato.tsx
// continuam sem criar oportunidade/negócio; indicadores.ts continua sem ler
// a tabela interacoes (BI de contatos usa status+histórico, nunca o log de
// eventos comercial) — nenhuma duplicidade de fonte para a mesma métrica.
// ---------------------------------------------------------------------------

test("indicadores.ts (Controle BI) continua sem consultar a tabela interacoes — 'Contatos abordados' deriva de status+histórico, nunca do log de eventos", () => {
  const fonte = ler("src", "lib", "crm", "indicadores.ts");
  assert.ok(
    !/from\(["']interacoes["']\)/.test(fonte),
    "indicadores.ts não deveria passar a ler interacoes",
  );
});
