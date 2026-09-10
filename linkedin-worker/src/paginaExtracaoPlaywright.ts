/**
 * Adapter que implementa `PaginaExtracao` (extractor.ts) sobre um `Page`
 * real do Playwright — é o ÚNICO arquivo deste worker que toca
 * `page.evaluate`/DOM do LinkedIn de verdade. Mantém a lógica de
 * orquestração (extractor.ts) livre de Playwright, então ela é testável
 * sem navegador nenhum.
 */
import type { Page } from "playwright";
import type { PaginaExtracao } from "./extractor";

/** Roda DENTRO da página (contexto do navegador) — sem closures sobre
 * variáveis do lado Node, para o Playwright poder serializar e executar. */
function extrairCartoesNoNavegador(): Array<{ nome: string; cargo: string; href: string }> {
  const links = Array.from(document.querySelectorAll('a[href*="/in/"]')) as HTMLAnchorElement[];
  const cartoes: Array<{ nome: string; cargo: string; href: string }> = [];
  const vistos = new Set<Element>();

  for (const link of links) {
    let ancestral: Element | null = link.closest("li") || link.parentElement;
    let nivel = 0;
    while (ancestral && nivel < 8) {
      const linksDentro = ancestral.querySelectorAll('a[href*="/in/"]').length;
      if (linksDentro === 1) break;
      ancestral = ancestral.parentElement;
      nivel++;
    }
    if (!ancestral || vistos.has(ancestral)) continue;
    vistos.add(ancestral);

    const texto = (ancestral.textContent || "").replace(/\s+/g, " ").trim();
    const linhas = texto
      .split(" · ")
      .map((t) => t.trim())
      .filter(Boolean);
    const nome = (link.textContent || "").replace(/\s+/g, " ").trim() || linhas[0] || "";
    const cargo = linhas.find((l) => l !== nome && l.length > 2) || "";

    if (!nome || /^(LinkedIn Member|Ver perfil|Seguir|Follow)$/i.test(nome)) continue;
    cartoes.push({ nome, cargo, href: link.href });
  }
  return cartoes;
}

export function criarAdaptadorPlaywright(page: Page): PaginaExtracao {
  return {
    url: () => page.url(),
    goto: (url, opts) =>
      page.goto(url, { waitUntil: "domcontentloaded", timeout: opts?.timeout ?? 30_000 }),
    waitForTimeout: (ms) => page.waitForTimeout(ms),
    clicarCarregarMais: async () => {
      try {
        await page
          .getByRole("button", { name: /exibir mais resultados|show more results|carregar mais/i })
          .click({ timeout: 2000 });
        return true;
      } catch {
        return false;
      }
    },
    contarPerfisRenderizados: () =>
      page.evaluate(() => document.querySelectorAll('a[href*="/in/"]').length),
    tamanhoDoCorpo: () => page.evaluate(() => (document.body ? document.body.innerText.length : 0)),
    extrairCartoesRenderizados: () => page.evaluate(extrairCartoesNoNavegador),
  };
}
