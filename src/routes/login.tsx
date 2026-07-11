import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { sanitizeRedirectPath } from "@/lib/crm/format";

export const Route = createFileRoute("/login")({
  component: LoginPage,
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => ({
    redirect: typeof search.redirect === "string" ? search.redirect : undefined,
  }),
});

function LoginPage() {
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [mostrarSenha, setMostrarSenha] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return; // evita duplo envio
    setErro(null);
    setEnviando(true);

    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });

    setEnviando(false);
    if (error) {
      // Mensagem genérica de propósito — nunca revela se o e-mail existe ou não.
      setErro("E-mail ou senha inválidos.");
      return;
    }

    const destino = sanitizeRedirectPath(search.redirect) ?? "/";
    navigate({ to: destino, replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 flex flex-col items-center gap-2 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-primary font-bold text-primary-foreground">
            EC
          </div>
          <div>
            <div className="text-base font-semibold">EC Projetos</div>
            <div className="text-xs text-muted-foreground">CRM EC Projetos</div>
          </div>
        </div>

        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="login-email">E-mail</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={enviando}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="login-senha">Senha</Label>
            <div className="relative">
              <Input
                id="login-senha"
                type={mostrarSenha ? "text" : "password"}
                autoComplete="current-password"
                required
                value={senha}
                onChange={(e) => setSenha(e.target.value)}
                disabled={enviando}
                className="pr-9"
              />
              <button
                type="button"
                onClick={() => setMostrarSenha((v) => !v)}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                aria-label={mostrarSenha ? "Ocultar senha" : "Mostrar senha"}
                tabIndex={-1}
              >
                {mostrarSenha ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {erro && <p className="text-sm text-destructive">{erro}</p>}

          <Button type="submit" disabled={enviando} className="mt-1">
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Entrar"}
          </Button>

          <Link
            to="/esqueci-senha"
            className="text-center text-xs text-muted-foreground hover:text-accent hover:underline"
          >
            Esqueci minha senha
          </Link>
        </form>
      </Card>
    </div>
  );
}
