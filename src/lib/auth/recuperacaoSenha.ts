// Lógica pura do fluxo de recuperação de senha (esqueci-senha.tsx +
// redefinir-senha.tsx) — extraída para ser testável sem renderizar nada
// (mesmo padrão de src/lib/crm/*.ts). Nunca duplica a chamada real ao
// Supabase — só decide QUAL MENSAGEM mostrar a partir do resultado dela.

export const SENHA_MIN = 8;

/**
 * Erro do Supabase Auth — só os campos que esta lógica realmente lê (o SDK
 * devolve mais campos, mas nunca usamos além destes dois).
 */
export type AuthErrorMinimo = { code?: string; message: string };

/**
 * `null` = mostrar a mensagem neutra de sucesso (nunca revela se o e-mail
 * existe — Supabase, de propósito, devolve sucesso mesmo para e-mail
 * inexistente; só chega aqui um `error` de verdade quando a SOLICITAÇÃO em
 * si falhou, ex.: rate limit, rede). Nunca engole um erro real em silêncio
 * (achado real desta auditoria — a versão anterior ignorava `error` por
 * completo e sempre mostrava sucesso).
 */
export function mensagemErroRecuperacaoSenha(error: AuthErrorMinimo | null): string | null {
  if (!error) return null;
  if (error.code === "over_email_send_rate_limit") {
    return "Muitas tentativas em pouco tempo. Aguarde alguns minutos antes de tentar novamente.";
  }
  return "Não foi possível enviar o link agora. Verifique sua conexão e tente novamente.";
}

/** Mesma ideia de `mensagemErroRecuperacaoSenha`, para o `updateUser({ password })` da tela de nova senha — nunca `null` aqui (chamador só invoca quando `error` existe). */
export function mensagemErroRedefinirSenha(error: AuthErrorMinimo): string {
  const MENSAGENS_CONHECIDAS: Record<string, string> = {
    same_password: "A nova senha deve ser diferente da senha atual.",
    weak_password: "Senha muito fraca — escolha uma senha mais forte.",
    over_request_rate_limit:
      "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.",
    session_expired: "Sua sessão de recuperação expirou. Solicite um novo link.",
  };
  return (
    MENSAGENS_CONHECIDAS[error.code ?? ""] ??
    "Não foi possível redefinir a senha agora. Tente novamente em instantes."
  );
}

/** `null` = senha válida, pode prosseguir. Mesma política de tamanho mínimo usada pelo formulário (SENHA_MIN). */
export function validarNovaSenha(senha: string, confirmacao: string): string | null {
  if (senha.length < SENHA_MIN) return `A senha deve ter pelo menos ${SENHA_MIN} caracteres.`;
  if (senha !== confirmacao) return "As senhas não coincidem.";
  return null;
}
