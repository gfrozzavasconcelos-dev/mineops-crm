// ---------------------------------------------------------------------------
// npm run sync:extension-modelo
//
// Regenera shared/modelo-comercial.json e o bloco marcado em
// "LinkedIn Profile Extension/linkedin-utils.js" a partir da fonte única real
// do CRM — ver scripts/modeloComercialSync.ts. Rodar sempre que um tipo de
// evento, alias, status ou situação mudar no CRM.
// ---------------------------------------------------------------------------
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escreverFormatado } from "./escreverFormatado";
import {
  lerFonteDoModelo,
  gerarBlocoLinkedinUtils,
  gerarJson,
  substituirBlocoGerado,
} from "./modeloComercialSync";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jsonPath = path.join(raiz, "shared", "modelo-comercial.json");
const linkedinUtilsPath = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");

const fonte = lerFonteDoModelo();

mkdirSync(path.dirname(jsonPath), { recursive: true });
await escreverFormatado(jsonPath, gerarJson(fonte));

const atual = readFileSync(linkedinUtilsPath, "utf8");
await escreverFormatado(
  linkedinUtilsPath,
  substituirBlocoGerado(atual, gerarBlocoLinkedinUtils(fonte)),
);

console.log(
  `Sincronizado: ${fonte.tiposEvento.length} tipos de evento, ${fonte.situacoes.length} situações, ${fonte.acoesComerciais.length} ações comerciais.`,
);
console.log(`- ${path.relative(raiz, jsonPath)}`);
console.log(`- ${path.relative(raiz, linkedinUtilsPath)}`);
