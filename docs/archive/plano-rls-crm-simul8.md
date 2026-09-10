# Plano de RLS — CRM SIMUL8 (EC Projetos)

> **Este documento é só um plano.** Nenhuma policy foi alterada, nenhuma migration
> de RLS foi aplicada, nenhuma tabela foi tocada. O objetivo é preparar a decisão,
> não executá-la — a decisão de quando e como fechar RLS é do usuário.

## 1. Estado atual das permissões

Todas as 10 tabelas do schema (`empresas`, `contatos`, `interacoes`, `tarefas`,
`oportunidades`, `negocios`, `negocios_contatos`, `modelos_mensagem`,
`config_listas`, `responsaveis`) têm RLS **habilitada**, mas com uma única policy
por tabela:

```sql
CREATE POLICY "open <tabela>" ON public.<tabela> FOR ALL USING (true) WITH CHECK (true);
```

Isso significa: qualquer requisição autenticada com a **anon key** (a mesma chave
pública embutida no bundle do frontend, visível a qualquer pessoa que abrir as
ferramentas de desenvolvedor do navegador) pode fazer `SELECT`, `INSERT`, `UPDATE`
e `DELETE` em **qualquer linha de qualquer tabela**, sem nenhuma restrição por
usuário, por papel ou por registro.

O CRM **não tem autenticação de usuários implementada** hoje — não existe tela de
login, não existe sessão do Supabase Auth sendo criada, e o cliente
(`src/integrations/supabase/client.ts`) usa só a chave anônima. Ou seja, hoje **não
há usuário autenticado nunca** — toda a operação do CRM já depende inteiramente de
RLS aberta para funcionar.

## 2. Risco comercial

- Qualquer pessoa com acesso à chave anônima (que já é pública por natureza, embutida
  no JavaScript entregue ao navegador) tem acesso de leitura e escrita irrestrito
  a toda a base comercial: contatos reais, empresas, negócios, valores de propostas.
- Um bug de frontend que rode um `.update()`/`.delete()` sem filtro adequado (ex.:
  um `id` undefined que vira `.eq("id", undefined)` e afeta mais linhas que o
  esperado) não tem nenhuma proteção de banco te segurando.
- Não há como saber **quem** fez uma alteração — não existe conceito de usuário
  autenticado, então não há auditoria possível por usuário.
- Isso é consistente com o estágio atual do produto (Prioridade 4 do `CLAUDE.md`,
  "Segurança e acesso", ainda não implementada) — não é uma regressão, é uma
  lacuna conhecida e documentada desde o início do projeto.

## 3. Tabelas afetadas

Todas as 10 tabelas do schema, sem exceção — nenhuma tem policy diferenciada por
operação ou por papel hoje: `empresas`, `contatos`, `interacoes`, `tarefas`,
`oportunidades`, `negocios`, `negocios_contatos`, `modelos_mensagem`,
`config_listas`, `responsaveis`.

### 3.1 Tabelas por fase

Nas Fases 1-3 (autenticação básica) as 10 tabelas avançam sempre em bloco — nenhuma
delas tem hoje um "dono" por linha que justifique tratamento diferente antes de
exigir só `auth.uid() IS NOT NULL`. A granularidade por tabela só entra na Fase 4
(papéis), e é aí que a regra deve variar:

| Fase            | Tabelas                                                                                           | Regra proposta                                                                                                                      |
| --------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 3 (autenticado) | Todas as 10, em bloco                                                                             | `auth.uid() IS NOT NULL` em todas as operações, sem distinção de tabela ainda                                                       |
| 4 (por papel)   | `config_listas`, `responsaveis`                                                                   | Só Administrador escreve; demais perfis só leem                                                                                     |
| 4 (por papel)   | `empresas`, `contatos`, `interacoes`, `tarefas`, `negocios`, `negocios_contatos`, `oportunidades` | Administrador e Comercial criam/editam; Diretor edita só campos estratégicos (observações), não os operacionais; Visualizador só lê |
| 4 (por papel)   | `modelos_mensagem`                                                                                | Administrador e Comercial criam/editam; demais perfis só leem                                                                       |
| 5 (limpeza)     | Todas as 10                                                                                       | Revisão final, sem mudança de escopo por tabela                                                                                     |

Essa divisão da Fase 4 é uma proposta inicial para orientar o desenho técnico — o
detalhe fino de quem edita o quê em cada tabela é uma decisão de produto que deve
ser revisada com o usuário quando a Fase 4 for de fato priorizada, não uma regra
fechada hoje.

## 4. Recomendação de política

**Não fechar RLS agora.** Fechar RLS sem autenticação implementada quebraria o CRM
inteiro imediatamente — toda consulta do frontend passaria a retornar vazio ou erro
de permissão, porque não há nenhuma sessão autenticada para uma policy baseada em
`auth.uid()` reconhecer.

A recomendação é um plano em fases (Seção 8), começando pela implementação de
autenticação, e só então avançando para RLS mais restritiva.

## 5. Impacto esperado no frontend

- **Fase de login**: novas telas (login, esqueci minha senha) e proteção de rotas —
  impacto direto, é a maior mudança de UX desta linha de trabalho.
- **Fase de RLS "autenticado apenas"**: nenhum impacto de UX, desde que o login já
  esteja funcionando — o app continua igual, só passa a exigir sessão válida.
- **Fase de RLS por papel**: pode exigir esconder/desabilitar botões de ação
  (excluir, exportar, editar configurações) para papéis sem permissão, e tratar
  o erro de "permissão negada" nas mutações (hoje todo `useMutation` já tem
  `onError: (e) => toast.error(e.message)` — o erro do Postgres apareceria nesse
  mesmo toast, só precisa de uma mensagem mais amigável para esse caso específico).

## 6. Pré-requisitos de autenticação

Antes de qualquer fase de RLS além da 0 (documentação):

1. Implementar Supabase Auth (e-mail/senha, conforme já recomendado no `CLAUDE.md`
   seção 12) no frontend: tela de login, sessão persistente, logout, proteção de
   rotas.
2. Criar os responsáveis comerciais (tabela `responsaveis`, já existe) vinculados a
   um `auth.users.id` real — hoje `responsaveis` é só um cadastro de nomes, sem
   vínculo com nenhuma conta de login.
3. Definir e testar os 4 perfis já descritos no `CLAUDE.md` (Administrador, Diretor,
   Comercial, Visualizador) antes de codificar as policies — a policy é só a
   aplicação técnica de uma decisão de produto que precisa existir primeiro.

## 7. Alternativa segura enquanto não houver autenticação

Como fechar RLS agora quebraria o app, a mitigação possível **sem** autenticação é
reduzir a superfície de risco por outros meios, não pelo banco:

- Nunca usar `service_role key` em nenhum contexto de frontend ou notebook
  compartilhado (já é regra vigente, sem violações encontradas na auditoria).
- Manter backups regulares (`npm run backup:supabase`) para poder recuperar dados
  em caso de um bug de escrita em massa.
- Revisar mutações que fazem `DELETE` em massa (`bulkDelMut` em Contatos, Empresas,
  Tarefas) para sempre exigir confirmação explícita do usuário antes de disparar —
  já é o padrão atual (`AlertDialog`/`BulkActionBar`), sem achado de auditoria aqui.
- Evitar expor a URL do projeto e a anon key fora do necessário (documentação
  interna, sem publicar em repositórios públicos, sem colar em ferramentas
  externas sem necessidade).

## 8. Plano de implantação em fases

| Fase      | O que muda                                                                                                                                                    | Pré-requisito                                          | Risco de quebrar o app                                                         |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------ |
| 0 (atual) | Nada — só este documento                                                                                                                                      | —                                                      | Nenhum                                                                         |
| 1         | Implementar Supabase Auth (login, sessão, logout, rotas protegidas)                                                                                           | —                                                      | Baixo, é aditivo                                                               |
| 2         | Vincular `responsaveis` a `auth.users`; modelar os 4 perfis                                                                                                   | Fase 1 concluída e testada                             | Baixo                                                                          |
| 3         | RLS: exigir usuário autenticado (qualquer papel) em vez de `USING (true)`                                                                                     | Fases 1 e 2 concluídas, todo o time já loga no sistema | **Alto se aplicada antes da hora** — quebra o app para qualquer sessão anônima |
| 4         | RLS: granularidade por papel (Administrador total; Diretor leitura + edição estratégica; Comercial cria/edita; Visualizador só leitura, sem excluir/exportar) | Fase 3 validada em produção por um período             | Médio — exige testar cada fluxo de escrita por papel                           |
| 5         | Revisão final: remover qualquer suposição de acesso anônimo remanescente (ex.: scripts locais que usam a anon key)                                            | Fase 4 estável                                         | Baixo                                                                          |

**Não pular fases.** A Fase 3 é a única com risco real de quebra imediata — só deve
ser aplicada depois que todo usuário real do CRM já estiver logando normalmente.

## 9. Migration SQL proposta (Fase 3) — NÃO aplicada

Proposta para quando a Fase 3 for autorizada. **Não foi salva como arquivo de
migration** neste momento, propositalmente — para que não seja aplicada por engano
num `supabase db push` futuro sem uma revisão explícita. Quando autorizado, copiar
para um novo arquivo em `supabase/migrations/` com timestamp atual.

```sql
-- Fase 3: exige usuário autenticado (qualquer papel) para todas as operações,
-- em vez de acesso totalmente aberto. Só aplicar depois que TODO usuário do CRM
-- já estiver logando via Supabase Auth — sem isso, todas as consultas do
-- frontend (que hoje usam sessão anônima) passam a falhar.

do $$
declare
  tabela text;
begin
  foreach tabela in array array[
    'empresas','contatos','interacoes','tarefas','oportunidades',
    'negocios','negocios_contatos','modelos_mensagem','config_listas','responsaveis'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'open ' || tabela, tabela);
    execute format(
      'create policy %I on public.%I for all using (auth.uid() is not null) with check (auth.uid() is not null)',
      'authenticated only ' || tabela, tabela
    );
  end loop;
end $$;
```

## 10. Estratégia de rollback

Se a Fase 3 for aplicada e algo quebrar inesperadamente, o rollback é reverter para
a policy aberta original (mesma lógica, iterando as tabelas):

```sql
do $$
declare
  tabela text;
begin
  foreach tabela in array array[
    'empresas','contatos','interacoes','tarefas','oportunidades',
    'negocios','negocios_contatos','modelos_mensagem','config_listas','responsaveis'
  ]
  loop
    execute format('drop policy if exists %I on public.%I', 'authenticated only ' || tabela, tabela);
    execute format('create policy %I on public.%I for all using (true) with check (true)', 'open ' || tabela, tabela);
  end loop;
end $$;
```

Recomendação prática: testar a Fase 3 primeiro em uma sessão com poucos usuários
avisados, com o rollback acima pronto para copiar/colar imediatamente se algo falhar.

## 11. Checklist de validação (antes de aplicar qualquer fase de RLS)

- [ ] Login funciona para todos os perfis previstos (Administrador, Diretor,
      Comercial, Visualizador).
- [ ] Sessão persiste após recarregar a página.
- [ ] Logout funciona e realmente invalida a sessão.
- [ ] Toda rota protegida redireciona para login quando não há sessão.
- [ ] Todo `useMutation` do app trata o erro de "permissão negada" com uma mensagem
      clara (não só o erro bruto do Postgres).
- [ ] Testar cada tela (Dashboard, Empresas, Contatos, Interações, Tarefas,
      Oportunidades, Negócios, Modelos, Importar/Exportar, Configurações) logado
      como cada um dos 4 perfis, antes de considerar a fase concluída.
- [ ] Rollback testado em ambiente de homologação antes de aplicar em produção.
- [ ] Backup fresco (`npm run backup:supabase`) tirado imediatamente antes de
      aplicar qualquer fase 3+.

## 13. Decisão necessária do usuário antes de aplicar qualquer policy

Nada neste documento foi aplicado ao banco real — é só planejamento. Antes de
qualquer fase além da 0 ser executada, o usuário (EC Projetos) precisa decidir
explicitamente, uma decisão por vez, quando for a hora:

1. **Priorizar a Fase 1 (Supabase Auth) no roadmap** — isso hoje não está
   agendado; é a decisão que desbloqueia todo o resto do plano. Sem essa decisão,
   este documento permanece só como referência futura.
2. **Confirmar os 4 perfis e suas permissões exatas** (Administrador, Diretor,
   Comercial, Visualizador) antes da Fase 2 — a Seção 3.1 é uma proposta, não uma
   regra aprovada.
3. **Autorizar explicitamente a Fase 3** (exigir `auth.uid() IS NOT NULL`) só
   depois de confirmar que 100% dos usuários reais do CRM já fazem login —
   aplicar antes da hora quebra o app inteiro para qualquer sessão anônima
   remanescente.
4. **Autorizar explicitamente a Fase 4** (granularidade por papel), tabela por
   tabela, depois de validar a Fase 3 em uso real por um período.

Nenhuma dessas decisões foi tomada nesta tarefa. Este documento não cria, não
agenda e não aplica nenhuma migration de RLS — é insumo para essas decisões
futuras, a serem tomadas pelo usuário quando fizer sentido para o negócio.

## 14. Resumo da recomendação

Não alterar RLS agora. O próximo passo tecnicamente correto é a Fase 1
(autenticação) — sem ela, qualquer avanço em RLS quebra o CRM. Essa é uma decisão
de produto/prioridade (quando investir em autenticação), não uma correção técnica
isolada, por isso está listada como "item que exige decisão do usuário" (Seção 13)
no relatório de correções desta tarefa (`docs/correcoes-pendentes-crm-simul8.md`).
