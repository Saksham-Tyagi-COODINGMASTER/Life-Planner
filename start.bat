@echo off
rem Lifetime Planner - one-command start for Windows.
setlocal
cd /d "%~dp0"

set "PY=py -3"
where py >nul 2>nul
if errorlevel 1 set "PY=python"
%PY% --version >nul 2>nul
if errorlevel 1 (
  echo.
  echo Python was not found. Install Python 3.11 or newer from https://www.python.org/downloads/
  echo and tick "Add python.exe to PATH" during setup, then run start.bat again.
  echo.
  pause
  exit /b 1
)

if not exist "backend\.venv\Scripts\python.exe" (
  echo Creating Python virtual environment in backend\.venv ...
  %PY% -m venv backend\.venv
  if errorlevel 1 goto :fail
)

echo Checking backend dependencies ...
"backend\.venv\Scripts\python.exe" -m pip install --disable-pip-version-check -q -r backend\requirements.txt
if errorlevel 1 goto :fail

if not exist "frontend\dist\index.html" (
  where npm >nul 2>nul
  if errorlevel 1 (
    echo.
    echo frontend\dist is missing and Node.js was not found.
    echo Install Node.js 20+ from https://nodejs.org/ and run start.bat again,
    echo or extract the release ZIP again so that frontend\dist is restored.
    echo.
    pause
    exit /b 1
  )
  echo Building the frontend ^(first run only^) ...
  pushd frontend
  call npm ci
  if errorlevel 1 call npm install
  call npm run build
  if errorlevel 1 (
    popd
    goto :fail
  )
  popd
)

set "PORT=8000"
if defined LP_PORT set "PORT=%LP_PORT%"
set "URL=http://127.0.0.1:%PORT%"
echo.
echo Starting Lifetime Planner at %URL%
echo Keep this window open while you use the app. Close it or press Ctrl+C to stop.
echo.

start "" /b cmd /c "timeout /t 3 /nobreak >nul & start %URL%"
"backend\.venv\Scripts\python.exe" -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port %PORT%
goto :eof

:fail
echo.
echo Startup failed. Read the message above, or see the Troubleshooting section in README.md.
echo.
pause
exit /b 1
