// ---------------------------------------------------------------------------
// npm run sync:extension-status
//
// Regenera shared/status-contato.json e o bloco marcado em
// "LinkedIn Profile Extension/linkedin-utils.js" a partir da fonte única
// real do CRM (src/lib/crm/situacao.ts + constants.ts) — ver scripts/statusSync.ts.
// Rodar sempre que a régua oficial de status/prioridade mudar no CRM.
// ---------------------------------------------------------------------------
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escreverFormatado } from "./escreverFormatado";
import {
  lerFonteDeStatus,
  gerarBlocoLinkedinUtils,
  gerarJson,
  substituirBlocoGerado,
} from "./statusSync";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jsonPath = path.join(raiz, "shared", "status-contato.json");
const linkedinUtilsPath = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");

const fonte = lerFonteDeStatus();

mkdirSync(path.dirname(jsonPath), { recursive: true });
await escreverFormatado(jsonPath, gerarJson(fonte));

const atual = readFileSync(linkedinUtilsPath, "utf8");
const bloco = gerarBlocoLinkedinUtils(fonte);
const novo = substituirBlocoGerado(atual, bloco);
await escreverFormatado(linkedinUtilsPath, novo);

console.log(
  `Sincronizado: ${fonte.statusOficiais.length} status oficiais, ${fonte.prioridadeOficiais.length} prioridades.`,
);
console.log(`- ${path.relative(raiz, jsonPath)}`);
console.log(`- ${path.relative(raiz, linkedinUtilsPath)}`);
