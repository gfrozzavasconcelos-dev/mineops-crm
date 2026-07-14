// lib/crmStub.js — Seção 18: interfaces internas preparadas para a FUTURA
// integração com o CRM. Enquanto a integração não estiver ativa, TODAS
// devolvem INTEGRACAO_CRM_NAO_ATIVADA — nenhuma faz qualquer requisição de
// rede, nenhuma usa host_permission/URL/chave do Supabase. Isso é
// intencional nesta etapa (ver CLAUDE.md/pedido do usuário) — não remover o
// bloqueio sem autorização explícita.

export const INTEGRACAO_CRM_NAO_ATIVADA = "INTEGRACAO_CRM_NAO_ATIVADA";

/** Futuro: listar empresas do CRM para o seletor da tela de revisão. */
export async function listarEmpresasCRM() {
  return { ok: false, code: INTEGRACAO_CRM_NAO_ATIVADA, empresas: [] };
}

/** Futuro: verificar se um contato já existe no CRM (dedup por LinkedIn). */
export async function buscarContatoExistente(_linkedin) {
  return { ok: false, code: INTEGRACAO_CRM_NAO_ATIVADA, contato: null };
}

/** Futuro: enviar ao CRM os contatos selecionados na tela de revisão. */
export async function enviarContatosSelecionados(_contatosSelecionados, _empresaCrmId) {
  return {
    ok: false,
    code: INTEGRACAO_CRM_NAO_ATIVADA,
    enviados: [],
    duplicados: [],
    ignorados: [],
    erros: [],
  };
}

/** Futuro: relatório consolidado de uma tentativa de envio. */
export async function gerarRelatorioEnvio(_resultadoEnvio) {
  return { ok: false, code: INTEGRACAO_CRM_NAO_ATIVADA, relatorio: null };
}
