# Importação e exportação — MineOps CRM

> Referenciado por `CLAUDE.md`. Cobre `src/routes/importar.tsx`,
> `scripts/import-contatos.ts` e o "Copiar página atual" de `/contatos`.

## [ATUAL] Criação automática de empresas na importação geral de contatos (2026-07-19)

Corrigido nesta tarefa: uma empresa informada no CSV que ainda não existe no
CRM **não invalida mais o contato** (antes aparecia como "Empresa não
encontrada" e a linha inteira era descartada). Fonte única de resolução:
`resolverEmpresasDaImportacao` (`src/lib/crm/dedupe.ts`, reutiliza
`identidadeEmpresa.ts`) — classifica cada nome distinto do CSV como:

- **existing**: nome já cadastrado (chave estrita — `lower(trim(nome))`,
  mesma regra do índice único `empresas_nome_normalizado_uniq` já existente
  no banco — ou chave "solta" batendo com EXATAMENTE uma empresa: variação
  de caixa/acento/espaço duplicado/sufixo jurídico comum, nunca por
  semelhança aproximada).
- **new**: nenhuma correspondência segura — será criada automaticamente na
  confirmação. Várias linhas do mesmo arquivo com o mesmo nome (qualquer
  grafia equivalente) resolvem para UMA única empresa nova.
- **ambiguous**: a chave solta bate com 2+ empresas cadastradas — nunca
  escolhe uma sozinha, exige revisão manual.
- **invalid**: nome sem conteúdo útil (só pontuação/símbolos) — não é o caso
  de uma empresa ausente, que nunca é inválida.

Ordem de gravação na confirmação (`confirmarImportarContatos`,
`src/routes/importar.tsx`): revalida empresas contra o estado fresco do
banco (evita corrida com outra sessão) → cria só as que continuam novas em
lote (`inserirEmLotes` com `retornarLinhas: true`) → mapeia
`chave -> empresa_id` → atribui aos contatos → só então cria os contatos →
invalidação de cache consolidada → relatório. Concorrência: se o insert de
uma empresa falhar (índice único de `nome_normalizado` — outra sessão criou
a mesma empresa entre a revalidação e o insert), reconsulta uma última vez e
reaproveita, em vez de duplicar ou falhar a importação inteira. Falha real
de uma empresa nunca cria contatos dependentes dela (ficam marcados,
nunca vinculados à empresa errada).

**Preservado sem alteração**: a importação de contatos pela página da
empresa (`ImportarContatosEmpresaDialog.tsx`, `empresaFixa`) nunca cria
empresa nova — a empresa da página sempre prevalece, a coluna "Empresa" do
CSV só gera aviso quando diverge.

## [ATUAL] Fit comercial nunca é critério de exclusão automática (2026-08-12)

REGRA PERMANENTE: `/importar` (contatos) nunca descarta automaticamente um
contato novo e tecnicamente válido por cargo, área, senioridade, prioridade
ou aderência comercial (SIMUL8 ou qualquer serviço da EC Projetos). A única
coisa que impede um contato de ser criado é: duplicata real (dedupe.ts,
inalterada por esta regra), duplicata dentro do próprio CSV, linha
tecnicamente inválida (nome vazio, empresa ambígua/inválida) ou conflito
estrutural (mesmo LinkedIn em outra empresa).

Diagnóstico desta tarefa: o código de `prepararLinhaContatoCSV`
(`src/lib/crm/prepararContatoImportacao.ts`) e `analisarContatosParaImportar`
(`src/lib/crm/dedupe.ts`) **já não tinha** nenhum bloqueio por fit — a régua
`DESCARTAR` de `classify.ts` (RH, Financeiro, Jurídico, Marketing, ESG,
estágio, administrativo…) nunca foi chamada por esse caminho; o único
consumidor era `triagemProspeccao.ts`, fundação abandonada de um plano de
fusão de extensões revertido em 2026-08-03 (ver `extensao-linkedin.md`),
sem nenhuma ligação com `/importar` — módulo removido na auditoria técnica
de 2026-09-10, justamente por nunca ter tido consumidor de aplicação. O que faltava era a FUNCIONALIDADE
pedida: enviar contatos de baixo fit para uma seção de revisão humana
explícita em vez de tratá-los identicamente aos demais "novo", sem nenhuma
sinalização.

Implementação: `classificarContato` (`classify.ts`, régua já existente,
nunca duplicada) alimenta `precisaRevisaoComercial`
(`src/lib/crm/explicarClassificacaoCargo.ts`) — SÓ um sinal, nunca um filtro.
`src/lib/crm/revisaoImportacao.ts` (domínio puro, testado) separa os "novo"
da deduplicação em `normais` (vão automaticamente) e `revisao` (aparecem na
seção "Revisar antes de importar" do preview, marcados por padrão; o usuário
desmarca manualmente quem não quiser importar — decisão sempre humana).
`routes/importar.tsx` só consome esse domínio e cuida de apresentação/
seleção (`Set<number>` de linhas desmarcadas, nunca persistido). Duplicatas/
existentes ganharam detalhe individual (Nome/Cargo/Empresa/critério do
match) no preview, para auditoria — sem alterar a régua de dedupe em si.

## Importação

- Usar os cabeçalhos que o importador vigente reconhece — não presumir nome
  de coluna sem confirmar no código (`resolveHeader`/`COL_CANDIDATES` em
  `scripts/import-contatos.ts`; `resolverCabecalhosMinimo` em
  `src/lib/crm/importMinimo.ts` para a importação mínima --minimo).
- Nunca inventar status ou prioridade quando o valor de origem não é
  claramente mapeável — ver caso real documentado nos relatórios de
  `imports/notion/logs/` (mapeamento de "Contacted" bloqueado por falta de
  evidência).
- Nunca fazer fallback silencioso para um valor "seguro" sem sinalizar — se
  o importador não tem mecanismo de bloqueio nativo, documentar a decisão no
  relatório da tarefa, não só confiar no comportamento padrão do código.
- Deduplicar conforme a implementação e a régua já aprovada para o fluxo em
  questão — hoje existem **duas réguas distintas e intencionais**, não
  unificar sem necessidade:
  - `scripts/import-contatos.ts` (fluxo completo): LinkedIn > Nome+Empresa.
  - `src/lib/crm/importMinimo.ts` (`--minimo`, nome/cargo/empresa/e-mail/
    telefone apenas): E-mail > Telefone > Nome+Empresa.
  - `src/lib/crm/dedupe.ts` (tela `/importar`): LinkedIn > E-mail >
    Nome+Empresa.
- Sempre revisar o resumo (dry-run) antes de confirmar uma importação real.
- Arquivos reais (CSV/XLSX de origem, logs de dry-run) nunca entram no Git —
  `imports/notion/*.csv`, `imports/notion/logs/`, `*.csv` já estão no
  `.gitignore`.

## Exportação de contatos

**Regra permanente** (declarada nesta reorganização):

Excluir **somente**:

- Status
- Prioridade

Manter os demais campos disponíveis e seguros, quando existentes: Nome,
Empresa, Cargo, Área, Senioridade, LinkedIn, E-mail, Telefone, Canal, Canais
de conversa, Fonte, Observações.

Nunca exportar: IDs internos, UUIDs, `contato_id`, `empresa_id`,
`responsavel_id`, tokens, metadados técnicos.

Formato: UTF-8 com BOM (`downloadCSV` em `src/lib/crm/csv.ts` já grava o BOM
`﻿`), delimitador compatível com o importador (hoje: vírgula — ver
`docs/claude/importacao-exportacao.md`/parser em `csv.ts`), escape correto
de aspas/vírgulas/quebras de linha (`toCSV`), nunca commitar o arquivo real
gerado.

### [RESOLVIDO] Discrepância com o código atual (corrigida na auditoria global)

O `CLAUDE.md` antigo definia o formato padrão de cópia/exportação como
`Empresa | Nome | Cargo | LinkedIn | Status | Prioridade` — **incluindo**
Status e Prioridade, contradizendo a regra permanente acima. As duas
implementações que ainda seguiam o formato antigo foram corrigidas:

- `src/routes/contatos/index.tsx` (`copyList`, "Copiar página atual") — agora
  usa `"Empresa | Nome | Cargo | LinkedIn"`, sem Status/Prioridade.
- `src/routes/importar.tsx` (`exportContatos`) — não inclui mais
  `Status`/`Prioridade` no objeto exportado.

Confirmado por leitura direta do código atual (não só grep/documentação).
`exportEmpresas` no mesmo arquivo **não é afetado** — a regra é específica de
Contatos, sem menção equivalente para Empresas.

## Importação mínima (--minimo)

Fluxo dedicado para importar só nome/cargo/empresa/e-mail/telefone, sem
tocar status/área/prioridade/observações — ver
`src/lib/crm/importMinimo.ts` + `src/lib/crm/importMinimo.test.ts`. Contatos
já existentes só recebem `PATCH` dos campos vazios, nunca sobrescreve dado
já preenchido. Comando: `npm run import:contatos -- <csv...> --minimo
[--dry-run]`.
