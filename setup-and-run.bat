@echo off
cd /d "%~dp0"
if not exist .env.local (
  copy .env.example .env.local >nul
  echo Created .env.local - open it and paste your free GEMINI_API_KEY from aistudio.google.com/apikey, then run this file again.
  notepad .env.local
)
echo Installing packages...
call npm install
echo.
echo Starting app at http://localhost:3000
call npm run dev
pause
