# Auditoria — Supabase EC Data

## Dados da auditoria

- **Data**: sessão atual (ver `git log` do commit desta auditoria para o
  timestamp exato).
- **Project ref auditado**: `aqgesrlhzudwgozrmwpo` (EC Data,
  `https://aqgesrlhzudwgozrmwpo.supabase.co`).
- **Tipo de auditoria**: **forense local** (código, logs e arquivos deste
  repositório) — **não** uma consulta ao vivo no banco do EC Data.
- **Por quê só forense**: esta tarefa não tinha `NEW_SUPABASE_KEY` do EC Data
  disponível. Perguntei se o usuário quer fornecer a chave para uma consulta
  ao vivo (listar tabelas/contagens/RLS reais) ou seguir só com a forense —
  **decisão do usuário: seguir só com a forense local**. A consulta ao vivo
  fica pendente para quando a chave estiver disponível (ver Seção
  "Recomendação").
- **Confirmação de leitura**: todos os comandos rodados nesta auditoria foram
  `grep`/`ls` (leitura de arquivos locais) — nenhum comando de rede, nenhuma
  operação no Supabase, nenhuma escrita em nenhum lugar.

## Metodologia (o que foi verificado)

1. Busca por `aqgesrlhzudwgozrmwpo` (project ref do EC Data) em:
   - `.env` e `.env.local` (só contagem de ocorrências, nunca o valor).
   - Todo o repositório (`*.md`, `*.ts`, `*.json`, fora de `node_modules`).
   - `backups/import-logs/*.json` (logs de execuções reais/dry-run de
     `scripts/import-to-new-supabase.ts`).
   - `backups/supabase-current/*` (pastas de backup geradas por
     `scripts/backup-supabase-data.ts`).
   - `.local-migration/` (pasta de trabalho reservada para a migração).
2. Verificação de quais variáveis de ambiente estavam definidas nesta sessão
   (`NEW_SUPABASE_URL`, `NEW_SUPABASE_KEY`, `OLD_SUPABASE_URL`,
   `OLD_SUPABASE_KEY`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`) —
   só existência, nunca valor.
3. Data de modificação de cada arquivo/pasta relevante, para situar os
   eventos na linha do tempo desta migração.

## Achados

### 1. `.env` / `.env.local`

- **0 ocorrências** do project ref do EC Data em `.env`.
- **0 ocorrências** do project ref do EC Data em `.env.local`.
- Ou seja: em nenhum momento o EC Data foi configurado como
  `VITE_SUPABASE_URL`/`SUPABASE_URL` (as variáveis que os scripts usam como
  fallback quando `NEW_SUPABASE_URL`/`OLD_SUPABASE_URL` não estão
  definidas). Isso fecha a única porta pela qual um script poderia ter
  resolvido para o EC Data "sem querer" (o mesmo tipo de fallback que, numa
  tarefa anterior, fez um teste acidentalmente rodar contra o Supabase
  antigo — aqui, a mesma classe de risco existiria, mas os dados confirmam
  que não aconteceu com o EC Data).

### 2. Variáveis de ambiente desta sessão

| Variável                        | Estado       |
| ------------------------------- | ------------ |
| `NEW_SUPABASE_URL`              | Não definida |
| `NEW_SUPABASE_KEY`              | Não definida |
| `OLD_SUPABASE_URL`              | Não definida |
| `OLD_SUPABASE_KEY`              | Não definida |
| `VITE_SUPABASE_URL`             | Não definida |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Não definida |

Sem nenhuma dessas variáveis definidas — e sem o ref do EC Data em
`.env`/`.env.local` — nenhum dos dois scripts de migração
(`backup-supabase-data.ts`, `import-to-new-supabase.ts`) teria como resolver
uma conexão válida com o EC Data em nenhum momento desta sessão.

### 3. Logs de importação (`backups/import-logs/`)

Único lugar onde uma execução **real** de escrita (`import-to-new-supabase.ts
--apply`) deixaria rastro. Encontrados 3 arquivos, todos de **8 de julho**
(muito antes do EC Data ter sido sequer mencionado neste projeto):

| Arquivo                                       | Contém ref do EC Data? | Contém ref do mineops-crm? |
| --------------------------------------------- | ---------------------- | -------------------------- |
| `import-dryrun-2026-07-08T19-36-23-805Z.json` | Não                    | Sim                        |
| `import-real-2026-07-08T19-36-56-502Z.json`   | Não                    | Sim                        |
| `import-real-2026-07-08T19-39-58-231Z.json`   | Não                    | Sim                        |

Todos os 3 têm como destino o `mineops-crm` (`fhsjmfpivwlvamuiwqqd`) — a
migração legítima e anterior do Supabase antigo para o `mineops-crm`,
documentada em `docs/plano-migracao-supabase.md`. **Nenhum log de
importação, real ou dry-run, menciona o EC Data.** Não existe nenhum
arquivo de log com timestamp posterior ao início do trabalho de migração
para o EC Data.

### 4. Backups de exportação (`backups/supabase-current/`)

Só 1 pasta: `2026-07-08T18-58-32-719Z` — mesmo backup legítimo usado na
migração antiga → mineops-crm, de 8 de julho. Nenhuma pasta com timestamp
relacionado ao trabalho do EC Data.

(Uma pasta adicional, de 9 de julho, foi criada acidentalmente numa tarefa
anterior por um teste que caiu no fallback de `.env` — mas essa pasta
apontou para o Supabase **antigo**, não para o EC Data, e já foi apagada
após confirmação do usuário, antes desta auditoria.)

### 5. Pasta de trabalho da migração (`.local-migration/`)

Vazia. Nunca recebeu nenhum arquivo.

## Tabelas encontradas no EC Data

**Não verificado nesta auditoria** — exige consulta ao vivo (`NEW_SUPABASE_KEY`),
que não foi fornecida. Ver "Recomendação" abaixo.

## Avaliação de risco

## **Sem indício de dano.**

A evidência de código/log é direta e conclusiva quanto à ausência de
qualquer escrita: o único caminho pelo qual um script deste projeto poderia
ter alcançado o EC Data (`NEW_SUPABASE_URL`/`NEW_SUPABASE_KEY` definidas, ou
o ref do EC Data presente em `.env`/`.env.local` como fallback) nunca
existiu nesta sessão. Não há nenhum log de importação, nenhum backup,
nenhuma pasta, nenhum arquivo com timestamp compatível com uma tentativa de
execução contra o EC Data.

**Ressalva importante**: esta é uma auditoria **forense local** (baseada em
"não há evidência de que o script rodou"), não uma confirmação **ao vivo**
("consultei o EC Data agora e as tabelas dele são exatamente as que já
existiam"). Não dá para descartar 100% qualquer alteração feita por **outro
meio** fora deste repositório (ex.: alguém executou algo manualmente no SQL
Editor do Supabase, ou por outra ferramenta/máquina) — isso está fora do
alcance de uma auditoria de código.

## Recomendação

1. **Pode seguir com a preparação da migração** com confiança alta de que o
   EC Data não foi tocado a partir deste projeto/ambiente.
2. **Recomendo, mesmo assim, uma confirmação rápida e manual** no painel do
   Supabase (Table Editor do projeto EC Data) antes de prosseguir para
   qualquer importação real: conferir se as tabelas existentes ali são
   exatamente as que a empresa já esperava, sem nenhuma tabela nova
   (`empresas`, `contatos`, `negocios`, `oportunidades`, `interacoes`,
   `tarefas`, `modelos_mensagem`, `config_listas`, `responsaveis`,
   `negocios_contatos`) que não deveria estar lá.
3. **Não é necessário limpar nada nem restaurar backup** — não há indício de
   que algo precise ser desfeito.
4. Se quiser uma confirmação **ao vivo** e não só forense (recomendado antes
   do corte final de produção), fornecer `NEW_SUPABASE_KEY` (chave
   publicável/anon do EC Data) numa próxima tarefa, só como variável de
   ambiente local — nunca em arquivo — para eu rodar uma consulta
   somente-leitura (listar tabelas, contar linhas) direto no projeto.
