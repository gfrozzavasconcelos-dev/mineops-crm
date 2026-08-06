// ---------------------------------------------------------------------------
// EQUIVALÊNCIA entre o resolvedor do CRM (src/lib/crm/resolverContato.ts) e o
// espelho da extensão (LinkedIn Profile Extension/linkedin-utils.js,
// resolverContatoRobustoExt).
//
// Por que este teste existe: o CRM e a extensão decidem "este perfil é este
// contato?" e gravam no MESMO Supabase. Se as duas réguas divergirem, a
// extensão vincula um contato que o CRM consideraria ambíguo (ou cria uma
// duplicata que o CRM enxergaria) — e ninguém percebe até a base estar suja.
// A extensão não pode importar o TS (script clássico, sem bundler), então a
// única garantia possível é comparar as duas implementações caso a caso.
//
// Rodar: npx tsx --test src/lib/crm/resolverContato-paridade.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import fs from "node:fs";
import path from "node:path";
import {
  resolverContato,
  vinculoAutomaticoPermitido,
  type PerfilObservado,
  type ContatoCandidato,
} from "./resolverContato";

const ARQUIVO_ESPELHO = path.join(process.cwd(), "LinkedIn Profile Extension", "linkedin-utils.js");

type ResolverEspelho = (
  perfil: PerfilObservado,
  candidatos: ContatoCandidato[],
) => {
  confianca: string;
  contatoId: string | null;
  candidatos: { contatoId: string; score: number; evidencias: string[]; conflitos: string[] }[];
  exigeConfirmacao: boolean;
};

type Espelho = {
  resolver: ResolverEspelho;
  vinculoAutomaticoPermitido: (res: unknown) => boolean;
};

function carregarEspelho(): Espelho {
  const fonte = fs.readFileSync(ARQUIVO_ESPELHO, "utf8");
  // `URL` é global no service worker; node:vm dá um contexto ECMAScript puro.
  const sandbox: Record<string, unknown> = { URL: globalThis.URL };
  vm.createContext(sandbox);
  vm.runInContext(fonte, sandbox, { filename: "linkedin-utils.js" });
  vm.runInContext(
    "this.resolverContatoRobustoExt = resolverContatoRobustoExt;" +
      "this.rcVinculoAutomaticoPermitido = rcVinculoAutomaticoPermitido;",
    sandbox,
  );
  return {
    resolver: sandbox.resolverContatoRobustoExt as ResolverEspelho,
    vinculoAutomaticoPermitido: sandbox.rcVinculoAutomaticoPermitido as (r: unknown) => boolean,
  };
}

const espelho = carregarEspelho();

/**
 * Compara CONTEÚDO, nunca por deepEqual direto: objetos criados dentro do `vm`
 * têm outro protótipo e falhariam a comparação estrutural mesmo idênticos.
 */
function assertMesmaDecisao(
  perfil: PerfilObservado,
  candidatos: ContatoCandidato[],
  rotulo: string,
) {
  const ts = resolverContato(perfil, candidatos);
  const js = espelho.resolver(perfil, candidatos);

  // A política de "posso vincular sem perguntar?" também precisa bater: é ela
  // que decide se a extensão grava sozinha ou pede confirmação ao operador.
  assert.equal(
    espelho.vinculoAutomaticoPermitido(js),
    vinculoAutomaticoPermitido(ts),
    `${rotulo}: política de vínculo automático divergente`,
  );

  assert.equal(js.confianca, ts.confianca, `${rotulo}: confiança divergente`);
  assert.equal(js.contatoId, ts.contatoId, `${rotulo}: contato escolhido divergente`);
  assert.equal(
    js.exigeConfirmacao,
    ts.exigeConfirmacao,
    `${rotulo}: exigência de confirmação divergente`,
  );
  assert.equal(
    js.candidatos.length,
    ts.candidatos.length,
    `${rotulo}: número de candidatos divergente`,
  );
  for (let i = 0; i < ts.candidatos.length; i++) {
    const a = ts.candidatos[i];
    const b = js.candidatos[i];
    assert.equal(b.contatoId, a.contatoId, `${rotulo}: ordem dos candidatos divergente em ${i}`);
    // Score é ponto flutuante nas duas pontas; a decisão depende de limiares
    // (0.95, 0.7, empate < 0.05), então uma diferença mínima já muda o
    // resultado — a tolerância aqui é só ruído de representação.
    assert.ok(
      Math.abs(b.score - a.score) < 1e-9,
      `${rotulo}: score divergente em ${i} (TS ${a.score} vs extensão ${b.score})`,
    );
    assert.deepEqual(
      [...b.evidencias],
      [...a.evidencias],
      `${rotulo}: evidências divergentes em ${i}`,
    );
    assert.deepEqual(
      [...b.conflitos],
      [...a.conflitos],
      `${rotulo}: conflitos divergentes em ${i}`,
    );
  }
}

const CASOS: { rotulo: string; perfil: PerfilObservado; candidatos: ContatoCandidato[] }[] = [
  {
    rotulo: "slug idêntico",
    perfil: { linkedin: "https://www.linkedin.com/in/joao-silva", nome: "João Silva" },
    candidatos: [{ id: "1", nome: "João Silva", linkedin_normalizado: "joao-silva" }],
  },
  {
    rotulo: "slug com ?trk e subdomínio br",
    perfil: { linkedin: "https://br.linkedin.com/in/joao-silva/?trk=abc", nome: "Joao Silva" },
    candidatos: [
      { id: "1", nome: "João Silva", linkedin: "https://www.linkedin.com/in/joao-silva" },
    ],
  },
  {
    rotulo: "acento percent-encoded no LinkedIn salvo (caso real)",
    perfil: { linkedin: "https://www.linkedin.com/in/adilson-júnior-123", nome: "Adilson Júnior" },
    candidatos: [
      {
        id: "1",
        nome: "Adilson Junior",
        linkedin: "https://www.linkedin.com/in/adilson-j%c3%banior-123",
      },
    ],
  },
  {
    rotulo: "slug igual com nome completamente diferente — conflito bloqueia",
    perfil: { linkedin: "https://www.linkedin.com/in/perfil-x", nome: "Marcos Pereira" },
    candidatos: [{ id: "1", nome: "Fernanda Costa", linkedin_normalizado: "perfil-x" }],
  },
  {
    rotulo: "e-mail igual sem LinkedIn",
    perfil: { nome: "Ana Souza", email: "ANA@VALE.COM" },
    candidatos: [{ id: "1", nome: "Ana P. Souza", email: "ana@vale.com" }],
  },
  {
    rotulo: "telefone igual com formatação diferente",
    perfil: { nome: "Carlos Lima", telefone: "+55 (31) 98888-7777" },
    candidatos: [{ id: "1", nome: "Carlos A. Lima", telefone: "31988887777" }],
  },
  {
    rotulo: "telefone curto demais não é sinal",
    perfil: { nome: "Carlos Lima", telefone: "1234" },
    candidatos: [{ id: "1", nome: "Outra Pessoa", telefone: "1234" }],
  },
  {
    rotulo: "mesmo nome na mesma empresa (com acento de um lado só)",
    perfil: { nome: "Maria Santos", empresaNome: "Vale Mineração S.A." },
    candidatos: [{ id: "1", nome: "Maria Santos", empresaNome: "Vale Mineracao" }],
  },
  {
    rotulo: "mesmo nome em empresas diferentes — conflito",
    perfil: { nome: "Maria Santos", empresaNome: "Vale" },
    candidatos: [{ id: "1", nome: "Maria Santos", empresaNome: "Norac Foods" }],
  },
  {
    rotulo: "dois homônimos — ambíguo, nunca escolhe um",
    perfil: { nome: "João Silva", empresaNome: "Vale" },
    candidatos: [
      { id: "1", nome: "João Silva", empresaNome: "Vale" },
      { id: "2", nome: "João Silva", empresaNome: "Vale" },
    ],
  },
  {
    rotulo: "assinatura reduzida (primeiro e último nome)",
    perfil: { nome: "Roberto Carlos Almeida Carvalho" },
    candidatos: [{ id: "1", nome: "Roberto Carvalho" }],
  },
  {
    rotulo: "nome com título acadêmico",
    perfil: { nome: "Fabio Rodrigues, MBA, PMP®", empresaNome: "CBMM" },
    candidatos: [{ id: "1", nome: "Fabio Rodrigues", empresaNome: "CBMM" }],
  },
  {
    rotulo: "cargo igual só reforça, nunca identifica sozinho",
    perfil: { nome: "Pedro Alves", cargo: "Gerente de Operações", empresaNome: "Klabin" },
    candidatos: [
      { id: "1", nome: "Pedro Alves", cargo: "Gerente de Operacoes", empresaNome: "Klabin" },
    ],
  },
  {
    rotulo: "cargo igual com pessoas diferentes não gera candidato",
    perfil: { nome: "Pedro Alves", cargo: "Gerente de Operações" },
    candidatos: [{ id: "1", nome: "Juliana Prado", cargo: "Gerente de Operações" }],
  },
  {
    rotulo: "nenhum candidato",
    perfil: { linkedin: "https://www.linkedin.com/in/ninguem", nome: "Ninguém" },
    candidatos: [],
  },
  {
    rotulo: "candidato sem nenhum sinal em comum",
    perfil: { nome: "Ana Souza", email: "a@x.com" },
    candidatos: [{ id: "1", nome: "Bruno Costa", email: "b@y.com" }],
  },
  {
    rotulo: "perfil sem nenhum dado",
    perfil: {},
    candidatos: [{ id: "1", nome: "Ana Souza" }],
  },
  {
    rotulo: "vários candidatos com forças diferentes — ordem importa",
    perfil: {
      linkedin: "https://www.linkedin.com/in/ana-souza",
      nome: "Ana Souza",
      email: "ana@vale.com",
      empresaNome: "Vale",
    },
    candidatos: [
      { id: "fraco", nome: "Ana Souza Lima", empresaNome: "Vale" },
      { id: "forte", nome: "Ana Souza", linkedin_normalizado: "ana-souza", empresaNome: "Vale" },
      { id: "medio", nome: "Ana Souza", email: "ana@vale.com", empresaNome: "Vale" },
    ],
  },
  {
    rotulo: "e-mail diferente no mesmo perfil — conflito registrado",
    perfil: {
      linkedin: "https://www.linkedin.com/in/ana-souza",
      email: "novo@vale.com",
      nome: "Ana Souza",
    },
    candidatos: [
      { id: "1", nome: "Ana Souza", linkedin_normalizado: "ana-souza", email: "antigo@vale.com" },
    ],
  },
  {
    rotulo: "slug colidido: só um dos dois tem o nome exato (desempate)",
    perfil: { linkedin: "https://www.linkedin.com/in/carzinocelsolopes123", nome: "Celso Lopes" },
    candidatos: [
      { id: "a", nome: "Carlos Alberto Lopes", linkedin_normalizado: "carzinocelsolopes123" },
      { id: "b", nome: "Celso Lopes", linkedin_normalizado: "carzinocelsolopes123" },
    ],
  },
  {
    rotulo: "slug colidido sem nome no perfil — ambíguo, nunca escolhe",
    perfil: { linkedin: "https://www.linkedin.com/in/slug-colidido" },
    candidatos: [
      { id: "a", nome: "Pessoa Um", linkedin_normalizado: "slug-colidido" },
      { id: "b", nome: "Pessoa Dois", linkedin_normalizado: "slug-colidido" },
    ],
  },
  {
    rotulo: "slug colidido com os DOIS de nome exato — continua ambíguo",
    perfil: { linkedin: "https://www.linkedin.com/in/slug-colidido", nome: "Ana Souza" },
    candidatos: [
      { id: "a", nome: "Ana Souza", linkedin_normalizado: "slug-colidido" },
      { id: "b", nome: "Ana Souza", linkedin_normalizado: "slug-colidido" },
    ],
  },
  {
    rotulo: "troca de emprego: mesmo LinkedIn, empresa nova no perfil",
    perfil: {
      linkedin: "https://www.linkedin.com/in/ana-souza",
      nome: "Ana Souza",
      empresaNome: "Nova Mineradora",
    },
    candidatos: [
      { id: "1", nome: "Ana Souza", linkedin_normalizado: "ana-souza", empresaNome: "Vale" },
    ],
  },
  {
    rotulo: "nome com pontuação decorativa",
    perfil: { nome: '"Ana" Souza,', empresaNome: "Vale" },
    candidatos: [{ id: "1", nome: "Ana Souza", empresaNome: "Vale" }],
  },
];

for (const caso of CASOS) {
  test(`paridade CRM/extensão: ${caso.rotulo}`, () => {
    assertMesmaDecisao(caso.perfil, caso.candidatos, caso.rotulo);
  });
}

test("o espelho existe e expõe o resolvedor com o nome esperado", () => {
  // Se alguém renomear a função no linkedin-utils.js sem atualizar background.js,
  // este teste falha antes de a extensão quebrar no navegador.
  const fonte = fs.readFileSync(ARQUIVO_ESPELHO, "utf8");
  assert.match(fonte, /function resolverContatoRobustoExt\(/);
  assert.match(fonte, /function rcVinculoAutomaticoPermitido\(/);
});

test("background.js usa o resolvedor robusto, não o espelho antigo", () => {
  const background = fs.readFileSync(
    path.join(process.cwd(), "LinkedIn Profile Extension", "background.js"),
    "utf8",
  );
  assert.ok(
    background.includes("resolverContatoRobustoExt"),
    "o caminho operacional precisa decidir pelo resolvedor único",
  );
});
