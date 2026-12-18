@echo off
setlocal
pushd "%~dp0" || exit /b 1
docker compose -f compose.yaml down
if errorlevel 1 (
  echo Could not stop the lab. Check Docker Desktop.
  popd
  pause
  exit /b 1
)
popd
exit /b 0
