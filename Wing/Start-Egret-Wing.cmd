@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"
node bin/egret-wing.mjs
pause
