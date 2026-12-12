@echo off
rem Abre la intranet, la administracion y la app en este computador, con un colegio inventado.
rem Doble clic en este archivo. No necesita XAMPP ni "npm install": solo Node.js (nodejs.org, version LTS).
chcp 65001 >nul
cd /d "%~dp0"
title Intranet y App - prueba en este computador
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Falta instalar Node.js. Se abrira la pagina para descargarlo: elige la version LTS,
  echo   instalalo y vuelve a hacer doble clic en este archivo.
  echo.
  start "" https://nodejs.org
  pause
  exit /b
)
node -e "const v=process.versions.node.split('.').map(Number);process.exit(v[0]>22||(v[0]===22&&v[1]>=13)?0:1)"
if errorlevel 1 (
  echo.
  echo   Tu Node.js es muy antiguo. Instala la version LTS desde nodejs.org y vuelve a intentarlo.
  echo.
  start "" https://nodejs.org
  pause
  exit /b
)
echo.
echo   Preparando el colegio inventado (la primera vez tarda un poco)...
echo   Cuando este lista se abre sola en el navegador. Para cerrarla, cierra esta ventana.
echo.
node --no-warnings scripts/local.mjs --demo --abrir
pause
