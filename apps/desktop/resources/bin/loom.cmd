@echo off
rem The `loom` command (plan step 6.4): Loom's own binary run as Node, with the
rem command's bundle beside the server and the web build in resources.
setlocal
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\Loom.exe" "%~dp0..\cli\loom.mjs" %*
