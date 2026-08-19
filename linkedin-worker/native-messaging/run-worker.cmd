@echo off
REM Invocado pelo Chrome (Native Messaging) — nunca chamado manualmente pelo
REM usuário. Roda o worker via tsx (já instalado como devDependency deste
REM pacote), sem depender de npx/rede. stdout/stdin ficam reservados para o
REM protocolo binário do Native Messaging; qualquer log do worker vai para
REM um arquivo local (ver src/index.ts), nunca para stdout/stderr deste
REM processo.
"%~dp0..\node_modules\.bin\tsx.cmd" "%~dp0..\src\index.ts"
