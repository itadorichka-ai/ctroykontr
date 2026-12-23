@echo off
title STROYKONTUR B2B Server
cd /d "%~dp0"

echo ============================================================
echo   STROYKONTUR B2B - Starting Server and Web Platform
echo ============================================================
echo.

set "PY_EXE="

if exist "%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe" (
    set "PY_EXE=%LOCALAPPDATA%\Python\pythoncore-3.14-64\python.exe"
)

if not defined PY_EXE (
    for /d %%D in ("%LOCALAPPDATA%\Python\pythoncore-*") do (
        if exist "%%D\python.exe" set "PY_EXE=%%D\python.exe"
    )
)

if not defined PY_EXE (
    for /d %%D in ("%LOCALAPPDATA%\Programs\Python\Python*") do (
        if exist "%%D\python.exe" set "PY_EXE=%%D\python.exe"
    )
)

if not defined PY_EXE (
    where py >nul 2>&1
    if %errorlevel%==0 (
        set "PY_EXE=py -3"
    )
)

if not defined PY_EXE (
    python -c "import sys" >nul 2>&1
    if %errorlevel%==0 (
        set "PY_EXE=python"
    )
)

if not defined PY_EXE (
    echo [ERROR] Python executable was not found on this PC.
    echo Please install Python 3.11+ from python.org and check "Add Python to PATH".
    pause
    exit /b 1
)

echo [1/3] Using Python: %PY_EXE%
echo [2/3] Checking FastAPI, Uvicorn, Pydantic...
%PY_EXE% -m pip install --upgrade fastapi uvicorn pydantic
if %errorlevel% neq 0 (
    echo [ERROR] Failed to install dependencies. Check your internet connection.
    pause
    exit /b 1
)

echo.
echo [3/3] Starting Uvicorn server on http://127.0.0.1:8000 ...
start "" cmd /c "timeout /t 2 /nobreak >nul && start http://127.0.0.1:8000"
%PY_EXE% -m uvicorn backend.main:app --reload --host 0.0.0.0 --port 8000
pause
