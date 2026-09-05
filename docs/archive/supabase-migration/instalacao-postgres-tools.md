# Instalação das ferramentas PostgreSQL (`pg_dump`, `psql`, `pg_restore`)

> Necessário para o caminho **recomendado** de migração (backup/restore
> completo, fiel ao schema real — schema + dados + índices únicos). Sem
> essas ferramentas, só o fallback via `npm run backup:supabase` (REST) fica
> disponível, que tem limitações (ver `MIGRACAO_SUPABASE.md`, seção de
> checklist de backup).
>
> Confirmado neste ambiente (checagem feita nesta tarefa): **`pg_dump`,
> `psql` e `pg_restore` não estão instalados.** `winget` está disponível,
> o que viabiliza a opção 2 abaixo.

## Opção 1 — Instalador oficial do PostgreSQL

1. Baixar o instalador em `https://www.postgresql.org/download/windows/`
   (via o link do EnterpriseDB — é o mesmo mantido pela comunidade oficial
   do PostgreSQL para Windows).
2. Rodar o instalador. Durante a instalação:
   - Não é necessário instalar o servidor PostgreSQL em si, só o
     **Command Line Tools** (`pg_dump`, `psql`, `pg_restore`) — o instalador
     permite desmarcar "PostgreSQL Server" e "pgAdmin" se só quiser os
     clientes de linha de comando.
   - Anotar o caminho de instalação (padrão: `C:\Program Files\PostgreSQL\<versão>\bin`).
3. Adicionar `C:\Program Files\PostgreSQL\<versão>\bin` ao `PATH` do Windows,
   se o instalador não fizer isso automaticamente (Configurações → Sistema →
   Sobre → Configurações avançadas do sistema → Variáveis de Ambiente →
   `Path` → Editar → Novo).

## Opção 2 — via `winget` (mais rápido, `winget` já disponível neste ambiente)

```powershell
winget install -e --id PostgreSQL.PostgreSQL
```

Isso instala a distribuição completa (servidor + clientes). Se preferir só
os clientes de linha de comando, o pacote da EnterpriseDB via `winget` não
separa isso facilmente — nesse caso, usar a Opção 1 e desmarcar o servidor
manualmente, ou aceitar instalar o servidor também (não precisa iniciá-lo/
usá-lo — só os binários em `bin/` importam para os scripts desta pasta).

## Como validar a instalação

Depois de instalar, **reiniciar o terminal (e o VS Code, se estiver
integrado ao terminal)** — o `PATH` só é recarregado em uma sessão nova.

```powershell
pg_dump --version
psql --version
pg_restore --version
```

Cada comando deve responder com uma versão (ex.: `pg_dump (PostgreSQL) 16.x`).
Se aparecer "não é reconhecido como nome de cmdlet..." mesmo depois de
reiniciar o terminal, o `PATH` não foi atualizado corretamente — conferir a
variável de ambiente manualmente (Opção 1, passo 3).

## Depois de confirmado

Só depois que os 3 comandos acima responderem corretamente, seguir para
`scripts/supabase-migration/README.md` (ordem de uso completa: backup →
restore → validação).

## Se não for possível instalar agora

O projeto já tem um caminho alternativo funcional, sem depender destas
ferramentas: `npm run backup:supabase` (script
`scripts/backup-supabase-data.ts`, via API REST do Supabase). **Mas é um
fallback limitado** — não gera um dump binário/schema completo, não captura
funções/triggers/policies automaticamente, e não deve ser usado sozinho para
um restore completo de schema no destino sem essas limitações estarem claras
para quem for executar (ver `MIGRACAO_SUPABASE.md`, checklist de backup, e
`docs/supabase-migration/retomada-migracao.md`).
