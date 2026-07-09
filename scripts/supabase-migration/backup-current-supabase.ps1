<#
.SYNOPSIS
  Backup do Supabase de origem (mineops-crm / fhsjmfpivwlvamuiwqqd) via pg_dump.

.DESCRIPTION
  Le a connection string do Postgres de $env:OLD_DB_URL (nunca hardcoded,
  nunca impressa no terminal), valida que aponta para o projeto de origem
  esperado, e gera 3 dumps em .local-migration/ (pasta ignorada pelo Git):
  schema, dados e um dump completo em formato custom (para restore com
  pg_restore).

  Requer pg_dump instalado e no PATH — ver
  docs/supabase-migration/instalacao-postgres-tools.md.

.EXAMPLE
  $env:OLD_DB_URL = "postgresql://postgres:<senha>@<host>:5432/postgres"
  .\scripts\supabase-migration\backup-current-supabase.ps1
#>

$ErrorActionPreference = "Stop"

# --- Validações antes de qualquer execução -------------------------------

if (-not $env:OLD_DB_URL) {
    Write-Error "OLD_DB_URL nao esta definida. Defina antes de rodar este script: `$env:OLD_DB_URL = '<connection string do Postgres de origem>'"
    exit 1
}

if ($env:OLD_DB_URL -notmatch "fhsjmfpivwlvamuiwqqd") {
    Write-Error "OLD_DB_URL nao contem o project ref de origem esperado (fhsjmfpivwlvamuiwqqd). Abortando por seguranca — confirme a connection string antes de tentar de novo."
    exit 1
}

$pgDump = Get-Command pg_dump -ErrorAction SilentlyContinue
if (-not $pgDump) {
    Write-Error "pg_dump nao encontrado no PATH. Ver docs/supabase-migration/instalacao-postgres-tools.md para instalar."
    exit 1
}

# --- Preparar pasta de trabalho local (ignorada pelo Git) ----------------

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$backupDir = Join-Path $repoRoot ".local-migration"
New-Item -ItemType Directory -Force -Path $backupDir | Out-Null

$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$schemaFile = Join-Path $backupDir "schema_origem_$timestamp.sql"
$dataFile = Join-Path $backupDir "dados_origem_$timestamp.sql"
$fullFile = Join-Path $backupDir "completo_origem_$timestamp.dump"

Write-Host "Origem confirmada (project ref presente na connection string). Gerando backup em: $backupDir"

# --- Dumps -----------------------------------------------------------------

Write-Host "1/3 - Dump de schema..."
& pg_dump $env:OLD_DB_URL --schema-only --schema=public --no-owner --no-privileges --file=$schemaFile
if ($LASTEXITCODE -ne 0) { Write-Error "pg_dump (schema) falhou (codigo $LASTEXITCODE)."; exit 1 }

Write-Host "2/3 - Dump de dados..."
& pg_dump $env:OLD_DB_URL --data-only --schema=public --no-owner --file=$dataFile
if ($LASTEXITCODE -ne 0) { Write-Error "pg_dump (dados) falhou (codigo $LASTEXITCODE)."; exit 1 }

Write-Host "3/3 - Dump completo (formato custom, para pg_restore)..."
& pg_dump $env:OLD_DB_URL --format=custom --schema=public --no-owner --no-privileges --file=$fullFile
if ($LASTEXITCODE -ne 0) { Write-Error "pg_dump (completo) falhou (codigo $LASTEXITCODE)."; exit 1 }

# --- Resumo (sem nunca imprimir a connection string) ------------------------

Write-Host ""
Write-Host "Backup concluido com sucesso."
Get-ChildItem -Path $backupDir -Filter "*origem_$timestamp*" | ForEach-Object {
    Write-Host ("  {0}  ({1:N0} bytes)" -f $_.Name, $_.Length)
}
Write-Host ""
Write-Host "Nenhum destes arquivos deve ser commitado — .local-migration/ ja esta no .gitignore."
Write-Host "Proximo passo: definir NEW_DB_URL e rodar restore-to-new-supabase.ps1 (com confirmacao explicita)."
