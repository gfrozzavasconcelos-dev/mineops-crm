import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/lib/auth/AuthProvider";
import { validarNovaSenha, mensagemErroRedefinirSenha } from "@/lib/auth/recuperacaoSenha";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";

export const Route = createFileRoute("/redefinir-senha")({
  component: RedefinirSenhaPage,
});

function RedefinirSenhaPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const [senha, setSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  // O link enviado por e-mail (resetPasswordForEmail) estabelece uma sessão de
  // recuperação automaticamente ao carregar esta página (supabase-js detecta o
  // token na URL e dispara o evento PASSWORD_RECOVERY — AuthProvider.tsx). Sem
  // essa sessão, o link é inválido/expirado. Checar `isPasswordRecovery`
  // especificamente (não só "authenticated" genérico) — achado real desta
  // auditoria: um usuário JÁ logado normalmente que navegasse direto para esta
  // URL também é "authenticated", mas nunca passou pelo fluxo de recovery de
  // verdade; `isPasswordRecovery` é a única fonte que distingue os dois casos.
  if (auth.status === "loading") return null;
  if (!(auth.status === "authenticated" && auth.isPasswordRecovery)) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <Card className="w-full max-w-sm p-6 text-center">
          <div className="text-base font-semibold">Link inválido ou expirado</div>
          <p className="mt-2 text-sm text-muted-foreground">
            Solicite um novo link de redefinição de senha.
          </p>
          <Link to="/esqueci-senha" className="mt-4 block text-xs text-accent hover:underline">
            Solicitar novo link
          </Link>
        </Card>
      </div>
    );
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);

    // validarNovaSenha (testada em recuperacaoSenha.test.ts) — nunca uma
    // segunda régua de validação aqui.
    const erroValidacao = validarNovaSenha(senha, confirmarSenha);
    if (erroValidacao) {
      setErro(erroValidacao);
      return;
    }

    setEnviando(true);
    const { error } = await supabase.auth.updateUser({ password: senha });
    setEnviando(false);

    if (error) {
      // mensagemErroRedefinirSenha (testada em recuperacaoSenha.test.ts) —
      // nunca um catch-all silencioso.
      setErro(mensagemErroRedefinirSenha(error));
      return;
    }

    navigate({ to: "/", replace: true });
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 text-center">
          <div className="text-base font-semibold">Definir nova senha</div>
        </div>
        <form onSubmit={onSubmit} className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="nova-senha">Nova senha</Label>
            <Input
              id="nova-senha"
              type="password"
              autoComplete="new-password"
              required
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              disabled={enviando}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="confirmar-senha">Confirmar nova senha</Label>
            <Input
              id="confirmar-senha"
              type="password"
              autoComplete="new-password"
              required
              value={confirmarSenha}
              onChange={(e) => setConfirmarSenha(e.target.value)}
              disabled={enviando}
            />
          </div>
          {erro && <p className="text-sm text-destructive">{erro}</p>}
          <Button type="submit" disabled={enviando}>
            {enviando ? <Loader2 className="h-4 w-4 animate-spin" /> : "Salvar nova senha"}
          </Button>
        </form>
      </Card>
    </div>
  );
}
