@echo off
cd /d "%~dp0"
where py >nul 2>nul
if not errorlevel 1 (
  start "DrDTT local" py -m http.server 8080 --bind 127.0.0.1
) else (
  where python >nul 2>nul
  if errorlevel 1 (echo Python not installed. Open index.html directly. & pause & exit /b 1)
  start "DrDTT local" python -m http.server 8080 --bind 127.0.0.1
)
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8080/index.html
