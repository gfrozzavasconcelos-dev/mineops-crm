// ---------------------------------------------------------------------------
// npm run sync:extension-mensagens
//
// Regenera o bloco marcado em "LinkedIn Profile Extension/linkedin-utils.js"
// a partir da fonte única real do CRM (src/lib/crm/mensagens.ts) — ver
// scripts/mensagensSync.ts. Rodar sempre que algum dos templates (pedido de
// conexão, abordagem pós-aceite ou convite reunião) mudar no CRM.
// ---------------------------------------------------------------------------
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  lerFonteDeMensagens,
  gerarBlocoLinkedinUtils,
  substituirBlocoGerado,
} from "./mensagensSync";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const linkedinUtilsPath = path.join(raiz, "LinkedIn Profile Extension", "linkedin-utils.js");

const fonte = lerFonteDeMensagens();

const atual = readFileSync(linkedinUtilsPath, "utf8");
writeFileSync(
  linkedinUtilsPath,
  substituirBlocoGerado(atual, gerarBlocoLinkedinUtils(fonte)),
  "utf8",
);

console.log(
  "Sincronizado: templates de convite, abordagem pós-aceite e convite reunião (+ palavras-chave de idioma).",
);
console.log(`- ${path.relative(raiz, linkedinUtilsPath)}`);
