# Empresas — MineOps CRM

> Referenciado por `CLAUDE.md`. Schema completo (tipos/colunas) em
> `docs/lista-tabelas-colunas-supabase.md` — não duplicado aqui.

## [ATUAL] Campos principais

nome, pais, estado, segmento, commodity, tipo_operacao, porte, website,
linkedin, status, prioridade, responsavel_id, observacoes, mapeada
(booleana — controla o card "Empresas não mapeadas" do Dashboard, nunca a
contagem de contatos).

## [ATUAL] Rotas

- Listagem: `src/routes/empresas/index.tsx` — filtros cumulativos por
  status, segmento, commodity, prioridade e responsável; views agregadas
  resolvidas por `resolverIdsPorViewAgregada` (`situacao.ts`).
- Detalhe: `src/routes/empresas/$id.tsx` — mostra contatos vinculados
  agrupados (`agruparContatosEmpresa`: conversa ativa, conectados, ainda não
  abordados, abordados ativos/encerrados), oportunidades/negócios
  vinculados, edição de campos.
- Formulário: `src/routes/empresas/EmpresaDialog.tsx`.

## [ATUAL] Coluna "Commodity"

Existe no banco e é usada como **filtro** na listagem (`commodity` no
`select`, chips de filtro `Commodity: <valor>`). **Não aparece hoje como
coluna própria** na tabela principal de listagem (confirmado — não há
`TableHead` para Commodity em `index.tsx`) — já corresponde ao
comportamento desejado descrito na tarefa de reorganização. Continua visível
no detalhe da empresa (`$id.tsx`) e no formulário de edição.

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
(`isEmpresaEmConversaAtiva`, `isEmpresaComAbordagemEmAndamento`,
`isEmpresaSemAbordagemEmAndamento`, `contatosStats`/`getIndicadoresEmpresa`)
— nunca reimplementar a régua de conversa ativa/abordagem em outro
componente ou página. Ver conflito de status "Conectado" registrado em
`docs/claude/contatos-e-cadencia.md` — afeta diretamente esses contadores.
