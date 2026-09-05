import { test } from "node:test";
import assert from "node:assert/strict";
import { proximoEstadoAuth, ESTADO_INICIAL, ESTADO_ANONIMO, type AuthState } from "./authState.ts";
import type { AuthSession as Session } from "@supabase/supabase-js";

function fakeSession(): Session {
  return {
    access_token: "tok",
    refresh_token: "ref",
    expires_in: 3600,
    token_type: "bearer",
    user: { id: "u1" },
  } as unknown as Session;
}

test("proximoEstadoAuth: sessão null vira 'anonymous', isPasswordRecovery sempre false", () => {
  const estado = proximoEstadoAuth(ESTADO_INICIAL, null);
  assert.deepEqual(estado, ESTADO_ANONIMO);
});

test("proximoEstadoAuth: sessão + evento SIGNED_IN vira 'authenticated' com isPasswordRecovery=false", () => {
  const session = fakeSession();
  const estado = proximoEstadoAuth(ESTADO_INICIAL, session, "SIGNED_IN");
  assert.equal(estado.status, "authenticated");
  assert.equal(estado.isPasswordRecovery, false);
});

test("proximoEstadoAuth: evento PASSWORD_RECOVERY liga isPasswordRecovery=true", () => {
  const session = fakeSession();
  const estado = proximoEstadoAuth(ESTADO_INICIAL, session, "PASSWORD_RECOVERY");
  assert.equal(estado.status, "authenticated");
  assert.equal(estado.isPasswordRecovery, true);
});

test("proximoEstadoAuth: isPasswordRecovery é STICKY — um TOKEN_REFRESHED depois de PASSWORD_RECOVERY nunca desliga (nunca expulsa o usuário do formulário de nova senha no meio do preenchimento)", () => {
  const session = fakeSession();
  const comRecovery = proximoEstadoAuth(ESTADO_INICIAL, session, "PASSWORD_RECOVERY");
  assert.equal(comRecovery.isPasswordRecovery, true);

  const depoisDeRefresh = proximoEstadoAuth(comRecovery, session, "TOKEN_REFRESHED");
  assert.equal(depoisDeRefresh.status, "authenticated");
  assert.equal(
    depoisDeRefresh.isPasswordRecovery,
    true,
    "refresh automático nunca apaga o flag de recovery",
  );
});

test("proximoEstadoAuth: sessão normal (nunca passou por PASSWORD_RECOVERY) permanece isPasswordRecovery=false mesmo após vários eventos", () => {
  const session = fakeSession();
  let estado: AuthState = proximoEstadoAuth(ESTADO_INICIAL, session, "SIGNED_IN");
  estado = proximoEstadoAuth(estado, session, "TOKEN_REFRESHED");
  estado = proximoEstadoAuth(estado, session, "USER_UPDATED");
  assert.equal(estado.status, "authenticated");
  assert.equal(
    estado.isPasswordRecovery,
    false,
    "usuário logado normalmente nunca deve poder acessar /redefinir-senha via isPasswordRecovery",
  );
});

test("proximoEstadoAuth: logout (sessão vira null) reseta isPasswordRecovery — não vaza para o próximo login na mesma aba", () => {
  const session = fakeSession();
  const comRecovery = proximoEstadoAuth(ESTADO_INICIAL, session, "PASSWORD_RECOVERY");
  const depoisDeLogout = proximoEstadoAuth(comRecovery, null, "SIGNED_OUT");
  assert.deepEqual(depoisDeLogout, ESTADO_ANONIMO);
});

test("proximoEstadoAuth: getSession() inicial (sem `event`) nunca liga isPasswordRecovery sozinho", () => {
  const session = fakeSession();
  const estado = proximoEstadoAuth(ESTADO_INICIAL, session);
  assert.equal(estado.isPasswordRecovery, false);
});
