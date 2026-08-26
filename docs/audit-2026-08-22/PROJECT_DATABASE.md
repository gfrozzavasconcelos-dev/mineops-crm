# Banco de dados — Supabase Postgres (auditoria 2026-08-22)

Projeto ativo: `biwzcyeziuggvnsvyyks` ("CRM EC Projetos", eu-west-1) — `supabase/config.toml`. CONFIRMADO via arquivo, não via conexão viva.

## Regra mestra desta seção

**Nenhuma migration teve seu estado de aplicação real confirmado nesta auditoria** (sem acesso a banco vivo). Os headers "APLICADA"/"NÃO APLICADA" dentro dos próprios arquivos SQL são **conhecidamente não confiáveis** — a migration `20260724100000` se autocorrige e instrui "não confiar nele". A evidência disponível é: (a) o `types.ts` gerado (reflete o schema real na última geração), (b) narrativa em `docs/claude/current-state.md`/`supabase-e-migrations.md` sobre testes REST feitos em sessões passadas. Tudo isso é classificado INFERIDO, nunca CONFIRMADO por esta sessão.

## As 13 tabelas

1. **responsaveis** — `id, nome, email, ativo, created_at, updated_at`.
2. **empresas** — `id, nome, nome_normalizado (GERADA, lower(trim(nome))), pais, estado, segmento, tipo_operacao, porte, website, linkedin, status, prioridade, mapeada, responsavel_id→responsaveis(SET NULL)`. (`commodity` existia, dropada por migration — ver seção Migrations).
3. **contatos** — `id, nome, empresa_id→empresas(SET NULL), cargo, area, senioridade, linkedin, linkedin_normalizado (uniq parcial), linkedin_chave (GERADA), nome_normalizado (GERADA), email, telefone, pais, idioma, prioridade, status, canal_principal, data_primeira_abordagem, data_ultima_interacao, proximo_followup, responsavel_id→responsaveis(SET NULL), tags, fonte, canais_conversa, motivo_perda, perda_motivos, servicos_produtos, verificacoes_convite, verificacao_convite_em`. Sem CHECK em `status` (validação só na app).
4. **interacoes** — `id, contato_id→contatos(CASCADE), empresa_id→empresas(SET NULL), data, canal, tipo, resumo, resultado, proxima_acao, proximo_followup, responsavel_id→responsaveis(SET NULL)`.
5. **tarefas** — `id, titulo, tipo, contato_id→contatos(SET NULL, legado), empresa_id→empresas(SET NULL), data_vencimento, prioridade, status, responsavel_id→responsaveis(SET NULL), observacoes, concluida_em`.
6. **oportunidades** — `id, nome, empresa_id→empresas(SET NULL), contato_id→contatos(SET NULL), etapa, valor_estimado, probabilidade, data_abertura, data_prevista_fechamento, responsavel_id→responsaveis(SET NULL), proxima_acao, motivo_perda, perda_motivos, proximo_followup, prioridade`.
7. **negocios** — `id, nome, empresa_id→empresas(SET NULL), responsavel_id→responsaveis(SET NULL), status, produto, tipo_venda, tipo_licenca, periodo_contratado, quantidade_licencas, duracao_meses, valor_licenca, valor_total, moeda, inclui_suporte/treinamento/consultoria, data_envio_proposta, data_prevista_fechamento, proximo_followup, probabilidade, motivo_perda, perda_motivos, proxima_acao, prioridade, link_proposta`.
8. **negocios_contatos** — N:N, `negocio_id→negocios(CASCADE)`, `contato_id→contatos(CASCADE)`, unique `(negocio_id,contato_id)`.
9. **tarefa_contatos** — N:N, `tarefa_id→tarefas(CASCADE)`, `contato_id→contatos(CASCADE, NOT NULL)`, unique `(tarefa_id,contato_id)`. **Achado**: código comenta "SET NULL", real é CASCADE (ver PROJECT_TECH_DEBT.md).
10. **historico_transicoes_status** — `id, contato_id→contatos(CASCADE)`, `empresa_id/responsavel_id→(SET NULL)`, `status_anterior, status_novo, data_transicao, origem_alteracao, observacao`. Grants: só `SELECT,INSERT` para anon/authenticated (sem UPDATE/DELETE) — mas RLS ainda é `FOR ALL`. **Achado**: CASCADE aqui apaga a auditoria junto com o contato (contradiz "nunca apagada").
11. **proxima_acao_empresa** — `id, empresa_id→empresas(CASCADE), descricao, contato_id/proximo_contato_sugerido_id→contatos(SET NULL), data_prevista, hora, responsavel_id/criado_por/atualizado_por→responsaveis(SET NULL), prioridade, status, origem`.
12. **modelos_mensagem** — standalone, `nome, tipo, canal, idioma, texto, variaveis`.
13. **config_listas** — standalone, `tipo, valor, ordem`, unique `(tipo, lower(valor))`.

## RLS (CONFIRMADO da SQL; aplicação real NÃO CONFIRMADA)

- Estado original (toda tabela): `ENABLE RLS` + policy `FOR ALL USING (true) WITH CHECK (true)` — totalmente aberta.
- Migration de fechamento `20260724100000_rls_exige_autenticacao.sql`: substitui, nas 13 tabelas, por `FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL)`. `anon` perde acesso efetivo a linhas; `authenticated` mantém acesso total e IGUAL para todos — **não é RBAC real**, só um portão autenticado/anônimo. Rollback completo comentado no mesmo arquivo. Header autocorrigido para "APLICADA EM PRODUÇÃO" citando teste REST anterior — INFERIDO, não confirmado nesta sessão.
- Nenhuma tabela sem RLS habilitada e sem policy — confirmado por leitura de todo `CREATE TABLE`.

## `service_role` (CONFIRMADO seguro)

- Único ponto de referência real: `src/integrations/supabase/client.server.ts` — client `supabaseAdmin`, `persistSession:false`, lido de `process.env.SUPABASE_SERVICE_ROLE_KEY`. **Zero importadores** em todo o resto do `src/` — código presente, não conectado a nenhuma rota hoje.
- Nenhuma extensão, worker ou script usa `service_role`.
- Nenhum valor de secret foi lido ou exposto nesta auditoria.

## Auth

- Client browser: anon/publishable key, `localStorage`, `persistSession:true`, `autoRefreshToken:true`.
- `AuthProvider` (`src/lib/auth/AuthProvider.tsx`): estados loading/anonymous/authenticated; limpa o cache do React Query em `SIGNED_OUT` (proteção contra fuga de dados entre usuários em máquina compartilhada).
- `RouteGuard`: só 3 rotas públicas (`/login`,`/esqueci-senha`,`/redefinir-senha`); todo o resto exige sessão.
- Middleware de servidor `requireSupabaseAuth` valida um JWT real (`Bearer`) e consulta com o token do PRÓPRIO usuário, nunca admin — RLS continua valendo.
- **RBAC: não implementado, decisão deliberada** — todo usuário autenticado tem acesso idêntico.

## Funções/RPC (CONFIRMADO)

- Só 2 funções custom: `update_updated_at_column()` (trigger de `updated_at`, 9 tabelas) e `immutable_unaccent(text)` (suporte às colunas geradas).
- `supabase.rpc(...)` **nunca é chamado** por nenhum código de app (só aparece como string literal num teste que lista métodos de escrita proibidos).

## Backfills

- `supabase/backfills/20260717_backfill_simul8_contatos.sql` — preparado, UPDATE comentado, nunca executado; substituído por `scripts/backfill-simul8-responsavel-guilherme.ts`, que a documentação afirma ter sido executado com autorização contra 3285 contatos reais em 2026-08-12 (**INFERIDO**, narrativa de doc, não confirmado ao vivo nesta sessão).

## Integridade de dados

- Uniques: `empresas_nome_normalizado_uniq`, `contatos_linkedin_uniq`, `contatos_nome_empresa_uniq`, `contatos_linkedin_normalizado_uniq`, `config_listas_tipo_valor_uniq`, `negocios_contatos_uniq`, `tarefa_contatos_uniq`.
- Sem CHECK constraints em nenhuma coluna tipo-enum (status/prioridade/etapa) — validação só na aplicação, por convenção documentada repetidamente.
- Colunas geradas STORED: `empresas.nome_normalizado`, `contatos.linkedin_chave`, `contatos.nome_normalizado`.

## Performance / padrões de acesso

- Índices cobrem os filtros mais comuns (`status`, `prioridade`, `responsavel_id`, `empresa_id`, `contato_id`), GIN em colunas array, GIN trigram em `nome/cargo/email` (pg_trgm, migration com header "NÃO APLICADA" — status real incerto).
- `fetchAllRows` (`src/lib/crm/fetchAll.ts`) — pagina em lotes de 1000 (contorna limite padrão do PostgREST), usado deliberadamente para DOWNLOAD DE TABELA INTEIRA no client em ~27 pontos (Dashboard, Indicadores, Empresas, Oportunidades, Negócios, Interações, Tarefas, Importar) — nunca para a listagem paginada de `/contatos`, que usa `.range()` server-side.

## Evento de infraestrutura documentado (contexto importante)

`MIGRACAO_SUPABASE.md` documenta uma migração completa de projeto Supabase (`fhsjmfpivwlvamuiwqqd` → `biwzcyeziuggvnsvyyks`). O próprio arquivo termina descrevendo um bloqueio não resolvido (`PGRST205`); documentação mais recente (`current-state.md`) descreve o projeto de destino como já em produção — ou seja, o bloqueio foi resolvido sem atualizar `MIGRACAO_SUPABASE.md`. Tratar esse arquivo como HISTÓRICO, não como estado atual.
