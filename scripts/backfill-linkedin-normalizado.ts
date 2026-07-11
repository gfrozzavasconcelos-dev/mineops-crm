/**
 * Preenche retroativamente `contatos.linkedin_normalizado` a partir da coluna
 * `linkedin` já existente (a URL completa do perfil) — nunca sobrescreve
 * `linkedin`, só preenche `linkedin_normalizado`, e só quando ele está NULL.
 *
 * Usa a MESMA lógica de normalização/extração de slug da extensão Chrome
 * (chrome-extension/linkedin-utils.js: normalizeLinkedinUrl + extrairSlugLinkedin),
 * reimplementada aqui porque scripts/*.ts roda em Node/TS e linkedin-utils.js
 * é um script clássico sem module.exports (carregado direto pelo manifest da
 * extensão, sem bundler — ver comentário no topo daquele arquivo, "Não usar
 * import/export aqui"). Manter as duas em sincronia se a regra mudar — mesma
 * nota já documentada lá.
 *
 * Uso (dry-run por padrão — nunca grava nada sem a flag --apply):
 *   npm run backfill:linkedin
 *   npm run backfill:linkedin -- --apply
 *
 * Pré-requisito para --apply: a migration que adiciona
 * contatos.linkedin_normalizado precisa estar aplicada no banco de destino
 * (em dry-run, o script funciona mesmo se a coluna ainda não existir — ver
 * tratamento de erro abaixo, usado para gerar a prévia ANTES da migration).
 *
 * Nunca decide sozinho um caso ambíguo: contatos cujo slug normalizado colide
 * com o de outro contato ficam de fora do --apply e são só reportados, para
 * revisão manual.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const args = process.argv.slice(2);
const APLICAR = args.includes("--apply") || args.includes("--real");

// ---------------------------------------------------------------------------
// Env — prioriza .env.local sobre .env. Os outros scripts deste projeto
// (normalize-status-abordagem.ts etc.) leem só .env — mesmo padrão que o
// Vite já usa (.env.local sobrepõe .env). Desde a troca de projeto Supabase
// (para CRM EC Projetos / biwzcyeziuggvnsvyyks), .env e .env.local apontam
// para o mesmo projeto; mantém a prioridade por .env.local mesmo assim, pelo
// mesmo motivo que o Vite usa essa convenção.
// ---------------------------------------------------------------------------
function loadDotEnvFile(path: string): Record<string, string> {
  if (!existsSync(path)) return {};
  const out: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return out;
}
const envDotEnv = loadDotEnvFile(".env");
const envDotEnvLocal = loadDotEnvFile(".env.local");
const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || envDotEnvLocal.VITE_SUPABASE_URL || envDotEnv.VITE_SUPABASE_URL;
const SUPABASE_KEY =
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  envDotEnvLocal.VITE_SUPABASE_PUBLISHABLE_KEY ||
  envDotEnv.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!SUPABASE_URL || !SUPABASE_KEY) {
  console.error("Faltam variáveis VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY (.env.local ou .env).");
  process.exit(1);
}
console.log(
  `Origem das variáveis de ambiente: ${process.env.VITE_SUPABASE_URL ? "process.env" : envDotEnvLocal.VITE_SUPABASE_URL ? ".env.local" : ".env"}\n`,
);

const restHeaders = {
  apikey: SUPABASE_KEY,
  Authorization: `Bearer ${SUPABASE_KEY}`,
  "Content-Type": "application/json",
};

type ContatoLinkedin = { id: string; nome: string; linkedin: string | null; linkedin_normalizado?: string | null };

// ---------------------------------------------------------------------------
// MESMA lógica de chrome-extension/linkedin-utils.js — ver nota no topo do arquivo.
// ---------------------------------------------------------------------------
function normalizeLinkedinUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;
  const match = url.pathname.match(/^\/in\/([^/]+)\/?$/i);
  if (!match || !match[1]) return null;
  let slug: string;
  try {
    slug = decodeURIComponent(match[1]).toLowerCase().trim();
  } catch {
    slug = match[1].toLowerCase().trim();
  }
  return slug || null;
}
function extrairSlugLinkedin(rawUrl: string | null | undefined): string | null {
  return normalizeLinkedinUrl(rawUrl);
}

async function supaGetAllContatos(): Promise<{ rows: ContatoLinkedin[]; colunaExiste: boolean }> {
  const pageSize = 1000;
  let offset = 0;
  const all: ContatoLinkedin[] = [];
  let colunaExiste = true;
  for (;;) {
    let res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?select=id,nome,linkedin,linkedin_normalizado&order=id`, {
      headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
    });
    if (!res.ok) {
      const corpo = await res.text();
      if (/linkedin_normalizado/i.test(corpo)) {
        // Coluna ainda não existe (migration não aplicada) — refaz sem ela,
        // só para permitir a prévia mesmo antes da migration ser aplicada.
        colunaExiste = false;
        res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?select=id,nome,linkedin&order=id`, {
          headers: { ...restHeaders, Range: `${offset}-${offset + pageSize - 1}` },
        });
      } else {
        throw new Error(`GET contatos falhou: ${res.status} ${corpo}`);
      }
    }
    if (!res.ok) throw new Error(`GET contatos falhou: ${res.status} ${await res.text()}`);
    const page = (await res.json()) as ContatoLinkedin[];
    all.push(...page);
    if (page.length < pageSize) break;
    offset += pageSize;
  }
  return { rows: all, colunaExiste };
}

async function supaPatchLinkedinNormalizado(id: string, slug: string): Promise<void> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/contatos?id=eq.${id}`, {
    method: "PATCH",
    headers: restHeaders,
    body: JSON.stringify({ linkedin_normalizado: slug }),
  });
  if (!res.ok) throw new Error(`PATCH contatos/${id} falhou: ${res.status} ${await res.text()}`);
}

async function pMap<T, R>(items: T[], limit: number, fn: (item: T, idx: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      results[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

async function main() {
  console.log(`${APLICAR ? "[REAL] " : "[DRY-RUN] "}Preenchendo contatos.linkedin_normalizado a partir de linkedin…\n`);

  const { rows: contatos, colunaExiste } = await supaGetAllContatos();
  console.log(`Contatos no banco: ${contatos.length}`);
  if (!colunaExiste) {
    console.log(
      "AVISO: a coluna linkedin_normalizado ainda não existe neste banco (migration não aplicada). " +
        "Prévia calculada assumindo linkedin_normalizado = NULL para todos os registros (estado exato logo após aplicar a migration, que não define nenhum default).",
    );
  }
  console.log();

  const jaPreenchidos: ContatoLinkedin[] = [];
  const semLinkedin: ContatoLinkedin[] = [];
  const invalidos: ContatoLinkedin[] = [];
  const candidatos: { contato: ContatoLinkedin; slug: string }[] = [];

  for (const c of contatos) {
    if (colunaExiste && c.linkedin_normalizado) {
      jaPreenchidos.push(c);
      continue; // só atualiza registros com linkedin_normalizado nulo
    }
    const bruto = (c.linkedin || "").trim();
    if (!bruto) {
      semLinkedin.push(c);
      continue;
    }
    const slug = extrairSlugLinkedin(bruto);
    if (!slug) {
      invalidos.push(c);
      continue;
    }
    candidatos.push({ contato: c, slug });
  }

  // Duplicidades: mesmo slug em mais de um contato — nunca decide sozinho quem
  // está certo, só reporta para revisão manual.
  const porSlug = new Map<string, { contato: ContatoLinkedin; slug: string }[]>();
  for (const cand of candidatos) {
    const lista = porSlug.get(cand.slug) ?? [];
    lista.push(cand);
    porSlug.set(cand.slug, lista);
  }
  const duplicados = Array.from(porSlug.entries()).filter(([, lista]) => lista.length > 1);
  const idsAmbiguos = new Set(duplicados.flatMap(([, lista]) => lista.map((c) => c.contato.id)));
  const seguros = candidatos.filter((c) => !idsAmbiguos.has(c.contato.id));

  console.log("================ PRÉVIA DO PREENCHIMENTO ================");
  console.log(`Total de contatos analisados:          ${contatos.length}`);
  console.log(`Já tinham linkedin_normalizado:         ${jaPreenchidos.length} (ignorados — nunca sobrescreve)`);
  console.log(`Sem linkedin preenchido:                ${semLinkedin.length} (ignorados)`);
  console.log(`linkedin preenchido mas inválido:       ${invalidos.length} (ignorados — não é /in/<slug>)`);
  console.log(
    `Possíveis duplicidades (mesmo slug):    ${duplicados.length} slug(s) / ${idsAmbiguos.size} contato(s) (NÃO atualizados automaticamente)`,
  );
  console.log(`Seriam atualizados com segurança:       ${seguros.length}`);

  if (duplicados.length > 0) {
    console.log("\nDuplicidades encontradas (revisar manualmente):");
    duplicados.forEach(([slug, lista]) => {
      console.log(`  - slug "${slug}": ${lista.map((c) => `${c.contato.nome} (${c.contato.id})`).join(" | ")}`);
    });
  }

  if (invalidos.length > 0) {
    console.log("\nAmostra de linkedin inválido (até 10):");
    invalidos.slice(0, 10).forEach((c) => console.log(`  - ${c.nome} (${c.id}): "${c.linkedin}"`));
  }

  const logDir = "imports/notion/logs";
  if (!existsSync(logDir)) mkdirSync(logDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = `${logDir}/backfill-linkedin-normalizado-${APLICAR ? "real" : "dryrun"}-${stamp}.json`;
  writeFileSync(
    logPath,
    JSON.stringify(
      {
        aplicado: APLICAR,
        colunaJaExistia: colunaExiste,
        totalContatos: contatos.length,
        jaPreenchidos: jaPreenchidos.length,
        semLinkedin: semLinkedin.length,
        invalidos: invalidos.map((c) => ({ id: c.id, nome: c.nome, linkedin: c.linkedin })),
        duplicados: duplicados.map(([slug, lista]) => ({
          slug,
          contatos: lista.map((c) => ({ id: c.contato.id, nome: c.contato.nome })),
        })),
        seguros: seguros.map((c) => ({ id: c.contato.id, nome: c.contato.nome, slug: c.slug })),
      },
      null,
      2,
    ),
    "utf8",
  );
  console.log(`\nLog salvo em: ${logPath}`);

  if (!APLICAR) {
    console.log("\n[DRY-RUN] Nenhum dado foi gravado no Supabase. Rode com --apply (depois da migration aplicada) para preencher de verdade.");
    return;
  }

  if (!colunaExiste) {
    console.error("\nERRO: a coluna linkedin_normalizado ainda não existe — aplique a migration antes de rodar com --apply.");
    process.exit(1);
  }

  console.log(`\nGravando linkedin_normalizado em ${seguros.length} contato(s) (duplicidades e inválidos ficam de fora)…`);
  let atualizados = 0;
  const erros: { id: string; motivo: string }[] = [];
  await pMap(seguros, 8, async (cand, i) => {
    try {
      await supaPatchLinkedinNormalizado(cand.contato.id, cand.slug);
      atualizados++;
    } catch (e) {
      erros.push({ id: cand.contato.id, motivo: e instanceof Error ? e.message : String(e) });
    }
    if ((i + 1) % 200 === 0) console.log(`  … ${i + 1}/${seguros.length} processados`);
  });

  console.log("\n================ RESULTADO ================");
  console.log(`Contatos atualizados: ${atualizados}`);
  console.log(`Erros de gravação:    ${erros.length}`);
  if (erros.length > 0) {
    console.log("Erros (amostra):");
    erros.slice(0, 10).forEach((e) => console.log(`  - ${e.id}: ${e.motivo}`));
  }

  const resultPath = `${logDir}/backfill-linkedin-normalizado-real-result-${stamp}.json`;
  writeFileSync(resultPath, JSON.stringify({ atualizados, erros }, null, 2), "utf8");
  console.log(`\nResultado salvo em: ${resultPath}`);
}

main().catch((e) => {
  console.error("Falha no preenchimento retroativo:", e);
  process.exit(1);
});
