// ---------------------------------------------------------------------------
// EXTRAÇÃO DO PERFIL DO LINKEDIN — contra FIXTURES de DOM.
//
// Lacuna que este arquivo fecha: `content.test.mjs` sempre SUBSTITUI
// `extractLinkedinProfileData` por um stub. O extrator real — heading mais
// alto, fronteira da section, exclusão pela linha de "Dados de contato",
// heurística do texto mais longo, prioridade de /company/ sobre badge — nunca
// tinha sido exercitado por nenhum teste. Ele só era verificado abrindo o
// LinkedIn logado e olhando.
//
// Aqui o extrator roda de verdade contra um DOM mínimo montado a partir de uma
// descrição declarativa. Sem jsdom: o mini-DOM implementa exatamente as APIs
// que o extrator usa (querySelector/querySelectorAll, getBoundingClientRect,
// textContent, children, closest, parentElement, getAttribute) — mesma
// convenção de `elementoFake` já usada no projeto.
//
// PRINCÍPIO QUE OS TESTES PROTEGEM: o DOM fornece SINAIS; quem resolve a
// identidade é o CRM. Quando o cabeçalho não permite afirmar algo com
// segurança, o campo volta VAZIO — nunca um palpite. Um nome errado vira
// contato duplicado; uma empresa errada vira vínculo errado. Vazio o operador
// corrige em dois segundos.
//
// Rodar: node --test "LinkedIn Profile Extension/extracao-fixtures.test.mjs"
// ---------------------------------------------------------------------------

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import vm from "node:vm";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const linkedinUtilsSource = readFileSync(path.join(__dirname, "linkedin-utils.js"), "utf8");
const contentSource = readFileSync(path.join(__dirname, "content.js"), "utf8");

// ---------------------------------------------------------------------------
// Mini-DOM
// ---------------------------------------------------------------------------

/**
 * Monta um nó a partir da descrição declarativa:
 *   { tag, texto?, top?, href?, ariaLabel?, filhos? }
 *
 * `top` é a coordenada vertical que `getBoundingClientRect().top` devolve — é
 * assim que o extrator ordena o cabeçalho e corta tudo abaixo da linha de
 * "Dados de contato". Um nó sem `top` herda 0, que o extrator trata como "não
 * visível" e descarta (mesma regra do navegador para elemento oculto).
 */
function criarNo(desc, pai = null) {
  const filhos = (desc.filhos || []).map((f) => criarNo(f));
  const no = {
    tagName: String(desc.tag || "div").toUpperCase(),
    parentElement: pai,
    children: filhos,
    _top: typeof desc.top === "number" ? desc.top : 0,
    _left: typeof desc.left === "number" ? desc.left : 0,
    _texto: desc.texto || "",
    _attrs: {
      ...(desc.href !== undefined ? { href: desc.href } : {}),
      ...(desc.ariaLabel !== undefined ? { "aria-label": desc.ariaLabel } : {}),
    },
    getAttribute(nome) {
      return Object.prototype.hasOwnProperty.call(this._attrs, nome) ? this._attrs[nome] : null;
    },
    getBoundingClientRect() {
      return { top: this._top, left: this._left };
    },
    get textContent() {
      // Igual ao DOM real: concatena o texto de toda a subárvore.
      if (!this.children.length) return this._texto;
      return this.children.map((c) => c.textContent).join(" ");
    },
    /** Todos os descendentes (não inclui o próprio nó), em pré-ordem. */
    _descendentes() {
      const saida = [];
      for (const f of this.children) {
        saida.push(f);
        saida.push(...f._descendentes());
      }
      return saida;
    },
    querySelectorAll(seletor) {
      const todos = this._descendentes();
      if (seletor === "*") return todos;
      const tags = seletor.split(",").map((s) => s.trim().toUpperCase());
      return todos.filter((n) => tags.includes(n.tagName));
    },
    querySelector(seletor) {
      return this.querySelectorAll(seletor)[0] || null;
    },
    closest(seletor) {
      const alvo = seletor.toUpperCase();
      let atual = this;
      while (atual) {
        if (atual.tagName === alvo) return atual;
        atual = atual.parentElement;
      }
      return null;
    },
  };
  for (const f of filhos) f.parentElement = no;
  return no;
}

/** Documento com `main` (ou só `body`, para simular DOM sem <main>). */
function criarDocumento(descRaiz, { semMain = false } = {}) {
  const raiz = criarNo(descRaiz);
  const corpo = criarNo({ tag: "body", filhos: [] });
  corpo.children = [raiz];
  raiz.parentElement = corpo;
  return {
    body: corpo,
    querySelector(seletor) {
      if (seletor === "main") return semMain ? null : corpo.querySelector("main");
      return corpo.querySelector(seletor);
    },
    readyState: "complete",
    addEventListener: () => {},
    createElement: () => criarNo({ tag: "div" }),
    getElementById: () => null,
    documentElement: { appendChild: () => {} },
  };
}

/**
 * Compara CONTEUDO. `deepEqual` direto falha aqui: o objeto devolvido nasce
 * dentro do `vm` e tem outro prototipo, entao a comparacao estrutural recusa
 * dois objetos identicos.
 */
function assertCamposVazios(r, rotulo) {
  assert.equal(r.nome, "", `${rotulo}: nome deveria ser vazio`);
  assert.equal(r.cargo, "", `${rotulo}: cargo deveria ser vazio`);
  assert.equal(r.empresa, "", `${rotulo}: empresa deveria ser vazia`);
}

function extrairDe(descRaiz, opcoes = {}) {
  const sandbox = {
    URL: globalThis.URL,
    location: { href: "https://www.linkedin.com/in/perfil-teste" },
    document: criarDocumento(descRaiz, opcoes),
    window: { addEventListener: () => {} },
    chrome: {
      runtime: {
        sendMessage: (_m, cb) => cb({ ok: false, code: "NETWORK_ERROR" }),
        lastError: undefined,
        onMessage: { addListener: () => {} },
        getManifest: () => ({ version: "1.0.0" }),
      },
      storage: { local: { get: () => {}, set: () => {} } },
    },
    setInterval: () => 0,
    clearInterval: () => {},
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
  vm.createContext(sandbox);
  vm.runInContext(linkedinUtilsSource, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(contentSource, sandbox, { filename: "content.js" });
  vm.runInContext("this.__extrair = extractLinkedinProfileData;", sandbox);
  return sandbox.__extrair();
}

// ---------------------------------------------------------------------------
// Fixtures — cada uma é uma FORMA de cabeçalho que o LinkedIn realmente serve
// ---------------------------------------------------------------------------

/** Cabeçalho completo, o caso comum. */
const PERFIL_NORMAL = {
  tag: "main",
  filhos: [
    {
      tag: "section",
      filhos: [
        { tag: "h1", texto: "Joana Ribeiro", top: 100 },
        { tag: "div", texto: "Gerente de Operações na Mineradora Alfa", top: 130 },
        { tag: "a", href: "/company/mineradora-alfa/", texto: "Mineradora Alfa", top: 160 },
        { tag: "span", texto: "Belo Horizonte, Minas Gerais, Brasil", top: 190 },
        { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        { tag: "span", texto: "500+ conexões", top: 210 },
      ],
    },
  ],
};

const PERFIL_INGLES = {
  tag: "main",
  filhos: [
    {
      tag: "section",
      filhos: [
        { tag: "h1", texto: "John Carter", top: 100 },
        { tag: "div", texto: "Operations Manager at Alpha Mining", top: 130 },
        { tag: "a", href: "/company/alpha-mining/", texto: "Alpha Mining", top: 160 },
        { tag: "span", texto: "Denver, Colorado, United States", top: 190 },
        { tag: "a", href: "/overlay/contact-info/", texto: "Contact info", top: 190 },
      ],
    },
  ],
};

const PERFIL_ESPANHOL = {
  tag: "main",
  filhos: [
    {
      tag: "section",
      filhos: [
        { tag: "h1", texto: "María Fernández", top: 100 },
        { tag: "div", texto: "Gerente de Operaciones en Minera Beta", top: 130 },
        { tag: "a", href: "/company/minera-beta/", texto: "Minera Beta", top: 160 },
        { tag: "span", texto: "Santiago, Región Metropolitana, Chile", top: 190 },
        { tag: "a", href: "/overlay/contact-info/", texto: "Información de contacto", top: 190 },
      ],
    },
  ],
};

// ---------------------------------------------------------------------------
// Caso comum e idiomas
// ---------------------------------------------------------------------------

test("perfil normal: nome, cargo e empresa completos", () => {
  const r = extrairDe(PERFIL_NORMAL);
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.cargo, "Gerente de Operações na Mineradora Alfa");
  assert.equal(r.empresa, "Mineradora Alfa");
});

test("o mesmo cabeçalho em português, inglês e espanhol extrai igual", () => {
  // A extração não pode depender do idioma da interface: o rótulo de "Dados de
  // contato" muda em cada uma, e é ele que delimita o fim do cabeçalho.
  const pt = extrairDe(PERFIL_NORMAL);
  const en = extrairDe(PERFIL_INGLES);
  const es = extrairDe(PERFIL_ESPANHOL);
  for (const r of [pt, en, es]) {
    assert.ok(r.nome, "nome vazio");
    assert.ok(r.cargo, "cargo vazio");
    assert.ok(r.empresa, "empresa vazia");
  }
  assert.equal(en.empresa, "Alpha Mining");
  assert.equal(es.empresa, "Minera Beta");
  // E a localização NUNCA vira cargo, em nenhum idioma.
  assert.ok(!pt.cargo.includes("Belo Horizonte"));
  assert.ok(!en.cargo.includes("Denver"));
  assert.ok(!es.cargo.includes("Santiago"));
});

// ---------------------------------------------------------------------------
// Ausências — cada campo é independente
// ---------------------------------------------------------------------------

test("cargo ausente não impede nome e empresa", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.empresa, "Alfa");
});

test("empresa ausente devolve VAZIO — nunca inventa a partir do cargo", () => {
  // "Gerente de Operações" não vira empresa. Inventar aqui criaria uma empresa
  // inexistente no CRM no primeiro cadastro.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente de Operações", top: 130 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.cargo, "Gerente de Operações");
  assert.equal(r.empresa, "", "empresa precisa ficar vazia, não deduzida do cargo");
});

test("nome incompleto é extraído como está, sem completar", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana", top: 100 },
          { tag: "div", texto: "Analista", top: 130 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana");
});

test("cabeçalho vazio devolve os três campos vazios, sem lançar", () => {
  const r = extrairDe({ tag: "main", filhos: [{ tag: "section", filhos: [] }] });
  assertCamposVazios(r, "cabecalho vazio");
});

// ---------------------------------------------------------------------------
// DOM alterado / parcial / authwall
// ---------------------------------------------------------------------------

test("authwall (sem <main>, sem heading de perfil) não inventa nada", () => {
  const r = extrairDe(
    {
      tag: "div",
      filhos: [
        { tag: "h1", texto: "Entrar no LinkedIn", top: 0 },
        { tag: "div", texto: "Faça login para ver este perfil", top: 0 },
      ],
    },
    { semMain: true },
  );
  // top 0 = não visível: nenhum candidato sobrevive.
  assertCamposVazios(r, "authwall");
});

test("DOM ainda carregando (nenhum heading) devolve vazio em vez de lixo", () => {
  const r = extrairDe({ tag: "main", filhos: [{ tag: "div", texto: "carregando…", top: 50 }] });
  assertCamposVazios(r, "DOM carregando");
});

test("conteúdo parcial: nome já renderizado, resto ainda não", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [{ tag: "section", filhos: [{ tag: "h1", texto: "Joana Ribeiro", top: 100 }] }],
  });
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.cargo, "");
  assert.equal(r.empresa, "");
});

test("DOM alterado: nome em <h2> em vez de <h1> continua sendo achado", () => {
  // O extrator considera h1 E h2, e escolhe o mais alto — resiste a uma
  // troca de tag do LinkedIn sem virar extração vazia.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h2", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente de Operações", top: 130 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
});

test("sem <section>: o extrator cai no elemento-pai e ainda funciona", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      { tag: "h1", texto: "Joana Ribeiro", top: 100 },
      { tag: "div", texto: "Gerente de Operações na Alfa", top: 130 },
      { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.empresa, "Alfa");
});

test("heading acima da dobra (top 0) é ignorado — pega o do perfil", () => {
  // Barra de navegação do LinkedIn costuma trazer headings ocultos/no topo.
  const r = extrairDe({
    tag: "main",
    filhos: [
      { tag: "h1", texto: "LinkedIn", top: 0 },
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
});

// Bug real (2026-08-21, perfil de Salatiel Ferreira Junior): um heading de
// verdade (<h2>) de um card da BARRA LATERAL ("Conheça perfis Premium") tinha
// `top` MENOR que o nome real — a barra lateral fica ao LADO do cabeçalho
// (mesma altura ou mais alta), não abaixo dele, então "topo mais alto"
// sozinho escolhia o card errado como nome. A coluna principal do perfil
// sempre tem o menor `left` da página; a barra lateral sempre fica bem mais
// à direita — por isso `left` decide o empate que `top` sozinho não resolve.
test("heading de card da BARRA LATERAL com top menor que o do perfil é ignorado (left maior = coluna errada)", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "aside",
        left: 700,
        filhos: [
          { tag: "h2", texto: "Conheça perfis Premium", top: 20, left: 700 },
          { tag: "span", texto: "Alana Maiumy", top: 50, left: 700 },
        ],
      },
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Salatiel Ferreira Junior", top: 100, left: 0 },
          { tag: "div", texto: "Engenheiro Mecânico", top: 130, left: 0 },
          {
            tag: "a",
            href: "/overlay/contact-info/",
            texto: "Dados de contato",
            top: 190,
            left: 0,
          },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Salatiel Ferreira Junior");
  assert.notEqual(r.nome, "Conheça perfis Premium");
});

// ---------------------------------------------------------------------------
// Elementos duplicados e múltiplos cargos
// ---------------------------------------------------------------------------

test("texto duplicado no cabeçalho não vira dois candidatos", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente de Operações", top: 130 },
          { tag: "div", texto: "Gerente de Operações", top: 135 },
          { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.cargo, "Gerente de Operações");
  assert.equal(r.empresa, "Alfa");
});

test("múltiplos cargos na mesma linha são preservados inteiros", () => {
  // Nunca truncar: o classificador de área usa o texto completo, e "|" separa
  // funções que mudam a área inferida.
  const cargo = "Gerente de Operações | Planejamento de Lavra | Projetos";
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: cargo, top: 130 },
          { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.cargo, cargo);
});

test("dois badges de empresa: vence o link /company/, não o texto solto", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente de Operações", top: 130 },
          { tag: "span", texto: "Consultoria Independente", top: 150 },
          { tag: "a", href: "/company/mineradora-alfa/", texto: "Mineradora Alfa", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.empresa, "Mineradora Alfa");
});

// ---------------------------------------------------------------------------
// Fronteira da linha de "Dados de contato"
// ---------------------------------------------------------------------------

test("tudo ABAIXO da linha de contato é descartado", () => {
  // Sem esse corte, "500+ conexões" ou o texto do botão vira cargo.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente", top: 130 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
          {
            tag: "div",
            texto: "Perfil aprimorado com Premium — texto promocional muito mais longo que o cargo",
            top: 240,
          },
        ],
      },
    ],
  });
  assert.equal(r.cargo, "Gerente", "texto abaixo da linha de contato virou cargo");
});

test("sem link de contato, o cabeçalho inteiro é considerado", () => {
  // Degradação aceitável: perde-se o corte, não a extração.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Gerente de Operações na Alfa", top: 130 },
          { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
  assert.equal(r.empresa, "Alfa");
});

// ---------------------------------------------------------------------------
// Instituição de ensino nunca vira empresa
// ---------------------------------------------------------------------------

test("badge de escola não vira empresa nem cargo, mesmo sendo o texto mais longo", () => {
  // Caso real (perfil de Satya Nadella): o badge da escola é mais longo que o
  // cargo e venceria a heurística de "texto mais longo".
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Chairman and CEO at Alfa", top: 130 },
          {
            tag: "span",
            texto: "The University of Chicago Booth School of Business",
            top: 165,
          },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.cargo, "Chairman and CEO at Alfa");
  assert.notEqual(r.empresa, "The University of Chicago Booth School of Business");
});

test("link /school/ nunca é devolvido como empresa", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro", top: 100 },
          { tag: "div", texto: "Estudante", top: 130 },
          { tag: "a", href: "/school/ufmg/", texto: "UFMG", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.empresa, "", "instituição de ensino não é empresa");
});

// ---------------------------------------------------------------------------
// Grau de conexão
// ---------------------------------------------------------------------------

test("grau de conexão embutido no nome é removido", () => {
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Joana Ribeiro · 2º", top: 100 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Joana Ribeiro");
});

// ---------------------------------------------------------------------------
// O DOM dá sinais; o CRM resolve a identidade
// ---------------------------------------------------------------------------

test("o extrator NUNCA resolve identidade — devolve só os três campos", () => {
  // Se um dia ele passar a devolver contatoId, terá acoplado a identidade ao
  // DOM instável do LinkedIn, que é exatamente o que a arquitetura evita:
  // quem decide "este perfil é este contato" é resolverContato, com evidência.
  const r = extrairDe(PERFIL_NORMAL);
  assert.deepEqual(Object.keys(r).sort(), ["cargo", "empresa", "nome"]);
});

test("dados insuficientes não produzem nenhuma associação automática", () => {
  // Sem nome, o nível 3/4 do reconhecimento (nome+empresa e nome-só) não tem
  // insumo — e o extrator não inventa um para preencher.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [{ tag: "div", texto: "Gerente de Operações", top: 130 }],
      },
    ],
  });
  assert.equal(r.nome, "");
});

test("conflito DOM x CRM não é resolvido aqui: o extrator só relata o DOM", () => {
  // O nome visível pode divergir do cadastrado (mudança de nome, apelido). O
  // extrator devolve o que está na página; quem pesa isso contra o cadastro é
  // resolverContato, que registra o conflito em vez de escolher sozinho.
  const r = extrairDe({
    tag: "main",
    filhos: [
      {
        tag: "section",
        filhos: [
          { tag: "h1", texto: "Jô Ribeiro", top: 100 },
          { tag: "a", href: "/company/alfa/", texto: "Alfa", top: 160 },
          { tag: "a", href: "/overlay/contact-info/", texto: "Dados de contato", top: 190 },
        ],
      },
    ],
  });
  assert.equal(r.nome, "Jô Ribeiro");
});
