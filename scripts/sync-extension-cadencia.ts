// ---------------------------------------------------------------------------
// npm run sync:extension-cadencia
//
// Regenera shared/cadencia-contato.json e o bloco marcado em
// "LinkedIn Profile Extension/linkedin-utils.js" a partir da fonte única real
// do CRM (src/lib/crm/atividades.ts) — ver scripts/cadenciaSync.ts.
// Rodar sempre que um prazo ou um status da cadência mudar no CRM.
// ---------------------------------------------------------------------------
import { readFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { escreverFormatado } from "./escreverFormatado";
import {
  lerFonteDeCadencia,
  gerarBlocoLinkedinUtils,
  gerarJson,
  substituirBlocoGerado,
} from "./cadenciaSync";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const jsonPath = path.join(raiz, "shared", "cadencia-contato.json");
const linkedinUtilsPath = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");

const fonte = lerFonteDeCadencia();

mkdirSync(path.dirname(jsonPath), { recursive: true });
await escreverFormatado(jsonPath, gerarJson(fonte));

const atual = readFileSync(linkedinUtilsPath, "utf8");
const novo = substituirBlocoGerado(atual, gerarBlocoLinkedinUtils(fonte));
await escreverFormatado(linkedinUtilsPath, novo);

console.log(`Sincronizado: ${fonte.statusComCadencia.length} status com cadência automática.`);
for (const [status, dias] of Object.entries(fonte.diasPorStatus)) {
  console.log(`  ${status}: +${dias} dias`);
}
console.log(`- ${path.relative(raiz, jsonPath)}`);
console.log(`- ${path.relative(raiz, linkedinUtilsPath)}`);
