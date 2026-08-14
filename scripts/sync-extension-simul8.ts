// ---------------------------------------------------------------------------
// npm run sync:extension-simul8
//
// Gera o bloco marcado em "LinkedIn Scr Extension/regra-crm.js" a partir da
// FONTE ÚNICA real do CRM:
//   - src/lib/crm/constants.ts       (AREAS)
//   - src/lib/crm/areaClassifier.ts  (dicionário multilíngue de área)
//   - src/lib/crm/classify.ts        (senioridade, DESCARTAR, TECNICO, liderança)
//
// Rodar sempre que qualquer uma dessas réguas mudar no CRM. O teste de
// equivalência (src/lib/crm/simul8ScrSync.test.ts) quebra se o espelho ficar
// desatualizado, então esquecer de rodar isto não passa silencioso.
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { lerFonteDeArea } from "./areaSync";
import { lerFonteDeClassificacao } from "../src/lib/crm/classify";

export const MARCADOR_INICIO = "// CRM_REGRA:GENERATED:START";
export const MARCADOR_FIM = "// CRM_REGRA:GENERATED:END";

function jsLista(valores: readonly string[]): string {
  return JSON.stringify(valores);
}

export function gerarBloco(): string {
  const area = lerFonteDeArea();
  const cls = lerFonteDeClassificacao();

  const senioridade = cls.senioridadePorPrecedencia
    .map(
      (s) => `  { senioridade: ${JSON.stringify(s.senioridade)}, termos: ${jsLista(s.termos)} },`,
    )
    .join("\n");

  return [
    MARCADOR_INICIO,
    "// Não editar manualmente — gerado por: npm run sync:extension-simul8",
    "// Fonte única: src/lib/crm/{constants,areaClassifier,classify}.ts",
    "//",
    "// A ORDEM de CRM_SENIORIDADE_PRECEDENCIA é a ordem oficial de checagem",
    "// (a primeira que bater vence). Não reordenar aqui — reordene na fonte.",
    `const CRM_AREAS_OFICIAIS = ${jsLista(area.areasOficiais)};`,
    `const CRM_AREA_TERMOS = ${JSON.stringify(area.areaTermos, null, 2)};`,
    // Auditoria de 2026-08-13: siglas curtas mas inequívocas (PMO/S&OP/LSS/
    // SCM/CAPEX/PCP) pesam como termo composto — precisa estar nos dois lados
    // (ver PESO_SIGLA_FORTE, areaClassifier.ts), senão o mesmo cargo pesa
    // diferente dependendo de ter vindo do CSV ou da extensão.
    `const CRM_AREA_PESO_SIGLA_FORTE = ${JSON.stringify(area.pesoSiglaForte, null, 2)};`,
    "const CRM_SENIORIDADE_PRECEDENCIA = [",
    senioridade,
    "];",
    `const CRM_DESCARTAR = ${jsLista(cls.descartar)};`,
    `const CRM_TECNICO = ${jsLista(cls.tecnico)};`,
    `const CRM_SENIORIDADES_LIDERANCA = ${jsLista(cls.lideranca)};`,
    `const CRM_PRESIDENTE = ${jsLista(cls.presidente)};`,
    `const CRM_VICE_PRESIDENTE_REGEX_FONTE = ${JSON.stringify(cls.vicePresidenteRegex)};`,
    // "Engineer"/"Engenheiro" no tier Especialista, com fronteira de palavra
    // explícita — nunca por containsAny (bateria substring dentro de
    // "Engineering" e quebraria "Engineering Analyst").
    `const CRM_ESPECIALISTA_ENGENHEIRO_REGEX_FONTE = ${JSON.stringify(cls.especialistaEngenheiroRegex)};`,
    MARCADOR_FIM,
  ].join("\n");
}

export function substituirBloco(conteudoAtual: string, blocoNovo: string): string {
  const inicio = conteudoAtual.indexOf(MARCADOR_INICIO);
  const fimMarcador = conteudoAtual.indexOf(MARCADOR_FIM);
  if (inicio === -1 || fimMarcador === -1) {
    throw new Error(
      `Marcadores ${MARCADOR_INICIO}/${MARCADOR_FIM} não encontrados — não escrevo um bloco novo sem eles (evita duplicar/corromper o arquivo).`,
    );
  }
  const fim = fimMarcador + MARCADOR_FIM.length;
  return conteudoAtual.slice(0, inicio) + blocoNovo + conteudoAtual.slice(fim);
}

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const destino = path.join(raiz, "LinkedIn Scr Extension", "regra-crm.js");

const atual = readFileSync(destino, "utf8");
// Passa o arquivo pelo prettier ANTES de gravar: o bloco gerado é JSON compacto,
// que o lint do projeto reprovaria. Formatar aqui (e não pedir para alguém rodar
// --fix depois) é o que mantém `npm run lint` limpo logo após o sync.
const prettier = await import("prettier");
const opcoes = (await prettier.resolveConfig(destino)) || {};
const formatado = await prettier.format(substituirBloco(atual, gerarBloco()), {
  ...opcoes,
  filepath: destino,
});
writeFileSync(destino, formatado, "utf8");

const cls = lerFonteDeClassificacao();
console.log(
  `Sincronizado: ${lerFonteDeArea().areasOficiais.length} áreas, ` +
    `${cls.senioridadePorPrecedencia.length} níveis de senioridade.`,
);
console.log(`- ${path.relative(raiz, destino)}`);
