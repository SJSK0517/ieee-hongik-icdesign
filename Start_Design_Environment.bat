@echo off
setlocal EnableExtensions DisableDelayedExpansion
pushd "%~dp0" || exit /b 1
rem Explorer may still have the PATH it inherited before Docker Desktop was installed.
set "DESKTOP_BIN="
for %%D in ("%LOCALAPPDATA%\Programs\DockerDesktop\resources\bin" "%ProgramFiles%\Docker\Docker\resources\bin") do (
  if not defined DESKTOP_BIN if exist "%%~D\docker.exe" set "DESKTOP_BIN=%%~D"
)
if defined DESKTOP_BIN set "PATH=%DESKTOP_BIN%;%PATH%"
set "NoDefaultCurrentDirectoryInExePath=1"
for %%F in (docker.exe) do set "DOCKER_CLI=%%~$PATH:F"
if not defined DOCKER_CLI (
  echo Docker CLI not found. Install Docker Desktop or add its resources\bin folder to PATH.
  goto :failed
)
docker.exe compose version >nul 2>&1
if errorlevel 1 (
  echo Docker Compose is missing. Check your Docker Desktop installation.
  goto :failed
)
if /i "%~1"=="--stop" goto :stop
call :engine
if not defined ENGINE if defined DESKTOP_BIN if not defined DOCKER_HOST (
  echo Waiting for Docker Desktop...
  docker.exe desktop start --timeout 90
  call :engine
)
if not defined ENGINE (
  docker.exe info --format "{{.OSType}}"
  echo Cannot reach the Docker engine. Check Docker Desktop and the active Docker context.
  goto :failed
)
if /i not "%ENGINE%"=="linux" (
  echo The current Docker engine is %ENGINE%. Switch Docker Desktop to Linux containers.
  goto :failed
)
docker.exe image inspect hongik-ic-lab:sky130a-0.10.0 >nul 2>&1
if errorlevel 1 (
  if not exist "hongik-ic-lab.tar" (
    echo Missing hongik-ic-lab.tar. Extract the complete student ZIP first.
    goto :failed
  )
  echo Loading the classroom image. This is only needed once.
  docker.exe load -i "hongik-ic-lab.tar"
  if errorlevel 1 goto :failed
)
docker.exe compose -f compose.yaml up -d --no-build --pull never --wait --wait-timeout 90
if errorlevel 1 (
  docker.exe compose -f compose.yaml logs --tail 25 studio
  echo Check Docker Desktop and local port 3000.
  goto :failed
)
echo Hongik IC Lab is ready at http://127.0.0.1:3000/
if /i not "%~1"=="--no-browser" start "" "http://127.0.0.1:3000/"
goto :done

:engine
rem Read the actual token. FINDSTR /X can reject LF-only output from docker.exe.
set "ENGINE="
for /f "tokens=1" %%O in ('docker.exe info --format "{{.OSType}}" 2^>nul') do set "ENGINE=%%O"
exit /b 0

:stop
docker.exe compose -f compose.yaml down
if errorlevel 1 goto :failed
:done
popd
exit /b 0
:failed
popd
if /i not "%~1"=="--no-browser" pause
exit /b 1
