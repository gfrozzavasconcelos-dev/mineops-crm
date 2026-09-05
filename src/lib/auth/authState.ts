// Reducer puro do estado de sessão do AuthProvider — extraído para ser
// testável sem renderizar nada (mesmo padrão de src/lib/crm/*.ts).
import type { AuthSession as Session, AuthUser as User } from "@supabase/supabase-js";

export type AuthState =
  | { status: "loading"; session: null; user: null; isPasswordRecovery: false }
  | { status: "anonymous"; session: null; user: null; isPasswordRecovery: false }
  | { status: "authenticated"; session: Session; user: User; isPasswordRecovery: boolean };

export const ESTADO_INICIAL: AuthState = {
  status: "loading",
  session: null,
  user: null,
  isPasswordRecovery: false,
};

export const ESTADO_ANONIMO: AuthState = {
  status: "anonymous",
  session: null,
  user: null,
  isPasswordRecovery: false,
};

/**
 * Decide o próximo AuthState a partir de um evento de
 * `supabase.auth.onAuthStateChange` (ou da resolução de `getSession()`, sem
 * `event`). `isPasswordRecovery` é STICKY — uma vez `true`, só volta a
 * `false` quando a sessão vira `null` (logout/expiração), nunca por um
 * evento diferente enquanto a sessão continuar ativa: um TOKEN_REFRESHED
 * automático minutos depois (`autoRefreshToken: true`) não pode expulsar o
 * usuário do formulário de nova senha (/redefinir-senha) no meio do
 * preenchimento — achado real desta auditoria (recuperação de senha,
 * 2026-08-26). Sem essa memória, `redefinir-senha.tsx` teria que confiar só
 * no status genérico "authenticated", que também é `true` para um usuário
 * já logado normalmente que navegasse direto para a URL — nunca passou pelo
 * fluxo de recovery de verdade, mas pareceria válido do mesmo jeito.
 */
export function proximoEstadoAuth(
  estadoAnterior: AuthState,
  session: Session | null,
  event?: string,
): AuthState {
  if (!session) return ESTADO_ANONIMO;
  return {
    status: "authenticated",
    session,
    user: session.user,
    isPasswordRecovery:
      event === "PASSWORD_RECOVERY" ||
      (estadoAnterior.status === "authenticated" && estadoAnterior.isPasswordRecovery),
  };
}
