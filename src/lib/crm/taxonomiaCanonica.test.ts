// ---------------------------------------------------------------------------
// FONTE ÚNICA DE VOCABULÁRIO (correção de 2026-09-05).
//
// Achado: `/configuracoes` oferecia "Segmentos", "Áreas" e "Fontes" como
// listas LIVRES gravadas em `config_listas` — uma tabela que nenhum fluxo do
// CRM lê. O usuário editava uma taxonomia paralela achando que configurava o
// sistema, enquanto cadastro/filtro/BI/extensão liam `constants.ts`. Foi por
// isso que "Farmácia" existia em `config_listas` e "Indústria Farmacêutica"
// no CRM real.
//
// Estes testes travam as duas pontas: as constantes seguem sendo a fonte
// única, e nenhuma tela pode voltar a oferecer edição livre desses três
// vocabulários. Atualização de 2026-09-10: a rota `/administracao`, que por
// algumas horas hospedou o CRUD de `config_listas` (Tags), foi removida do
// produto por pedido explícito — hoje NENHUMA tela edita `config_listas`.
//
// Rodar: npx tsx --test src/lib/crm/taxonomiaCanonica.test.ts
// ---------------------------------------------------------------------------
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { AREAS, FONTES, SEGMENTOS } from "./constants";

const raiz = process.cwd();
const ler = (...p: string[]) => fs.readFileSync(path.join(raiz, ...p), "utf8");

/** Remove comentários para as asserções olharem CÓDIGO, nunca prosa explicativa. */
function semComentarios(fonte: string): string {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

const configuracoes = semComentarios(ler("src", "routes", "configuracoes.tsx"));

test("SEGMENTOS contém 'Indústria de Celulose' e a grafia oficial de farmacêutica — nunca 'Farmácia'", () => {
  assert.ok(SEGMENTOS.includes("Indústria de Celulose"));
  assert.ok(SEGMENTOS.includes("Indústria Farmacêutica"));
  assert.ok(
    !(SEGMENTOS as readonly string[]).includes("Farmácia"),
    "'Farmácia' era a grafia da taxonomia paralela — nunca pode entrar na canônica",
  );
});

test("/administracao foi removida — não existe mais nenhuma tela editando config_listas", () => {
  assert.ok(
    !fs.existsSync(path.join(raiz, "src", "routes", "administracao.tsx")),
    "administracao.tsx precisava ter sido removido junto com a página",
  );
});

test("/configuracoes exibe as três taxonomias canônicas lendo as CONSTANTES, nunca uma lista redigitada", () => {
  assert.match(configuracoes, /from "@\/lib\/crm\/constants"/);
  for (const constante of ["SEGMENTOS", "AREAS", "FONTES"]) {
    assert.ok(
      configuracoes.includes(`...${constante}`),
      `${constante} precisa ser espalhada da constante, não redigitada na tela`,
    );
  }
});

test("nenhum arquivo do CRM lê config_listas — a tabela não tem mais consumidor nenhum", () => {
  const arquivos: string[] = [];
  const varrer = (dir: string) => {
    for (const e of fs.readdirSync(path.join(raiz, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) varrer(rel);
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) arquivos.push(rel);
    }
  };
  varrer("src");

  const consumidores = arquivos.filter((f) => {
    if (f.endsWith("src/integrations/supabase/types.ts")) return false; // tipos gerados
    return semComentarios(ler(f)).includes("config_listas");
  });
  assert.deepEqual(
    consumidores,
    [],
    "config_listas voltou a ser lida em algum lugar — taxonomia paralela de novo",
  );
});

test("AREAS e SEGMENTOS são vocabulários distintos e não vazios (não podem ser colapsados um no outro)", () => {
  assert.ok(AREAS.length > 0 && SEGMENTOS.length > 0 && FONTES.length > 0);
  assert.notDeepEqual([...AREAS], [...SEGMENTOS]);
  const intersecao = AREAS.filter((a) => (SEGMENTOS as readonly string[]).includes(a));
  assert.deepEqual(
    intersecao,
    ["Outro"].filter(
      (v) =>
        (AREAS as readonly string[]).includes(v) && (SEGMENTOS as readonly string[]).includes(v),
    ),
    "área e setor só podem coincidir no rótulo genérico, nunca em termos de negócio",
  );
});
