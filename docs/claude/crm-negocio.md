# Contexto de negócio — MineOps CRM / SIMUL8 (EC Projetos)

> Referenciado por `CLAUDE.md`. Este documento é lido só quando a tarefa precisa
> de contexto comercial — não é necessário para tarefas puramente técnicas.

## [ATUAL] A EC Projetos e o SIMUL8

A EC Projetos é uma consultoria brasileira de infraestrutura, logística,
engenharia, estudos técnicos, estruturação de projetos e simulação operacional.
Atua comercialmente com o **SIMUL8** (Minitab), usado para modelar processos,
identificar gargalos, testar cenários, avaliar capacidade operacional, apoiar
decisões de CAPEX/OPEX e ramp-up, e simular operações antes de mudanças reais.

## [ATUAL] Setores-alvo

Mineração, siderurgia, fertilizantes, infraestrutura, logística, portos,
ferrovias, indústria pesada, energia, operações complexas.

## [ATUAL] Objetivo comercial do CRM

O CRM apoia a venda consultiva do SIMUL8: prospecção B2B, contatos
estratégicos, follow-up, priorização de leads, relacionamento com mineradoras
e industriais, geração de reuniões, controle de oportunidades,
acompanhamento por diretores. Comportamento próximo de Notion/HubSpot/
Pipedrive, adaptado ao contexto da EC Projetos — sistema interno útil e
evolutivo, não só uma interface bonita.

## [DECIDIDO] Princípios de venda consultiva

Sempre que houver dúvida entre algo visualmente bonito e algo operacionalmente
útil, priorizar o que melhora a rotina comercial real da equipe.

## [DECIDIDO] Priorização de perfis (régua comercial)

Classificação por cargo/área/senioridade — permite edição manual sempre.

**Alta prioridade** — cargo/área ligado a Operações, operação de mina, planta,
beneficiamento, manutenção, engenharia, projetos, CAPEX, planejamento,
serviços técnicos, melhoria contínua, performance operacional, confiabilidade,
automação, logística, supply chain, transformação digital/dados aplicados à
operação, otimização operacional, implantação de projetos, ramp-up — **e**
senioridade Diretor, Gerente, Gerente Sênior, Head, Superintendente,
Coordenador, Líder, Chefe de departamento, Supervisor relevante, ou
especialista sênior ligado a esses temas.

**Média prioridade** — relação técnica com o tema mas sem senioridade clara
(engenheiro de projetos/planejamento/manutenção, especialista de processos,
analista sênior de operações/melhoria contínua, especialista de dados/
automação/planejamento operacional).

**Baixa prioridade / descartar** — cargo ligado principalmente a RH, Jurídico,
Financeiro, Contabilidade, Comunicação, Marketing, ESG/HSE/meio ambiente
puro, administrativo genérico, assistente, técnico sem poder de decisão,
operador, estagiário, trainee, analista sem senioridade clara e sem relação
operacional.

### [ATUAL] Lacunas da implementação corrigidas em 2026-08-03

A implementação **não cumpria** a régua acima em 5 pontos. Descoberto ao
construir a triagem da prospecção em massa (`triagemProspeccao.ts`, módulo
removido na auditoria de 2026-09-10 — as correções de régua abaixo
permanecem em `classify.ts`/`areaClassifier.ts`, que são a implementação
vigente), medindo cargo por cargo contra o texto desta seção:

| Cargo                                                   | Antes     | Depois   | Causa                                                 |
| ------------------------------------------------------- | --------- | -------- | ----------------------------------------------------- |
| `Gerente de Manutenção`                                 | Média     | **Alta** | "manutenção" não existia em nenhum dicionário de área |
| `Gerente de Confiabilidade`                             | Média     | **Alta** | idem "confiabilidade"                                 |
| `Gerente de Logística` / `Supply Chain` / `Suprimentos` | Média     | **Alta** | idem "logística"/"supply chain"                       |
| `Gerente de Serviços Técnicos`                          | **Baixa** | **Alta** | dupla: área ausente + rebaixamento por "técnic"       |
| `Gerente de Performance Operacional`                    | Média     | **Alta** | "performance operacional" não existia                 |

Todos esses temas estão listados **explicitamente** como Alta prioridade no
texto acima, mas caíam em `fallback` → área `"Outro"` → prioridade `"Média"`.
Como não existe área oficial própria para manutenção/logística (ver `AREAS` em
`constants.ts`), o destino correto na taxonomia vigente é **Operações**;
"performance operacional" foi para **Melhoria Contínua**, pela mesma regra
explícita que manda "Operational Excellence" sempre cair lá.

**Segundo defeito, em `classificarContato`**: o rebaixamento por
`TECNICO = ["operador","técnico","tecnico"]` rodava **antes** da senioridade e
sem ressalva, então qualquer cargo contendo "técnic" virava `Baixa` — inclusive
`Diretor Técnico` e `Gerente de Serviços Técnicos`. A régua acima diz "técnico
**sem poder de decisão**", qualificado. Agora o rebaixamento só se aplica quando
o cargo **não** é de liderança nem especialista sênior.

Guardas confirmadas intactas: `Técnico de Manutenção` → Baixa,
`Operador de Máquinas` → Baixa, `Analista de RH` → Descartar,
`Estagiário de Engenharia` → Descartar, `Operational Excellence Manager` →
Melhoria Contínua. Caso residual aceito: `Diretor Técnico` → Média (não é mais
Baixa; "Técnico" sozinho não indica área, e Média é resposta honesta em vez de
chute).

Impacto: afeta a sugestão de prioridade no CRM, a importação de CSV e a triagem
da prospecção em massa. Nenhum dado existente foi reescrito — a classificação é
calculada no momento do uso. O bloco espelhado na extensão foi ressincronizado
(`npm run sync:extension-area`).

Implementação vigente da régua: `src/lib/crm/classify.ts`
(`classificarContato`) e `src/lib/crm/areaClassifier.ts`
(`inferirAreaContato`/`inferirAreaPorCargo`). A réplica desta régua para
extração multiempresa do LinkedIn (`chrome-extension-extrator/lib/classifier.js`,
pontuação 0-100 por senioridade + aderência funcional + poder de influência)
foi descontinuada junto com a extensão que a usava — ver
`docs/claude/extensao-linkedin.md`.

## [ATUAL] Uso estratégico do sistema

Evitar perda de leads por falta de acompanhamento; permitir acesso seguro
para diretores e equipe comercial; acompanhar evolução do funil de vendas.

## [FUTURO] Roadmap geral

Prioridades históricas de evolução (nem tudo implementado — confirmar estado
real no código antes de assumir que algo já existe):

1. Base operacional — cadastro de empresas/contatos, status de abordagem,
   prioridade, filtros e busca, observações comerciais.
2. Produtividade comercial — histórico de interações, tarefas/follow-ups,
   alertas de follow-up vencido, ações rápidas de status.
3. Gestão comercial — dashboard, indicadores de conversão, Kanban, funil de
   vendas, métricas por período.
4. Segurança e acesso — autenticação, perfis, permissões, proteção de rotas.
5. Integrações — importação/exportação CSV e extensão Chrome própria **já
   implementadas** (ver `docs/claude/importacao-exportacao.md` e
   `docs/claude/extensao-linkedin.md`); Google Sheets, Notion (além da
   importação pontual já feita), HubSpot e Gmail continuam `[FUTURO]`.

## [OBSOLETO] Perfis de autenticação originalmente desenhados

O CLAUDE.md antigo descrevia 4 perfis (Administrador, Diretor, Comercial,
Visualizador) com permissões detalhadas por perfil. Autenticação em si
existe (`src/lib/auth/AuthProvider.tsx`,
`src/integrations/supabase/auth-middleware.ts`, rotas `login.tsx`/
`esqueci-senha.tsx`/`redefinir-senha.tsx`), mas **não foi confirmada nesta
reorganização** a existência de permissão por perfil diferenciada (RLS
hoje é aberta — ver `docs/claude/supabase-e-migrations.md`). Não presumir
que os 4 perfis estão implementados como descrito sem checar o código.
