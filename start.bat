@echo off
REM Double-click to start JobPilot and open it in your browser.
REM Uses the fast production build (pages open instantly). For code editing use: npm run dev
cd /d "%~dp0"

if not exist node_modules (
  echo First run: installing everything, this takes a few minutes...
  call npm run setup || goto :error
)
if not exist backend\.env (
  copy backend\.env.example backend\.env >nul
  echo Created backend\.env
)

echo Building the app (about a minute), then starting it...
start "" cmd /c "timeout /t 90 >nul && start http://localhost:3000"
call npm start
goto :eof

:error
echo.
echo Setup failed. Make sure Python 3.10+ and Node.js 18+ are installed.
pause
