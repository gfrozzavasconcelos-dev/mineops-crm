import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { logSupabaseConnectionOnce } from "../lib/supabase-env-check";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { Toaster } from "@/components/ui/sonner";
import { AuthProvider } from "@/lib/auth/AuthProvider";
import { RouteGuard, ROTAS_PUBLICAS } from "@/components/auth/RouteGuard";



function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          A página que você procura não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: Error; reset: () => void }) {
  // Revertido (auditoria de revisão): `reportLovableError` logo abaixo já
  // reenvia o MESMO objeto `error` de forma incondicional (dev e produção),
  // então suprimir só este console.error em produção não reduz exposição
  // nenhuma — o dado já sai por outro caminho de qualquer forma. E como o
  // sink de `reportLovableError` (`window.__lovableEvents`, injetado pelo
  // Lovable Cloud) não está confirmado como presente no ambiente real de
  // produção (Vercel, ver docs/DEPLOY_VERCEL.md), gatear o console.error
  // arriscava apagar o único sinal de diagnóstico realmente disponível para
  // um crash de boundary em produção, sem ganho de segurança comprovado.
  // Console de erro aqui é visível só na sessão do próprio usuário afetado
  // (não é log de servidor nem enviado a terceiro) — categoria de risco
  // diferente dos `console.error` já gateados em telas com mutation (esses
  // já têm toast.error equivalente, então gatear ali é só remover
  // redundância; aqui não há outro sinal).
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Algo deu errado do nosso lado. Tente atualizar a página ou volte ao início.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar novamente
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "CRM EC Projetos" },
      { name: "description", content: "CRM comercial B2B da EC Projetos para prospecção e controle da oferta do SIMUL8 em mineração, infraestrutura e indústria." },
      { name: "author", content: "EC Projetos" },
      { property: "og:title", content: "CRM EC Projetos" },
      { property: "og:description", content: "Controle de empresas-alvo, contatos, abordagens, follow-ups e oportunidades." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

// suppressHydrationWarning nestes 3 elementos — justificativa (auditoria
// "Dashboard preso em skeleton/hydration mismatch"): o único atributo que
// diverge entre servidor e cliente aqui é `data-tsd-source`, injetado pelo
// plugin de dev do Lovable (componentTagger, dev-only — ver vite.config.ts),
// nunca por este código. Confirmado ao vivo (Console real, mesmo erro do
// relatório): servidor manda `__root.tsx:115:5`/`:116:7`/`:119:7` e o cliente
// recalcula `:117:10`/`:118:7`/`:121:7` para os MESMOS 3 elementos — a
// divergência é só na anotação de debug do plugin (nunca lida pela aplicação;
// já auditado em "LinkedIn Profile Extension": "nenhum arquivo da extensão contém
// data-tsd-source"), não em conteúdo real. `<html>`, `<head>` e `<body>` aqui
// não têm nenhum atributo dinâmico próprio (sem window/document, sem
// Date.now()/Math.random(), sem locale, sem tema condicional) — a divergência
// é inevitável (o plugin não pode ser desligado só no SSR) e segura de
// suprimir (não existe outro atributo/conteúdo que possa divergir aqui).
function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head suppressHydrationWarning>
        <HeadContent />
      </head>
      <body suppressHydrationWarning>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const publica = ROTAS_PUBLICAS.has(pathname);
  useEffect(() => {
    logSupabaseConnectionOnce();
  }, []);

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouteGuard>
          {publica ? (
            <div className="min-h-screen bg-background">
              <Outlet />
            </div>
          ) : (
            <SidebarProvider>
              <div className="min-h-screen flex w-full bg-background">
                <AppSidebar />
                <div className="flex-1 flex flex-col min-w-0">
                  {/* Topbar só existe (e só precisa existir) no viewport mobile —
                      abaixo de 768px a sidebar vira overlay (useIsMobile) e some
                      da tela; sem este gatilho não havia NENHUMA forma de reabrir
                      a navegação no celular (bug real corrigido no redesign
                      "Precision Enterprise", 2026-08-23: SidebarTrigger existia
                      no primitivo mas nunca tinha sido usado em lugar nenhum). No
                      desktop a própria sidebar já tem seu botão de recolher. */}
                  <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border px-3 md:hidden">
                    <SidebarTrigger />
                    <span className="text-sm font-semibold text-foreground">EC Projetos</span>
                  </header>
                  <main className="flex-1 min-w-0">
                    <Outlet />
                  </main>
                </div>
              </div>
            </SidebarProvider>
          )}
        </RouteGuard>
        <Toaster richColors position="top-right" />
      </AuthProvider>
    </QueryClientProvider>
  );
}
