// ---------------------------------------------------------------------------
// Travas de regressão do painel (popup.js), verificadas no FONTE.
//
// O bug que motivou este arquivo: `pintar()` roda a cada 1,5s (o painel se
// atualiza em intervalo) e escrevia `campos.keyword.value = config.keyword` em
// TODA passada. Como a config só era gravada no evento `change` — que dispara ao
// SAIR do campo, não enquanto digita — cada ciclo sobrescrevia o texto em
// digitação com o valor antigo, apagando o que o usuário escrevia.
//
// Não há DOM aqui: estas asserções olham o código, para o padrão perigoso não
// voltar sem ninguém perceber. O comportamento em si foi verificado abrindo o
// popup de verdade no Chrome e digitando através de vários ciclos.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fonte = readFileSync(path.join(__dirname, "popup.js"), "utf8");

/** Sem comentários: as asserções olham código, não prosa. */
const codigo = fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

function corpoDaFuncao(nome) {
  const inicio = codigo.indexOf(`function ${nome}(`);
  assert.ok(inicio >= 0, `função ${nome} não encontrada em popup.js`);
  const i = codigo.indexOf("{", inicio);
  let nivel = 0;
  for (let j = i; j < codigo.length; j++) {
    if (codigo[j] === "{") nivel++;
    else if (codigo[j] === "}") {
      nivel--;
      if (nivel === 0) return codigo.slice(i, j + 1);
    }
  }
  throw new Error(`não foi possível delimitar ${nome}`);
}

test("pintar() NUNCA escreve nos campos de configuração (roda a cada 1,5s)", () => {
  const corpo = corpoDaFuncao("pintar");
  for (const campo of [
    "keyword",
    "esperaRolagem",
    "esperaClique",
    "maxCliques",
    "pausaEntreEmpresas",
    "esperaKeyword",
    "empresas",
  ]) {
    const padrao = new RegExp(`campos\\.${campo}\\.value\\s*=`);
    assert.ok(
      !padrao.test(corpo),
      `pintar() não pode atribuir a campos.${campo}.value — sobrescreveria o que o usuário digita`,
    );
  }
  assert.ok(
    !/campos\.abaAtiva\.checked\s*=/.test(corpo),
    "pintar() não pode reescrever o checkbox a cada ciclo",
  );
});

test("a hidratação dos campos acontece uma única vez e respeita o foco", () => {
  const corpo = corpoDaFuncao("hidratarCampos");
  assert.match(corpo, /camposHidratados/, "precisa de guarda de hidratação única");
  assert.match(
    corpo,
    /document\.activeElement/,
    "precisa evitar escrever no campo que está com foco",
  );
});

test("config é salva enquanto digita (evento input), não só no change", () => {
  assert.match(
    codigo,
    /addEventListener\(\s*["']input["']\s*,\s*agendarSalvarConfig/,
    "sem salvar no 'input', o valor guardado fica atrás do que está na tela",
  );
  assert.match(
    codigo,
    /setTimeout\([\s\S]{0,240}SCR_SALVAR_CONFIG/,
    "o salvamento deve ter debounce",
  );
});

test("lista de empresas e config usam timers de debounce SEPARADOS", () => {
  // Compartilhar o timer faria digitar num campo cancelar o salvamento pendente
  // do outro.
  assert.match(codigo, /timerSalvar/);
  assert.match(codigo, /timerRascunho/);
  const trechoRascunho = codigo.slice(
    codigo.indexOf("timerRascunho"),
    codigo.indexOf("timerRascunho") + 400,
  );
  assert.ok(
    !/clearTimeout\(timerSalvar\)/.test(trechoRascunho),
    "o listener da lista de empresas não pode limpar o timer da config",
  );
});

test("a restauração do rascunho não sobrescreve o que o usuário já digitou", () => {
  const trecho = codigo.slice(codigo.indexOf("CHAVE_RASCUNHO]"));
  assert.match(
    trecho,
    /!campos\.empresas\.value/,
    "só restaurar quando o campo estiver vazio (a leitura é assíncrona)",
  );
});

test("a tabela de conferência é renderizada só sob demanda, nunca no repaint", () => {
  // Desenhar 40 empresas × dezenas de linhas a cada 1,5s travaria o painel.
  const corpoEntregas = corpoDaFuncao("atualizarEntregas");
  assert.ok(
    !/desenharTabela\(/.test(corpoEntregas),
    "atualizarEntregas roda no ciclo de repaint — não pode desenhar a tabela",
  );
  assert.match(codigo, /data-acao="ver-empresa"/, "falta o botão que pede a tabela");
  assert.match(codigo, /acao === "ver-empresa"[\s\S]{0,80}desenharTabela\(/);
});

test("a tabela escapa TODO conteúdo vindo do LinkedIn", () => {
  // Nome/cargo vêm de página de terceiro: interpolar cru seria injeção de HTML
  // dentro do próprio painel.
  const corpo = corpoDaFuncao("desenharTabela");
  const interpolacoes = corpo.match(/\$\{[^}]*\}/g) || [];
  const brutas = interpolacoes.filter(
    (i) =>
      /\bl\.[a-z]/i.test(i) &&
      !i.includes("escaparHtml") &&
      // classeVeredito devolve nome de classe de uma lista fechada, nunca texto
      // do LinkedIn — é sanitização por construção.
      !i.includes("classeVeredito"),
  );
  assert.deepEqual(brutas, [], "todo campo do lead precisa passar por escaparHtml");
});

test("a lista de entregas usa UM listener por delegação, não um por empresa", () => {
  // Com 40 empresas, um listener por item seria recriado a cada repaint.
  assert.match(codigo, /listaEntregas["']\)\.addEventListener/);
  assert.match(codigo, /closest\(["']button\[data-acao\]["']\)/);
});
