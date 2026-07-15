# Estado atual do projeto

> Gerado durante a reorganização da documentação (2026-07-15). Curto e
> factual — não é um changelog. Revalidar sempre que a informação parecer
> desatualizada; nunca presumir sem checar `git status`/`git log` de novo.

## Branch canônica

Branch em uso no momento desta reorganização: `feature/extrator-multiempresa-simul8`
(confirmado via `git branch --show-current`). Não há uma branch "canônica"
fixa documentada além de `main` — cada tarefa relevante deve rodar em sua
própria branch de trabalho, e a sessão deve continuar na branch atual
salvo instrução explícita em contrário.

## Git

`git status --short` limpo antes desta reorganização (só os arquivos novos
de `docs/claude/` e a reescrita de `CLAUDE.md` foram adicionados por esta
tarefa). Commits mais recentes antes desta tarefa: importação mínima de
contatos (`feat`/`test`), documentação e testes do extrator multiempresa
LinkedIn (`chore`/`feat`/`test`).

## Testes conhecidos

Confirmado em 2026-07-15, após conectar o gatilho "Ainda não aceitou" das 3
verificações (ver seção abaixo) — revalidar se algum código em
`src/lib/crm/`, `chrome-extension/` ou `chrome-extension-extrator/` mudar
depois desta data:

- `npm run test:crm` — 460 testes, 460 passando.
- `npm run test:extension` — 238 testes, 238 passando (sem mudança nesta
  tarefa — nenhum arquivo de `chrome-extension/` foi tocado).
- `npm run test:extension-extrator` — não revalidado nesta tarefa (nenhum
  arquivo do pacote foi tocado).
- `npx tsc --noEmit` — sem erros.
- `npm run build` — sucesso.

## Ativação em produção: 3 verificações sem aceite (2026-07-15)

Migration `20260715130000_verificacoes_aceite_convite.sql` **aplicada** no
projeto Supabase ativo (`biwzcyeziuggvnsvyyks`, via Management API) e
`VERIFICACOES_ACEITE_DISPONIVEL` **virada para `true`** em `schemaFlags.ts`
— a funcionalidade completa está em produção. Confirmado por leitura direta
das colunas novas (`verificacoes_convite`/`verificacao_convite_em`, DEFAULT
aplicado a todas as linhas existentes) e por validação manual ponta a ponta
contra o banco real (contato sintético criado e apagado ao final — 1ª/2ª
verificação reagendam e mantêm no fluxo normal, reagendamento simples nunca
incrementa, clique duplo concorrente nunca duplica, 3ª verificação move para
a categoria especial e é excluída de `abordagensRows`/Dashboard). Nenhum
dado real alterado, nenhum RLS alterado, nenhum backfill executado.

## Conclusão: gatilho "Ainda não aceitou" das 3 verificações (2026-07-15)

O pacote de 3 verificações sem aceite está **funcionalmente completo no
código** (histórico desta tarefa antes da ativação acima):

- `src/lib/crm/verificacoesAceite.ts`: `podeRegistrarVerificacaoAceite` +
  `STATUS_ELEGIVEIS_VERIFICACAO_ACEITE` (só "Convite enviado"/"Não aceitou").
- `useAtividadesData.ts`: `registrarVerificacaoAceiteMut` — 1ª/2ª
  verificação reagenda +2 dias e mantém no fluxo normal; 3ª não reagenda e
  move para a categoria especial. Proteção contra concorrência/retry via
  compare-and-swap (`UPDATE ... WHERE verificacoes_convite = <valor lido>`).
  `abordagensRows` agora exclui a categoria especial (nunca conta como
  atraso).
- `AtividadesJanelaFixaView.tsx`: botão "Ainda não aceitou" (ícone `UserX`)
  substitui o reagendar simples SÓ nas linhas Convite enviado/Não aceitou, e
  só quando `VERIFICACOES_ACEITE_DISPONIVEL` for `true`.
- `routes/index.tsx` (Dashboard): mesma exclusão aplicada à consulta
  independente de resumo de atividades — categoria especial nunca conta ali
  também.
- A flag já está `true` (ver seção acima) — as três telas agora usam o
  fluxo completo.

## Pacote de funcionalidades: empresa/contato/atividades/oportunidades (2026-07-15)

Implementado nesta tarefa (ver commits — `git log --oneline` a partir de
`fix: extensao reconhece contatos importados...`):

- **Oportunidades**: `ETAPAS_FUNIL` reordenado (1ª etapa agora
  "Apresentação inicial enviada", antes "Apresentação realizada") — normalizado
  na leitura via `ETAPA_ALIASES`, nenhum dado real alterado, sem migration
  (coluna `etapa` é TEXT livre, sem CHECK/enum).
- **Empresas**: Commodity removida só da listagem (`/empresas`) — campo
  continua no banco/formulário/detalhe. Novo botão "Exportar contatos desta
  empresa" (`empresas/$id.tsx`). Filtros de Área/Status/busca (lógica AND)
  + contador "X de Y" + "Exibir mais" por seção de contato — lógica pura em
  `src/lib/crm/filtrosContatoEmpresa.ts`.
- **Exclusão de contatos**: mutation centralizada
  (`src/hooks/useExcluirContato.ts`) usada no perfil, na listagem e nos
  cards da empresa — nenhuma FK de `contatos(id)` é RESTRICT (confirmado nas
  migrations: `interacoes`/`negocios_contatos` CASCADE,
  `oportunidades`/tarefas SET NULL).
- **Mensagens sugeridas**: seletor manual de idioma
  (Português/Espanhol/Inglês) com proteção contra sobrescrever texto editado
  (confirmação antes de trocar).
- **Observações**: ícone de olho na listagem de contatos e nos cards da
  empresa (`IconeObservacao`), navega até `#observacoes` no perfil do
  contato.
- **"3 verificações sem aceite"**: lógica pura e testada
  (`src/lib/crm/verificacoesAceite.ts`), categoria dedicada
  (`VerificacoesSemAceiteSection.tsx`) e gatilho explícito ("Ainda não
  aceitou", `AtividadesJanelaFixaView.tsx`). Migration e feature flag
  **já ativadas em produção** numa tarefa seguinte — ver "Ativação em
  produção" no topo deste documento.
- **Extensão Chrome**: nenhuma mudança nesta tarefa (já corrigida em sessão
  anterior — ver commits `fix: extensao reconhece contatos...`).

## Correção: reconhecimento de contatos importados/manuais pela extensão (2026-07-15)

**Causa raiz diagnosticada:** `scripts/import-contatos.ts` (fluxo completo de
importação CSV) nunca gravava `contatos.linkedin_normalizado` no INSERT — só
o script de backfill manual (`scripts/backfill-linkedin-normalizado.ts`)
preenchia essa coluna, retroativamente. A extensão Chrome só reconhece um
contato já cadastrado através dessa coluna (nunca de `linkedin`, a URL crua)
— todo contato importado por CSV (ou cadastrado manualmente sem LinkedIn)
ficava invisível para a extensão até alguém rodar o backfill à mão.

**Corrigido:**
- `src/lib/crm/dedupe.ts` ganhou `extrairSlugLinkedin` (mesma regra de
  `chrome-extension/linkedin-utils.js`, mesmo slug) — fonte TS compartilhada.
- `scripts/import-contatos.ts` agora grava `linkedin_normalizado` no INSERT e
  usa o slug (além da URL crua) na deduplicação por LinkedIn.
- `chrome-extension/background.js`: novo fallback de reconhecimento por
  nome+empresa (`FIND_POSSIBLE_DUPLICATE_BY_NOME_EMPRESA` +
  `buscarContatosPorNomeEmpresa`) para contatos já cadastrados SEM LinkedIn —
  nunca confirma automaticamente por nome sozinho, só avisa (painel) e bloqueia
  o cadastro automático (`handleCreateContactPayload`) quando há empresa como
  segundo sinal. Sem sinal de empresa, nunca busca só por nome (evita falso
  positivo entre homônimos).
- `chrome-extension/background.js` (`handleGetContact`): validação cumulativa
  por nome sobre um match por `linkedin_normalizado` — slug não é único no
  banco (colisão real já documentada em
  `supabase/migrations/20260710150000_*.sql`); nome totalmente divergente
  reaproveita a mesma UI de "duplicidade" já existente, em vez de editar o
  contato errado.
- `chrome-extension/content.js`: painel avisa (`state.possibleMatch(es)`)
  quando há candidato plausível na fase "não encontrado", sem nunca decidir
  sozinho.
- Cache revisado: nenhuma consulta de contato é cacheada (só as listas de
  empresas/responsáveis, TTL 90s, não afetadas) — a extensão continua
  consultando o Supabase ao vivo, funciona com o CRM fechado.
- Migration `20260710150000_contatos_linkedin_normalizado.sql` **revisada, não
  aplicada** — ver `docs/claude/supabase-e-migrations.md` (conflito
  `[PENDENTE DE VALIDAÇÃO]` sobre se já está aplicada no banco real continua
  em aberto; este código assume que a coluna já existe, mesma suposição que
  `chrome-extension/background.js` já fazia antes desta tarefa).

## Migrations

15 migrations versionadas em `supabase/migrations/`. Conflito conhecido
sobre se `20260710150000_contatos_linkedin_normalizado.sql` está de fato
aplicada no banco real — ver `docs/claude/supabase-e-migrations.md`
(`[PENDENTE DE VALIDAÇÃO]`). Não presumir nenhum dos dois lados sem
confirmar contra o projeto Supabase ativo.

## Feature flags

Nenhuma confirmada nesta reorganização (não foi feita varredura ampla para
descobrir). Registrar aqui quando uma for identificada com confiança.

## Trabalho em andamento

No momento desta reorganização, o `git status` mostrava apenas os arquivos
desta própria tarefa de documentação. Nenhum outro trabalho em andamento
visível.

## Restrições desta tarefa

- Sem push.
- Sem merge.
- Sem deploy.
- Sem migration aplicada.
- Sem alteração de código funcional do CRM, extensão ou banco.
