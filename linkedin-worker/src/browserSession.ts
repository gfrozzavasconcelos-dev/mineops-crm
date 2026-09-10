/**
 * Sessão de navegador do worker — Playwright, perfil PRÓPRIO e dedicado
 * (nunca o perfil principal do Chrome do usuário). Dois modos:
 *
 *  - `abrirParaLogin`: navegador VISÍVEL, para o usuário autenticar
 *    manualmente no LinkedIn (nunca automatiza login/MFA, nunca lê/copia
 *    senha ou cookie do perfil principal).
 *  - `abrirSessao({headless:true})`: mesmo perfil, agora sem janela — só
 *    depois de já existir uma sessão salva nesse perfil dedicado.
 *
 * Confirmado na documentação oficial (playwright.dev/docs/api/class-
 * browsertype#browser-type-launch-persistent-context, ago/2026): desde a
 * mudança de política do Chrome, automatizar o perfil "User Data" padrão
 * NÃO é suportado — reforça que um perfil dedicado não é só uma escolha de
 * segurança deste projeto, é uma exigência técnica do próprio Chrome/
 * Playwright. Também documentado: dois processos não podem abrir o MESMO
 * userDataDir ao mesmo tempo — por isso login (headed) e verificação/coleta
 * (headless) nunca rodam simultaneamente sobre o mesmo diretório.
 */
import { chromium, type BrowserContext, type Page } from "playwright";

export type EstadoSessao = "valida" | "ausente" | "expirada" | "desconhecida";

export type SessaoLinkedin = {
  context: BrowserContext;
  fechar: () => Promise<void>;
};

export type OpcoesSessao = {
  userDataDir: string;
  headless: boolean;
};

const URL_FEED = "https://www.linkedin.com/feed/";

// "chrome" (Chrome real instalado no sistema) em vez de "chromium" (binário
// separado que o Playwright baixaria por conta própria) — confirmado nesta
// tarefa que o Chrome real já está instalado
// (C:\Program Files\Google\Chrome\Application\chrome.exe). Evita introduzir
// um segundo navegador sem necessidade (pedido explícito do usuário) e evita
// o download de ~300MB do Chromium do Playwright. Pode ser sobrescrito via
// PLAYWRIGHT_CHANNEL se o ambiente de outro usuário não tiver o Chrome
// instalado (nesse caso, "chromium" volta a exigir `npx playwright install
// chromium` dentro de linkedin-worker/).
const CANAL_NAVEGADOR = process.env.PLAYWRIGHT_CHANNEL || "chrome";

export async function abrirSessao({
  userDataDir,
  headless,
}: OpcoesSessao): Promise<SessaoLinkedin> {
  const context = await chromium.launchPersistentContext(userDataDir, {
    headless,
    channel: CANAL_NAVEGADOR,
    viewport: { width: 1280, height: 900 },
  });
  return {
    context,
    fechar: async () => {
      await context.close();
    },
  };
}

/** Navegador visível para login manual — nunca chamado em modo headless. */
export async function abrirParaLogin(userDataDir: string): Promise<SessaoLinkedin> {
  return abrirSessao({ userDataDir, headless: false });
}

/**
 * Estado da sessão salva no perfil dedicado, sem nenhuma tentativa de login
 * automático — só abre o feed autenticado e observa para onde o LinkedIn
 * redirecionou. Nunca lança: qualquer falha inesperada volta como
 * "desconhecida" (o chamador decide como tratar).
 */
export async function verificarEstadoSessao(userDataDir: string): Promise<EstadoSessao> {
  let sessao: SessaoLinkedin | null = null;
  try {
    sessao = await abrirSessao({ userDataDir, headless: true });
    const page = await sessao.context.newPage();
    const resposta = await page.goto(URL_FEED, { waitUntil: "domcontentloaded", timeout: 20_000 });
    const urlFinal = page.url();
    await page.close();
    if (!resposta) return "desconhecida";
    if (/\/(login|checkpoint|authwall)\b/i.test(urlFinal)) return "ausente";
    if (urlFinal.startsWith("https://www.linkedin.com/feed")) return "valida";
    return "expirada";
  } catch {
    return "desconhecida";
  } finally {
    if (sessao) await sessao.fechar();
  }
}

export type { Page };
