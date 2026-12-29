@echo off
cd /d "%~dp0"
if not exist node_modules call npm ci --ignore-scripts
node server/index.js
pause
