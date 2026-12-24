@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 伟大航路 · 航海志...
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:3456"
node server/index.js
pause
