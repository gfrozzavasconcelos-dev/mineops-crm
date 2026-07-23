# Mapa do código — MineOps CRM

> Referenciado por `CLAUDE.md`. Levantamento rápido, não é uma auditoria
> completa — caminhos confirmados por inspeção direta nesta reorganização.
> Itens não confirmados aparecem como "não mapeado ainda".

## Empresas

- lista: `src/routes/empresas/index.tsx`
- detalhe: `src/routes/empresas/$id.tsx`
- formulário: `src/routes/empresas/EmpresaDialog.tsx`
- componentes diretos: `src/components/empresas/ProximaAcaoDialog.tsx`
- regras de negócio: `src/lib/crm/situacao.ts` (situação/conversa ativa),
  `src/lib/crm/negocios.ts` (situação de negócios por empresa)
- testes: não há teste de rota; lógica cobrida via
  `src/lib/crm/situacao.test.ts`, `src/lib/crm/negocios.test.ts`,
  `src/lib/crm/dashboard-empresas-parity.test.ts`

## Contatos

- lista: `src/routes/contatos/index.tsx`
- detalhe: `src/routes/contatos/$id.tsx`
- formulário: `src/routes/contatos/ContatoDialog.tsx`
- componentes diretos: `src/components/contatos/ContatoNomeLinkedin.tsx`,
  `src/components/contatos/ContatosDedicatedView.tsx`
- helpers/regras: `src/lib/crm/situacao.ts`, `src/lib/crm/classify.ts`,
  `src/lib/crm/areaClassifier.ts`, `src/lib/crm/dedupe.ts`,
  `src/lib/crm/importMinimo.ts`
- testes: `src/lib/crm/situacao.test.ts`, `classify.test.ts`,
  `areaClassifier.test.ts`, `importMinimo.test.ts` (não há teste de rota)

## Atividades e Tarefas

- rota/hook principal: `src/routes/atividades.tsx`,
  `src/routes/atividades-hoje.tsx`, `src/routes/atividades-atrasadas.tsx`,
  `src/routes/tarefas.tsx`, `src/routes/tarefas/$id.tsx`
- componentes diretos: `src/components/atividades/AtividadesJanelaFixaView.tsx`,
  `src/components/atividades/atividadesHelpers.tsx`,
  `src/components/tarefas/TaskLink.tsx`
- regras: `src/lib/crm/atividades.ts`
- testes: `src/lib/crm/atividades.test.ts`, `src/lib/crm/rootShell.test.ts`
  (não há teste de rota dedicado)

## Oportunidades e Negócios

- rotas: `src/routes/oportunidades.tsx`, `src/routes/negocios/index.tsx`,
  `src/routes/negocios/$id.tsx`, `src/routes/negocios/NegocioDialog.tsx`
- regras: `src/lib/crm/oportunidades.ts`, `src/lib/crm/negocios.ts`
- testes: `src/lib/crm/oportunidades.test.ts`, `src/lib/crm/negocios.test.ts`

## Importação e exportação

- tela: `src/routes/importar.tsx`
- importador (script, fluxo completo + `--minimo`):
  `scripts/import-contatos.ts`
- classificação/dedup da importação mínima: `src/lib/crm/importMinimo.ts`
- parser/serializer CSV: `src/lib/crm/csv.ts`
- deduplicação (tela `/importar`): `src/lib/crm/dedupe.ts`
- conversão pontual de CSV externo (Notion, `;` → `,`):
  `scripts/convert-notion-contatos-csv.ts`
- testes: `src/lib/crm/importMinimo.test.ts`, `src/lib/crm/csv.test.ts`,
  `src/lib/crm/dedupe.test.ts`, `src/lib/crm/prepararContatoImportacao.test.ts`

## Extensão (LinkedIn)

- única extensão ativa: `LinkedIn Profile Extension/content.js` (content
  script), `LinkedIn Profile Extension/background.js` (service worker),
  `LinkedIn Profile Extension/linkedin-utils.js` (constantes/régua
  compartilhadas, sincronizadas de `src/lib/crm/situacao.ts`/`constants.ts`/
  `areaClassifier.ts` via `npm run sync:extension-status`/`sync:extension-area`
  — ver `scripts/statusSync.ts`/`scripts/areaSync.ts`)
- testes: `LinkedIn Profile Extension/*.test.mjs` (rodar via
  `npm run test:linkedin-extension`)
- `chrome-extension/` (conector individual anterior) e
  `chrome-extension-extrator/` (extrator multiempresa) foram **removidos
  definitivamente** desta tarefa em diante — descontinuados, sem
  substituição do extrator multiempresa (funcionalidade não recriada na
  extensão atual).

## Supabase

- client: `src/integrations/supabase/client.ts`,
  `src/integrations/supabase/client.server.ts`
- auth: `src/integrations/supabase/auth-middleware.ts`,
  `src/integrations/supabase/auth-attacher.ts`
- migrations: `supabase/migrations/`
- tipos: `src/integrations/supabase/types.ts`
