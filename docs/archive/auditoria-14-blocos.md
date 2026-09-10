# Auditoria dos 14 blocos — 2026-08-06

> Estado auditado: branch `feature/ui-redesign`, HEAD `88361ef`, 62 commits à
> frente de `main`. Produção (`main`) intacta.
>
> Atualizado em 2026-08-06, após **validação em navegador controlado** (perfil
> temporário, 21 telas exercitadas com dados reais, somente leitura).
>
> **Critério desta matriz:** existir domínio e teste NÃO é "concluído". Cada
> bloco é avaliado em cinco camadas independentes, e a mais fraca manda.

## Legenda das camadas

| Camada               | O que significa                            |
| -------------------- | ------------------------------------------ |
| **D** Domínio        | regra pura implementada e testada          |
| **U** UI             | existe tela/controle que o operador usa    |
| **P** Persistência   | o banco guarda o que a regra precisa       |
| **V** Fluxo validado | exercitado de ponta a ponta, com evidência |
| **Pub** Publicado    | está rodando em produção (`main` + deploy) |

`✔` pronto · `~` parcial · `✖` ausente · `—` não se aplica

---

## Matriz

### 1. Controle comercial e cadência

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ~   | ~   | ✖   |

**Evidência.** `modeloComercial.ts` (derivação completa), `situacao.ts` (D9),
`atividades.ts` (cadência), `cadenciaSync.test.ts` (16×16 transições CRM ↔
extensão). Jornada visível em Contatos, Empresa, Alta prioridade, Atividades,
Tarefas e no painel da extensão.

**Lacuna.** A cadência depende de `interacoes`, que tem **0 linhas ligadas a
contato**. Todo o modelo hoje é derivado do status legado — a camada P está
parcial não por falta de coluna, mas por falta de dado. O fluxo de gravação
nunca foi exercitado (bloco 13).

**Bloqueio.** Proposta F (idempotência) antes de liberar escrita em volume.

**Próxima ação.** Autorizar F; depois exercitar registro num contato de teste.

---

### 2. Verificações de aceite

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ✔   | ~   | ✖   |

**Evidência.** `verificacoesAceite.ts` (2 verificações: +2 dias, +7 dias, nenhuma
terceira), `montarPatchVerificacaoAceite` extraído e testado, 4 garantias
estáticas de que só a ação explícita incrementa, coluna aplicada (migration
`20260715130000`), `VerificacoesSemAceiteSection` com "Convite aceito" e
"Reativar acompanhamento". Extensão tem a mesma régua e a mesma trava de
concorrência (`.eq("verificacoes_convite", contagemAtual)`).

**Lacuna.** Nenhum contato na base tem `verificacoes_convite >= 2` — a categoria
especial nunca foi exercida com dado real.

**Bloqueio.** Nenhum técnico; é uso.

**Próxima ação.** Verificar quando o primeiro contato atingir o limite.

---

### 3. Visualização operacional

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ~   | ✖   |

**Evidência.** `JornadaCelula` em Atividades (hoje/atrasadas e central) e
Tarefas; Interações auditável (canal "não informado", selo de data manual, selo
de sem responsável); `/duplicados`; `/atribuicao-assistida`; 6 telas novas de
indicadores.

**Validação em navegador (2026-08-06).** 21 telas carregadas com dados reais:
nenhum `pageerror`, nenhuma rolagem horizontal da página, nenhum botão sem nome
acessível, nenhum input sem label, foco alcançável por teclado e com anel
visível. Estados de carregando/erro/vazio distintos em todas.

**Lacuna.** Tarefa com 2+ contatos não mostra jornada (decisão, não falha). A
validação cobriu estrutura, acessibilidade e comportamento — **não** julgamento
estético nem se os números fazem sentido para o negócio.

**Próxima ação.** Revisão visual pelo operador antes do deploy (item 1.3 do
checklist).

---

### 4. Origem PRM Minitab

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ✔   | ✔   | ✖   |

**Evidência.** `FONTE_PRM_MINITAB` em `constants.ts`, `OrigemLeadBadge`,
`/origem-prm` com filtro server-side, card no Dashboard, exibição somente
leitura no painel da extensão (confirmado no Chrome: `origemSomenteLeitura:
true`). `contatos.fonte` já existe e é preenchida.

**Lacuna.** O selo degrada para texto se o SVG faltar — o **asset oficial da
Minitab ainda não foi fornecido**.

**Próxima ação.** Obter o asset (está no checklist de deploy).

---

### 5. Áreas cumulativas e senioridade

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ✖   | ~   | ✖   |

**Evidência.** `areaClassifier.ts`, `explicarClassificacaoCargo.ts`
(confiança, evidências, ambiguidade, `areasNaoPersistidas`), senioridade
inferida e editável (inclusive na extensão, commit `cab642b`). **Corrigido nesta
rodada** (`9ff5116`): a página do contato agora marca em texto quais áreas
**não** estão salvas — antes `areasNaoPersistidas` não era consumido por
nenhuma tela.

**Lacuna — a maior deste bloco.** `contatos.area` é **singular**. Área adicional
não é persistida, não é exportada e **não é filtrável globalmente**. A UI hoje é
honesta sobre isso, mas a limitação continua inteira.

**Bloqueio.** Proposta A (`areas text[]` + GIN) — especificação pronta em
`ESPEC_A_AREAS.md`, não autorizada.

**Próxima ação.** Autorizar A.

---

### 6. Importação e vínculo de empresas

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ~   | ~   | ✖   |

**Evidência.** `vinculoEmpresa.ts` classifica em confirmada / provável /
possível / ambígua / não encontrada, com evidências e até 3 candidatos. Só
**chave estrita** ou **alias confirmado por humano** vinculam automaticamente;
qualquer candidato plausível bloqueia a criação de empresa nova
(`arriscadoCriarNova`). Nenhum `from("empresas").insert` na importação sem
decisão — confirmado por busca.

**Novo nesta rodada.** `avaliarVinculoEmpresa` devolvia TODOS os candidatos (12
num caso de teste). Agora corta em 3 na EXIBIÇÃO — a decisão continua vendo o
conjunto inteiro, então uma disputa entre 12 continua "ambígua". Lista longa não
ajuda a decidir. 19 testes novos cobrem a integração importação ↔ vínculo ↔
duplicidade ↔ alias.

**Lacuna — persistência de alias continua ausente.** `ALIASES_EMPRESA_CONFIRMADOS`
está **vazio** nos dois lados. Nesta rodada foi entregue a tela de CANDIDATOS a
alias (`/duplicados › Candidatos a alias`), somente leitura, com evidência e
recomendação — mas **confirmar não persiste nada**. O mecanismo existe, a lista
continua vazia, e o operador segue refazendo o vínculo manual.

**Preview validado em navegador com CSV sintético (2026-08-06)**, sem confirmar
importação: 5 novos, 2 empresas existentes reconhecidas, 2 empresas novas
nomeadas antes de criar, "Cargos com área adicional que NÃO será salva: 1".

**Defeito corrigido nesta rodada** (`88361ef`): o cabeçalho da tela prometia que
"empresas não cadastradas são criadas e vinculadas AUTOMATICAMENTE" — o oposto
do que o código faz. Uma tela que promete automatismo faz o operador confirmar
sem ler o resumo, que é justamente onde está a proteção.

**Observação de performance.** O preview leva 12–30 s com a base real: lê
contatos e empresas inteiros para deduplicar. Não é defeito (a deduplicação
precisa do universo), mas é o fluxo mais lento do sistema.

**Bloqueio.** Proposta C (`ESPEC_C_D_E_EMPRESAS.md`).

**Próxima ação.** Autorizar C. A tela consumidora já está pronta e testada.

---

### 7. CSV da extensão Scr

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ✔   | ✔   |

**Evidência.** Ordem e nomes de coluna exatos; `Prioridade = Média`;
`Serviço/Produto = SIMUL8`; `Status abordagem = Não abordado`; UTF-8 com BOM.
Validado ao vivo (Klabin, 1826 leads).

**Correção desta rodada — a matriz anterior estava errada aqui.** O CSV **não
tem** `Observações`, `Área` nem `Senioridade`. As duas últimas já estiveram lá,
preenchidas pela régua espelhada, e foram removidas em 2026-08-05: um valor no
CSV **vence** a inferência do CRM, então um espelho desatualizado congelaria a
classificação errada no banco. Sem as colunas, o CRM sempre recalcula com a
régua viva. `regra-crm.js` continua existindo e sincronizado
(`simul8ScrSync.test.ts`), mas serve à triagem dentro da extensão, não ao CSV.
Agora travado por teste que compara o array de cabeçalhos real.

**Este é o único bloco publicado e validado de ponta a ponta.**

---

### 8. Filtro semântico (Scr)

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ✔   | ✔   |

**Evidência.** `semantica.js` com 19 grupos multilíngues, preset SIMUL8 por
referência de grupo, classificação Incluído / Revisar / Excluído, nenhuma
exclusão silenciosa (tudo com motivo). 150 testes.

---

### 9. Reconhecimento de contatos

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ✔   | ✖   |

**Evidência.** `resolverContato.ts` decide o caminho operacional da extensão
(commit `98cb9a9`); paridade CRM ↔ extensão em 24 casos; desempate por nome
exato em slug colidido; troca de emprego não bloqueia; nome divergente bloqueia
sempre. **Validado em Chrome real** (2026-08-06): 5 formas de URL → mesmo
contato, `exact_linkedin`; slug inexistente → `not_found`; nome divergente →
`possible_match` com conflito. **Extração agora coberta por 23 fixtures**
(`bedade2`).

**Lacuna.** A extração não foi exercitada com sessão real do LinkedIn — as
fixtures cobrem as formas de DOM, não a página servida hoje.

---

### 10. Sincronização CRM ↔ extensão

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ✔   | ✖   |

**Evidência.** Quatro blocos gerados, cada um com teste de defasagem:
`STATUS_CONTATO`, `AREA_CONTATO`, `CADENCIA_CONTATO`, `MODELO_COMERCIAL`
(+ `CRM_REGRA` na Scr). Editar qualquer um à mão quebra o teste. A régua de
cadência divergia (`"Não aceitou"` faltava) e foi corrigida em `4e17d2c`.

**Lacuna.** Nenhuma conhecida. Este bloco está sólido.

---

### 11. Duplicados

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | ✖   | ~   | ✖   |

**Evidência — contatos.** `duplicados.ts` (union-find, 19 testes: nome sozinho
não agrupa, sufixo geracional não agrupa, acento normalizado, conflito impede
confirmação).

**Evidência — empresas `[NOVO nesta rodada]`.** `duplicadosEmpresas.ts` com
régua PRÓPRIA (29 testes): domínio corporativo, LinkedIn, sigla × extenso,
sufixo societário, Jaccard, erro de digitação e contenção. Três decisões que
evitam fundir cadastro legítimo — domínio genérico não é sinal; contenção é
sinal fraco; marcador de unidade (filial, planta, fertilizantes) vira conflito.
Comparação por baldes, nunca N².

**Tela.** `/duplicados` com três abas separadas (Contatos · Empresas ·
Candidatos a alias), cada uma montando só quando selecionada. 26 testes travando
que nenhuma delas grava.

**Lacuna.** "Não são duplicados/duplicadas" continua **estado local da sessão** —
some ao recarregar, agora nas duas abas. Mesclagem não existe para nenhuma das
duas entidades.

**Validação em navegador (2026-08-06).** As três abas exercitadas com dados
reais: contatos detectou 3 grupos; empresas detectou 2 grupos, ambos por
CONTENÇÃO (45 % — o sinal fraco), classificados como "possível" e nunca
confirmados, que é exatamente o comportamento projetado; aliases devolveu 0
candidatos com o aviso "Nada aqui é confirmado" visível antes da lista. Vínculos
de empresa em 4 consultas agregadas — sem N+1.

**Defeito corrigido nesta rodada** (`88361ef`): as abas Empresas e Aliases liam a
mesma tabela com query keys diferentes, e alternar entre elas rebaixava tudo.
Medido antes/depois: abrir Empresas = 1 consulta, ir para Aliases = 0, voltar =
0 (antes eram 3).

**Bloqueio.** Proposta D (persistir decisões, agora cobrindo contato E empresa) e
E (merge transacional, agora com E-1 contatos e E-2 empresas — ver
`ESPEC_C_D_E_EMPRESAS.md`). E-2 é a operação mais arriscada de todo o pacote:
uma empresa carrega a carteira inteira de contatos.

---

### 12. Indicadores e contadores

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | ✔   | —   | ~   | ✖   |

**Evidência.** Cards de empresa e de contato com paridade testada; os três
conjuntos de abordagem **particionam** os status oficiais (teste); apresentação
/ convite / conexão fora de "confirmada"; erro nunca vira zero (`KpiCard` tem
estado de erro próprio).

**Lacuna deliberada.** Indicadores derivados de `interacoes` (interação canônica
vs. fallback de status) **não** foram criados: só seriam calculáveis sobre a
página carregada. Depende da proposta B.

---

### 13. Segurança e implantação controlada

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | —   | ✔   | ~   | ✖   |

**Evidência.** RLS exige autenticação; `service_role` nunca no cliente; nenhuma
credencial no repositório; gravação da extensão bloqueada por flag; `.gitignore`
protege handoff e `.env`. **Corrigido nesta rodada** (`87f1090`): 401 que não é
de sessão deixou de deslogar o operador.

**Lacuna crítica.** A senha do CRM foi exposta no chat **duas vezes** e não foi
rotacionada. Nenhum deploy foi feito desde o início desta linha de trabalho —
**62 commits** não publicados. O insert real em `interacoes` continua sem
validação; o asset oficial da Minitab continua pendente.

**Próxima ação.** Rotacionar a senha. Depois, checklist de deploy.

---

### 14. Caveman permanente

| D   | U   | P   | V   | Pub |
| --- | --- | --- | --- | --- |
| ✔   | —   | ✔   | ✔   | ✔   |

**Evidência.** `~/.claude/skills/caveman/SKILL.md` instalada, regra permanente em
`~/.claude/CLAUDE.md`, memória `caveman-sempre-ativo.md`. Ativa desde a
instalação, incluindo esta resposta.

---

## Resumo por camada

| Bloco                                          | D   | U   | P   | V   | Pub |
| ---------------------------------------------- | --- | --- | --- | --- | --- |
| 1 controle comercial                           | ✔   | ✔   | ~   | ~   | ✖   |
| 2 verificações                                 | ✔   | ✔   | ✔   | ~   | ✖   |
| 3 visualização                                 | ✔   | ✔   | —   | ~   | ✖   |
| 4 origem PRM                                   | ✔   | ✔   | ✔   | ✔   | ✖   |
| 5 áreas/senioridade                            | ✔   | ✔   | ✖   | ~   | ✖   |
| 6 importação/empresas (alias sem persistência) | ✔   | ✔   | ~   | ~   | ✖   |
| 7 CSV Scr                                      | ✔   | ✔   | —   | ✔   | ✔   |
| 8 filtro semântico                             | ✔   | ✔   | —   | ✔   | ✔   |
| 9 reconhecimento                               | ✔   | ✔   | —   | ✔   | ✖   |
| 10 sincronização                               | ✔   | ✔   | —   | ✔   | ✖   |
| 11 duplicados (contatos **e** empresas)        | ✔   | ✔   | ✖   | ~   | ✖   |
| 12 indicadores                                 | ✔   | ✔   | —   | ~   | ✖   |
| 13 segurança                                   | ✔   | —   | ✔   | ~   | ✖   |
| 14 Caveman                                     | ✔   | —   | ✔   | ✔   | ✔   |

**Leitura honesta:** domínio e UI estão praticamente completos. O que trava o
projeto não é código — é **persistência** (propostas A, C, D, F não autorizadas)
e **publicação** (62 commits fora de produção).

Esta rodada reforçou o diagnóstico em vez de mudá-lo: as telas de revisão de
empresas e de candidatos a alias ficaram prontas e testadas, e as duas param no
mesmo lugar — não há onde gravar a decisão humana. C e D deixaram de ser
propostas para um consumidor hipotético: o consumidor está escrito.

---

## Contratos futuros — C, D e E

Movidos para `docs/chatgpt-handoff/ESPEC_C_D_E_EMPRESAS.md`, onde as três
passaram a cobrir contatos **e** empresas. O contrato de D (decisão por par
ordenado, invalidação por mudança de evidência) continua valendo, agora com
`entidade` discriminando contato de empresa.
