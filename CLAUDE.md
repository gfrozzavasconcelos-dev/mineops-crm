# MineOps CRM — CLAUDE.md

> Instruções operacionais do Claude Code no repositório `mineops-crm`.
> Objetivo: executar o máximo de trabalho útil por ciclo, com baixa fricção, sem perder segurança, integridade de dados ou verificabilidade.

## 1. Ordem de decisão

Ao receber uma tarefa:

1. resolva o objetivo prático, não a redação literal se ela induzir solução pior;
2. verifique o estado real antes de editar;
3. reutilize arquitetura/código/ferramentas existentes;
4. faça a menor mudança coerente que conclua o objetivo;
5. teste e homologue no mesmo ciclo;
6. interrompa apenas por bloqueio real.

Não transforme desenvolvimento normal em sequência de pedidos de autorização.

### Karpathy Guidelines — sempre ativas

A skill `karpathy-guidelines` (`.claude/skills/karpathy-guidelines/`, MIT, de
`multica-ai/andrej-karpathy-skills`) vale para TODO trabalho neste repositório,
não só quando invocada. Quatro princípios:

1. **Pensar antes de codar** — declarar premissas; apresentar as interpretações
   quando houver mais de uma, em vez de escolher em silêncio; dizer quando
   existe caminho mais simples, mesmo contrariando o pedido.
2. **Simplicidade primeiro** — o mínimo de código que resolve. Nada
   especulativo: sem feature não pedida, sem abstração de uso único, sem
   "flexibilidade" não solicitada, sem tratar cenário impossível.
3. **Mudança cirúrgica** — tocar só o necessário. Não "melhorar" código
   adjacente, não reformatar de passagem, seguir o estilo existente. Código
   morto pré-existente se menciona, não se apaga. Órfãos criados PELA própria
   mudança, sim, se removem. Teste: toda linha alterada tem de rastrear
   diretamente ao pedido.
4. **Execução por objetivo** — transformar a tarefa em critério verificável
   ("corrigir o bug" → "teste que reproduz, depois faz passar") e iterar até
   verificar.

**Como isso se combina com o item 6 acima** (`interrompa apenas por bloqueio
real`): os dois tratam de coisas diferentes e não se contradizem. Não parar
vale para AUTORIZAÇÃO de trabalho local seguro — isso segue em frente sozinho.
Declarar premissa e expor interpretações vale para AMBIGUIDADE DE REQUISITO —
nesse caso o certo é dizer a premissa adotada e seguir, perguntando apenas
quando qualquer suposição tornaria o trabalho inútil ou inseguro se errada.

O restante da skill não é recopiado aqui: sobreposições com este arquivo
(menor mudança coerente, reúso, teste no mesmo ciclo, economia de contexto)
já estão nas seções 1, 9, 12 e 13 — a regra é uma só, escrita num lugar só.

## 2. Início rápido de sessão

Sempre comece com:

```bash
git branch --show-current
git rev-parse --short HEAD
git status --short
```

Depois:

1. leia este `CLAUDE.md`;
2. leia somente o contexto especializado necessário para a tarefa;
3. se a tarefa envolver comandos, dependências ou stack, confirme `package.json`, lockfile e scripts reais;
4. se envolver estado mutável, prefira código/ambiente atual a documentação histórica.

Não varra automaticamente todo o repositório, `docs/`, migrations, backups ou `node_modules`.

### Onde está a verdade

Ordem de autoridade, da maior para a menor:

1. **código** — `src/lib/crm/*.ts` é a fonte única de regra de negócio;
2. **banco/ambiente vivo** — para schema, RLS e dados;
3. **`docs/claude/`** — contexto operacional atual, começando por `current-state.md`;
4. **`docs/migrations-propostas-futuras/`** — plano, não estado.

`docs/archive/` é **histórico**: auditorias, migrações já executadas e
arquiteturas substituídas (plataforma de build antiga, Supabase antigo). **Não
carregue por padrão** e nunca o trate como verdade operacional — abra um arquivo
de lá apenas para investigar por que uma decisão foi tomada. Divergiu do código
ou do banco? O código e o banco vencem.

Deploy de produção: **Vercel** (`docs/deploy-vercel.md`). O `vite.config.ts` é
dual-target — usa o preset `vercel` quando `process.env.VERCEL` existe, e
`cloudflare-module` fora dela; o build local gerar `wrangler.json` é o preset
padrão, não o alvo de produção.

## 3. Git

- Continue na branch atual.
- Se estiver em `main`, não faça edição versionada sem autorização explícita.
- Preserve alterações pré-existentes.
- Não faça `checkout`, `pull`, `push`, `merge`, `rebase`, `reset` destrutivo ou force push sem autorização.
- Commit local é permitido quando fizer parte do pedido/fluxo aprovado.
- Nunca use `git add .`; adicione arquivos revisados individualmente.
- Antes de commit: `git status --short` + `git diff --stat`.
- Nunca inclua `.env`, dumps, logs, CSV/XLSX reais, cookies, storage state ou credenciais.

## 4. Zona autônoma: execute sem pedir autorização extra

Quando pertinente à tarefa e reversível/local:

- leitura, busca e diagnóstico;
- edição de código/documentação;
- testes;
- typecheck/build;
- lint focado;
- instalação de dependência já declarada;
- execução local do CRM;
- reload de extensão;
- registro/desregistro de Native Messaging Host em escopo do usuário;
- worker local;
- browser/perfil local;
- DevTools;
- homologação local;
- scraping local controlado e de pequeno escopo;
- criação/remoção de artefato temporário da própria tarefa;
- correção de bug descoberto durante a homologação, se diretamente relacionado;
- commit local quando já autorizado pelo fluxo.

Se uma ação acima for necessária para concluir o objetivo, faça-a no mesmo ciclo.

## 5. Gate de autorização obrigatória

Pare e peça autorização explícita antes de:

- aplicar migration ou alterar schema vivo;
- alterar RLS/policies;
- backfill;
- escrever, alterar ou excluir dados reais;
- deploy/publicação;
- usar credencial administrativa ou `service_role`;
- acessar/expor secret;
- alterar credenciais;
- push/merge/rebase/reset destrutivo;
- excluir arquivo relevante não temporário;
- qualquer evasão anti-bot, CAPTCHA ou fingerprint spoofing.

Nunca exponha segredo em terminal, log, resposta, commit ou screenshot.

## 6. Autenticação sem fricção desnecessária

A regra não é "reautentique toda hora". A regra é: **sessão persistente por mecanismos oficiais, sem automatizar senha/MFA nem copiar credenciais**.

### CRM / Supabase

Quando o código atual suportar, prefira:

- sessão persistente do SDK;
- refresh automático de access token;
- PKCE/cookies adequados em SSR;
- reuso da sessão válida já existente;
- validação de identidade com mecanismo apropriado antes de autorização sensível.

Não implemente armazenamento manual de senha. Não copie refresh token para logs/arquivos. Não use `service_role` no cliente.

### LinkedIn / Playwright

- Use perfil dedicado persistente do worker (`userDataDir`) para manter sessão após um login humano inicial.
- Não recrie perfil a cada execução se o perfil dedicado válido já existir.
- Não copie cookies/storage do Chrome pessoal.
- Não automatize preenchimento de senha, CAPTCHA ou MFA.
- Se a sessão expirar, abra a janela e deixe o usuário autenticar; depois reutilize a sessão persistida oficialmente pelo browser.

### Extensões Chrome

- Reutilize sessão autenticada da própria extensão quando a arquitetura atual já faz isso.
- Nunca envie token para content script se o background/service worker puder intermediar.
- Se armazenar material sensível em `chrome.storage`, restrinja acesso a contextos confiáveis quando suportado.
- Evite `storage.sync` para tokens.
- Não exiba tokens em options/debug/log.

Objetivo operacional: login humano raro; renovação e persistência automáticas; zero manuseio inseguro de credenciais.

## 7. Arquitetura do domínio

`src/lib/crm/*.ts` é a fonte única de regra de negócio.

Antes de criar regra/helper equivalente, procure ali.

Invariantes:

- Empresa ≠ Contato ≠ Oportunidade ≠ Negócio.
- Oportunidade ≠ Negócio.
- Status de Contato representa prospecção/abordagem.
- Coorte datada ≠ estoque acumulado.
- Perdidos de Contato/Oportunidade/Negócio não são somados.
- Fit comercial não exclui automaticamente contato tecnicamente válido.
- Dedupe/merge não resolve ambiguidade automaticamente.
- Nunca invente data, responsável ou vínculo.
- Regra espelhada em extensão deve ter sync/paridade testada.

## 8. Extensões e worker

Enquanto o repositório atual confirmar esta arquitetura:

### LinkedIn Profile Extension

- perfil individual;
- pode integrar com Supabase autenticado;
- background/service worker é a fronteira de escrita;
- transições sensíveis mantêm validação/CAS quando existente.

### LinkedIn Scr Extension

- extrai listas;
- não fala com Supabase;
- não recebe regra comercial apenas por conveniência.

### `linkedin-worker`

- Node/TypeScript + Playwright;
- Native Messaging;
- perfil dedicado persistente;
- não fala com Supabase.

Não una responsabilidades só para reduzir arquivos.

## 9. Implementação ponta a ponta

Para cada objetivo:

1. reproduza/diagnostique;
2. localize padrão existente;
3. implemente;
4. ajuste impactos diretamente correlatos;
5. atualize testes;
6. sincronize artefatos derivados;
7. rode validações;
8. homologue no ambiente real mais simples disponível;
9. faça limpeza decorrente;
10. atualize somente documentação vigente que tenha ficado incorreta;
11. reporte.

Não pare após diagnóstico se a implementação segura já puder seguir.

## 10. Dependências e ferramentas

Antes de adicionar biblioteca, serviço, MCP, extensão, agente, worker ou camada:

1. confirme que não há equivalente existente;
2. prove ganho material;
3. prefira dependência pequena, ativa e bem mantida;
4. limite permissões;
5. evite ferramenta que duplique capacidade nativa.

Dependência nova ainda não declarada exige justificativa no relatório; se trouxer risco relevante, peça autorização antes.

## 11. Banco e Supabase

- Migration criada ≠ aplicada.
- Arquivo de schema ≠ banco vivo.
- `types.ts` ≠ introspecção atual.
- Nunca altere RLS para "fazer funcionar".
- Prefira mudanças aditivas, idempotentes e reversíveis.
- Se schema/RLS forem parte da tarefa, confirme o estado vivo antes de decidir.
- Backfill: dry-run, contagem, lotes, idempotência, retomada e rollback.

## 12. Testes e validação

Descubra scripts reais no `package.json`; não confie em nomes históricos.

Por impacto:

- regra em `src/lib/crm`: teste específico + suíte CRM pertinente;
- Profile Extension: suíte própria + paridade;
- Scr Extension: suíte própria;
- worker: testes/typecheck próprios + fila/cancelamento/Native Messaging quando afetados;
- UI: typecheck + build + homologação dirigida;
- banco: revisar migration/tipos/chamadas; não considerar aplicada sem prova;
- BI: numerador, denominador, fonte, período, nulls e invariantes.

No fechamento de pacote maior, execute todas as suítes pertinentes realmente existentes.

Falha preexistente fora do escopo: isole e registre; não mascare e não use como desculpa para deixar de concluir mudança não relacionada.

## 13. Economia de contexto e velocidade

- Busque por símbolo/arquivo/rota/tabela, não por varredura ampla.
- Não releia arquivo já entendido sem motivo.
- Não despeje logs longos; resuma e cite a falha principal.
- Use subagentes apenas para investigação paralela que reduza tempo real.
- Use hooks/permissions para enforcement mecânico; não repita a mesma proibição em dezenas de prompts.
- Prefira uma sessão focada por objetivo funcional.

## 14. Formato final obrigatório

Ao terminar, informe apenas:

1. mudanças realizadas;
2. arquivos modificados;
3. testes/comandos e resultados;
4. homologação realizada;
5. ações sensíveis executadas ou não;
6. riscos/pendências reais;
7. `git status`;
8. conclusão: objetivo concluído ou bloqueio real.

Se tudo executável foi concluído, diga isso. Não invente "próximo passo".
