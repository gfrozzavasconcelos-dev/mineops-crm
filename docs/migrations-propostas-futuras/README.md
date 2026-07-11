# Migrations propostas — fora de escopo, NÃO aplicar

Esta pasta guarda migrations que foram desenhadas em uma rodada anterior (sistema de
perfis de acesso + RLS restrita), mas que o usuário decidiu explicitamente **remover
do escopo atual** do CRM (decisão: "empresa pequena", login simples por e-mail/senha
sem RBAC/RLS por enquanto).

**Nenhum destes arquivos está em `supabase/migrations/`** — foram movidos para cá de
propósito, para que um `supabase db push` nunca os aplique por engano. Nenhum dos
dois chegou a ser aplicado no banco real em nenhum momento.

- `20260711100000_responsaveis_auth_perfil.sql` — vincularia `responsaveis` a
  `auth.users` e adicionaria `perfil_acesso` (Administrador/Diretor/Comercial/
  Visualizador). Fora de escopo: o projeto não usa perfis de acesso agora.
- `20260711100100_rls_authenticated_only.sql` — trocaria a RLS aberta
  (`USING (true)`) por `auth.uid() IS NOT NULL`. Fora de escopo: o projeto não usa
  RLS restrita agora — extensão Chrome e CRM continuam com a anon key/RLS aberta.

Se no futuro o projeto decidir reintroduzir perfis de acesso e/ou RLS restrita,
estes arquivos podem servir de ponto de partida — mas exigem revisão completa
(o schema pode ter mudado desde que foram escritos) e autorização explícita antes
de qualquer aplicação em produção.
