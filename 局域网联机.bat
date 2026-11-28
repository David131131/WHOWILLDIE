@echo off
chcp 65001 >nul
rem Windows: double-click to start LAN play. Friends on the same Wi-Fi open the address it prints.
cd /d "%~dp0"
where npm >nul 2>nul || (echo 没找到 Node.js。先去 https://nodejs.org 下载安装 LTS 版本，然后再双击这个文件。 & pause & exit /b 1)
if not exist node_modules call npm install
call npm run lan
pause
