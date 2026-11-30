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

REM The database: the local Postgres in Docker (docker-compose.dev.yml). Already running is fine.
where docker >nul 2>nul
if errorlevel 1 (
  echo Docker not found. ApplyAlter needs Postgres: install Docker Desktop and run this again,
  echo or set DATABASE_URL in backend\.env.development to a Postgres database you already have.
) else (
  call npm run db || goto :dberror
)

start "" cmd /c "timeout /t 8 >nul && start http://localhost:3000"
call npm run dev
goto :eof

:dberror
echo.
echo The database didn't start. Make sure Docker Desktop is running, then try again.
pause
goto :eof

:error
echo.
echo Setup failed. Make sure Python 3.10+ and Node.js 20+ are installed.
pause
