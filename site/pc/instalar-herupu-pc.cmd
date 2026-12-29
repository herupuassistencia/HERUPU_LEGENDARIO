@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title HERUPU PC
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "PASTA=%LOCALAPPDATA%\HERUPU-PC"
set "SITE=https://ia.herupusistemas.com.br/pc"
node --version >nul 2>&1
if errorlevel 1 (
  echo Falta o Node.js. Instale pelo site nodejs.org e rode de novo.
  pause
  exit /b 1
)
if not exist "%PASTA%" mkdir "%PASTA%"
echo Baixando o HERUPU PC...
curl -fsS -o "%PASTA%\herupu-pc.novo.js" "%SITE%/herupu-pc.js"
if errorlevel 1 goto :falhou
findstr /c:"HERUPU PC" "%PASTA%\herupu-pc.novo.js" >nul
if errorlevel 1 goto :falhou
move /y "%PASTA%\herupu-pc.novo.js" "%PASTA%\herupu-pc.js" >nul
>"%PASTA%\Abrir HERUPU PC.cmd" echo @echo off
>>"%PASTA%\Abrir HERUPU PC.cmd" echo title HERUPU PC
>>"%PASTA%\Abrir HERUPU PC.cmd" echo set "PATH=%%ProgramFiles%%\nodejs;%%PATH%%"
>>"%PASTA%\Abrir HERUPU PC.cmd" echo node "%%~dp0herupu-pc.js"
>>"%PASTA%\Abrir HERUPU PC.cmd" echo pause
choice /c SN /n /m "Abrir o HERUPU PC sozinho quando o Windows ligar? [S/N] "
if errorlevel 2 goto :abrir
powershell -NoProfile -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Startup')) 'HERUPU PC.lnk')); $s.TargetPath=(Join-Path $env:PASTA 'Abrir HERUPU PC.cmd'); $s.WindowStyle=7; $s.Save()"
:abrir
start "HERUPU PC" "%PASTA%\Abrir HERUPU PC.cmd"
exit /b 0
:falhou
echo Nao consegui baixar. Confira a internet e se o servidor do HERUPU foi atualizado.
pause
exit /b 1
