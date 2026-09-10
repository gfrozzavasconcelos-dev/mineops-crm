# MineOps CRM — Migração Supabase — Runbook V2

> Documento operacional consolidado. Ele elimina contradições históricas do plano anterior.
> **Importante:** este arquivo descreve o que deve ser verificado e executado; não prova o estado vivo do Supabase.

## 1. Regra de leitura do status

Use três classes:

- **CONFIRMADO NO CICLO:** verificado agora por CLI/API/Postgres/painel.
- **SNAPSHOT:** descrito em documentação anterior, precisa ser reconfirmado.
- **PLANO:** ainda não executado.

Nenhum texto histórico de "executado" vale mais que uma verificação atual.

## 2. Objetivo

Migrar/operar o CRM no projeto Supabase corporativo correto com:

- schema completo;
- dados íntegros;
- RLS adequada;
- autenticação estável;
- sessões persistentes/refresh automático;
- CRM, extensões e scripts apontando para o mesmo destino;
- rollback testável.

## 3. Estado documental conhecido — SNAPSHOT

O material anterior menciona:

- origem histórica `mineops-crm`;
- destino pretendido `CRM EC Projetos`;
- divergências entre `.env`, `.env.local`, CLI e extensões em momentos diferentes;
- episódio de `PGRST205`;
- relato posterior de que o schema do destino não estava realmente persistido;
- configuração local/extensão posteriormente apontada para o novo projeto.

Esses relatos são **incompatíveis entre si como fotografia atual**. Portanto:

> **Antes de qualquer nova ação, revalidar o estado vivo do projeto de origem e destino.**

Não derive ação destrutiva do histórico.

## 4. Fonte de verdade para a migração

Ordem:

1. banco vivo;
2. configuração viva do ambiente publicado;
3. configuração local efetivamente carregada;
4. código versionado;
5. migrations;
6. documentação histórica.

Migration criada não é migration aplicada. `.env` existente não prova qual arquivo o processo carregou. Project ref no código não prova deploy ativo.

## 5. Preflight obrigatório

Antes de aplicar qualquer mudança remota, coletar sem imprimir secrets:

```text
Git
- branch
- HEAD
- git status --short

App
- package manager/lockfile
- scripts reais do package.json
- cliente Supabase atual
- mecanismo de auth atual

Supabase origem
- project ref
- região
- schema/tabelas
- contagens
- migrations aplicadas
- RLS/policies
- auth/config relevante

Supabase destino
- project ref
- região
- schema/tabelas
- contagens
- migrations aplicadas
- RLS/policies
- REST health
- auth/config relevante

Ambientes
- local
- Preview/produção
- Profile Extension
- Scr Extension (deve continuar sem Supabase)
- worker (deve continuar sem Supabase)
```

Não exibir chaves.

## 6. Gate de autorização

### Pode ser feito sem autorização extra

- leitura;
- introspecção;
- health check;
- diff de schema;
- dry-run;
- backup local somente se já houver confirmação explícita do projeto lido e a operação for somente leitura;
- testes;
- build;
- configuração local reversível de teste que não exponha secret.

### Exige autorização explícita

- `db push`;
- qualquer DDL;
- RLS/policy;
- import/backfill;
- escrita em dados reais;
- troca de produção;
- deploy;
- alteração de secrets/credentials;
- exclusão/pausa do projeto de origem.

## 7. Estratégia recomendada

### Fase A — Descobrir o estado real

1. identificar origem efetivamente usada;
2. identificar destino;
3. validar REST (`/rest/v1/...`) e Auth;
4. introspectar schema;
5. comparar migrations versionadas × migrations aplicadas;
6. comparar contagens e integridade;
7. registrar divergências.

Se o destino estiver vazio/incompleto, tratar como tal; não culpar cache sem prova.

### Fase B — Preparar artefatos

1. backup lógico dos dados da origem;
2. backup/schema administrativo quando disponível;
3. checksum;
4. script de importação em dry-run;
5. lista de colunas geradas;
6. ordem de dependências/FKs;
7. mapa de índices;
8. mapa de RLS/policies;
9. plano de rollback.

Nenhum backup entra no Git.

### Fase C — Aplicar schema (autorização)

- aplicar migrations na ordem real;
- validar funções/triggers/índices/FKs;
- validar RLS/policies;
- regenerar/validar tipos conforme mecanismo do projeto;
- comprovar REST 200 antes de importar dados.

### Fase D — Importar dados (autorização)

- preservar IDs;
- remover colunas geradas do payload;
- usar lotes;
- idempotência;
- registrar novos/ignorados/erros;
- não normalizar valores de domínio sem regra explícita;
- validar FKs;
- comparar contagens/distribuições/checksums.

### Fase E — Homologar localmente

Trocar apenas configuração local de teste para o destino e validar:

- sessão/auth;
- Dashboard;
- Empresas;
- Contatos;
- paginação/filtros;
- edição;
- Oportunidades;
- Negócios;
- Interações;
- Tarefas;
- import/export;
- modelos;
- Profile Extension;
- scripts de leitura;
- typecheck;
- build;
- suítes pertinentes.

### Fase F — Virada

Somente após homologação:

1. confirmar janela;
2. manter origem intacta;
3. atualizar ambiente publicado;
4. atualizar Profile Extension se houver host/config fixa;
5. smoke test vivo;
6. observar erros;
7. manter rollback imediato.

## 8. Autenticação desejada após migração

A migração não deve degradar UX com logins repetitivos.

### Web/SSR

Confirmar stack atual. Se o app for SSR com Supabase Auth, preferir o mecanismo oficial de sessão em cookies/PKCE compatível com o framework e refresh automático. Não autorizar por `getSession()` sem validação adequada quando o dado vier de storage compartilhado.

### Browser client

Manter `persistSession` e `autoRefreshToken` quando compatível com a arquitetura atual.

### Profile Extension

Reutilizar sessão Supabase válida. Tokens nunca em `storage.sync`, logs ou content scripts quando puderem permanecer no contexto confiável da extensão.

### Worker LinkedIn

A autenticação do LinkedIn é independente do Supabase. Reutilizar perfil Playwright dedicado persistente depois de login humano inicial.

A meta é: **sessão longa + refresh automático + reautenticação apenas quando realmente expirar/revogar**.

## 9. RLS

Não replicar policy histórica apenas porque existe.

Na virada:

- confirmar políticas vivas da origem;
- confirmar modelo de usuário desejado;
- validar leitura/escrita como usuário autenticado;
- validar que anônimo falha quando essa for a regra;
- nunca usar `service_role` para mascarar policy quebrada.

Alteração de RLS é tarefa sensível e separadamente autorizada.

## 10. Validação de dados

Comparar origem × destino:

- contagem por tabela;
- IDs;
- FKs órfãs;
- nulos inesperados;
- status/prioridades/etapas;
- duplicidades sob índices únicos;
- datas;
- colunas geradas;
- histórico;
- amostra de registros;
- checksum quando praticável.

Não somar entidades comerciais diferentes para "bater total".

## 11. Extensões e worker

### Profile Extension

Pode exigir:

- host permission;
- URL do projeto;
- publishable key/config pública;
- sessão/auth;
- RLS.

### Scr Extension

Não deve ganhar conexão com Supabase por causa da migração.

### Worker

Não deve ganhar conexão com Supabase.

## 12. Performance

Migrar de plano/projeto pode melhorar capacidade, mas não corrige por si só:

- tabelas inteiras baixadas para agregação;
- joins feitos no cliente;
- payloads excessivos;
- consultas N+1;
- índices ausentes.

Após estabilizar a migração, medir gargalos e otimizar causa-raiz.

Não misturar refatoração grande de performance com a janela de migração.

## 13. Rollback

Antes da virada:

- guardar configuração antiga em gestor seguro;
- manter origem operacional;
- não apagar origem;
- ter instrução de rollback testada;
- saber exatamente quais envs/hosts retornar.

Em falha crítica:

1. restaurar configuração anterior;
2. redeploy somente com autorização;
3. validar CRM;
4. registrar dados escritos no destino durante a janela para reconciliação.

## 14. Critério de conclusão

A migração só está concluída quando houver evidência de:

- origem/destino confirmados;
- schema correto;
- migrations aplicadas verificadas;
- REST/Auth funcionando;
- RLS validada;
- dados reconciliados;
- CRM local homologado;
- Profile Extension validada;
- Scr Extension/worker sem regressão arquitetural;
- testes/typecheck/build aprovados;
- ambiente publicado validado;
- rollback disponível;
- `git status` conhecido.

## 15. Regra final

> **Não repetir o erro de confundir documentação com realidade. Primeiro introspectar, depois planejar, depois autorizar, depois aplicar, depois provar.**
