# EC Projetos — Extrator Multiempresa LinkedIn (v3.0)

Extensão Chrome (Manifest V3) que pesquisa, por palavra-chave, os funcionários
de uma ou várias empresas na aba **Pessoas** do LinkedIn, consolida os
resultados, elimina duplicidades e aplica o filtro comercial oficial da
**EC Projetos** para priorizar quem abordar na oferta do **SIMUL8**.

Esta extensão **não fala com o Supabase/CRM** e **não envia nada
automaticamente** — ela só extrai, classifica e apresenta uma lista para
revisão manual. Ver Seção 6.

## 1. Dois modos

No popup da extensão:

1. **Processar lista de empresas** — cole 1 ou mais links de empresa do
   LinkedIn (qualquer subpágina — principal, `/about/`, `/people/` — 1 por
   linha, ou separados por vírgula/ponto e vírgula) e a lista de
   palavras-chave a pesquisar (1 por linha). A extensão normaliza cada link
   para a URL canônica da aba Pessoas, remove duplicados e inválidos, mostra
   as contagens (recebidas/válidas/duplicadas/inválidas/total a processar) e
   processa **uma empresa por vez**, nunca em paralelo.
2. **Extrair empresa atual** — usa a aba ativa (deve estar em qualquer
   subpágina de uma empresa do LinkedIn) e só pede as palavras-chave.

Em ambos os modos, para cada empresa a extensão pesquisa as palavras-chave
**em sequência** (nunca mistura resultados de pesquisas diferentes antes de
identificar a origem de cada perfil): pesquisa a palavra-chave → aguarda a
lista estabilizar → expande com "Exibir mais" e rolagem lenta (mesma lógica já
validada da extração original) → extrai → limpa a pesquisa → próxima
palavra-chave.

## 2. Fila, pausa, retomada e cancelamento

A fila empresa × palavra-chave roda inteiramente no service worker
(`background.js`) e é persistida em `chrome.storage.local`
(`extrator_fila_execucao`), com TTL de 24h. Isso permite:

- **Pausar/Retomar**: o efeito é sempre no próximo limite de passo (fim da
  busca da palavra-chave em andamento), nunca no meio de uma extração — a
  fila nunca processa duas buscas ao mesmo tempo.
- **Cancelar**: interrompe a fila; os resultados já coletados até o
  cancelamento não são consolidados/classificados (não gera tela de revisão
  para uma execução cancelada).
- **Pular palavra-chave / Pular empresa**: avança a fila sem extrair aquele
  passo, registrando um aviso.
- **Repetir última pesquisa com erro**: refaz o mesmo passo que acabou de
  falhar, sem perder o progresso já registrado.
- **Retomar execução interrompida**: se o popup for fechado (ou o Chrome
  reiniciar o service worker por inatividade) com uma fila em andamento, ao
  reabrir o popup ele oferece "Existe uma execução interrompida. Deseja
  continuar?". A aba/empresa em uso é persistida junto da fila
  (`fila.tabId`) justamente para sobreviver a um reinício do service worker
  — sem isso, retomar depois de o worker ser encerrado tentaria continuar
  sem saber em qual aba.
- **Limpar resultados**: apaga a fila e o resultado final salvos.

## 3. Extração (preservada da versão anterior)

A lógica de rolagem, clique em "Exibir mais", extração de nome/cargo/link e
limpeza de query string é a mesma já validada — só foi reorganizada em
`lib/extraction.js` (módulo puro, testado) e replicada em `page-worker.js`
(ver Seção 5 sobre por que a duplicação é necessária). Ao bater no limite
configurado de tentativas, mostra exatamente:

> A extração atingiu o limite configurado. Os resultados podem estar incompletos.

## 4. Consolidação (4 níveis) e classificação SIMUL8

`lib/consolidate.js` deduplica em 4 níveis, sem nunca decidir automaticamente
o que é ambíguo:

1. Duplicidade dentro da mesma pesquisa — por LinkedIn normalizado.
2. Mesma pessoa em palavras-chave diferentes da mesma empresa — 1 registro,
   `palavrasChaveEncontradas` acumulado.
3. Mesma pessoa em empresas diferentes — **nunca decide**: marca
   `possivelVinculoMultiplo = true` e preserva todas as empresas
   (`empresasEncontradas`) para revisão manual.
4. Nome repetido com LinkedIn diferente — marca `possivelDuplicidade = true`,
   nunca remove por nome sozinho.

`lib/classifier.js` aplica a régua comercial oficial (senioridades aceitas,
exclusões, áreas prioritárias, pontuação 0–100 e faixas de prioridade A/B/C/D/
Descartado) exatamente como definida pela EC Projetos, e nunca inventa dado
ausente — um contato sem cargo coletado é descartado com justificativa
explícita, nunca classificado por suposição.

## 5. `page-worker.js` — a maior incerteza deste build

`chrome.scripting.executeScript({func:...})` serializa a função e a executa
isolada no contexto da página, sem acesso a `import`/closures externas — por
isso `page-worker.js` carrega uma **cópia** intencional da extração de
nome/cargo/link (mantida em paridade com `lib/extraction.js` por um teste
cruzado em `page-worker.test.mjs`).

O ponto **não validado contra o DOM real do LinkedIn** nesta implementação é
`localizarCampoBusca()` — usa 3 estratégias em cascata (aria-label/role →
placeholder → classe conhecida como último recurso) com timeout limitado
(nunca loop infinito), mas precisa de validação manual numa sessão real do
LinkedIn antes de uso em produção. Se o LinkedIn tiver alterado o campo de
busca da aba Pessoas de forma incompatível com as 3 estratégias, a extensão
devolve `CAMPO_BUSCA_NAO_ENCONTRADO` de forma segura (nunca trava a fila,
avança/reporta erro) — mas não vai encontrar resultado nenhum até o seletor
ser ajustado.

## 6. Integração com o CRM — intencionalmente inativa

`lib/crmStub.js` expõe `listarEmpresasCRM()`, `buscarContatoExistente()`,
`enviarContatosSelecionados()` e `gerarRelatorioEnvio()` — todas devolvem
`{ok:false, code:"INTEGRACAO_CRM_NAO_ATIVADA"}` sem nenhuma chamada de rede.
Não há `host_permission` para Supabase, nenhuma URL ou chave configurada
(`manifest.test.mjs` trava isso: `host_permissions` só cobre
`linkedin.com`). Ativar essa integração é um passo futuro deliberado, fora do
escopo desta etapa.

## 7. Tela de revisão

`review.html` (aberta pelo botão "Abrir tela de revisão" no popup, como uma
aba nova — não é o popup, para ter espaço de tela) mostra:

- Resumo: total extraído, URLs únicas, duplicidades removidas, inválidos,
  possíveis vínculos externos, contagem por Prioridade A/B/C/D/Descartado,
  total abordável.
- Tabela de contatos com filtro por empresa, palavra-chave, prioridade, área,
  senioridade e busca por nome/cargo; ordenação por pontuação; seleção
  (todos filtrados / A / A+B / individual / desmarcar todos); justificativa e
  gancho comercial de cada contato num modal de detalhes; botões "Copiar
  selecionados" e "Copiar todos (filtrados)" no formato
  `Empresa | Nome | Cargo | LinkedIn | Prioridade | Pontuação`.
- Rankings: Top 30 geral + Top 10 por área (Operações, Planejamento,
  Manutenção e Confiabilidade, Logística/Ferrovia/Portos, Projetos/CAPEX/
  Implantação, Excelência Operacional/Processos/Tecnologia).

A seleção feita na tela de revisão é só desta sessão (não é persistida) — o
campo `selecionado` que a classificação inicializa como `false` existe para
uso futuro de uma integração com o CRM (Seção 6), não é lido/gravado hoje.

## 8. Como carregar no Chrome

1. Abra `chrome://extensions`.
2. Ative o "Modo do desenvolvedor".
3. Clique em "Carregar sem compactação".
4. Selecione a pasta `chrome-extension-extrator/` deste repositório (não
   confundir com `chrome-extension/`, que é o conector individual
   LinkedIn↔CRM — extensão diferente, propósito diferente).

## 9. Testes

```bash
npm run test:extension-extrator   # node --test chrome-extension-extrator/**/*.test.mjs
```

Cobre os módulos puros (`lib/links.js`, `lib/keywords.js`,
`lib/extraction.js`, `lib/consolidate.js`, `lib/classifier.js`,
`lib/rankings.js`, `lib/queue.js`, `lib/crmStub.js`), a orquestração injetada
(`page-worker.js`, com paridade cruzada contra `lib/extraction.js`) e o
`manifest.json` (permissões mínimas, sem Supabase, arquivos referenciados
existem).

**Fora da cobertura automatizada, por decisão explícita**: `background.js`
(orquestrador que só coordena chamadas `chrome.*` já cobertas indiretamente
pelos módulos puros que ele importa) e a camada de UI (`popup.js`,
`review.js`), que manipulam DOM real do navegador e APIs `chrome.*` — este
projeto não tem `jsdom` como dependência, e adicionar uma dependência nova só
para isso não estava no escopo autorizado desta etapa. Essas duas camadas
foram validadas manualmente (ver Seção 20 do relatório da tarefa).

## 10. Estrutura de arquivos

```
chrome-extension-extrator/
  manifest.json            Manifest V3 — só host_permission linkedin.com
  background.js            orquestrador (service worker, type:"module")
  page-worker.js            função injetada na página: busca + extração
  page-worker.test.mjs       testes de caracterização (DOM fake)
  content.js                stub preservado da versão anterior (sem uso ativo)
  popup.html/popup.js        Modo A (lista) / Modo B (empresa atual) + fila
  review.html/js/css         tela de revisão, filtros, seleção, rankings
  manifest.test.mjs
  lib/
    links.js + .test.mjs        validação/normalização de links de empresa
    keywords.js + .test.mjs     validação/normalização de palavras-chave
    extraction.js + .test.mjs   extração de nome/cargo/link (fonte de verdade)
    consolidate.js + .test.mjs  deduplicação em 4 níveis
    classifier.js + .test.mjs   filtro comercial SIMUL8 (pontuação/prioridade)
    rankings.js + .test.mjs     Top 30 geral + Top 10 por área
    queue.js + .test.mjs        fila empresa × palavra-chave, pausa/retomada
    crmStub.js + .test.mjs      integração com CRM — sempre inativa
  README.md                  este arquivo
```

## 11. Avisos de segurança

- Nenhuma credencial, URL ou `host_permission` de Supabase/CRM foi adicionada
  nesta etapa — ver Seção 6.
- Nenhum convite, mensagem ou navegação automática é disparado no LinkedIn —
  a extensão só pesquisa na aba Pessoas já aberta e lê o que já está
  renderizado na página.
- Nenhum perfil individual é aberto automaticamente durante a extração ou a
  revisão — "ver perfil" na tela de revisão é sempre um clique manual do
  usuário, que abre uma aba nova.
