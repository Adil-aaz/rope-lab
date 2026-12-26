@echo off
setlocal
cd /d "%~dp0"
where node.exe >nul 2>&1 || goto missing
node -e "if (+process.versions.node.split('.')[0] < 24) process.exit(1)" || goto missing
if not exist node_modules\playwright-core\package.json (
  echo Installing dependencies from package-lock.json ...
  call npm.cmd ci || goto fail
)
node tools/r01fix/owner.mjs %*
if errorlevel 1 goto fail
echo Completed. Results are in the local owner-results folder.
pause
exit /b 0
:missing
echo Install Node.js 24 with npm and Microsoft Edge, then reopen this file.
:fail
echo Benchmark did not finish. Keep any JSON already saved.
pause
exit /b 1
