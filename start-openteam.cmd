@echo off
setlocal
title OpenTeam Local Service
set "OT_NODE=node"
if exist "%ProgramFiles%\nodejs\node.exe" set "OT_NODE=%ProgramFiles%\nodejs\node.exe"
"%OT_NODE%" "%~dp0local-deploy\openteam-deploy.mjs" run
set "OT_EXIT=%ERRORLEVEL%"
if not "%OT_EXIT%"=="0" pause
exit /b %OT_EXIT%
