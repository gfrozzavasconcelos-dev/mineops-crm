# Scripts de migração Supabase (PowerShell)

> Scripts para o caminho **recomendado** de migração (via `pg_dump`/`psql`/
> `pg_restore` — schema + dados completos, mais fiel que o fallback via REST).
> Nenhum script tem credencial hardcoded — todos leem de variáveis de
> ambiente definidas manualmente pelo usuário, num terminal interativo, nunca
> salvas em arquivo versionado.

## Pré-requisito

`pg_dump`, `psql` e `pg_restore` instalados e no `PATH`. Ver
`docs/supabase-migration/instalacao-postgres-tools.md` se ainda não
estiverem (confirmado nesta tarefa: **não estão instalados neste
ambiente**).

```powershell
pg_dump --version
psql --version
pg_restore --version
```

## Ordem de uso

### 1. Instalar as ferramentas PostgreSQL

Ver `docs/supabase-migration/instalacao-postgres-tools.md`.

### 2. Definir `OLD_DB_URL` localmente (nunca em arquivo versionado)

Connection string do Postgres do projeto de origem
(`fhsjmfpivwlvamuiwqqd`/`mineops-crm`) — pegar em Supabase → Project
Settings → Database → Connection string (modo "URI"), com a senha do banco
(não é a mesma coisa que a anon/publishable key).

```powershell
$env:OLD_DB_URL = "postgresql://postgres:<SENHA>@<HOST_ORIGEM>:5432/postgres"
```

### 3. Rodar o backup

```powershell
.\scripts\supabase-migration\backup-current-supabase.ps1
```

Gera 3 arquivos em `.local-migration/` (pasta ignorada pelo Git): schema,
dados e um dump completo em formato custom. O script falha se `OLD_DB_URL`
não estiver definida ou não contiver o project ref de origem esperado.

### 4. Definir `NEW_DB_URL` localmente (nunca em arquivo versionado)

Connection string do Postgres do projeto **Supabase Pro de destino** — pegar
no painel desse projeto, mesma tela (Project Settings → Database →
Connection string).

```powershell
$env:NEW_DB_URL = "postgresql://postgres:<SENHA>@<HOST_DESTINO_PRO>:5432/postgres"
```

### 5. Rodar o restore

```powershell
.\scripts\supabase-migration\restore-to-new-supabase.ps1
```

O script:

- falha se `NEW_DB_URL` não estiver definida;
- falha se `NEW_DB_URL` apontar para o projeto de origem (proteção contra
  restaurar em cima do banco errado);
- **pede confirmação explícita** (digitar `RESTAURAR`) antes de executar
  qualquer coisa — precisa ser rodado num terminal interativo, não em
  automação.

### 6. Rodar a validação

```powershell
.\scripts\supabase-migration\validate-new-supabase.ps1
```

Gera `.local-migration/validation-output.log` (também ignorado pelo Git) com
tabelas, contagens por tabela, functions, triggers e status de RLS. Abrir o
arquivo manualmente para conferir.

## O que nunca commitar

- Nada dentro de `.local-migration/` (dumps, logs de validação).
- `OLD_DB_URL`/`NEW_DB_URL` em qualquer arquivo — só em variável de ambiente
  da sessão do terminal.
- `.env`, `.env.local`, `.env.production`.

## Exemplo completo (com placeholders — nunca colar credenciais reais aqui)

```powershell
$env:OLD_DB_URL = "postgresql://postgres:<SENHA_ORIGEM>@<HOST_ORIGEM>:5432/postgres"
.\scripts\supabase-migration\backup-current-supabase.ps1

$env:NEW_DB_URL = "postgresql://postgres:<SENHA_DESTINO>@<HOST_DESTINO_PRO>:5432/postgres"
.\scripts\supabase-migration\restore-to-new-supabase.ps1
# digitar RESTAURAR quando solicitado

.\scripts\supabase-migration\validate-new-supabase.ps1
```
