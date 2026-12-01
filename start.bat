@echo off
setlocal EnableDelayedExpansion
title ResearchLens Startup

echo ============================================================
echo   ResearchLens - Evidence-Based Research Paper Comparison
echo ============================================================

cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js is not installed or not in PATH.
    echo Please install Node.js 20+ from https://nodejs.org/ and try again.
    pause
    exit /b 1
)

if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [INFO] Created .env from .env.example.
    ) else (
        echo [WARNING] Neither .env nor .env.example was found. Proceeding with defaults.
    )
)

if not exist "node_modules" (
    echo [INFO] Installing application dependencies...
    call npm install
    if errorlevel 1 (
        echo [ERROR] Dependency installation failed.
        pause
        exit /b 1
    )
)

set "PORT=3000"
for /f "tokens=2 delims==" %%A in ('findstr /b "PORT=" .env 2^>nul') do set "PORT=%%A"

netstat -ano | findstr ":%PORT% " | findstr "LISTENING" >nul
if not errorlevel 1 (
    echo [WARNING] A server is already listening on port %PORT%.
    echo Run stop.bat first if you want to restart ResearchLens.
    start "" "http://localhost:%PORT%"
    exit /b 0
)

if not exist "data" mkdir data
if not exist "data\uploads" mkdir data\uploads
if not exist "data\processed" mkdir data\processed
if not exist "data\results" mkdir data\results

echo [INFO] Starting ResearchLens server on port %PORT%...
start "ResearchLens Server" /b cmd /c "npx tsx server.ts > data\server.log 2>&1"

timeout /t 3 /nobreak >nul

set "LAN_IP="
for /f "tokens=2 delims=:" %%I in ('ipconfig ^| findstr /c:"IPv4 Address"') do (
    set "RAW_IP=%%I"
    set "LAN_IP=!RAW_IP: =!"
)

echo.
echo [READY] Local Access URL:  http://localhost:%PORT%
if defined LAN_IP (
    echo [READY] Mobile Wi-Fi URL:  http://%LAN_IP%:%PORT%
)
echo [INFO] Press Ctrl+C or double-click stop.bat to shut down safely.
echo.

where chrome >nul 2>nul
if not errorlevel 1 (
    start chrome "http://localhost:%PORT%"
) else if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" "http://localhost:%PORT%"
) else if exist "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe" "http://localhost:%PORT%"
) else (
    echo [INFO] Google Chrome executable not auto-detected. Open http://localhost:%PORT% manually.
)

exit /b 0
