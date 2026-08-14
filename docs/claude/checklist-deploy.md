# Checklist de deploy — MineOps CRM

> `[PENDENTE]`. Nenhum push, deploy ou publicação foi feito. São **62 commits**
> em `feature/ui-redesign` que nunca saíram de `main`.
>
> Este documento não autoriza nada: é a lista do que precisa estar resolvido
> ANTES de pedir autorização, na ordem em que importa.

## 0. Bloqueadores — nada avança sem estes

### 0.1 Rotação da senha exposta `[CRÍTICO]`

A senha da conta `guilherme@ecprojetos.com.br` foi digitada no chat **duas
vezes**. Independentemente de onde o histórico esteja guardado, ela deve ser
tratada como comprometida.

- [ ] trocar a senha no Supabase Auth (painel do projeto → Authentication);
- [ ] atualizar `CRM_SENHA` em `.env.local` (arquivo local, gitignored);
- [ ] confirmar que nenhuma sessão antiga continua válida (Supabase → Sessions);
- [ ] **não** commitar a nova senha em lugar nenhum.

Não fiz nem posso fazer isso: alterar credencial exige autorização explícita, e
a troca é sua.

### 0.2 Decisão sobre as propostas de banco

Ver `docs/chatgpt-handoff/PACOTE_DECISAO_BANCO.md`. O deploy pode acontecer
**sem** nenhuma delas — o código está todo atrás de flags e não depende de
schema novo. Mas convém decidir antes, para não publicar duas vezes.

- [ ] decidir F (desbloqueia a escrita pela extensão);
- [ ] decidir A, D, C;
- [ ] confirmar a versão do PostgreSQL antes de qualquer coisa relacionada a B.

## 1. Antes de publicar

### 1.1 Asset oficial da Minitab `[CONCLUÍDO em 2026-08-13]`

- [x] obter o símbolo oficial do PRM da Minitab (fornecido pelo usuário);
- [x] colocar em `public/marcas/minitab-prm-blue.svg` (nome real do arquivo
      fornecido — difere do `minitab-prm.svg` previsto originalmente aqui);
- [x] `OrigemLeadBadge.tsx` atualizado para apontar para o arquivo real.
- [ ] conferir visualmente o selo em `/origem-prm` e na lista de contatos com
      sessão autenticada real (não executado nesta tarefa — ambiente sem
      sessão logada; ver relatório da tarefa de reformulação da classificação
      de cargos + selo PRM, 2026-08-13).

### 1.2 Suíte completa verde

```bash
npm run test:crm
npm run test:linkedin-extension
npm run test:scr-extension
npm run typecheck
npm run build
```

- [ ] os cinco passam;
- [ ] `git diff --check` limpo;
- [ ] `git status` sem arquivo inesperado (`CHATGPT.md` untracked é esperado).

### 1.3 Revisão visual pelo operador

Validação automatizada já feita em navegador controlado (2026-08-06): 21 telas,
sem erro de página, sem rolagem horizontal, acessibilidade básica limpa,
estados distintos. O que ela **não** cobre é julgamento — se os números fazem
sentido para o negócio e se a tela é agradável de usar. Falta olho humano:

- [ ] Dashboard — os 6 indicadores novos fazem sentido com os números reais;
- [ ] `/duplicados` — os grupos detectados são plausíveis;
- [ ] página do contato — o aviso de área não salva está claro;
- [ ] Atividades e Tarefas — a coluna Jornada não polui a tabela.

### 1.4 Extensão Chrome

- [ ] `EXTENSAO_REGISTRA_INTERACAO_DISPONIVEL` continua `false` (a menos que F
      esteja aplicada e verificada);
- [ ] carregar sem compactação e conferir: login, painel, jornada, senioridade;
- [ ] **validação pendente que só você pode fazer:** abrir um perfil real com a
      sessão do LinkedIn logada e conferir nome/cargo/empresa extraídos. As 23
      fixtures cobrem as formas de DOM, não a página servida hoje.

## 2. Publicação

- [ ] `git push` da branch (**exige sua autorização**);
- [ ] abrir PR de `feature/ui-redesign` → `main`;
- [ ] revisar o diff: 62 commits, ~30 mil linhas — vale ler os commits, não o
      diff inteiro;
- [ ] merge;
- [ ] deploy pela Vercel (`mineops-crm` → `crm.ecprojetos.com.br`).

## 3. Smoke test em produção — 10 minutos

Logo após o deploy, com dado real, **sem escrever nada**:

- [ ] login funciona;
- [ ] Dashboard carrega e os totais batem com os de antes do deploy;
- [ ] `/contatos` lista e pagina;
- [ ] abrir um contato: jornada aparece, área e senioridade corretas;
- [ ] `/atividades-hoje` e `/atividades-atrasadas` carregam;
- [ ] `/duplicados` carrega (é a tela mais pesada: lê a base inteira);
- [ ] `/interacoes` carrega.

**Sinal de parada:** qualquer tela que mostre "0" onde antes havia número, ou
erro de permissão. Nesse caso, rollback imediato.

## 4. Rollback

A Vercel guarda os deploys anteriores:

- [ ] Vercel → Deployments → o deploy anterior → **Promote to Production**;
- [ ] tempo estimado: menos de 2 minutos;
- [ ] **nenhuma migration foi aplicada**, então o rollback de código é
      suficiente — não há schema para reverter.

Se alguma proposta de banco tiver sido aplicada antes do deploy, o rollback de
código **não** desfaz o schema. Por isso a ordem recomendada é: aplicar
migration → verificar → só depois publicar código que dependa dela.

## 5. Monitoramento nas primeiras 24h

- [ ] Vercel → Logs: erros 5xx;
- [ ] Supabase → Logs: picos de erro de RLS ou 401;
- [ ] `/duplicados` lê a base inteira — observar o tempo de carregamento com
      3.165 contatos.

**Limite conhecido, agora MEDIDO (2026-08-06, base de 3.165 contatos):**
`/duplicados` faz 4 consultas por aba, transfere **561 KB** e usa **88 MB** de
heap (medido quando a funcionalidade "Atribuição assistida", removida em
2026-08-07, ainda existia — mesma ordem de grandeza esperada para qualquer
tela que leia a base inteira de contatos). Extrapolando linearmente para 10
mil contatos: ~1,7 MB e ~12 consultas — o limite documentado continua bem
calibrado. As abas Empresas e Aliases de `/duplicados` compartilham uma
consulta só.

O fluxo mais lento do sistema é o **preview da importação: 12–30 s** com a base
real, porque lê contatos e empresas inteiros para deduplicar. Avisar o operador
de que a espera é esperada evita que ele recarregue no meio.

Isso é uma escolha (o número precisa ser global), não um descuido, mas não
escala indefinidamente. Reavaliar por volta de **10 mil contatos**.

## 6. Comunicação e treinamento

- [ ] avisar os 3 responsáveis ativos antes do deploy;
- [ ] explicar o que muda na prática:
  - abordagem agora é binária (existe comunicação ativa da EC → abordado;
    senão → não abordado) — **convite/conexão sem comunicação não é
    abordagem**;
  - área adicional aparece marcada com `*` porque não está salva;
  - a extensão mostra a jornada do contato, mas ainda **não registra
    interação**;
  - `/duplicados` é tela de **revisão**: nada é executado por ela;
  - "Atribuição assistida" foi **removida** (2026-08-07) — a atribuição de
    responsável continua normal, edição direta em Contatos/Empresas;
- [ ] combinar quem começa a registrar interação pelo CRM — hoje a tabela está
      vazia, e o modelo comercial inteiro depende dela para sair do fallback de
      status.

## 7. O que NÃO fazer no deploy

- não aplicar migration junto com o deploy de código;
- não executar a atribuição em lote;
- não liberar a gravação da extensão sem F;
- não rodar backfill de "Perdido" no mesmo dia (é operação separada, com
  dry-run próprio).
