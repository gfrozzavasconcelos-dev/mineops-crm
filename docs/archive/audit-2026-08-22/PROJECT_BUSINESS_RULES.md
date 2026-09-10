# Regras de negócio e invariantes — MineOps CRM

## Contexto comercial

CRM B2B da EC Projetos para prospecção e venda consultiva do software SIMUL8 (simulação) a empresas de mineração/indústria/infraestrutura. Funil: mapear empresa → identificar contatos → abordar via LinkedIn → nutrir/agendar → Oportunidade → Negócio (proposta formal) → Ganho.

## Entidades (não confundir)

| Entidade     | Tabela                        | O que representa                                                                                                                                                                                                                         |
| ------------ | ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Empresa      | `empresas`                    | Conta-alvo. Tem status MANUAL (`STATUS_EMPRESA`, 10 valores) **e** uma situação DERIVADA dos contatos (nunca a mesma coisa).                                                                                                             |
| Contato      | `contatos`                    | Pessoa na empresa. Rastreia ABORDAGEM/prospecção (convite → conexão → nutrição/agendamento).                                                                                                                                             |
| Oportunidade | `oportunidades`               | Funil comercial INICIAL (`ETAPAS_FUNIL`, 9 estágios: Apresentação inicial enviada → ... → Negociação → Ganho/Perdido).                                                                                                                   |
| Negócio      | `negocios`                    | Proposta/negociação FORMAL, posterior a Oportunidade (`STATUS_NEGOCIO`, 10 valores, terminais "Ganha"/"Perdida" — note o "a" final, literal deliberadamente diferente de Oportunidade/Contato). N:N com Contato via `negocios_contatos`. |
| Tarefa       | `tarefas`                     | Ação agendada, pode vincular a N contatos (`tarefa_contatos`).                                                                                                                                                                           |
| Interação    | `interacoes`                  | Evento comercial logado (evento &gt; status &gt; ausente, hierarquia de confiança para `modeloComercial.ts`).                                                                                                                            |
| Histórico    | `historico_transicoes_status` | Trilha append-only de mudança de `contatos.status`.                                                                                                                                                                                      |

**Oportunidade vs. Negócio não são sinônimos** — dois funis, dois vocabulários, nunca unificados num "check" genérico (`indicadores.ts`).

## Máquina de estados — Contato (a mais importante)

```
Não conectado → Convite enviado → Conectado ─┬→ Em nutrição ──┐
                                              └→ Em agendamento ┼→ Agendado → Em proposta → Ganho
                                                                ┘
Perdido: alcançável de QUALQUER etapa, a qualquer momento.
```

- "Em nutrição" e "Em agendamento" são dois caminhos NÃO sequenciais a partir de "Conectado" — pode pular "Em nutrição" inteiramente.
- "Apresentação enviada" é legado (removido como destino selecionável em 2026-08-11), mas ainda reconhecido como origem e funde-se em "Em agendamento" (mesma cadência 7+7 dias).
- Aliases legados (`STATUS_ABORDAGEM_ALIASES`) normalizam valores antigos/CSV/Notion. "Respondeu"/"Em conversa" são deliberadamente NÃO mapeados (ambíguos) mas reconhecidos por nome em listas específicas — estratégia de dois níveis.
- `STATUS_ENCERRADO = ["Perdido","Sem interesse","Sem fit"]` — os dois últimos são rede de segurança transitória para dado legado pré-backfill.
- **Regra 2026-08-20**: "perder pressupõe abordagem prévia" — um contato perdido logo após "Convite enviado" já conta como "já abordado".

### Mecanismo de inferência acumulada (`ESTAGIOS_GARANTIDOS`, `indicadores.ts`) — sutil e crítico

Como `historico_transicoes_status` é append-only e incompleto (muitas transições reais nunca geraram uma linha), o funil acumulado usa 3 níveis de confiança:

- **Nível A/B (comprovado)**: existe uma linha real de histórico para o estágio (ou, só para "Conectado", qualquer status em `STATUS_IMPLICAM_CONECTADO`).
- **Nível C (inferido)**: sem linha real, mas o status ATUAL garante deterministicamente a passagem (tabela `ESTAGIOS_GARANTIDOS`) — nunca atribui uma data. "Em nutrição" é deliberadamente excluído de qualquer cadeia de inferência (caminho não-sequencial, nenhum status posterior PROVA passagem por ela).
- **Reversão (2026-08-21)**: se o status atual tem rank menor que um estágio já comprovado e não é terminal, a passagem anterior é tratada como desfeita para fins de KPI — "Perdido"/"Ganho" são exceções (perder/ganhar depois de um avanço real não desfaz o avanço).

Dois modos de funil (nunca confundir): `calcularConversaoEtapa`/`calcularFunilCompleto` (coorte DATADA, só Nível A/B) vs. `calcularFunilAcumulado` (para "Todo o período", usa o estoque acumulado comprovado+inferido — corrigido em 2026-08-22 porque a coorte datada subcontava dramaticamente quando "Todo o período" era selecionado).

## Classificação / prioridade / fit

- **Área**: automática (dicionário multilíngue ponderado PT/ES/EN), nunca manual-only — mas um valor MANUAL gravado em `contatos.area` sempre entra primeiro no conjunto "efetivo" de áreas (nunca sobrescrito silenciosamente).
- **Senioridade**: automática, ordem de precedência C-Level &gt; VP &gt; Diretor &gt; Head &gt; Superintendente &gt; Gerente &gt; Coordenador &gt; Especialista &gt; Analista &gt; Supervisor &gt; Técnico &gt; Outro.
- **Regra permanente e explícita**: _"Fit comercial NUNCA é critério de exclusão automática na importação."_ Um contato tecnicamente válido (passou dedupe) é sempre elegível para importar, independente de cargo/área/senioridade/prioridade — esses sinais só podem SINALIZAR para revisão humana, nunca remover da lista de "novos". Prova por invariante de reconciliação (`reconciliarImportacao`): toda linha cai em exatamente uma categoria visível, soma = total.
- "Descartar" é um VALOR de prioridade, não um portão de importação.

## Follow-up / Cadência

- Convite enviado → +2d; "Não aceitou" (legado) → +7d; Conectado → +2d (2026-08-20, evita contato "Conectado" desaparecer de Atividades); Em agendamento/Apresentação enviada → +7d (2 ciclos). "Em nutrição" nunca gera cadência automática (status passivo, deliberado).
- **Regra de fim de semana (2026-08-21, pedido explícito)**: sábado/domingo nunca contam para atraso. Uma pendência de sábado continua "Hoje" no sábado, domingo E segunda, só vira "Atrasada" na terça. Única fonte: `classificarDataPrevista` (nunca duplicada).
- **Bug de timezone corrigido**: usar sempre getters de data LOCAL (`getFullYear/getMonth/getDate`), nunca `toISOString()` antes de extrair o dia (desloca a data perto da meia-noite em UTC-3).
- **Verificações sem aceite**: duas famílias independentes (CONVITE, AGENDAMENTO), cada uma com teto próprio de verificações (2, a partir de 2026-08-14) — ao atingir o teto, sai da fila normal silenciosamente (nunca mais avança `proximo_followup`, nunca vira uma 3ª verificação). Nunca altera `status` do contato.

## Deduplicação / identidade (nunca resolve ambiguidade automaticamente)

- **Contatos**: union-find sobre 4 sinais — LinkedIn slug (peso 1.0), e-mail (0.95), telefone (0.8), nome+empresa (0.75/0.55-0.6). Nome sozinho NUNCA agrupa (anti-homônimo). Confiança: confirmado/provável/possível/homônimo/não_duplicado.
- **Empresas**: régua separada — domínio (0.95), LinkedIn slug (0.95), chave de nome estrita/solta (0.95/0.85), sigla=extenso (0.8), Jaccard de tokens ≥0.7, distância de edição ≤15% (0.7), contenção de nome (0.45, fraco — nunca confirma sozinho). `MARCADORES_UNIDADE` (matriz/filial/planta/holding) bloqueia confirmação mesmo com alta similaridade.
- **Merge é sempre SIMULAÇÃO** — nenhum RPC de merge real implementado; nada nas telas de duplicados mescla, arquiva ou exclui.

## Import/Export

- Sempre dry-run/preview antes de gravar; dedupe LinkedIn &gt; e-mail &gt; Nome+Empresa; empresa nova no CSV nunca invalida o contato (fica "pendente", resolvida na confirmação); lote de 200, retry linha-a-linha em falha parcial; CSV limitado a 10MB/20k linhas, mitigação de CSV-formula-injection na exportação.
- Toda importação via `/importar` grava Prioridade "Média" e `servicos_produtos: ["SIMUL8"]` fixos, ignorando o CSV para esses campos — Área/Senioridade sempre recalculadas do Cargo.

## Invariantes repetidas literalmente em várias fontes (tratar como regras permanentes)

1. **"Fonte única / nunca uma segunda régua"** — a frase mais repetida no código, garantida por testes de paridade dedicados (`statusSync.test.ts`, `areaSync.test.ts`, `cadenciaSync.test.ts`, `modeloComercialSync.test.ts`, `mensagensSync.test.ts`, `resolverContato-paridade.test.ts`, `codigoObsoleto.test.ts`).
2. **"Nunca finge sucesso"** — escritas best-effort (histórico) são explicitamente tipadas como tal; escritas críticas (status) usam compare-and-swap e lançam erro claro em conflito, nunca sobrescrevem silenciosamente.
3. **Nunca decide/mescla/vincula automaticamente em ambiguidade** — sempre expõe para humano.
4. **Nunca inventa data ou responsável** — `null` explícito quando não há fonte confiável, em vez de adivinhar.
