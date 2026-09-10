# Pacote de decisão — propostas de banco

> **Nada aqui foi criado ou aplicado.** Este documento existe para a decisão ser
> tomada de uma vez, comparando as seis propostas lado a lado, em vez de uma por
> vez sem enxergar as dependências.
>
> Detalhe técnico completo: `PROPOSTAS_BANCO.md`, `ESPEC_F_IDEMPOTENCIA.md`,
> `ESPEC_A_AREAS.md`, e o contrato de D em `docs/claude/auditoria-14-blocos.md`.

## Resumo executivo

| #     | Proposta                     | Resolve                                 | Risco de NÃO fazer                                      | Esforço  | Depende de |
| ----- | ---------------------------- | --------------------------------------- | ------------------------------------------------------- | -------- | ---------- |
| **F** | Idempotência de `interacoes` | duplicata de interação entre abas/retry | **alto e crescente** — bloqueia a escrita pela extensão | Baixo    | —          |
| **A** | `areas text[]` + GIN         | filtro global por área adicional        | **alto** — contato multi-área some do filtro hoje       | Médio    | —          |
| **D** | Decisões "não duplicado"     | revisão de duplicados recomeçar do zero | médio — a tela é inutilizável em sessões longas         | Baixo    | —          |
| **C** | Aliases de empresa           | alias exige editar código               | médio — vínculo manual repetido                         | Baixo    | —          |
| **B** | Segmentos globais (RPC)      | indicador derivado de `interacoes`      | baixo **hoje** (base vazia)                             | Médio    | F          |
| **E** | Merge transacional           | mesclagem de duplicados não existe      | baixo hoje, alto depois                                 | **Alto** | D          |

## Detalhe por proposta

### F — Idempotência transacional de `interacoes`

- **Problema.** Não há unique constraint. A idempotência é 100% aplicação e não
  fecha a corrida entre abas: `SELECT` e `INSERT` são duas idas ao banco.
- **Benefício.** Fecha a janela e **desbloqueia a gravação pela extensão**.
- **Risco de não fazer.** A extensão fica bloqueada indefinidamente; quando a
  adoção crescer, duplicatas aparecem no lugar onde ninguém olha.
- **Schema.** Coluna gerada `dia_operacional date` (`at time zone
'America/Sao_Paulo'` literal — `data::date` é proibida, não é `IMMUTABLE`) +
  índice único parcial `(contato_id, tipo, dia_operacional)`.
- **RLS.** Não muda. Índice é global e independe de policy.
- **Compatibilidade.** Tabela vazia hoje — migration instantânea, sem limpeza.
- **Rollout.** Código com flag → migration → flag `true` → só então liberar a
  extensão.
- **Rollback.** `drop index` + `drop column`; nenhum dado perdido (coluna
  derivada).
- **Testes.** Chave da aplicação idêntica à do índice; virada de dia (23:30 e
  00:30 de Brasília); **teste de corrida real** — hoje inexistente.
- **Esforço.** Baixo.

### A — `contatos.areas text[]` + GIN

- **Problema.** `area` é singular; o classificador enxerga várias.
- **Benefício.** Filtro global por área, com paginação server-side intacta.
- **Risco de não fazer.** "Gerente de Planejamento e Projetos" continua sumindo
  do filtro de Projetos. A UI já avisa (commit `9ff5116`), mas avisar não
  resolve.
- **Schema.** `areas text[]` + `areas_manuais text[]`, ambos `not null default
'{}'`, + índice GIN. `area` preservada como principal.
- **RLS.** Não muda.
- **Compatibilidade.** Backfill copia `area` para `areas`. **Não** roda o
  classificador e **não** preenche `areas_manuais` — preencher inventaria origem.
- **Rollback.** `drop index` + `drop column`; `area` nunca foi tocada.
- **Testes.** `areas_manuais` vazio em 100% após o backfill; filtro devolve o
  multi-área; `area === areas[1]` após qualquer escrita.
- **Esforço.** Médio (toca importação, edição, filtros).

### D — Decisões persistidas de "não são duplicados"

- **Problema.** A decisão vive em memória e some ao recarregar.
- **Benefício.** A higiene da base vira trabalho acumulável.
- **Risco de não fazer.** A tela só serve para sessão única — na prática, a
  limpeza nunca acontece.
- **Schema.** Tabela `duplicados_decisoes` por PAR ordenado (nunca por grupo:
  grupo é derivado e muda), com autor, data, motivo e versão da régua.
- **RLS.** Mesma policy das demais.
- **Compatibilidade.** Tabela nova; nada existente é tocado.
- **Rollback.** `drop table` — perde só as decisões registradas depois.
- **Testes.** Par ordenado impede "A vs B" e "B vs A" duplicados; decisão
  reaparece quando as evidências mudam.
- **Esforço.** Baixo.

### C — Aliases confirmados de empresa

- **Problema.** `ALIASES_EMPRESA_CONFIRMADOS` está **vazio** e mora em código,
  nos dois lados.
- **Benefício.** Confirmar um alias uma vez passa a valer para sempre, sem
  deploy.
- **Risco de não fazer.** Vínculo manual repetido para a mesma empresa.
- **Schema.** Tabela `empresa_aliases (alias_chave, empresa_id, confirmado_por,
confirmado_em)`.
- **RLS.** Mesma policy.
- **Rollback.** `drop table`; volta ao mecanismo em código.
- **Esforço.** Baixo. **Faz par natural com D** (mesma tela, mesma natureza de
  decisão humana persistida).

### B — Segmentos comerciais globais

- **Problema.** Segmento derivado de `interacoes` só é calculável sobre a página.
- **Benefício.** Indicadores de cobertura do modelo (interação canônica vs.
  fallback) no Dashboard.
- **Risco de não fazer.** Baixo **hoje**: a base tem 0 interações, então os
  indicadores seriam 0 e 100%. Cresce junto com F.
- **Forma.** **RPC `SECURITY INVOKER`**, não view — a versão do PostgreSQL não
  foi confirmada, e `security_invoker` em view só existe do 15 em diante; se
  faltar, a view roda como o dono e **contorna a RLS**. A RPC não tem esse modo
  de falha.
- **RLS.** Preservada por construção (`SECURITY INVOKER` é o padrão de funções).
- **Esforço.** Médio.
- **Depende de F** para ter dado que valha a pena agregar.

### E — Merge transacional de contatos

- **Problema.** Mesclar duplicados não existe.
- **Benefício.** Fecha o ciclo de `/duplicados`.
- **Risco de não fazer.** Baixo hoje (ninguém mescla); alto depois que D criar
  uma fila de "são duplicados" sem como executá-la.
- **Forma.** RPC transacional: move `interacoes`, `tarefa_contatos`,
  `negocios_contatos` para o principal, arquiva os demais, registra o que foi
  feito para permitir reversão.
- **Risco.** **Alto** — é a única proposta que apaga/move dado real.
- **Esforço.** Alto.
- **Depende de D.**

## Ordem recomendada — revalidada após a auditoria

**F → A → D → C → B → E** — mantida, com uma observação.

A auditoria confirma a ordem, e reforça F em primeiro por um motivo que não
existia quando ela foi proposta: **a extensão já tem o contrato de escrita
pronto e bloqueado esperando F**. Nenhuma outra proposta destrava um bloco
inteiro.

Uma alternativa defensável: **D e C antes de A**, porque as duas são de esforço
baixo, risco baixo, sem dependência, e desbloqueiam trabalho humano imediato
(higiene de base e vínculo de empresa). A ficaria em terceiro. A ordem original
prioriza o alcance (A afeta filtro, exportação e importação); a alternativa
prioriza entregar valor cedo com risco mínimo.

**Recomendo F primeiro em qualquer cenário.** Entre A e D+C, a escolha é sua.

## O que nenhuma proposta faz

- nenhuma altera RLS;
- nenhuma usa `service_role`;
- nenhuma faz backfill de dado inventado;
- nenhuma view contorna RLS (B virou RPC exatamente por isso).
