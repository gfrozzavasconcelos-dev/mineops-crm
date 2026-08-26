// ---------------------------------------------------------------------------
// Testes do núcleo do extrator (scraper-core.js) — sem rede, sem DOM real.
//
// scraper-core.js é script clássico (carregado por manifest/importScripts), sem
// import/export. Como o package.json do projeto declara "type": "module", um
// require() de .js falharia — então avaliamos o arquivo num contexto de vm,
// exatamente o mesmo padrão de "LinkedIn Profile Extension/linkedin-utils.test.mjs".
// Isso exercita literalmente o arquivo que a extensão carrega.
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fonte = readFileSync(path.join(__dirname, "scraper-core.js"), "utf8");
const core = vm.createContext({ console, URL, Set, Map, Date, module: { exports: {} } });
vm.runInContext(fonte, core, { filename: "scraper-core.js" });

const {
  scrCanonizarUrlPerfil,
  scrSlugOpaco,
  scrRemoverGrauConexao,
  scrEscolherCargo,
  scrPareceLocalizacao,
  scrEncontrarCartao,
  scrNomeDoCartao,
  scrCargoDoCartao,
  scrPareceNaoSerNome,
  scrContarCartoesProntos,
  scrLinhasDoCartao,
  scrAcharListaDePessoas,
  scrMesmaEmpresa,
  scrSlugEmpresaDaUrl,
  scrAvaliarPerfil,
  scrExtrairPerfis,
  scrDedupePorSlug,
  scrUrlPessoasDaEmpresa,
  scrUrlPessoasComKeyword,
  scrUrlTemKeyword,
  scrNomeEmpresaDaUrl,
  scrNomeEmpresaDoTitulo,
  scrNomeEmpresaDaPagina,
  scrNovaProvaFimDeLista,
  scrAvaliarProvaFimDeLista,
  scrValidarPagina,
  scrGerarTextoLeads,
  scrGerarTextoDescartes,
  scrParsearKeywords,
} = core;

// `const` de topo NÃO vai para o global do vm (só `function` vai) — constantes
// só chegam aqui pelo module.exports do próprio arquivo.
const { SCR_LEADS_CABECALHO } = core.module.exports;

// ---------------------------------------------------------------------------
// DOM falso mínimo: só o que scrEncontrarCartao/scrExtrairPerfis usam
// (parentElement, querySelectorAll('a[href*="/in/"]'), innerText, getAttribute).
// ---------------------------------------------------------------------------
function no({ href = null, texto = "", filhos = [] } = {}) {
  const elemento = {
    href,
    _texto: texto,
    filhos,
    parentElement: null,
    getAttribute: (nome) => (nome === "href" ? href : null),
    get innerText() {
      if (this.filhos.length) {
        return this.filhos
          .map((f) => f.innerText)
          .filter(Boolean)
          .join("\n");
      }
      return this._texto;
    },
    querySelectorAll: (seletor) => {
      const saida = [];
      const visitar = (n) => {
        if (n !== elemento && seletor.includes("/in/") && n.href && n.href.includes("/in/")) {
          saida.push(n);
        }
        n.filhos.forEach(visitar);
      };
      visitar(elemento);
      if (seletor.includes("/in/") && elemento.href && elemento.href.includes("/in/")) {
        saida.unshift(elemento);
      }
      return saida;
    },
  };
  filhos.forEach((f) => {
    f.parentElement = elemento;
  });
  return elemento;
}

/** Card típico da aba Pessoas: link do perfil + cargo + grau de conexão. */
function cartaoPessoa(nome, cargo, slug, extras = []) {
  return no({
    filhos: [
      no({ href: `https://www.linkedin.com/in/${slug}`, texto: nome }),
      no({ texto: "· 2º" }),
      no({ texto: cargo }),
      ...extras.map((t) => no({ texto: t })),
    ],
  });
}

// ---------------------------------------------------------------------------
// Canonização de URL — corrige a identidade instável das versões antigas
// ---------------------------------------------------------------------------

test("canoniza URL de perfil removendo querystring, barra final e subdomínio", () => {
  const casos = [
    "https://www.linkedin.com/in/joao-silva",
    "https://www.linkedin.com/in/joao-silva/",
    "https://br.linkedin.com/in/joao-silva?trk=abc&originalSubdomain=br",
    "https://www.linkedin.com/in/joao-silva/#foo",
    "/in/joao-silva",
  ];
  for (const c of casos) {
    const r = scrCanonizarUrlPerfil(c);
    assert.equal(r?.url, "https://www.linkedin.com/in/joao-silva", `falhou para ${c}`);
    assert.equal(r?.slug, "joao-silva");
  }
});

test("as 4 variações que as versões antigas tratavam como 4 pessoas dão o MESMO slug", () => {
  const slugs = new Set(
    [
      "https://www.linkedin.com/in/joao-silva",
      "https://www.linkedin.com/in/joao-silva/",
      "https://br.linkedin.com/in/joao-silva?trk=x",
      "https://www.linkedin.com/in/JOAO-SILVA",
    ].map((u) => scrCanonizarUrlPerfil(u).slug),
  );
  assert.equal(slugs.size, 1);
});

test("rejeita o que não é perfil de pessoa", () => {
  for (const u of [
    "https://www.linkedin.com/company/vale/",
    "https://www.linkedin.com/feed/",
    "https://www.linkedin.com/in/undefined",
    "https://exemplo.com/in/joao",
    "",
    null,
  ]) {
    assert.equal(scrCanonizarUrlPerfil(u), null, `deveria rejeitar ${u}`);
  }
});

test("decodifica slug com acento percent-encoded", () => {
  const r = scrCanonizarUrlPerfil("https://www.linkedin.com/in/adilson-j%C3%BAnior-5941b2231");
  assert.equal(r.slug, "adilson-júnior-5941b2231");
});

test("detecta URN opaco (identidade instável) e não confunde com nome longo real", () => {
  assert.equal(scrSlugOpaco("ACwAAAB1c2VyaWQxMjM"), true);
  assert.equal(scrSlugOpaco("acoaaabcdefghijklmno"), true);
  assert.equal(scrSlugOpaco("maria-da-conceicao-albuquerque-98765"), false);
  assert.equal(scrSlugOpaco("joao-silva"), false);
});

// ---------------------------------------------------------------------------
// Limpeza de nome e escolha de cargo
// ---------------------------------------------------------------------------

test("remove grau de conexão colado no nome", () => {
  assert.equal(scrRemoverGrauConexao("João Silva · 2º"), "João Silva");
  assert.equal(scrRemoverGrauConexao("Ana Souza • 3rd"), "Ana Souza");
  assert.equal(scrRemoverGrauConexao("Carlos Lima"), "Carlos Lima");
});

test("cargo ignora grau de conexão, botões e contadores", () => {
  const linhas = [
    "João Silva",
    "· 2º",
    "Conectar",
    "12 conexões em comum",
    "Gerente de Manutenção",
  ];
  assert.equal(scrEscolherCargo(linhas, "João Silva"), "Gerente de Manutenção");
});

test("cargo prefere o cargo real quando a localização vem antes", () => {
  const linhas = [
    "Ana Souza",
    "· 2º",
    "Belo Horizonte, Minas Gerais, Brasil",
    "Diretora de Operações",
  ];
  assert.equal(scrEscolherCargo(linhas, "Ana Souza"), "Diretora de Operações");
});

test("heurística de localização não descarta cargo que contém vírgula", () => {
  assert.equal(scrPareceLocalizacao("Belo Horizonte, Minas Gerais, Brasil"), true);
  assert.equal(scrPareceLocalizacao("Gerente de Manutenção, Vale"), false);
  assert.equal(scrPareceLocalizacao("Diretor de Operações"), false);
});

test("cargo é null quando só há lixo depois do nome", () => {
  assert.equal(scrEscolherCargo(["João Silva", "· 2º", "Conectar"], "João Silva"), null);
});

// ---------------------------------------------------------------------------
// Fronteira do card — a correção central de precisão
// ---------------------------------------------------------------------------

test("scrEncontrarCartao para ANTES de englobar um segundo perfil (não mistura vizinhos)", () => {
  const a = no({ href: "https://www.linkedin.com/in/pessoa-a", texto: "Pessoa A" });
  const cardA = no({ filhos: [a, no({ texto: "Gerente A" })] });
  const cardB = no({
    filhos: [
      no({ href: "https://www.linkedin.com/in/pessoa-b", texto: "Pessoa B" }),
      no({ texto: "Gerente B" }),
    ],
  });
  const lista = no({ filhos: [cardA, cardB] });
  void lista;

  const cartao = scrEncontrarCartao(a);
  const texto = cartao.innerText;
  assert.ok(texto.includes("Gerente A"), "deveria conter o cargo da própria pessoa");
  assert.ok(!texto.includes("Pessoa B"), "NUNCA deveria englobar o card vizinho");
  assert.ok(!texto.includes("Gerente B"));
});

test("scrEncontrarCartao sobe além de 4 níveis quando o card é mais profundo (número fixo antigo falhava)", () => {
  const a = no({ href: "https://www.linkedin.com/in/fundo", texto: "Pessoa Funda" });
  let atual = a;
  for (let i = 0; i < 6; i++) atual = no({ filhos: [atual] });
  const cardProfundo = no({ filhos: [atual, no({ texto: "Gerente de Confiabilidade" })] });
  void cardProfundo;

  const cartao = scrEncontrarCartao(a);
  assert.ok(
    cartao.innerText.includes("Gerente de Confiabilidade"),
    "com 4 níveis fixos o cargo ficaria fora do card",
  );
});

// ---------------------------------------------------------------------------
// Avaliação e rejeição de lixo
// ---------------------------------------------------------------------------

test("rejeita a linha placeholder que a v2 empurrava para todo link não casado", () => {
  const r = scrAvaliarPerfil({ nome: "—", cargo: "—", link: "https://www.linkedin.com/in/x-y" });
  assert.equal(r.ok, false);
  assert.equal(r.motivo, "NOME_PLACEHOLDER");
});

test("rejeita texto de interface capturado como nome", () => {
  for (const t of [
    "Pessoas que você talvez conheça",
    "Seguir",
    "Conectar",
    "Sign in",
    "LinkedIn",
  ]) {
    const r = scrAvaliarPerfil({ nome: t, link: "https://www.linkedin.com/in/a-b" });
    assert.equal(r.ok, false, `"${t}" deveria ser rejeitado`);
    assert.equal(r.motivo, "NOME_NAO_PESSOA");
  }
});

test("rejeita 'LinkedIn Member' (perfil fora da rede)", () => {
  const r = scrAvaliarPerfil({ nome: "LinkedIn Member", link: "https://www.linkedin.com/in/a-b" });
  assert.equal(r.motivo, "NOME_PLACEHOLDER");
});

test("aceita perfil válido e canoniza a URL no resultado", () => {
  const r = scrAvaliarPerfil({
    nome: "João Silva · 2º",
    cargo: "Gerente de Manutenção",
    link: "https://br.linkedin.com/in/joao-silva/?trk=x",
    empresa: "Vale",
  });
  assert.equal(r.ok, true);
  assert.equal(r.perfil.nome, "João Silva");
  assert.equal(r.perfil.link, "https://www.linkedin.com/in/joao-silva");
  assert.equal(r.perfil.slug, "joao-silva");
  assert.equal(r.perfil.empresa, "Vale");
});

test("cargo placeholder não invalida a pessoa, só zera o cargo", () => {
  const r = scrAvaliarPerfil({
    nome: "Rita Nunes",
    cargo: "—",
    link: "https://www.linkedin.com/in/rita",
  });
  assert.equal(r.ok, true);
  assert.equal(r.perfil.cargo, null);
});

// ---------------------------------------------------------------------------
// Extração da página inteira
// ---------------------------------------------------------------------------

test("extrai vários cards sem misturar nome de um com cargo de outro", () => {
  const raiz = no({
    filhos: [
      cartaoPessoa("João Silva", "Gerente de Manutenção", "joao-silva"),
      cartaoPessoa("Ana Souza", "Diretora de Operações", "ana-souza"),
      cartaoPessoa("Carlos Lima", "Coordenador de Logística", "carlos-lima"),
    ],
  });
  const { aceitos } = scrExtrairPerfis(raiz, { empresa: "Vale" });
  assert.equal(aceitos.length, 3);
  const porSlug = Object.fromEntries(aceitos.map((p) => [p.slug, p]));
  assert.equal(porSlug["joao-silva"].cargo, "Gerente de Manutenção");
  assert.equal(porSlug["ana-souza"].cargo, "Diretora de Operações");
  assert.equal(porSlug["carlos-lima"].cargo, "Coordenador de Logística");
  assert.ok(aceitos.every((p) => p.empresa === "Vale"));
});

test("extração separa aceitos de rejeitados e não repete o mesmo perfil", () => {
  const raiz = no({
    filhos: [
      cartaoPessoa("João Silva", "Gerente", "joao-silva"),
      cartaoPessoa("João Silva", "Gerente", "joao-silva"), // duplicado na página
      cartaoPessoa("Seguir", "Conectar", "lixo-ui"),
    ],
  });
  const { aceitos, rejeitados } = scrExtrairPerfis(raiz, {});
  assert.equal(aceitos.length, 1);
  assert.equal(rejeitados.length, 1);
  // O card só tem texto de interface ("Seguir"/"Conectar"): o resolvedor de nome
  // PULA cada fonte inválida em vez de aceitar a primeira e rejeitar depois, e
  // termina sem nome nenhum. Rejeitado de qualquer forma — o que importa é não
  // virar contato.
  assert.ok(
    ["SEM_NOME", "NOME_NAO_PESSOA"].includes(rejeitados[0].motivo),
    `motivo inesperado: ${rejeitados[0].motivo}`,
  );
});

test("extração devolve vazio sem lançar quando não há nada", () => {
  // Compara por tamanho, não deepEqual: os arrays vêm de dentro do contexto de
  // vm e têm outro Array.prototype, o que faz deepEqual estrito falhar mesmo
  // com conteúdo idêntico.
  const { aceitos, rejeitados } = scrExtrairPerfis(no({}), {});
  assert.equal(aceitos.length, 0);
  assert.equal(rejeitados.length, 0);
  const vazio = scrExtrairPerfis(null, {});
  assert.equal(vazio.aceitos.length, 0);
});

// ---------------------------------------------------------------------------
// Deduplicação entre empresas/execuções
// ---------------------------------------------------------------------------

test("dedupe por slug entre execuções, com duplicados auditáveis", () => {
  const existentes = [{ slug: "joao-silva" }];
  const { unicos, duplicados } = scrDedupePorSlug(existentes, [
    { slug: "joao-silva" },
    { slug: "ana-souza" },
    { slug: "ana-souza" },
  ]);
  // Spread para trazer o array ao realm do teste (ver nota sobre vm acima).
  assert.deepEqual([...unicos.map((p) => p.slug)], ["ana-souza"]);
  assert.equal(duplicados.length, 2);
});

// ---------------------------------------------------------------------------
// URL de empresa → aba Pessoas (bug de querystring da v3)
// ---------------------------------------------------------------------------

test("monta a URL /people/ e descarta querystring (a v3 gerava URL inválida)", () => {
  assert.equal(
    scrUrlPessoasDaEmpresa("https://www.linkedin.com/company/vale/?trk=abc"),
    "https://www.linkedin.com/company/vale/people/",
  );
  assert.equal(
    scrUrlPessoasDaEmpresa("linkedin.com/company/gerdau"),
    "https://www.linkedin.com/company/gerdau/people/",
  );
  assert.equal(
    scrUrlPessoasDaEmpresa("https://www.linkedin.com/company/vale/people/"),
    "https://www.linkedin.com/company/vale/people/",
  );
});

test("aceita school/showcase e rejeita o que não é empresa", () => {
  assert.ok(scrUrlPessoasDaEmpresa("https://www.linkedin.com/school/usp/"));
  assert.ok(scrUrlPessoasDaEmpresa("https://www.linkedin.com/showcase/algo/"));
  assert.equal(scrUrlPessoasDaEmpresa("https://www.linkedin.com/in/joao-silva"), null);
  assert.equal(scrUrlPessoasDaEmpresa("texto qualquer"), null);
  assert.equal(scrUrlPessoasDaEmpresa(""), null);
});

test("nome legível da empresa a partir do slug", () => {
  assert.equal(
    scrNomeEmpresaDaUrl("https://www.linkedin.com/company/brasil-port/people/"),
    "brasil port",
  );
  assert.equal(scrNomeEmpresaDaUrl("https://www.linkedin.com/in/joao"), null);
});

// ---------------------------------------------------------------------------
// Validação de página
// ---------------------------------------------------------------------------

test("detecta login, authwall, página vazia e página inválida", () => {
  const corpo = "x".repeat(2000);
  assert.equal(
    scrValidarPagina({ url: "https://www.linkedin.com/login", texto: corpo }).motivo,
    "LOGIN",
  );
  assert.equal(
    scrValidarPagina({ url: "https://www.linkedin.com/authwall", texto: corpo }).motivo,
    "AUTHWALL",
  );
  assert.equal(
    scrValidarPagina({ url: "https://www.linkedin.com/company/x/people/", texto: "curto" }).motivo,
    "PAGINA_VAZIA",
  );
  assert.equal(
    scrValidarPagina({
      url: "https://www.linkedin.com/company/x/people/",
      texto: "Página não encontrada " + corpo,
    }).motivo,
    "PAGINA_INVALIDA",
  );
});

test("página válida passa", () => {
  const r = scrValidarPagina({
    url: "https://www.linkedin.com/company/vale/people/",
    texto: "Pessoas na Vale " + "x".repeat(2000),
  });
  assert.equal(r.ok, true);
});

// ---------------------------------------------------------------------------
// TXT de leads/descartes (substituíram o CSV em 2026-08-20)
// ---------------------------------------------------------------------------

test("TXT neutraliza vírgula, aspas e quebra de linha dentro de um campo, sem nenhum escape RFC 4180 (formato de blocos, não CSV)", () => {
  const txt = scrGerarTextoLeads([
    {
      empresa: 'Acme, "A"',
      nome: "Linha1\nLinha2",
      cargo: "Gerente",
      link: "l",
    },
  ]);
  assert.ok(
    txt.includes('Acme, "A"'),
    "vírgula/aspas passam direto — não é CSV, não precisa escapar",
  );
  assert.ok(
    !txt.includes("Linha1\nLinha2"),
    "quebra de linha dentro do campo vira espaço, nunca linha nova",
  );
  assert.equal(
    txt.split("\n").length,
    SCR_LEADS_CABECALHO.length,
    "um bloco de um contato sempre tem 4 linhas, mesmo com \\n dentro de um campo",
  );
});

test("TXT de descartes registra motivo e detalhe", () => {
  const txt = scrGerarTextoDescartes([
    { tipo: "empresa", referencia: "u", motivo: "TIMEOUT_PASSO", detalhe: "estourou", quando: "d" },
  ]);
  assert.ok(txt.includes("TIMEOUT_PASSO"));
  assert.ok(txt.includes("Tipo\tEmpresa/URL\tMotivo\tDetalhe\tQuando"));
});

test("campos nulos/ausentes não viram 'null'/'undefined' no TXT", () => {
  const txt = scrGerarTextoLeads([{ nome: "João", cargo: null }]);
  assert.ok(!txt.includes("null"));
  assert.ok(!txt.includes("undefined"));
});

// ---------------------------------------------------------------------------
// Keywords múltiplas e saídas compiladas (TXT de leads).
// ---------------------------------------------------------------------------

test("scrParsearKeywords aceita vírgula, ponto e vírgula e linha nova, preservando a ORDEM digitada", () => {
  assert.deepEqual(
    [...scrParsearKeywords("gerente, coordenador; engenheiro")],
    ["gerente", "coordenador", "engenheiro"],
  );
  assert.deepEqual([...scrParsearKeywords("gerente\ncoordenador")], ["gerente", "coordenador"]);
});

test("scrParsearKeywords remove duplicata ignorando acento e caixa", () => {
  assert.deepEqual([...scrParsearKeywords("Gerente, gerente, GERENTE")], ["Gerente"]);
  assert.deepEqual([...scrParsearKeywords("manutenção, MANUTENCAO")], ["manutenção"]);
});

test("scrParsearKeywords vazio vira uma passada sem filtro (nunca zero passadas)", () => {
  assert.deepEqual([...scrParsearKeywords("")], [""]);
  assert.deepEqual([...scrParsearKeywords("  ,  ; ")], [""]);
  assert.deepEqual([...scrParsearKeywords(null)], [""]);
});

test("nome da empresa vem do título com acento e caixa corretos", () => {
  // O nome derivado do slug sai "norac foods"; se a empresa ainda não existe, o
  // CRM a criaria assim, em caixa baixa e sem acento.
  assert.equal(scrNomeEmpresaDoTitulo("(3) NORAC FOODS: pessoas | LinkedIn"), "NORAC FOODS");
  assert.equal(
    scrNomeEmpresaDoTitulo("MINAX Construções e Mineração: pessoas | LinkedIn"),
    "MINAX Construções e Mineração",
  );
  assert.equal(scrNomeEmpresaDoTitulo("ACME: people | LinkedIn"), "ACME");
});

test("nome da empresa preserva ':' que faz parte do nome (corta no último)", () => {
  assert.equal(
    scrNomeEmpresaDoTitulo("Grupo X: Divisão Y: pessoas | LinkedIn"),
    "Grupo X: Divisão Y",
  );
});

test("título inútil devolve null (o chamador fica com o nome do slug)", () => {
  for (const t of ["", "   ", "LinkedIn", "(1) LinkedIn", null, undefined]) {
    assert.equal(scrNomeEmpresaDoTitulo(t), null, `título ${JSON.stringify(t)}`);
  }
  assert.equal(scrNomeEmpresaDoTitulo("X".repeat(120) + ": pessoas | LinkedIn"), null);
});

// ---------------------------------------------------------------------------
// Prova de fim de lista — a decisão mais cara de errar da extensão
// ---------------------------------------------------------------------------

/** Aplica uma sequência de observações e devolve o estado final. */
function correrProva(alvo, observacoes) {
  let e = scrNovaProvaFimDeLista(alvo);
  for (const o of observacoes) e = scrAvaliarProvaFimDeLista(e, o);
  return e;
}

test("fim só é declarado depois de N checagens limpas SEGUIDAS", () => {
  const limpa = { temBotao: false, contagem: 30 };
  assert.equal(correrProva(6, Array(5).fill(limpa)).fim, false, "5 de 6 não basta");
  assert.equal(correrProva(6, Array(6).fill(limpa)).fim, true);
});

test("a contagem CRESCENDO zera a prova, mesmo sem botão (o bug relatado)", () => {
  // O primeiro lote ainda estava chegando: já havia perfil e o botão ainda não
  // tinha renderizado. A regra antiga declarava "lista esgotada" e pulava para
  // a próxima keyword com a lista pela metade.
  const e = correrProva(4, [
    { temBotao: false, contagem: 10 },
    { temBotao: false, contagem: 10 },
    { temBotao: false, contagem: 10 },
    { temBotao: false, contagem: 25 }, // cresceu: zera
  ]);
  assert.equal(e.fim, false);
  assert.equal(e.confirmacoes, 0);
  assert.equal(e.motivo, "LISTA_CRESCENDO");
});

test("o botão presente zera a prova", () => {
  const e = correrProva(3, [
    { temBotao: false, contagem: 40 },
    { temBotao: false, contagem: 40 },
    { temBotao: true, contagem: 40 },
  ]);
  assert.equal(e.fim, false);
  assert.equal(e.confirmacoes, 0);
  assert.equal(e.motivo, "BOTAO_PRESENTE");
});

test("página ainda vazia nunca conta como fim de lista", () => {
  const e = correrProva(2, [
    { temBotao: false, contagem: 0 },
    { temBotao: false, contagem: 0 },
    { temBotao: false, contagem: 0 },
  ]);
  assert.equal(e.fim, false);
  assert.equal(e.motivo, "SEM_PERFIL");
});

test("depois de crescer, a prova recomeça do zero e ainda pode concluir", () => {
  const e = correrProva(3, [
    { temBotao: false, contagem: 10 },
    { temBotao: false, contagem: 25 }, // zera
    { temBotao: false, contagem: 25 },
    { temBotao: false, contagem: 25 },
    { temBotao: false, contagem: 25 },
  ]);
  assert.equal(e.fim, true);
  assert.equal(e.maiorContagem, 25);
});

test("contagem que ENCOLHE (card reciclado) não zera a prova nem reduz o pico", () => {
  // A lista virtualizada do LinkedIn às vezes remove nós fora da viewport. Isso
  // não é sinal de lista crescendo, e não pode reiniciar a contagem.
  const e = correrProva(3, [
    { temBotao: false, contagem: 33 },
    { temBotao: false, contagem: 28 },
    { temBotao: false, contagem: 31 },
  ]);
  assert.equal(e.fim, true);
  assert.equal(e.maiorContagem, 33);
});

test("estado inicial não é fim, e alvo inválido vira 1", () => {
  assert.equal(scrNovaProvaFimDeLista(6).fim, false);
  assert.equal(scrNovaProvaFimDeLista(0).alvo, 1);
  assert.equal(scrNovaProvaFimDeLista(undefined).alvo, 1);
});

test("nome da empresa vem do DOM, não do título (o título ainda é 'LinkedIn' na extração)", () => {
  // Medido ao vivo: quando extraímos, document.title ainda é "LinkedIn"; o
  // cabeçalho da empresa já está montado. Se a ordem invertesse, a empresa
  // voltaria a sair com o nome do slug, em caixa baixa.
  const doc = {
    querySelector: (s) =>
      s === ".org-top-card-summary__title" ? { innerText: "GRAF INFRA CONSULTING" } : null,
  };
  assert.equal(scrNomeEmpresaDaPagina(doc, "LinkedIn"), "GRAF INFRA CONSULTING");
});

test("sem cabeçalho no DOM, cai para o título; sem os dois, devolve null", () => {
  const vazio = { querySelector: () => null };
  assert.equal(scrNomeEmpresaDaPagina(vazio, "(2) NORAC FOODS: pessoas | LinkedIn"), "NORAC FOODS");
  assert.equal(scrNomeEmpresaDaPagina(vazio, "LinkedIn"), null);
  assert.equal(scrNomeEmpresaDaPagina(null, "LinkedIn"), null);
});

test("querySelector que estoura não derruba a coleta", () => {
  const ruim = {
    querySelector: (s) => {
      if (s === ".org-top-card-summary__title") throw new Error("seletor inválido");
      return { innerText: "ACME S.A." };
    },
  };
  assert.equal(scrNomeEmpresaDaPagina(ruim, "LinkedIn"), "ACME S.A.");
});

test("scrGerarTextoLeads gera um bloco legível por contato, um campo rotulado por linha", () => {
  const texto = scrGerarTextoLeads([
    { nome: "João", cargo: "Gerente", empresa: "Vale", link: "l" },
  ]);
  const linhas = texto.split("\n");
  assert.equal(
    linhas.length,
    SCR_LEADS_CABECALHO.length,
    "um bloco de um contato tem exatamente 4 linhas rotuladas",
  );
  assert.equal(linhas[0], "Nome: João");
  assert.equal(linhas[1], "Cargo: Gerente");
  assert.equal(linhas[2], "Empresa: Vale");
  assert.equal(linhas[3], "LinkedIn: l");
});

test("SCR_LEADS_CABECALHO é EXATAMENTE Nome/Cargo/Empresa/LinkedIn — sem nenhuma coluna de classificação/filtro comercial (2026-08-20: extensão virou extração pura de dados)", () => {
  assert.deepEqual([...SCR_LEADS_CABECALHO], ["Nome", "Cargo", "Empresa", "LinkedIn"]);
  for (const removida of [
    "Área",
    "Senioridade",
    "Status abordagem",
    "Prioridade",
    "Canal",
    "Canais de conversa",
    "Fonte",
    "Serviço/Produto",
    "Keyword",
    "Cargo normalizado",
    "Filtro SIMUL8",
    "Termos",
    "Motivo",
  ]) {
    assert.ok(
      !SCR_LEADS_CABECALHO.includes(removida),
      `"${removida}" não pode voltar ao cabeçalho — a extensão não classifica/filtra mais nada`,
    );
  }
});

test("scrGerarTextoLeads: um bloco por perfil, campos na ordem nome/cargo/empresa/link, blocos separados por linha em branco", () => {
  const texto = scrGerarTextoLeads([
    {
      nome: "João",
      cargo: "Gerente de Operações",
      empresa: "Vale",
      link: "https://linkedin.com/in/joao",
    },
    {
      nome: "Maria",
      cargo: "Analista de Planejamento",
      empresa: "Vale",
      link: "https://linkedin.com/in/maria",
    },
  ]);
  assert.equal(
    texto,
    "Nome: João\nCargo: Gerente de Operações\nEmpresa: Vale\nLinkedIn: https://linkedin.com/in/joao" +
      "\n\n" +
      "Nome: Maria\nCargo: Analista de Planejamento\nEmpresa: Vale\nLinkedIn: https://linkedin.com/in/maria",
  );
});

// ---------------------------------------------------------------------------
// REGRA COMERCIAL DEFINITIVA (2026-08-11, ampliada em 2026-08-20): todo
// contato raspado com sucesso vai para o TXT — nenhum cargo, ausência de
// e-mail/telefone ou "confiança" de classificação pode tirar alguém da lista.
// scrGerarTextoLeads nunca filtra (sempre foi um .map, nunca um .filter) —
// estes testes travam contra regressão futura.
// ---------------------------------------------------------------------------

test("todo perfil da lista aparece no TXT, qualquer que seja o cargo (RH, Marketing, Jurídico, estágio, cargo vazio)", () => {
  const perfis = [
    { nome: "Ana", cargo: "Analista de RH", empresa: "X", link: "l1" },
    { nome: "Bruno", cargo: "Estagiário de Marketing", empresa: "X", link: "l2" },
    { nome: "Carla", cargo: "Advogada", empresa: "X", link: "l3" },
    { nome: "Diego", cargo: "", empresa: "X", link: "l4" },
    { nome: "Elis", cargo: null, empresa: "X", link: "l5" },
    { nome: "Fábio", cargo: "cargo nunca visto em lugar nenhum", empresa: "X", link: "l6" },
  ];
  const txt = scrGerarTextoLeads(perfis);
  const blocos = txt.split("\n\n");
  assert.equal(blocos.length, perfis.length, "um bloco por perfil, nenhum descartado");
  for (const p of perfis) {
    assert.ok(txt.includes(p.nome), `"${p.nome}" precisa aparecer no TXT`);
  }
});

test("ausência de e-mail/telefone não exclui o contato do TXT (esses campos nem existem mais no formato)", () => {
  const txt = scrGerarTextoLeads([
    { nome: "Sem contato", cargo: "Analista", empresa: "X", link: "l" },
  ]);
  assert.ok(txt.includes("Sem contato"));
});

test("scrGerarTextoLeads não tem nenhum caminho de filtro/gating — é sempre um map 1:1", () => {
  const n = 25;
  const perfis = Array.from({ length: n }, (_, i) => ({
    nome: `Pessoa ${i}`,
    cargo: i % 2 === 0 ? "Diretor de Operações" : "Recursos Humanos",
    empresa: "X",
    link: `l${i}`,
  }));
  const blocos = scrGerarTextoLeads(perfis).split("\n\n");
  assert.equal(blocos.length, n, "N blocos, mesmo com cargos comercialmente divergentes");
});

test("scrGerarTextoLeads neutraliza TAB/quebra dentro de um campo (nunca quebra o bloco em linhas extras)", () => {
  const texto = scrGerarTextoLeads([
    { nome: "João\tSilva", cargo: "Gerente\nOperações", empresa: "X", link: "l" },
  ]);
  const linhas = texto.split("\n");
  assert.equal(
    linhas.length,
    SCR_LEADS_CABECALHO.length,
    "um bloco de um contato sempre tem 4 linhas, nunca mais",
  );
  assert.equal(linhas[0], "Nome: João Silva");
  assert.equal(linhas[1], "Cargo: Gerente Operações");
});

test("scrGerarTextoLeads de lote vazio traz string vazia (nenhum bloco)", () => {
  assert.equal(scrGerarTextoLeads([]), "");
});

// ---------------------------------------------------------------------------
// Injeção de fórmula (CSV/formula injection, OWASP) — cargo/empresa vêm de
// perfis públicos do LinkedIn, fora do nosso controle; um valor começando com
// =, +, - ou @ vira fórmula/comando executável se o TXT for colado numa
// célula de Excel/Sheets. scrGerarTextoLeads precisa neutralizar isso sem
// alterar o texto de valores legítimos.
// ---------------------------------------------------------------------------

test("scrGerarTextoLeads neutraliza valor começando com '=' (ex.: fórmula de planilha)", () => {
  const texto = scrGerarTextoLeads([{ nome: "A", cargo: "=SUM(A1:A2)", empresa: "X", link: "l" }]);
  assert.equal(texto.split("\n")[1], "Cargo: '=SUM(A1:A2)");
});

test("scrGerarTextoLeads neutraliza valor começando com '+' (ex.: '+cmd|...')", () => {
  const texto = scrGerarTextoLeads([
    { nome: "A", cargo: "X", empresa: "+cmd|'/practice'!A1", link: "l" },
  ]);
  assert.equal(texto.split("\n")[2], "Empresa: '+cmd|'/practice'!A1");
});

test("scrGerarTextoLeads neutraliza valor começando com '-' (ex.: '-1+2')", () => {
  const texto = scrGerarTextoLeads([{ nome: "-1+2", cargo: "X", empresa: "X", link: "l" }]);
  assert.equal(texto.split("\n")[0], "Nome: '-1+2");
});

test("scrGerarTextoLeads neutraliza valor começando com '@' (ex.: função DDE do Excel)", () => {
  const texto = scrGerarTextoLeads([
    { nome: "A", cargo: "X", empresa: "X", link: "@SUM(1+1)*cmd|' /C calc'!A1" },
  ]);
  assert.equal(texto.split("\n")[3], "LinkedIn: '@SUM(1+1)*cmd|' /C calc'!A1");
});

test("scrGerarTextoLeads NUNCA prefixa texto normal (nome/cargo/empresa comuns não ganham apóstrofo)", () => {
  const texto = scrGerarTextoLeads([
    { nome: "João da Silva", cargo: "Diretor-Geral", empresa: "Empresa & Cia", link: "l" },
  ]);
  const linhas = texto.split("\n");
  assert.equal(linhas[0], "Nome: João da Silva");
  assert.equal(
    linhas[1],
    "Cargo: Diretor-Geral",
    "hífen NO MEIO do texto não é injeção — só no início",
  );
  assert.equal(linhas[2], "Empresa: Empresa & Cia");
});

test("scrGerarTextoLeads: espaço antes do caractere especial também é neutralizado (trim acontece antes da checagem)", () => {
  const texto = scrGerarTextoLeads([{ nome: "  =2+2", cargo: "X", empresa: "X", link: "l" }]);
  assert.equal(texto.split("\n")[0], "Nome: '=2+2");
});

test("scrGerarTextoLeads: null/undefined nunca quebram a neutralização (viram string vazia, sem apóstrofo)", () => {
  const texto = scrGerarTextoLeads([{ nome: null, cargo: undefined, empresa: "X", link: "l" }]);
  const linhas = texto.split("\n");
  assert.equal(linhas[0], "Nome: ");
  assert.equal(linhas[1], "Cargo: ");
});

test("scrGerarTextoLeads: texto com acento/Unicode legítimo começando com caractere não-ASCII nunca é prefixado", () => {
  const texto = scrGerarTextoLeads([
    { nome: "Ángel Muñoz", cargo: "Engenheiro", empresa: "Ñ Corp", link: "l" },
  ]);
  const linhas = texto.split("\n");
  assert.equal(linhas[0], "Nome: Ángel Muñoz");
  assert.equal(linhas[2], "Empresa: Ñ Corp");
});

test("scrGerarTextoDescartes também neutraliza injeção de fórmula (TSV real — cada campo é uma célula própria)", () => {
  const txt = scrGerarTextoDescartes([
    {
      tipo: "REJEITADO",
      referencia: '=HYPERLINK("http://evil")',
      motivo: "X",
      detalhe: "d",
      quando: "2026-08-26",
    },
  ]);
  const linhaDados = txt.split("\n")[1];
  assert.equal(linhaDados.split("\t")[1], '\'=HYPERLINK("http://evil")');
});

// ---------------------------------------------------------------------------
// Escopo da lista de pessoas e trava de integridade de empresa.
// Ambos vieram de bugs encontrados rodando na página REAL da GRAF INFRA
// CONSULTING, com sessão logada.
// ---------------------------------------------------------------------------

/** Nó com suporte a closest()/querySelector, para exercitar o escopo por <li>. */
function noEstruturado({ tag = "div", classe = "", href = null, texto = "", filhos = [] } = {}) {
  const el = {
    tagName: tag.toUpperCase(),
    className: classe,
    href,
    _texto: texto,
    filhos,
    parentElement: null,
    getAttribute: (n) => (n === "href" ? href : null),
    get innerText() {
      if (this.filhos.length) {
        return this.filhos
          .map((f) => f.innerText)
          .filter(Boolean)
          .join("\n");
      }
      return this._texto;
    },
    closest(sel) {
      let x = this;
      while (x) {
        if (sel === "li" && x.tagName === "LI") return x;
        if (sel.startsWith("div.") && x.tagName === "DIV" && x.className.includes(sel.slice(4)))
          return x;
        x = x.parentElement;
      }
      return null;
    },
    querySelector(sel) {
      return el.querySelectorAll(sel)[0] || null;
    },
    querySelectorAll(sel) {
      const out = [];
      const bate = (n) => {
        if (sel.includes("/in/")) return Boolean(n.href && n.href.includes("/in/"));
        if (sel === "li") return n.tagName === "LI";
        if (sel.startsWith("div."))
          return n.tagName === "DIV" && n.className.includes(sel.slice(4));
        if (sel === "main") return n.tagName === "MAIN";
        return false;
      };
      const visitar = (n) => {
        if (n !== el && bate(n)) out.push(n);
        n.filhos.forEach(visitar);
      };
      visitar(el);
      return out;
    },
  };
  filhos.forEach((f) => {
    f.parentElement = el;
  });
  return el;
}

function itemDePessoa(nome, cargo, slug) {
  return noEstruturado({
    tag: "li",
    filhos: [
      noEstruturado({ tag: "a", href: `https://www.linkedin.com/in/${slug}`, texto: "" }),
      noEstruturado({ texto: nome }),
      noEstruturado({ texto: "Conexão de 2º grau" }),
      noEstruturado({ texto: "· 2º" }),
      noEstruturado({ texto: cargo }),
      noEstruturado({ texto: "Conectar" }),
    ],
  });
}

test("card de pessoa é delimitado pelo <li>, não por contagem de níveis", () => {
  const li = itemDePessoa("Luiz Dalmolin", "Head de Dados", "luiz-dalmolin");
  const ancora = li.querySelectorAll('a[href*="/in/"]')[0];
  const cartao = scrEncontrarCartao(ancora);
  assert.equal(cartao.tagName, "LI");
});

test("escopo ignora link de perfil no cabeçalho da empresa (bug real: 'X trabalha aqui')", () => {
  // Reproduz o que a página real tem: um link de perfil no cabeçalho, FORA da
  // lista, cujo card engolia o bloco inteiro da empresa.
  const cabecalho = noEstruturado({
    tag: "section",
    classe: "org-top-card",
    filhos: [
      noEstruturado({
        tag: "a",
        href: "https://www.linkedin.com/in/marcelotardivo",
        texto: "Marcelo trabalha aqui",
      }),
      noEstruturado({
        texto: "Atividades de consultoria em gestão empresarial Rio de Janeiro, RJ",
      }),
      noEstruturado({ texto: "11-50 funcionários" }),
    ],
  });
  const lista = noEstruturado({
    tag: "div",
    classe: "scaffold-finite-scroll__content",
    filhos: [
      noEstruturado({
        tag: "ul",
        filhos: [
          itemDePessoa("Ana Souza", "Diretora de Operações", "ana-souza"),
          itemDePessoa("Thais Cosso", "Gerente de Projeto", "thais-cosso"),
        ],
      }),
    ],
  });
  const doc = noEstruturado({ tag: "main", filhos: [cabecalho, lista] });

  const escopo = scrAcharListaDePessoas(doc);
  assert.equal(escopo.className, "scaffold-finite-scroll__content");

  const { aceitos } = scrExtrairPerfis(doc, { empresa: "graf" });
  const slugs = [...aceitos.map((p) => p.slug)].sort();
  assert.deepEqual(slugs, ["ana-souza", "thais-cosso"]);
  assert.ok(
    !aceitos.some((p) => (p.cargo || "").includes("funcionários")),
    "cargo nunca pode vir do bloco da empresa",
  );
});

test("nome vem da primeira linha do card quando a âncora não tem texto (caso real do LinkedIn atual)", () => {
  const lista = noEstruturado({
    tag: "div",
    classe: "scaffold-finite-scroll__content",
    filhos: [
      noEstruturado({
        tag: "ul",
        filhos: [itemDePessoa("Rodrigo P.", "Diretor Executivo", "rodrigo-p")],
      }),
    ],
  });
  const { aceitos } = scrExtrairPerfis(lista, {});
  assert.equal(aceitos.length, 1);
  assert.equal(aceitos[0].nome, "Rodrigo P.");
  assert.equal(aceitos[0].cargo, "Diretor Executivo");
});

test("scrMesmaEmpresa trava a coleta quando a SPA navega para outra empresa", () => {
  const esperada = "https://www.linkedin.com/company/graf-infra-consulting/people/";
  assert.equal(
    scrMesmaEmpresa(esperada, "https://www.linkedin.com/company/graf-infra-consulting/people/"),
    true,
  );
  assert.equal(
    scrMesmaEmpresa(esperada, "https://www.linkedin.com/company/graf-infra-consulting/"),
    true,
  );
  // O caso REAL observado ao vivo:
  assert.equal(
    scrMesmaEmpresa(esperada, "https://www.linkedin.com/company/globaltalentconsulting/"),
    false,
  );
  assert.equal(scrMesmaEmpresa(esperada, "https://www.linkedin.com/feed/"), false);
});

test("scrMesmaEmpresa sem referência não bloqueia (nada a comparar)", () => {
  assert.equal(scrMesmaEmpresa(null, "https://www.linkedin.com/company/x/"), true);
  assert.equal(scrMesmaEmpresa("", "qualquer"), true);
});

test("scrSlugEmpresaDaUrl aceita company/school/showcase e ignora querystring", () => {
  assert.equal(scrSlugEmpresaDaUrl("https://www.linkedin.com/company/Vale/?trk=x"), "vale");
  assert.equal(scrSlugEmpresaDaUrl("https://www.linkedin.com/school/usp/people/"), "usp");
  assert.equal(scrSlugEmpresaDaUrl("https://www.linkedin.com/in/joao"), null);
});

// ---------------------------------------------------------------------------
// Perfil sem vanity URL: MARCA, nunca descarta.
// Medido na página real da GRAF: 4 de 35 perfis (11%) eram descartados por
// "slug opaco", todos pessoas reais com nome e cargo. Perder lead é pior do que
// arriscar duplicata — e a importação do CRM ainda passa pelo resolvedor de 4
// níveis.
// ---------------------------------------------------------------------------

test("perfil com URN interno é ACEITO e marcado, nunca descartado", () => {
  const r = scrAvaliarPerfil({
    nome: "João Victor Bertoli Barbosa",
    cargo: "Engenheiro",
    link: "https://www.linkedin.com/in/ACoAAEdaTGABntsw04czvRXe9tbAObp2rcRn5x4",
  });
  assert.equal(r.ok, true, "pessoa real não pode ser descartada por causa da URL");
  assert.equal(r.perfil.identidadeInstavel, true);
  assert.equal(r.perfil.nome, "João Victor Bertoli Barbosa");
});

test("vanity URL longa sem hífen NÃO é confundida com URN (falso positivo real corrigido)", () => {
  // Caso real: Leonardo Rodriguez Bertan, slug de 30 chars e nenhum hífen, era
  // classificado como opaco e saía da coleta.
  assert.equal(scrSlugOpaco("leonardobertanfinancialanalyst"), false);
  const r = scrAvaliarPerfil({
    nome: "Leonardo Rodriguez Bertan",
    cargo: "Consultoria Técnica",
    link: "https://www.linkedin.com/in/leonardobertanfinancialanalyst",
  });
  assert.equal(r.ok, true);
  assert.equal(r.perfil.identidadeInstavel, false);
});

test("scrSlugOpaco reconhece os URNs reais observados e não pega nome comum", () => {
  for (const s of [
    "acoaaedatgabntsw04czvrxe9tbaobp2rcrn5x4",
    "acoaacqvwp0bf4143yosnipbqxynya2w3iypv6u",
    "acoaabyujeub0bdgs3gihsvdemtpchamoobnqw4",
  ]) {
    assert.equal(scrSlugOpaco(s), true, `${s} deveria ser URN`);
  }
  for (const s of [
    "joao-silva",
    "leonardobertanfinancialanalyst",
    "maria-da-conceicao-albuquerque-98765",
    "acordi-carla",
    "nelmaga",
  ]) {
    assert.equal(scrSlugOpaco(s), false, `${s} NÃO deveria ser URN`);
  }
});

// ---------------------------------------------------------------------------
// Nome e cargo por FONTE DEDICADA.
// Medido na página real da GRAF: 35/35 cards têm
// `.artdeco-entity-lockup__title` (nome) e `.artdeco-entity-lockup__subtitle`
// (cargo), com zero divergência. Adivinhar pela ordem das linhas falhava
// enquanto o card ainda montava — 3 cards vieram com o selo "Fornece serviços"
// no lugar do nome.
// ---------------------------------------------------------------------------

function cartaoComLockup(nome, cargo) {
  const titulo = noEstruturado({ classe: "artdeco-entity-lockup__title", texto: nome });
  const subtitulo = noEstruturado({ classe: "artdeco-entity-lockup__subtitle", texto: cargo });
  return noEstruturado({
    tag: "li",
    filhos: [
      noEstruturado({ tag: "a", href: "https://www.linkedin.com/in/pessoa-x", texto: "" }),
      titulo,
      subtitulo,
    ],
  });
}

test("nome e cargo saem dos elementos dedicados do card", () => {
  const li = cartaoComLockup("Thais Cosso", "Gerente de Projeto");
  const a = li.querySelectorAll('a[href*="/in/"]')[0];
  const linhas = scrLinhasDoCartao(li);
  assert.equal(scrNomeDoCartao(li, a, linhas), "Thais Cosso");
  assert.equal(scrCargoDoCartao(li, linhas, "Thais Cosso"), "Gerente de Projeto");
});

test("selo 'Fornece serviços' NUNCA vira nome (caso real observado)", () => {
  assert.equal(
    scrPareceNaoSerNome("Fornece serviços - Suporte administrativo, Suporte técnico"),
    true,
  );
  assert.equal(scrPareceNaoSerNome("Provides services - Design"), true);
  assert.equal(scrPareceNaoSerNome("Assinou para receber notificações da página"), true);
  assert.equal(scrPareceNaoSerNome("Thais Cosso"), false);
});

test("sem os elementos dedicados, cai na heurística de linhas (LinkedIn renomear classe não quebra)", () => {
  const li = itemDePessoa("Ana Souza", "Diretora de Operações", "ana-souza");
  const a = li.querySelectorAll('a[href*="/in/"]')[0];
  const linhas = scrLinhasDoCartao(li);
  assert.equal(scrNomeDoCartao(li, a, linhas), "Ana Souza");
  assert.equal(scrCargoDoCartao(li, linhas, "Ana Souza"), "Diretora de Operações");
});

test("card cujo nome ainda não renderizou não vira contato com nome de selo", () => {
  const li = noEstruturado({
    tag: "li",
    filhos: [
      noEstruturado({ tag: "a", href: "https://www.linkedin.com/in/quem-sabe", texto: "" }),
      noEstruturado({ texto: "Fornece serviços - Gestão de projetos, Arquitetura" }),
    ],
  });
  const a = li.querySelectorAll('a[href*="/in/"]')[0];
  assert.equal(scrNomeDoCartao(li, a, scrLinhasDoCartao(li)), "");
});

test("scrContarCartoesProntos distingue card montado de card sem nome ainda", () => {
  const pronto = cartaoComLockup("Ana Souza", "Diretora");
  const naoPronto = noEstruturado({
    tag: "li",
    filhos: [noEstruturado({ tag: "a", href: "https://www.linkedin.com/in/ainda-nao", texto: "" })],
  });
  const lista = noEstruturado({
    tag: "div",
    classe: "scaffold-finite-scroll__content",
    filhos: [noEstruturado({ tag: "ul", filhos: [pronto, naoPronto] })],
  });
  const r = scrContarCartoesProntos(lista);
  assert.equal(r.total, 2);
  assert.equal(r.prontos, 1, "card sem nome não pode contar como pronto");
});

test("scrContarCartoesProntos: lista toda montada tem prontos === total", () => {
  const lista = noEstruturado({
    tag: "div",
    classe: "scaffold-finite-scroll__content",
    filhos: [
      noEstruturado({
        tag: "ul",
        filhos: [cartaoComLockup("A A", "Gerente"), cartaoComLockup("B B", "Diretor")],
      }),
    ],
  });
  const r = scrContarCartoesProntos(lista);
  assert.equal(r.total, r.prontos);
});

// ---------------------------------------------------------------------------
// Filtro via URL (?keywords=). Medido na página real da GRAF, logado:
//   sem filtro -> 35 perfis | ?keywords=engenheiro -> 9 | ?keywords=gerente -> 9
//   e ZERO engenheiros vazando ao trocar de keyword (isolamento por construção).
// Substitui digitar no campo de busca, o que eliminou: esperar o campo aparecer
// (até 12s), setter nativo + Enter, espera pela lista trocar, e a recarga entre
// keywords.
// ---------------------------------------------------------------------------

test("monta a URL de Pessoas já filtrada pela keyword", () => {
  assert.equal(
    scrUrlPessoasComKeyword("https://www.linkedin.com/company/vale/", "gerente"),
    "https://www.linkedin.com/company/vale/people/?keywords=gerente",
  );
  // A querystring da entrada é descartada; só a keyword entra.
  assert.equal(
    scrUrlPessoasComKeyword("https://www.linkedin.com/company/vale/?trk=x", "coordenador"),
    "https://www.linkedin.com/company/vale/people/?keywords=coordenador",
  );
});

test("keyword com acento e espaço é codificada corretamente na URL", () => {
  const u = scrUrlPessoasComKeyword("linkedin.com/company/x", "gerente de manutenção");
  assert.equal(
    u,
    "https://www.linkedin.com/company/x/people/?keywords=gerente%20de%20manuten%C3%A7%C3%A3o",
  );
});

test("sem keyword, a URL fica sem querystring (raspa todos os funcionários)", () => {
  assert.equal(
    scrUrlPessoasComKeyword("linkedin.com/company/x", ""),
    "https://www.linkedin.com/company/x/people/",
  );
  assert.equal(scrUrlPessoasComKeyword("nao-e-empresa", "gerente"), null);
});

test("scrUrlTemKeyword confirma o filtro pela URL, ignorando acento e caixa", () => {
  const u = "https://www.linkedin.com/company/x/people/?keywords=Gerente";
  assert.equal(scrUrlTemKeyword(u, "gerente"), true);
  assert.equal(scrUrlTemKeyword(u, "coordenador"), false);
  const acento = "https://www.linkedin.com/company/x/people/?keywords=manuten%C3%A7%C3%A3o";
  assert.equal(scrUrlTemKeyword(acento, "manutencao"), true);
});

test("scrUrlTemKeyword: sem keyword não há o que conferir; URL sem filtro reprova", () => {
  assert.equal(scrUrlTemKeyword("https://www.linkedin.com/company/x/people/", ""), true);
  assert.equal(scrUrlTemKeyword("https://www.linkedin.com/company/x/people/", "gerente"), false);
  assert.equal(scrUrlTemKeyword("lixo", "gerente"), false);
});

// ---------------------------------------------------------------------------
// TXT no formato EXATO de extração pura, em blocos legíveis (2026-08-20,
// reescrito no mesmo dia — ver comentário de scrGerarTextoLeads em
// scraper-core.js). Ordem e nomes dos campos não podem mudar sem quebrar a
// leitura/importação manual do arquivo.
// ---------------------------------------------------------------------------

// Contrato revisado em 2026-08-05: SEM "Área" e SEM "Senioridade". Quem
// classifica é o CRM, na importação — um valor no arquivo VENCERIA a
// inferência e congelaria no banco a conclusão de um espelho desatualizado.

test("bloco do TXT tem EXATAMENTE Nome/Cargo/Empresa/LinkedIn, nesta ordem", () => {
  const linhas = scrGerarTextoLeads([
    { nome: "A", empresa: "X", cargo: "Gerente", link: "l1" },
  ]).split("\n");
  assert.deepEqual(
    linhas.map((l) => l.split(":")[0]),
    ["Nome", "Cargo", "Empresa", "LinkedIn"],
  );
});

test("TXT é texto puro, sem BOM e sem campo Observações", () => {
  const txt = scrGerarTextoLeads([{ nome: "A", empresa: "X", cargo: "Gerente", link: "l1" }]);
  assert.notEqual(txt.charCodeAt(0), 0xfeff);
  assert.ok(!txt.includes("Observa"));
});

test("um bloco por contato, um bloco para cada perfil coletado", () => {
  const txt = scrGerarTextoLeads([
    { nome: "A", empresa: "X", cargo: "Gerente", link: "l1" },
    { nome: "B", empresa: "X", cargo: "Diretor", link: "l2" },
    { nome: "C", empresa: "X", cargo: "Coordenador", link: "l3" },
  ]);
  const blocos = txt.split("\n\n");
  assert.equal(blocos.length, 3);
  assert.ok(blocos[0].startsWith("Nome: A"));
  assert.ok(blocos[2].startsWith("Nome: C"));
});

test("o TXT NÃO tem campo Área nem Senioridade — a extensão não classifica mais nada", () => {
  const bloco = scrGerarTextoLeads([{ nome: "A", empresa: "X", cargo: "Gerente", link: "l1" }]);
  assert.ok(!bloco.includes("Área"), "Área não pertence mais ao contrato");
  assert.ok(!bloco.includes("Senioridade"), "Senioridade não pertence mais ao contrato");
});

test("campo LinkedIn traz a URL normalizada do perfil", () => {
  const p = scrAvaliarPerfil({
    nome: "João",
    cargo: "Gerente",
    link: "https://br.linkedin.com/in/joao-silva/?trk=x",
  }).perfil;
  const linhaLinkedIn = scrGerarTextoLeads([p])
    .split("\n")
    .find((l) => l.startsWith("LinkedIn: "));
  assert.equal(linhaLinkedIn, "LinkedIn: https://www.linkedin.com/in/joao-silva");
});

test("vírgula e aspas no conteúdo passam direto — não há escape de CSV para desalinhar", () => {
  const txt = scrGerarTextoLeads([
    { nome: "Ana, Souza", empresa: "X", cargo: 'Coord "PMO"', link: "l" },
  ]);
  const linhas = txt.split("\n");
  assert.equal(linhas.length, 4, "vírgula/aspas no conteúdo não podem criar linha extra");
  assert.equal(linhas[0], "Nome: Ana, Souza");
  assert.equal(linhas[1], 'Cargo: Coord "PMO"');
});

test("nenhum campo de classificação/filtro comercial entra no TXT", () => {
  const bloco = scrGerarTextoLeads([{ nome: "A", empresa: "X", cargo: "Gerente", link: "l1" }]);
  for (const proibida of [
    "resultado_filtro",
    "termos_inclusao",
    "motivo",
    "cargo_normalizado",
    "Status abordagem",
    "Prioridade",
    "Serviço/Produto",
  ]) {
    assert.ok(!bloco.includes(proibida), `${proibida} não pertence mais ao formato`);
  }
});
