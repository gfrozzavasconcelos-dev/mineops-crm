import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { AuthSession as Session } from "@supabase/supabase-js";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { type AuthState, ESTADO_INICIAL, ESTADO_ANONIMO, proximoEstadoAuth } from "./authState";

type AuthContextValue = AuthState & { signOut: () => Promise<void> };

const AuthContext = createContext<AuthContextValue | null>(null);

/**
 * Login simples por e-mail/senha (Supabase Auth) — sem perfil de acesso, sem
 * vínculo com a tabela `responsaveis`, sem RBAC. Decisão do projeto: uma
 * empresa pequena, todo usuário autenticado tem o mesmo acesso ao CRM.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>(ESTADO_INICIAL);
  const queryClient = useQueryClient();

  useEffect(() => {
    let ativo = true;

    // Transição de estado é pura — ver proximoEstadoAuth (authState.ts,
    // testado ali) para a régua completa de `isPasswordRecovery` (sticky).
    function aplicarSessao(session: Session | null, event?: string) {
      if (!ativo) return;
      setState((prev) => proximoEstadoAuth(prev, session, event));
    }

    // .catch: sem isso, uma falha aqui (rede/storage) deixava o app preso em
    // status "loading" para sempre — nenhum outro caminho leva a "anonymous"
    // além desta promise e do listener abaixo (achado da auditoria de estabilidade).
    supabase.auth
      .getSession()
      .then(({ data }) => aplicarSessao(data.session))
      .catch(() => aplicarSessao(null));
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      aplicarSessao(session, event);
      // Cobre logout disparado em OUTRA aba (evento propagado via storage
      // pelo próprio supabase-js) e expiração de sessão sem passar pelo
      // signOut() local — mesmo risco de cache "vazando" para o próximo
      // usuário descrito acima, só que sem o clique explícito em "Sair".
      if (event === "SIGNED_OUT") queryClient.clear();
    });

    return () => {
      ativo = false;
      subscription.subscription.unsubscribe();
    };
  }, [queryClient]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setState(ESTADO_ANONIMO);
    // Achado da auditoria de segurança: sem isto, o cache do React Query
    // (contatos, empresas, negócios etc.) permanecia em memória após o
    // logout — em um computador compartilhado, um segundo usuário logando
    // na mesma aba podia ver por um instante os dados em cache do usuário
    // anterior antes do refetch. `clear()` remove tudo (não só invalida),
    // já que não há mais nenhum usuário autenticado para quem manter cache.
    queryClient.clear();
  }, [queryClient]);

  // Sem useMemo, este objeto era recriado a cada render do AuthProvider (raro,
  // mas qualquer consumidor de useAuth() que dependa de igualdade referencial —
  // ex.: useEffect([signOut]) — rerenderizava/reexecutava sem necessidade.
  const value = useMemo<AuthContextValue>(() => ({ ...state, signOut }), [state, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth deve ser usado dentro de <AuthProvider>");
  return ctx;
}
