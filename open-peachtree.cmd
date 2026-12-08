@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if errorlevel 1 (
  echo Peachtree Stockroom requires Node.js 22 or later.
  pause
  exit /b 1
)
node server.mjs --open
if errorlevel 1 pause
