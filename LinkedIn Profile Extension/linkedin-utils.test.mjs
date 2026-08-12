// ---------------------------------------------------------------------------
// Teste mínimo e isolado para linkedin-utils.js (desta pasta).
//
// Sem dependências novas — só node:test/node:assert/node:vm, nativos do Node
// (>= 18). Roda com: node --test "LinkedIn Profile Extension/linkedin-utils.test.mjs"
//
// linkedin-utils.js é carregado como SCRIPT CLÁSSICO dentro de um sandbox
// (node:vm), exatamente como o Chrome carrega via content_scripts/
// importScripts — não usamos require()/import porque o arquivo, de
// propósito, não tem module.exports (ver comentário no topo do arquivo:
// "Não usar import/export aqui" — isso teria que continuar valendo mesmo
// depois desta tarefa, senão quebra o carregamento sem bundler no MV3).
//
// Nenhuma chamada de rede/Supabase/chrome.* acontece aqui: linkedin-utils.js
// é puro (normalização de string + aritmética de data), sem I/O — os testes
// de rede (background.js) ficam fora deste arquivo, de propósito, para não
// exigir mock de fetch/chrome.storage (fora do escopo desta tarefa).
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const source = readFileSync(path.join(__dirname, "linkedin-utils.js"), "utf8");

// linkedin-utils.js declara STATUS_OFICIAIS/STATUS_COM_CADENCIA_AUTOMATICA com
// `const` — top-level `const`/`let` de um script clássico NÃO viram propriedade
// do objeto global (só `var`/`function` viram; mesmo comportamento no browser
// real). Uma segunda execução no MESMO contexto ainda enxerga essas ligações
// (o ambiente léxico de topo é compartilhado entre execuções no mesmo
// contexto), então copiamos para o objeto de contexto só para o teste
// conseguir inspecionar os valores — não muda nada no arquivo real.
function carregarSandbox() {
  // `URL` é global no browser/service worker (onde o arquivo roda de verdade),
  // mas node:vm só dá um contexto ECMAScript puro — precisa ser injetado à mão
  // (o Node também expõe `URL` em globalThis, então é o mesmo construtor).
  const sandbox = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(
    "this.STATUS_OFICIAIS = STATUS_OFICIAIS; this.STATUS_COM_CADENCIA_AUTOMATICA = STATUS_COM_CADENCIA_AUTOMATICA; this.STATUS_ALIASES_NORMALIZACAO = STATUS_ALIASES_NORMALIZACAO; this.PRIORIDADE_OFICIAIS = PRIORIDADE_OFICIAIS; this.MOTIVOS_PERDA = MOTIVOS_PERDA; this.MOTIVO_PERDA_LABEL = MOTIVO_PERDA_LABEL;",
    sandbox,
  );
  return sandbox;
}

test("extrairSlugLinkedin retorna só o slug, sem protocolo/domínio/query/barra final", () => {
  const { extrairSlugLinkedin } = carregarSandbox();
  assert.equal(
    extrairSlugLinkedin("https://www.linkedin.com/in/nome-pessoa/?trk=abc"),
    "nome-pessoa",
  );
  assert.equal(extrairSlugLinkedin("https://linkedin.com/in/Nome-Pessoa/"), "nome-pessoa");
  assert.equal(extrairSlugLinkedin("https://www.linkedin.com/in/nome-pessoa"), "nome-pessoa");
  assert.equal(
    extrairSlugLinkedin("https://www.linkedin.com/in/nome-pessoa#section"),
    "nome-pessoa",
  );
});

test("extrairSlugLinkedin: comportamento seguro para URL inválida/não é perfil de pessoa", () => {
  const { extrairSlugLinkedin } = carregarSandbox();
  assert.equal(extrairSlugLinkedin("https://www.linkedin.com/company/ec-projetos"), null);
  assert.equal(extrairSlugLinkedin("https://www.google.com/in/nome-pessoa"), null);
  assert.equal(extrairSlugLinkedin(""), null);
  assert.equal(extrairSlugLinkedin(null), null);
  assert.equal(extrairSlugLinkedin(undefined), null);
  assert.equal(extrairSlugLinkedin("não é uma url"), null);
});

// ---------------------------------------------------------------------------
// Reconstrução da detecção de contatos (tarefa 2026-07-19) — normalizador
// canônico robusto (decode repetido, NFKC, hífen Unicode, chave agressiva) e
// motor de resolução com pontuação de confiança. Vetores IGUAIS aos de
// "src/lib/crm/linkedinIdentity.test.ts"/"linkedinResolucao.test.ts" — as
// duas implementações precisam concordar bit a bit.
// ---------------------------------------------------------------------------

test("normalizeLinkedinUrl + extrairSlugLinkedin: todas as variações do mesmo perfil real produzem o MESMO slug canônico (achado real do bug)", () => {
  const { normalizeLinkedinUrl, extrairSlugLinkedin, calcularChaveAgressivaLinkedin } = carregarSandbox();
  const variacoes = [
    "https://www.linkedin.com/in/adilson-júnior-5941b2231/",
    "https://www.linkedin.com/in/adilson-júnior-5941b2231",
    "http://www.linkedin.com/in/adilson-júnior-5941b2231/",
    "www.linkedin.com/in/adilson-júnior-5941b2231",
    "linkedin.com/in/adilson-júnior-5941b2231",
    "https://br.linkedin.com/in/adilson-júnior-5941b2231/",
    "https://www.linkedin.com/in/adilson-júnior-5941b2231/?trk=nav_x",
    "https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231",
    "https://www.linkedin.com/in/adilson-j%2525C3%2525BAnior-5941b2231",
    "https://www.linkedin.com/in/ADILSON-JÚNIOR-5941B2231/",
    "  https://www.linkedin.com/in/adilson-júnior-5941b2231/  ",
    "https://www.linkedin.com//in//adilson-júnior-5941b2231/",
    "adilson-júnior-5941b2231",
  ];
  for (const url of variacoes) {
    assert.equal(extrairSlugLinkedin(url), "adilson-júnior-5941b2231", `variação: ${JSON.stringify(url)}`);
    assert.equal(calcularChaveAgressivaLinkedin(url), "adilsonjunior5941b2231", `variação: ${JSON.stringify(url)}`);
  }
  // Variante sem acento na origem: slug próprio, mas MESMA chave agressiva.
  assert.equal(calcularChaveAgressivaLinkedin("https://www.linkedin.com/in/ADILSON-JUNIOR-5941B2231/"), "adilsonjunior5941b2231");
  assert.notEqual(normalizeLinkedinUrl("https://www.linkedin.com/in/ADILSON-JUNIOR-5941B2231/"), null);
});

test("safeDecodeURIComponent: decodifica repetidamente até estabilizar e nunca lança em % inválido", () => {
  const { safeDecodeURIComponent } = carregarSandbox();
  assert.equal(safeDecodeURIComponent("%25C3%25BA"), "ú");
  assert.doesNotThrow(() => safeDecodeURIComponent("100% garantido"));
  assert.equal(safeDecodeURIComponent("100% garantido"), "100% garantido");
});

test("extrairAncoraAsciiSlug: escolhe o maior trecho ASCII do slug (base da correção do ILIKE em background.js)", () => {
  const { extrairAncoraAsciiSlug } = carregarSandbox();
  assert.equal(extrairAncoraAsciiSlug("adilson-júnior-5941b2231"), "nior-5941b2231");
});

test("removerTitulosAcademicosExt: remove MSc/MBA/PhD/Dr./Eng./PMP mas NUNCA Júnior/Filho/Neto/Jr.", () => {
  const { removerTitulosAcademicosExt } = carregarSandbox();
  assert.equal(removerTitulosAcademicosExt("Fabio Rodrigues, MBA, PMP®"), "Fabio Rodrigues");
  assert.equal(removerTitulosAcademicosExt("Adilson Júnior"), "Adilson Júnior");
  assert.equal(removerTitulosAcademicosExt("Pedro Souza Neto"), "Pedro Souza Neto");
});

test("nomesIguaisExt/similaridadeNomesExt: mesma régua de identidadeNome.ts", () => {
  const { nomesIguaisExt, similaridadeNomesExt } = carregarSandbox();
  assert.equal(nomesIguaisExt("Adilson Júnior", "adilson júnior"), true);
  assert.equal(nomesIguaisExt("Adilson Júnior", "Adilson Silva"), false);
  assert.equal(similaridadeNomesExt("Adilson Júnior", "Carlos Souza"), 0);
});

test("resolverContatoExt: CASO REAL (anonimizado) — LinkedIn salvo com encoding diferente é reconhecido com confiança EXATA, sem exigir revisão manual", () => {
  const { resolverContatoExt, extrairSlugLinkedin, calcularChaveAgressivaLinkedin } = carregarSandbox();
  const perfilUrl = "https://www.linkedin.com/in/usuario-junior-12345/";
  const perfil = {
    slugCanonico: extrairSlugLinkedin(perfilUrl),
    chaveComparacao: calcularChaveAgressivaLinkedin(perfilUrl),
    nome: "Usuário Júnior",
    cargo: "Analista",
    empresaTexto: "Empresa Exemplo",
  };
  const candidato = {
    id: "contato-1",
    nome: "Usuário Júnior",
    cargo: "Analista",
    linkedin: "https://www.linkedin.com/in/usuario-j%C3%BAnior-12345", // mesmo perfil, encoding diferente
    linkedinNormalizado: null,
    empresaId: "empresa-1",
    empresaNome: "Empresa Exemplo",
  };
  const decisao = resolverContatoExt(perfil, [candidato]);
  assert.equal(decisao.status, "exact_linkedin");
  assert.equal(decisao.contatoId, "contato-1");
});

test("resolverContatoExt: NUNCA confirma automaticamente por nome quando há 2+ homônimos (Seção 8/19)", () => {
  const { resolverContatoExt } = carregarSandbox();
  const perfil = { slugCanonico: null, chaveComparacao: null, nome: "Carlos Souza" };
  const decisao = resolverContatoExt(perfil, [
    { id: "a", nome: "Carlos Souza", empresaId: "e1" },
    { id: "b", nome: "Carlos Souza", empresaId: "e2" },
  ]);
  assert.equal(decisao.status, "ambiguous");
  assert.equal(decisao.contatoId, null);
});

test("resolverContatoExt: homônimo único (nome forte, sem empresa/LinkedIn) vira 'possible_match', nunca 'not_found' (Nível F)", () => {
  const { resolverContatoExt } = carregarSandbox();
  const perfil = { slugCanonico: null, chaveComparacao: null, nome: "Carlos Souza" };
  const decisao = resolverContatoExt(perfil, [{ id: "a", nome: "Carlos Souza" }]);
  assert.equal(decisao.status, "possible_match");
  assert.equal(decisao.contatoId, "a");
});

test("linkedin-utils.js continua um script clássico (sem import/export)", () => {
  assert.doesNotMatch(source, /\bimport\s+[^"'\n]*\bfrom\b/);
  assert.doesNotMatch(source, /\bexport\s+(default|const|function|class)\b/);
});

test("'Mensagem enviada' não aparece mais como opção nova em STATUS_OFICIAIS", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  assert.ok(!STATUS_OFICIAIS.includes("Mensagem enviada"));
});

test("'Segunda mensagem enviada' não aparece mais como opção nova em STATUS_OFICIAIS", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  assert.ok(!STATUS_OFICIAIS.includes("Segunda mensagem enviada"));
});

test("'Em nutrição' aparece em STATUS_OFICIAIS (substitui comercialmente 'Abordado'); '1º/2º MENSAGEM ENVIADA'/'Abordado' (extintos/legado, fundidos nele) não aparecem mais como oficiais", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  assert.ok(STATUS_OFICIAIS.includes("Em nutrição"));
  assert.ok(!STATUS_OFICIAIS.includes("Abordado"));
  assert.ok(!STATUS_OFICIAIS.includes("1º MENSAGEM ENVIADA"));
  assert.ok(!STATUS_OFICIAIS.includes("2º MENSAGEM ENVIADA"));
});

test("normalizarStatusParaExibicao reconhece as grafias antigas, incluindo os dois status extintos e 'Abordado' (registro salvo antes da atualização de dados)", () => {
  const { normalizarStatusParaExibicao } = carregarSandbox();
  assert.equal(normalizarStatusParaExibicao("Mensagem enviada"), "Em nutrição");
  assert.equal(normalizarStatusParaExibicao("Segunda mensagem enviada"), "Em nutrição");
  assert.equal(normalizarStatusParaExibicao("1º MENSAGEM ENVIADA"), "Em nutrição");
  assert.equal(normalizarStatusParaExibicao("2º MENSAGEM ENVIADA"), "Em nutrição");
  assert.equal(normalizarStatusParaExibicao("Abordado"), "Em nutrição");
  assert.equal(normalizarStatusParaExibicao("Respondeu"), "Respondeu");
});

test("normalizarStatusParaExibicao: valor desconhecido nunca é coagido para 'Não abordado' — volta como veio", () => {
  const { normalizarStatusParaExibicao } = carregarSandbox();
  assert.equal(normalizarStatusParaExibicao("Status Totalmente Novo"), "Status Totalmente Novo");
  assert.equal(normalizarStatusParaExibicao(""), "");
  assert.equal(normalizarStatusParaExibicao(null), null);
});

test("normalizarStatusParaExibicao reconhece as variações de 'Conectado' (aliases novos, ver situacao.ts); 'Não aceitou' funde para 'Convite enviado' desde a remoção de status obsoletos (2026-08-07)", () => {
  const { normalizarStatusParaExibicao } = carregarSandbox();
  assert.equal(normalizarStatusParaExibicao("Conexão aceita"), "Conectado");
  assert.equal(normalizarStatusParaExibicao("Convite recusado"), "Convite enviado");
});

test("normalizarStatusAbordagem: mesmo fallback de situacao.ts — valor vazio/desconhecido cai em 'Não conectado'", () => {
  const { normalizarStatusAbordagem } = carregarSandbox();
  assert.equal(normalizarStatusAbordagem(""), "Não conectado");
  assert.equal(normalizarStatusAbordagem(null), "Não conectado");
  assert.equal(normalizarStatusAbordagem(undefined), "Não conectado");
  assert.equal(normalizarStatusAbordagem("Status Que Não Existe"), "Não conectado");
  assert.equal(normalizarStatusAbordagem("Conexão aceita"), "Conectado");
  // "Respondeu" é AMBÍGUO (não mapeado a nenhum status novo — ver alias de
  // "Em nutrição" em situacao.ts) — cai no fallback, nunca inventa a etapa.
  assert.equal(normalizarStatusAbordagem("Respondeu"), "Não conectado");
});

test("STATUS_ALIASES_NORMALIZACAO cobre todos os status oficiais (mesma fonte de situacao.ts — nenhum status sem alias próprio, mesmo que só o valor oficial)", () => {
  const { STATUS_ALIASES_NORMALIZACAO, STATUS_OFICIAIS } = carregarSandbox();
  assert.deepEqual(Object.keys(STATUS_ALIASES_NORMALIZACAO).sort(), [...STATUS_OFICIAIS].sort());
  for (const oficial of STATUS_OFICIAIS) {
    assert.ok(
      STATUS_ALIASES_NORMALIZACAO[oficial].includes(oficial),
      `"${oficial}" deveria estar entre seus próprios aliases (round-trip)`,
    );
  }
});

test("nenhuma grafia antiga (renomeada) aparece como valor oficial em STATUS_OFICIAIS", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  for (const antigo of ["Mensagem enviada", "Segunda mensagem enviada"]) {
    assert.ok(!STATUS_OFICIAIS.includes(antigo), `"${antigo}" não deveria estar em STATUS_OFICIAIS`);
  }
});

test("'Conectado' faz parte de STATUS_OFICIAIS; 'Não aceitou'/'Respondeu'/'Em conversa' não são oficiais", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  assert.ok(STATUS_OFICIAIS.includes("Conectado"));
  assert.ok(!STATUS_OFICIAIS.includes("Não aceitou"));
  assert.ok(!STATUS_OFICIAIS.includes("Respondeu"));
  assert.ok(!STATUS_OFICIAIS.includes("Em conversa"));
  // 9 status desde a remoção de "Apresentação enviada" como opção nova
  // (2026-08-11 — funde para "Em agendamento", mesma cadência 7+7): Não
  // conectado, Convite enviado, Conectado, Em nutrição, Em agendamento,
  // Agendado, Em proposta, Perdido, Ganho.
  assert.equal(STATUS_OFICIAIS.length, 9, "régua oficial completa tem 9 status");
  assert.ok(!STATUS_OFICIAIS.includes("Apresentação enviada"), "removida como opção nova em 2026-08-11");
});

test("'Sem fit'/'Sem interesse' não existem mais em STATUS_OFICIAIS (agora são motivos de 'Perdido', não status)", () => {
  const { STATUS_OFICIAIS } = carregarSandbox();
  assert.ok(!STATUS_OFICIAIS.includes("Sem fit"));
  assert.ok(!STATUS_OFICIAIS.includes("Sem interesse"));
});

test("MOTIVOS_PERDA (extensão) tem os 11 motivos oficiais (inclui 'retornar_depois'), cada um com rótulo em MOTIVO_PERDA_LABEL — mesma fonte de situacao.ts, nenhuma lista paralela", () => {
  const { MOTIVOS_PERDA, MOTIVO_PERDA_LABEL } = carregarSandbox();
  assert.equal(MOTIVOS_PERDA.length, 11);
  assert.ok(MOTIVOS_PERDA.includes("sem_fit"));
  assert.ok(MOTIVOS_PERDA.includes("sem_resposta"));
  assert.ok(MOTIVOS_PERDA.includes("retornar_depois"));
  for (const m of MOTIVOS_PERDA) {
    assert.ok(typeof MOTIVO_PERDA_LABEL[m] === "string" && MOTIVO_PERDA_LABEL[m].length > 0, `motivo "${m}" sem rótulo`);
  }
});

test("STATUS_OFICIAIS inclui 'Em nutrição'/'Em agendamento' com cadência correta ('Em nutrição' sem cadência automática, 'Em agendamento' com +7 dias)", () => {
  const { STATUS_OFICIAIS, STATUS_COM_CADENCIA_AUTOMATICA, calcularProximoFollowupPorStatus } =
    carregarSandbox();
  assert.ok(STATUS_OFICIAIS.includes("Em nutrição"));
  assert.ok(STATUS_OFICIAIS.includes("Em agendamento"));
  assert.ok(!STATUS_COM_CADENCIA_AUTOMATICA.includes("Em nutrição"));
  assert.ok(STATUS_COM_CADENCIA_AUTOMATICA.includes("Em agendamento"));
  assert.equal(calcularProximoFollowupPorStatus("Em nutrição", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("Em agendamento", "2026-01-10"), "2026-01-17");
});

test("isStatusOficial reconhece todos os status da régua oficial", () => {
  const { STATUS_OFICIAIS, isStatusOficial } = carregarSandbox();
  assert.ok(STATUS_OFICIAIS.length > 0);
  for (const status of STATUS_OFICIAIS) {
    assert.equal(isStatusOficial(status), true, `esperava true para "${status}"`);
  }
});

test("isStatusOficial: status desconhecido tem comportamento seguro (false, sem lançar)", () => {
  const { isStatusOficial } = carregarSandbox();
  assert.equal(isStatusOficial("Status Inventado"), false);
  assert.equal(isStatusOficial(""), false);
  assert.equal(isStatusOficial(undefined), false);
  assert.equal(isStatusOficial(null), false);
});

test("calcularProximoFollowupPorStatus bate com a regra oficial do CRM (atividades.ts: +2 Convite/+7 Apresentação enviada)", () => {
  const { calcularProximoFollowupPorStatus, somarDias } = carregarSandbox();
  const base = "2026-01-10";
  assert.equal(calcularProximoFollowupPorStatus("Convite enviado", base), somarDias(base, 2));
  assert.equal(calcularProximoFollowupPorStatus("Apresentação enviada", base), somarDias(base, 7));
  // Valores literais também, para não depender só de somarDias em auto-referência.
  assert.equal(calcularProximoFollowupPorStatus("Convite enviado", base), "2026-01-12");
  assert.equal(calcularProximoFollowupPorStatus("Apresentação enviada", base), "2026-01-17");
});

test("calcularProximoFollowupPorStatus: 'Abordado' e as grafias ANTIGAS/extintas não disparam cadência automática", () => {
  const { calcularProximoFollowupPorStatus } = carregarSandbox();
  assert.equal(calcularProximoFollowupPorStatus("Abordado", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("Mensagem enviada", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("Segunda mensagem enviada", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("1º MENSAGEM ENVIADA", "2026-01-10"), null);
  assert.equal(calcularProximoFollowupPorStatus("2º MENSAGEM ENVIADA", "2026-01-10"), null);
});

test("calcularProximoFollowupPorStatus retorna null para todo status fora da cadência automática", () => {
  const { STATUS_OFICIAIS, STATUS_COM_CADENCIA_AUTOMATICA, calcularProximoFollowupPorStatus } =
    carregarSandbox();
  const foraDaCadencia = STATUS_OFICIAIS.filter((s) => !STATUS_COM_CADENCIA_AUTOMATICA.includes(s));
  assert.ok(foraDaCadencia.length > 0);
  for (const status of foraDaCadencia) {
    assert.equal(
      calcularProximoFollowupPorStatus(status, "2026-01-10"),
      null,
      `esperava null para "${status}"`,
    );
  }
});

test("calcularProximoFollowupPorStatus: status desconhecido tem comportamento seguro (null, sem lançar)", () => {
  const { calcularProximoFollowupPorStatus } = carregarSandbox();
  assert.equal(calcularProximoFollowupPorStatus("Isso não existe", "2026-01-10"), null);
});

test("aplicarRegraFollowupPorStatus: entrou na cadência automática -> retorna a nova data", () => {
  const { aplicarRegraFollowupPorStatus, somarDias } = carregarSandbox();
  const base = "2026-01-10";
  assert.equal(
    aplicarRegraFollowupPorStatus("Não abordado", "Convite enviado", base),
    somarDias(base, 2),
  );
  assert.equal(
    aplicarRegraFollowupPorStatus("Conectado", "Apresentação enviada", base),
    somarDias(base, 7),
  );
});

test("aplicarRegraFollowupPorStatus: entrar em 'Abordado' NUNCA retorna data (sem cadência automática) — e limpa a pendência de 'Convite enviado'", () => {
  const { aplicarRegraFollowupPorStatus } = carregarSandbox();
  assert.equal(aplicarRegraFollowupPorStatus("Convite enviado", "Abordado", "2026-01-10"), null);
});

test("aplicarRegraFollowupPorStatus: saiu da cadência automática -> limpa o campo (null)", () => {
  const { aplicarRegraFollowupPorStatus } = carregarSandbox();
  assert.equal(aplicarRegraFollowupPorStatus("Convite enviado", "Respondeu", "2026-01-10"), null);
  assert.equal(aplicarRegraFollowupPorStatus("Apresentação enviada", "Perdido", "2026-01-10"), null);
  assert.equal(
    aplicarRegraFollowupPorStatus("Apresentação enviada", "Sem interesse", "2026-01-10"),
    null,
  );
});

test("aplicarRegraFollowupPorStatus: troca entre dois status fora da cadência -> não mexe no campo (undefined)", () => {
  const { aplicarRegraFollowupPorStatus } = carregarSandbox();
  assert.equal(
    aplicarRegraFollowupPorStatus("Respondeu", "Reunião agendada", "2026-01-10"),
    undefined,
  );
  assert.equal(aplicarRegraFollowupPorStatus("Sem interesse", "Cliente", "2026-01-10"), undefined);
  assert.equal(aplicarRegraFollowupPorStatus(undefined, "Respondeu", "2026-01-10"), undefined);
});

test("somarDias é determinística e não muta a data de entrada", () => {
  const { somarDias } = carregarSandbox();
  const entrada = "2026-01-31";
  const a = somarDias(entrada, 2);
  const b = somarDias(entrada, 2);
  assert.equal(a, b);
  assert.equal(entrada, "2026-01-31"); // a string de entrada continua intacta
  assert.equal(a, "2026-02-02"); // virada de mês calculada corretamente
});

test("hojeISO usa fuso local, não UTC/toISOString", () => {
  const { hojeISO } = carregarSandbox();
  const agora = new Date();
  const esperado = `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, "0")}-${String(agora.getDate()).padStart(2, "0")}`;
  assert.equal(hojeISO(), esperado);
});

test("statusIndicaAbordagem: só 'Não conectado' não indica abordagem (mesma regra de isContatoIniciado)", () => {
  const { STATUS_OFICIAIS, statusIndicaAbordagem } = carregarSandbox();
  for (const status of STATUS_OFICIAIS) {
    assert.equal(statusIndicaAbordagem(status), status !== "Não conectado");
  }
});

test("manifest.json continua carregando linkedin-utils.js antes de content.js", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.content_scripts[0].js, ["linkedin-utils.js", "content.js"]);
});

// ---------------------------------------------------------------------------
// Escopo do content script — auditoria de interferência na hidratação do CRM.
// O content script deve rodar em todo o LinkedIn (necessário para detectar
// navegação SPA até um perfil — ver normalizeLinkedinUrl, que já restringe a
// EXECUÇÃO real a /in/*), mas nunca em localhost/CRM/Supabase.
// ---------------------------------------------------------------------------

/** Converte um match pattern do manifest (`https://*.linkedin.com/*`) numa regex simples. */
function padraoParaRegex(padrao) {
  const escapado = padrao.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escapado}$`);
}

function algumPadraoCasa(padroes, url) {
  return padroes.some((p) => padraoParaRegex(p).test(url));
}

test("content_scripts.matches nunca corresponde a localhost (CRM local)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  const padroes = manifest.content_scripts[0].matches;
  assert.equal(algumPadraoCasa(padroes, "http://localhost:8080/"), false);
  assert.equal(algumPadraoCasa(padroes, "http://localhost:8080/contatos"), false);
  assert.equal(algumPadraoCasa(padroes, "http://127.0.0.1:8080/"), false);
});

test("content_scripts.matches nunca corresponde ao domínio do Supabase (host_permissions ali é só para fetch do background, nunca para injeção de script)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  const padroes = manifest.content_scripts[0].matches;
  assert.equal(
    algumPadraoCasa(padroes, "https://biwzcyeziuggvnsvyyks.supabase.co/rest/v1/contatos"),
    false,
  );
  assert.ok(
    manifest.host_permissions.includes("https://biwzcyeziuggvnsvyyks.supabase.co/*"),
    "Supabase deve continuar em host_permissions (fetch do background.js)",
  );
});

test("content_scripts.matches corresponde a uma página de perfil do LinkedIn (/in/*)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  const padroes = manifest.content_scripts[0].matches;
  assert.equal(algumPadraoCasa(padroes, "https://www.linkedin.com/in/joao-silva/"), true);
});

test("content_scripts não usa <all_urls> nem http://*/ (nunca roda fora do LinkedIn)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  const padroes = manifest.content_scripts[0].matches;
  for (const p of padroes) {
    assert.ok(!p.includes("<all_urls>"), `padrão "${p}" não deveria ser <all_urls>`);
    assert.ok(/linkedin\.com/i.test(p), `padrão "${p}" deveria mencionar linkedin.com`);
  }
});

test("content_scripts roda em document_idle, nunca document_start (precisa do body pronto)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  assert.equal(manifest.content_scripts[0].run_at, "document_idle");
});

// Regressão da restauração do launcher/painel (achado da causa raiz): uma
// versão anterior removeu esta declaração ao trocar para Shadow DOM +
// fetch assíncrono de CSS — sem "css" aqui, o botão/painel nasce sem
// nenhum estilo até (e se) o fetch resolver, o que na prática equivale a
// "a extensão não aparece". content_scripts.css é aplicado pelo Chrome de
// forma síncrona e garantida, antes do content script rodar.
test("content_scripts.css declara panel.css (entrega síncrona e garantida do CSS do botão/painel)", () => {
  const manifest = JSON.parse(readFileSync(path.join(__dirname, "manifest.json"), "utf8"));
  assert.deepEqual(manifest.content_scripts[0].css, ["panel.css"]);
});

test("nenhum arquivo da extensão contém 'data-tsd-source' (não é código da extensão — ver auditoria)", () => {
  for (const arquivo of ["background.js", "content.js", "linkedin-utils.js", "options.js"]) {
    const texto = readFileSync(path.join(__dirname, arquivo), "utf8");
    assert.ok(
      !texto.includes("data-tsd-source"),
      `${arquivo} não deveria conter "data-tsd-source"`,
    );
  }
});

test("nenhum arquivo da extensão referencia document.title/document.head/favicon (nunca altera metadata da página)", () => {
  for (const arquivo of ["background.js", "content.js", "linkedin-utils.js", "options.js"]) {
    const texto = readFileSync(path.join(__dirname, arquivo), "utf8");
    assert.ok(
      !/document\.title\s*=/.test(texto),
      `${arquivo} não deveria escrever em document.title`,
    );
    assert.ok(!/document\.head\b/.test(texto), `${arquivo} não deveria referenciar document.head`);
  }
});

test("content.js nunca anexa ao document.documentElement (achado da auditoria: host deve ser filho de body)", () => {
  const texto = readFileSync(path.join(__dirname, "content.js"), "utf8");
  assert.ok(!/document\.documentElement\.appendChild/.test(texto));
});

// ---------------------------------------------------------------------------
// PRIORIDADE_OFICIAIS / isPrioridadeOficial / getRotuloReagendarCadencia —
// suporte ao painel operacional (auditoria do erro "contatos.empresa").
// ---------------------------------------------------------------------------

test("PRIORIDADE_OFICIAIS tem exatamente os 4 valores oficiais (mesma lista de constants.ts)", () => {
  const { PRIORIDADE_OFICIAIS } = carregarSandbox();
  // Spread para um array do realm principal — PRIORIDADE_OFICIAIS vem de dentro
  // do vm sandbox (Array.prototype diferente), o que faz deepEqual falhar por
  // identidade de protótipo mesmo com os mesmos valores.
  assert.deepEqual([...PRIORIDADE_OFICIAIS], ["Alta", "Média", "Baixa", "Descartar"]);
});

test("isPrioridadeOficial reconhece os 4 valores oficiais e rejeita qualquer outro", () => {
  const { isPrioridadeOficial } = carregarSandbox();
  for (const p of ["Alta", "Média", "Baixa", "Descartar"])
    assert.equal(isPrioridadeOficial(p), true);
  assert.equal(isPrioridadeOficial("Urgente"), false);
  assert.equal(isPrioridadeOficial(""), false);
  assert.equal(isPrioridadeOficial(undefined), false);
});

test("getRotuloReagendarCadencia retorna rótulo só para os status da cadência automática", () => {
  const { getRotuloReagendarCadencia, STATUS_OFICIAIS, STATUS_COM_CADENCIA_AUTOMATICA } =
    carregarSandbox();
  for (const status of STATUS_COM_CADENCIA_AUTOMATICA) {
    assert.ok(
      typeof getRotuloReagendarCadencia(status) === "string" &&
        getRotuloReagendarCadencia(status).length > 0,
    );
  }
  for (const status of STATUS_OFICIAIS) {
    if (STATUS_COM_CADENCIA_AUTOMATICA.includes(status)) continue;
    assert.equal(
      getRotuloReagendarCadencia(status),
      null,
      `"${status}" não é cadência automática — não deveria ter rótulo de reagendar`,
    );
  }
});

test("getRotuloReagendarCadencia nunca inventa prazo fora da régua oficial (status desconhecido -> null)", () => {
  const { getRotuloReagendarCadencia } = carregarSandbox();
  assert.equal(getRotuloReagendarCadencia("Status Inexistente"), null);
});

test("reagendar usa a MESMA data que calcularProximoFollowupPorStatus calcularia de novo hoje", () => {
  const {
    calcularProximoFollowupPorStatus,
    getRotuloReagendarCadencia,
    hojeISO,
    STATUS_COM_CADENCIA_AUTOMATICA,
  } = carregarSandbox();
  for (const status of STATUS_COM_CADENCIA_AUTOMATICA) {
    assert.ok(getRotuloReagendarCadencia(status)); // tem rótulo (ação disponível)
    const novaData = calcularProximoFollowupPorStatus(status, hojeISO());
    assert.match(novaData, /^\d{4}-\d{2}-\d{2}$/); // data real calculada, nunca null aqui
  }
});
