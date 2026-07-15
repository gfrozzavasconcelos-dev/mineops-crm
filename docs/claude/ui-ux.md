# UI e UX — MineOps CRM

> Referenciado por `CLAUDE.md`. Curto e prático — não é um design system
> completo, só os princípios que já orientam o produto.

## Princípios visuais

- Rápido, limpo, profissional, visualmente confiável — SaaS B2B, não uma
  interface genérica.
- Tabelas densas e práticas, sem excesso de cliques nem espaçamento
  excessivo.
- Sidebar azul escuro fixa, fundo claro, cards brancos, bordas suaves,
  tipografia limpa.
- Tags coloridas por status: verde = positivo, vermelho = alerta/vencido,
  laranja = atenção, azul = neutro/informativo.

## Densidade e responsividade

- Priorizar bom uso em notebook e desktop (não é prioridade mobile-first).
- Layout responsivo, mas sem sacrificar densidade de informação nas
  tabelas principais (Contatos, Empresas, Tarefas).

## Componentes

- Filtros claros, sempre visíveis, com chips removíveis para filtros
  ativos (padrão já usado em `/empresas` e `/contatos`).
- Botões de ação rápida (mudar status, marcar concluído) direto na linha
  da tabela, sem exigir abrir modal para ações triviais.
- Modais só quando necessário — evitar empilhar modal sobre modal.
- Tooltips para explicar campos calculados (ex.: "Situação" da empresa,
  contadores compostos).

## Acessibilidade

- Foco visível em todos os elementos interativos.
- Não depender só de cor para transmitir status — sempre texto/ícone junto
  da tag colorida.

## Evitar

- Telas genéricas sem utilidade prática para o fluxo comercial.
- Cards grandes demais sem necessidade, dados fictícios misturados com
  reais sem identificação clara, fluxos confusos, layout amador.
