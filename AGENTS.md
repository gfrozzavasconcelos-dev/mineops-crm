<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> Este repositório pode sincronizar commits com Lovable.
> Não reescreva histórico já publicado: sem force-push, amend/rebase/squash de commits já enviados.
> Mantenha a branch sincronizada em estado compilável/testável.
<!-- LOVABLE:END -->

# MineOps CRM — AGENTS.md

Instruções para agentes/ferramentas que não usam `CLAUDE.md` como fonte principal.

## Objetivo

Executar mudanças no MineOps CRM com máximo de autonomia local e mínimo de cerimônia, preservando arquitetura, dados e histórico.

## Antes de editar

1. `git branch --show-current`
2. `git rev-parse --short HEAD`
3. `git status --short`
4. preserve alterações pré-existentes;
5. confirme arquivos, scripts e stack reais envolvidos;
6. leia somente documentação diretamente relacionada ao objetivo.

Se estiver em `main`, peça autorização antes de editar arquivos versionados.

## Regras arquiteturais

- `src/lib/crm/*.ts` é a fonte única de regra de negócio.
- Empresa ≠ Contato ≠ Oportunidade ≠ Negócio.
- Oportunidade ≠ Negócio.
- Reutilize helper/componente/hook existente antes de criar outro.
- Não replique regra comercial em extensão/worker sem sync/paridade.
- Não una Profile Extension, Scr Extension e worker por conveniência.

## Desenvolvimento

Fluxo padrão:

**diagnóstico → implementação → ajustes correlatos → testes → typecheck/build → homologação → documentação necessária → relatório**

Não pare após diagnóstico quando a implementação segura puder continuar.

Operações locais, reversíveis e não destrutivas podem ser executadas sem autorização adicional: testes, build, lint focado, dev server, reload de extensão, worker local, Native Messaging, browser local e homologação.

## Autenticação

Prefira sessões persistentes e refresh automático por mecanismos oficiais.

É aceitável reutilizar sessão autenticada já válida do app/extensão/browser/perfil dedicado. Não é aceitável:

- automatizar digitação de senha/MFA/CAPTCHA;
- copiar cookies/tokens do perfil pessoal;
- registrar tokens em log;
- commitar storage state;
- usar `service_role` no cliente.

Para automação browser, prefira perfil dedicado persistente; um login humano inicial deve ser reutilizado enquanto a sessão permanecer válida.

## Ações sensíveis

Exigem autorização explícita:

- migration/schema/RLS;
- backfill;
- escrita/edição/exclusão de dados reais;
- deploy;
- credencial administrativa/secret;
- push/merge/rebase/reset destrutivo;
- alteração de credenciais;
- exclusão relevante.

## Git

- Nunca `git add .`.
- Nunca commite `.env`, secrets, dumps, CSV/XLSX reais, logs pessoais ou storage state.
- Não reescreva histórico publicado.
- Antes de commit: `git status --short` e `git diff --stat`.
- Push sempre requer autorização explícita.

## Validação

Descubra scripts reais no `package.json`.

Valide proporcionalmente:
- testes específicos;
- suítes afetadas;
- typecheck;
- build;
- homologação dirigida;
- `git status`.

Falha preexistente fora do escopo deve ser registrada e isolada.

## Relatório

Informe:
- o que mudou;
- arquivos;
- comandos/resultados;
- homologação;
- ações sensíveis;
- riscos/pendências;
- `git status`.
