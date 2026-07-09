<#
.SYNOPSIS
  Restaura o dump mais recente da origem no novo Supabase Pro (destino).

.DESCRIPTION
  Le a connection string do Postgres de destino de $env:NEW_DB_URL (nunca
  hardcoded, nunca impressa no terminal), valida que NAO aponta para o
  projeto de origem (fhsjmfpivwlvamuiwqqd), pede confirmacao explicita do
  usuario, e so entao roda pg_restore com o dump completo mais recente em
  .local-migration/.

  Requer pg_restore instalado e no PATH — ver
  docs/supabase-migration/instalacao-postgres-tools.md.

  IMPORTANTE: rodar este script manualmente, num terminal interativo — ele
  pede confirmacao via Read-Host e nao deve ser automatizado/rodado sem
  supervisao humana direta.

.EXAMPLE
  $env:NEW_DB_URL = "postgresql://postgres:<senha>@<host-do-projeto-pro>:5432/postgres"
  .\scripts\supabase-migration\restore-to-new-supabase.ps1
#>

$ErrorActionPreference = "Stop"

# --- Validações antes de qualquer execução -------------------------------

if (-not $env:NEW_DB_URL) {
    Write-Error "NEW_DB_URL nao esta definida. Defina antes de rodar este script: `$env:NEW_DB_URL = '<connection string do Postgres de destino (Supabase Pro)>'"
    exit 1
}

if ($env:NEW_DB_URL -match "fhsjmfpivwlvamuiwqqd") {
    Write-Error "NEW_DB_URL aponta para o projeto de ORIGEM (fhsjmfpivwlvamuiwqqd). Abortando — restaurar aqui sobrescreveria o banco original, nao o destino Pro."
    exit 1
}

$pgRestore = Get-Command pg_restore -ErrorAction SilentlyContinue
if (-not $pgRestore) {
    Write-Error "pg_restore nao encontrado no PATH. Ver docs/supabase-migration/instalacao-postgres-tools.md para instalar."
    exit 1
}

# --- Localizar o dump completo mais recente -------------------------------

$repoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$backupDir = Join-Path $repoRoot ".local-migration"

if (-not (Test-Path $backupDir)) {
    Write-Error "Pasta .local-migration/ nao existe. Rode backup-current-supabase.ps1 primeiro."
    exit 1
}

$fullDumps = Get-ChildItem -Path $backupDir -Filter "completo_origem_*.dump" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending

if (-not $fullDumps -or $fullDumps.Count -eq 0) {
    Write-Error "Nenhum dump completo (completo_origem_*.dump) encontrado em $backupDir. Rode backup-current-supabase.ps1 primeiro."
    exit 1
}

$dump = $fullDumps[0]
Write-Host "Dump mais recente encontrado:"
Write-Host ("  {0}  ({1:N0} bytes, gerado em {2})" -f $dump.Name, $dump.Length, $dump.LastWriteTime)

# --- Confirmação explícita (obrigatória, sem bypass) ----------------------

Write-Host ""
Write-Host "ATENCAO: isso vai restaurar o dump acima no banco apontado por NEW_DB_URL."
Write-Host "Confirme, ANTES de continuar, que NEW_DB_URL e' de fato o Supabase Pro de destino"
Write-Host "(nao a origem, nao um projeto de teste que voce nao quer sobrescrever)."
Write-Host ""
$confirmacao = Read-Host "Digite exatamente RESTAURAR para confirmar (qualquer outra coisa cancela)"

if ($confirmacao -ne "RESTAURAR") {
    Write-Host "Cancelado pelo usuario. Nenhuma alteracao foi feita no destino."
    exit 0
}

# --- Restore ----------------------------------------------------------------

Write-Host "Restaurando... (pode levar alguns minutos, dependendo do tamanho da base)"
& pg_restore --dbname=$env:NEW_DB_URL --no-owner --no-privileges $dump.FullName
$exitCode = $LASTEXITCODE

if ($exitCode -ne 0) {
    Write-Warning "pg_restore terminou com codigo $exitCode."
    Write-Warning "Alguns avisos (ex.: 'already exists' em objetos que ja existiam no destino) podem ser normais em bancos ja inicializados pelas migrations do Supabase — revise a saida acima com atencao antes de considerar sucesso ou falha."
} else {
    Write-Host "pg_restore terminou sem erros."
}

Write-Host ""
Write-Host "Proximo passo: rodar validate-new-supabase.ps1 para conferir tabelas, contagens, functions e triggers."
