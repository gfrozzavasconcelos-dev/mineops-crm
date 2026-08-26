# Métricas e BI — catálogo (auditoria 2026-08-22)

Fonte: `src/lib/crm/indicadores.ts` (931 linhas, 98 testes) + telas Dashboard/Indicadores Comerciais.

## Distinção fundamental: acumulado vs. coorte datada

| Modo | Função | Semântica | Quando usar |
|---|---|---|---|
| Coorte datada | `calcularConversaoEtapa`/`calcularFunilCompleto` | "origem" = quem entrou no estágio `de` dentro de `[desde,ate]` (só Nível A/B — evento real e datado); "convertidos" = desses, quem chegou a `para` depois (mesmo fora do período) | Período específico selecionado |
| Estoque acumulado | `calcularFunilAcumulado` / `calcularOrigemAcumuladaEtapa` | origem/convertidos = todo o estoque comprovado+inferido, sem data | "Todo o período" (corrigido 2026-08-22 — a versão datada subcontava demais aqui) |

Convertidos ⊆ Origem sempre (ladder linear de `ESTAGIOS_GARANTIDOS`) — percentual nunca passa de 100%.

## Catálogo

| Métrica | Tela | Numerador | Denominador | Fonte | Período | Null handling |
|---|---|---|---|---|---|---|
| Contatos abordados (BI) | Indicadores | status atual ∈ `STATUS_ABORDADO_BI`, OU (se Perdido) sequência histórica tocou um desses; Ganho conta sempre | — | `contatos` + `historico_transicoes_status` | Ambos os modos (splits noPeriodo/totalSnapshot/semDataConhecida) | Evidência sem data é reportada, nunca escondida em nenhum dos dois buckets |
| Taxa de conversão etapa X→Y | Indicadores, funil | convertidos (Nível A/B) | origem (Nível A/B) | `historico_transicoes_status` + status atual | Coorte datada ou acumulada (ver acima) | — |
| Perdas por motivo (Contato) | Indicadores | ocorrências de cada `motivo_perda`/`perda_motivos` | — | `contatos.perda_motivos` | Sempre estoque atual | Um contato com 2 motivos soma 1 em cada — soma pode exceder o total de perdidos |
| Total perdidos (Contato) | Indicadores/Dashboard | contatos únicos com status/família terminal de perda | — | `contatos` | Estoque atual | `contarTotalPerdidosUnicos` — nunca soma com o breakdown por motivo |
| Perdas Oportunidade/Negócio | Indicadores | mesma lógica, mas em `oportunidades.etapa==="Perdido"` / `negocios.status==="Perdida"` | — | tabelas próprias | Estoque atual | As 3 contagens (Contato/Oportunidade/Negócio) NUNCA são somadas entre si |
| Tempo por etapa | Indicadores | dias entre entrar num status e a próxima transição | — | `historico_transicoes_status` | Estoque atual, filtra só status oficiais atuais | Contato ainda no status conta só em "emAndamento", nunca distorce média/mediana |
| Ciclo comercial médio | Indicadores | dias entre 1ª e última transição do contato | — | `historico_transicoes_status` | Estoque atual | Exige ≥2 eventos (1 evento não é "ciclo") |
| Abordagem/Resposta (eventos) | Indicadores | ocorrências de `EVENTOS_ABORDAGEM`/`EVENTOS_RESPOSTA` | — | `interacoes` | Filtrável por período | Nível A puro, zero inferência — pergunta DISTINTA da conversão por status |
| Duplicados — confirmado | Qualidade dos dados | grupos/contatos com classificação "confirmado" | — | `duplicados.ts`/`duplicadosEmpresas.ts` (client-side sobre tabela inteira) | Sempre global | "provável"/"possível" colapsam em "precisa revisar"; homônimo/não-duplicado nunca entram em bucket nenhum |
| Alta prioridade | Dashboard | contatos+empresas+tarefas com `prioridade==="Alta"` | — | 3 tabelas (as únicas com coluna `prioridade` relevante aqui) | Estoque atual | Oportunidades/Negócios explicitamente excluídos (não têm essa coluna neste cálculo) |
| Convites enviados / Aceites (acumulado) | Dashboard + Indicadores | `calcularOrigemAcumuladaEtapa` para "Convite enviado"/"Conectado" | — | `contatos`+`historico_transicoes_status` | Acumulado, corrigido nesta sessão de trabalho para ambos os cards baterem exatamente | — |

## Regras de contagem que nunca devem ser "corrigidas" para uma soma simples

- Perdas de Contato/Oportunidade/Negócio: populações distintas, NUNCA somar.
- Perdas por motivo: contagem de OCORRÊNCIAS, não de contatos únicos — a soma do gráfico de barras pode (corretamente) exceder o total de perdidos únicos.
- Duplicados: "confirmado" e "possível" (que já inclui "provável") são os dois únicos buckets acionáveis — homônimo/não-duplicado nunca contam como problema de qualidade de dados.

## Timezone/granularidade

- Toda comparação de data-vs-hoje passa por `classificarDataPrevista` (única fonte) — nunca UTC, sempre local (getters de `Date`, nunca `toISOString()` antes de extrair o dia).
- Fim de semana nunca conta para atraso (ver PROJECT_BUSINESS_RULES.md).

## Performance das métricas

- Quase todas usam `fetchAllRows` (tabela inteira no client) — aceitável para os volumes atuais (milhares de linhas, não milhões), documentado como decisão deliberada, não descuido.
- `historico_transicoes_status` já cabe numa única página de 1000 linhas (confirmado ao vivo nesta sessão, via Network tab) — nunca foi o gargalo que se temia quando a tabela era nova.
