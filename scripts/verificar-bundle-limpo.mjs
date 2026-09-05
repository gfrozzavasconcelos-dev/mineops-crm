#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Guarda anti-regressão: nenhuma instrumentação de DESENVOLVIMENTO pode entrar
// no bundle de PRODUÇÃO (auditoria de 2026-09-05).
//
// Por que isso existe (risco real, não hipotético):
//   Até 2026-09-04 o projeto usava `@lovable.dev/vite-tanstack-config`, um
//   wrapper que decidia os plugins por `command`/`mode`:
//     - `componentTagger` (lovable-tagger) -> só `command === "serve"`;
//     - `devtools()` (@tanstack/devtools-vite, com `injectSource: true` e
//       `removeDevtoolsOnBuild: false`) -> SÓ por `mode === "development"`,
//       SEM olhar o command.
//   Ou seja: `npm run build` (mode=production) saía limpo, mas
//   `npm run build:dev` (`vite build --mode development`) gerava um bundle de
//   produção COM `data-tsd-source` em ~75 arquivos de cliente e com o React em
//   modo dev. Medido naquela auditoria.
//
//   Nesta auditoria (2026-09-04) as DUAS causas foram removidas na raiz: o
//   wrapper saiu (vite.config.ts é explícito e não instala tagger nem
//   devtools em modo nenhum) e o script `build:dev` deixou de existir. Esta
//   guarda CONTINUA porque ela é a prova mecânica disso: se alguém reintroduzir
//   um plugin de instrumentação, um `--mode development` na build, ou uma
//   dependência de devtools importada em runtime, a build falha aqui em vez de
//   ir ao ar. Barato de manter, caro de descobrir tarde.
//
// Roda automaticamente no `postbuild` (portanto em todo `npm run build`, local
// e em CI). Node puro, sem tsx/dependência: um pipeline que instale só
// dependências de produção continua conseguindo executar a verificação.
//
// Uso: node scripts/verificar-bundle-limpo.mjs [--dir <saida>]
//
// ALVO DUPLO (correção de 2026-09-05): `vite.config.ts` é dual-target — usa o
// preset `cloudflare-module` por padrão e o preset `vercel` quando
// `process.env.VERCEL` existe. Os dois presets escrevem em lugares e com
// nomes DIFERENTES:
//
//   cloudflare/local -> .output/public          + .output/server
//   vercel           -> .vercel/output/static   + .vercel/output/functions
//
// Como este script roda no `postbuild` (ou seja, dentro de todo
// `npm run build`), fixar `.output` fazia a build da VERCEL falhar por
// "diretório não existe" — justamente a build que chega no usuário final.
// Agora a saída é detectada, e a verificação passa a valer nos dois alvos.
// ---------------------------------------------------------------------------
import fs from "node:fs";
import path from "node:path";

/** Layouts conhecidos, na ordem em que são procurados. */
const LAYOUTS = [
  { raiz: ".output", cliente: "public", servidor: "server", alvo: "cloudflare/local" },
  { raiz: ".vercel/output", cliente: "static", servidor: "functions", alvo: "vercel" },
];

const argDir = process.argv.indexOf("--dir");
const raizExplicita = argDir !== -1 ? process.argv[argDir + 1] : null;

const layout = raizExplicita
  ? { raiz: raizExplicita, cliente: "public", servidor: "server", alvo: "explícito" }
  : LAYOUTS.find((l) => fs.existsSync(l.raiz));

if (!layout) {
  console.error(
    `[bundle-limpo] ERRO: nenhuma saída de build encontrada (${LAYOUTS.map((l) => l.raiz).join(" ou ")}). Rode a build antes (npm run build).`,
  );
  process.exit(1);
}

const RAIZ = layout.raiz;
const DIR_CLIENTE = path.join(RAIZ, layout.cliente);
const DIR_SERVIDOR = path.join(RAIZ, layout.servidor);

/**
 * Marcadores proibidos no bundle do CLIENTE (o que o navegador do usuário
 * executa). O cliente é minificado — comentários não sobrevivem —, então aqui
 * dá para ser estrito sem risco de falso positivo por prosa.
 */
const PROIBIDOS_CLIENTE = [
  // lovable-tagger / componentTagger
  { marcador: "sourceElementMap", o_que: "runtime do lovable-tagger" },
  { marcador: "__jsxSource__", o_que: "símbolo de origem do lovable-tagger" },
  { marcador: "lovable-tagger", o_que: "pacote lovable-tagger" },
  { marcador: "componentTagger", o_que: "plugin componentTagger" },
  // TanStack DevTools (o `injectSource` dele é quem gera data-tsd-source)
  { marcador: "data-tsd-source", o_que: "injectSource do @tanstack/devtools-vite" },
  { marcador: "TanStackDevtools", o_que: "painel do TanStack DevTools" },
  { marcador: "@tanstack/devtools", o_que: "pacote @tanstack/devtools" },
  // React Query DevTools
  { marcador: "ReactQueryDevtools", o_que: "painel do React Query DevTools" },
  // React em modo desenvolvimento (`vite build --mode development`) — não é "instrumentação de
  // editor", mas é runtime de desenvolvimento em produção do mesmo jeito, e é
  // o sintoma mais caro (validação de props, jsxDEV, sem memo bailout).
  { marcador: "jsx-dev-runtime", o_que: "runtime JSX de desenvolvimento" },
  { marcador: "Please update React DevTools", o_que: "build de DESENVOLVIMENTO do React" },
];

/**
 * No bundle do SERVIDOR (SSR) os comentários do código-fonte sobrevivem, então
 * só entram aqui identificadores que NÃO aparecem em prosa — do contrário um
 * comentário explicando o problema (existe um em -ContatoRow.tsx) derrubaria a
 * verificação sozinho.
 */
const PROIBIDOS_SERVIDOR = [
  { marcador: "sourceElementMap", o_que: "runtime do lovable-tagger" },
  { marcador: "__jsxSource__", o_que: "símbolo de origem do lovable-tagger" },
  { marcador: "data-tsd-source", o_que: "injectSource do @tanstack/devtools-vite" },
  { marcador: "TanStackDevtools", o_que: "painel do TanStack DevTools" },
  { marcador: "ReactQueryDevtools", o_que: "painel do React Query DevTools" },
  { marcador: "@tanstack/devtools", o_que: "pacote @tanstack/devtools" },
];

function listarArquivos(dir, extensoes) {
  if (!fs.existsSync(dir)) return [];
  const saida = [];
  for (const entrada of fs.readdirSync(dir, { withFileTypes: true })) {
    const completo = path.join(dir, entrada.name);
    if (entrada.isDirectory()) saida.push(...listarArquivos(completo, extensoes));
    else if (extensoes.some((e) => entrada.name.endsWith(e))) saida.push(completo);
  }
  return saida;
}

function verificar(dir, proibidos, rotulo) {
  const arquivos = listarArquivos(dir, [".js", ".mjs", ".cjs", ".html"]);
  const achados = [];
  for (const arquivo of arquivos) {
    const conteudo = fs.readFileSync(arquivo, "utf8");
    for (const { marcador, o_que } of proibidos) {
      if (conteudo.includes(marcador)) {
        achados.push({ arquivo: path.relative(process.cwd(), arquivo), marcador, o_que });
      }
    }
  }
  return { rotulo, arquivosVerificados: arquivos.length, achados };
}

const resultados = [
  verificar(DIR_CLIENTE, PROIBIDOS_CLIENTE, `cliente (${DIR_CLIENTE})`),
  verificar(DIR_SERVIDOR, PROIBIDOS_SERVIDOR, `servidor SSR (${DIR_SERVIDOR})`),
];

const totalArquivos = resultados.reduce((a, r) => a + r.arquivosVerificados, 0);
const achados = resultados.flatMap((r) => r.achados.map((a) => ({ ...a, rotulo: r.rotulo })));

if (achados.length === 0) {
  console.log(
    `[bundle-limpo] OK — ${totalArquivos} arquivos verificados, nenhuma instrumentação de desenvolvimento encontrada.`,
  );
  process.exit(0);
}

console.error("[bundle-limpo] FALHOU — instrumentação de desenvolvimento no bundle de produção:\n");
for (const a of achados) {
  console.error(`  • ${a.marcador}  (${a.o_que})`);
  console.error(`    em ${a.rotulo}: ${a.arquivo}`);
}
console.error(
  `\n  Causas prováveis:
  (a) a build foi gerada com \`--mode development\` — o script \`build:dev\` foi REMOVIDO
      justamente por isso (auditoria 2026-09-04); não recrie;
  (b) um plugin de instrumentação (lovable-tagger, @tanstack/devtools-vite,
      React Query Devtools) voltou ao vite.config.ts;
  (c) algum módulo de devtools passou a ser importado por código de runtime.
  Para produção use \`npm run build\`.\n`,
);
process.exit(1);
