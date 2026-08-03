// ---------------------------------------------------------------------------
// EQUIVALÊNCIA entre o CRM e a extensão de scraping.
//
// O usuário pediu que "tanto o CRM quanto a extensão tenham a mesma
// inteligência" para deduzir área e senioridade. Listas parecidas não bastam —
// o que importa é o RESULTADO ser idêntico. Este teste roda os mesmos cargos
// pelos dois lados e exige igualdade.
//
// Se alguém mudar a régua no CRM e esquecer de rodar
// `npm run sync:extension-simul8`, este teste quebra. É essa a rede de
// segurança contra as duas divergirem em silêncio — o erro que a extensão
// descontinuada cometeu com uma pontuação 0-100 própria.
// ---------------------------------------------------------------------------

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

import {
  classificarAreaContato,
  classificarContato,
  classificarSenioridadeContato,
} from "./classify.ts";

const raiz = path.resolve(import.meta.dirname, "..", "..", "..");
const caminhoEspelho = path.join(raiz, "LinkedIn Scr Extension", "regra-crm.js");
const fonte = readFileSync(caminhoEspelho, "utf8");

const ctx = vm.createContext({ console, Set, Map, RegExp, module: { exports: {} } });
vm.runInContext(fonte, ctx, { filename: "regra-crm.js" });
const ext = ctx.module.exports as {
  CRM_AREAS_OFICIAIS: string[];
  CRM_AREA_TERMOS: Record<string, string[]>;
  CRM_SENIORIDADE_PRECEDENCIA: { senioridade: string; termos: string[] }[];
  crmInferirAreaPorCargo: (cargo: string) => string;
  crmClassificarSenioridade: (cargo: string, areaOriginal: string | null) => string;
  crmClassificarPrioridade: (cargo: string, area?: string | null) => string;
  crmClassificarCargoCompleto: (cargo: string) => {
    area: string;
    senioridade: string;
    prioridade: string;
  };
  crmEnriquecerLote: (
    perfis: unknown[],
  ) => { nome?: string; area?: string; senioridade?: string; prioridadeCrm?: string }[];
};

/**
 * Cargos de teste. Cobrem os alvos do SIMUL8, as variações de idioma e gênero,
 * os casos que já geraram bug antes (manutenção, logística, serviços técnicos,
 * Diretor Técnico) e os que devem cair fora.
 */
const CARGOS = [
  // Liderança em área operacional
  "Gerente de Operações",
  "Gerente de Manutenção",
  "Gerente de Logística",
  "Gerente de Confiabilidade",
  "Gerente de Serviços Técnicos",
  "Gerente de Performance Operacional",
  "Diretor de Operações",
  "Diretora de Manutenção",
  "Superintendente de Operações",
  "Coordenador de Engenharia de Processos",
  "Coordenadora de PMO",
  "Head de Consultoria",
  "Supervisor de Produção",
  // Inglês e espanhol
  "Operations Manager",
  "Production Manager",
  "Plant Manager",
  "Maintenance Manager",
  "Logistics Coordinator",
  "Manufacturing Engineer",
  "Process Engineer",
  "Industrial Engineer",
  "Continuous Improvement Manager",
  "Operational Excellence Manager",
  "Supply Chain Director",
  "Gerente de Operaciones",
  "Jefe de Proyectos",
  "Ingeniero de Procesos",
  // C-Level e VP (o caso "Vice President" que não pode virar C-Level)
  "CEO",
  "COO",
  "Chief Operating Officer",
  "Presidente",
  "President",
  "Vice President of Operations",
  "Vice-Presidente Industrial",
  "Sócio Fundador",
  // Técnico e baixa senioridade
  "Técnico de Manutenção",
  "Operador de Máquinas",
  "Diretor Técnico",
  "Estagiário de Engenharia de Produção",
  "Trainee Industrial",
  "Assistente Administrativo",
  "Auxiliar de Produção",
  // Fora do alvo
  "Analista de Recursos Humanos",
  "Gerente Comercial",
  "Advogado Trabalhista",
  "Analista Financeiro",
  "Especialista em Marketing Digital",
  "Chef de Cozinha",
  // Supply/compras — vistos em coleta real (Norac Foods), caíam em "Outro"
  "Coordenador de Supply da empresa Norac Foods",
  "Coordenador De Compras",
  "Supply Chain Manager",
  // Planejamento / TI / Projetos
  "Coordenador de PCP",
  "Analista de Planejamento de Produção",
  "Gerente de Projetos",
  "Gerente de CAPEX",
  "Especialista em Simulação de Processos",
  "Gerente de Transformação Digital",
  "Analista de Dados Industriais",
  "Gerente de Automação",
  // Especialista sênior (nuance da régua)
  "Especialista Sênior em Melhoria Contínua",
  "Especialista em Melhoria Contínua",
  // Casos de borda
  "",
  "   ",
  "Analista",
  "Profissional",
  "Gerente",
  "Engenheiro",
];

test("o bloco gerado no espelho não está vazio (rodou sync:extension-simul8?)", () => {
  assert.ok(
    ext.CRM_AREAS_OFICIAIS.length > 0,
    "CRM_AREAS_OFICIAIS vazio — rode `npm run sync:extension-simul8`",
  );
  assert.ok(Object.keys(ext.CRM_AREA_TERMOS).length > 0, "dicionário de área vazio");
  assert.ok(ext.CRM_SENIORIDADE_PRECEDENCIA.length > 0, "precedência de senioridade vazia");
});

test("ÁREA: extensão e CRM dão o MESMO resultado para todos os cargos", () => {
  const divergentes: string[] = [];
  for (const cargo of CARGOS) {
    const noCrm = classificarAreaContato({ cargo });
    const naExtensao = ext.crmInferirAreaPorCargo(cargo);
    if (noCrm !== naExtensao) {
      divergentes.push(`"${cargo}": CRM=${noCrm} vs extensão=${naExtensao}`);
    }
  }
  assert.deepEqual(divergentes, [], `áreas divergentes:\n${divergentes.join("\n")}`);
});

test("SENIORIDADE: extensão e CRM dão o MESMO resultado para todos os cargos", () => {
  const divergentes: string[] = [];
  for (const cargo of CARGOS) {
    const noCrm = classificarSenioridadeContato({ cargo });
    const naExtensao = ext.crmClassificarSenioridade(cargo, null);
    if (noCrm !== naExtensao) {
      divergentes.push(`"${cargo}": CRM=${noCrm} vs extensão=${naExtensao}`);
    }
  }
  assert.deepEqual(divergentes, [], `senioridades divergentes:\n${divergentes.join("\n")}`);
});

test("PRIORIDADE: extensão e CRM dão o MESMO resultado para todos os cargos", () => {
  const divergentes: string[] = [];
  for (const cargo of CARGOS) {
    if (!cargo.trim()) continue; // classificarContato exige cargo
    const noCrm = classificarContato(cargo);
    const naExtensao = ext.crmClassificarPrioridade(cargo, null);
    if (noCrm !== naExtensao) {
      divergentes.push(`"${cargo}": CRM=${noCrm} vs extensão=${naExtensao}`);
    }
  }
  assert.deepEqual(divergentes, [], `prioridades divergentes:\n${divergentes.join("\n")}`);
});

test("as áreas oficiais do espelho são exatamente as do CRM", () => {
  const doCrm = new Set(CARGOS.map((c) => classificarAreaContato({ cargo: c })));
  for (const area of doCrm) {
    assert.ok(
      ext.CRM_AREAS_OFICIAIS.includes(area),
      `área "${area}" existe no CRM mas não na lista do espelho`,
    );
  }
});

test("crmClassificarCargoCompleto devolve os três campos coerentes com o CRM", () => {
  const r = ext.crmClassificarCargoCompleto("Gerente de Manutenção");
  assert.equal(r.area, classificarAreaContato({ cargo: "Gerente de Manutenção" }));
  assert.equal(r.senioridade, classificarSenioridadeContato({ cargo: "Gerente de Manutenção" }));
  assert.equal(r.prioridade, classificarContato("Gerente de Manutenção"));
});

test("perfil SEM cargo não recebe classificação inventada", () => {
  const [semCargo, comCargo] = ext.crmEnriquecerLote([
    { nome: "X", cargo: null },
    { nome: "Y", cargo: "Gerente de Operações" },
  ]);
  assert.equal(semCargo.area, undefined, 'sem cargo não pode virar área "Outro"');
  assert.equal(semCargo.senioridade, undefined);
  assert.equal(comCargo.area, classificarAreaContato({ cargo: "Gerente de Operações" }));
  assert.equal(
    comCargo.senioridade,
    classificarSenioridadeContato({ cargo: "Gerente de Operações" }),
  );
});

test("crmEnriquecerLote não derruba o lote por causa de um perfil problemático", () => {
  // Regressão: um getter que estourava dentro de simul8ClassificarLote derrubava
  // a empresa inteira. Aqui a cópia é feita DENTRO do try, e o perfil original
  // nunca é relido depois da falha.
  const explosivo = {
    nome: "Z",
    get cargo(): string {
      throw new Error("campo problemático");
    },
  };
  const r = ext.crmEnriquecerLote([{ nome: "A", cargo: "Gerente" }, explosivo]);
  assert.equal(r.length, 2);
  assert.equal(r[0].senioridade, "Gerente");
});

test("casos que já geraram bug continuam alinhados nos dois lados", () => {
  // Corrigidos em 2026-08-03: manutenção/logística/confiabilidade/serviços
  // técnicos eram rebaixados a Média, e "Diretor Técnico" caía em Baixa.
  for (const cargo of [
    "Gerente de Manutenção",
    "Gerente de Logística",
    "Gerente de Confiabilidade",
    "Gerente de Serviços Técnicos",
  ]) {
    assert.equal(classificarContato(cargo), "Alta", `${cargo} deveria ser Alta no CRM`);
    assert.equal(ext.crmClassificarPrioridade(cargo, null), "Alta", `${cargo} na extensão`);
  }
  assert.equal(classificarContato("Técnico de Manutenção"), "Baixa");
  assert.equal(ext.crmClassificarPrioridade("Técnico de Manutenção", null), "Baixa");
});
