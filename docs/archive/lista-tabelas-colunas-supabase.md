# Lista de tabelas e colunas — Supabase (MineOps CRM)

> Levantamento de **schema apenas** (nomes de tabelas/colunas/tipos/relacionamentos),
> gerado a partir das migrations versionadas em `supabase/migrations/` e dos tipos
> TypeScript gerados em `src/integrations/supabase/types.ts`. **Nenhum dado real,
> credencial, URL ou chave está incluído neste documento.** Projeto atual:
> `CRM EC Projetos` (`biwzcyeziuggvnsvyyks`, ver `MIGRACAO_SUPABASE.md`) — o
> schema abaixo é o mesmo aplicado nesse projeto (mesmas migrations
> versionadas), mas a API REST dele está bloqueada por um erro `PGRST205`
> (ver `MIGRACAO_SUPABASE.md`), então nada aqui foi reconfirmado por leitura
> ao vivo desde a troca.
>
> 10 tabelas no total, todas no schema `public`, todas com RLS habilitada (policy
> aberta em todas — ver `docs/plano-rls-crm-simul8.md` para o plano de fechamento).

---

## Tabela: `responsaveis`

Colunas:

- `id`: uuid, primary key (default gerado automaticamente)
- `nome`: text, obrigatório
- `email`: text
- `ativo`: boolean (default `true`)
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: referenciada por `empresas`, `contatos`, `interacoes`, `tarefas`,
`oportunidades`, `negocios` (todas via `responsavel_id`).

---

## Tabela: `empresas`

Colunas:

- `id`: uuid, primary key
- `nome`: text, obrigatório
- `nome_normalizado`: text (gerado automaticamente a partir de `nome`, somente leitura, único)
- `pais`: text
- `estado`: text
- `segmento`: text
- `commodity`: text
- `tipo_operacao`: text
- `porte`: text
- `website`: text
- `linkedin`: text
- `status`: text (default `"Não iniciada"`)
- `prioridade`: text (default `"Média"`)
- `observacoes`: text
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: `responsavel_id` → `responsaveis.id`. Referenciada por `contatos`,
`interacoes`, `tarefas`, `oportunidades`, `negocios` (via `empresa_id`).

---

## Tabela: `contatos`

Colunas:

- `id`: uuid, primary key
- `nome`: text, obrigatório
- `empresa_id`: uuid, relacionamento com `empresas.id`
- `cargo`: text, obrigatório
- `area`: text
- `senioridade`: text
- `linkedin`: text (único quando preenchido)
- `email`: text
- `telefone`: text
- `pais`: text
- `idioma`: text (default `"Português"`)
- `prioridade`: text (default `"Média"`)
- `status`: text (default `"Não abordado"`)
- `canal_principal`: text
- `canais_conversa`: text[] (default `{}`)
- `data_primeira_abordagem`: date
- `data_ultima_interacao`: date
- `proximo_followup`: date
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `observacoes`: text
- `tags`: text[]
- `fonte`: text
- `created_at`: timestamptz
- `updated_at`: timestamptz
- `linkedin_normalizado`: text, aceita null — **migration criada, ainda NÃO
  aplicada neste banco** (`supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`).
  Guarda só o slug do perfil do LinkedIn (ex. `"joao-silva"`, nunca a URL
  completa), usado pela extensão Chrome para matching. Índice não-único
  (`contatos_linkedin_normalizado_idx`) — há 1 duplicidade real já
  identificada nos dados atuais, pendente de revisão manual antes de
  qualquer índice único.

Relacionamentos: `empresa_id` → `empresas.id`; `responsavel_id` → `responsaveis.id`.
Referenciada por `interacoes`, `tarefas`, `oportunidades`, `negocios_contatos` (via
`contato_id`).

---

## Tabela: `interacoes`

Colunas:

- `id`: uuid, primary key
- `contato_id`: uuid, relacionamento com `contatos.id`
- `empresa_id`: uuid, relacionamento com `empresas.id`
- `data`: timestamptz (default agora)
- `canal`: text
- `tipo`: text
- `resumo`: text
- `resultado`: text
- `proxima_acao`: text
- `proximo_followup`: date
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: `contato_id` → `contatos.id`; `empresa_id` → `empresas.id`;
`responsavel_id` → `responsaveis.id`.

---

## Tabela: `tarefas`

Colunas:

- `id`: uuid, primary key
- `titulo`: text, obrigatório
- `tipo`: text
- `contato_id`: uuid, relacionamento com `contatos.id`
- `empresa_id`: uuid, relacionamento com `empresas.id`
- `data_vencimento`: date
- `prioridade`: text (default `"Média"`)
- `status`: text (default `"Aberta"`)
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `observacoes`: text
- `concluida_em`: timestamptz
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: `contato_id` → `contatos.id`; `empresa_id` → `empresas.id`;
`responsavel_id` → `responsaveis.id`.

---

## Tabela: `oportunidades`

Colunas:

- `id`: uuid, primary key
- `nome`: text, obrigatório
- `empresa_id`: uuid, relacionamento com `empresas.id`
- `contato_id`: uuid, relacionamento com `contatos.id`
- `etapa`: text (default `"Lead identificado"`)
- `valor_estimado`: numeric(14,2)
- `probabilidade`: integer (default 0)
- `data_abertura`: date (default hoje)
- `data_prevista_fechamento`: date
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `proxima_acao`: text
- `observacoes`: text
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: `empresa_id` → `empresas.id`; `contato_id` → `contatos.id`;
`responsavel_id` → `responsaveis.id`.

---

## Tabela: `negocios`

Colunas:

- `id`: uuid, primary key
- `nome`: text, obrigatório
- `empresa_id`: uuid, relacionamento com `empresas.id`
- `responsavel_id`: uuid, relacionamento com `responsaveis.id`
- `status`: text (default `"Proposta em preparação"`)
- `produto`: text (default `"SIMUL8"`)
- `tipo_venda`: text
- `quantidade_licencas`: integer
- `tipo_licenca`: text
- `periodo_contratado`: text
- `duracao_meses`: integer
- `valor_licenca`: numeric(14,2)
- `valor_total`: numeric(14,2)
- `moeda`: text (default `"BRL"`)
- `inclui_suporte`: boolean (default `false`)
- `inclui_treinamento`: boolean (default `false`)
- `inclui_consultoria`: boolean (default `false`)
- `data_envio_proposta`: date
- `data_prevista_fechamento`: date
- `proximo_followup`: date
- `probabilidade`: integer (default 0)
- `observacoes`: text
- `link_proposta`: text
- `motivo_perda`: text
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: `empresa_id` → `empresas.id`; `responsavel_id` → `responsaveis.id`.
Referenciada por `negocios_contatos` (via `negocio_id`).

---

## Tabela: `negocios_contatos`

Tabela de junção N:N entre `negocios` e `contatos`.

Colunas:

- `id`: uuid, primary key
- `negocio_id`: uuid, obrigatório, relacionamento com `negocios.id`
- `contato_id`: uuid, obrigatório, relacionamento com `contatos.id`
- `created_at`: timestamptz

Relacionamentos: `negocio_id` → `negocios.id`; `contato_id` → `contatos.id`.
Par (`negocio_id`, `contato_id`) é único.

---

## Tabela: `modelos_mensagem`

Colunas:

- `id`: uuid, primary key
- `nome`: text, obrigatório
- `tipo`: text
- `canal`: text
- `idioma`: text (default `"Português"`)
- `texto`: text, obrigatório
- `variaveis`: text[]
- `created_at`: timestamptz
- `updated_at`: timestamptz

Relacionamentos: nenhum (tabela independente).

---

## Tabela: `config_listas`

Colunas:

- `id`: uuid, primary key
- `tipo`: text, obrigatório (ex.: segmento, área, fonte, tag, status)
- `valor`: text, obrigatório
- `ordem`: integer
- `created_at`: timestamptz

Relacionamentos: nenhum (tabela independente — listas auxiliares editáveis via
`/configuracoes`). Par (`tipo`, `valor` normalizado) é único.

---

## Resumo dos relacionamentos (visão geral)

- `contatos.empresa_id` → `empresas.id`
- `contatos.responsavel_id` → `responsaveis.id`
- `empresas.responsavel_id` → `responsaveis.id`
- `interacoes.contato_id` → `contatos.id`
- `interacoes.empresa_id` → `empresas.id`
- `interacoes.responsavel_id` → `responsaveis.id`
- `tarefas.contato_id` → `contatos.id`
- `tarefas.empresa_id` → `empresas.id`
- `tarefas.responsavel_id` → `responsaveis.id`
- `oportunidades.empresa_id` → `empresas.id`
- `oportunidades.contato_id` → `contatos.id`
- `oportunidades.responsavel_id` → `responsaveis.id`
- `negocios.empresa_id` → `empresas.id`
- `negocios.responsavel_id` → `responsaveis.id`
- `negocios_contatos.negocio_id` → `negocios.id`
- `negocios_contatos.contato_id` → `contatos.id`
- `modelos_mensagem` e `config_listas`: sem chave estrangeira.

## Fontes usadas para este levantamento

- `supabase/migrations/20260706225833_696df3b1-ed39-41dd-a5b2-7daaef1094f0.sql` (schema base)
- `supabase/migrations/20260707120000_negocios.sql` (`negocios`, `negocios_contatos`)
- `supabase/migrations/20260708140000_canais_conversa.sql` (`contatos.canais_conversa`)
- `supabase/migrations/20260708190000_indices_adicionais.sql`,
  `20260709120000_indices_performance.sql`,
  `20260709130000_indice_primeira_abordagem.sql` (só índices, sem novas colunas)
- `supabase/migrations/20260710150000_contatos_linkedin_normalizado.sql`
  (`contatos.linkedin_normalizado` — **criada nesta revisão, ainda não
  aplicada no banco real**; único item deste documento que descreve uma
  migration versionada e não (ainda) o estado real do banco)
- `src/integrations/supabase/types.ts` (conferência cruzada dos tipos gerados —
  **não regenerado** para incluir `linkedin_normalizado`, já que a migration
  ainda não foi aplicada; regenerar via `supabase gen types` depois da aplicação)
