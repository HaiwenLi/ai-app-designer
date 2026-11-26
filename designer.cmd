@echo off
node "%~dp0src\launch.mjs" %*
if errorlevel 1 pause
