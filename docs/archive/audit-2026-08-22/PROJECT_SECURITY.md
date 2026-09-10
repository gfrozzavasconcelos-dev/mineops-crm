# Segurança — auditoria 2026-08-22

## Veredito resumido

Nenhum secret exposto encontrado (código ou histórico lido nesta sessão). Nenhum uso client-side de `service_role`. RLS fecha acesso anônimo (autenticação obrigatória), mas não implementa RBAC — deliberado. Dois achados REAIS de comportamento de cascade que divergem de comentários no código (ver PROJECT_TECH_DEBT.md). Duas vulnerabilidades npm HIGH em dependências transitivas do CRM (não do worker).

## Autenticação/Autorização

- CRM: Supabase Auth padrão (e-mail/senha), sessão em `localStorage`, refresh automático, `RouteGuard` protege tudo exceto login/esqueci-senha/redefinir-senha. RBAC não implementado — decisão explícita documentada, todo usuário autenticado tem acesso idêntico.
- `LinkedIn Profile Extension`: implementa seu PRÓPRIO client mínimo de Supabase Auth (sem SDK) para o humano logar no options.html — nunca automação de login em serviço de terceiro.
- `LinkedIn Scr Extension`: não usa Supabase, não tem noção de "usuário logado no CRM".
- `linkedin-worker`: login manual no LinkedIn via janela Playwright visível — nunca automatizado, nunca lê credencial do perfil principal do usuário.
- Native Messaging entre `LinkedIn Scr Extension` e `linkedin-worker`: autorização por `allowed_origins` travado a 1 ID de extensão (mecanismo do próprio Chrome) + validação estrutural de toda mensagem em ambos os lados (defesa em profundidade).

## RLS

- Todas as 13 tabelas têm RLS habilitado com policy definida — nenhuma tabela "aberta por esquecimento" encontrada.
- Policy atual (documentada como aplicada; **não confirmada ao vivo nesta sessão**): `auth.uid() IS NOT NULL` — bloqueia `anon`, não diferencia entre usuários autenticados.
- `service_role` faz bypass de RLS por natureza — só usado (potencialmente) por `client.server.ts`, que hoje **não tem nenhum importador real** no código.

## Secrets

- Nenhum valor de secret lido ou impresso nesta auditoria (regra seguida rigorosamente).
- `service_role` só referenciado em: (a) `client.server.ts` (server-only, `process.env`, zero importadores atuais), (b) grants SQL padrão (`GRANT ALL ... TO service_role`, sintaxe normal, não é credencial), (c) comentários/testes que ATIVAMENTE PROÍBEM seu uso na extensão.
- `.env`/`.env.local` existem mas não foram lidos (nem deveriam ser).

## Extensões — riscos específicos

- **LinkedIn Profile Extension**: sem validação de `sender` nas mensagens `chrome.runtime.onMessage` — risco BAIXO (sem `externally_connectable` declarado, canal só recebe mensagens da própria extensão). Heurística ativa bloqueia colar uma service_role/secret key na config.
- **LinkedIn Scr Extension**: `innerHTML` no popup sempre escapado; validação de hostname antes de tratar qualquer string como URL de perfil/empresa.
- **Native Messaging**: `allowed_origins` travado a 1 extension ID (nível Chrome) + validação estrutural adicional em ambos os lados.

## CSV / Import

- Mitigação de CSV-formula-injection na exportação (prefixo `'` para células que começam com `=+-@`).
- Limites de tamanho/linhas no import (10MB / 20.000 linhas), validados antes e depois do parse.

## Dependências (npm audit, executado nesta sessão)

| Pacote                  | Onde               | Severidade | Status                                         |
| ----------------------- | ------------------ | ---------- | ---------------------------------------------- |
| `js-yaml` (4.0.0–4.3.0) | CRM (transitiva)   | HIGH       | fix disponível (`npm audit fix`), não aplicado |
| `nanoid` (&lt;3.3.18)   | CRM (transitiva)   | HIGH       | fix disponível, não aplicado                   |
| —                       | `linkedin-worker/` | —          | **0 vulnerabilidades**                         |

## Achados de segurança correlatos (schema, ver PROJECT_DATABASE.md)

- Excluir um contato apaga em CASCADE sua trilha de auditoria (`historico_transicoes_status`) — não é uma falha de acesso, mas é uma lacuna de integridade/auditoria que vale reavaliar (perda de rastro forense de mudanças de status).

## Classificação de proteções

| Proteção                                                       | Tipo                                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| RLS `auth.uid() IS NOT NULL`                                   | Ativa (declarativa no banco), aplicação real em produção NÃO CONFIRMADA nesta sessão |
| Bloqueio de `service_role`/secret na config da extensão        | Ativa (heurística em runtime)                                                        |
| `escapeHtml`/`escaparHtml` antes de `innerHTML`                | Ativa                                                                                |
| Validação de hostname antes de tratar string como URL LinkedIn | Ativa                                                                                |
| Native Messaging `allowed_origins`                             | Ativa (garantida pelo Chrome)                                                        |
| RBAC                                                           | **Não implementado** (decisão, não risco)                                            |
| Validação de `sender` em mensagens internas da extensão        | Ausente, risco teórico baixo                                                         |
