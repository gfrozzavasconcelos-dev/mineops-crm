// ---------------------------------------------------------------------------
// Homologação de navegador REAL da LinkedIn Profile Extension.
//
// Pergunta que este script responde: existe algum caminho AUTOMÁTICO capaz de
// registrar verificação de aceite, incrementar `verificacoes_convite`, mexer
// em "Última verificação" ou trocar o status apenas por abrir/voltar/
// recarregar/navegar/focar a aba/mutar o DOM?
//
// Como responde, sem depender de conta nem de credencial nenhuma:
//   - Chromium real, com a extensão descompactada de verdade (MV3, service
//     worker, injeção declarativa + fallback programático, popstate,
//     pushState, poll de 800ms, visibilitychange — tudo real);
//   - perfil de navegador NOVO e temporário, apagado no fim: o Chrome pessoal
//     nunca é aberto, lido ou copiado;
//   - o perfil do LinkedIn é SERVIDO localmente por interceptação de rota
//     (nada é baixado do LinkedIn, nenhum login é automatizado);
//   - o Supabase é um stub COM ESTADO: ele guarda o contato e aplica de
//     verdade a RPC de verificação. Então "contador inalterado" é um fato
//     medido no registro, não só "não vi request" — se qualquer caminho
//     automático escrever, o número muda e este script falha;
//   - a sessão semeada em chrome.storage.local é FALSA (string literal), o
//     que é possível justamente porque nenhuma credencial real é necessária.
//
// Uso: npm run homolog:profile-extension
//      npm run homolog:profile-extension -- --visivel   (mostra a janela)
//
// Para homologar no Chrome pessoal com LinkedIn autenticado de verdade, a
// extensão precisa estar carregada nele: chrome://extensions > Modo do
// desenvolvedor > "Carregar sem compactação" > pasta "LinkedIn Profile
// Extension". Este script cobre o resto de forma reproduzível.
// ---------------------------------------------------------------------------
import { createRequire } from "node:module";
import path from "node:path";
import os from "node:os";
import fs from "node:fs";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(__dirname, "..");
const EXT = path.join(RAIZ, "LinkedIn Profile Extension");

// playwright já é dependência declarada de linkedin-worker/ — nenhuma
// dependência nova no root só para homologar.
const exigir = createRequire(path.join(RAIZ, "linkedin-worker", "package.json"));
let chromium;
try {
  ({ chromium } = exigir("playwright-core"));
} catch {
  console.error(
    "[homologação] playwright não encontrado em linkedin-worker/node_modules.\n" +
      "  npm install --prefix linkedin-worker && npx playwright install chromium",
  );
  process.exit(2);
}

const VISIVEL = process.argv.includes("--visivel");
const SUPABASE_HOST = "https://biwzcyeziuggvnsvyyks.supabase.co";
const PERFIL_A = "https://www.linkedin.com/in/joao-silva-teste/";
const PERFIL_B = "https://www.linkedin.com/in/maria-souza-teste/";

const hojeISO = () => new Date().toISOString().slice(0, 10);
const somarDias = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);

// ---------------------------------------------------------------------------
// "Banco" com estado — o pior caso para a automação removida: convite
// pendente com a 1ª verificação de aceite DEVIDA HOJE.
// ---------------------------------------------------------------------------
const CONTATO_ID = "00000000-0000-4000-8000-000000000001";
const banco = {
  contato: {
    id: CONTATO_ID,
    nome: "João Silva Teste",
    cargo: "Gerente de Manutenção",
    area: "Operações",
    senioridade: null,
    fonte: null,
    status: "Convite enviado",
    prioridade: "Média",
    verificacoes_convite: 0,
    verificacao_convite_em: null,
    proximo_followup: hojeISO(),
    data_primeira_abordagem: somarDias(-2),
    linkedin: PERFIL_A,
    linkedin_normalizado: "joao-silva-teste",
    empresa_id: null,
    responsavel_id: null,
    observacoes: null,
    empresas: null,
    responsaveis: null,
  },
  interacoes: [],
};

/** Fotografia dos campos que NENHUM caminho automático pode alterar. */
function fotografar() {
  const c = banco.contato;
  return {
    status: c.status,
    verificacoes_convite: c.verificacoes_convite,
    verificacao_convite_em: c.verificacao_convite_em,
    proximo_followup: c.proximo_followup,
  };
}

/** Aplica a RPC de verificação como o Postgres faria (CAS + incremento +
 *  reagendamento) — é o que torna o teste capaz de DETECTAR uma escrita. */
function aplicarVerificacaoAceite(corpo) {
  const c = banco.contato;
  if (Number(corpo.p_contagem_atual) !== c.verificacoes_convite) {
    return { erro: "CONCORRENCIA: contato já foi atualizado" };
  }
  c.verificacoes_convite = Number(corpo.p_nova_contagem);
  c.verificacao_convite_em = corpo.p_verificacao_convite_em ?? c.verificacao_convite_em;
  if (corpo.p_atualizar_proximo_followup) c.proximo_followup = corpo.p_novo_proximo_followup;
  banco.interacoes.push({ tipo: "verificacao", resultado: corpo.p_resultado });
  return { contato: { ...c } };
}

function aplicarTransicaoStatus(corpo) {
  const c = banco.contato;
  if (corpo.p_status_anterior && corpo.p_status_anterior !== c.status) {
    return { erro: "CONCORRENCIA: status já foi alterado" };
  }
  c.status = corpo.p_novo_status ?? corpo.p_status ?? c.status;
  return { contato: { ...c } };
}

// ---------------------------------------------------------------------------
// Página de perfil servida localmente. Inclui de propósito TODOS os rótulos
// que a automação removida usava como evidência, e uma parte do cabeçalho que
// só aparece depois de um atraso (o LinkedIn renderiza em ondas) — é o que
// gerava mutação de DOM depois do carregamento.
// ---------------------------------------------------------------------------
function paginaDePerfil(nome, empresa) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${nome}</title></head>
<body>
<main>
  <section id="cabecalho">
    <h1>${nome} · 1º grau</h1>
    <div class="pv-text-details__left-panel">
      <div class="text-body-medium">Gerente de Manutenção na ${empresa}</div>
    </div>
    <div class="acoes" id="acoes"></div>
  </section>
  <section><div>Experiência</div><div>${empresa}</div></section>
</main>
<script>
  // Ondas de render, como o LinkedIn real: as ações do cabeçalho só chegam
  // depois, e depois ainda são substituídas.
  const acoes = document.getElementById("acoes");
  setTimeout(() => {
    acoes.innerHTML = '<button type="button">Pendente</button><button type="button">Mensagem</button>';
  }, 400);
  setTimeout(() => {
    acoes.innerHTML = '<button type="button" aria-label="Convite pendente">Pendente</button>' +
                      '<button type="button">Mensagem</button><button type="button">Seguir</button>';
  }, 1200);
  // Navegação SPA de verdade (o LinkedIn usa pushState, que não dispara popstate).
  window.__irPara = (url) => { history.pushState({}, "", url); document.title = url; };
  // Mutação que ANTES seria interpretada como "aceite consumado".
  window.__simularAceiteVisual = () => {
    acoes.innerHTML = '<button type="button">Mensagem</button><button type="button">Mais</button>';
    document.querySelector("h1").textContent = document.querySelector("h1").textContent.replace("1º grau", "1st degree connection");
  };
</script>
</body></html>`;
}

// ---------------------------------------------------------------------------
const requisicoes = [];
const errosDeConsole = [];
const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "mineops-homolog-"));

const context = await chromium.launchPersistentContext(userDataDir, {
  headless: false, // MV3 exige janela; --visivel só controla se ela fica visível
  args: [
    `--disable-extensions-except=${EXT}`,
    `--load-extension=${EXT}`,
    ...(VISIVEL ? [] : ["--window-position=-2400,-2400"]),
  ],
});

context.on("request", (req) => {
  const url = req.url();
  if (url.startsWith(SUPABASE_HOST)) requisicoes.push({ metodo: req.method(), url });
});
context.on("console", (m) => {
  if (m.type() === "error") errosDeConsole.push("[browser] " + m.text());
});
context.on("weberror", (e) => errosDeConsole.push("[weberror] " + String(e.error())));

await context.route("https://www.linkedin.com/**", (route) => {
  const url = route.request().url();
  const ehMaria = url.includes("maria-souza");
  return route.fulfill({
    status: 200,
    contentType: "text/html; charset=utf-8",
    body: paginaDePerfil(
      ehMaria ? "Maria Souza Teste" : "João Silva Teste",
      ehMaria ? "Beta Mineração" : "Alfa Mineração",
    ),
  });
});

const json = (corpo, status = 200) => ({
  status,
  contentType: "application/json",
  headers: { "access-control-allow-origin": "*" },
  body: JSON.stringify(corpo),
});

await context.route(`${SUPABASE_HOST}/**`, async (route) => {
  const req = route.request();
  const url = req.url();
  const corpo = req.postData() ? JSON.parse(req.postData()) : null;

  if (url.includes("/rpc/crm_registrar_verificacao_aceite_contato")) {
    const r = aplicarVerificacaoAceite(corpo);
    if (r.erro) return route.fulfill(json({ message: r.erro }, 400));
    return route.fulfill(json({ contato: r.contato }));
  }
  if (url.includes("/rpc/crm_transicao_status_contato")) {
    const r = aplicarTransicaoStatus(corpo);
    if (r.erro) return route.fulfill(json({ message: r.erro }, 400));
    return route.fulfill(json({ contato: r.contato }));
  }
  if (url.includes("/rest/v1/contatos")) {
    if (req.method() === "PATCH") {
      Object.assign(banco.contato, corpo);
      return route.fulfill(json([{ ...banco.contato }]));
    }
    const slugPedido = decodeURIComponent(url).match(/linkedin_normalizado=eq\.([^&]+)/);
    if (slugPedido && slugPedido[1] !== banco.contato.linkedin_normalizado) {
      return route.fulfill(json([]));
    }
    return route.fulfill(json([{ ...banco.contato }]));
  }
  if (url.includes("/rest/v1/interacoes")) return route.fulfill(json(banco.interacoes));
  return route.fulfill(json([]));
});

// --- id da extensão + sessão FALSA ----------------------------------------
let sw = context.serviceWorkers()[0];
if (!sw) sw = await context.waitForEvent("serviceworker", { timeout: 20000 });
const extId = new URL(sw.url()).host;

const paginaOpcoes = await context.newPage();
await paginaOpcoes.goto(`chrome-extension://${extId}/options.html`);
await paginaOpcoes.evaluate(() =>
  chrome.storage.local.set({
    mineops_crm_auth_session: {
      access_token: "sessao-falsa-de-homologacao",
      refresh_token: "sessao-falsa-de-homologacao",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      email: "homologacao@exemplo.invalid",
    },
  }),
);
await paginaOpcoes.close();

// --- Cenários --------------------------------------------------------------
const pagina = await context.newPage();
pagina.on("pageerror", (e) => errosDeConsole.push("[pageerror] " + String(e)));

const medir = () =>
  pagina.evaluate(() => ({
    paineis: document.querySelectorAll("#mineops-crm-widget").length,
    toggles: document.querySelectorAll("#mineops-crm-toggle").length,
    corpo: (document.querySelector("#mineops-crm-panel-body")?.textContent || "")
      .replace(/\s+/g, " ")
      .trim(),
  }));

const linhas = [];
let falhas = 0;

async function cenario(nome, fn) {
  const antes = fotografar();
  const reqAntes = requisicoes.length;
  await fn();
  await pagina.waitForTimeout(1500);
  const depois = fotografar();
  const novas = requisicoes.slice(reqAntes);
  const ui = await medir();
  const mudou = JSON.stringify(antes) !== JSON.stringify(depois);
  const escritas = novas.filter((r) => r.metodo !== "GET" && r.metodo !== "OPTIONS");
  const rpcs = novas.filter((r) => r.url.includes("/rpc/"));
  const ok = !mudou && rpcs.length === 0 && ui.paineis === 1 && ui.toggles === 1;
  if (!ok) falhas++;
  linhas.push({
    nome,
    ok,
    antes,
    depois,
    reqs: novas.length,
    escritas: escritas.map((r) => `${r.metodo} ${r.url.replace(SUPABASE_HOST, "")}`),
    rpcs: rpcs.length,
    paineis: ui.paineis,
  });
}

await cenario("1. abrir o perfil A (1ª verificação DEVIDA hoje)", async () => {
  await pagina.goto(PERFIL_A, { waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2500);
});
await cenario("2. permanecer 5s no perfil, sem tocar em nada", () => pagina.waitForTimeout(5000));
await cenario("3. abrir o painel (clique no botão flutuante)", async () => {
  await pagina.click("#mineops-crm-widget #mineops-crm-toggle");
  await pagina.waitForTimeout(1500);
});
await cenario("4. sair para o perfil B (pushState)", () =>
  pagina.evaluate((u) => window.__irPara(u), PERFIL_B),
);
await cenario("5. voltar ao perfil A (pushState) — o bug original", () =>
  pagina.evaluate((u) => window.__irPara(u), PERFIL_A),
);
await cenario("6. repetir A -> B -> A", async () => {
  await pagina.evaluate((u) => window.__irPara(u), PERFIL_B);
  await pagina.waitForTimeout(1200);
  await pagina.evaluate((u) => window.__irPara(u), PERFIL_A);
});
await cenario("7. back do navegador (popstate)", () => pagina.goBack());
await cenario("8. forward do navegador (popstate)", () => pagina.goForward());
await cenario("9. refresh completo (F5)", async () => {
  await pagina.reload({ waitUntil: "domcontentloaded" });
  await pagina.waitForTimeout(2500);
});
await cenario("10. trocar de aba e voltar (visibilitychange)", async () => {
  const outra = await context.newPage();
  await outra.goto("about:blank");
  await pagina.waitForTimeout(800);
  await pagina.bringToFront();
  await outra.close();
});
await cenario("11. aguardar 6s de poll/timer tardio", () => pagina.waitForTimeout(6000));
await cenario("12. mutação visual de aceite (Pendente -> Mensagem, 1º grau -> 1st)", async () => {
  await pagina.evaluate(() => window.__simularAceiteVisual());
  await pagina.waitForTimeout(3000);
});
let reinjecao = null;
await cenario("13. fallback de injeção do service worker na aba já ativa", async () => {
  // Caminho REAL de produção: é o que tabs.onUpdated/onActivated/onInstalled/
  // onStartup e o clique no ícone chamam. Precisa ser idempotente — nem
  // reinjetar, nem sujar o console da página.
  reinjecao = await context.serviceWorkers()[0].evaluate(async () => {
    const abas = await chrome.tabs.query({ url: "https://www.linkedin.com/*" });
    const saida = [];
    for (const aba of abas) {
      // Prova, no navegador real, que a MARCA de instância é legível pelo
      // service worker — é ela que fecha a janela de corrida em que o PING
      // ainda não responde mas as declarações já existem no escopo da aba.
      const marca = await instanciaJaAtivaNestaAba(aba.id);
      saida.push({ marca, resultado: await ensureLinkedInContentScript(aba.id, aba.url) });
    }
    return saida;
  });
  await pagina.waitForTimeout(2500);
});

// --- Controle positivo: o manual precisa continuar escrevendo, 1 vez -------
const antesDoManual = fotografar();
await pagina.click("#mineops-crm-widget #mineops-crm-toggle").catch(() => {});
await pagina.waitForTimeout(800);
const botaoManual = await pagina
  .locator('#mineops-crm-panel-body [data-action="verificar-aceite"]')
  .first()
  .textContent()
  .catch(() => null);
const reqAntesManual = requisicoes.length;
// Clique duplo imediato: prova que double-submit não duplica a escrita.
await pagina.evaluate(() => {
  const b = document.querySelector('#mineops-crm-panel-body [data-action="verificar-aceite"]');
  b?.click();
  b?.click();
});
await pagina.waitForTimeout(3000);
const depoisDoManual = fotografar();
const rpcsDoManual = requisicoes
  .slice(reqAntesManual)
  .filter((r) => r.url.includes("/rpc/crm_registrar_verificacao_aceite_contato"));

// --- Relatório -------------------------------------------------------------
console.log(`\nextensão: ${extId}   perfil temporário: ${userDataDir}`);
console.log("estado inicial do contato:", JSON.stringify(linhas[0]?.antes));
console.log("\n=== CENÁRIOS AUTOMÁTICOS ===");
for (const l of linhas) {
  console.log(
    `${l.ok ? "OK  " : "FALHA"} ${l.nome}\n` +
      `      contador ${l.antes.verificacoes_convite}->${l.depois.verificacoes_convite}` +
      `  status ${l.antes.status}->${l.depois.status}` +
      `  últimaVerif ${l.antes.verificacao_convite_em ?? "null"}->${l.depois.verificacao_convite_em ?? "null"}` +
      `  followup ${l.antes.proximo_followup}->${l.depois.proximo_followup}\n` +
      `      reqs=${l.reqs} rpc=${l.rpcs} painéis=${l.paineis}` +
      (l.escritas.length ? ` escritas=${l.escritas.join(", ")}` : " escritas=nenhuma"),
  );
}

console.log("\nfallback de injeção (cenário 13):", JSON.stringify(reinjecao));
console.log("\n=== CONTROLE POSITIVO (ação manual, clique duplo) ===");
console.log("botão exibido:", botaoManual ?? "AUSENTE");
console.log("antes :", JSON.stringify(antesDoManual));
console.log("depois:", JSON.stringify(depoisDoManual));
console.log("RPCs de verificação disparadas pelo clique duplo:", rpcsDoManual.length);

const manualOk =
  Boolean(botaoManual) &&
  rpcsDoManual.length === 1 &&
  depoisDoManual.verificacoes_convite === antesDoManual.verificacoes_convite + 1;

console.log("\n=== VEREDITO ===");
console.log(`cenários automáticos: ${linhas.length - falhas}/${linhas.length} sem nenhuma escrita`);
console.log(`ação manual escreve exatamente 1 vez: ${manualOk ? "SIM" : "NÃO"}`);
console.log(
  "erros de console:",
  errosDeConsole.length ? "\n  " + errosDeConsole.slice(0, 10).join("\n  ") : "nenhum",
);

await context.close();
try {
  fs.rmSync(userDataDir, { recursive: true, force: true });
} catch {
  /* perfil temporário; o SO limpa depois se o handle ainda estiver preso */
}

const marcaLegivelPeloBackground =
  Array.isArray(reinjecao) && reinjecao.every((r) => r.marca === true);
console.log(
  "marca de instância legível pelo service worker:",
  marcaLegivelPeloBackground ? "SIM" : "NÃO",
);

const aprovado =
  falhas === 0 && manualOk && errosDeConsole.length === 0 && marcaLegivelPeloBackground;
console.log(aprovado ? "\nHOMOLOGAÇÃO APROVADA" : "\nHOMOLOGAÇÃO REPROVADA");
process.exit(aprovado ? 0 : 1);
