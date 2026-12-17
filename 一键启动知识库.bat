@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动 知屿 · MindVault 个人知识库...
start "" cmd /c "timeout /t 2 >nul & start http://127.0.0.1:3456"
node server/index.js
pause
