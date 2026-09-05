# Oportunidades e Negócios — MineOps CRM

> Referenciado por `CLAUDE.md`. **Leads**, **Oportunidades** e **Negócios**
> são três visões/entidades distintas — não confundir.
>
> Reestruturado de ponta a ponta em 2026-08-27 ("Leads → Oportunidades →
> Negócios"). Conteúdo anterior deste arquivo (régua de 9 etapas de
> Oportunidade, 10 status de Negócio com vocabulário de pré-venda) está
> superado — ver `docs/claude/current-state.md` para o histórico da decisão.

## [ATUAL] Leads vs. Oportunidades vs. Negócios (diferença real no código)

- **Leads** (rota `src/routes/leads.tsx`, agrupamento lateral Pipeline,
  ANTES de Oportunidades) — central operacional de prospecção de Contatos
  (redesenho de 2026-08-28, substitui o painel estático de contagem por
  etapa). Não é entidade própria: continua agregando `contatos.status` pela
  régua oficial já existente (`STATUS_ABORDAGEM_OFICIAIS`, `situacao.ts` —
  "Em abordagem" nunca existiu nela). As contagens por coluna vêm de 9
  queries `count:"exact",head:true` server-side (`useLeadsPipeline.ts`),
  nunca de agregação client-side. Três modos — **Pipeline** (padrão): Kanban das 9 etapas
  oficiais, drag-and-drop (+ menu "Mover para..." acessível) SEMPRE via
  `atualizarContatoComTransicaoStatus` (`historico.ts`, mesmo caminho oficial
  de Contatos/Empresa/Atividades — nunca um `.update()` direto, travado por
  `historico-integridade.test.ts`), com resumo compacto por etapa e "Atenção
  necessária" (follow-up atrasado/aguardando aceite/agendamento sem próxima
  ação — só categorias com regra já existente em `src/lib/crm`, nunca um
  threshold novo). Colunas paginadas server-side (nunca a base inteira de
  uma vez), ver `src/hooks/useLeadsPipeline.ts`/`src/lib/crm/leadsPipeline.ts`.
  Estoque ATUAL de propósito, sem filtro de período (mesmo raciocínio de
  `/estagio-funil?etapa=Perdido`). **Lista**: reaproveita
  `ContatosDedicatedView` sem critério fixo (mesmo componente de /perdidos,
  /em-conversa etc.), nunca uma segunda tabela. **Análise**: placeholder —
  nenhuma métrica nova sem definição de produto. Continua nunca calculando
  taxa de conversão entre estágios no resumo (estoque atual ÷ estoque atual
  seria matematicamente inválido sem uma base real de coortes) — isso já
  existe, corretamente, em Indicadores Comerciais → Funil & Conversão.
- **Oportunidades** (tabela `oportunidades`, `src/lib/crm/oportunidades.ts`,
  rota `src/routes/oportunidades.tsx`) — oportunidade comercial **concreta**
  (reunião marcada em diante), nunca mais prospecção inicial. Kanban de 4
  MACROETAPAS.
- **Negócios** (tabela `negocios`, `src/lib/crm/negocios.ts`, rotas
  `src/routes/negocios/`) — CICLO CONTRATUAL de uma venda já fechada
  (contrato/licença/gestão pós-venda), nunca um segundo pipeline de
  pré-venda. Fonte única do indicador de "situação de negócios" usado em
  `/empresas`, na página individual da empresa e nos cards/filtros de
  `/negocios`.

Regra central: **Oportunidade ganha → Negócio.** A Oportunidade continua
existindo historicamente como "Ganho"; o Negócio é um registro SEPARADO
representando o que foi efetivamente contratado — nenhuma fusão de
entidades. Não existe FK `negocios.oportunidade_id` no schema atual (gap
identificado, migration proposta e NÃO aplicada — ver seção de gap abaixo);
o botão "Registrar Negócio" numa Oportunidade Ganha só pré-preenche o
formulário de criação de Negócio (nome/empresa/valor), nunca persiste um
vínculo.

## [ATUAL] Macroetapas de Oportunidades

Fonte única: `ETAPAS_FUNIL` (`src/lib/crm/constants.ts`) = `Agendado`, `Em
proposta`, `Ganho`, `Perdido` (4 macroetapas, antes eram 9).
`normalizarEtapaOportunidade`/`ETAPA_ALIASES` (`oportunidades.ts`) nunca
deixam uma oportunidade "sem lar" no Kanban — etapa legada da régua antiga
("Apresentação inicial enviada", "Interesse confirmado", "Reunião agendada",
"Diagnóstico em andamento" → dobram em "Agendado"; "Proposta solicitada",
"Proposta enviada", "Negociação" → dobram em "Em proposta") ou valor
desconhecido caem no fallback "Agendado" (nunca mais "Interesse
confirmado", que deixou de existir). Nenhum backfill/UPDATE em dado real —
só a leitura muda.

`agruparOportunidadesPorEtapa` agrupa pela etapa NORMALIZADA (não o literal
bruto) num único passe para o Kanban — nunca refazer esse `.filter()` por
coluna manualmente.

**Interseção deliberada com Contato**: as 4 macroetapas de Oportunidade são
as mesmas 4 palavras da cauda de `STATUS_ABORDAGEM_OFICIAIS` (situacao.ts) —
pedido explícito da reestruturação ("a tela precisa 'conversar' com os
status de Contato"). Trava de regressão em
`oportunidadesNegocios-separacao.test.ts`.

## [ATUAL] Status de Negócios (ciclo contratual)

Fonte única: `STATUS_NEGOCIO` (`constants.ts`) = `Ativo`, `Em renovação`,
`Encerrado` (3 status, antes eram 10 de vocabulário de pré-venda).
`normalizarStatusNegocio`/`STATUS_NEGOCIO_ALIASES` (`negocios.ts`): todo
status legado de pré-venda (Proposta em preparação/enviada, Em negociação,
Aguardando retorno, Reunião de negociação agendada, Ajuste de proposta
solicitado, Aprovada, Pausada, **Ganha**) normaliza para `Ativo` — nunca
esconde um negócio real como encerrado só por status legado. Só `Perdida`
(único literal de desfecho negativo da régua antiga) normaliza para
`Encerrado`. Nenhum backfill/UPDATE em dado real.

Campos que SAÍRAM da UI de Negócio (pré-venda, hoje só existem em
Oportunidade): `probabilidade`, `data_envio_proposta`,
`data_prevista_fechamento`. As colunas continuam existindo no banco
(nenhuma removida/dropada) — só deixaram de ser lidas/editadas por
`negocios/index.tsx`, `negocios/$id.tsx` e `-NegocioDialog.tsx`.

## [ATUAL] Situação de Negócios por empresa

`getSituacaoNegociosEmpresa` (`negocios.ts`) — prioridade EXATA (ordem
importa, a primeira que bater vence, status sempre normalizado antes de
comparar): 1) algum negócio "Em renovação" → `em_renovacao`; 2) algum
"Ativo" → `ativo`; 3) algum "Encerrado" (e nenhum ativo/em renovação) →
`encerrado`; 4) nenhum negócio → `sem_negocio`.

## [ATUAL] Relacionamento com contatos e empresas

Oportunidade tem `empresa_id` e `contato_id` (contato principal, FK direta —
não é many-to-many). Campos: nome, empresa, contato principal, etapa, valor
estimado, probabilidade, data de abertura, data prevista de fechamento,
responsável, próxima ação, observações — ver schema completo em
`docs/lista-tabelas-colunas-supabase.md`.

Negócio tem `empresa_id` (FK direta) e uma tabela de junção
`negocios_contatos` (many-to-many, "Contatos envolvidos") — nunca
`contato_id` direto.

## [PENDENTE — gap de schema identificado, migration NÃO aplicada]

1. `negocios.oportunidade_id` (FK nullable para `oportunidades.id`) — vínculo
   persistido e consultável entre a Oportunidade de origem e o Negócio
   gerado. Hoje o botão "Registrar Negócio" só pré-preenche o formulário
   (nome/empresa/valor via query params `nomeSugerido`/`valorSugerido`),
   sem persistir vínculo — não dá pra saber com certeza se uma Oportunidade
   Ganha já tem Negócio registrado.
2. `negocios.data_inicio` (date nullable) — sem ela, `data_vencimento` não
   pode ser calculada (`data_inicio + duracao_meses`). A UI usa
   `duracao_meses`/`periodo_contratado` (já existentes) como "Vigência" no
   lugar de datas absolutas de início/vencimento; "renovação próxima" é
   coberta hoje pelo status manual "Em renovação", não por data computada.

Ambos: aditivos, nullable, reversíveis — aguardando autorização explícita
para aplicar (ver relatório da tarefa de reestruturação, 2026-08-27).

## [DECIDIDO] Regras de atualização

Sempre remover a decoração client-only `etapaFoiNormalizada`
(`removerFlagClienteOportunidade`) antes de montar o payload de
insert/update — nunca enviar essa chave ao Supabase (PostgREST rejeita
coluna inexistente no schema cache). Mesmo padrão de bug já corrigido em
`tarefas.tsx` (flag `_concluida`) — atenção ao criar decorações client-only
similares em outras entidades.
