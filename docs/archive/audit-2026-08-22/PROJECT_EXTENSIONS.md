# Extensões Chrome — auditoria completa (2026-08-22)

## LinkedIn Profile Extension (v1.0.1) — "MineOps CRM LinkedIn Connector"

- **Permissions**: `storage`, `scripting` (nenhuma não usada). `host_permissions`: `linkedin.com/*`, Supabase project URL. Sem `tabs`, sem `<all_urls>`.
- **Arquitetura**: `background.js` (service worker MV3, ÚNICA camada que fala com Supabase) + `content.js` (injetado em toda página LinkedIn, extrai perfil, detecta relacionamento, renderiza widget flutuante) + `linkedin-utils.js` (regras espelhadas, carregado antes de content.js e também usado por background.js) + `options.html/js` (config + login).
- **Detector de relacionamento (feature mais recente)**: `detectarRelacionamentoLinkedin()` só inspeciona o `<section>` de cabeçalho do perfil, nunca sidebar/anúncios; produz `CONNECTED|INVITATION_PENDING|CONNECT_AVAILABLE|UNKNOWN` + confiança `CONFIRMED|PROBABLE|INDETERMINATE`. Só resultados `CONFIRMED` chegam ao backend, via `SYNC_RELATIONSHIP_OBSERVATION`. Servidor revalida com `transicaoRelacionamentoValidaExt` (só 2 transições legais: Não conectado→Convite enviado, {Convite enviado,Não aceitou}→Conectado) e grava via **compare-and-swap PATCH** (`status=eq.<anterior>`) — 0 linhas afetadas = outro ator já mudou, tratado como corrida benigna, nunca sobrescreve.
- **Auth**: cliente Auth Supabase próprio (sem SDK), `email/senha` digitados PELO HUMANO na própria UI da extensão (não é automação de login de terceiros — é o próprio usuário entrando no seu CRM). Sessão em `chrome.storage.local`, senha nunca persistida. Heurística ATIVA bloqueia colar uma `service_role`/secret key nas configs.
- **Dados**: lê/escreve só `contatos` (+ embeds `empresas`, `responsaveis`) e a tabela de histórico. Nenhuma tabela nova.
- **Regras espelhadas** (não lê `shared/*.json` — mantém cópia própria testada, pois é script clássico sem bundler): normalização de URL/slug, cadência de follow-up, transições válidas, "verificação de aceite devida", escrita de histórico — todas com teste de paridade contra `src/lib/crm/`.
- **Segurança**: `innerHTML` sempre com `escapeHtml` para texto não confiável; nenhum `eval`/`document.write`; sem validação de `sender` nas mensagens internas (aceitável — canal interno da própria extensão, sem `externally_connectable`).
- **Testes**: **444/444 passando** (`node --test "LinkedIn Profile Extension/*.test.mjs"`).
- **Estado**: ativa, em desenvolvimento contínuo (feature mais recente da branch atual).

## LinkedIn Scr Extension (v4.0.0) — "EC Projetos — Extrator LinkedIn"

- **Permissions**: `scripting`, `storage`, `alarms`, `downloads`, `nativeMessaging` — todas usadas. `host_permissions`: só `linkedin.com/*`.
- **Arquitetura**: `scraper-core.js` (lógica pura, sem `chrome.*`/DOM ambiente — roda também sob `node --test`) + `content.js` (só dirige o DOM: scroll, clique, kill switch) + `background.js` (orquestra fila multi-empresa em `chrome.storage.local`, e também a ponte Native Messaging) + `popup.js/html`.
- **Dois modos, mutuamente exclusivos** (checado nos dois lados): legado (janela Chrome dedicada, `content.js` ao vivo) e worker (Native Messaging para `linkedin-worker/`).
- **`regra-crm.js` foi DELETADO em 2026-08-20** — a extensão não tem mais NENHUMA classificação comercial (só extrai nome/cargo/link, sem SIMUL8 fit, sem CSV para CRM).
- **Saída**: TXT por empresa via `chrome.downloads.download` — **nunca Supabase**, confirmado por grep completo (zero `.from(`, `fetch(`, `supabase`, `service_role` em toda a pasta + `linkedin-worker/`).
- **Segurança**: `innerHTML` no popup sempre passa por `escaparHtml()`; validação de URL restrita a hostname `linkedin.com`; guarda `scrMesmaEmpresa()` contra atribuir pessoas à empresa errada se o SPA navegar silenciosamente no meio do scrape.
- **Testes**: **107/107 passando** (`node --test "LinkedIn Scr Extension/*.test.mjs"`). Nota: `content.js` (driver de DOM) não tem teste dedicado, só é exercitado indiretamente via `scraper-core.js` — gap conhecido, consistente com a filosofia documentada do projeto (lógica pura testada, interação de DOM validada ao vivo).
- **Estado**: ativa, working tree com mudanças não commitadas no momento da auditoria (mid-flight).

## `linkedin-worker/` (v0.1.0, novo ~18/08/2026)

- Pacote Node/TS separado (Playwright nunca entra como dependência do CRM web, por decisão de propósito).
- **Native Messaging**: framing binário oficial do Chrome (4 bytes little-endian + JSON UTF-8), `src/nativeHost.ts`. Registro via `HKCU` (nunca `HKLM`), `allowed_origins` travado a UM ID de extensão específico (`pihphmgdpjllofglkadkkjilbpiijojm`). Ambos os lados validam estrutura de toda mensagem antes de agir (defesa em profundidade além do que o Native Messaging já garante).
- **Sessão LinkedIn**: perfil Playwright dedicado (`%APPDATA%\mineops-linkedin-worker\perfil-linkedin`), **login sempre manual** (`npm run login` abre janela visível) — nunca lê/copia senha/cookie do perfil principal do usuário.
- **`fila.json`**: fila persistente própria (distinta do `chrome.storage.local` do modo legado). Escrita atômica (tmp+rename); retry em `EPERM`/`EBUSY` (colisão transitória com antivírus/indexação do Windows durante o `rename()`, 3 tentativas, nunca engole o erro silenciosamente na 3ª). Jobs identificados por `empresaUrl::keywords` (idempotência); job travado em "running" de uma execução anterior é reenfileirado, nunca resumido no meio.
- **Log**: nunca usa `console.log`/stdout (reservado ao protocolo binário) — grava em arquivo (`worker.log`), explicitamente nunca contendo token/senha/cookie.
- **Identidade/dedupe**: importa DIRETO de `src/lib/crm/dedupe`/`linkedinIdentity` (é TS sem restrição de bundler) — zero duplicação aqui, ao contrário do `scraper-core.js` da extensão.
- **Testes**: `36/40 passam` — 4 falhas em `orchestrator.test.ts`, padrão de timing flaky (`setTimeout` fixo menor que a duração real observada + 1 crash de `rmdir` por lock de arquivo Windows), **não confirmado como bug de lógica real**.

## Comparação

|                          | Profile Extension                                                                            | Scr Extension + worker                         |
| ------------------------ | -------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| Objetivo                 | Conectar 1 perfil ao CRM                                                                     | Extrair listas de pessoas de página de empresa |
| Fala com Supabase        | Sim, direto                                                                                  | Não, nunca                                     |
| Classificação comercial  | Não tem (nunca teve)                                                                         | Tinha (`regra-crm.js`), removida 2026-08-20    |
| Native Messaging         | Não usa                                                                                      | Usa (opcional)                                 |
| Superpõe funcionalidade? | Não — perfis individuais vs. listas de empresa são domínios distintos, sem overlap real      |
| Uma substitui a outra?   | Não — complementares, mantidas separadas por decisão explícita                               |
| Compartilham código?     | Não diretamente; compartilham o PADRÃO de regra espelhada+testada a partir de `src/lib/crm/` |

## Extensões arquivadas (NUNCA instalar) — `extensions/archive/`

`linkedin-scr-v2` → `extension-v3` (evolução direta) / `eexxx-experimental` (ramo paralelo). A `LinkedIn Scr Extension` atual absorveu o modelo de fila e kill-switch de `extension-v3` e a busca por keyword de `eexxx`, corrigindo 10 bugs catalogados no `extensions/archive/README.md` (race condition, deadlock, sem teto de cliques, seletores hardcoded, etc. — cada correção é rastreável nos comentários do código atual).
