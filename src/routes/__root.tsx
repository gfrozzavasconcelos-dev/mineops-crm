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
  // Único sinal de diagnóstico de um crash de boundary em produção. Até
  // 2026-09-04 existia ao lado dele um reporter que reenviava o mesmo erro
  // para um sink global injetado pela plataforma de build anterior — removido
  // nesta auditoria: o sink nunca esteve confirmado no ambiente real de
  // produção e o CRM não depende mais dele.
  // Console de erro aqui é visível só na sessão do próprio usuário afetado
  // (não é log de servidor nem enviado a terceiro) — categoria de risco
  // diferente dos `console.error` já gateados em telas com mutation (esses
  // já têm toast.error equivalente, então gatear ali é só remover
  // redundância; aqui não há outro sinal).
  console.error(error);
  const router = useRouter();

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
      {
        name: "description",
        content:
          "CRM comercial B2B da EC Projetos para prospecção e controle da oferta do SIMUL8 em mineração, infraestrutura e indústria.",
      },
      { name: "author", content: "EC Projetos" },
      { property: "og:title", content: "CRM EC Projetos" },
      {
        property: "og:description",
        content: "Controle de empresas-alvo, contatos, abordagens, follow-ups e oportunidades.",
      },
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

// Sem `suppressHydrationWarning` (removido na auditoria de 2026-09-04). Ele
// existia nos 3 elementos por UM motivo só: o `data-tsd-source` que o plugin
// de instrumentação do build anterior carimbava em cada elemento
// divergia entre servidor e cliente. Esses plugins não existem mais (o
// vite.config.ts passou a ser explícito e não instala instrumentação em modo
// nenhum), então a causa da divergência sumiu — e manter a supressão só
// esconderia um mismatch REAL que aparecesse depois. `<html>`, `<head>` e
// `<body>` aqui não têm nenhum atributo dinâmico próprio (sem
// window/document, sem Date.now()/Math.random(), sem locale, sem tema
// condicional), então não há divergência legítima a suprimir.
function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR">
      <head>
        <HeadContent />
      </head>
      <body>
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
