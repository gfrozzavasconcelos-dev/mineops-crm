# Auditoria dos 14 blocos — 2026-08-06

> Estado auditado: branch `feature/ui-redesign`, HEAD `9ff5116`, 57 commits à
> frente de `main`. Produção (`main`) intacta.
>
> **Critério desta matriz:** existir domínio e teste NÃO é "concluído". Cada
> bloco é avaliado em cinco camadas independentes, e a mais fraca manda.

## Legenda das camadas

| Camada | O que significa |
|---|---|
| **D** Domínio | regra pura implementada e testada |
| **U** UI | existe tela/controle que o operador usa |
| **P** Persistência | o banco guarda o que a regra precisa |
| **V** Fluxo validado | exercitado de ponta a ponta, com evidência |
| **Pub** Publicado | está rodando em produção (`main` + deploy) |

`✔` pronto · `~` parcial · `✖` ausente · `—` não se aplica

---

## Matriz

### 1. Controle comercial e cadência

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ~ | ~ | ✖ |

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

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ✔ | ~ | ✖ |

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

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ~ | ✖ |

**Evidência.** `JornadaCelula` em Atividades (hoje/atrasadas e central) e
Tarefas; Interações auditável (canal "não informado", selo de data manual, selo
de sem responsável); `/duplicados`; `/atribuicao-assistida`; 6 telas novas de
indicadores.

**Lacuna.** Tarefa com 2+ contatos não mostra jornada (decisão, não falha).
Validação visual foi por estrutura de DOM, não por inspeção humana das telas.

**Próxima ação.** Revisão visual pelo operador antes do deploy.

---

### 4. Origem PRM Minitab

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ✔ | ✔ | ✖ |

**Evidência.** `FONTE_PRM_MINITAB` em `constants.ts`, `OrigemLeadBadge`,
`/origem-prm` com filtro server-side, card no Dashboard, exibição somente
leitura no painel da extensão (confirmado no Chrome: `origemSomenteLeitura:
true`). `contatos.fonte` já existe e é preenchida.

**Lacuna.** O selo degrada para texto se o SVG faltar — o **asset oficial da
Minitab ainda não foi fornecido**.

**Próxima ação.** Obter o asset (está no checklist de deploy).

---

### 5. Áreas cumulativas e senioridade

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ✖ | ~ | ✖ |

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

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ~ | ~ | ✖ |

**Evidência.** `vinculoEmpresa.ts` classifica em confirmada / provável /
possível / ambígua / não encontrada, com evidências e até 3 candidatos. Só
**chave estrita** ou **alias confirmado por humano** vinculam automaticamente;
qualquer candidato plausível bloqueia a criação de empresa nova
(`arriscadoCriarNova`). Nenhum `from("empresas").insert` na importação sem
decisão — confirmado por busca.

**Lacuna.** `ALIASES_EMPRESA_CONFIRMADOS` está **vazio** nos dois lados (CRM e
extensão): o mecanismo existe, a lista não. Proposta C daria persistência a
esses aliases em vez de exigir edição de código.

**Bloqueio.** Proposta C.

**Próxima ação.** Autorizar C, ou popular a lista manualmente se forem poucos.

---

### 7. CSV da extensão Scr

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ✔ | ✔ |

**Evidência.** Ordem e nomes de coluna exatos; `Prioridade = Média`; sem
`Observações`; `Serviço/Produto = SIMUL8`; `Status abordagem = Não abordado`;
UTF-8 com BOM. `Área` e `Senioridade` saem preenchidas por `regra-crm.js`, com
bloco **gerado** do CRM e equivalência provada em `simul8ScrSync.test.ts`.
Validado ao vivo (Klabin, 1826 leads).

**Este é o único bloco publicado e validado de ponta a ponta.**

---

### 8. Filtro semântico (Scr)

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ✔ | ✔ |

**Evidência.** `semantica.js` com 19 grupos multilíngues, preset SIMUL8 por
referência de grupo, classificação Incluído / Revisar / Excluído, nenhuma
exclusão silenciosa (tudo com motivo). 150 testes.

---

### 9. Reconhecimento de contatos

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ✔ | ✖ |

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

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ✔ | ✖ |

**Evidência.** Quatro blocos gerados, cada um com teste de defasagem:
`STATUS_CONTATO`, `AREA_CONTATO`, `CADENCIA_CONTATO`, `MODELO_COMERCIAL`
(+ `CRM_REGRA` na Scr). Editar qualquer um à mão quebra o teste. A régua de
cadência divergia (`"Não aceitou"` faltava) e foi corrigida em `4e17d2c`.

**Lacuna.** Nenhuma conhecida. Este bloco está sólido.

---

### 11. Duplicados

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | ✖ | ~ | ✖ |

**Evidência.** `duplicados.ts` (union-find, 19 testes: nome sozinho não agrupa,
sufixo geracional não agrupa, acento normalizado, conflito impede confirmação);
`/duplicados` com comparação lado a lado, evidências, conflitos, principal
sugerido e impacto simulado; 12 testes travando que a tela não grava.

**Lacuna.** "Não são duplicados" é **estado local da sessão** — some ao
recarregar. Mesclagem não existe. Empresas suspeitas **não** são detectadas
(só contatos).

**Bloqueio.** Proposta D (persistir decisões) e E (merge transacional).
Contrato de D especificado abaixo.

---

### 12. Indicadores e contadores

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | ✔ | — | ~ | ✖ |

**Evidência.** Cards de empresa e de contato com paridade testada; os três
conjuntos de abordagem **particionam** os status oficiais (teste); apresentação
/ convite / conexão fora de "confirmada"; erro nunca vira zero (`KpiCard` tem
estado de erro próprio).

**Lacuna deliberada.** Indicadores derivados de `interacoes` (interação canônica
vs. fallback de status) **não** foram criados: só seriam calculáveis sobre a
página carregada. Depende da proposta B.

---

### 13. Segurança e implantação controlada

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | — | ✔ | ~ | ✖ |

**Evidência.** RLS exige autenticação; `service_role` nunca no cliente; nenhuma
credencial no repositório; gravação da extensão bloqueada por flag; `.gitignore`
protege handoff e `.env`. **Corrigido nesta rodada** (`87f1090`): 401 que não é
de sessão deixou de deslogar o operador.

**Lacuna crítica.** A senha do CRM foi exposta no chat **duas vezes** e não foi
rotacionada. Nenhum deploy foi feito desde o início desta linha de trabalho — 57
commits não publicados.

**Próxima ação.** Rotacionar a senha. Depois, checklist de deploy.

---

### 14. Caveman permanente

| D | U | P | V | Pub |
|---|---|---|---|---|
| ✔ | — | ✔ | ✔ | ✔ |

**Evidência.** `~/.claude/skills/caveman/SKILL.md` instalada, regra permanente em
`~/.claude/CLAUDE.md`, memória `caveman-sempre-ativo.md`. Ativa desde a
instalação, incluindo esta resposta.

---

## Resumo por camada

| Bloco | D | U | P | V | Pub |
|---|---|---|---|---|---|
| 1 controle comercial | ✔ | ✔ | ~ | ~ | ✖ |
| 2 verificações | ✔ | ✔ | ✔ | ~ | ✖ |
| 3 visualização | ✔ | ✔ | — | ~ | ✖ |
| 4 origem PRM | ✔ | ✔ | ✔ | ✔ | ✖ |
| 5 áreas/senioridade | ✔ | ✔ | ✖ | ~ | ✖ |
| 6 importação/empresas | ✔ | ✔ | ~ | ~ | ✖ |
| 7 CSV Scr | ✔ | ✔ | — | ✔ | ✔ |
| 8 filtro semântico | ✔ | ✔ | — | ✔ | ✔ |
| 9 reconhecimento | ✔ | ✔ | — | ✔ | ✖ |
| 10 sincronização | ✔ | ✔ | — | ✔ | ✖ |
| 11 duplicados | ✔ | ✔ | ✖ | ~ | ✖ |
| 12 indicadores | ✔ | ✔ | — | ~ | ✖ |
| 13 segurança | ✔ | — | ✔ | ~ | ✖ |
| 14 Caveman | ✔ | — | ✔ | ✔ | ✔ |

**Leitura honesta:** domínio e UI estão praticamente completos. O que trava o
projeto não é código — é **persistência** (3 propostas de banco não autorizadas)
e **publicação** (57 commits fora de produção).

---

## Contrato futuro — Proposta D ("não são duplicados")

Especificado aqui; **nenhuma migration criada**.

### Por que a decisão precisa ser persistida

Hoje a decisão vive num `Set` em memória. O operador percorre 40 grupos, marca
30 como "não são duplicados", recarrega a página e recomeça do zero. Na prática
a tela só é usável numa sessão única e ininterrupta — o que garante que a
higiene da base nunca vai acontecer.

### Forma

```sql
create table public.duplicados_decisoes (
  id            uuid primary key default gen_random_uuid(),
  entidade      text not null check (entidade in ('contato','empresa')),
  registro_a    uuid not null,
  registro_b    uuid not null,
  decisao       text not null check (decisao in ('nao_sao_duplicados','sao_duplicados')),
  motivo        text,
  decidido_por  uuid not null references public.responsaveis(id),
  decidido_em   timestamptz not null default now(),
  versao_regua  text not null,
  constraint duplicados_decisoes_par_ordenado check (registro_a < registro_b)
);
create unique index duplicados_decisoes_par_uidx
  on public.duplicados_decisoes (entidade, registro_a, registro_b);
```

### Decisões de desenho

- **par, não grupo.** O grupo é derivado (union-find) e muda quando um contato
  novo entra. Uma decisão sobre um grupo inteiro perderia o sentido no dia
  seguinte; uma decisão sobre o par "A não é B" continua válida;
- **`registro_a < registro_b`** com constraint: sem ordenação canônica, "A vs B"
  e "B vs A" seriam duas linhas e a segunda escaparia da unicidade;
- **`decidido_por` obrigatório.** Decisão sem autor não é auditável — e é o mesmo
  princípio que já bloqueia interação sem responsável;
- **`versao_regua`.** A régua de detecção muda (limiar de similaridade, chaves
  consideradas). Uma decisão tomada sob a régua antiga pode não fazer sentido sob
  a nova; guardar a versão permite reavaliar em vez de confiar cegamente.

### Invalidação — o ponto mais delicado

Uma decisão "não são duplicados" **deixa de valer** quando o dado que a
sustentava muda. Exemplo real: dois contatos foram julgados pessoas diferentes
porque tinham e-mails diferentes; depois alguém corrige um e-mail e os dois
passam a ter o mesmo. A decisão antiga esconderia uma duplicata real.

Regra proposta: a decisão vale enquanto **as evidências e conflitos do par não
mudarem**. Guardar junto um resumo das evidências no momento da decisão
(`evidencias_hash`) e reapresentar o par quando o resumo atual divergir — com o
aviso de que a situação mudou desde a decisão anterior.

Isso **não** é auto-invalidação silenciosa: o par volta a aparecer com o
histórico visível, e o operador decide de novo.

### RLS

Mesma policy das demais tabelas (`auth.uid() is not null`). `decidido_por`
identifica o autor; a policy não segmenta por ele.

### O que NÃO entra em D

Mesclagem. `sao_duplicados` registra a intenção, mas executar o merge é a
proposta **E** — transacional, com reversão. Registrar a intenção sem poder
executá-la é útil (fila de trabalho) e seguro.
