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
// única, e a tela de configurações não pode voltar a oferecer edição livre
// desses três vocabulários.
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
const administracao = semComentarios(ler("src", "routes", "administracao.tsx"));

test("SEGMENTOS contém 'Indústria de Celulose' e a grafia oficial de farmacêutica — nunca 'Farmácia'", () => {
  assert.ok(SEGMENTOS.includes("Indústria de Celulose"));
  assert.ok(SEGMENTOS.includes("Indústria Farmacêutica"));
  assert.ok(
    !(SEGMENTOS as readonly string[]).includes("Farmácia"),
    "'Farmácia' era a grafia da taxonomia paralela — nunca pode entrar na canônica",
  );
});

test("/administracao NÃO oferece mais edição livre de segmento/área/fonte em config_listas", () => {
  // TIPOS (a lista de tipos editáveis de config_listas) mudou de arquivo em
  // 2026-09-10: saiu de /configuracoes (que virou central de orientação, sem
  // CRUD) para /administracao — mesma regra, rota nova.
  const tiposEditaveis = administracao.match(/const TIPOS = \[[\s\S]*?\];/);
  assert.ok(tiposEditaveis, "a lista de tipos editáveis precisa continuar explícita");
  for (const proibido of ["segmento", "area", "fonte"]) {
    assert.ok(
      !tiposEditaveis[0].includes(`"${proibido}"`),
      `"${proibido}" tem dono em constants.ts — não pode voltar a ser lista livre de config_listas`,
    );
  }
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

test("nenhum consumidor de setor/área/fonte lê config_listas — só a própria tela de configurações", () => {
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
    if (f.endsWith("src/routes/administracao.tsx")) return false;
    if (f.endsWith("src/integrations/supabase/types.ts")) return false; // tipos gerados
    return semComentarios(ler(f)).includes("config_listas");
  });
  assert.deepEqual(
    consumidores,
    [],
    "config_listas voltou a ser lida fora de /administracao — taxonomia paralela de novo",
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
