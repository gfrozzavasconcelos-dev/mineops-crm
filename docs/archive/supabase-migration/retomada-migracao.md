# Retomada da migração Supabase — após interrupção

> Investigação feita depois que o computador desligou no meio da execução da
> tarefa anterior de preparação de backup/restore. Nenhum comando destrutivo
> foi rodado nesta investigação — só leitura (`git status`, `ls`, checagem de
> variáveis de ambiente sem imprimir valor, checagem de ferramentas
> instaladas).

## Data da retomada

Sessão atual, imediatamente após a notificação de desligamento — sem novos
commits desde `d1f05a8` (`git log` confirmado abaixo).

## 1. Arquivos locais da migração encontrados

| Item esperado pela tarefa anterior                              | Estado encontrado                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.local-migration/`                                             | **Não existe** — nunca foi criada                                                                                                                                                                                                                                                                                                                                    |
| `scripts/supabase-migration/*.sh`/`.ps1`                        | **Não existem** — pasta `scripts/supabase-migration/` nunca foi criada                                                                                                                                                                                                                                                                                               |
| Dumps (`.dump`/`.sql`/`.backup`) fora de `supabase/migrations/` | **Nenhum encontrado** em busca no repositório inteiro                                                                                                                                                                                                                                                                                                                |
| Logs técnicos locais da migração                                | **Nenhum encontrado**                                                                                                                                                                                                                                                                                                                                                |
| `docs/supabase-migration/`                                      | Existe, mas só com os arquivos já commitados na tarefa anterior a esta (`README.md`, `checklist-pre-migracao.md`, `checklist-validacao-pos-migracao.md`, `plano-rollback.md`, `comandos-sugeridos.md`, `env-template.md` — commit `d1f05a8`). `resultado-validacao.md` e `teste-local-novo-supabase.md` (que seriam criados na tarefa interrompida) **não existem**. |

**Conclusão**: a tarefa anterior foi interrompida **antes** de criar qualquer
arquivo novo — a última ação registrada foi uma checagem de disponibilidade
de ferramentas (`pg_dump`/`psql`/`pg_restore`), que retornou "não encontrado"
para as três. Nenhum script de backup/restore chegou a ser escrito.

## 2. Scripts

`scripts/supabase-migration/` não existe — não há script para revisar, nem
log de qual etapa estava rodando, porque nenhum script chegou a ser criado
ou executado. Os únicos scripts relacionados a Supabase no repositório
continuam sendo os 6 já existentes em `scripts/` (`backup-supabase-data.ts`,
`import-contatos.ts`, `import-to-new-supabase.ts`,
`normalize-status-abordagem.ts`, `normalize-etapa-oportunidades.ts`,
`update-contact-status-from-csv.ts`) — nenhum deles foi rodado nesta janela
(nenhuma variável de ambiente necessária estava definida, ver Seção 3).

## 3. Estado do Supabase destino

**Não verificável a partir deste ambiente.** Checado, sem imprimir valores:

| Variável                       | Estado       |
| ------------------------------ | ------------ |
| `OLD_DB_URL`                   | Não definida |
| `NEW_DB_URL`                   | Não definida |
| `NEW_SUPABASE_URL`             | Não definida |
| `NEW_SUPABASE_ANON_KEY`        | Não definida |
| `NEW_SUPABASE_PUBLISHABLE_KEY` | Não definida |
| `NEW_PROJECT_REF`              | Não definida |

Nenhuma dessas variáveis foi definida em nenhum momento desta sessão (também
confirmado na tarefa anterior, antes da interrupção). Sem `NEW_DB_URL` (ou
`NEW_SUPABASE_URL`/`NEW_SUPABASE_ANON_KEY`), **não há como consultar o
Supabase destino** — nem para ler tabelas, nem contagens, nem RLS. Isso
significa, com alta confiança, que **nenhuma conexão com o destino chegou a
ser estabelecida** nesta tentativa de migração.

Adicionalmente: as ferramentas `pg_dump`, `psql` e `pg_restore` **não estão
instaladas** neste ambiente — mesmo que as variáveis estivessem definidas,
os scripts de backup/restore baseados nelas não teriam como rodar aqui sem
antes instalar essas ferramentas (ou usar uma alternativa, ver Seção 6).

## 4. Classificação do estado da migração

## **Situação A — Backup não foi criado.**

Evidências:

- `.local-migration/` nunca existiu.
- Nenhum script de backup/restore foi criado ou executado.
- Nenhuma variável de conexão (`OLD_DB_URL`/`NEW_DB_URL`) jamais foi definida
  nesta sessão.
- `pg_dump`/`psql`/`pg_restore` não estão disponíveis neste ambiente.
- Nenhum dump, log ou arquivo temporário de comparação foi encontrado em
  nenhum lugar do repositório ou do ambiente de trabalho.

Não há indício de **nenhuma** das outras situações (B a D) — não houve
backup, então não houve restore, então não há dado parcial ou completo no
destino para validar a partir daqui.

## 5. Plano de retomada (Situação A)

Recomendação: **reexecutar o backup do zero**, começando pela preparação que
a tarefa anterior não chegou a concluir:

1. Resolver a ausência de `pg_dump`/`psql`/`pg_restore` neste ambiente —
   duas alternativas:
   - **Instalar o cliente PostgreSQL** localmente (ex.: pacote `postgresql`
     via um gerenciador de pacotes do Windows, ou baixar o instalador oficial
     do PostgreSQL) para viabilizar os scripts `.sh`/`.ps1` de
     backup/restore via `pg_dump`/`pg_restore`.
   - **Ou usar a alternativa já existente no projeto**: `npm run
backup:supabase` (script `scripts/backup-supabase-data.ts`), que já
     funciona hoje sem precisar de `pg_dump` — usa a API REST do Supabase
     (`VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY`), só não gera um
     dump binário/schema completo (ver limitação documentada em
     `MIGRACAO_SUPABASE.md`, checklist de backup).
2. ~~Criar `scripts/supabase-migration/` com os scripts seguros~~ — **feito
   numa tarefa subsequente**: `backup-current-supabase.ps1`,
   `restore-to-new-supabase.ps1`, `validate-new-supabase.ps1` e `README.md`
   já existem, com sintaxe e comportamento de falha segura testados (sem
   credenciais reais). Ver `scripts/supabase-migration/README.md`.
3. Definir `OLD_DB_URL` (connection string do Postgres do projeto
   `fhsjmfpivwlvamuiwqqd`, com senha do banco — não é a `anon key`) no
   ambiente local, sem salvar em nenhum arquivo versionado.
4. Rodar `.\scripts\supabase-migration\backup-current-supabase.ps1` (ou,
   como alternativa limitada, `npm run backup:supabase`) e confirmar o
   resultado em `.local-migration/` antes de prosseguir para qualquer
   restore.
5. Só depois de um backup confirmado (schema + dados, com contagens
   batendo), rodar `.\scripts\supabase-migration\restore-to-new-supabase.ps1`
   — que já pede confirmação explícita (digitar `RESTAURAR`) e já valida que
   `NEW_DB_URL` não aponta para `fhsjmfpivwlvamuiwqqd` antes de fazer
   qualquer coisa.

## 6. Comando de retomada (documentado, não executado — atualizado)

Nenhum comando abaixo foi executado nesta tarefa. Caminho recomendado, agora
com os scripts prontos (`scripts/supabase-migration/`):

```powershell
# 1. Confirmar ferramentas instaladas (ver docs/supabase-migration/instalacao-postgres-tools.md
#    se ainda nao estiverem — confirmado nesta tarefa: nao estao):
pg_dump --version
psql --version
pg_restore --version

# 2. Definir a origem (connection string do Postgres, nao a anon key):
$env:OLD_DB_URL = "<connection string do Postgres de origem>"   # projeto fhsjmfpivwlvamuiwqqd

# 3. Backup (schema + dados + dump completo), salvo em .local-migration/ (ignorada pelo Git):
.\scripts\supabase-migration\backup-current-supabase.ps1

# Alternativa limitada, sem pg_dump, ja disponivel no projeto:
npm run backup:supabase
```

Restore **não** deve ser tentado até que o passo 3 acima gere um backup
confirmado. Quando pronto, o próximo comando (também não executado nesta
tarefa) é:

```powershell
$env:NEW_DB_URL = "<connection string do Postgres de destino (Supabase Pro)>"
.\scripts\supabase-migration\restore-to-new-supabase.ps1
# pede confirmacao explicita (digitar RESTAURAR) antes de fazer qualquer coisa
```

Ver `scripts/supabase-migration/README.md` para o passo a passo completo, e
`docs/supabase-migration/comandos-sugeridos.md` para os comandos `psql`/
`pg_dump` equivalentes em formato genérico (referência, também não
executados).

## 7. Riscos

- **Nenhum risco de dado duplicado ou sobrescrito** — como nada foi
  executado, não há estado parcial a corrigir.
- **Risco real, mas de ambiente, não de dado**: `pg_dump`/`psql` ausentes
  neste ambiente vão bloquear os scripts baseados neles até serem
  instalados — vale decidir entre instalar as ferramentas aqui ou continuar
  usando o caminho já existente via REST (`npm run backup:supabase`), que
  não depende delas.
- **Risco já conhecido, não novo**: a coluna gerada
  `empresas.nome_normalizado` continua exigindo remoção do payload antes de
  qualquer import/restore (já tratado em `scripts/import-to-new-supabase.ts`
  — ver `MIGRACAO_SUPABASE.md`, Seção 7, item 5).

## 8. Próximos passos

1. Decidir: instalar `pg_dump`/`psql` neste ambiente, ou seguir com `npm run
backup:supabase` (REST) como método de backup — ambos são válidos, o
   segundo já está pronto e testado neste projeto.
2. Definir `OLD_DB_URL` (ou confirmar `VITE_SUPABASE_URL`/
   `VITE_SUPABASE_PUBLISHABLE_KEY` corretas em `.env.local`, se for usar o
   caminho REST) sem salvar em nenhum arquivo versionado.
3. Rodar o backup escolhido e confirmar o resultado antes de prosseguir.
4. Só então seguir para definir `NEW_DB_URL`/`NEW_SUPABASE_URL` do destino
   Pro e iniciar o restore, com confirmação explícita a cada etapa.
