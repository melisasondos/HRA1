@echo off
chcp 65001 >nul
setlocal EnableExtensions EnableDelayedExpansion

cd /d "%~dp0"

echo ============================================================
echo   PetroHRA (BIPC) - Offline On-Premise Server Launcher
echo ============================================================

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js 20+ not found in PATH. Please install Node.js LTS.
  pause
  exit /b 1
)

if not exist "dist\index.html" (
  echo [ERROR] dist\index.html not found. Run "npm run build" first.
  pause
  exit /b 1
)

if not exist "dist-server\server.mjs" (
  echo [ERROR] dist-server\server.mjs not found. Run "npm run build" first.
  pause
  exit /b 1
)

if exist ".env" (
  for /f "usebackq tokens=1,* delims==" %%A in (".env") do (
    set "line=%%A"
    if not "!line!"=="" if not "!line:~0,1!"=="#" (
      set "%%A=%%B"
    )
  )
)

set "NODE_ENV=production"
if "%PORT%"=="" set "PORT=3000"
if "%PGLITE_DATA_DIR%"=="" set "PGLITE_DATA_DIR=%~dp0data\postgres_local"
if "%SESSION_SECRET%"=="" set "SESSION_SECRET=petrohra-bipc-onpremise-offline-secret-change-me"

echo [INFO] Port: %PORT%
echo [INFO] Local DB Dir: %PGLITE_DATA_DIR%
echo [INFO] Starting offline server at http://localhost:%PORT% ...
echo.

node dist-server\server.mjs
if errorlevel 1 (
  echo.
  echo [ERROR] Server exited with an error.
  pause
  exit /b 1
)

endlocal
