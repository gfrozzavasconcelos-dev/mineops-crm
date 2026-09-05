import type { QueryClient } from "@tanstack/react-query";

// ---------------------------------------------------------------------------
// FONTE ÚNICA de invalidação de cache do CRM.
//
// Regra do projeto: nenhuma tela monta a própria lista de `invalidateQueries`
// à mão. Toda mutation declara QUAIS TABELAS escreveu e chama a(s) função(ões)
// de entidade correspondente(s) daqui.
//
// Por que isso é uma regra e não um estilo (auditoria de 2026-09-04): as listas
// manuais espalhadas pelas telas divergiram sistematicamente. Dois caminhos
// para a MESMA escrita invalidavam conjuntos diferentes — concluir uma tarefa
// em /tarefas atualizava os cards de métrica, concluir a MESMA tarefa na
// central de Atividades não; renomear uma empresa nunca invalidava
// `["empresas-min"]`, que alimenta praticamente todo dropdown/rótulo de
// empresa do sistema. Enquanto o `staleTime` era 0 isso ficava mascarado
// (qualquer remontagem rebuscava tudo); com `staleTime: 30_000` no
// QueryClient (src/router.tsx) a invalidação explícita virou obrigatória.
//
// Como manter: ao criar uma `useQuery` nova, adicione a chave dela à função da
// entidade que ela lê. Os testes em cacheKeys.test.ts travam cada conjunto.
//
// O que estas funções deliberadamente NÃO fazem — over-invalidation também é
// bug (custa uma varredura de tabela inteira por clique):
//   - `invalidarCacheContatos` não invalida as listas de tarefas/negócios que
//     apenas EMBUTEM nome/linkedin do contato. Renomear um contato deixa o
//     nome embutido velho por no máximo o staleTime da tela; refazer a
//     listagem inteira de /tarefas a cada edição de contato seria caro e
//     desproporcional.
//   - Nenhuma delas invalida por prefixo genérico (`["dashboard"]`,
//     `["atividades"]`, `["importar"]`) — sempre a chave exata do leitor que
//     depende da tabela escrita.
// ---------------------------------------------------------------------------

/**
 * Chave ÚNICA da agregação server-side do Dashboard (`dashboard_kpis_agregados`,
 * migration 20260826100000_dashboard_agregacao_server_side.sql,
 * queryKey ["dashboard","agregados"] em src/routes/index.tsx) — alimenta os
 * KpiCards Contatos, Empresas, Oportunidades e Negócios com um `count(*)`
 * LIVE (não materializado). Toda mutation que altera qualquer uma dessas
 * quatro entidades precisa chamar esta função — as chaves antigas por
 * entidade (["dashboard","empresas"/"tarefas"/"oportunidades"/"negocios"])
 * são ANTERIORES a essa migration e nunca cobriram a agregada sozinhas
 * (achado da auditoria de 2026-09-03: excluir contatos de uma empresa não
 * reduzia o card "Contatos" do Dashboard por essa exata lacuna). Chamada por
 * cada `invalidarCache*` abaixo; nunca precisa ser chamada à mão numa tela.
 */
export function invalidarDashboardAgregados(qc: QueryClient): void {
  qc.invalidateQueries({ queryKey: ["dashboard", "agregados"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `contatos` (ou grava
 * `historico_transicoes_status`, que é derivado delas).
 *
 * Usado por edição inline/cadastro (`contatos/index.tsx`), página de detalhe,
 * kanban de /leads, central de Atividades, importação geral (`importar.tsx`) e
 * importação por empresa. Chamar uma única vez ao final da operação (nunca por
 * linha importada).
 */
export function invalidarCacheContatos(
  qc: QueryClient,
  opcoes?: {
    /**
     * Id de um contato que acabou de ser EXCLUÍDO. Quando informado, a página
     * de detalhe DESSE contato é a única que não é invalidada.
     *
     * Por quê (regressão real do erro 406, `useExcluirContato.test.ts`):
     * ["contato", id] é consultado com `.single()`. Se a exclusão invalidar
     * essa chave enquanto a página de detalhe ainda está montada — ela está,
     * até o `navigate` de saída terminar —, o observer refaz o fetch de um
     * registro que acabou de deixar de existir e o Supabase responde 406. As
     * páginas de detalhe dos DEMAIS contatos continuam sendo invalidadas
     * normalmente (uma exclusão muda contadores que elas exibem).
     */
    contatoExcluidoId?: string;
  },
): void {
  // Listagem principal e suas variações (prefixo cobre "total"/"page"/"compacto").
  qc.invalidateQueries({ queryKey: ["contatos"] });
  qc.invalidateQueries({ queryKey: ["contatos-dedicado"] });
  qc.invalidateQueries({ queryKey: ["contatos-sem-empresa-count"] });
  // Página de detalhe do contato e a lista de contatos da página da empresa.
  // Achado da auditoria de 2026-09-04: nenhuma das duas estava aqui — editar um
  // contato pela LISTA (contatos/index.tsx) deixava /contatos/$id e a aba
  // "Contatos" de /empresas/$id mostrando o valor antigo. O prefixo ["contato"]
  // também cobre ["contato",id,"historico-transicoes"].
  const excluido = opcoes?.contatoExcluidoId;
  qc.invalidateQueries({
    queryKey: ["contato"],
    ...(excluido ? { predicate: (q) => q.queryKey[1] !== excluido } : {}),
  });
  qc.invalidateQueries({ queryKey: ["contatos-por-empresa"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "contatos"] });
  // Chave PRÓPRIA do Dashboard desde a agregação server-side (2026-08-26) —
  // ["dashboard","contatos"] (acima) é de empresas/index.tsx; esta é a de
  // src/routes/index.tsx (id+status, usada por Convites enviados/Perdidos
  // após agendamento). Ambas precisam invalidar juntas: as duas leem
  // `contatos` e ficariam desatualizadas do mesmo jeito sem isso.
  qc.invalidateQueries({ queryKey: ["dashboard", "contatos-status"] });
  // Achado da auditoria de performance (2026-09-03): ["dashboard","historico"]
  // (src/routes/index.tsx — lê historico_transicoes_status inteiro para
  // "Convites enviados"/"Perdidos após agendamento"/sequências) NUNCA estava
  // aqui. Até então a lacuna ficava mascarada porque essa query não tinha
  // `staleTime`: toda remontagem do Dashboard rebuscava tudo, então o número
  // "se corrigia sozinho" ao navegar. Ao ganhar `staleTime` (mesma auditoria,
  // para parar de rebaixar 4.298 contatos + 1.457 transições a cada visita), a
  // invalidação explícita passou a ser OBRIGATÓRIA.
  // Chave ÚNICA do histórico de transições desde 2026-09-05 — as antigas
  // ["dashboard","historico"], ["historico-etapa-historico"] e
  // ["indicadores-historico"] eram a MESMA varredura completa da tabela sob 3
  // chaves; consolidadas em src/hooks/useHistoricoTransicoes.ts.
  qc.invalidateQueries({ queryKey: ["historico-transicoes"] });
  invalidarDashboardAgregados(qc);
  qc.invalidateQueries({ queryKey: ["atividades", "contatos"] });
  // Fila "Verificações sem aceite" (components/atividades/VerificacoesSemAceiteSection.tsx)
  // — lê contatos.verificacoes_convite/status. Achado de 2026-09-04: só a
  // própria seção invalidava esta chave; mudar o status do MESMO contato em
  // qualquer outra tela deixava ele na fila indevidamente.
  qc.invalidateQueries({ queryKey: ["atividades", "verificacoes-sem-aceite"] });
  qc.invalidateQueries({ queryKey: ["alta-prioridade", "contatos"] });
  qc.invalidateQueries({ queryKey: ["contatos-min-nome"] });
  // Achado da auditoria de 2026-08-13: faltava aqui — editar/importar contato
  // (status, prioridade, etc.) muda o que "Indicadores Comerciais" mede, mas
  // a tela ficava com número desatualizado até o staleTime (30s) expirar
  // sozinho. "indicadores-historico" também entra: toda troca de status
  // grava historico_transicoes_status (atualizarContatoComTransicaoStatus),
  // do qual funil/tempo-por-etapa/"Evolução comercial" dependem.
  qc.invalidateQueries({ queryKey: ["indicadores-contatos"] });

  // /convites-enviados, /prospeccao-convites, /prospeccao-aceites,
  // /estagio-funil (HistoricoEtapaView) e /perdidos — mesmas tabelas, chaves
  // próprias.
  qc.invalidateQueries({ queryKey: ["historico-etapa-contatos"] });
  qc.invalidateQueries({ queryKey: ["perdidos"] });
  qc.invalidateQueries({ queryKey: ["perdidos-data-perda"] });
  // "Próximo contato sugerido" (contatos/index.tsx, view "Atividades de hoje")
  // lê contatos não abordados por empresa — chave com prefixo próprio.
  qc.invalidateQueries({ queryKey: ["contatos-nao-abordados-por-empresa"] });
  // Kanban de /leads (2026-08-28) — lê `contatos`/`historico_transicoes_status`
  // sob chave própria (resumo, atenção necessária, colunas paginadas, extras
  // de card). Precisa invalidar nos dois sentidos: uma edição feita em
  // /contatos precisa refletir em /leads, e um drag-and-drop em /leads
  // precisa refletir em /contatos, Dashboard etc.
  // Sub-chaves EXATAS, nunca o prefixo ["leads"]: o kanban tem um "extra" de
  // card que lê a tabela `interacoes` (["leads","extras","interacoes"]) e que
  // não muda quando um contato muda — invalidar o prefixo inteiro o refazia à
  // toa a cada edição (achado do próprio teste de contrato desta auditoria).
  qc.invalidateQueries({ queryKey: ["leads", "resumo"] });
  qc.invalidateQueries({ queryKey: ["leads", "contagem-agregada"] });
  qc.invalidateQueries({ queryKey: ["leads", "coluna"] });
  qc.invalidateQueries({ queryKey: ["leads", "extras", "historico"] });
  // Achado da guarda mecânica de cobertura (cacheKeys-cobertura.test.ts): a
  // página "Modelo comercial" lê historico_transicoes_status sob chave própria
  // e não estava em nenhum invalidador — nem a auditoria manual de 2026-09-04
  // tinha visto. É exatamente o tipo de lacuna que a guarda existe para pegar.
  qc.invalidateQueries({ queryKey: ["modelo-comercial", "historico-status-pagina"] });
  // Telas de dedupe e de importação leem a tabela `contatos` inteira sob chave
  // própria. As duas costumam estar desmontadas quando a edição acontece —
  // invalidar uma query inativa não dispara requisição nenhuma, só garante
  // dado fresco na próxima montagem.
  qc.invalidateQueries({ queryKey: ["duplicados", "contatos"] });
  qc.invalidateQueries({ queryKey: ["duplicados", "vinculos"] });
  qc.invalidateQueries({ queryKey: ["importar", "contatos"] });
  // Conjunto largo, só usado por exportar/copiar em /importar (enabled:false).
  qc.invalidateQueries({ queryKey: ["importar", "contatos-export"] });
  // Seletores de contato (combobox, prefill de interação, diálogos de tarefa e
  // de negócio) e a lista de contatos de referência de /oportunidades — todos
  // só existem enquanto um diálogo está aberto, então o custo aqui é zero na
  // prática, e sem eles um contato recém-criado não aparece no seletor.
  qc.invalidateQueries({ queryKey: ["contato-combobox-atual"] });
  qc.invalidateQueries({ queryKey: ["contato-combobox-busca"] });
  qc.invalidateQueries({ queryKey: ["contato-prefill-interacao"] });
  qc.invalidateQueries({ queryKey: ["tarefa-dialog-contatos-empresa"] });
  qc.invalidateQueries({ queryKey: ["negocio-dialog-contatos-empresa"] });
  qc.invalidateQueries({ queryKey: ["oportunidades-contatos-ref"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `empresas`.
 *
 * Achado central da auditoria de 2026-09-04: `["empresas-min"]` — que alimenta
 * o índice id->nome usado por /oportunidades, /indicadores-comerciais,
 * /estagio-funil, /duplicados e a central de Atividades — NUNCA era invalidada
 * por ninguém (`grep` confirmou: a chave só aparecia no próprio
 * useEmpresasMin.ts). Renomear ou excluir uma empresa deixava o nome antigo em
 * todos esses lugares até o cache ser coletado.
 */
export function invalidarCacheEmpresas(qc: QueryClient): void {
  // Prefixo cobre ["empresas","total",…] e ["empresas","page",…].
  qc.invalidateQueries({ queryKey: ["empresas"] });
  qc.invalidateQueries({ queryKey: ["empresas-min"] });
  qc.invalidateQueries({ queryKey: ["empresas-ids"] });
  qc.invalidateQueries({ queryKey: ["empresas-total-count"] });
  // Prefixo ["empresa"] cobre ["empresa", id] (página de detalhe).
  qc.invalidateQueries({ queryKey: ["empresa"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "empresas"] });
  invalidarDashboardAgregados(qc);
  qc.invalidateQueries({ queryKey: ["alta-prioridade", "empresas"] });
  qc.invalidateQueries({ queryKey: ["duplicados", "empresas-revisao"] });
  qc.invalidateQueries({ queryKey: ["duplicados-empresas", "vinculos"] });
  qc.invalidateQueries({ queryKey: ["importar", "empresas"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `tarefas`, `tarefa_contatos`
 * ou `historico_transicoes_tarefa`.
 *
 * Achados de 2026-09-04: (a) concluir/reagendar uma tarefa pela central de
 * Atividades não invalidava `["tarefas-metricas"]` nem `["tarefa",id]`,
 * enquanto a MESMA escrita feita em /tarefas invalidava — dois caminhos, dois
 * resultados; (b) salvar uma tarefa reescreve `tarefa_contatos`, mas
 * `["atividades","tarefa-contatos"]` (staleTime de 2min) nunca era invalidada,
 * então a central mostrava o vínculo antigo; (c) nenhuma mutation de tarefa
 * invalidava `["alta-prioridade","tarefas"]` — concluir uma tarefa de
 * prioridade Alta não a removia do painel.
 */
export function invalidarCacheTarefas(qc: QueryClient): void {
  // Prefixo cobre ["tarefas","total",…] e ["tarefas","page",…].
  qc.invalidateQueries({ queryKey: ["tarefas"] });
  // Prefixo ["tarefa"] cobre ["tarefa", id] (página de detalhe).
  qc.invalidateQueries({ queryKey: ["tarefa"] });
  qc.invalidateQueries({ queryKey: ["tarefas-metricas"] });
  qc.invalidateQueries({ queryKey: ["tarefas-por-contato"] });
  qc.invalidateQueries({ queryKey: ["atividades", "tarefas"] });
  qc.invalidateQueries({ queryKey: ["atividades", "tarefa-contatos"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "tarefas"] });
  invalidarDashboardAgregados(qc);
  qc.invalidateQueries({ queryKey: ["alta-prioridade", "tarefas"] });
  qc.invalidateQueries({ queryKey: ["duplicados", "vinculos"] });
  qc.invalidateQueries({ queryKey: ["importar", "tarefas"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `negocios`,
 * `negocios_contatos` ou `historico_transicoes_negocio`.
 *
 * Achados de 2026-09-04: `["negocios-min"]` (indicador "Negócios/Propostas"
 * por empresa em /empresas) e `["indicadores-negocios"]` (Performance
 * Comercial) nunca eram invalidadas por nenhum caminho; e a atualização de
 * próxima ação feita pela central de Atividades não invalidava
 * `["negocios-stats"]`, `["negocios-total-count"]` nem `["negocio",id]`,
 * enquanto a mesma escrita feita em /negocios invalidava.
 */
export function invalidarCacheNegocios(qc: QueryClient): void {
  // Prefixo cobre ["negocios","total",…] e ["negocios","page",…].
  qc.invalidateQueries({ queryKey: ["negocios"] });
  // Prefixo ["negocio"] cobre ["negocio", id] (página de detalhe).
  qc.invalidateQueries({ queryKey: ["negocio"] });
  qc.invalidateQueries({ queryKey: ["negocios-min"] });
  qc.invalidateQueries({ queryKey: ["negocios-stats"] });
  qc.invalidateQueries({ queryKey: ["negocios-total-count"] });
  qc.invalidateQueries({ queryKey: ["negocios-por-empresa"] });
  // Vínculo negócio<->contato: a chave é a mesma para a página de detalhe e
  // para a listagem (ver QUERY_KEY_NEGOCIO_CONTATOS em negocioContatos.ts).
  qc.invalidateQueries({ queryKey: ["negocio-contatos"] });
  qc.invalidateQueries({ queryKey: ["negocios-por-contato-detalhe"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "negocios"] });
  invalidarDashboardAgregados(qc);
  qc.invalidateQueries({ queryKey: ["atividades", "negocios"] });
  qc.invalidateQueries({ queryKey: ["indicadores-negocios"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `oportunidades` ou
 * `historico_transicoes_oportunidade`.
 *
 * Achado de 2026-09-04: `["indicadores-oportunidades"]` nunca era invalidada
 * por nenhum caminho, e a atualização de próxima ação pela central de
 * Atividades não invalidava `["oportunidades-por-empresa"]` (que /oportunidades
 * invalidava).
 */
export function invalidarCacheOportunidades(qc: QueryClient): void {
  qc.invalidateQueries({ queryKey: ["oportunidades"] });
  qc.invalidateQueries({ queryKey: ["oportunidades-por-empresa"] });
  qc.invalidateQueries({ queryKey: ["dashboard", "oportunidades"] });
  invalidarDashboardAgregados(qc);
  qc.invalidateQueries({ queryKey: ["atividades", "oportunidades"] });
  qc.invalidateQueries({ queryKey: ["indicadores-oportunidades"] });
  qc.invalidateQueries({ queryKey: ["importar", "oportunidades"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `interacoes`.
 *
 * Vale também para as RPCs que gravam interação como efeito (execução de
 * cadência): `crm_reagendar_followup_contato` e
 * `crm_registrar_verificacao_aceite_contato` — achado de 2026-09-04: as duas
 * invalidavam só o lado `contatos`, deixando a aba de disciplina operacional
 * de Indicadores Comerciais (`["indicadores-execucoes-cadencia"]`, que lê
 * exatamente essas linhas de `interacoes`) sem contar a execução recém-criada.
 */
export function invalidarCacheInteracoes(qc: QueryClient): void {
  // Prefixo cobre ["interacoes","total",…] e ["interacoes","page",…].
  qc.invalidateQueries({ queryKey: ["interacoes"] });
  qc.invalidateQueries({ queryKey: ["interacoes-total-count"] });
  qc.invalidateQueries({ queryKey: ["interacoes-por-contato"] });
  qc.invalidateQueries({ queryKey: ["indicadores-execucoes-cadencia"] });
  qc.invalidateQueries({ queryKey: ["leads", "extras", "interacoes"] });
  qc.invalidateQueries({ queryKey: ["modelo-comercial", "interacoes-pagina"] });
  qc.invalidateQueries({ queryKey: ["duplicados", "vinculos"] });
  qc.invalidateQueries({ queryKey: ["importar", "interacoes"] });
}

/**
 * Toda mutation que cria/altera/exclui linhas de `responsaveis`.
 *
 * Achado de 2026-09-04: /configuracoes invalidava só `["responsaveis"]` e
 * `["responsaveis-admin"]`, nunca `["importar","responsaveis"]` — e é essa
 * última que a importação usa para resolver o responsável pelo primeiro nome,
 * então um responsável recém-criado não era encontrado até o cache expirar.
 */
export function invalidarCacheResponsaveis(qc: QueryClient): void {
  // UMA chave só desde a consolidação de 2026-09-05: o prefixo ["responsaveis"]
  // cobre o shape estreito (useResponsaveis) E o completo
  // (["responsaveis","completo"], useResponsaveisCompletos). As chaves
  // ["responsaveis-admin"] e ["importar","responsaveis"] deixaram de existir —
  // eram o MESMO dado sob nomes diferentes.
  qc.invalidateQueries({ queryKey: ["responsaveis"] });
}
