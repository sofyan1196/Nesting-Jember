@echo off
setlocal
title Build NestPrint Studio (.exe)

echo ========================================================
echo   NestPrint Studio - Builder Aplikasi Windows (.exe)
echo   Output: Installer Setup + Portable .exe (x64)
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang di Windows ini.
  echo Silakan pasang Node.js LTS dari https://nodejs.org lalu jalankan ulang file ini.
  pause
  exit /b 1
)

echo [1/3] Memeriksa dependensi aplikasi...
call npm install
if errorlevel 1 (
  echo [ERROR] Gagal menjalankan npm install.
  pause
  exit /b 1
)

echo.
echo [2/3] Menyiapkan Electron dan Electron Builder (lokal)...
call npm install --no-save electron electron-builder
if errorlevel 1 (
  echo [ERROR] Gagal memasang paket Electron Builder.
  pause
  exit /b 1
)

echo.
echo [3/3] Membangun aplikasi web dan mengompilasi .exe...
call npm run dist:win
if errorlevel 1 (
  echo [ERROR] Proses build .exe gagal. Periksa log di atas.
  pause
  exit /b 1
)

echo.
echo [SELESAI] File .exe berhasil dibuat di folder "release\":
echo   - NestPrint Studio Setup 1.0.0.exe
echo   - NestPrint Studio Portable 1.0.0.exe
echo.
if exist "release" start "" "release"
pause
