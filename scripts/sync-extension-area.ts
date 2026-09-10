// ---------------------------------------------------------------------------
// npm run sync:extension-area
//
// Regenera shared/area-contato.json e o bloco marcado em
// "LinkedIn Profile Extension/linkedin-utils.js" a partir da fonte única
// real do CRM (src/lib/crm/constants.ts + areaClassifier.ts) — ver scripts/areaSync.ts.
// Rodar sempre que o dicionário de área mudar no CRM.
// ---------------------------------------------------------------------------
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escreverFormatado } from "./escreverFormatado";
import {
  lerFonteDeArea,
  gerarBlocoLinkedinUtils,
  gerarJson,
  substituirBlocoGerado,
} from "./areaSync";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jsonPath = path.join(raiz, "shared", "area-contato.json");
const linkedinUtilsPath = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");

const fonte = lerFonteDeArea();

mkdirSync(path.dirname(jsonPath), { recursive: true });
await escreverFormatado(jsonPath, gerarJson(fonte));

const atual = readFileSync(linkedinUtilsPath, "utf8");
const bloco = gerarBlocoLinkedinUtils(fonte);
const novo = substituirBlocoGerado(atual, bloco);
await escreverFormatado(linkedinUtilsPath, novo);

console.log(`Sincronizado: ${fonte.areasOficiais.length} áreas oficiais.`);
console.log(`- ${path.relative(raiz, jsonPath)}`);
console.log(`- ${path.relative(raiz, linkedinUtilsPath)}`);
