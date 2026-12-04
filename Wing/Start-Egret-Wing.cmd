@echo off
chcp 65001 >nul
setlocal
set "PATH=C:\Users\cnedw\Documents\Codex\2026-10-08\bai\work\toolchains\node-v26.7.0-win-x64;%PATH%"
cd /d "%~dp0"
node bin/egret-wing.mjs
pause
