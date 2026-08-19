<#
.SYNOPSIS
  Registra o Native Messaging Host do worker local (LinkedIn Scr Extension)
  no Chrome, para o usuário atual -SEM privilégio de administrador (usa só
  HKCU, nunca HKLM; documentação oficial do Chrome confirma que HKCU é
  suficiente para "por usuário").

.DESCRIPTION
  1. Gera o manifesto do host (host-manifest.template.json com os
     placeholders preenchidos) em um diretório estável do usuário.
  2. Cria/atualiza a chave do registro
     HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.ecprojetos.mineops_linkedin_worker
     apontando para esse manifesto.

  IDEMPOTENTE: pode ser executado de novo com segurança -sobrescreve o
  manifesto e o valor do registro, nunca duplica nem falha por já existir.

  NÃO é executado automaticamente por nenhuma tarefa do Claude Code -só o
  usuário decide quando rodar isto, depois de conferir o ID real da
  extensão em chrome://extensions (modo desenvolvedor ligado).

.PARAMETER ExtensionId
  ID da extensão "EC Projetos -Extrator LinkedIn" tal como aparece em
  chrome://extensions (32 letras minúsculas a-p). Obrigatório -nunca
  inventado por este script.

.EXAMPLE
  .\install-windows.ps1 -ExtensionId "abcdefghijklmnopabcdefghijklmnop"
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[a-p]{32}$')]
  [string]$ExtensionId
)

$ErrorActionPreference = "Stop"

$raizWorker = Split-Path -Parent $PSScriptRoot
$caminhoRunCmd = Join-Path $PSScriptRoot "run-worker.cmd"
if (-not (Test-Path $caminhoRunCmd)) {
  throw "run-worker.cmd não encontrado em $PSScriptRoot -este script deve rodar de dentro de linkedin-worker\native-messaging."
}

$diretorioDestino = Join-Path $env:LOCALAPPDATA "mineops-linkedin-worker"
New-Item -ItemType Directory -Force -Path $diretorioDestino | Out-Null

$templatePath = Join-Path $PSScriptRoot "host-manifest.template.json"
# -Encoding UTF8 explícito: sem isso, o PowerShell 5.1 lê um arquivo UTF-8
# sem BOM pela codepage ANSI e corrompe os acentos da descrição (achado
# desta tarefa, confirmado num dry-run isolado antes de qualquer execução
# real deste script).
$manifesto = Get-Content -Raw -Encoding UTF8 -Path $templatePath
$manifesto = $manifesto.Replace("__CAMINHO_ABSOLUTO_RUN_WORKER_CMD__", $caminhoRunCmd.Replace("\", "\\"))
$manifesto = $manifesto.Replace("__ID_DA_EXTENSAO__", $ExtensionId)

$manifestoDestino = Join-Path $diretorioDestino "com.ecprojetos.mineops_linkedin_worker.json"
Set-Content -Path $manifestoDestino -Value $manifesto -Encoding UTF8 -NoNewline

$chaveRegistro = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.ecprojetos.mineops_linkedin_worker"
New-Item -Path $chaveRegistro -Force | Out-Null
Set-ItemProperty -Path $chaveRegistro -Name "(Default)" -Value $manifestoDestino

Write-Host "Native Messaging Host registrado para o usuário atual (HKCU, sem admin):"
Write-Host "  Manifesto: $manifestoDestino"
Write-Host "  Registro:  $chaveRegistro"
Write-Host ""
Write-Host "Próximo passo: rode 'npm run login' dentro de $raizWorker para autenticar no LinkedIn (janela visível, login manual)."
