@echo off
setlocal EnableExtensions DisableDelayedExpansion
chcp 65001 >nul
title Instalar HERUPU
set "PATH=%ProgramFiles%\nodejs;%PATH%"
set "PASTA=%LOCALAPPDATA%\HERUPU-PC"
set "SITE=https://ia.herupusistemas.com.br/pc"
set "NET=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319"
if not exist "%NET%\csc.exe" set "NET=%WINDIR%\Microsoft.NET\Framework\v4.0.30319"
echo.
echo  HERUPU no computador
echo.
node --version >nul 2>&1
if errorlevel 1 (
  echo Falta o Node.js. Instale pelo site nodejs.org e rode de novo.
  pause
  exit /b 1
)
if not exist "%NET%\csc.exe" (
  echo Falta o .NET Framework 4, que normalmente ja vem no Windows 10 e 11.
  pause
  exit /b 1
)
if not exist "%PASTA%" mkdir "%PASTA%"
echo 1 de 3  Baixando...
for %%F in (herupu-pc.js HERUPU.cs herupu.ico) do (
  curl -fsS -o "%PASTA%\%%F.novo" "%SITE%/%%F"
  if errorlevel 1 goto :falhou
)
findstr /c:"HERUPU PC" "%PASTA%\herupu-pc.js.novo" >nul
if errorlevel 1 goto :falhou
findstr /c:"class Piloto" "%PASTA%\HERUPU.cs.novo" >nul
if errorlevel 1 goto :falhou
echo 2 de 3  Fechando a versao antiga, se estiver aberta...
taskkill /im HERUPU.exe /t /f >nul 2>&1
for %%F in (herupu-pc.js HERUPU.cs herupu.ico) do move /y "%PASTA%\%%F.novo" "%PASTA%\%%F" >nul
echo 3 de 3  Montando o programa...
"%NET%\csc.exe" /nologo /codepage:65001 /target:winexe /platform:anycpu /optimize+ /win32icon:"%PASTA%\herupu.ico" /out:"%PASTA%\HERUPU.exe" /lib:"%NET%\WPF" /r:System.dll /r:System.Core.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll /r:System.Web.Extensions.dll /r:UIAutomationClient.dll /r:UIAutomationTypes.dll /r:WindowsBase.dll "%PASTA%\HERUPU.cs" > "%PASTA%\montagem.txt" 2>&1
if errorlevel 1 (
  echo Nao consegui montar o programa. Mande um print desta janela:
  type "%PASTA%\montagem.txt"
  pause
  exit /b 1
)
powershell -NoProfile -Command "$w=New-Object -ComObject WScript.Shell; $s=$w.CreateShortcut((Join-Path ([Environment]::GetFolderPath('Desktop')) 'HERUPU.lnk')); $s.TargetPath=(Join-Path $env:PASTA 'HERUPU.exe'); $s.WorkingDirectory=$env:PASTA; $s.Save()"
choice /c SN /n /m "Abrir o HERUPU sozinho quando o Windows ligar? [S/N] "
if errorlevel 2 goto :semInicio
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Startup'); Remove-Item (Join-Path $d 'HERUPU PC.lnk') -ErrorAction SilentlyContinue; $s=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $d 'HERUPU.lnk')); $s.TargetPath=(Join-Path $env:PASTA 'HERUPU.exe'); $s.WorkingDirectory=$env:PASTA; $s.Save()"
goto :abrir
:semInicio
powershell -NoProfile -Command "$d=[Environment]::GetFolderPath('Startup'); Remove-Item (Join-Path $d 'HERUPU.lnk'),(Join-Path $d 'HERUPU PC.lnk') -ErrorAction SilentlyContinue"
:abrir
start "" "%PASTA%\HERUPU.exe"
echo.
echo Pronto. O HERUPU fica perto do relogio. Pode fechar esta janela.
timeout /t 8 >nul
exit /b 0
:falhou
echo Nao consegui baixar. Confira a internet e se o servidor do HERUPU foi atualizado.
pause
exit /b 1
