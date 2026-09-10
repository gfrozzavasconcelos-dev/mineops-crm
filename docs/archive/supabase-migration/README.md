# Migração Supabase — arquivos de apoio

> Pasta de apoio à migração descrita em `MIGRACAO_SUPABASE.md` (raiz do
> projeto). Todo arquivo aqui é **planejamento e documentação** — nada aqui
> executa comandos, troca variáveis ou altera o banco.

## Visão geral da migração

**Origem**: `mineops-crm` (`fhsjmfpivwlvamuiwqqd`,
`https://fhsjmfpivwlvamuiwqqd.supabase.co`) — confirmada.

**Destino**: `CRM EC Projetos` (`biwzcyeziuggvnsvyyks`,
`https://biwzcyeziuggvnsvyyks.supabase.co`), região `eu-west-1`
(Ireland/West EU) — projeto **novo e exclusivo do CRM**, não compartilhado
com outros sistemas da empresa.

> Uma tentativa anterior mirava "EC Data" (`aqgesrlhzudwgozrmwpo`) —
> auditoria confirmou que nada chegou a ser executado lá (ver
> `auditoria-ec-data.md`). Este destino foi trocado por decisão do usuário
> para um projeto exclusivo do CRM. `import-to-new-supabase.ts` agora
> aborta a execução se a URL resolvida for "EC Data" ou "ECProjetos"
> (`oitouzbrwsewsorrjnv`), além de qualquer projeto de origem conhecido.

Nenhum projeto tem chave real reproduzida em nenhum arquivo desta pasta —
só o project ref e a URL pública (não são segredo, aparecem em qualquer
requisição de rede).

## Fluxo usado: scripts npm existentes via API REST (sem pg_dump)

Tentativas anteriores de usar `pg_dump`/`psql`/`pg_restore` não avançaram
porque o Windows não reconheceu as ferramentas no PATH (ver
`instalacao-postgres-tools.md`). O caminho adotado é o fluxo **já existente
no projeto**, via API REST do Supabase:

| Script                              | Comando                        | Função                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `scripts/backup-supabase-data.ts`   | `npm run backup:supabase`      | Exporta todas as tabelas (CSV + JSON) para `backups/supabase-current/<timestamp>/`. Ajustado nesta tarefa para aceitar `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY` (variável de ambiente pura), com fallback para `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY`.                                                                                                                                                                                           |
| `scripts/import-to-new-supabase.ts` | `npm run migrate:new-supabase` | Importa o backup mais recente no destino, preservando `id`s (`on_conflict=id`, nunca duplica). Aceita `NEW_SUPABASE_URL`/`NEW_SUPABASE_KEY`, e aborta se a URL resolvida for a de qualquer origem conhecida (`kiokoitfuruyzlmshkza` ou `fhsjmfpivwlvamuiwqqd`) **ou** de um projeto compartilhado da empresa proibido como destino (`aqgesrlhzudwgozrmwpo` "EC Data", `oitouzbrwsewsorrjnv` "ECProjetos"). Dry-run por padrão; `--apply` grava de verdade. |

Limitação conhecida: estes dois scripts só cobrem **dados**, via REST — não
criam schema, RLS, functions ou triggers. **As 6 migrations em
`supabase/migrations/*.sql` precisam ser aplicadas no destino antes de
qualquer importação** — nesta migração, aplicadas via `supabase db push`
(CLI, com access token pessoal + senha do banco, fornecidos só localmente).

## ⚠️ Risco real já observado: fallback silencioso para `.env`

Durante esta tarefa, um teste do comportamento de "variável ausente" do
`backup-supabase-data.ts` **executou um backup real** (somente leitura)
contra o projeto **antigo**, porque o script tem um fallback histórico para
ler `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` de `.env` quando
nenhuma variável de ambiente está definida — e esse `.env` tinha credenciais
reais e funcionais de outro projeto. Nenhum dado foi alterado (só leitura),
e o resultado (pasta local) foi apagado depois de confirmado com o usuário.

**Antes de rodar `backup-supabase-data.ts`/`import-to-new-supabase.ts` para
esta migração**: conferir o aviso impresso no início da execução (confirma
o project ref detectado) **antes** de deixar o script continuar — se o
aviso indicar um projeto inesperado, interromper (Ctrl+C) imediatamente.

## Ordem segura de execução

1. Definir `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY` (origem, `mineops-crm`) só
   no terminal local — ver `env-template.md`.
2. Rodar `npm run backup:supabase` — conferir o aviso de project ref antes
   de deixar continuar.
3. Confirmar, no painel do CRM EC Projetos, que as 6 migrations já foram
   aplicadas (schema + RLS + functions + triggers) — feito nesta migração
   via `supabase db push` (CLI).
4. Definir `NEW_SUPABASE_URL`/`NEW_SUPABASE_KEY` (destino, CRM EC Projetos).
5. Rodar `npm run migrate:new-supabase` (dry-run) e revisar o resumo.
6. Só depois de revisar o dry-run: rodar `npm run migrate:new-supabase -- --apply`.
7. Validar (`resultado-validacao-crm-ec-projetos.md`).
8. Testar localmente (`teste-local-crm-ec-projetos.md`) antes de qualquer
   troca no Lovable — **pendente**: bloqueio de API REST no destino (ver
   documento de validação) precisa ser resolvido primeiro.
9. Manter o plano de rollback pronto (`plano-rollback.md`) durante toda a
   janela de corte.
10. Atualizar a extensão Chrome só depois do corte confirmado.

**Nunca pular a validação (passo 7) nem o teste local (passo 8).** Trocar
variáveis em produção sem validar antes é o principal jeito de transformar
uma migração planejada em um incidente.

## Avisos de segurança

- Nenhum arquivo desta pasta deve conter URL real, chave real, connection
  string real, senha real ou qualquer token — só placeholders entre `<...>`.
- `service_role key`/`secret key` nunca deve ser usada no frontend nem na
  extensão Chrome — só em scripts/ambiente estritamente administrativo, e
  mesmo assim nunca commitada.
- Backups reais (CSV/JSON com dados comerciais) ficam **fora do Git**, na
  pasta `backups/` (já coberta pelo `.gitignore`).

## O que não executar automaticamente

Nenhum comando desta pasta deve ser executado por automação/IA sem
autorização explícita, específica, para aquela execução:

- backup real contra qualquer projeto;
- restore real em qualquer projeto;
- troca de `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` (ou
  variantes) em `.env`, `.env.local` ou no painel do Lovable;
- qualquer `supabase db push`/migration real;
- qualquer alteração de RLS, policy ou autenticação;
- qualquer publicação (Lovable Publish) apontando para o projeto novo.

## Dependência de confirmação manual no Lovable

Este ambiente de trabalho **não tem acesso** ao painel do Lovable (sem
sessão autenticada, sem API/MCP disponível). Toda confirmação de qual
projeto está conectado ao Preview/Publish depende de o usuário verificar
manualmente — ver o passo a passo em `MIGRACAO_SUPABASE.md`, Seção 2.1.

## Arquivos desta pasta

- `checklist-pre-migracao.md` — o que confirmar antes de iniciar a execução real.
- `checklist-validacao-pos-migracao.md` — o que validar depois de restaurar no destino.
- `plano-rollback.md` — como voltar atrás se algo falhar.
- `comandos-sugeridos.md` — comandos `pg_dump`/`psql` de referência (caminho alternativo, não usado nesta etapa), com placeholders, não executados.
- `env-template.md` — variáveis necessárias para teste local, sem valores reais.
- `instalacao-postgres-tools.md` — como instalar `pg_dump`/`psql`/`pg_restore`, se o caminho REST não for suficiente no futuro.
- `retomada-migracao.md` — investigação de uma interrupção anterior (situação A: nada tinha sido executado ainda).
- `auditoria-ec-data.md` — auditoria forense que confirmou que o EC Data não foi tocado pela tentativa de migração anterior.
- `resultado-validacao-ec-data.md` — checklist de validação para o destino EC Data (abandonado); mantido por histórico.
- `teste-local-ec-data.md` — guia de teste local para o EC Data (abandonado); mantido por histórico.
- `resultado-validacao-crm-ec-projetos.md` — **resultado real** da validação origem (mineops-crm) vs. destino (CRM EC Projetos) desta migração, incluindo o bloqueio de API REST encontrado.
- `teste-local-crm-ec-projetos.md` — guia de teste local contra o CRM EC Projetos (destino atual), sem tocar no Lovable.
