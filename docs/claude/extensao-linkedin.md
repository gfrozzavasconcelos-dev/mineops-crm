# Extensão Chrome (LinkedIn) — MineOps CRM

> Referenciado por `CLAUDE.md`. Documentação detalhada já existe no README da
> extensão — este arquivo só resume e evita duplicação.

## [ATUAL] Uma única extensão ativa

- **`LinkedIn Profile Extension/`** — conector individual LinkedIn ↔ CRM (1
  perfil por vez). README completo:
  `LinkedIn Profile Extension/README.md`.

## [OBSOLETO] Extensões descontinuadas (removidas do repositório)

- **`chrome-extension/`** — conector individual anterior. Substituído por
  `LinkedIn Profile Extension/` (cópia da versão anterior à correção de
  reconhecimento por nome+empresa, com essa correção já portada de volta —
  ver `docs/claude/current-state.md`). Removido definitivamente do
  repositório (arquivos, testes, scripts, referências) nesta tarefa.
- **`chrome-extension-extrator/`** — extrator multiempresa + classificador
  comercial SIMUL8 (pesquisa por palavra-chave, consolidação, ranking).
  **Descontinuado, sem substituto** — a funcionalidade multiempresa não foi
  recriada na extensão atual. Se essa funcionalidade voltar a ser necessária,
  é um projeto novo, não uma restauração.

## [ATUAL] Arquitetura (`LinkedIn Profile Extension/`)

`content.js` (detecção de perfil + botão flutuante + painel) → mensagens →
`background.js` (service worker, única camada que fala com o Supabase REST,
com fallback de injeção resiliente via `chrome.scripting.executeScript`) →
Supabase REST (chave anônima/publicável, nunca `service_role`).

A extensão **funciona sem o CRM aberto** — é uma aba do navegador
independente, consultando o Supabase diretamente.

## [ATUAL] Segurança

Nunca usar `service_role` no frontend/extensão — só a chave anônima/
publicável, com RLS (RLS hoje está aberta — `FOR ALL USING (true)` em todas
as tabelas — pendência conhecida, conscientemente adiada; ver
`docs/claude/supabase-e-migrations.md`). `options.html` bloqueia
heuristicamente colar uma chave que pareça `service_role`/`secret`.
Credenciais nunca hardcoded no código — configuradas via
`chrome.storage.local` pelo usuário.

## [ATUAL] Cache e deduplicação

Deduplicação por LinkedIn normalizado (`linkedin_normalizado`, coluna
confirmada aplicada no schema remoto — ver
`docs/claude/supabase-e-migrations.md`). Corrida de criação concorrente
serializada em memória por slug (`operacoesCriacaoEmAndamento`). Duplicidade
encontrada no banco nunca é resolvida automaticamente — bloqueia edição até
resolução manual.

## [ATUAL] Status/área compartilhados

A extensão usa a **mesma régua oficial** de `src/lib/crm/situacao.ts`/
`constants.ts`/`areaClassifier.ts`, sincronizada via
`npm run sync:extension-status` e `npm run sync:extension-area` (geram o
bloco marcado em `LinkedIn Profile Extension/linkedin-utils.js`) — nunca um
vocabulário de status/área próprio da extensão. Testes garantem que os dois
nunca divergem (`src/lib/crm/statusSync.test.ts`, `src/lib/crm/areaSync.test.ts`,
parte de `npm run test:crm`; e `LinkedIn Profile Extension/linkedin-utils.test.mjs`,
parte de `npm run test:linkedin-extension`).

## [DECIDIDO] Limites de automação no LinkedIn

A extensão não automatiza convite, mensagem ou navegação em massa no
LinkedIn. Toda ação de contato (convite, mensagem) é sempre manual, por
clique explícito do usuário — a extensão só lê a página e consulta/grava no
CRM.

## [DECIDIDO] Necessidade de paridade entre CRM e extensão

Qualquer regra de negócio replicada na extensão (status, área, prioridade)
deve continuar batendo com a fonte única em `src/lib/crm/` — nunca deixar
divergir silenciosamente. Sincronizar via os scripts `sync:extension-*`
sempre que a régua oficial mudar no CRM.
