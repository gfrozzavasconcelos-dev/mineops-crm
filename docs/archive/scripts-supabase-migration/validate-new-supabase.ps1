<#
.SYNOPSIS
  Valida o Supabase de destino depois do restore (tabelas, contagens,
  functions, triggers, RLS).

.DESCRIPTION
  Le a connection string do Postgres de destino de $env:NEW_DB_URL (nunca
  hardcoded, nunca impressa no terminal) e roda uma bateria de consultas
  read-only via psql, salvando a saida tecnica completa em
  .local-migration/validation-output.log (pasta ignorada pelo Git — nao
  commitar este arquivo).

  Requer psql instalado e no PATH — ver
  docs/supabase-migration/instalacao-postgres-tools.md.

.EXAMPLE
  $env:NEW_DB_URL = "postgresql://postgres:<senha>@<host-do-projeto-pro>:5432/postgres"
  .\scripts\supabase-migration\validate-new-supabase.ps1
#>

$ErrorActionPreference = "Stop"

if (-not $env:NEW_DB_URL) {
    Write-Error "NEW_DB_URL nao esta definida. Defina antes de rodar este script: `$env:NEW_DB_URL = '<connection string do Postgres de destino (Supabase Pro)>'"
    exit 1
}

$psql = Get-Command psql -ErrorAction SilentlyContinue
if (-not $psql) {
    Write-Error "psql nao encontrado no PATH. Ver docs/supabase-migration/instalacao-postgres-tools.md para instalar."
    exit 1
}

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$backupDir = Join-Path $repoRoot ".local-migration"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null
$logFile = Join-Path $backupDir "validation-output.log"

$tabelasEsperadas = @(
    "empresas", "contatos", "responsaveis", "interacoes", "tarefas",
    "oportunidades", "negocios", "negocios_contatos", "modelos_mensagem", "config_listas"
)

"=== Validacao Supabase destino - $(Get-Date -Format o) ===" | Out-File -FilePath $logFile -Encoding utf8

Write-Host "1/5 - Tabelas existentes..."
"`n--- Tabelas existentes (public.*) ---" | Out-File -FilePath $logFile -Append -Encoding utf8
& psql $env:NEW_DB_URL -c "\dt public.*" *>&1 | Out-File -FilePath $logFile -Append -Encoding utf8

Write-Host "2/5 - Contagem por tabela esperada..."
"`n--- Contagem por tabela ---" | Out-File -FilePath $logFile -Append -Encoding utf8
foreach ($tabela in $tabelasEsperadas) {
    $sql = "select '$tabela' as tabela, count(*) as linhas from public.$tabela;"
    & psql $env:NEW_DB_URL -c $sql *>&1 | Out-File -FilePath $logFile -Append -Encoding utf8
}

Write-Host "3/5 - Functions..."
"`n--- Functions em public ---" | Out-File -FilePath $logFile -Append -Encoding utf8
$sqlFunctions = "select proname from pg_proc join pg_namespace on pg_proc.pronamespace = pg_namespace.oid where nspname = 'public' order by proname;"
& psql $env:NEW_DB_URL -c $sqlFunctions *>&1 | Out-File -FilePath $logFile -Append -Encoding utf8

Write-Host "4/5 - Triggers..."
"`n--- Triggers em public ---" | Out-File -FilePath $logFile -Append -Encoding utf8
$sqlTriggers = "select event_object_table, trigger_name from information_schema.triggers where trigger_schema = 'public' order by event_object_table, trigger_name;"
& psql $env:NEW_DB_URL -c $sqlTriggers *>&1 | Out-File -FilePath $logFile -Append -Encoding utf8

Write-Host "5/5 - RLS habilitada por tabela..."
"`n--- RLS (relrowsecurity) por tabela ---" | Out-File -FilePath $logFile -Append -Encoding utf8
$sqlRls = "select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname;"
& psql $env:NEW_DB_URL -c $sqlRls *>&1 | Out-File -FilePath $logFile -Append -Encoding utf8

Write-Host ""
Write-Host "Validacao concluida. Saida tecnica completa salva em:"
Write-Host "  $logFile"
Write-Host "Este arquivo NAO deve ser commitado (ja esta coberto por .local-migration/ no .gitignore)."
Write-Host ""
Write-Host "Abra o arquivo e confira manualmente:"
Write-Host "  - as 10 tabelas esperadas aparecem na lista;"
Write-Host "  - as contagens batem com o backup de origem;"
Write-Host "  - a function update_updated_at_column() aparece;"
Write-Host "  - ha 8 triggers (um por tabela com updated_at);"
Write-Host "  - relrowsecurity = t (true) em todas as 10 tabelas."
