# MineOps CRM — LinkedIn Connector (extensão Chrome)

Extensão Chrome (Manifest V3) que conecta perfis de pessoas no LinkedIn ao
**MineOps CRM / CRM SIMUL8 — EC Projetos**, permitindo consultar e atualizar
contatos comerciais sem sair do LinkedIn.

## 1. Objetivo

- Detectar automaticamente quando o usuário está num perfil de pessoa do
  LinkedIn (`https://www.linkedin.com/in/<slug>`).
- Consultar o Supabase do CRM para saber se aquele contato já existe.
- Mostrar status atual e permitir atualizá-lo com um clique.
- Cadastrar o contato no CRM quando ele ainda não existir.

A extensão **não automatiza** nenhuma ação dentro do LinkedIn (não envia
convite, não envia mensagem, não navega sozinha, não faz scraping em massa) —
ela só lê o perfil atualmente aberto e fala com o Supabase.

## 2. Banco de dados: `linkedin_normalizado` e associação de empresa

A tabela `contatos` tem a coluna que esta extensão precisa para localizar
contatos com segurança:

- `linkedin_normalizado` (`text`, aceita `null`) — guarda só o **slug** do
  perfil do LinkedIn (ex.: `"joao-silva"`, nunca a URL completa). Migration em
  `supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`,
  **aplicada e com backfill completo** (2864 de 2866 contatos preenchidos,
  auditoria de 2026-07-11). A duplicidade histórica documentada nessa
  migration (1 colisão real, dois contatos diferentes normalizando para o
  mesmo slug) **foi resolvida** — 0 slugs duplicados confirmados na mesma
  auditoria. Um índice **único** correspondente (`contatos_linkedin_normalizado_uniq`)
  foi criado em `supabase/migrations/20260713120000_contatos_linkedin_normalizado_uniq.sql`
  — fecha no banco o risco de duas chamadas concorrentes de
  `CREATE_CONTACT_IF_NOT_EXISTS` (duas abas, duas instalações da extensão)
  criarem contatos duplicados para o mesmo perfil.

**Associação com empresa: implementada.** `resolverEmpresaId` em
`background.js` resolve o `empresa_id` (FK para `empresas.id`) a partir de
uma das duas escolhas que o usuário confirma no painel antes de cadastrar
(nunca decide sozinho): vincular a uma empresa já existente (`msg.empresaId`,
selecionada no `<select>` do painel) ou criar uma nova empresa com o nome
extraído do LinkedIn (`msg.novaEmpresaNome`, opção "+ Criar nova empresa: …").
Corrida na criação de empresa (duas chamadas simultâneas com o mesmo nome) é
tratada pelo índice único existente em `empresas.nome_normalizado`: a segunda
chamada recebe 409, reconsulta e vincula à empresa já criada pela primeira,
em vez de criar uma duplicata. Não existe (nem deve existir) uma coluna
`contatos.empresa` de texto solto — só a FK `empresa_id`.

Até que a migration seja aplicada, a extensão retorna erro do Supabase
(`SUPABASE_SERVER_ERROR` com mensagem de coluna inexistente) ao tentar
consultar ou cadastrar — comportamento esperado, não é um bug.

Preenchimento retroativo de `linkedin_normalizado` para contatos já
existentes: `npm run backfill:linkedin` (dry-run por padrão; `-- --apply`
grava de verdade, só depois da migration aplicada) — ver
`scripts/backfill-linkedin-normalizado.ts`.

## 3. Como carregar no Chrome

1. Abra `chrome://extensions`.
2. Ative o "Modo do desenvolvedor" (canto superior direito).
3. Clique em "Carregar sem compactação".
4. Selecione a pasta `LinkedIn Profile Extension/` deste repositório.
5. A extensão "MineOps CRM LinkedIn Connector" deve aparecer na lista.

## 4. Como configurar Supabase URL e chave

1. Clique no ícone da extensão na barra do Chrome (abre as opções
   diretamente) ou vá em `chrome://extensions` → MineOps CRM → Detalhes →
   Opções da extensão.
2. Preencha:
   - **Supabase URL**: `https://biwzcyeziuggvnsvyyks.supabase.co` (já vem
     preenchida como padrão).
   - **Chave publicável / anon**: pegue no painel do Supabase do projeto
     `CRM EC Projetos` → Project Settings → API → chave publicável/anon.
3. Clique em "Salvar configuração".

**Nunca cole a `service_role`/`secret` key aqui.** A extensão bloqueia chaves
que parecem ser service_role/secret (heurística automática), mas a
responsabilidade final de usar a chave certa é de quem configura.

**Se você já usava a extensão antes da troca de projeto Supabase (de
`mineops-crm`/`fhsjmfpivwlvamuiwqqd` para `CRM EC Projetos`/
`biwzcyeziuggvnsvyyks`)**: a URL e a chave salvas em `chrome.storage.local`
continuam sendo as do projeto antigo — não são atualizadas automaticamente
(cada instalação da extensão guarda sua própria configuração, por perfil de
navegador, sem acesso a arquivos deste repositório). Depois de atualizar a
extensão (recarregar em `chrome://extensions`), abra as opções e **salve de
novo** com a URL e a chave do projeto novo — o formulário já vem com a URL
nova como placeholder/padrão para lembrar disso, mas o valor efetivamente
salvo só muda quando você clicar em "Salvar configuração". Nenhuma outra
preferência da extensão é apagada nesse processo.

## 5. Como testar em um perfil do LinkedIn

1. Abra um perfil de pessoa no LinkedIn (`linkedin.com/in/algum-slug`).
2. Um botão flutuante "CRM" aparece no canto inferior direito.
3. Clique no botão — o painel abre e consulta o Supabase automaticamente.
4. Se o contato já existir: mostra dados e status atual, com botões para
   trocar de status.
5. Se não existir: mostra "Contato não encontrado no CRM" e um botão
   "Cadastrar no CRM".
6. Navegue para outro perfil sem recarregar a página (clicando em outro link
   do LinkedIn) — o painel detecta a troca e consulta o novo perfil
   automaticamente, se estava aberto.

## 6. Quais campos são lidos e atualizados

Lidos (consulta e exibição): `id`, `nome`, `cargo`, `empresa`, `linkedin`,
`linkedin_normalizado`, `empresa_id` (com embed `empresas(id,nome)`),
`status`, `prioridade`, `responsavel_id` (com embed `responsaveis(id,nome)`),
`data_primeira_abordagem`, `proximo_followup`, `observacoes`. (`empresa` aqui
é o texto extraído da página do LinkedIn pelo content script — `msg.empresa`
— só para exibição na tela de "Contato não encontrado", nunca lido/gravado
no Supabase.)

Escritos no cadastro (`CREATE_CONTACT_IF_NOT_EXISTS`): `nome`, `cargo`,
`linkedin` (URL completa), `linkedin_normalizado` (só o slug — ver Seção 2),
`status` (sempre `"Não abordado"`), `empresa_id` (resolvido a partir da
empresa escolhida no painel — existente ou nova), `observacoes` (opcional,
preenchida no próprio formulário de cadastro). **Nunca** preenche
`data_primeira_abordagem` nem `proximo_followup` no cadastro — cadastrar não
significa abordar. **Não** grava mais um campo `empresa` (ver decisão na
Seção 2) — o nome extraído do LinkedIn continua sendo mostrado na tela antes
do cadastro, só não é persistido.

Escritos na atualização de status (`UPDATE_CONTACT_STATUS`): `status`,
`proximo_followup` (conforme a régua da Seção 7), e `data_primeira_abordagem`
**só** se ainda estiver vazia e o status indicar abordagem (nunca sobrescreve
um valor já existente).

Escritos na atualização de observações (`UPDATE_CONTACT_OBSERVACOES`): só o
campo `observacoes` (mesma coluna `TEXT` já usada pelo CRM principal, sem
limite de tamanho, sem nova coluna/migration). Salva apenas quando o usuário
clica em "Salvar" no painel — nunca a cada tecla digitada — e sempre
reconsulta o contato após o `PATCH` antes de mostrar sucesso, para confirmar
a persistência real. Em caso de erro, o texto digitado permanece no campo
(nunca é apagado).

## 7. Régua de status e follow-up

A extensão usa a **mesma régua oficial de status e de follow-up automático do
CRM principal** — não um vocabulário nem prazos próprios da extensão. Fonte
oficial:

- Lista de status: `src/lib/crm/situacao.ts` (`STATUS_ABORDAGEM_OFICIAIS`).
- Prazos de follow-up automático: `src/lib/crm/atividades.ts`
  (`calcularProximoFollowupPorStatus` + `STATUS_COM_CADENCIA_AUTOMATICA` +
  `aplicarRegraFollowupPorStatus`).

A regra oficial é mais restrita do que uma tabela "1 prazo por status": **só
3 status têm follow-up automático por dias fixos** — todos os outros não
mexem no campo, a não ser que o contato esteja **saindo** da cadência
automática (nesse caso o campo é limpo, não recalculado):

| Status               | Follow-up automático        | Preenche 1ª abordagem? |
| -------------------- | --------------------------- | ---------------------- |
| Não abordado         | não define                  | não                    |
| Convite enviado      | hoje + 2 dias               | sim                    |
| 1º MENSAGEM ENVIADA  | hoje + 7 dias               | sim                    |
| 2º MENSAGEM ENVIADA  | hoje + 7 dias               | sim                    |
| Respondeu            | não define automaticamente* | sim                    |
| E-mail enviado       | não define automaticamente* | sim                    |
| Apresentação enviada | não define automaticamente* | sim                    |
| Follow-up necessário | não define automaticamente* | sim                    |
| Reunião agendada     | não define automaticamente* | sim                    |
| Reunião realizada    | não define automaticamente* | sim                    |
| Oportunidade criada  | não define automaticamente* | sim                    |
| Sem interesse        | não define automaticamente* | sim                    |
| Sem fit              | não define automaticamente* | não**                  |
| Perdido              | não define automaticamente* | sim                    |
| Cliente              | não define automaticamente* | sim                    |

`*` "Não define automaticamente" significa: se o contato **vinha** de
"Convite enviado"/"1º MENSAGEM ENVIADA"/"2º MENSAGEM ENVIADA" (a cadência
automática), o campo `proximo_followup` é **limpo** (`null`) ao mudar para
qualquer um destes status — o follow-up passa a ser manual/por tarefa a
partir daí. Se o contato já estava fora da cadência automática (troca entre
dois destes status), o campo **não é tocado**, preservando qualquer data
definida manualmente. Ver `aplicarRegraFollowupPorStatus` em
`linkedin-utils.js` (desta pasta — mesma lógica de
`src/lib/crm/atividades.ts`).

`**` "Sem fit" tecnicamente indica abordagem pela mesma regra genérica
(qualquer status diferente de "Não abordado"), preenchendo a 1ª abordagem se
estiver vazia — a coluna "sim/não" acima reflete literalmente
`status !== "Não abordado"` para todos exceto o próprio "Não abordado".

> Histórico: até uma revisão anterior, a extensão usava prazos próprios (ex.
> "Convite enviado" = hoje + 7 dias), divergentes da régua oficial do CRM
> (hoje + 2 dias) — corrigido para espelhar exatamente
> `calcularProximoFollowupPorStatus`/`aplicarRegraFollowupPorStatus`. Testes
> automatizados em `linkedin-utils.test.mjs` (desta pasta)
> (`npm run test:linkedin-extension`) cobrem os 3 status da cadência automática, todos
> os demais status oficiais e o caso "status desconhecido".

## 8. Migration (coluna confirmada aplicada)

SQL completo em
`supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`
(aditivo, idempotente, reversível — só adiciona coluna + índice, não toca em
RLS/dados/outras colunas), com a versão corrigida do índice (não-único →
único, após resolver colisões) em
`supabase/migrations/20260713120000_contatos_linkedin_normalizado_uniq.sql`.
Confirmado por leitura direta do schema remoto (2026-07-17): a coluna
`contatos.linkedin_normalizado` já existe no projeto Supabase ativo — a
extensão pode contar com a coluna sem nenhum fallback defensivo. O estado
exato do índice (não-único vs. único) não foi reverificado nesta revisão por
não haver acesso de leitura a metadados de índice via REST; tratar como
já aplicado, conforme o histórico de migrations, salvo evidência em
contrário.

Depois de aplicada: rodar `npm run backfill:linkedin -- --apply` para
preencher `linkedin_normalizado` nos contatos já existentes (ver Seção 2).

### 8.1 Rollback

**Antes de qualquer uso real** (coluna vazia, sem dependência): remover a
coluna é seguro —
`alter table public.contatos drop column if exists linkedin_normalizado;`
— só depois de confirmar manualmente que a coluna está 100% vazia
(`select count(*) from contatos where linkedin_normalizado is not null;`
deve retornar 0) e que nenhuma extensão em uso depende dela. Não incluído
como migration automática — rodar manualmente, com confirmação explícita.

**Depois de uso real** (coluna já populada por `--apply` e/ou pela
extensão): **não faça drop direto**. Primeiro exportar os dados
(`select id, linkedin, linkedin_normalizado from contatos where
linkedin_normalizado is not null`), depois remover a dependência no código da
extensão (`background.js`/`linkedin-utils.js` deixariam de ler/escrever a
coluna), só então considerar remover a coluna — e mesmo assim, preferir
deixá-la (aditiva, não atrapalha nada) a apagar dado já coletado sem um
motivo forte.

## 9. Avisos de segurança

- **Nunca** use `service_role`/`secret` key nesta extensão — ela roda no
  navegador do usuário final e qualquer chave usada é potencialmente visível
  via DevTools. Use sempre a chave publicável/anon, com RLS configurado no
  Supabase.
- Configure RLS adequadamente na tabela `contatos` antes de usar esta
  extensão com dados reais — hoje a política é aberta (`FOR ALL USING
(true)`), então qualquer pessoa com a chave anon tem acesso de
  leitura/escrita irrestrito. Ver `docs/plano-rls-crm-simul8.md`.
- Esta extensão **não automatiza** ações dentro do LinkedIn (envio de convite,
  mensagem, navegação automática, coleta de listas de pessoas) — todas as
  ações no CRM são disparadas manualmente, por clique explícito do usuário.
- Os logs locais (`chrome.storage.local`) guardam só os últimos 50 eventos,
  com `timestamp`, `action`, `linkedin_normalizado`, `status`, `result` e
  `code` — nunca token, chave ou payload completo.

## 10. Estrutura de arquivos

```
LinkedIn Profile Extension/
  manifest.json        Manifest V3
  linkedin-utils.js     normalização de URL + régua de status/follow-up (compartilhado)
  background.js         service worker — única camada que fala com o Supabase
  content.js             detecção de perfil, extração de dados, botão + painel
  panel.css              estilo do botão flutuante e do painel
  options.html/options.js  configuração de URL/chave (chrome.storage.local)
  *.test.mjs              testes isolados (node --test)
  README.md               este arquivo
```

Rodar os testes: `npm run test:linkedin-extension` (ou `node --test "LinkedIn Profile Extension/linkedin-utils.test.mjs"`
diretamente) — usa só `node:test`/`node:assert`/`node:vm`, nativos do Node, sem
dependência nova nem chamada de rede/Supabase.

## 11. Duplicidade de `linkedin_normalizado` e configuração (auditoria final)

Atualização (auditoria de 2026-07-13, ver Seção 2): a coluna agora TEM índice
único (`contatos_linkedin_normalizado_uniq`, migration
`20260713120000_...sql`) — a duplicidade histórica foi resolvida. Ainda assim,
o painel nunca decide sozinho se, por qualquer motivo futuro, mais de um
contato normalizar para o mesmo slug (ex.: dado corrigido manualmente no
banco, contornando o índice): entra num estado "Duplicidade encontrada no
CRM", lista cada contato em conflito com seu próprio "Abrir no CRM" e
bloqueia qualquer edição (status, prioridade, follow-up, observações) até a
duplicidade ser resolvida manualmente no CRM. Vale tanto para consulta quanto
para cadastro (nunca cria um terceiro registro ambíguo) — mantido como
defesa em profundidade, mesmo com o índice único agora presente.

Corrida entre chamadas concorrentes de `CREATE_CONTACT_IF_NOT_EXISTS` para o
mesmo perfil (duas abas, duplo clique que escape ao guard de `state.busy`):
`background.js` agora serializa essas chamadas em memória por slug
(`operacoesCriacaoEmAndamento`) — a 2ª chamada aguarda e reaproveita o
resultado da 1ª, nunca tenta criar um 2º registro. Cobre corridas dentro da
MESMA instalação da extensão; o índice único no banco (acima) cobre o caso
mais amplo (duas instalações/máquinas diferentes).

`options.html` agora tem três ações: **Salvar configuração**, **Testar
conexão** (faz uma consulta mínima somente leitura com a configuração
efetiva atual) e **Restaurar configuração oficial** (limpa qualquer override
salvo, voltando ao projeto/URL padrão de `DEFAULT_CONFIG`). Uma URL salva
apontando para um projeto Supabase antigo/descontinuado nunca é usada — é
ignorada silenciosamente por `getConfig()` (cai no default oficial) e também
rejeitada se alguém tentar salvá-la de novo manualmente.

No cadastro de um contato novo, Nome e Cargo são campos editáveis (não mais
texto extraído fixo) — se a extração automática não encontrar o nome, o
botão "Cadastrar no CRM" fica desabilitado com um aviso, até o usuário
preencher manualmente. A extração também tenta de novo por até ~2s (bounded,
cancelável por troca de perfil) antes de desistir, já que o LinkedIn é uma
SPA e o cabeçalho do perfil pode ainda não ter renderizado no instante da
primeira tentativa.

## 12. Estratégia resiliente de injeção do content script

O launcher ("EC CRM", botão flutuante) **não depende só da injeção
declarativa** (`content_scripts` no manifest) para aparecer — há uma camada
de fallback:

1. **Declarativa** (principal): `manifest.json` injeta `linkedin-utils.js` +
   `content.js` em toda página `linkedin.com/*` em `document_idle`.
2. **Verificação ativa pelo service worker**: `ensureLinkedInContentScript(tabId, url)`
   em `background.js` — envia `{type:"EC_CRM_PING"}` para a aba; se não houver
   resposta (`chrome.runtime.lastError`), injeta `linkedin-utils.js` +
   `content.js` programaticamente via `chrome.scripting.executeScript` e
   confirma com um novo PING. Nunca injeta duas vezes.
3. Acionada em: `chrome.tabs.onUpdated` (página terminou de carregar),
   `chrome.tabs.onActivated` (troca de aba), `chrome.runtime.onInstalled` e
   `chrome.runtime.onStartup` (cobre abas do LinkedIn já abertas antes da
   extensão ser instalada/atualizada — a injeção declarativa só roda em
   carregamentos de página _novos_).
4. **Ícone da extensão**: clicar nele, numa aba de perfil do LinkedIn, chama
   `ensureLinkedInContentScript` e manda o painel abrir (`EC_CRM_OPEN_PANEL`)
   — funciona mesmo se as camadas 1–3 falharem por qualquer motivo. Fora do
   LinkedIn, abre as opções (sem popup separado).

O content script responde `{type:"EC_CRM_PING"}` com
`{ok:true, version, widgetMounted}` (nunca inclui token/chave). `widgetMounted`
reflete `document.getElementById(HOST_ID)?.isConnected` — nunca confia só numa
variável em memória, que ficaria "presa" em `true` se o LinkedIn removesse o
host da árvore por fora (`garantirWidget()` já detecta esse caso e recria o
host na próxima chamada).

## 13. Duas extensões da EC Projetos no mesmo navegador

Se **"EC Projetos — Extrator LinkedIn"** (extensão diferente, não faz parte
deste repositório) estiver instalada ao mesmo tempo que esta
("MineOps CRM LinkedIn Connector"), **desative a outra durante a
homologação** — mesmo que as duas sejam tecnicamente isoladas pela própria
plataforma do Chrome (cada extensão só acessa seu próprio
`chrome.storage.local`; mensagens trocadas via `chrome.runtime.sendMessage`
só chegam aos listeners da MESMA extensão que enviou), ter duas extensões
manipulando o DOM do LinkedIn ao mesmo tempo dificulta isolar de qual delas
vem um comportamento inesperado durante o diagnóstico.

Precauções já tomadas nesta extensão para minimizar ambiguidade (não porque
houvesse risco real de colisão técnica, e sim por clareza ao inspecionar):
todo id de elemento usa o prefixo `mineops-crm-`; toda chave de
`chrome.storage.local` usa o prefixo `mineops_crm_`; toda mensagem interna
nova usa o prefixo `EC_CRM_`. Nenhum `CustomEvent` é despachado em
`window`/`document` (não há esse tipo de acoplamento nesta extensão).
