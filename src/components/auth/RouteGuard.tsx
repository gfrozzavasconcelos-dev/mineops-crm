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
  const navigate = useNavigate();
  const publica = ROTAS_PUBLICAS.has(pathname);

  useEffect(() => {
    if (auth.status === "loading") return;

    if (auth.status === "anonymous" && !publica) {
      const redirect = sanitizeRedirectPath(pathname);
      navigate({ to: "/login", search: redirect ? { redirect } : {}, replace: true });
      return;
    }
    if (auth.status === "authenticated" && pathname === "/login") {
      navigate({ to: "/", replace: true });
    }
  }, [auth.status, pathname, publica, navigate]);

  if (auth.status === "loading") return <TelaCarregando />;
  if (auth.status === "anonymous" && !publica) return <TelaCarregando />;
  if (auth.status === "authenticated" && pathname === "/login") return <TelaCarregando />;

  return <>{children}</>;
}
