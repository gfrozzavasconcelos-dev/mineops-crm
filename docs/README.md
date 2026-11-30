# Documentação do MineOps CRM

| Diretório                       | O que é                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `claude/`                       | **Verdade atual.** Contexto operacional por área do CRM. Começa em `current-state.md`.                                           |
| `design/`                       | Referências visuais em uso.                                                                                                      |
| `migrations-propostas-futuras/` | Migrations **propostas e ainda não aplicadas** — plano, não histórico. Ver o README de lá antes de executar qualquer coisa.      |
| `deploy-vercel.md`              | **Deploy de produção (Vercel).** Verdade operacional — a produção NÃO é Cloudflare.                                              |
| `release-prep-2026-09-05.md`    | Preparação do release atual: migrations, envs, CSP, rollback e checklist de deploy.                                              |
| `archive/`                      | **Histórico.** Auditorias, migrações executadas e arquiteturas substituídas. Não é verdade operacional; ver `archive/README.md`. |

Regra: quando um documento divergir do código ou do banco vivo, **o código e o
banco vencem**. A fonte única de regra de negócio é `src/lib/crm/`.

O projeto consiste em um CRM com extensão de scraping por DOM como segunda opção para não usar API's, coletando dados como nome, cargo e URL do perfil. O .TXT gerado pode ser convertido em planilha .csv para inclusão dentro do CRM. 
