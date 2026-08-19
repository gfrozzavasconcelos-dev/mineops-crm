<#
.SYNOPSIS
  Remove o registro do Native Messaging Host do worker local — reversão
  completa e segura do que install-windows.ps1 fez (mesmo escopo HKCU, sem
  admin).

.DESCRIPTION
  Remove a chave HKCU:\Software\Google\Chrome\NativeMessagingHosts\
  com.ecprojetos.mineops_linkedin_worker e, se presente, o arquivo de
  manifesto gerado em %LOCALAPPDATA%\mineops-linkedin-worker\. IDEMPOTENTE —
  rodar quando nada está instalado não é erro.

  NÃO apaga o perfil dedicado do Chrome usado pelo worker (sessão do
  LinkedIn) nem a fila persistida — só desregistra o host nativo. Para
  remover também a sessão salva, apague manualmente a pasta
  %APPDATA%\mineops-linkedin-worker (fora do escopo deste script, decisão
  separada do usuário).
#>
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

$chaveRegistro = "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.ecprojetos.mineops_linkedin_worker"
if (Test-Path $chaveRegistro) {
  Remove-Item -Path $chaveRegistro -Force -Recurse -Confirm:$false
  Write-Host "Chave de registro removida: $chaveRegistro"
} else {
  Write-Host "Nenhuma chave de registro encontrada (já estava desinstalado): $chaveRegistro"
}

$manifestoDestino = Join-Path $env:LOCALAPPDATA "mineops-linkedin-worker\com.ecprojetos.mineops_linkedin_worker.json"
if (Test-Path $manifestoDestino) {
  Remove-Item -Path $manifestoDestino -Force -Confirm:$false
  Write-Host "Manifesto removido: $manifestoDestino"
} else {
  Write-Host "Nenhum manifesto encontrado em: $manifestoDestino"
}

Write-Host ""
Write-Host "Native Messaging Host desregistrado. A extensão volta a usar só o modo legado (janela do navegador)."
