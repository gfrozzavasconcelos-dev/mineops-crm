# Empresas — MineOps CRM

> Referenciado por `CLAUDE.md`. Schema completo (tipos/colunas) em
> `docs/lista-tabelas-colunas-supabase.md` — não duplicado aqui.

## [ATUAL] Campos principais

nome, pais, estado, segmento, tipo_operacao, porte, website,
linkedin, status, prioridade, responsavel_id, observacoes, mapeada
(booleana — controla o card "Empresas não mapeadas" do Dashboard, nunca a
contagem de contatos).

## [OBSOLETO] Coluna "Commodity"

Removida de todo o sistema (código, tipos, filtros, cadastro/edição,
importação/exportação) em 2026-07-17, a pedido explícito. A coluna
`empresas.commodity` ainda existe no banco real até uma migration local ser
aplicada (`supabase/migrations/20260717091000_remove_commodity_empresas.sql`,
criada e **não aplicada**) — nenhum código deste projeto lê/grava mais este
campo. Não confundir com Segmento (tipo de empresa) nem com Serviço/Produto
do contato.

## [ATUAL] Criação automática na importação geral de contatos (2026-07-19)

Uma empresa nova (só `nome` preenchido — sem segmento/tipo/prioridade/
responsável/site/observação inventados) pode ser criada automaticamente
pela importação geral de contatos em `/importar`, quando o CSV referencia
uma empresa que ainda não existe. Ver `docs/claude/importacao-exportacao.md`
para o fluxo completo (`resolverEmpresasDaImportacao`). Nunca acontece na
importação de contatos pela página de uma empresa (empresa sempre fixa).

## [ATUAL] Rotas

- Listagem: `src/routes/empresas/index.tsx` — filtros cumulativos por
  status, segmento, prioridade e responsável; views agregadas
  resolvidas por `resolverIdsPorViewAgregada` (`situacao.ts`).
- Detalhe: `src/routes/empresas/$id.tsx` — mostra contatos vinculados
  agrupados (`agruparContatosEmpresa`: conversa ativa, conectados, ainda não
  abordados, abordados ativos/encerrados), oportunidades/negócios
  vinculados, edição de campos.
- Formulário: `src/routes/empresas/EmpresaDialog.tsx`.

## [ATUAL] Segmento (tipo de empresa)

Fonte única: `SEGMENTOS` em `src/lib/crm/constants.ts` — Select em
cadastro/edição/filtro, sem CHECK no banco (`segmento TEXT` livre). Inclui
"Indústria Farmacêutica" (adicionada em 2026-07-17, grafia oficial exata,
com acentos). A importação CSV reconhece variações sem acento/caixa via
`normalizarSegmentoEmpresa` (mesmo arquivo), sempre persistindo a grafia
oficial; valor não reconhecido mantém o texto original do arquivo (nunca
inventa nem bloqueia a linha).

## [ATUAL] Situação da empresa (coluna calculada)

`classificarSituacaoEmpresa` (`situacao.ts`) — nunca usa o campo manual
`empresas.status`, só o status dos contatos vinculados. Valores:
`EM CONVERSA` > `EM ABORDAGEM` > `SEM ABORDAGEM` (prioridade fixa, uma
empresa nunca recebe mais de um valor). Fonte única — reutilizada por
Dashboard e pelos filtros de `/empresas`, nunca duplicar essa lógica.

## [ATUAL] Exportação por empresa

Ver `docs/claude/importacao-exportacao.md` para o formato de exportação de
contatos filtrados por empresa — mesma regra geral de exportação do CRM,
não uma regra própria da tela de Empresas.

## [ATUAL] Exclusão de contatos na visão da empresa

A página de detalhe exclui da visualização o que já está coberto por outro
bloco (partição sem sobreposição via `agruparContatosEmpresa`) — cada
contato aparece em exatamente 1 dos 5 blocos de lista da página. Os 3 cards
numéricos do topo (Ainda não abordados/Conectados/Já abordados) são
dimensões independentes e **podem** se sobrepor entre si — não confundir com
os blocos de lista.

## [DECIDIDO] Regras de contadores e agrupamentos

Sempre reutilizar as funções centralizadas de `situacao.ts`
(`isEmpresaEmConversaAtiva`, `isEmpresaSemConversaAtiva`, `isEmpresaSemAbordagem`,
`contatosStats`/`getIndicadoresEmpresa`) — nunca reimplementar a régua de
conversa ativa/abordagem em outro componente ou página. Ver definição de
"Abordado"/binário canônico em `docs/claude/contatos-e-cadencia.md` — afeta
diretamente esses contadores.

## [ATUAL] "Sem abordagem" (reestruturação de status/abordagem/cadência,
2026-08-07) — renomeado de "Sem abordagem em andamento"

`isEmpresaSemAbordagem` (situacao.ts): empresa com PELO MENOS UM contato
mapeado e NENHUM deles com qualquer evidência de comunicação ativa enviada
pela EC (mesmo binário canônico de contato, `isComunicacaoAtivaEnviada` —
nunca uma régua própria de empresa divergente). Basta um único contato
abordado (inclusive legado "1º/2º MENSAGEM ENVIADA") para a empresa sair
deste indicador.

Empresa **sem nenhum contato mapeado NUNCA entra aqui** — fica de fora
tanto de "Sem abordagem" quanto de "Empresas em conversa ativa"; ela é
contabilizada em "Empresas não mapeadas" quando `mapeada !== true` (campo
próprio, independente de ter ou não contatos).

Card "Comunicação em andamento" (baseado em `isEmpresaComAbordagemEmAndamento`)
**removido do Dashboard** nesta tarefa — a função em si permanece (ainda
usada pela coluna "Situação" da listagem de Empresas,
`classificarSituacaoEmpresa`, e pela página individual da Empresa,
`agruparContatosEmpresa`), só o card foi retirado por ser redundante com o
novo modelo binário.

A régua ternária antiga (EM CONVERSA / EM ABORDAGEM / SEM ABORDAGEM,
`classificarSituacaoEmpresa`, coluna "Situação" da listagem) **não foi
alterada** — é um indicador independente do novo "Sem abordagem" do
Dashboard, com semântica própria (distingue conversa ativa de abordagem em
andamento; "Sem abordagem" do Dashboard não faz essa distinção e também
exclui empresa sem contato, que a régua ternária inclui por vacuidade).
