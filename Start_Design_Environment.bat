@echo off
setlocal
pushd "%~dp0" || exit /b 1
docker info --format "{{.OSType}}" 2>nul | findstr /x "linux" >nul
if errorlevel 1 (
  echo Start Docker Desktop in Linux containers mode, then run this file again.
  goto :failed
)
docker compose version >nul 2>&1
if errorlevel 1 (
  echo Docker Compose v2 is required. Check your Docker Desktop installation.
  goto :failed
)
docker image inspect hongik-ic-lab:sky130a-0.1.0 >nul 2>&1
if errorlevel 1 (
  if not exist "hongik-ic-lab.tar" (
    echo Missing hongik-ic-lab.tar. Extract the complete student ZIP first.
    goto :failed
  )
  echo Loading the classroom image. This is only needed once.
  docker load -i "hongik-ic-lab.tar"
  if errorlevel 1 goto :failed
)
docker compose -f compose.yaml up -d --no-build --pull never --wait --wait-timeout 90
if errorlevel 1 (
  docker compose -f compose.yaml logs --tail 25 studio
  echo Check Docker Desktop and local port 3000.
  goto :failed
)
start "" "http://127.0.0.1:3000/"
popd
exit /b 0
:failed
popd
pause
exit /b 1
