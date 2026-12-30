@echo off
chcp 65001 >nul
cd /d "%~dp0.."
python tools\build.py
if errorlevel 9009 py tools\build.py
pause
