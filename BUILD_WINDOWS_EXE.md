# Cara Build NestPrint Studio Menjadi File `.exe` (Windows)

Proyek ini sudah dilengkapi wrapper **Electron** dan konfigurasi **electron-builder** untuk menghasilkan dua format file sekaligus:
- **Installer Windows**: `NestPrint Studio Setup 1.0.0.exe` (dengan shortcut Desktop & Start Menu)
- **Portable**: `NestPrint Studio Portable 1.0.0.exe` (langsung jalan tanpa instalasi)

---

## Opsi 1: Build Langsung di PC Windows (Klik 2×)

1. Ekstrak folder proyek ini di PC Windows.
2. Pastikan **Node.js (LTS v20 atau lebih baru)** sudah terpasang (`https://nodejs.org`).
3. Klik dua kali file **`build-exe.bat`** di folder utama proyek.
4. Tunggu proses selesai — folder **`release\`** akan otomatis terbuka berisi kedua file `.exe`.

*(Alternatif lewat terminal Command Prompt / PowerShell)*:
```bat
npm install
npm install --no-save electron electron-builder
npm run dist:win
```

---

## Opsi 2: Build Otomatis lewat GitHub Actions (Tanpa Install Node.js di PC Toko)

1. Push proyek ini ke repositori GitHub Anda (branch `main` atau `master`).
2. Buka tab **Actions** di GitHub → pilih workflow **Build Windows EXE** → klik **Run workflow** (atau otomatis berjalan saat `push`).
3. Setelah selesai, unduh file zip **`nestprint-studio-windows-exe`** dari bagian **Artifacts** yang berisi file Setup Installer dan Portable `.exe`.

---

## Catatan Pengiriman ke FlexiPRINT Titan di Versi `.exe`

Saat berjalan di aplikasi desktop `.exe`, tombol **Pilih Hot Folder** di modal Export akan langsung membuka dialog **Browse Folder Windows** standar agar Anda dapat memilih folder tujuan cetak (misalnya `C:\DTF_HotFolder`) dan menulis file TIFF/PDF langsung tanpa batas izin browser.
