@echo off
rem Starts the API and the website on this computer
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe goto novenv
set "ALLOWED_ORIGINS=http://127.0.0.1:5500"
set "CONTACT_EMAIL=you@example.com"
start "API" cmd /k .venv\Scripts\python -m uvicorn app.main:create_app --factory --port 8000
start "SITE" cmd /k .venv\Scripts\python -m http.server 5500 --bind 127.0.0.1 --directory web
timeout /t 3 >nul
start http://127.0.0.1:5500
exit /b
:novenv
echo Run first:  python -m venv .venv  and  .venv\Scripts\python -m pip install -r requirements-dev.txt
pause
