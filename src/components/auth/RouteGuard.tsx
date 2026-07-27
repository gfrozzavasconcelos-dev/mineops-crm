import { useEffect, type ReactNode } from "react";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { Loader2 } from "lucide-react";
import { useAuth } from "@/lib/auth/AuthProvider";
import { sanitizeRedirectPath } from "@/lib/crm/format";

/** Rotas acessíveis sem sessão — nunca redirecionadas para /login. */
export const ROTAS_PUBLICAS = new Set(["/login", "/esqueci-senha", "/redefinir-senha"]);

function TelaCarregando() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
    </div>
  );
}

/**
 * Protege todas as rotas do CRM: sem sessão válida, redireciona para /login
 * preservando a rota original (?redirect=) — exceto as rotas públicas. Com
 * sessão válida, redireciona /login para o Dashboard. Enquanto o status da
 * sessão ainda não foi resolvido (primeiro render, inclusive no SSR — não há
 * acesso a localStorage no servidor), mostra só um spinner: nunca chega a
 * renderizar conteúdo protegido nem o formulário de login por engano.
 */
export function RouteGuard({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  // href = pathname + search + hash (achado da auditoria global: usar só o
  // pathname aqui descartava querystrings como "?view=..." ao passar pelo
  // /login — qualquer link profundo com filtro/visão salva na URL perdia o
  // filtro depois do login).
  const href = useRouterState({ select: (s) => s.location.href });
  const navigate = useNavigate();
  const publica = ROTAS_PUBLICAS.has(pathname);

  useEffect(() => {
    if (auth.status === "loading") return;

    if (auth.status === "anonymous" && !publica) {
      const redirect = sanitizeRedirectPath(href);
      navigate({ to: "/login", search: redirect ? { redirect } : {}, replace: true });
      return;
    }
    if (auth.status === "authenticated" && pathname === "/login") {
      navigate({ to: "/", replace: true });
    }
  }, [auth.status, pathname, href, publica, navigate]);

  if (auth.status === "loading") return <TelaCarregando />;
  if (auth.status === "anonymous" && !publica) return <TelaCarregando />;
  if (auth.status === "authenticated" && pathname === "/login") return <TelaCarregando />;

  return <>{children}</>;
}
