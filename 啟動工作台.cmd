@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 goto nonode
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:8795"
node research-server.cjs
pause
exit /b
:nonode
echo 找不到 Node.js。請依 README.md 安裝後再啟動。
pause
