# Extensão Chrome (LinkedIn) — MineOps CRM

> Referenciado por `CLAUDE.md`. Documentação detalhada já existe nos READMEs
> de cada extensão — este arquivo só resume e evita duplicação.

## [ATUAL] Duas extensões distintas, mesmo Supabase

- **`chrome-extension/`** — conector individual LinkedIn ↔ CRM (1 perfil por
  vez). README completo: `chrome-extension/README.md`.
- **`chrome-extension-extrator/`** — extrator multiempresa + classificador
  comercial SIMUL8 (pesquisa por palavra-chave, consolidação, ranking).
  README completo: `chrome-extension-extrator/README.md`. **Não fala com o
  Supabase** — integração com CRM intencionalmente inativa
  (`lib/crmStub.js`, sempre `INTEGRACAO_CRM_NAO_ATIVADA`).

Ambas usam a **mesma base do CRM** (`contatos`/`empresas`) quando ativas,
mas nunca ao mesmo tempo pelo mesmo mecanismo — não presumir que uma
substitui a outra.

## [ATUAL] Arquitetura (`chrome-extension/`)

`content.js` (detecção de perfil + botão flutuante + painel) → mensagens →
`background.js` (service worker, única camada que fala com o Supabase REST,
com fallback de injeção resiliente via `chrome.scripting.executeScript`) →
Supabase REST (chave anônima/publicável, nunca `service_role`).

A extensão **funciona sem o CRM aberto** — é uma aba do navegador
independente, consultando o Supabase diretamente.

## [ATUAL] Segurança

Nunca usar `service_role` no frontend/extensão — só a chave anônima/
publicável, com RLS. `options.html` bloqueia heuristicamente colar uma
chave que pareça `service_role`/`secret`. Credenciais nunca hardcoded no
código — configuradas via `chrome.storage.local` pelo usuário.

## [ATUAL] Cache e deduplicação

Deduplicação por LinkedIn normalizado (`linkedin_normalizado`, índice único
no banco — ver `docs/claude/supabase-e-migrations.md`). Corrida de criação
concorrente serializada em memória por slug
(`operacoesCriacaoEmAndamento`). Duplicidade encontrada no banco nunca é
resolvida automaticamente — bloqueia edição até resolução manual.

## [ATUAL] Status compartilhados

A extensão usa a **mesma régua oficial** de `src/lib/crm/situacao.ts`,
sincronizada via `npm run sync:extension-status` (gera o bloco em
`chrome-extension/linkedin-utils.js`) e `npm run sync:extension-area` —
nunca um vocabulário de status próprio da extensão. Testes garantem que os
dois nunca divergem (`chrome-extension/linkedin-utils.test.mjs`).

## [ATUAL] Extrator multiempresa (`chrome-extension-extrator/`)

Modo 1 (lista de empresas) e Modo 2 (empresa atual) — pesquisa sequencial
por palavra-chave na aba Pessoas, consolidação em 4 níveis (dedup por
LinkedIn, por empresa, por nome), classificação comercial (régua da Seção
de priorização, ver `docs/claude/crm-negocio.md`) com pontuação 0-100 e
faixas A/B/C/D/Descartado, tela de revisão com rankings. Maior risco
conhecido: o seletor do campo de busca da aba Pessoas não foi validado
contra o DOM real do LinkedIn (ver README da extensão, Seção 5).

## [DECIDIDO] Limites de automação no LinkedIn

Nenhuma das duas extensões automatiza convite, mensagem ou navegação em
massa no LinkedIn. Toda ação de contato (convite, mensagem) é sempre manual,
por clique explícito do usuário — as extensões só leem a página e
consultam/gravam no CRM.

## [DECIDIDO] Necessidade de paridade entre CRM e extensão

Qualquer regra de negócio replicada na extensão (status, área, prioridade)
deve continuar batendo com a fonte única em `src/lib/crm/` — nunca deixar
divergir silenciosamente. Sincronizar via os scripts `sync:extension-*`
quando existir um, ou revisar manualmente quando não existir (ex.: a régua
de classificação SIMUL8 do extrator não tem sync automático hoje — foi
replicada manualmente em `chrome-extension-extrator/lib/classifier.js`).
