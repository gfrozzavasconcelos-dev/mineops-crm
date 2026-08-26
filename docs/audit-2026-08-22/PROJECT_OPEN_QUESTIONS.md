# Informações não confirmadas e decisões pendentes (auditoria 2026-08-22)

## Não confirmado — precisa de verificação viva

| Informação | Por que não foi confirmada | Onde/como confirmar | Risco de assumir errado |
|---|---|---|---|
| RLS `auth.uid() IS NOT NULL` está de fato ativa em produção agora | Só documentação narra um teste REST passado; nenhuma conexão viva nesta sessão | `curl` com anon key contra `biwzcyeziuggvnsvyyks.supabase.co/rest/v1/contatos` esperando array vazio/erro | Alto se assumir aberta e não estiver — mas o inverso (assumir fechada e não estar) também é grave |
| Quais das ~8 migrations "NÃO APLICADA" estão de fato aplicadas | Headers auto-admitidamente não confiáveis; só o `types.ts` gerado e docs sugerem que sim | `supabase migration list` contra o projeto real, ou query direta ao `information_schema` | Reaplicar uma migration já aplicada pode quebrar (coluna já existe) ou, se não aplicada, o código pode estar assumindo uma coluna inexistente |
| Backfill SIMUL8/Guilherme foi de fato executado contra produção | Só narrativa em `current-state.md` | Query real: `select count(*) from contatos where 'SIMUL8' = any(servicos_produtos)` | Baixo-médio — se não executado, `servicos_produtos` pode estar incompleto |
| Deploy real em `crm.ecprojetos.com.br` via Vercel | Só mencionado em doc, não verificado nesta sessão | Checar painel Vercel / DNS real | Baixo — não afeta desenvolvimento local |
| `linkedin-worker` — `npm run typecheck` passa | Não executado nesta auditoria (fora do escopo explícito de comandos pedidos) | `cd linkedin-worker && npm run typecheck` | Baixo |
| Causa exata dos 4 testes flaky em `orchestrator.test.ts` | Padrão de timing sugere `setTimeout` curto, não uma investigação a fundo do código | Rodar de novo com timeouts maiores, ou trocar por polling orientado a evento | Baixo — mas reduz a confiança do gate de testes do worker se ele entrar em CI |
| RLS diferencia usuários de alguma forma (roles/claims) | Código e policy mostram nenhuma diferenciação, mas não há acesso à sessão real de nenhum usuário específico | Login real com 2 contas diferentes e comparar acesso | Baixo — decisão já documentada como deliberada (sem RBAC) |

## Decisões de produto ainda abertas (não são bugs)

| Decisão | Contexto | Por que o código não decide sozinho |
|---|---|---|
| Deletar `src/lib/crm/linkedinResolucao.ts` | Confirmado morto, testado como tal | CLAUDE.md exige autorização explícita para excluir arquivo relevante |
| O que fazer com `historico_transicoes_status.contato_id ON DELETE CASCADE` | Contradiz o propósito documentado da tabela | Requer decisão: mudar para SET NULL (preserva histórico órfão) ou aceitar a perda como intencional |
| Deletar/linkar/manter as 3 rotas órfãs | Encontradas, funcionais, mas sem link de entrada | Pode ser proposital (acesso só por bookmark) ou esquecimento — só o time sabe |
| Aplicar `npm audit fix` nas 2 vulnerabilidades HIGH | Fix disponível | Fora do escopo desta auditoria read-only; requer autorização para alterar `package-lock.json` |
| Consolidar as inconsistências visuais menores em componentes compartilhados | 4 achados pequenos catalogados | Trabalho de UI, não uma correção de bug |

## O que esta auditoria NÃO cobriu a fundo (por escopo, não por esquecimento)

- Profiling de performance de renderização das telas Interações/Importação/Modelos/Configurações (mapeadas, não profiled).
- Conteúdo de `.env`/`.env.local` (nunca deveria ser lido).
- Verificação viva de qualquer estado de banco de dados real (só código/migrations/docs).
- Auditoria de acessibilidade WCAG completa (fora do pedido original desta sessão específica).
- Deploy/CI de `linkedin-worker` (não tem workflow próprio confirmado).
