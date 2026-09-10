# Resultado da validação — CRM EC Projetos (destino exclusivo do CRM)

> Migração real executada nesta tarefa. Origem: `mineops-crm`
> (`fhsjmfpivwlvamuiwqqd`). Destino: **CRM EC Projetos**
> (`biwzcyeziuggvnsvyyks`), projeto novo e exclusivo do CRM (não
> compartilhado com EC Data/ECProjetos). Nenhuma chave, dump ou CSV real está
> reproduzido neste arquivo.

## Método

- **Backup da origem**: `npm run backup:supabase` (com `OLD_SUPABASE_URL`/
  `OLD_SUPABASE_KEY` apontando para `mineops-crm`) — exportou as 10 tabelas
  conhecidas para uma pasta local em `backups/supabase-current/` (fora do
  Git).
- **Schema no destino**: aplicado via `supabase db push` (as 6 migrations de
  `supabase/migrations/*.sql`).
- **Importação**: `npm run migrate:new-supabase` (dry-run e depois
  `--apply`), com `NEW_SUPABASE_URL`/`NEW_SUPABASE_KEY` apontando para o
  destino. O script confirmou nos logs: `Destino: CRM EC Projetos
(biwzcyeziuggvnsvyyks)`.
- **Validação**: como a API REST do destino estava indisponível no momento
  da execução (ver "Bloqueio encontrado" abaixo), a comparação origem vs.
  destino foi feita por **acesso direto ao Postgres** (`supabase db query
--linked`), não pela API REST.

## ⚠️ Bloqueio encontrado durante a importação

A API REST (PostgREST) do destino respondeu `404 PGRST205` ("tabela não
encontrada no schema cache") para **todas** as tabelas durante toda a
execução — mesmo após:

- `NOTIFY pgrst, 'reload schema';` (executado diretamente no Postgres);
- um DDL novo (`COMMENT ON TABLE`), para forçar o event trigger de reload;
- um **restart completo do projeto pelo painel do Supabase** (feito pelo
  usuário a pedido).

Verificado, por acesso direto ao Postgres, que **nada disso é causa raiz**:

| Verificação                                                      | Resultado                     |
| ---------------------------------------------------------------- | ----------------------------- |
| Tabelas existem no schema `public`                               | Sim, todas as 10              |
| `db_schema` do Data API inclui `public`                          | Sim (`public,graphql_public`) |
| Grants `SELECT/INSERT/UPDATE/DELETE` para `anon`/`authenticated` | Sim, em todas as tabelas      |
| `USAGE` no schema `public` para `anon`/`authenticated`           | Sim                           |
| Event triggers `pgrst_ddl_watch`/`pgrst_drop_watch`              | Existem e habilitados         |
| Projeto ativo (`status`)                                         | `ACTIVE_HEALTHY`              |

Por eliminação, isso indica uma falha da própria plataforma Supabase neste
projeto específico (possivelmente ligada ao provisionamento do novo sistema
de chaves `sb_publishable_`/`sb_secret_`), fora do alcance de correção via
API/CLI com o token disponível (a tentativa de reiniciar o serviço PostgREST
via Management API retornou "privilégios insuficientes").

**Consequência prática**: a contagem "importados" do log real ficou em 0 (a
importação via REST falhou com o mesmo erro `PGRST205`) — mas os dados **já
estavam presentes e corretos** no destino antes desta execução (ver
`MIGRACAO_SUPABASE.md`, "Status atual da execução", para a hipótese de como
isso aconteceu). Este documento valida o que está lá **de fato**, via
acesso direto ao banco.

**Ação recomendada antes de prosseguir**: confirmar que
`GET https://biwzcyeziuggvnsvyyks.supabase.co/rest/v1/empresas?select=id&limit=1`
responde `200` (não `404`). Se persistir, abrir chamado com o suporte do
Supabase — não é algo que se resolve rodando os scripts de novo.

## Contagens por tabela — origem vs. destino

| Tabela            | Origem | Destino | Bate? |
| ----------------- | ------ | ------- | ----- |
| empresas          | 45     | 45      | ✅    |
| contatos          | 2.866  | 2.866   | ✅    |
| responsaveis      | 3      | 3       | ✅    |
| interacoes        | 0      | 0       | ✅    |
| tarefas           | 1      | 1       | ✅    |
| oportunidades     | 2      | 2       | ✅    |
| negocios          | 0      | 0       | ✅    |
| negocios_contatos | 0      | 0       | ✅    |
| modelos_mensagem  | 4      | 4       | ✅    |
| config_listas     | 40     | 40      | ✅    |

## Contatos por status — origem vs. destino

| Status           | Origem | Destino | Bate? |
| ---------------- | ------ | ------- | ----- |
| Não abordado     | 2.618  | 2.618   | ✅    |
| Convite enviado  | 224    | 224     | ✅    |
| Mensagem enviada | 19     | 19      | ✅    |
| Respondeu        | 4      | 4       | ✅    |
| Sem interesse    | 1      | 1       | ✅    |

## Outras verificações

| Verificação                                               | Origem                                                                                                       | Destino                          | Bate? |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------- | ----- |
| Contatos sem empresa vinculada                            | 0                                                                                                            | 0                                | ✅    |
| Contatos sem LinkedIn                                     | 0                                                                                                            | 0                                | ✅    |
| Grupos de LinkedIn duplicado                              | 0                                                                                                            | — (nada a checar, origem já é 0) | ✅    |
| Contatos com `empresa_id` inválido (FK quebrada)          | —                                                                                                            | 0                                | ✅    |
| `empresas.nome_normalizado` gerado corretamente           | —                                                                                                            | Sim (ex.: "Vale" → "vale")       | ✅    |
| Top 5 empresas por nº de contatos, mesma ordem e contagem | Mineração Usiminas (323), Antofagasta Minerals (254), Codelco (250), Norsk Hydro (190), Nexa Resources (142) | Idêntico                         | ✅    |

## Tabelas principais do CRM — presença confirmada

`empresas`, `contatos`, `interacoes`, `tarefas`, `oportunidades`,
`negocios`, `negocios_contatos`, `modelos_mensagem`, `config_listas`,
`responsaveis` — todas presentes no destino, com schema idêntico ao
aplicado pelas 6 migrations.

## Conclusão

Dados da origem e do destino **batem exatamente** em todas as dimensões
verificadas. O único pendente é o bloqueio de API REST descrito acima —
**não é um problema de dados**, é um problema de disponibilidade da camada
REST do Supabase neste projeto, que precisa ser resolvido antes do teste
local (`teste-local-crm-ec-projetos.md`) e antes de qualquer troca no
Lovable.
