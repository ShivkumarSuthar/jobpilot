@echo off
REM Double-click to start the Job Hunting Agent (backend + frontend) and open the browser.
cd /d "%~dp0"

if not exist node_modules (
  echo First run: installing everything, this takes a few minutes...
  call npm run setup || goto :error
)
if not exist backend\.env (
  copy backend\.env.example backend\.env >nul
  echo Created backend\.env - add your API keys there.
)

start "" cmd /c "timeout /t 8 >nul && start http://localhost:3000"
call npm run dev
goto :eof

:error
echo.
echo Setup failed. Make sure Python 3.10+ and Node.js 18+ are installed.
pause
