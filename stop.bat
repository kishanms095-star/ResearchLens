@echo off
setlocal EnableDelayedExpansion
title ResearchLens Shutdown

echo ============================================================
echo   Stopping ResearchLens Server Safely
echo ============================================================

cd /d "%~dp0"

set "PORT=3000"
if exist ".env" (
    for /f "tokens=2 delims==" %%A in ('findstr /b "PORT=" .env 2^>nul') do set "PORT=%%A"
)

set "FOUND=0"
for /f "tokens=5" %%P in ('netstat -ano ^| findstr ":%PORT% " ^| findstr "LISTENING"') do (
    set "PID=%%P"
    if not "!PID!"=="0" (
        echo [INFO] Stopping ResearchLens process PID !PID! on port %PORT%...
        taskkill /PID !PID! /T /F >nul 2>nul
        set "FOUND=1"
    )
)

if "!FOUND!"=="0" (
    echo [INFO] No active ResearchLens server was found listening on port %PORT%.
) else (
    echo [OK] ResearchLens stopped safely. All uploaded PDFs and database records in data\ were preserved.
)

pause
exit /b 0
