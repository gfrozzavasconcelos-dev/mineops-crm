import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { isValidEmail } from "@/lib/crm/format";
import { mensagemErroRecuperacaoSenha } from "@/lib/auth/recuperacaoSenha";

export const Route = createFileRoute("/esqueci-senha")({
  component: EsqueciSenhaPage,
});

function EsqueciSenhaPage() {
  const [email, setEmail] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setErro(null);

    if (!isValidEmail(email.trim())) {
      setErro("Informe um e-mail válido.");
      return;
    }

    setEnviando(true);
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    setEnviando(false);

    // Erro REAL da chamada (rede, rate limit, etc.) — nunca engolido em
    // silêncio (achado desta auditoria: a versão anterior ignorava
    // completamente `error` e sempre mostrava sucesso, mesmo quando a
    // solicitação nem chegou a ser aceita pelo Supabase). "E-mail não
    // encontrado" NUNCA cai aqui — o Supabase, de propósito, devolve sucesso
    // mesmo para e-mail inexistente (nunca revela se está cadastrado); só
    // falhas de infraestrutura (rede, limite de envio) geram `error` aqui.
    // mensagemErroRecuperacaoSenha (testada em recuperacaoSenha.test.ts) —
    // nunca uma segunda régua de mensagens aqui.
    const msgErro = mensagemErroRecuperacaoSenha(error);
    if (msgErro) {
      setErro(msgErro);
      return;
    }

    // Sempre a mesma mensagem de sucesso, exista ou não o e-mail no sistema —
    // nunca revela se um e-mail está cadastrado.
    setEnviado(true);
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <div className="mb-6 text-center">
          <div className="text-base font-semibold">Recuperar senha</div>
          <div className="mt-1 text-xs text-muted-foreground">
            Informe seu e-mail para receber o link de redefinição.
          </div>
        </div>

        {enviado ? (
          <p className="text-center text-sm text-muted-foreground">
            Se este e-mail estiver cadastrado, você receberá um link para redefinir sua senha em
            instantes.
          </p>
        ) : (
          <form onSubmit={onSubmit} className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="esqueci-email">E-mail</Label>
              <Input
                id="esqueci-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={enviando}
              />
            </div>
            {erro && <p className="text-sm text-destructive">{erro}</p>}
            <Button type="submit" disabled={enviando}>
              {enviando ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Enviar link de recuperação"
              )}
            </Button>
          </form>
        )}

        <Link
          to="/login"
          className="mt-4 block text-center text-xs text-muted-foreground hover:text-accent hover:underline"
        >
          Voltar ao login
        </Link>
      </Card>
    </div>
  );
}
