# Auditoria de Contatos (Notion / CRM SIMUL8) — Google Colab

Script para auditar, em massa, uma exportação de contatos (Notion ou CSV/Excel
do CRM) **antes** de importar para o Supabase. Detecta duplicados,
inconsistências e gera uma base corrigida — sem alterar o CRM, o Supabase ou
qualquer dado real deste repositório.

## Objetivo

- Achar duplicados fortes (mesmo LinkedIn/e-mail), prováveis (mesmo nome +
  empresa) e suspeitos (nome parecido na mesma empresa, via *fuzzy match*).
- Achar inconsistências comerciais (sem empresa, sem cargo, status/prioridade
  inválidos, contato pouco acionável, etc.).
- Gerar uma nota de qualidade (0–100) por contato.
- Gerar uma base já corrigida/consolidada, pronta para revisão final antes de
  importar no Supabase.

**Este script não importa nada no Supabase e não altera o CRM.** Ele só lê o
arquivo que você faz upload no Colab e gera arquivos de saída para download.

## Como exportar do Notion

1. Abra a base de contatos no Notion.
2. Menu `•••` → **Export** → formato **CSV** (ou **Markdown & CSV**, use só o
   `.csv`).
3. Baixe o arquivo exportado — não é preciso editar nada antes de subir no
   Colab.

Se a exportação vier de outra fonte (planilha do CRM, `.xlsx`), o script
também aceita — só `.csv` e `.xlsx` são suportados (não `.xls` binário
antigo).

## Como usar no Google Colab

1. Abra [colab.research.google.com](https://colab.research.google.com/) e
   crie um notebook novo (**File → New notebook**).
2. Abra `notebooks/auditoria_contatos_crm_colab.py` neste repositório, copie
   todo o conteúdo e cole em uma única célula do Colab — **ou** use
   `File → Upload notebook` se preferir importar como `.ipynb` convertido.
3. Rode a célula. Na primeira execução ele instala `rapidfuzz` e `openpyxl`
   automaticamente, se estiverem faltando.
4. Vai aparecer um seletor de upload — escolha o `.csv` ou `.xlsx` exportado
   do Notion/CRM.
5. Aguarde o processamento. Ao final:
   - É impresso um **resumo executivo** no próprio notebook.
   - Os arquivos de saída são baixados automaticamente para o seu computador
     (o Colab abre o download do navegador para cada arquivo).

Nenhum arquivo enviado ou gerado fica salvo neste repositório — tudo
acontece dentro do ambiente temporário do Colab.

## Qual arquivo fazer upload

- Um único `.csv` ou `.xlsx` com os contatos exportados (Notion ou outra
  fonte). Se enviar mais de um arquivo no seletor, o script usa apenas o
  primeiro e avisa.

## Quais arquivos são gerados

| Arquivo | Conteúdo |
|---|---|
| `auditoria_contatos_crm.xlsx` | Pasta de trabalho com 12 abas (ver abaixo). |
| `base_corrigida_para_crm.csv` | Base já consolidada, com colunas de auditoria. |
| `contatos_criticos.csv` | Só os contatos com qualidade "Crítica". |
| `duplicados_fortes.csv` | União dos duplicados por LinkedIn + por e-mail. |
| `revisar_manual.csv` | Contatos que precisam de revisão humana antes de importar. |

Abas do Excel: `resumo`, `base_original_normalizada`,
`base_corrigida_para_crm`, `duplicados_linkedin`, `duplicados_email`,
`duplicados_nome_empresa`, `duplicados_fuzzy`, `inconsistencias`,
`contatos_criticos`, `revisar_manual`, `empresas_possivelmente_duplicadas`,
`recomendacoes_limpeza`.

## Como interpretar duplicados fortes vs. prováveis vs. suspeitos

- **Forte** (`duplicados_linkedin` / `duplicados_email`): mesmo LinkedIn
  normalizado ou mesmo e-mail normalizado. Confiança alta — o script já
  **consolida automaticamente** esses casos na `base_corrigida_para_crm`,
  mantendo o registro mais completo e preenchendo campos vazios com dados dos
  duplicados (nunca sobrescrevendo um campo já preenchido).
- **Provável** (`duplicados_nome_empresa`): mesmo nome + mesma empresa, mas
  sem LinkedIn/e-mail em comum confirmando. O script **não remove
  automaticamente** — só marca para revisão manual.
- **Suspeito** (`duplicados_fuzzy`): nome parecido (não idêntico) dentro da
  mesma empresa, via comparação fuzzy (limiar ≥ 80% de similaridade). Também
  fica só marcado para revisão manual, nunca removido automaticamente.

O script nunca funde contatos diferentes só por nome parecido, nunca inventa
empresa/cargo/LinkedIn/e-mail, e nunca apaga registro permanentemente — o
pior caso é o contato ficar marcado em `revisar_manual` para alguém decidir.

## Como usar o `base_corrigida_para_crm.csv`

Esse é o arquivo pensado para servir de entrada para uma futura importação no
CRM/Supabase — mas a importação em si **não faz parte deste script** e não
deve ser feita sem revisão manual antes:

1. Abra o CSV e confira as colunas `qualidade_score`, `qualidade_classificacao`,
   `flags_problema`, `recomendacao` e `revisar_manualmente`.
2. Revise manualmente todas as linhas com `revisar_manualmente = True` (inclui
   duplicados prováveis/suspeitos e contatos críticos).
3. Só depois de revisado, esse CSV pode servir de base para um processo de
   importação real — que deve seguir o fluxo documentado em
   `docs/plano-migracao-supabase.md`/`MIGRACAO_SUPABASE.md`, nunca importar
   direto sem passar por esses cuidados.

## Cuidados antes de importar no Supabase

- Este script **não faz nenhuma chamada ao Supabase** — é só tratamento local
  de arquivo, dentro do Colab.
- Antes de qualquer importação real, siga as regras já estabelecidas no
  projeto (`CLAUDE.md`, seção 4): nunca alterar RLS, nunca fazer
  insert/update/delete em dados reais sem confirmação explícita, nunca expor
  a `service_role key`.
- Depois de gerar `base_corrigida_para_crm.csv`, trate-o como um artefato
  de trabalho **local** — não é para ser commitado no Git (ver aviso abaixo).

## Aviso de segurança — não commitar dados reais

- **Nunca** adicione ao Git o arquivo original exportado do Notion/CRM, nem
  nenhum dos arquivos gerados (`auditoria_contatos_crm.xlsx`,
  `base_corrigida_para_crm.csv`, `contatos_criticos.csv`,
  `duplicados_fortes.csv`, `revisar_manual.csv`) — todos contêm dados
  comerciais reais (nomes, e-mails, LinkedIn, telefones).
- Esses arquivos existem apenas no ambiente temporário do Colab e no seu
  computador local, após o download.
- Se precisar compartilhar os resultados com a equipe, use um canal seguro
  (Drive/e-mail interno), nunca um commit ou um repositório público.

## Decisões tomadas neste script (documentado para transparência)

- **Lista oficial de status**: o script usa a lista oficial já definida no
  projeto (`CLAUDE.md`, seção "Contatos" / `src/lib/crm/situacao.ts`), que
  inclui `Convite enviado` e não trata `Conexão aceita` como status final.
  Valores antigos como `Conexão aceita`/`Conectado` são normalizados
  automaticamente para `Convite enviado` (mesma regra já usada no restante
  do CRM), em vez de usar a lista informalmente citada no pedido original
  desta tarefa, que estava desatualizada.
- **Faixas de qualidade** (`qualidade_classificacao`): como não houve faixa
  exata especificada, foi adotado: `Excelente` (score ≥ 85), `Boa` (≥ 65),
  `Regular` (≥ 40), `Crítica` (abaixo de 40). Ajustável no código
  (`calcular_qualidade`) se a equipe comercial preferir outros cortes.

## Limitação desta revisão

Este script foi escrito e revisado manualmente, linha a linha, mas **não foi
executado** neste ambiente — não há interpretador Python instalado na máquina
onde ele foi criado. Antes de confiar nos resultados para decisões
comerciais, rode-o de fato no Google Colab com uma base real (ou uma amostra
fictícia) e confira se as 12 abas do Excel e os 4 CSVs são gerados
corretamente, conforme o checklist de validação manual da tarefa que criou
este script.
