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

## 2. ⚠️ Pré-requisito de banco de dados (ainda não aplicado)

A tabela `contatos` do CRM **hoje não tem** as colunas que esta extensão
precisa:

- `linkedin_normalizado` (usada para o matching — nunca duplicar por nome).
- `empresa` (texto livre com o nome da empresa extraído do LinkedIn — a
  tabela real usa `empresa_id`, uma chave estrangeira para `empresas.id`, não
  um campo de texto solto; a extensão não faz esse relacionamento, então
  precisa de um campo de texto próprio).

**Nenhuma migration foi executada por esta tarefa.** SQL recomendado, aditivo
e não destrutivo, para aplicar manualmente antes de usar a extensão em
produção (ver Seção 8 para o SQL completo).

Até que essas colunas existam, a extensão vai retornar erro do Supabase
(`SUPABASE_SERVER_ERROR` com mensagem de coluna inexistente) ao tentar
consultar ou cadastrar.

## 3. Como carregar no Chrome

1. Abra `chrome://extensions`.
2. Ative o "Modo do desenvolvedor" (canto superior direito).
3. Clique em "Carregar sem compactação".
4. Selecione a pasta `chrome-extension/` deste repositório.
5. A extensão "MineOps CRM LinkedIn Connector" deve aparecer na lista.

## 4. Como configurar Supabase URL e chave

1. Clique no ícone da extensão na barra do Chrome (abre as opções
   diretamente) ou vá em `chrome://extensions` → MineOps CRM → Detalhes →
   Opções da extensão.
2. Preencha:
   - **Supabase URL**: `https://fhsjmfpivwlvamuiwqqd.supabase.co` (já vem
     preenchida como padrão).
   - **Chave publicável / anon**: pegue no painel do Supabase do projeto
     `mineops-crm` → Project Settings → API → chave publicável/anon.
3. Clique em "Salvar configuração".

**Nunca cole a `service_role`/`secret` key aqui.** A extensão bloqueia chaves
que parecem ser service_role/secret (heurística automática), mas a
responsabilidade final de usar a chave certa é de quem configura.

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
`linkedin_normalizado`, `status`, `data_primeira_abordagem`,
`proximo_followup`.

Escritos no cadastro (`CREATE_CONTACT_IF_NOT_EXISTS`): `nome`, `cargo`,
`empresa`, `linkedin`, `linkedin_normalizado`, `status` (sempre
`"Não abordado"`). **Nunca** preenche `data_primeira_abordagem` nem
`proximo_followup` no cadastro — cadastrar não significa abordar.

Escritos na atualização de status (`UPDATE_CONTACT_STATUS`): `status`,
`proximo_followup` (conforme a régua da Seção 7), e `data_primeira_abordagem`
**só** se ainda estiver vazia e o status indicar abordagem (nunca sobrescreve
um valor já existente).

## 7. Régua de status e follow-up

A extensão usa a **mesma régua oficial de status do CRM** (a mesma de
`src/lib/crm/situacao.ts` e do `CLAUDE.md`), para manter total compatibilidade
com o Dashboard, badges e filtros já existentes — **não** um vocabulário
próprio da extensão:

| Status | Follow-up automático | Preenche 1ª abordagem? |
|---|---|---|
| Não abordado | não define | não |
| Convite enviado | hoje + 7 dias | sim |
| Mensagem enviada | hoje + 7 dias | sim |
| Respondeu | hoje + 3 dias | sim |
| E-mail enviado | hoje + 7 dias | sim |
| Apresentação enviada | hoje + 7 dias | sim |
| Follow-up necessário | hoje + 3 dias | sim |
| Reunião agendada | hoje + 1 dia | sim |
| Reunião realizada | hoje + 5 dias | sim |
| Oportunidade criada | hoje + 5 dias | sim |
| Sem interesse | limpa o campo | sim |
| Sem fit | limpa o campo | não* |
| Perdido | limpa o campo | sim |
| Cliente | limpa o campo | sim |

`*` "Sem fit" tecnicamente indica abordagem pela mesma regra genérica (qualquer
status diferente de "Não abordado"), preenchendo a 1ª abordagem se estiver
vazia — a coluna "sim/não" acima reflete literalmente `status !== "Não abordado"`
para todos exceto o próprio "Não abordado".

> Nota: os prazos de follow-up (7/3/1/5 dias) foram adaptados de uma proposta
> inicial que usava um vocabulário próprio de extensão (com "Conectado", "Em
> conversa", "Proposta enviada" etc.). Foi decidido com o usuário usar a régua
> oficial do CRM em vez de criar um vocabulário paralelo — ver
> `chrome-extension/linkedin-utils.js` para o mapeamento completo comentado.

## 8. SQL recomendado (documentar apenas — não executar automaticamente)

Rodar manualmente no Supabase (SQL Editor ou uma migration versionada), depois
de revisar — nenhum destes comandos foi executado por esta tarefa:

```sql
-- Campo de matching único por perfil do LinkedIn (aditivo, não destrutivo).
alter table contatos
add column if not exists linkedin_normalizado text;

create unique index if not exists ux_contatos_linkedin_normalizado
on contatos (linkedin_normalizado)
where linkedin_normalizado is not null;

-- Campo de texto livre para o nome da empresa extraído do LinkedIn (a tabela
-- já tem "empresa_id", uma FK para empresas.id — este é um campo adicional
-- de texto solto, só para uso desta extensão, sem relacionamento).
alter table contatos
add column if not exists empresa text;
```

Depois de aplicar, popular `linkedin_normalizado` para os contatos já
cadastrados que têm `linkedin` preenchido (normalizando com a mesma regra de
`normalizeLinkedinUrl()` — não incluído aqui por ser uma tarefa de dados, não
de schema).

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
chrome-extension/
  manifest.json        Manifest V3
  linkedin-utils.js     normalização de URL + régua de status/follow-up (compartilhado)
  background.js         service worker — única camada que fala com o Supabase
  content.js             detecção de perfil, extração de dados, botão + painel
  panel.css              estilo do botão flutuante e do painel
  options.html/options.js  configuração de URL/chave (chrome.storage.local)
  README.md               este arquivo
```
