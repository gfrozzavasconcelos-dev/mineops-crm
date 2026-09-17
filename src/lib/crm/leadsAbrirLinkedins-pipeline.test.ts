// ---------------------------------------------------------------------------
// "Abrir LinkedIns" em lotes de 10 nas colunas do Pipeline de /leads.
//
// A abertura em lote já existia nas Atividades (AtividadesJanelaFixaView →
// AbrirLinkedinsButton → linkedinBatch.ts). O pedido aqui era estender o
// MESMO mecanismo para cada etapa do Pipeline (Conectado, Não conectado,
// Convite enviado, Em nutrição, Em agendamento…), nunca criar uma segunda
// implementação — então este teste tem duas camadas:
//
//   1. AMARRAÇÃO ESTÁTICA — /leads consome o componente compartilhado e NÃO
//      tem window.open/lote próprio; a variante compacta muda só o trigger.
//   2. COMPORTAMENTO REAL — lotes de 10, sem repetir perfil na mesma
//      operação, ignorando com segurança quem não tem LinkedIn válido,
//      usando as MESMAS funções que o componente usa em produção.
//
// Rodar: npx tsx --test src/lib/crm/leadsAbrirLinkedins-pipeline.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  coletarLinkedinsUnicos,
  dividirEmLotes,
  TAMANHO_LOTE_LINKEDIN,
  type ContatoParaLinkedin,
} from "./linkedinBatch";

const fonteLeads = fs.readFileSync(path.join(process.cwd(), "src", "routes", "leads.tsx"), "utf8");
const fonteBotao = fs.readFileSync(
  path.join(process.cwd(), "src", "components", "atividades", "AbrirLinkedinsButton.tsx"),
  "utf8",
);
const fonteAtividades = fs.readFileSync(
  path.join(process.cwd(), "src", "components", "atividades", "AtividadesJanelaFixaView.tsx"),
  "utf8",
);

/** Remove comentários antes de asserções "a fonte NÃO contém X" — sem isso,
 * documentar uma decisão no código quebraria o teste que a protege (padrão já
 * usado por outros testes deste repo). */
function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

// ---------------------------------------------------------------------------
// 1. Amarração estática — reúso, nunca implementação paralela.
// ---------------------------------------------------------------------------

test("/leads importa o AbrirLinkedinsButton compartilhado (o mesmo das Atividades)", () => {
  assert.match(
    fonteLeads,
    /import\s*\{\s*AbrirLinkedinsButton\s*\}\s*from\s*"@\/components\/atividades\/AbrirLinkedinsButton"/,
  );
});

test("a coluna do Pipeline passa as linhas JÁ FILTRADAS da etapa para o componente", () => {
  assert.match(
    fonteLeads,
    /<AbrirLinkedinsButton\s+contatos=\{coluna\.linhas\}\s+compacto\s*\/>/,
    "o lote da etapa é exatamente o conjunto carregado/filtrado daquela coluna",
  );
});

test("o trigger não aparece em coluna vazia (nada de ícone morto no cabeçalho de 9 etapas)", () => {
  // Parênteses do JSX são opcionais (o Prettier os remove quando a linha
  // cabe) — a asserção não pode depender de formatação.
  assert.match(fonteLeads, /coluna\.linhas\.length\s*>\s*0\s*&&\s*\(?\s*<AbrirLinkedinsButton/);
});

test("/leads NÃO tem window.open nem divisão de lote próprios — toda a mecânica fica no componente", () => {
  const leadsSemComentarios = semComentarios(fonteLeads);
  assert.doesNotMatch(leadsSemComentarios, /window\.open/);
  assert.doesNotMatch(leadsSemComentarios, /dividirEmLotes/);
  assert.doesNotMatch(leadsSemComentarios, /TAMANHO_LOTE_LINKEDIN/);
  assert.doesNotMatch(leadsSemComentarios, /coletarLinkedinsUnicos/);
});

test("existe UM único window.open em todo o fluxo de abertura em lote (nenhuma cópia)", () => {
  const ocorrencias = fonteBotao.match(/window\.open\(/g) ?? [];
  assert.equal(ocorrencias.length, 1, "só abrirNovaAba chama window.open");
});

test("a variante `compacto` muda apenas o trigger — lotes, dedupe e diálogo continuam únicos", () => {
  assert.match(fonteBotao, /compacto\s*=\s*false/, "prop opcional, default = comportamento antigo");
  // Uma única definição de cada peça da mecânica, compartilhada pelas duas variantes.
  for (const peca of [
    /function abrirLote\(/g,
    /function abrirNovaAba\(/g,
    /function abrirTodosOsLotes\(/g,
    /coletarLinkedinsUnicos\(contatos\)/g,
  ]) {
    assert.equal((fonteBotao.match(peca) ?? []).length, 1, `${peca} deveria existir uma só vez`);
  }
});

test("as Atividades continuam usando o trigger com rótulo (sem `compacto`) — comportamento inalterado", () => {
  assert.match(fonteAtividades, /<AbrirLinkedinsButton contatos=\{contatosParaLinkedin\} \/>/);
});

test("o texto/aria do trigger é o mesmo nas duas variantes (uma constante só)", () => {
  assert.match(fonteBotao, /const TITULO_TRIGGER =/);
  assert.match(fonteBotao, /const ARIA_TRIGGER =/);
  assert.equal((fonteBotao.match(/title=\{TITULO_TRIGGER\}/g) ?? []).length, 2);
  assert.equal((fonteBotao.match(/aria-label=\{ARIA_TRIGGER\}/g) ?? []).length, 2);
});

// ---------------------------------------------------------------------------
// 2. Comportamento real — mesmas funções que o componente executa.
// ---------------------------------------------------------------------------

/** Simula as linhas de UMA coluna do Pipeline (LeadCardRow já traz `linkedin`
 * no select do card — ver COLUNAS_CARD_LEAD em useLeadsPipeline.ts). */
function linhasDaEtapa(etapa: string, qtd: number): ContatoParaLinkedin[] {
  return Array.from({ length: qtd }, (_, i) => ({
    id: `${etapa}-${i}`,
    nome: `${etapa} ${i}`,
    linkedin: `https://www.linkedin.com/in/${etapa.toLowerCase().replace(/\s+/g, "-")}-${i}`,
  }));
}

/** Reproduz a operação completa do componente: coleta → lotes → "próximo
 * lote" até o fim, devolvendo os hrefs na ordem em que window.open receberia. */
function abrirFluxoCompleto(contatos: ContatoParaLinkedin[]): {
  lotes: string[][];
  abertos: string[];
} {
  const coleta = coletarLinkedinsUnicos(contatos);
  const lotes = dividirEmLotes(coleta.validos, TAMANHO_LOTE_LINKEDIN);
  return {
    lotes: lotes.map((l) => l.map((c) => c.href)),
    abertos: lotes.flat().map((c) => c.href),
  };
}

test("mais de 10 contatos numa etapa: abre em lotes de 10, o último parcial", () => {
  const { lotes } = abrirFluxoCompleto(linhasDaEtapa("Nao conectado", 24));
  assert.deepEqual(
    lotes.map((l) => l.length),
    [10, 10, 4],
    "24 leads carregados = 10 + 10 + 4",
  );
});

test("avançar pelos lotes nunca repete um perfil já aberto na mesma operação", () => {
  const { abertos } = abrirFluxoCompleto(linhasDaEtapa("Convite enviado", 37));
  assert.equal(abertos.length, 37);
  assert.equal(new Set(abertos).size, 37, "cada href passa por window.open uma única vez");
});

test("contato sem LinkedIn válido é ignorado com segurança — nunca vira aba nem quebra o lote", () => {
  const contatos: ContatoParaLinkedin[] = [
    { id: "1", nome: "Nulo", linkedin: null },
    { id: "2", nome: "Vazio", linkedin: "   " },
    { id: "3", nome: "Lixo", linkedin: "não é url" },
    { id: "4", nome: "Outro host", linkedin: "https://example.com/in/alguem" },
    { id: "5", nome: "Esquema perigoso", linkedin: "javascript:alert(1)" },
    { id: "6", nome: "Válido", linkedin: "https://www.linkedin.com/in/valido" },
    { id: "7", nome: "Válido regional", linkedin: "br.linkedin.com/in/regional" },
  ];
  const coleta = coletarLinkedinsUnicos(contatos);
  assert.equal(coleta.validos.length, 2, "só os dois LinkedIns reais");
  assert.equal(coleta.semLinkedin, 5);
  assert.ok(
    coleta.validos.every((c) => /linkedin\.com/i.test(c.href)),
    "nenhum href fora do LinkedIn",
  );
});

test("etapa em que NINGUÉM tem LinkedIn: zero lotes, zero abas (fase 'vazio' do diálogo)", () => {
  const { lotes, abertos } = abrirFluxoCompleto([
    { id: "1", nome: "A", linkedin: null },
    { id: "2", nome: "B", linkedin: "" },
  ]);
  assert.deepEqual(lotes, []);
  assert.deepEqual(abertos, []);
});

test("mesmo perfil em dois cards da etapa (caixa diferente) conta como duplicata — abre uma vez", () => {
  const coleta = coletarLinkedinsUnicos([
    { id: "1", nome: "A", linkedin: "https://www.linkedin.com/in/mesma-pessoa" },
    { id: "2", nome: "A (dup)", linkedin: "https://WWW.LinkedIn.com/in/Mesma-Pessoa" },
  ]);
  assert.equal(coleta.validos.length, 1);
  assert.equal(coleta.duplicadosRemovidos, 1);
});

test("mudar de etapa troca o conjunto do lote — nenhuma etapa contamina a outra", () => {
  const conectado = abrirFluxoCompleto(linhasDaEtapa("Conectado", 12));
  const nutricao = abrirFluxoCompleto(linhasDaEtapa("Em nutricao", 15));
  assert.equal(conectado.abertos.length, 12);
  assert.equal(nutricao.abertos.length, 15);
  assert.equal(
    conectado.abertos.filter((h) => nutricao.abertos.includes(h)).length,
    0,
    "cada coluna abre só os seus próprios contatos",
  );
});

test("filtro ativo: o lote é exatamente o subconjunto recebido, nunca a etapa inteira", () => {
  const etapaInteira = linhasDaEtapa("Nao conectado", 30);
  // O servidor já devolve filtrado (aplicarFiltrosLeads) — aqui simulamos o
  // recorte de um responsável, e o lote tem de seguir só o recorte.
  const filtrado = etapaInteira.filter((_, i) => i % 3 === 0);
  const { abertos } = abrirFluxoCompleto(filtrado);
  assert.equal(abertos.length, 10, "30 leads, 1 em cada 3 = 10");
  assert.ok(
    abertos.every((href) => filtrado.some((c) => href.startsWith(c.linkedin!))),
    "nenhum contato de fora do filtro entrou no lote",
  );
});

test("o tamanho do lote do Pipeline é o MESMO das Atividades (uma constante única)", () => {
  assert.equal(TAMANHO_LOTE_LINKEDIN, 10);
});
