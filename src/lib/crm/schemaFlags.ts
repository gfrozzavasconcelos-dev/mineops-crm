// ---------------------------------------------------------------------------
// Flags de disponibilidade de schema — protegem o código contra colunas que
// já existem em src/integrations/supabase/types.ts (para o build passar) mas
// AINDA NÃO foram aplicadas no banco real.
//
// PERDA_MOTIVOS_DISPONIVEL: migration 20260713100000_perda_motivos.sql
// aplicada em 2026-07-14 (`supabase db push --include-all`, confirmada via
// `supabase migration list` e via leitura direta das 3 colunas — 200 OK).
// Flag virada para `true` nesta mesma tarefa — única alteração de código
// necessária para destravar a funcionalidade.
//
// PRAZO_OPORTUNIDADES_DISPONIVEL: migration 20260713110000_prazo_
// oportunidades_negocios.sql aplicada em 2026-07-14 (`supabase db push
// --include-all`, confirmada via `supabase migration list` e via leitura
// direta das colunas — 200 OK; registros existentes receberam prioridade
// "Média" via DEFAULT, nenhuma data foi inventada). Flag virada para `true`
// nesta mesma tarefa — única alteração de código necessária.
//
// VERIFICACOES_ACEITE_DISPONIVEL: migration
// 20260715130000_verificacoes_aceite_convite.sql aplicada em 2026-07-15
// (Supabase Management API, confirmada via leitura direta das 2 colunas —
// 200 OK, valores DEFAULT em todas as linhas existentes: verificacoes_convite=0,
// verificacao_convite_em=null). Flag virada para `true` nesta mesma tarefa —
// única alteração de código necessária para destravar a funcionalidade.
// ---------------------------------------------------------------------------

/** `contatos.perda_motivos` / `oportunidades.perda_motivos` / `negocios.perda_motivos` — migration 20260713100000 (aplicada). */
export const PERDA_MOTIVOS_DISPONIVEL = true;

/** `oportunidades.proximo_followup`/`prioridade`, `negocios.proxima_acao`/`prioridade` — migration 20260713110000 (aplicada). */
export const PRAZO_OPORTUNIDADES_DISPONIVEL = true;

/**
 * Remove `perda_motivos` de um patch/insert antes de enviar ao Supabase,
 * enquanto PERDA_MOTIVOS_DISPONIVEL for `false` — nunca envia uma chave que o
 * PostgREST rejeitaria com "column does not exist". Quando a flag virar
 * `true`, esta função passa a devolver o objeto inalterado, sem precisar
 * tocar nenhum call-site.
 */
export function protegerPatchPerdaMotivos<T extends Record<string, unknown>>(patch: T): T {
  if (PERDA_MOTIVOS_DISPONIVEL) return patch;
  if (!("perda_motivos" in patch)) return patch;
  const { perda_motivos, ...resto } = patch;
  return resto as T;
}

/** Acrescenta ",perda_motivos" a uma lista de colunas de SELECT só quando a coluna já existir no banco. */
export function comSelectPerdaMotivos(colunas: string): string {
  return PERDA_MOTIVOS_DISPONIVEL ? `${colunas},perda_motivos` : colunas;
}

/**
 * Remove `proximo_followup`/`prioridade` de um patch/insert de `oportunidades`
 * antes de enviar ao Supabase, enquanto PRAZO_OPORTUNIDADES_DISPONIVEL for
 * `false` — mesmo padrão de protegerPatchPerdaMotivos. Quando a flag virar
 * `true`, devolve o objeto inalterado.
 */
export function protegerPatchPrazoOportunidades<T extends Record<string, unknown>>(patch: T): T {
  if (PRAZO_OPORTUNIDADES_DISPONIVEL) return patch;
  if (!("proximo_followup" in patch) && !("prioridade" in patch)) return patch;
  const resto = { ...patch };
  delete (resto as Record<string, unknown>).proximo_followup;
  delete (resto as Record<string, unknown>).prioridade;
  return resto as T;
}

/** Acrescenta ",proximo_followup,prioridade" a uma lista de colunas de SELECT de `oportunidades` só quando as colunas já existirem no banco. */
export function comSelectPrazoOportunidades(colunas: string): string {
  return PRAZO_OPORTUNIDADES_DISPONIVEL ? `${colunas},proximo_followup,prioridade` : colunas;
}

/**
 * Remove `proxima_acao`/`prioridade` de um patch/insert de `negocios` antes de
 * enviar ao Supabase, enquanto PRAZO_OPORTUNIDADES_DISPONIVEL for `false`.
 * `negocios.proximo_followup` NUNCA é removido aqui — já existe no banco real
 * desde antes desta migration, não é protegido pela flag.
 */
export function protegerPatchPrazoNegocios<T extends Record<string, unknown>>(patch: T): T {
  if (PRAZO_OPORTUNIDADES_DISPONIVEL) return patch;
  if (!("proxima_acao" in patch) && !("prioridade" in patch)) return patch;
  const resto = { ...patch };
  delete (resto as Record<string, unknown>).proxima_acao;
  delete (resto as Record<string, unknown>).prioridade;
  return resto as T;
}

/** Acrescenta ",proxima_acao,prioridade" a uma lista de colunas de SELECT de `negocios` só quando as colunas já existirem no banco. */
export function comSelectPrazoNegocios(colunas: string): string {
  return PRAZO_OPORTUNIDADES_DISPONIVEL ? `${colunas},proxima_acao,prioridade` : colunas;
}

/** `contatos.verificacoes_convite`/`verificacao_convite_em` — migration 20260715130000 (aplicada em 2026-07-15). Regra "Verificações sem aceite", ver src/lib/crm/verificacoesAceite.ts. */
export const VERIFICACOES_ACEITE_DISPONIVEL = true;

// protegerPatchVerificacoesAceite() removida na auditoria de saneamento
// (2026-09-04): era a guarda para quando VERIFICACOES_ACEITE_DISPONIVEL fosse
// `false`, mas a migration 20260715130000 foi aplicada em 2026-07-15 e a flag
// é `true` desde então — a função virou um `return patch` incondicional, e
// nunca teve consumidor nenhum. As outras guardas deste arquivo continuam
// porque protegem flags que AINDA podem ser `false`.

/** Acrescenta ",verificacoes_convite,verificacao_convite_em" a uma lista de colunas de SELECT de `contatos` só quando as colunas já existirem no banco. */
export function comSelectVerificacoesAceite(colunas: string): string {
  return VERIFICACOES_ACEITE_DISPONIVEL
    ? `${colunas},verificacoes_convite,verificacao_convite_em`
    : colunas;
}

/**
 * `contatos.servicos_produtos` (`text[]`) — migration
 * 20260717090000_contatos_servicos_produtos.sql aplicada (confirmada em
 * 2026-08-12 via leitura direta da coluna no banco real — 200 OK,
 * `select=servicos_produtos` retorna array em toda linha; documentação
 * anterior dizia "Não aplicada", estava desatualizada). Flag virada para
 * `true` nesta mesma tarefa — única alteração de código necessária para
 * destravar a funcionalidade. Substitui a flag `SERVICO_PRODUTO_DISPONIVEL`
 * (campo singular `servico_produto`, migration 20260716120000) — aquela
 * migration nunca foi aplicada e o campo nunca funcionou de fato (a coluna
 * nunca existiu no banco real, então toda edição era descartada em silêncio
 * pelo protegerPatch correspondente antes de chegar ao Supabase — ver
 * diagnóstico desta tarefa). Não reintroduzir
 * `servico_produto`/`SERVICO_PRODUTO_DISPONIVEL`: uma única fonte de verdade.
 */
export const SERVICOS_PRODUTOS_DISPONIVEL = true;

/**
 * Remove `servicos_produtos` de um patch/insert antes de enviar ao Supabase,
 * enquanto SERVICOS_PRODUTOS_DISPONIVEL for `false` — mesmo padrão de
 * protegerPatchPerdaMotivos. Quando a flag virar `true`, devolve o objeto
 * inalterado, sem precisar tocar nenhum call-site.
 */
export function protegerPatchServicosProduto<T extends Record<string, unknown>>(patch: T): T {
  if (SERVICOS_PRODUTOS_DISPONIVEL) return patch;
  if (!("servicos_produtos" in patch)) return patch;
  const { servicos_produtos, ...resto } = patch;
  return resto as T;
}

/** Acrescenta ",servicos_produtos" a uma lista de colunas de SELECT de `contatos` só quando a coluna já existir no banco. */
export function comSelectServicosProdutos(colunas: string): string {
  return SERVICOS_PRODUTOS_DISPONIVEL ? `${colunas},servicos_produtos` : colunas;
}

/** Aplica a mesma proteção a um filtro `.overlaps`/`.is` de `servicos_produtos` — enquanto a flag for `false`, nunca envia a cláusula (a coluna não existe no banco real ainda). */
export function podeFiltrarServicosProdutos(): boolean {
  return SERVICOS_PRODUTOS_DISPONIVEL;
}

/**
 * `historico_transicoes_status.anula_transicao_id` — APLICADA em 2026-09-05
 * pela migration `20260905120000_consolidar_crm_transicao_status_contato.sql`
 * (a `20260901120000` original nunca foi aplicada: foi arquivada em
 * `supabase/migrations_archive/` porque criaria uma sobrecarga de 9 args ao
 * lado da de 8 e reintroduziria a duplicação de marcos — todo o conteúdo dela
 * está na consolidação, já combinado com a idempotência).
 *
 * Confirmado por leitura direta do banco vivo antes de virar `true`:
 * `information_schema.columns` tem a coluna, `pg_constraint` tem o check
 * `historico_transicoes_status_anula_nao_autorreferente`, `pg_indexes` tem o
 * índice parcial, e `pg_proc` mostra UMA única assinatura de
 * `crm_transicao_status_contato` (9 args) + `crm_marcar_transicao_como_corretiva`.
 *
 * Sustenta a distinção entre histórico BRUTO (nunca apagado) e histórico
 * comercial EFETIVO (`resolverTransicoesEfetivas` em indicadores.ts): uma
 * transição com `anula_transicao_id` setado é uma CORREÇÃO OPERACIONAL
 * explícita da transição referenciada, nunca uma nova passagem comercial real.
 */
export const CORRECAO_TRANSICAO_STATUS_DISPONIVEL = true;

/** Acrescenta ",id,anula_transicao_id" a uma lista de colunas de SELECT de `historico_transicoes_status` só quando a coluna já existir no banco. */
export function comSelectCorrecaoTransicaoStatus(colunas: string): string {
  return CORRECAO_TRANSICAO_STATUS_DISPONIVEL ? `${colunas},id,anula_transicao_id` : colunas;
}

/**
 * Lança um erro explícito quando um patch tinha campos, mas ficou
 * COMPLETAMENTE vazio depois de um (ou mais) `protegerPatch*` remover
 * colunas ainda indisponíveis — sem esta checagem, `.update({})` no Supabase
 * responde com sucesso (200) sem gravar nada, e a mutation mostraria "Salvo"
 * mesmo sem nenhuma alteração real persistida. Esta foi a causa raiz do bug
 * de Serviço/Produto diagnosticado nesta tarefa: a coluna nunca existia no
 * banco, o patch virava `{}`, o Supabase confirmava sucesso do UPDATE vazio,
 * e o toast "Salvo" aparecia mesmo assim.
 *
 * Chamar logo após aplicar os protegerPatch*, ANTES do `.update()`/`.insert()`
 * ir para o Supabase — em mutations de campo único (inline edit), onde um
 * patch vazio significa "nada para esta tela fazer". Não usar em mutations
 * multi-campo (cadastro/edição completa), onde perder só um campo ainda
 * indisponível não deve bloquear o resto do salvamento — nesses casos, avisar
 * separadamente (toast complementar), nunca lançar erro.
 */
export function garantirPatchNaoVazio(
  original: Record<string, unknown>,
  filtrado: Record<string, unknown>,
): void {
  if (Object.keys(original).length > 0 && Object.keys(filtrado).length === 0) {
    throw new Error(
      "Este campo ainda não está disponível neste ambiente (migration pendente) — nenhuma alteração foi salva.",
    );
  }
}
