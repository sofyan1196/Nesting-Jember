# Popup Pemilihan Lokasi & Folder Tanggal Baru Saat Simpan Proyek Carryover

Menambahkan popup penempatan file proyek (`.nestprint`) yang otomatis muncul ketika operator menutup panel terkunci pada pergantian tanggal baru, sehingga pengguna dapat langsung membuat/menyimpan ke folder tanggal hari ini atau memilih lokasi folder lain tanpa mengotori arsip kemarin. Sesuai preferensi operator, folder pilihan baru tersebut tidak dijadikan tujuan otomatis permanen dan aplikasi akan tetap menanyakan lokasi pada setiap penyimpanan berikutnya di sesi tersebut.

### User Review & Critical Decisions

> [!IMPORTANT] Seluruh keputusan perilaku popup sudah dikonfirmasi melalui pertanyaan klarifikasi sebelumnya. Silakan tinjau alur di bawah sebelum implementasi dimulai.

- **Confirmed Decision 1 (Pemicu Popup)**: Popup penempatan file proyek muncul otomatis tepat setelah aksi **Tutup Terkunci** (atau tutup panel) memindahkan sesi kerja dari tanggal sebelumnya ke tanggal baru dan masih terdapat desain sisa di Panel 1.
- **Confirmed Decision 2 (Opsi Penempatan di Popup)**: Popup menyediakan dua opsi utama—membuat/menyimpan ke folder tanggal baru (`YYYY-MM-DD`) atau memilih folder/lokasi lain di komputer—beserta opsi tunda (*Nanti Saja*).
- **Confirmed Decision 3 (Perilaku Simpan Berikutnya)**: Memilih folder baru pada popup bersifat satu kali (*one-off*) untuk penyimpanan tersebut dan tidak menggantikan folder bawaan secara otomatis; sesi tersebut ditandai agar penyimpanan berikutnya (`Simpan` / `Ctrl+S`) tetap menanyakan lokasi simpan lagi.

### 1. Overview & Core Concept

- **What It Does**: Ketika operator menyelesaikan cetak hari kemarin (Panel 1–9 dikunci) dan menekan **Tutup Terkunci** pada tanggal baru untuk melanjutkan panel sisa di Panel 1, aplikasi tidak langsung menimpa atau diam-diam menyimpan ke satu tempat tetap. Sebaliknya, sebuah popup penempatan proyek tampil agar operator dapat menamai ulang proyek lanjutan, lalu memilih menyimpannya ke subfolder tanggal baru (`YYYY-MM-DD`) atau menelusuri folder lain di disk.
- **Target Audience / Persona**: Operator produksi DTF harian yang memisahkan arsip cetak dan file kerja per tanggal atau per folder pelanggan/mesin.
- **Key Value**: File proyek kemarin tetap aman di folder tanggal lama, operator memiliki kendali penuh atas lokasi penyimpanan file proyek lanjutan di hari baru, dan tidak ada risiko file tersimpan diam-diam ke folder yang salah.

### 2. User Experience & Visual Design

- **Key User Flows**:
  1. **Deteksi Pergantian Tanggal & Pemulihan Sesi**: Saat aplikasi memulihkan kanvas otomatis dari sesi kemarin atau saat pengguna membuka proyek bertanggal kemarin, sistem mencatat tanggal proyek aktif sebelumnya. Begitu **Tutup Terkunci** dijalankan pada hari baru dan tersisa minimal 1 desain di kanvas, panel sisa dirapatkan menjadi Panel 1 (`DTF1`), tanggal proyek diperbarui ke hari ini, dan **Popup Lokasi Simpan Proyek** langsung terbuka.
  2. **Mengisi Nama & Memilih Tujuan**: Di dalam popup, operator melihat ringkasan panel sisa (jumlah desain, pcs, panjang roll), kolom nama proyek (otomatis terisi saran nama hari ini atau nama pelanggan sebelumnya), pemilih tanggal (default hari ini), dan pratinjau nama file `.nestprint`.
  3. **Dua Jalur Penempatan Utama**:
     - **Simpan ke Folder Tanggal Baru (`YYYY-MM-DD`)**: Jika folder induk lokal sudah pernah ditautkan, tombol ini langsung membuat subfolder `YYYY-MM-DD` dan menulis file `.nestprint` di dalamnya (atau meminta memilih folder induk terlebih dahulu bila belum pernah ditautkan).
     - **Pilih Folder / Tempat Lain**: Membuka pemilih folder atau dialog simpan sistem agar operator dapat menunjuk folder bebas mana saja (atau membuat folder baru langsung dari dialog sistem) untuk menyimpan file `.nestprint` di sana.
  4. **Penyimpanan Berikutnya Tetap Menanyakan Lokasi**: Setelah operator memilih folder baru/lain lewat popup, sesi aktif tersebut mengaktifkan mode *selalu tanya lokasi saat simpan*. Setiap kali operator menekan `Ctrl+S` atau tombol Simpan di sesi tersebut, popup penempatan muncul kembali dengan nama & tanggal terkini, bukan menulis diam-diam ke folder sementara sebelumnya.
- **Visual Identity & Theme**:
  - *Aesthetic Direction*: Selaras penuh dengan ruang kerja produksi gelap SofNest Studio yang utilitarian, ringkas, dan fokus pada keterbacaan angka serta hierarki aksi yang jelas.
  - *Color Palette & Mood*: Permukaan utama gelap netral (`#1A1B1E`), permukaan kontrol sekunder (`#232529`), garis batas tipis (`#34373D`), teks kontras tinggi (`slate-100`/`slate-200`), aksen biru langit (`sky-500`/`sky-600`) untuk aksi utama pembuatan folder tanggal, dan hijau zamrud (`emerald-500`) untuk konfirmasi lokasi tersimpan.
  - *Typography & Hierarchy*: Mempertahankan tipografi sans antarmuka yang sudah terpasang di studio dipadukan dengan angka tabular (`font-mono tabular-nums`) untuk tanggal `YYYY-MM-DD`, jumlah pcs/desain, dan pratinjau nama file `.nestprint`.
  - *Component Styling & Layout*: Modal elevasi tunggal berbatas garis tipis 1px tanpa tumpukan kartu bersarang, tanpa kapsul pill statis pada metadata (ringkasan menggunakan teks datar dengan pemisah `·`), kontrol tombol satu baris (`whitespace-nowrap`), target sentuh $\ge 40\text{px}$, dan jarak aman (`padding >= inner gap`).
- **Interactive Feedback & Motion**: Transisi buka/tutup modal ringan ($\le 200\text{ms}$), indikator status sibuk saat menulis ke disk, pesan galat yang jelas jika izin folder ditolak atau dibatalkan pengguna, serta notifikasi toast konfirmasi berisi nama file dan folder tujuan setelah berhasil tersimpan.

### 3. Key Product Decisions & Trade-Offs

- **Decision 1: Simpan Sekali ke Folder Pilihan Tanpa Mengubah Folder Tetap**
  - *Chosen Approach*: Lokasi yang dipilih melalui popup **Pilih Folder / Tempat Lain** atau folder baru sementara langsung dipakai menulis file satu kali tanpa menimpa pengaturan folder lokal utama pengguna, sekaligus menyalakan penanda sesi agar penyimpanan berikutnya kembali memunculkan popup pilihan lokasi.
  - *Why*: Menjawab langsung kebutuhan operator yang ingin fleksibel menempatkan file di folder baru atau lokasi lain dan tetap ditanya di setiap kali simpan pada hari itu, tanpa merusak folder arsip induk yang mungkin dipakai untuk proyek lain.
  - *Alternatives Considered*: Mengingat folder baru secara otomatis untuk semua `Ctrl+S` di hari itu (ditolak sesuai jawaban klarifikasi pengguna).

- **Decision 2: Dukungan Dual Lingkungan (Aplikasi Desktop & Browser Web)**
  - *Chosen Approach*: Mendukung pemilihan direktori satu kali (*one-off directory write*) beserta dialog *Save As* bawaan melalui jembatan desktop maupun File System Access API di browser, dengan fallback unduhan file `.nestprint` bertanggal jika browser membatasi akses tulis langsung.
  - *Why*: Menjamin popup bekerja mulus baik saat aplikasi dijalankan sebagai aplikasi Windows desktop maupun di tab browser/PWA.
  - *Alternatives Considered*: Hanya mengandalkan `<input>` download browser biasa (ditolak karena tidak bisa membuat subfolder tanggal otomatis maupun menaruh file ke direktori pilihan secara terstruktur).

- **Decision 3: Deteksi Tanggal Sesi Lintas Restart**
  - *Chosen Approach*: Menyertakan tanggal sesi/waktu simpan terakhir saat memulihkan kanvas otomatis setelah aplikasi ditutup semalaman, bukan hanya mengandalkan tanggal hari ini saat aplikasi dibuka.
  - *Why*: Operator sering membiarkan panel sisa di kanvas, mematikan komputer sore hari, lalu menyalakan aplikasi besok pagi dan langsung klik **Tutup Terkunci**. Tanpa memulihkan tanggal sesi kemarin, pergantian hari tidak akan terdeteksi.
  - *Alternatives Considered*: Mengandalkan perubahan jam saat aplikasi tetap terbuka saja (ditolak karena rawan terlewat pada alur kerja nyata antar hari).

### 4. Technical Architecture & Data Strategy

- **Architecture & Component Diagram**:

```text
┌───────────────────────────────────────────────────────────────────────────┐
│ Workspace & Rollover Controller                                           │
│  ├─ Hydrate Workspace (restores assets + prior session date)              │
│  ├─ Close Locked Panels / Sheet Rollover Check                           │
│  │    └─ if date changed & remaining assets > 0 ──▶ Open Location Popup   │
│  └─ Quick Save (Ctrl+S) / Modal Save                                      │
│       └─ if askLocationEachSave === true ─────────▶ Open Location Popup   │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ state & save callbacks
                                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Carryover Save Location Popup                                             │
│  ├─ Inputs: Project Name, Target Date (YYYY-MM-DD), Filename Preview      │
│  ├─ Action A: Save into Date Subfolder (YYYY-MM-DD)                       │
│  │    └─ Creates/writes into ParentFolder/YYYY-MM-DD/<file>.nestprint     │
│  ├─ Action B: Pick Another Folder / Custom Location...                    │
│  │    └─ One-off folder picker or native Save-As dialog (no overwrite)    │
│  ├─ Option: Also sync copy to In-App Archive (default checked)            │
│  └─ Action C: Later / Cancel (keeps Panel 1 ready, keeps ask-every-save)  │
└───────────────────────────────┬───────────────────────────────────────────┘
                                │ file write request
                                ▼
┌───────────────────────────────────────────────────────────────────────────┐
│ Storage & Disk Bridge Layer                                               │
│  ├─ One-Off Folder Writer (Electron IPC subdir/file write or Web FS API)  │
│  ├─ Native Save-As Writer (Desktop dialog or browser file download)       │
│  └─ In-App IndexedDB Archive (stores today's separated carryover record)  │
└───────────────────────────────────────────────────────────────────────────┘
```

- **Data Model & State**:
  - **Session Rollover & Prompt State**: Menyimpan status apakah popup penempatan sedang terbuka, tanggal asal sebelum pergantian hari, nama proyek usulan, dan boolean **`askSaveLocationEachSave`** pada sesi aktif.
  - **One-Off Folder Handle Support**: Fungsi pembaca/penulis folder sementara memungkinkan pengguna memilih direktori baru untuk penulisan satu kali (baik langsung di folder terpilih maupun membuat subfolder `YYYY-MM-DD` di dalamnya) tanpa menyimpan handle tersebut ke penyimpanan permanen folder bawaan.
  - **Hydration Date Context**: Status kanvas tersimpan otomatis menyimpan dan memulihkan tanggal proyek aktif agar pemulihan lintas hari tetap akurat saat aplikasi dibuka kembali keesokan paginya.
- **Interactive Component & State Mapping**:
  - *Rollover Trigger*: Saat **Tutup Terkunci** memicu perubahan tanggal (`rolledOverFromDate !== null`) dan masih ada aset tersisa, state popup diset terbuka dengan nama proyek hari baru dan `askSaveLocationEachSave` disiapkan untuk sesi tersebut.
  - *Action A ("Buat Folder Tanggal Baru")*: Memastikan direktori induk (menggunakan yang sudah tertaut atau membuka picker direktori sekali), membuat subfolder `YYYY-MM-DD`, menulis file `.nestprint`, opsional memperbarui Arsip Aplikasi untuk hari baru, menjaga `askSaveLocationEachSave = true`, lalu menutup popup dengan notifikasi jalur tujuan.
  - *Action B ("Pilih Folder / Lokasi Lain")*: Membuka picker direktori satu kali (dengan opsi apakah ingin dibuatkan subfolder tanggal di dalamnya atau langsung di folder tujuan) serta tombol/fallback dialog *Save As* OS untuk lokasi bebas. Jika pengguna membatalkan dialog OS/browser, popup tetap terbuka sehingga tidak ada progres yang hilang; jika berhasil disimpan, state `askSaveLocationEachSave` tetap `true` agar simpan berikutnya tetap menanyakan lokasi.
  - *Subsequent Saves (`Ctrl+S` / Tombol Simpan)*: Ketika `askSaveLocationEachSave` aktif, menekan `Ctrl+S` membuka popup pilihan lokasi dengan nama & tanggal aktif sehingga operator selalu menentukan tempat penyimpanan secara eksplisit.
- **Verification Strategy**:
  - Menambah unit test untuk transisi state pergantian hari, pemulihan tanggal sesi, dan penanda `askSaveLocationEachSave`.
  - Memverifikasi alur kompilasi TypeScript, lint, serta pengujian antarmuka langsung di browser (memicu rollover lintas tanggal, membuka popup, menguji validasi input/tutup/opsi lokasi, serta memastikan penyimpanan berikutnya tetap memunculkan popup pilihan lokasi).
