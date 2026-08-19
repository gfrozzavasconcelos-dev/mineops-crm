# MineOps CRM — Instruções do Claude Code

Este arquivo contém só regras operacionais permanentes, que se aplicam à
maioria das tarefas. Documentação especializada (negócio, entidades,
extensão, Supabase, testes, UI) vive em `docs/claude/` e só deve ser lida
quando a tarefa precisar dela — ver Seção 2.

Para o Claude Code, este arquivo tem precedência sobre outras fontes de
instrução do repositório. Isso não invalida `AGENTS.md` (instruções para
outras ferramentas, ex.: Lovable) — as duas coexistem; não alterar
`AGENTS.md` sem necessidade.

## 1. Projeto

MineOps CRM é o CRM comercial B2B da EC Projetos: prospecção, contatos,
empresas, follow-ups, atividades e oportunidades para a venda consultiva do
software **SIMUL8**. O CRM web e a extensão Chrome usam o **mesmo
Supabase**. Contexto comercial completo, priorização de perfis e roadmap:
`docs/claude/crm-negocio.md`. Stack técnica: confirmar sempre pelo
`package.json` real do projeto, não presumir.

## 2. Início de sessão

Toda nova sessão começa apenas com:

```bash
git branch --show-current
git status --short
```

Depois ler, nesta ordem: (1) este `CLAUDE.md`; (2)
`docs/claude/current-state.md`; (3) **somente** o documento especializado em
`docs/claude/` diretamente relacionado à tarefa pedida.

Não ler automaticamente: todo o repositório, todo o diretório `docs/`,
todas as migrations, todos os arquivos de arquitetura, ou `package.json` —
exceto quando a tarefa envolver comandos, dependências ou stack.

## 3. Branch e Git

- Continuar na branch atual. Se a branch atual for `main`, **interromper e
  pedir autorização** antes de editar qualquer coisa.
- Não criar branch nova quando já existir uma branch de trabalho válida.
- Não fazer `checkout`, `pull`, `push`, `merge`, `rebase`, `reset` nem force
  push sem autorização explícita.
- Commits locais podem ser feitos quando solicitados ou previstos no
  próprio pedido do usuário. **Nunca fazer push automaticamente** —
  push sempre exige autorização explícita, mesmo depois de comitar.
- **Nunca usar `git add .`** Adicionar somente arquivos revisados
  individualmente. Antes de comitar: `git status --short` e
  `git diff --stat`; confirmar que nada em CSV, XLSX, log, backup ou `.env`
  está incluído.

## 4. Segurança

### 4.1 Ações locais, reversíveis e não destrutivas — NÃO exigem parar para autorização

(Ajustado em 2026-08-19, a pedido explícito do usuário, para que
desenvolvimento/homologação local normal — ex.: extensões LinkedIn e
`linkedin-worker` — não trave em pontos que não são de fato sensíveis.)

Não interromper para pedir autorização em: rodar testes; typecheck/build;
instalar/atualizar dependências locais já declaradas em `package.json`
(`npm install`, `npx playwright install` etc.); registrar/desregistrar um
Native Messaging Host no Windows via `HKCU` (nunca `HKLM`, nunca exige
admin); carregar/recarregar uma extensão no Chrome em modo desenvolvedor;
abrir/fechar um navegador ou perfil dedicado local; executar um worker/
processo local em modo headed ou headless; scraping local controlado de
pequeno escopo para homologação (nunca prospecção real em volume, nunca
grava no CRM/Supabase); diagnóstico e leitura de estado operacional não
sensível (logs locais, status de fila, status de sessão, `git status`);
criar/remover arquivo temporário local de teste; corrigir bug encontrado
durante a própria homologação (e atualizar os testes correspondentes);
atualizar documentação técnica; commit local na branch de trabalho atual,
quando previsto no fluxo normal do pedido (nunca `git add .` — ver Seção 3).

Instalar uma biblioteca **nova**, ainda não declarada em nenhum
`package.json` do repositório, continua exigindo motivo explicado (Seção
6.2) — o que deixa de exigir parada é reinstalar/atualizar o que já está
declarado.

### 4.2 Ações que exigem autorização explícita, sempre

Nunca executar sem autorização explícita, em nenhuma circunstância:
migration ou alteração de schema; alteração de RLS; alteração de foreign
keys; backfill; escrita, alteração ou exclusão de dado real no
Supabase/CRM (`insert`/`update`/`delete` fora de um ambiente de teste
isolado); deploy; `push`, merge, rebase, `reset` destrutivo ou qualquer
reescrita de histórico Git; uso ou exposição de `service_role` ou outra
credencial administrativa; leitura ou exposição de secret; alteração de
credenciais; exclusão de arquivo relevante que não tenha sido criado como
temporário pela própria tarefa em andamento; qualquer técnica de evasão
anti-bot, bypass de CAPTCHA ou fingerprint spoofing.

Nunca, em nenhuma circunstância (independente de qualquer autorização):
expor credenciais (terminal, logs, commits, respostas); commitar `.env`/CSV
real/XLSX com dado comercial/relatório ou log com dado pessoal; hardcodar
lead real no frontend; usar `service_role` no frontend ou na extensão;
digitar, armazenar, interceptar ou automatizar login/senha/MFA de qualquer
serviço (LinkedIn, Supabase, e-mail etc.) em nome do usuário — autenticar
num serviço externo é sempre uma ação humana, nunca delegada à IA, mesmo
quando o restante do fluxo está pré-autorizado.

Se encontrar uma credencial exposta no repositório ou no histórico do Git,
avisar imediatamente e recomendar rotação da chave no serviço
correspondente (especialmente Supabase).

## 5. Economia de contexto

- Começar pelos arquivos indicados no próprio pedido; ampliar a busca só
  quando necessário — nunca varredura completa do repositório por padrão.
- Não reler arquivo já inspecionado na mesma sessão sem motivo concreto.
- Preferir busca específica por símbolo, rota, função, tabela ou
  componente a busca genérica.
- Não colar logs extensos na conversa — resumir saída longa.
- Não gerar relatório com dezenas de seções, salvo pedido explícito do
  usuário (ver Seção 8).

Ignorar por padrão (não impedir acesso quando forem diretamente
necessários à tarefa): `node_modules`, `.output`, `.wrangler`, backups,
`.local-backups`, `imports/notion`, `imports/notion/logs`, CSV/XLSX reais,
arquivos gerados, builds, caches, migrations antigas sem relação com a
tarefa atual.

## 6. Implementação

### 6.1 Execução: maximizar o que é concluído por ciclo

Regra permanente (formalizada em 2026-08-11, a pedido explícito do
usuário): maximizar o desenvolvimento concluído em um único prompt/tarefa,
sempre que os itens pertencerem ao mesmo objetivo funcional e puderem ser
executados com segurança no mesmo ciclo.

Fluxo preferencial: diagnóstico → implementação completa → ajustes
relacionados → testes → typecheck/build → validação → limpeza → relatório.
Não fragmentar artificialmente um mesmo objetivo em sucessivos "próximos
passos" — se o Claude Code já tem informação e autorização suficientes para
concluir um subitem dentro do mesmo ciclo, conclui-lo, não reportá-lo como
pendência.

"Mudanças pequenas e testáveis" (bullet abaixo) significa limitar o
**escopo** ao objetivo pedido — não recortar esse objetivo num prompt por
subitem. Dentro de um mesmo objetivo, rodar testes e validações no mesmo
ciclo faz parte de concluir a tarefa, não é uma etapa separada a adiar.

Só dividir em mais de um ciclo quando houver bloqueio real: autorização
sensível pendente (Seção 4), decisão de produto/negócio ainda não definida
pelo usuário, dependência externa indisponível, contradição grave no estado
real do repositório, ou risco técnico que torne a execução conjunta
insegura. "Próximo passo", no relatório final (Seção 8), só pode conter um
desses bloqueios reais ou algo explicitamente fora do escopo pedido — nunca
um subitem que já poderia ter sido executado neste mesmo ciclo.

Qualidade, segurança, testes, reversibilidade e evidência continuam
obrigatórios — esta regra maximiza escopo concluído por ciclo, nunca abre
exceção para pular validação (Seção 7) ou para os limites da Seção 4.

### 6.2 Padrões de código

- Alterações pequenas e testáveis (ver 6.1 — "pequenas" é sobre escopo, não
  sobre fragmentar em vários prompts); não refatorar área não relacionada à
  tarefa.
- Reutilizar componente, hook, helper, constante e mutation já existentes
  antes de criar algo novo — verificar `src/lib/crm/` primeiro.
- Centralizar regra de negócio numa fonte única (nunca duas réguas
  divergentes entre CRM e extensão — ver `docs/claude/extensao-linkedin.md`).
- Evitar N+1 e lógica duplicada.
- TypeScript consistente; evitar `any` sem necessidade real; tipar
  entidades principais.
- Preservar compatibilidade com Supabase e, quando ainda relevante, com
  Lovable — não alterar estrutura que impeça sincronização/publicação.
- Não alterar schema sem diagnóstico prévio (ver
  `docs/claude/supabase-e-migrations.md`).
- Não instalar biblioteca pesada sem autorização e motivo explicado.
- Não executar formatação global (`npm run format`) nem `eslint --fix` no
  repositório inteiro.

## 7. Estratégia de testes

Durante o desenvolvimento: teste focado no que foi alterado, type-check
relevante, revisão do diff, correção só de regressão diretamente
relacionada.

No fechamento de uma funcionalidade ou pacote maior:

```bash
npm run test:crm
npm run test:linkedin-extension
npm run test:scr-extension
npm run typecheck
npm run build
```

`test:linkedin-extension` (conector CRM) e `test:scr-extension` (extrator de
páginas de empresa) devem rodar quando a mudança impactar a extensão
correspondente, ou no fechamento de um pacote maior. **São duas extensões
separadas por decisão explícita** — ver `docs/claude/extensao-linkedin.md`. `npm run lint` global não é padrão; lint
focado nos arquivos alterados é permitido, sem despejar a saída inteira na
conversa. Detalhes adicionais e convenções por camada: `docs/claude/testes.md`.

> Nomes corrigidos em 2026-07-29: este bloco mandava rodar `test:extension` e
> `test:extension-extrator`, que **não existem** no `package.json` (foram
> removidos na consolidação de 2026-07-17, junto com as pastas antigas). O
> script real da extensão é `test:linkedin-extension`. `npm run typecheck`
> (`tsc --noEmit` + `typecheck:scripts`) substitui o `npx tsc --noEmit` solto,
> que não cobria os scripts.

## 8. Formato da resposta final

Ao final de uma tarefa, informar apenas:

1. Mudanças realizadas.
2. Arquivos modificados.
3. Testes executados e resultado.
4. Riscos ou pendências.
5. `git status`.
6. Próximo passo — só preencher com um bloqueio real (ver Seção 6.1); se
   todo o escopo pedido foi concluído neste ciclo, dizer isso em vez de
   inventar uma continuação.

Relatório detalhado (mais seções, respostas objetivas SIM/NÃO, etc.) só
quando: solicitado pelo usuário; houver migration; houver risco de perda de
dado; houver auditoria ou investigação de segurança; houver mudança
arquitetural relevante.

## 9. Documentação modular

`docs/claude/` contém a documentação especializada, lida sob demanda (ver
Seção 2):

- `current-state.md` — estado atual (branch, testes conhecidos, migrations,
  pendências).
- `code-map.md` — mapa rápido de onde está cada parte do código.
- `crm-negocio.md` — contexto comercial EC Projetos/SIMUL8, priorização,
  roadmap.
- `contatos-e-cadencia.md` — status, normalizações, conversa ativa,
  follow-up.
- `empresas.md` — campos, situação, filtros, exportação por empresa.
- `tarefas-e-atividades.md` — tarefas, atividades, cadência, Dashboard.
- `oportunidades.md` — Oportunidades vs. Negócios, funil, etapas.
- `importacao-exportacao.md` — importação (completa e mínima), exportação,
  regras de deduplicação.
- `extensao-linkedin.md` — arquitetura da extensão Chrome ativa, inventário
  das extensões arquivadas (`extensions/archive/`) e limites de automação.
- `supabase-e-migrations.md` — migrations, RLS, backup, dry-run.
- `testes.md` — comandos, política de quando rodar cada um.
- `ui-ux.md` — princípios visuais e de UX.

Cada documento marca o conhecimento como `[ATUAL]`, `[DECIDIDO]`,
`[FUTURO]`, `[OBSOLETO]` ou `[PENDENTE DE VALIDAÇÃO]` — não tratar conteúdo
`[FUTURO]` como já implementado, nem decidir sozinho um item
`[PENDENTE DE VALIDAÇÃO]`.
