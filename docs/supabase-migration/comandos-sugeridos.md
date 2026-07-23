# Comandos sugeridos (referência — não executar automaticamente)

> Todos os comandos abaixo usam **placeholders** entre `<...>`. Nenhum foi
> executado nesta tarefa. Substituir os placeholders manualmente, revisar
> cada comando, e só então rodar — com autorização explícita para aquela
> execução específica.
>
> Placeholders usados: `<OLD_DB_URL>`, `<NEW_DB_URL>`, `<OLD_PROJECT_REF>`,
> `<NEW_PROJECT_REF>`, `<LOCAL_BACKUP_FILE>`. Nenhum tem valor real neste
> arquivo — nem senha, nem connection string, nem service_role key.

## 1. Dump de schema (só estrutura, sem dados)

```bash
pg_dump "<OLD_DB_URL>" \
  --schema-only \
  --schema=public \
  --no-owner \
  --no-privileges \
  --file=schema_origem.sql
```

## 2. Dump de dados (só dados, sem estrutura)

```bash
pg_dump "<OLD_DB_URL>" \
  --data-only \
  --schema=public \
  --no-owner \
  --file=dados_origem.sql
```

## 3. Dump completo (schema + dados, formato custom — mais flexível para restore parcial)

```bash
pg_dump "<OLD_DB_URL>" \
  --format=custom \
  --schema=public \
  --no-owner \
  --no-privileges \
  --file="<LOCAL_BACKUP_FILE>"
```

## 4. Alternativa já existente no projeto (via REST, não pg_dump)

```bash
# Já documentado em MIGRACAO_SUPABASE.md Seção 4.5 — usa VITE_SUPABASE_URL /
# VITE_SUPABASE_PUBLISHABLE_KEY do .env/.env.local, não uma connection string.
npm run backup:supabase
```

## 5. Restore no novo banco

```bash
# Se usou o dump em formato custom (item 3):
pg_restore \
  --dbname="<NEW_DB_URL>" \
  --no-owner \
  --no-privileges \
  "<LOCAL_BACKUP_FILE>"

# Se usou dump em texto simples (itens 1 e 2), nessa ordem — schema antes dos dados:
psql "<NEW_DB_URL>" --file=schema_origem.sql
psql "<NEW_DB_URL>" --file=dados_origem.sql
```

Alternativa recomendada para este projeto especificamente (evita o bug já
conhecido da coluna gerada `empresas.nome_normalizado`): adaptar
`scripts/import-to-new-supabase.ts`, que já:

- lê o backup de `backups/supabase-current/<timestamp>/`;
- remove colunas geradas antes de inserir;
- preserva os `id` originais;
- aborta se a URL resolvida apontar para o projeto errado
  (`OLD_PROJECT_REF`).

Trocar `OLD_PROJECT_REF`/o alvo de destino nesse script exige revisão manual
antes de rodar — não é para ser editado e executado sem revisão.

## 6. Aplicar as migrations do zero no destino (schema via Supabase CLI)

```bash
# Com a CLI do Supabase autenticada e supabase/config.toml apontando para <NEW_PROJECT_REF>:
supabase db push
```

## 7. Validação básica via psql — conferir tabelas existem

```bash
psql "<NEW_DB_URL>" -c "\dt public.*"
```

## 8. Validação básica via psql — conferir RLS habilitada

```bash
psql "<NEW_DB_URL>" -c "
select relname, relrowsecurity
from pg_class
where relnamespace = 'public'::regnamespace
  and relkind = 'r'
order by relname;
"
```

## 9. Comparação de contagem de linhas por tabela (origem vs. destino)

Rodar contra os dois bancos separadamente e comparar manualmente (nunca
colar os dois resultados lado a lado num commit/log compartilhado se algum
deles contiver dado sensível em outra coluna do mesmo resultado — aqui é só
contagem, não há risco, mas o hábito importa):

```sql
select 'empresas' as tabela, count(*) from public.empresas
union all select 'contatos', count(*) from public.contatos
union all select 'responsaveis', count(*) from public.responsaveis
union all select 'interacoes', count(*) from public.interacoes
union all select 'tarefas', count(*) from public.tarefas
union all select 'oportunidades', count(*) from public.oportunidades
union all select 'negocios', count(*) from public.negocios
union all select 'negocios_contatos', count(*) from public.negocios_contatos
union all select 'modelos_mensagem', count(*) from public.modelos_mensagem
union all select 'config_listas', count(*) from public.config_listas
order by tabela;
```

```bash
psql "<OLD_DB_URL>" -f contagem_por_tabela.sql   # rodar contra a origem
psql "<NEW_DB_URL>" -f contagem_por_tabela.sql   # rodar contra o destino, comparar manualmente
```

## Nunca incluir nestes comandos

- Senha real do banco (a `<OLD_DB_URL>`/`<NEW_DB_URL>` deve ser preenchida
  manualmente pelo usuário no momento da execução, nunca salva em arquivo
  versionado).
- Connection string real (mesma regra).
- `service_role key` real — os comandos `psql`/`pg_dump`/`pg_restore` usam a
  connection string direta do Postgres (usuário/senha do banco), não a API
  key do Supabase; ainda assim, essa connection string é tão sensível quanto
  uma service_role key e nunca deve ser commitada.
