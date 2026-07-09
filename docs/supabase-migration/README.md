# Migração Supabase — arquivos de apoio

> Pasta de apoio à migração descrita em `MIGRACAO_SUPABASE.md` (raiz do
> projeto). Todo arquivo aqui é **planejamento e documentação** — nada aqui
> executa comandos, troca variáveis ou altera o banco.

## Visão geral da migração

**Origem**: `<OLD_SUPABASE_PROJECT>` — o projeto Supabase que hoje está
efetivamente em produção (Lovable Preview/Publish). Ainda não confirmado com
certeza absoluta neste momento — ver `MIGRACAO_SUPABASE.md`, Seção 2.1
("Confirmação da origem real do Supabase"), para os dois candidatos
encontrados no código e o passo a passo de confirmação manual no Lovable.

**Destino**: `<NEW_SUPABASE_PRO_PROJECT>` — novo projeto Supabase da empresa,
plano Pro, ainda sem project ref específico informado nesta tarefa. Precisa
ser confirmado (ref, região, versão do Postgres, plano Pro ativo, acesso
administrativo) antes de qualquer execução real.

Nenhum dos dois é identificado aqui por URL/chave real — só por placeholder,
até que o usuário confirme e autorize cada etapa.

## Ordem segura de execução

1. Confirmar a origem real (manual, no painel do Lovable — ver
   `MIGRACAO_SUPABASE.md` Seção 2.1).
2. Confirmar o destino (ref, Pro ativo, acesso admin).
3. Backup completo da origem (`checklist-pre-migracao.md`).
4. Restaurar no destino, num ambiente de teste (schema + dados).
5. Validar tecnicamente e funcionalmente no ambiente de teste
   (`checklist-validacao-pos-migracao.md`).
6. Só depois de validado: planejar e executar a janela de corte real
   (troca de variáveis em produção).
7. Manter o plano de rollback pronto (`plano-rollback.md`) durante toda a
   janela de corte.
8. Atualizar a extensão Chrome depois do corte confirmado.

**Nunca pular etapa 5.** Restaurar sem validar tecnicamente e funcionalmente
antes de trocar variáveis em produção é o principal jeito de transformar uma
migração planejada em um incidente.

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
- `comandos-sugeridos.md` — comandos de referência (dump/restore/validação), com placeholders, não executados.
- `env-template.md` — variáveis necessárias para teste local, sem valores reais.
