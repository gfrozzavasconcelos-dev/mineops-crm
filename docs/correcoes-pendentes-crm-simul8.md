# Correções pendentes — CRM SIMUL8 (EC Projetos)

> Continuação de `docs/correcoes-auditoria-crm-simul8.md`. As correções críticas
> (F-01, F-02, F-05, F-06) já haviam sido corrigidas, validadas e enviadas em
> commit anterior (`f17811a`). Este documento cobre a rodada seguinte: F-04,
> F-07, F-08, F-09, F-11/F-12, F-14/F-15, e o plano de RLS (Escopo 7).

## 1. O que foi corrigido nesta rodada

### F-04 — Deduplicação na importação via UI
- Criada `src/lib/crm/dedupe.ts`: funções puras de análise (sem escrita no banco)
  `analisarContatosParaImportar()` e `analisarEmpresasParaImportar()`.
- Contatos: casamento por LinkedIn → e-mail → Nome+Empresa (só quando inequívoco),
  detectando duplicidade tanto contra o banco quanto dentro do próprio arquivo.
- Empresas: casamento por nome normalizado.
- `src/routes/importar.tsx` agora tem um fluxo em duas etapas: selecionar arquivo
  gera uma **prévia** (Novos / Já existentes / Ambíguos / Inválidos) e só grava
  no banco depois de clicar em "Confirmar importação" (com "Cancelar" disponível).
- Testado manualmente com um CSV fictício (1 contato, LinkedIn/e-mail únicos,
  empresa existente "CBMM") — classificado corretamente como "Novo: 1", os
  demais contadores em 0; importação cancelada antes de gravar, sem alterar
  dados reais.

### F-07 — Regras de prioridade divergentes
- `classificarContato()` em `src/lib/crm/classify.ts` foi reescrita para reusar
  `classificarSenioridadeContato()` e `classificarAreaContatoDetalhado()` — os
  mesmos classificadores já usados pela importação CSV e por Contatos —, em vez
  de manter uma lista de palavras-chave própria e divergente.
- Mantidas apenas as duas regras que os classificadores oficiais não cobrem:
  descarte por cargo (RH, jurídico, financeiro, etc.) e a distinção
  "Especialista" (Média) vs. "Especialista sênior" (Alta).
- Corrigido um gap encontrado nos classificadores oficiais: a palavra "chefe"
  não era reconhecida por nenhuma lista de senioridade, apesar de o `CLAUDE.md`
  listar "Chefe de departamento" como Alta prioridade. Adicionada a
  `SENIORIDADE_GERENTE` — correção aditiva que beneficia todos os pontos que já
  usam esse classificador, incluindo a importação CSV.
- Validado com uma bateria de 13 casos do próprio `CLAUDE.md` (Gerente de
  Planejamento, Diretor de Operações, Assistente Jurídico, Técnico de
  Manutenção, Especialista de Melhoria Contínua, Especialista Sênior de
  Confiabilidade, Supervisor Operacional Relevante, Chefe de Manutenção, etc.) —
  todos batendo com a classificação esperada.
- Nenhuma atualização em massa foi feita em dados reais — a mudança só afeta
  classificação futura em telas e importações.

### F-09 — Colisão de cache "contatos-min"
- 5 arquivos usavam `queryKey: ["contatos-min"]` ou `["contatos-min-empresa"]`
  com formatos de dados (`select()`) diferentes, arriscando um contaminar o
  cache do outro.
- Renomeado para chaves específicas ao formato: `"contatos-dropdown-simples"`
  (só `id,nome`, usado em `oportunidades.tsx`) e
  `"contatos-dropdown-com-empresa"` (`id,nome,empresa_id`, usado em
  `tarefas.tsx`, `interacoes.tsx`, `negocios/index.tsx`, `negocios/$id.tsx` —
  esses 4 continuam compartilhando cache entre si, já que o formato é idêntico).

### F-11/F-12 — Referências mortas
- Removida a string `"Conexão aceita"` do array `positive` em
  `src/components/StatusBadge.tsx` — status retirado do vocabulário oficial,
  confirmado sem nenhum caminho de código vivo que ainda produza esse valor
  (`situacao.ts` já normaliza para "Convite enviado" na escrita).
- **Correção de um achado da auditoria**: `contatos.canal_principal` havia sido
  classificado como campo morto (não lido nem escrito por nenhuma tela). Na
  reinvestigação, o campo é sim editável hoje via o formulário "Novo/Editar
  contato" (`ContatoDialog`, campo "Canal principal") — só não aparece na
  página de detalhe somente-leitura do contato. Não foi alterado.

### F-14/F-15 — Ruído de lint
- Corrigidos os 4 problemas reais identificados na auditoria:
  - `scripts/import-contatos.ts:226` — `let` trocado por `const` (variável
    nunca reatribuída).
  - `react-hooks/exhaustive-deps` em `contatos/index.tsx`, `empresas/index.tsx`
    e `negocios/index.tsx` — dependências faltantes adicionadas.
- O ruído de ~12 mil erros "Delete `␍`" (fim de linha CRLF/LF) **não foi
  tocado** — é puramente cosmético, mascarar isso exigiria reformatar quase
  todo o repositório, o que está fora do escopo de "correção pequena e segura"
  definido para esta tarefa.

### F-08 — Componentes grandes
- Extraídos os formulários de diálogo dos 3 maiores arquivos de rota, sem
  alterar nenhuma lógica (mudança mecânica de local do código):
  - `contatos/index.tsx` (743 → 639 linhas) → `contatos/ContatoDialog.tsx`
  - `empresas/index.tsx` (598 → 516 linhas) → `empresas/EmpresaDialog.tsx`
  - `negocios/index.tsx` (569 → 442 linhas) → `negocios/NegocioDialog.tsx`
- Validado com `tsc --noEmit`, `npm run build` e teste manual no navegador
  (abertura do diálogo "Novo negócio" após a extração) — sem regressão.

### Escopo 7 — Plano de RLS
- `docs/plano-rls-crm-simul8.md` atualizado: adicionada a Seção 3.1 (quebra de
  quais tabelas mudam em qual fase, com proposta de regras por tabela na
  Fase 4) e a Seção 13 (lista explícita das decisões que o usuário precisa
  tomar antes de qualquer fase ser aplicada).
- Confirmado novamente que o CRM **não tem autenticação de usuários real**
  (sem tela de login, sem sessão do Supabase Auth, cliente usa só a anon key).
- **Nenhuma policy foi criada, alterada ou aplicada no banco real** — o
  documento continua sendo só um plano.

## 2. O que ficou pendente

- **Ruído de lint (F-14)**: os ~12.280 erros de fim de linha (CRLF) não foram
  corrigidos — precisam de uma reformatação de repositório inteira, fora do
  escopo "pequeno e seguro" desta tarefa.
- **Componentes grandes (F-08)**: só os 3 diálogos mais óbvios foram extraídos.
  `contatos/index.tsx` (639 linhas), `empresas/index.tsx` (516 linhas) e
  `negocios/index.tsx` (442 linhas) continuam grandes — uma refatoração mais
  profunda (separar tabela, filtros e cards em componentes próprios) é possível
  no futuro, mas é um trabalho maior e arriscado para ser feito sem uma tarefa
  dedicada.
- **`CLAUDE.md` desatualizado**: a Seção 7 ("Status da abordagem") ainda lista
  o status retirado "Conexão aceita" e não lista "Convite enviado", que existe
  desde uma migração de vocabulário de status feita em tarefa anterior. Não foi
  editado nesta tarefa — editar o `CLAUDE.md` é uma decisão de produto, não uma
  correção técnica, e exige autorização explícita separada.
- **RLS aberta em produção**: continua `USING (true) WITH CHECK (true)` em
  todas as 10 tabelas, nas duas instâncias do Supabase. Nenhuma mudança foi
  aplicada — ver Seção 3 abaixo.

## 3. O que exige decisão do usuário

1. **Atualizar o `CLAUDE.md`** para refletir o vocabulário atual de status de
   contato (remover "Conexão aceita", incluir "Convite enviado"). Recomendado,
   mas precisa de autorização explícita antes de eu editar o arquivo de
   instrução do projeto.
2. **Priorizar a Fase 1 do plano de RLS (Supabase Auth)** — sem isso, todo o
   avanço de RLS continua bloqueado. Ver `docs/plano-rls-crm-simul8.md`,
   Seção 13, para a lista completa de decisões em sequência.
3. **Revogar o Personal Access Token do Supabase** usado na migração para o
   projeto `mineops-crm`, se ainda não tiver sido revogado — foi recomendado
   ao final daquela tarefa e não há confirmação de que a rotação já ocorreu.
4. **Refatoração mais profunda de `contatos/index.tsx`, `empresas/index.tsx` e
   `negocios/index.tsx`** (F-08, parte pendente) — decisão de quando investir
   tempo nisso, já que não há risco de bug hoje, só manutenibilidade.

## 4. Arquivos alterados

**Criados:**
- `src/lib/crm/dedupe.ts`
- `src/routes/contatos/ContatoDialog.tsx`
- `src/routes/empresas/EmpresaDialog.tsx`
- `src/routes/negocios/NegocioDialog.tsx`
- `docs/correcoes-pendentes-crm-simul8.md` (este arquivo)

**Modificados:**
- `src/components/StatusBadge.tsx`
- `src/lib/crm/classify.ts`
- `src/routes/importar.tsx`
- `src/routes/contatos/index.tsx`
- `src/routes/empresas/index.tsx`
- `src/routes/negocios/index.tsx`
- `src/routes/negocios/$id.tsx`
- `src/routes/oportunidades.tsx`
- `src/routes/tarefas.tsx`
- `src/routes/interacoes.tsx`
- `scripts/import-contatos.ts`
- `docs/plano-rls-crm-simul8.md`
- `src/routeTree.gen.ts` (gerado automaticamente pelo TanStack Router ao rodar
  build/dev, refletindo os novos arquivos de rota)

## 5. Validações feitas

- `npx tsc --noEmit` — sem erros, repetido após cada mudança relevante.
- `npm run build` — build de produção concluído com sucesso (última execução
  desta rodada, após todas as mudanças).
- `npm run lint` — 12.286 problemas, todos da categoria conhecida de CRLF
  (`prettier/prettier "Delete ␍"`) mais os 6 avisos pré-existentes
  `react-refresh/only-export-components` em arquivos `shadcn/ui`; nenhum
  problema novo introduzido pelas mudanças desta tarefa.
- Teste manual no navegador (servidor de desenvolvimento local, dados reais
  em modo leitura): Dashboard, Empresas, Contatos, Oportunidades (Kanban),
  Negócios — todas carregaram sem erro novo no console (só o aviso de
  hydration mismatch pré-existente do `data-tsd-source`, não relacionado a
  nenhuma mudança desta tarefa, e sem impacto funcional).
- Diálogo "Novo negócio" testado após a extração F-08 — abriu corretamente.
- Fluxo de importação testado com CSV fictício de 1 contato — prévia
  classificou corretamente como "Novo", importação cancelada sem gravar dado
  real.
- Nenhuma migration de RLS foi criada, aplicada ou salva como arquivo.
- Nenhuma atualização em massa foi feita em dados reais.

## 6. Riscos remanescentes

- RLS totalmente aberta nas duas instâncias do Supabase continua sendo o maior
  risco de segurança do projeto — documentado em detalhe em
  `docs/plano-rls-crm-simul8.md`, sem mitigação técnica aplicada (só seria
  possível com autenticação implementada primeiro).
- `contatos/index.tsx`, `empresas/index.tsx` e `negocios/index.tsx` continuam
  arquivos grandes (400-650 linhas) — risco de manutenção, não de segurança.
- O ruído de lint (CRLF) mascara qualquer problema real futuro que apareça no
  `npm run lint` — recomendável, em algum momento, uma tarefa dedicada só para
  normalizar terminadores de linha do repositório (fora de qualquer lógica de
  negócio) e então revisar o lint com esse ruído fora do caminho.
- `CLAUDE.md` desalinhado com o vocabulário real de status pode confundir
  qualquer sessão futura (humana ou de IA) que use o arquivo como referência
  sem saber da migração de status já aplicada.

## 7. Próxima recomendação

1. Decidir sobre a atualização do `CLAUDE.md` (Seção 7 da lista "O que exige
   decisão do usuário" acima) — é rápido e evita confusão em tarefas futuras.
2. Confirmar a revogação do Personal Access Token do Supabase, se ainda
   pendente.
3. Quando houver prioridade de produto para autenticação, retomar o plano de
   RLS a partir da Fase 1 (`docs/plano-rls-crm-simul8.md`).
4. Deixar a refatoração mais profunda dos 3 arquivos de rota grandes para uma
   tarefa dedicada, sem pressa — não há bug hoje, só tamanho de arquivo.
