// ---------------------------------------------------------------------------
// Regressão: Commodity foi removida de todo o sistema (a pedido explícito
// desta tarefa) — nenhuma das telas/fluxos de Empresas deve voltar a
// referenciar `commodity`/`COMMODITIES`. Teste de código-fonte (mesmo padrão
// de rootShell.test.ts: lê o arquivo real via fs, sem jsdom).
//
// Rodar: npx tsx --test src/lib/crm/commodityRemovido.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ARQUIVOS = [
  "../../routes/empresas/index.tsx",
  "../../routes/empresas/-EmpresaDialog.tsx",
  "../../routes/empresas/$id.tsx",
  "../../routes/importar.tsx",
  "../../lib/crm/constants.ts",
];

for (const rel of ARQUIVOS) {
  test(`${rel}: nenhuma referência a commodity/Commodity/COMMODITIES`, () => {
    const source = readFileSync(path.join(__dirname, rel), "utf8");
    assert.doesNotMatch(source, /commodity/i);
  });
}
