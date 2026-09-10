// ---------------------------------------------------------------------------
// Guarda de regressão (auditoria de segurança, 2026-08-28): `supabaseAdmin`
// (src/integrations/supabase/client.server.ts) usa a service_role key —
// bypassa RLS por completo. Hoje esse client não tem NENHUM importador em
// todo o repositório (confirmado por esta mesma auditoria); o risco real não
// é o código de hoje, é alguém importar isso amanhã de um arquivo que não
// seja outro `*.server.ts` — o próprio comentário do arquivo já avisa que
// rotas/`*.functions.ts` vão para o bundle do cliente.
//
// Este teste faz o mesmo scan estrutural do repositório inteiro já usado em
// rpcTransicaoCas-integridade.test.ts (nunca uma lista de arquivos escrita à
// mão, que ficaria desatualizada) e falha se QUALQUER arquivo fora de
// `client.server.ts` importar o módulo ou referenciar o identificador
// `supabaseAdmin` — cobre CRM web, as duas extensões Chrome e o worker.
//
// Rodar: npx tsx --test src/lib/auth/supabaseAdminIsolation.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const RAIZ = process.cwd();
const IGNORAR = new Set([
  "node_modules",
  ".git",
  ".output",
  ".wrangler",
  ".local-backups",
  "dist",
  "build",
  "coverage",
]);

function arquivosDeCodigo(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith(".") && e.name !== ".") return [];
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) return IGNORAR.has(e.name) ? [] : arquivosDeCodigo(completo);
    return /\.(tsx?|mjs|cjs|js)$/.test(e.name) ? [completo] : [];
  });
}

const ARQUIVO_ADMIN = path.join(RAIZ, "src", "integrations", "supabase", "client.server.ts");
const ESTE_TESTE = path.join(RAIZ, "src", "lib", "auth", "supabaseAdminIsolation.test.ts");

const TODOS = arquivosDeCodigo(RAIZ);
const rel = (f: string) => path.relative(RAIZ, f).split(path.sep).join("/");

test("supabaseAdmin (service_role, bypassa RLS) não tem NENHUM importador em todo o repositório, exceto seu próprio arquivo", () => {
  const candidatos = TODOS.filter((f) => f !== ARQUIVO_ADMIN && f !== ESTE_TESTE);
  assert.ok(
    candidatos.length > 200,
    "sanity check: o scan deveria alcançar centenas de arquivos reais do repositório",
  );

  const violacoes: { arquivo: string; trecho: string }[] = [];
  for (const arquivo of candidatos) {
    const fonte = fs.readFileSync(arquivo, "utf8");
    // Import/require do módulo (caminho relativo ou alias @/...), estático ou dinâmico.
    const importaModulo =
      /(?:from\s+["'][^"']*\bclient\.server["']|require\(\s*["'][^"']*\bclient\.server["']\s*\)|import\(\s*["'][^"']*\bclient\.server["']\s*\))/;
    // Uso do identificador exportado, em qualquer forma (import nomeado, acesso de propriedade, etc.).
    const usaIdentificador = /\bsupabaseAdmin\b/;
    if (importaModulo.test(fonte) || usaIdentificador.test(fonte)) {
      const linha =
        fonte.split("\n").findIndex((l) => importaModulo.test(l) || usaIdentificador.test(l)) + 1;
      violacoes.push({ arquivo: rel(arquivo), trecho: `linha ${linha}` });
    }
  }

  assert.deepEqual(
    violacoes,
    [],
    `service_role vazando para fora de client.server.ts: ${JSON.stringify(violacoes)}. ` +
      "Se isto quebrou de propósito (uma server function nova precisa do client admin), " +
      "confirme que o import só acontece dentro de outro *.server.ts carregado sob demanda " +
      "(nunca no topo de um arquivo de rota/componente/*.functions.ts, que vai para o bundle do cliente).",
  );
});

test("sanity check do próprio guard: o arquivo client.server.ts realmente exporta supabaseAdmin (se o nome mudar, o teste acima precisa ser atualizado junto)", () => {
  const fonte = fs.readFileSync(ARQUIVO_ADMIN, "utf8");
  assert.match(fonte, /export const supabaseAdmin/);
});
