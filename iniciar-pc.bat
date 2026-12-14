@echo off
rem PokeHubIdle - versao de PC (o mesmo app do celular). Feche o hub antigo antes: cada conta aceita uma conexao so.
cd /d "%~dp0"
if not exist node_modules\electron (
  echo Instalando o necessario na primeira vez...
  call npm install
)
call npm run pc
