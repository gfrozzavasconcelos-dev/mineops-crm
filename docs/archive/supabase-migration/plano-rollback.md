# Plano de rollback

> Ver também `MIGRACAO_SUPABASE.md` Seção 15. Este arquivo detalha o
> procedimento operacional; aquele documenta a decisão e os riscos.

## Antes de qualquer corte

- **Manter o Supabase antigo (origem) ativo** — não pausar, não apagar, não
  rebaixar de plano, durante toda a janela de migração e validação.
- **Manter as variáveis antigas fora do repositório** — salvar
  `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY` (e as variantes sem
  prefixo, se usadas) do projeto de origem num gestor de senhas ou anotação
  segura da equipe, nunca em `.env` commitado nem em texto de chat/documento.
- **Não apagar dados antigos** — o projeto de origem continua sendo a
  referência de verdade até a validação completa (checklist funcional
  inteira) ser aprovada no destino.

## Como voltar as variáveis antigas no Lovable

1. Abrir o painel do Lovable Cloud do projeto.
2. Ir na integração Supabase / variáveis de ambiente.
3. Substituir `VITE_SUPABASE_URL`/`SUPABASE_URL` e
   `VITE_SUPABASE_PUBLISHABLE_KEY`/`SUPABASE_PUBLISHABLE_KEY` pelos valores
   antigos guardados (Seção anterior).
4. Rebuildar/republicar (Lovable Publish) apontando para o Supabase antigo.
5. Confirmar no console (`[Supabase] Host conectado: ...`) que voltou para o
   host antigo.

## Como voltar as variáveis antigas localmente

1. Editar `.env.local` (nunca `.env` versionado, que já nem existe no Git)
   restaurando os valores antigos guardados.
2. Rodar `npm run dev` e confirmar no console o host antigo.
3. Rodar os scripts de manutenção (`scripts/*.ts`) em modo leitura/dry-run
   contra o projeto antigo para confirmar que ainda respondem normalmente.

## Como validar o rollback

- Repetir a checklist funcional mínima: Dashboard, Empresas, Contatos
  carregam e mostram os números esperados (mesmos de antes da tentativa de
  migração).
- Confirmar que nenhuma escrita foi perdida — comparar contagem de linhas
  por tabela entre o backup pré-migração e o estado atual do projeto antigo.
- Confirmar que a extensão Chrome (se já tiver sido atualizada para o
  projeto novo) foi revertida também, ou avisar os usuários para não usá-la
  até o rollback ser concluído.

## Quando acionar o rollback

Acionar rollback imediatamente se, depois do corte real:

- qualquer módulo do checklist funcional (`checklist-validacao-pos-migracao.md`) falhar e não puder ser corrigido em poucos minutos;
- houver erro de RLS/permissão (401/403) bloqueando o uso normal do CRM;
- houver perda ou inconsistência de dados perceptível (contagens não batem
  com o backup);
- a performance piorar de forma perceptível em vez de melhorar.

Não é necessário esperar uma "janela de decisão" — o objetivo do rollback é
devolver o CRM ao estado funcional conhecido o mais rápido possível; a
investigação da causa acontece depois, com o CRM já operacional no projeto
antigo.
