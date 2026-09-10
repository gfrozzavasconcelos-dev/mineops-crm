# Plano de migração do Supabase — MineOps CRM

> Documenta a migração do CRM SIMUL8 do Supabase antigo (criado sem governança
> confiável, sem conta administrativa recuperável) para o novo projeto **mineops-crm**,
> criado e controlado diretamente pela EC Projetos.

## 1. O que foi feito

1. Diagnóstico exaustivo de acesso ao novo projeto neste ambiente: CLI do Supabase
   instalada mas sem sessão; nenhum MCP de Supabase disponível; sessão do navegador
   (Playwright) sem login salvo no GitHub/Supabase. Ação manual mínima necessária:
   login da CLI (`npx supabase login`, feito pelo usuário) + habilitar MFA na conta +
   gerar um Personal Access Token (`sbp_...`) para contornar um bloqueio de permissão
   específico da CLI (ver Seção 12, "Riscos restantes").
2. Projeto novo identificado: **mineops-crm** (ref `fhsjmfpivwlvamuiwqqd`, região
   `us-west-2`, Postgres 17.6, organização `gfrozzavasconcelos-dev's Org`, conta
   confirmada como Owner com MFA ativo).
3. Aplicadas as 4 migrations versionadas em `supabase/migrations/` diretamente via a
   Management API do Supabase (`POST /v1/projects/{ref}/database/query`), contornando
   um bug de permissão da CLI que bloqueava `supabase db push`/`migration list` mesmo
   com a conta correta (ver Seção 12).
4. Corrigido um bug real descoberto durante a aplicação: o backup exportado incluía a
   coluna gerada `empresas.nome_normalizado` (`GENERATED ALWAYS AS ... STORED`), que o
   Postgres rejeita em INSERT — o script de importação foi corrigido para removê-la
   antes de gravar (ver `scripts/import-to-new-supabase.ts`, `COLUNAS_GERADAS`).
5. Todos os dados do backup emergencial foram importados preservando os `id` originais
   (cópia estrutural 1:1, sem necessidade de remapear relacionamentos).
6. `.env.local` criado localmente (fora do Git) apontando para o novo projeto — o app
   já roda contra o `mineops-crm` sem nenhuma alteração de código.
7. CRM validado rodando localmente contra o novo banco: Dashboard, Empresas, Contatos
   (paginação, busca, filtros, edição inline), Negócios, Oportunidades, Tarefas,
   páginas individuais de empresa e contato — todos coerentes com os mesmos números do
   backup, sem os erros de `canais_conversa` ou 404 de `negocios`.

## 2. Backup usado

`backups/supabase-current/2026-07-08T18-58-32-719Z/` (gerado por
`npm run backup:supabase` numa tarefa anterior, contra o Supabase antigo
`kiokoitfuruyzlmshkza`). Pasta local, fora do Git.

## 3. Novo projeto Supabase

- Nome: **mineops-crm**
- Project ref: `fhsjmfpivwlvamuiwqqd`
- Região: `us-west-2`
- Postgres: 17.6.1
- Organização: `gfrozzavasconcelos-dev's Org` (conta Owner, MFA ativo)

## 4. Migrations aplicadas (nesta ordem)

1. `20260706225833_696df3b1-ed39-41dd-a5b2-7daaef1094f0.sql` — schema base: função
   `update_updated_at_column`, tabelas `responsaveis`, `empresas`, `contatos`,
   `interacoes`, `tarefas`, `oportunidades`, `modelos_mensagem`, `config_listas`, com
   RLS habilitada e policy aberta (`FOR ALL USING (true)`) em cada uma, replicando
   exatamente o padrão já usado no projeto (nenhuma policy nova foi inventada).
2. `20260707120000_negocios.sql` — tabelas `negocios` e `negocios_contatos` (não
   existiam no banco antigo).
3. `20260708140000_canais_conversa.sql` — coluna `contatos.canais_conversa`
   (`text[] not null default '{}'`) — não existia no banco antigo (causa raiz do bug
   relatado pelo usuário).
4. `20260708190000_indices_adicionais.sql` (nova, criada nesta tarefa) — índices que
   faltavam nos campos mais usados em filtros/ordenação: `contatos.empresa_id`,
   `contatos.area`, `contatos.senioridade`, `contatos.responsavel_id`,
   `contatos.nome`, `empresas.nome`, `oportunidades.empresa_id`.

## 5. Tabelas criadas

`config_listas`, `contatos` (com `canais_conversa`), `empresas`, `interacoes`,
`modelos_mensagem`, `negocios`, `negocios_contatos`, `oportunidades`, `responsaveis`,
`tarefas` — as 10 tabelas documentadas em `docs/supabase-schema-inferido.md`.

## 6. Registros importados

| Tabela            | Backup                                                 | Importados |
| ----------------- | ------------------------------------------------------ | ---------- |
| empresas          | 45                                                     | 45         |
| contatos          | 2866                                                   | 2866       |
| responsaveis      | 3                                                      | 3          |
| config_listas     | 40                                                     | 40         |
| modelos_mensagem  | 4                                                      | 4          |
| oportunidades     | 2                                                      | 2          |
| tarefas           | 1                                                      | 1          |
| interacoes        | 0                                                      | 0          |
| negocios          | ausente no backup (tabela não existia no banco antigo) | 0          |
| negocios_contatos | ausente no backup                                      | 0          |

Verificado após a importação: 0 relacionamentos quebrados
(`contatos.empresa_id` sempre aponta para uma `empresas.id` existente), distribuição
de `status` idêntica ao backup (`Não abordado`: 2618, `Convite enviado`: 224,
`Mensagem enviada`: 19, `Respondeu`: 4, `Sem interesse`: 1 — nenhum "Conectado"), e
`canais_conversa` = `{}` (array vazio) para os 2866 contatos, conforme esperado (o
backup não tinha essa coluna).

## 7. Como rodar o backup

```
npm run backup:supabase
```

Exporta todas as tabelas comerciais acessíveis (via chave anônima, somente leitura,
paginado) para `backups/supabase-current/<timestamp>/` em CSV e JSON, com um relatório
em `backup-report.json`. Aponta para o Supabase configurado em `.env`/`.env.local` no
momento da execução — rode com `.env.local` apontando para o projeto do qual você quer
o backup.

## 8. Como rodar a importação (dry-run)

```
npm run migrate:new-supabase
```

Lê o backup mais recente em `backups/supabase-current/`, conecta no Supabase resolvido
por `.env.local`/`.env` (aborta se resolver para o projeto antigo
`kiokoitfuruyzlmshkza`), e apenas simula — nenhum dado é gravado. Gera relatório em
`backups/import-logs/`.

## 9. Como rodar a importação (apply)

```
npm run migrate:new-supabase -- --apply
```

Grava de verdade, na ordem responsaveis → empresas → config_listas →
modelos_mensagem → contatos → oportunidades → negocios → negocios_contatos →
interacoes → tarefas. Idempotente: usa `on_conflict=id` +
`resolution=ignore-duplicates`, então rodar de novo não duplica nada, apenas
insere o que ainda não existir no destino.

## 10. Como validar

1. Confirmar `.env.local` aponta para `fhsjmfpivwlvamuiwqqd.supabase.co`.
2. Reiniciar o servidor local (`npm run dev`) para carregar o novo `.env.local`.
3. Abrir `/` (Dashboard) — Empresas: 45, Contatos: 2866, Convites enviados: 224,
   Mensagens enviadas: 24 (soma de Mensagem enviada + Respondeu + Sem interesse).
4. Abrir `/contatos` — paginação server-side (2.866 · 50 exibidos), testar filtro de
   status, testar o filtro "Todos os canais" (marcar um canal num contato, filtrar por
   ele, confirmar que aparece).
5. Editar `canais_conversa` de um contato (LinkedIn/WhatsApp/E-mail), salvar, recarregar
   a página e confirmar que persiste — o erro antigo
   _"Could not find the 'canais_conversa' column"_ não deve mais aparecer.
6. Abrir `/empresas`, uma empresa individual, um contato individual, `/negocios`
   (deve carregar vazio, sem erro 404), `/tarefas`, `/oportunidades`.

## 11. Como manter o Supabase sob governança da EC

- A conta que hoje administra o `mineops-crm` (`gfrozzavasconcelos-dev`, GitHub OAuth,
  MFA ativo) deve ser tratada como a conta institucional do projeto — não uma conta
  pessoal de uso incidental. Recomenda-se migrar essa organização para um e-mail
  corporativo da EC Projetos assim que possível (Supabase permite transferir
  organização/projeto de dono).
- Nunca mais permitir que um projeto Supabase seja criado ou operado sem que alguém da
  EC Projetos tenha login direto e confirmado no dashboard — esse foi exatamente o
  problema do projeto antigo.
- Manter o Personal Access Token gerado nesta tarefa (`claude-code-migracao` ou nome
  similar) revogado quando não estiver mais em uso ativo — tokens de conta dão acesso
  amplo à API de gerenciamento. Revisar em
  `supabase.com/dashboard/account/tokens`.
- Manter as migrations em `supabase/migrations/` como fonte única da estrutura do
  banco — qualquer alteração de schema futura deve virar um arquivo novo ali antes de
  ser aplicada, nunca uma alteração manual direta no dashboard sem registro.

## 12. Riscos restantes

- **Bug de permissão na CLI do Supabase**: `supabase db push` e `supabase migration
list` retornam 403 ("login role") mesmo com a conta correta (Owner, MFA ativo,
  Personal Access Token de escopo completo) — usamos a Management API diretamente
  (`db/query` endpoint) como contorno. Isso funciona bem para SQL avulso, mas significa
  que o fluxo padrão `supabase db push` da CLI não está disponível hoje para este
  projeto. Vale abrir um chamado de suporte com o Supabase citando o erro
  `LegacyDbConfigLoginRoleStatusError` se isso incomodar no dia a dia.
- **RLS totalmente aberta** (`USING (true)`) em todas as tabelas, replicada do banco
  antigo para manter o app funcionando sem autenticação implementada — isso significa
  que a chave anônima tem acesso total de leitura/escrita a todos os dados comerciais.
  Aceitável enquanto não há autenticação de usuários no CRM (ver seção 12 do
  `CLAUDE.md`), mas deve ser revisado assim que a Etapa "Segurança e acesso" do roadmap
  for implementada.
- **`negocios`/`negocios_contatos` vazias**: nenhum negócio foi migrado porque a
  tabela nunca existiu no banco antigo. A própria migration `20260707120000_negocios.sql`
  contém um INSERT condicional de um negócio fictício de exemplo (CBMM) que só insere
  se encontrar uma empresa chamada "CBMM" — como as migrations foram aplicadas num
  banco ainda vazio (antes da importação do backup), esse INSERT não encontrou nenhuma
  empresa e corretamente não inseriu nada. Não há perda de dados reais aqui, pois a
  tabela nunca teve negócios reais registrados no banco antigo.
- **Backup usado é o mesmo de uma tarefa anterior** (não foi gerado um backup fresco
  imediatamente antes desta migração) — como nenhuma escrita nova ocorreu no banco
  antigo entre a geração do backup e esta migração (confirmado pelo histórico desta
  sessão), os dados estão consistentes, mas isso deve ser reavaliado se muito tempo
  passar antes de descontinuar o banco antigo.
- **Banco antigo permanece intacto e ativo** — nenhuma alteração ou exclusão foi feita
  nele nesta tarefa, propositalmente. Ele continua existindo até uma decisão explícita
  de desativação.

## 13. Próximos passos recomendados

1. Confirmar visualmente com o time comercial que os dados no novo CRM (via
   `/dashboard`, `/contatos`, `/empresas`) batem com a expectativa antes de considerar
   a migração definitiva.
2. Atualizar o Supabase conectado no projeto Lovable (se aplicável) para o
   `mineops-crm`, seguindo o mesmo cuidado de nunca commitar credenciais.
3. Depois de um período de confiança na nova base (sugestão: pelo menos alguns dias de
   uso normal sem incidentes), desativar/arquivar o Supabase antigo — nunca antes
   disso, e nunca sem autorização explícita.
4. Revisar as RLS policies abertas assim que a autenticação de usuários (Prioridade 4
   do `CLAUDE.md`) for implementada.
5. Revogar o Personal Access Token usado nesta migração se não for mais necessário
   para operações futuras de schema.
6. Investigar e, se fizer sentido, reportar ao suporte do Supabase o bug de permissão
   da CLI (`LegacyDbConfigLoginRoleStatusError`) para não depender do contorno via
   Management API em migrations futuras.
