# Resultado da validação — migração mineops-crm → EC Data

> **Status: ainda não executado.** `OLD_SUPABASE_KEY`/`NEW_SUPABASE_KEY` não
> foram fornecidos nesta tarefa — sem eles, não é possível gerar backup real
> da origem nem importar/consultar o destino. Este arquivo documenta o
> **método** que será usado assim que as credenciais estiverem disponíveis
> localmente, e será preenchido com os resultados reais na próxima execução.

## Origem e destino desta migração

- **Origem**: `mineops-crm` (`fhsjmfpivwlvamuiwqqd`,
  `https://fhsjmfpivwlvamuiwqqd.supabase.co`).
- **Destino**: `EC Data` (`aqgesrlhzudwgozrmwpo`,
  `https://aqgesrlhzudwgozrmwpo.supabase.co`), organização "EC Projetoss",
  plano Pro, região `sa-east-1` (São Paulo).

## Método de validação (via fluxo REST existente, sem pg_dump)

1. Rodar `scripts/backup-supabase-data.ts` (`npm run backup:supabase`) duas
   vezes, uma para cada lado, cada vez com as variáveis correspondentes:
   - Contra a origem: `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY`.
   - Contra o destino: usar as mesmas variáveis `OLD_SUPABASE_URL`/
     `OLD_SUPABASE_KEY` só que apontando para o destino (o script não
     diferencia origem/destino — ele só exporta o que `OLD_SUPABASE_URL`/
     `OLD_SUPABASE_KEY` apontarem; ver nota abaixo).
2. Cada execução gera `backups/supabase-current/<timestamp>/backup-report.json`
   — um resumo por tabela com `acessivel`, `totalRegistros`, `erro`,
   `observacao` (nenhum dado de linha, só contagens e metadados).
3. Comparar os dois `backup-report.json` (origem vs. destino) manualmente ou
   com um `diff` simples — como o arquivo só tem contagens/booleans, não há
   risco em olhar os dois lado a lado.

> **Nota sobre nomes de variável**: `backup-supabase-data.ts` foi ajustado
> nesta tarefa para aceitar `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY` (além de
> `VITE_SUPABASE_URL`/`VITE_SUPABASE_PUBLISHABLE_KEY`, que continuam
> funcionando). Para rodar contra o **destino** (EC Data) só para fins de
> comparação, basta definir `OLD_SUPABASE_URL`/`OLD_SUPABASE_KEY` apontando
> para o EC Data no momento dessa segunda execução — o nome da variável não
> muda o que o script faz, só de onde ele lê.

## Checklist a preencher depois de cada execução real

- [ ] Tabelas existentes na origem: (preencher)
- [ ] Tabelas existentes no destino: (preencher — **depende de aplicar as 6
      migrations de `supabase/migrations/` no EC Data antes**; sem isso, o
      backup contra o destino vai reportar todas as tabelas como
      inacessíveis/inexistentes, igual ao que já aconteceu historicamente
      com o Supabase antigo antes da migração para o mineops-crm)
- [ ] Contagem `empresas` — origem: ___ / destino: ___
- [ ] Contagem `contatos` — origem: ___ / destino: ___
- [ ] Contagem `responsaveis` — origem: ___ / destino: ___
- [ ] Contagem `interacoes` — origem: ___ / destino: ___
- [ ] Contagem `tarefas` — origem: ___ / destino: ___
- [ ] Contagem `oportunidades` — origem: ___ / destino: ___
- [ ] Contagem `negocios` — origem: ___ / destino: ___
- [ ] Contagem `negocios_contatos` — origem: ___ / destino: ___
- [ ] Contagem `modelos_mensagem` — origem: ___ / destino: ___
- [ ] Contagem `config_listas` — origem: ___ / destino: ___
- [ ] Contatos sem `empresa_id` — mesma contagem nos dois lados (a
      importação preserva o valor original, não deveria mudar)
- [ ] `empresas.nome_normalizado` — conferir que aparece preenchido (coluna
      gerada automaticamente pelo Postgres a partir de `nome`) numa amostra
      de linhas no destino, sem tentar escrever nela diretamente (ver
      `COLUNAS_GERADAS` em `scripts/import-to-new-supabase.ts` — já trata
      isso removendo a coluna do payload antes do insert)
- [ ] LinkedIn (`contatos.linkedin`) — contagem de valores preenchidos bate
      nos dois lados
- [ ] Status (`contatos.status`) — distribuição por status bate nos dois
      lados (a importação normaliza status antigos via
      `normalizarStatusAbordagem`, então valores como "Conectado" na origem
      devem aparecer como "Convite enviado" no destino — isso é esperado,
      não um erro)
- [ ] Datas (`created_at`/`updated_at`/`data_*`) — checagem pontual de que
      não vieram nulas em linhas que tinham valor na origem
- [ ] Campos obrigatórios (`CAMPOS_OBRIGATORIOS` em
      `scripts/import-to-new-supabase.ts`) — 0 linhas inválidas inesperadas
      no relatório de dry-run

## Pré-requisito ainda não confirmado

**Schema do EC Data**: não há confirmação, a partir deste ambiente, de que
as 6 migrations (`supabase/migrations/*.sql`) já foram aplicadas no projeto
EC Data. Sem isso, a importação vai falhar tabela por tabela com erro
"schema cache" (mesmo padrão já visto historicamente). Este é um passo
manual (SQL Editor do Supabase ou CLI), fora do escopo desta tarefa
(não executamos migrations).

## Pendência bloqueante

Nenhum backup ou importação real foi executado nesta tarefa —
`OLD_SUPABASE_KEY` e `NEW_SUPABASE_KEY` não foram fornecidos. Ver
`MIGRACAO_SUPABASE.md` para instruções exatas de como definir as variáveis
localmente e retomar.
