# Extensão Chrome (LinkedIn) — MineOps CRM

> Referenciado por `CLAUDE.md`. Documentação detalhada já existe no README da
> extensão — este arquivo só resume e evita duplicação.

## [ATUAL] Uma única extensão ativa

- **`LinkedIn Profile Extension/`** — conector individual LinkedIn ↔ CRM (1
  perfil por vez). README completo:
  `LinkedIn Profile Extension/README.md`.

## [ATUAL] Inventário real de extensões (corrigido em 2026-07-29)

Antes desta data este documento afirmava que o extrator multiempresa estava
"descontinuado, sem substituto". **Isso era falso** — existiam três variantes
vivas numa pasta do Desktop, fora do Git. Inventário verificado:

| Extensão | Onde | Git | Testes | Fala com o CRM? |
|---|---|---|---|---|
| `LinkedIn Profile Extension/` | repo (raiz) | sim | 274 | **sim** (Supabase Auth + REST) |
| `extensions/archive/extension-v3/` | repo (arquivo) | sim | 0 | não |
| `extensions/archive/linkedin-scr-v2/` | repo (arquivo) | sim | 0 | não |
| `extensions/archive/eexxx-experimental/` | repo (arquivo) | sim | 0 | não |

As três de `extensions/archive/` foram trazidas para o Git em 2026-07-29 (Fase
0 da unificação) — antes viviam só em
`Desktop\Desenvolvimento EC Projetos\2. Extensão Prospecção Google Chrome\`,
sem backup. Linhagem, o que vale salvar de cada e os 10 bugs conhecidos:
`extensions/archive/README.md`. **Nenhuma das três tem qualquer integração com
Supabase/CRM** (verificado por grep: zero `fetch(`/`supabase`/`Bearer`) — a
ponte é CSV importado à mão.

## [ATUAL] Cópia externa DIVERGENTE da Profile Extension — não usar

Existe uma segunda cópia de `LinkedIn Profile Extension` em
`Desktop\...\2. Extensão Prospecção Google Chrome\LinkedIn Profile Extension\`.
Ela é **anterior à autenticação** (2026-07-17) e está desatualizada.
Confirmado por hash SHA256 em 2026-07-29:

- `background.js`, `content.js`, `options.html`, `options.js` — **diferentes**
- `manifest.json`, `linkedin-utils.js`, `panel.css`, `README.md` — idênticos
- `AUTH_SIGN_IN` presente na cópia do repo, **ausente** na externa

Consequência prática: carregar a pasta externa no Chrome roda a extensão **sem
Supabase Auth** (usaria a chave anônima direto) e ela vai **parar de
funcionar** quando a migration de RLS `20260724100000_rls_exige_autenticacao.sql`
for aplicada. **A cópia canônica é sempre a do repo.** A externa não foi
apagada (fica fora do repo, decisão do usuário) — recomendação registrada:
remover para eliminar o risco de instalar a errada.

## [ATUAL] Autenticação própria via Supabase Auth (não mais `anon key`)

A extensão faz login/logout com a mesma conta do CRM web (Supabase Auth) —
sessão guardada em `chrome.storage.local` (nunca a senha), token renovado
automaticamente por `getValidAccessToken()` e usado como `Authorization` em
toda chamada de dados (`background.js`, `supabaseRequest()`). Sem sessão
válida, a extensão nunca cai num fallback anônimo — retorna `AUTH_REQUIRED`
localmente. Isso foi o pré-requisito que desbloqueou a migration de RLS
`20260724100000_rls_exige_autenticacao.sql` (ver
`docs/claude/supabase-e-migrations.md` — migration escrita, ainda **não
aplicada** ao banco).

## [OBSOLETO] Extensões descontinuadas (removidas do repositório)

- **`chrome-extension/`** — conector individual anterior. Substituído por
  `LinkedIn Profile Extension/` (cópia da versão anterior à correção de
  reconhecimento por nome+empresa, com essa correção já portada de volta —
  ver `docs/claude/current-state.md`). Removido definitivamente do
  repositório (arquivos, testes, scripts, referências) nesta tarefa.
- **`chrome-extension-extrator/`** — extrator multiempresa + classificador
  comercial SIMUL8 (pesquisa por palavra-chave, consolidação, ranking).
  Removido do repositório nesta linhagem. **Correção (2026-07-29):** a
  afirmação anterior de que a funcionalidade multiempresa estava
  "descontinuada, sem substituto" era **falsa** — ela foi reescrita fora do
  repo em três variantes (hoje em `extensions/archive/`, ver inventário
  acima). A unificação em curso absorve essa funcionalidade; não é projeto
  novo nem restauração deste código antigo.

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

## [ATUAL] Identidade de perfil e resolução de contatos (2026-07-19)

Reconstrução completa da detecção de contatos entre LinkedIn e CRM, motivada
por um caso real: um perfil com acento (`adilson-júnior-5941b2231`) não era
reconhecido porque (1) `linkedin_normalizado` nunca tinha sido preenchido
para esse contato e (2) o fallback por `linkedin` bruto construía o filtro
`ILIKE` a partir do slug já DECODIFICADO, enquanto o valor gravado no banco
ainda tinha o acento percent-encoded como texto literal — `ILIKE` compara
texto/bytes, nunca decodifica, então as duas representações da mesma URL
nunca batiam.

**Fonte única de normalização** — `src/lib/crm/linkedinIdentity.ts`
(`normalizarUrlLinkedin`, `safeDecodeURIComponent`, `extrairAncoraAsciiSlug`),
`identidadeNome.ts` (tokens, títulos acadêmicos, similaridade — nunca remove
Júnior/Filho/Neto, sufixos genealógicos ambíguos que também são sobrenome
real) e `identidadeEmpresa.ts` (chave estrita/solta, aliases confirmados
vazios por padrão). `dedupe.ts` (`extrairSlugLinkedin`/`normalizeLinkedinUrl`)
e `backfillLinkedin.ts` delegam a esses módulos — nunca duplicam a regra.
Espelhados à mão (mesma convenção de `normalizeNomeChaveExt` etc., já que a
extensão é script clássico sem bundler) em `linkedin-utils.js` — equivalência
testada bit a bit em `linkedinIdentity.test.ts`/`linkedin-utils.test.mjs`.

**Motor de pontuação de confiança** — `src/lib/crm/linkedinResolucao.ts`
(`pontuarCandidato`/`resolverContato`), espelhado como
`pontuarCandidatoExt`/`resolverContatoExt` em `linkedin-utils.js`. Score
explícito e explicável (sinais positivos/negativos registrados, nunca só o
número final); faixas: ≥95 exato, ≥80 seguro, ≥40 possível, abaixo não
encontrado. Nunca confirma automaticamente só por nome quando há homônimos.

**Correção do bug** (`background.js`):
- `buscarContatoPorLinkedinBruto` usa `extrairAncoraAsciiSlug` (maior trecho
  puramente ASCII do slug) como âncora do `ILIKE`, em vez do slug decodificado
  inteiro — percent-encoding nunca altera caracteres ASCII, só os não-ASCII,
  então a âncora aparece igual nas duas formas (decodificada ou ainda
  codificada) do valor armazenado. A comparação EXATA continua sendo feita no
  cliente depois (`extrairSlugLinkedin`), nunca só o `ILIKE`.
- **Correção automática segura** (`autoCorrigirLinkedinSeSeguro`): quando o
  nível 2 encontra exatamente 1 candidato, `linkedin_normalizado` é
  preenchido automaticamente (e `linkedin` corrigido para a forma canônica,
  se necessário) — SEM exigir clique manual em "Sincronizar LinkedIn". Seguro
  porque o nível 1 (rodado antes) já confirmou que nenhum outro contato tem
  esse slug. `SYNC_LINKEDIN_AND_OPEN` continua existindo para o caso manual
  (usuário confirma explicitamente uma correspondência que a extensão não
  encontrou sozinha).

**Pendente de schema** — `contatos.linkedin_chave` (chave agressiva) e
`contatos.nome_normalizado`, colunas GERADAS que permitiriam um lookup exato
indexado em vez do fallback por `ILIKE`: migration criada, **não aplicada**
(`supabase/migrations/20260719100000_contatos_linkedin_chave_nome_normalizado.sql`).
Auditoria de colisões (slug e chave) estendida em `backfillLinkedin.ts`/
`scripts/backfill-linkedin-normalizado.ts` — continua só leitura por padrão.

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

## [DECIDIDO] Limites de automação no LinkedIn (revisado em 2026-07-29)

**Convite e mensagem continuam sempre manuais** — a extensão nunca automatiza
ação de contato. Toda mensagem/convite exige clique explícito do usuário.
Essa parte da decisão original **permanece integralmente**.

**Navegação em massa: liberada.** A restrição anterior ("a extensão não
automatiza [...] navegação em massa") foi **revertida por decisão explícita do
usuário em 2026-07-29**, para viabilizar a unificação com o extrator
multiempresa (fila de N empresas, scroll sintético e cliques em "Exibir mais"
na página `/company/*/people/`).

Contexto da decisão, registrado para não se perder:

- O risco foi apresentado com números (delays fixos sem jitter, até 200 cliques
  por empresa, ~5.000 perfis em ~5 min contínuos, nenhuma pausa entre empresas,
  nenhuma detecção de CAPTCHA/checkpoint) e a recomendação técnica era
  **colheita orçada com ritmo humano**.
- O usuário optou por **priorizar volume**, aceitando explicitamente o risco de
  restrição/suspensão da conta do LinkedIn.
- Ajuste de engenharia acordado: na extensão unificada os parâmetros de ritmo
  (delays, teto de cliques, pausa entre empresas) passam a ser
  **configuráveis**, com os defaults agressivos escolhidos pelo usuário. Hoje
  esses valores estão hardcoded no `content.js` da `eexxx-experimental` — isso
  é dívida técnica, não decisão de produto.
- Scraping automatizado viola o User Agreement do LinkedIn. O custo relevante
  não é técnico: é a conta usada na prospecção.

Não reverter esta liberação sem confirmar com o usuário — e não voltar a
tratá-la como proibida só porque o texto antigo dizia isso.

## [DECIDIDO] Necessidade de paridade entre CRM e extensão

Qualquer regra de negócio replicada na extensão (status, área, prioridade)
deve continuar batendo com a fonte única em `src/lib/crm/` — nunca deixar
divergir silenciosamente. Sincronizar via os scripts `sync:extension-*`
sempre que a régua oficial mudar no CRM.
