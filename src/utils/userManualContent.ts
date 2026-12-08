export type ManualDiagramId =
  | 'workflow_speed'
  | 'nesting_pro'
  | 'spotwhite_anatomy'
  | 'color_icc_parity'
  | 'software_scorecard';

export interface ManualStepItem {
  stepTitle: string;
  detail: string;
}

export interface ManualCallout {
  tone: 'tip' | 'warning' | 'advantage';
  title: string;
  body: string;
}

export interface ManualChapter {
  id: string;
  numberLabel: string;
  title: string;
  subtitle: string;
  intro: string;
  diagramId: ManualDiagramId;
  diagramCaption: string;
  steps: ManualStepItem[];
  callout: ManualCallout;
}

export interface SoftwareComparisonRow {
  aspect: string;
  sofnest: string;
  illustrator: string;
  coreldraw: string;
  photoshop: string;
  ripOnly: string;
}

export interface ManualShortcutRow {
  keys: string;
  action: string;
  benefit: string;
}

export const SOFTWARE_COMPARISON_ROWS: SoftwareComparisonRow[] = [
  {
    aspect: 'Auto-Nesting Kontur (Isi Lubang)',
    sofnest: 'Otomatis True-Shape 15° + isi ruang kosong dalam objek berlubang (< 2 detik)',
    illustrator: 'Manual susun satu-satu; plugin nesting berbayar & berat saat file raster banyak',
    coreldraw: 'Manual / Nesting dasar berbayar; sering boros ruang antar bentuk melengkung',
    photoshop: 'Tidak ada auto-nesting; harus geser layer manual satu per satu',
    ripOnly: 'Umumnya kotak (bounding-box) saja; tidak bisa selipkan logo ke dalam rongga',
  },
  {
    aspect: 'Beban RAM saat Banyak Order',
    sofnest: 'Ringan; rasterisasi terukur, smart thumbnail cache, & Hemat Panel N×',
    illustrator: 'Sangat berat / lag jika menaruh 10+ file PSD/PNG 300 DPI dalam 1 artboard 57×100 cm',
    coreldraw: 'Rentan Not Responding / corrupt file saat menumpuk objek bitmap besar',
    photoshop: 'File .PSB/.PSD meteran membengkak hingga bergiga-giga byte',
    ripOnly: 'Lambat saat merender ulang puluhan duplikat desain terpisah',
  },
  {
    aspect: 'Spot White & Contract (Choke)',
    sofnest: 'Otomatis 1 klik (Spot_white / W1 / Spot1) + preview Kaos Hitam & Choke presisi 0–8 px',
    illustrator: 'Tidak punya Spot White raster otomatis; wajib ekspor ke Photoshop dulu',
    coreldraw: 'Harus bikin layer spot vector/bitmap manual yang rawan meleset pada gradasi',
    photoshop: 'Harus jalankan Action manual berulang kali; mudah salah isi channel atau alpha',
    ripOnly: 'Setting choke global tidak selalu bisa dicek per-pixel di atas simulasi kain hitam',
  },
  {
    aspect: 'Konsistensi Hitam & Repeat Order',
    sofnest: 'Profil Netral + kunci K=100% anti-kuning + Chart Pantone® 374 warna (CMYK/Hex/RGB)',
    illustrator: 'Sering beda tampilan antara mode CMYK Preview vs RGB Preview saat ekspor PNG',
    coreldraw: 'Rawan pergeseran profil CMYK/RGB antar desainer bila color management beda',
    photoshop: 'Bergantung penuh pada ketelitian operator memilih profil saat Save As / Convert',
    ripOnly: 'Tergantung input file; tanpa chart Pantone terintegrasi untuk verifikasi ke kaos',
  },
  {
    aspect: 'Manajemen Roll, Panel & Hemat N×',
    sofnest: 'Multi-panel otomatis + Kunci Panel Sudah Print + Hemat Panel (1 master × N salinan)',
    illustrator: 'Artboard manual; berisiko desain lama ikut bergeser saat menambah order baru',
    coreldraw: 'Halaman manual per meter; tidak ada proteksi lock panel produksi',
    photoshop: 'Satu kanvas besar tanpa proteksi panel yang sudah masuk antrean printer',
    ripOnly: 'Harus hitung & gandakan job secara manual di antrean RIP',
  },
  {
    aspect: 'Kesiapan File Ekspor ke RIP',
    sofnest: '1 klik ke TIFF RGB + Spot_white 8BIM (langsung terbaca Photoshop, Flexi, Maintop, AcroRIP)',
    illustrator: 'Tidak bisa ekspor TIFF + Spot Alpha terkompilasi siap cetak DTF dalam 1 langkah',
    coreldraw: 'Perlu ekspor perantara & penyesuaian spot channel ulang di software lain',
    photoshop: 'Harus Flatten, Load Selection, Contract, Save Alpha, lalu Save TIFF berulang kali',
    ripOnly: 'Hanya menerima file jadi; tidak bisa pecah artboard AI/PSD atau trim kanvas kosong',
  },
  {
    aspect: 'Pencegahan Nozzle Mampet & Trim',
    sofnest: 'Auto-Trim area kosong + Color Bar purge C·M·Y·K·W otomatis di bawah susunan',
    illustrator: 'Harus gambar kotak purge CMYK manual & atur jarak aman sendiri',
    coreldraw: 'Harus copy-paste template color bar manual setiap ganti panjang roll',
    photoshop: 'Wajib trim dan tambahkan strip warna manual sebelum simpan',
    ripOnly: 'Purge bar bawaan RIP sering kaku dan tidak menghitung batas desain terdekat',
  },
  {
    aspect: 'Biaya & Kurva Belajar Operator',
    sofnest: 'Langsung siap pakai untuk operator DTF pemula (< 15 menit paham alur produksi)',
    illustrator: 'Langganan bulanan mahal & butuh skill desain vektor tingkat menengah-mahir',
    coreldraw: 'Lisensi komersial mahal & fitur terlalu luas untuk operator cetak harian',
    photoshop: 'Butuh pemahaman Channel, Masking, Action, dan Color Profile agar tidak salah cetak',
    ripOnly: 'Fokus antrean cetak, bukan penyusunan grafis & pre-press multi-format',
  },
];

export const MANUAL_CHAPTERS: ManualChapter[] = [
  {
    id: 'pengenalan',
    numberLabel: 'BAB 1',
    title: 'Pengenalan & Revolusi Alur Kerja DTF',
    subtitle: 'Mengapa SofNest Studio menggabungkan proses 4 software ke dalam 1 meja kerja pre-press.',
    intro:
      'Dalam produksi sablon DTF konvensional, operator biasanya harus membuka Adobe Illustrator atau CorelDRAW untuk menata ukuran, mengekspor ke PNG, memindahkannya ke Photoshop untuk membuat Spot White lewat Action, lalu memasukkannya ke software RIP. Proses lintas aplikasi ini memakan waktu 15–25 menit per roll, rawan salah skala DPI, dan membuat warna hitam pekat atau order ulang (repeat order) sering meleset. SofNest Studio dirancang khusus sebagai stasiun pre-press DTF terpadu dari file mentah (.AI, .PSD, .PDF, .SVG, .PNG) hingga file siap RIP (.TIFF RGB+Spot / .PRT).',
    diagramId: 'workflow_speed',
    diagramCaption:
      'Gambar 1.1 — Perbandingan alur kerja manual lintas 4 aplikasi (~20 menit/roll) vs alur terpadu SofNest Studio (< 1 menit/roll).',
    steps: [
      {
        stepTitle: 'Buka File Mentah Langsung Tanpa Konversi Awal',
        detail:
          'Seret file Adobe Illustrator (.ai), Photoshop (.psd multi-layer), PDF cetak, SVG, atau PNG langsung ke panel Antrean Desain. Untuk file multi-artboard/multi-layer, jendela Pemilih Cerdas otomatis memecah objek agar siap disusun per item.',
      },
      {
        stepTitle: 'Presisi Skala Fisik (300 & 600 DPI Otomatis)',
        detail:
          'SofNest Studio membaca metadata DPI asli file sehingga logo 8 cm atau desain punggung 28 cm langsung masuk dengan ukuran sentimeter akurat, lengkap dengan opsi Auto-Trim ruang transparan kosong.',
      },
      {
        stepTitle: 'Satu Klik Langsung Jadi File Produksi',
        detail:
          'Setelah tersusun rapi di kanvas roll (misal 57 × 100 cm), klik Export TIFF Siap RIP — hasil langsung dilengkapi channel Spot White, profil warna konsisten, dan bisa langsung masuk ke Hot Folder RIP.',
      },
    ],
    callout: {
      tone: 'advantage',
      title: 'Keunggulan Utama Bagi Workshop DTF',
      body: 'Operator baru cukup menguasai 1 tampilan kerja Bahasa Indonesia tanpa harus mahir Adobe Illustrator ataupun membuat Action Photoshop yang rumit.',
    },
  },
  {
    id: 'keunggulan_kompetitor',
    numberLabel: 'BAB 2',
    title: 'Perbandingan vs Adobe Illustrator, CorelDRAW & Photoshop',
    subtitle: 'Di mana posisi SofNest Studio dan mengapa jauh lebih unggul untuk nesting & pre-press produksi.',
    intro:
      'Adobe Illustrator dan CorelDRAW adalah software hebat untuk menggambar vektor dari nol, sedangkan Photoshop unggul untuk retouching foto. Namun saat dipakai menyusun orderan harian ke roll film PET 57 cm atau 30 cm, ketiganya bukan dirancang sebagai mesin produksi DTF. Membuka puluhan desain bitmap resolusi tinggi di AI atau Corel membuat komputer berat, penataan dilakukan manual per kotak, dan tidak ada pengaman panel yang sudah tercetak. SofNest Studio mengisi celah tersebut secara tuntas.',
    diagramId: 'software_scorecard',
    diagramCaption:
      'Gambar 2.1 — Perbandingan performa kerja harian pre-press DTF antara SofNest Studio, Adobe Illustrator, CorelDRAW, dan Photoshop Action.',
    steps: [
      {
        stepTitle: 'AI & Corel Tetap Untuk Desain, SofNest Untuk Produksi',
        detail:
          'Tim desain cukup menyimpan file kerja .AI, .PDF, atau .PSD seperti biasa. Operator cetak tidak perlu membuka file berat tersebut di Illustrator/Corel lagi — cukup drop ke SofNest Studio untuk disusun dan diekspor siap RIP.',
      },
      {
        stepTitle: 'Hemat Biaya Film PET Hingga 25–40%',
        detail:
          'Mesin True-Shape ProNest memutar objek pada 24 arah (kelipatan 15°) dan menyisipkan desain kecil ke dalam rongga kosong desain besar (nesting kontur), hal yang mustahil dilakukan cepat secara manual di Corel/AI.',
      },
      {
        stepTitle: 'Anti-Stres Saat Order Susulan & Repeat Order',
        detail:
          'Fitur Kunci Panel menjaga panel yang sudah naik cetak tetap aman sementara orderan baru otomatis diarahkan ke panel kosong berikutnya, serta menyimpan seluruh riwayat proyek per tanggal (.nestprint).',
      },
    ],
    callout: {
      tone: 'tip',
      title: 'Aturan Emas Pembagian Tugas',
      body: 'Gunakan CorelDRAW / Illustrator / Photoshop saat menggambar atau mengedit ilustrasi klien. Begitu file siap naik cetak DTF, pindahkan sepenuhnya ke SofNest Studio agar hemat waktu, hemat film, dan bebas salah Spot White.',
    },
  },
  {
    id: 'nesting_panel',
    numberLabel: 'BAB 3',
    title: 'Auto-Nesting True-Shape, Hemat Panel & Color Bar',
    subtitle: 'Memaksimalkan setiap sentimeter film PET tanpa mengorbankan jarak potong (gunting).',
    intro:
      'Kanvas Roll di SofNest Studio meniru lebar roll film PET asli di bengkel Anda (57 × 100 cm, 57 × 200 cm, 58 cm, 30 cm A3+, maupun ukuran custom). Selain menghitung efisiensi bahan dan estimasi biaya Rupiah secara real-time, sistem menyediakan tiga mode algoritma yang menyesuaikan karakter orderan.',
    diagramId: 'nesting_pro',
    diagramCaption:
      'Gambar 3.1 — Kiri: Susun kotak manual di AI/Corel menyisakan banyak limbah. Kanan: True-Shape ProNest menyelipkan desain ke rongga kosong & menyisakan ruang Color Bar.',
    steps: [
      {
        stepTitle: 'Pilih Metode Nesting Sesuai Kebutuhan',
        detail:
          'Gunakan True-Shape ProNest (Multi-Sudut 15°) untuk efisiensi film tertinggi pada stiker/logo; pilih Contour Packing (0°/90°/180°/270°) bila arah serat/potong harus tegak lurus; atau Kotak Presisi untuk potongan lurus super cepat.',
      },
      {
        stepTitle: 'Aktifkan Hemat Panel (Gabung Panel Sama → Cetak N×)',
        detail:
          'Jika klien memesan 100 pcs logo yang sama, Anda tidak perlu menunggu komputer merender 5 meter kanvas. SofNest otomatis membuat 1 Panel Master padat (misal 20 pcs per panel) dengan keterangan Cetak 5× pada nama file ekspor RIP.',
      },
      {
        stepTitle: 'Gunakan "Panjang Otomatis Pas Objek" & Color Bar CMYK-W',
        detail:
          'Aktifkan "Pas Objek" agar panjang panel otomatis terpotong pas di akhir gambar sehingga tidak membuang film kosong. Nyalakan Color Bar CMYK-W agar strip purging C·M·Y·K·W selalu tercetak aman 2 cm di bawah susunan tanpa menimpa desain.',
      },
    ],
    callout: {
      tone: 'tip',
      title: 'Gunakan Kunci Panel & Undo/Redo Sebelum Tambah Order',
      body: 'Setelah Panel 1 diekspor ke RIP, biarkan fitur Kunci Otomatis aktif (ikon gembok hijau). Orderan susulan dari klien berikutnya otomatis tersusun di Panel 2 tanpa mengganggu antrean cetak Panel 1.',
    },
  },
  {
    id: 'spotwhite_choke',
    numberLabel: 'BAB 4',
    title: 'Inspeksi Spot White (W1) & Contract / Choke Anti-Halo',
    subtitle: 'Menghilangkan bingkai putih tipis bocor di pinggir sablonan gelap tanpa Photoshop.',
    intro:
      'Kesalahan paling sering pada sablon DTF adalah munculnya garis putih tipis (haloing) di sekeliling gambar saat dipress ke kaos hitam, atau warna putih underbase kurang pekat. Di Photoshop manual, operator harus melakukan Load Selection → Modify Contract → Save Channel satu per satu. Di SofNest Studio, proses ini otomatis dengan visualisasi real-time di tab Inspeksi Spot White.',
    diagramId: 'spotwhite_anatomy',
    diagramCaption:
      'Gambar 4.1 — Ilustrasi lapisan tinta kaos hitam: Contract/Choke 2 px (0.17 mm) menarik batas tinta putih masuk sedikit ke dalam agar pinggir CMYK tertutup sempurna.',
    steps: [
      {
        stepTitle: 'Pilih Preset Software RIP Sesuai Bengkel Anda',
        detail:
          'Pilih Photoshop Action (Spot_white · Contract 2px), FlexiPRINT Titan (Spot_White), Maintop / PhotoPrint (W1), atau AcroRIP (Spot1). Nama spot channel dan polaritas channel otomatis mengikuti standar software RIP tersebut.',
      },
      {
        stepTitle: 'Atur Contract / Choke & Alpha Threshold',
        detail:
          'Standar aman produksi adalah Contract 2 px (0.17 mm). Naikkan ke 3–4 px untuk desain dengan pinggiran gradasi halus (smoke/glow) agar tidak ada kabut putih di kain hitam, lalu cek hasilnya pada preview "Kaos Hitam" dan tombol Overlay Spot_white.',
      },
      {
        stepTitle: 'Sesuaikan Densitas Tinta Putih (60% – 100%)',
        detail:
          'Gunakan 100% untuk kaos hitam tebal agar putih sangat menutup, atau 65%–75% untuk kaos berwarna terang/pastel agar hasil press lebih lentur dan hemat tinta putih.',
      },
    ],
    callout: {
      tone: 'warning',
      title: 'Cek Selalu di Latar Kaos Hitam Sebelum Export',
      body: 'Gunakan tombol "Kaos Hitam" di toolbar kanvas atau buka tab Inspeksi Spot White (Alt+2) untuk melihat apakah ada sisa piksel transparan tipis (halo) yang ikut terdeteksi menjadi tinta putih.',
    },
  },
  {
    id: 'warna_icc_pantone',
    numberLabel: 'BAB 5',
    title: 'Akurasi Warna Hitam Pekat, Repeat Order & Chart Pantone®',
    subtitle: 'Menjaga konsistensi warna agar order ulang bulan depan tetap identik dengan cetakan lama.',
    intro:
      'Masalah klasik DTF adalah hasil cetak hitam yang berubah kecokelatan atau abu-abu pucat dibanding preview CMYK Adobe Illustrator, serta warna order ulang yang berbeda dengan batch sebelumnya. SofNest Studio menangani masalah ini melalui dua fitur kunci: Kalibrasi Warna Netral/ICC & Generator Chart Pantone® Solid Coated lengkap dengan nilai CMYK.',
    diagramId: 'color_icc_parity',
    diagramCaption:
      'Gambar 5.1 — Kiri: Masalah konversi CMYK pucat & pergeseran hitam. Kanan: Alur Netral TIFF RGB + Spot_white menjaga K=100% tetap #000000 pekat & warna abu-abu akurat.',
    steps: [
      {
        stepTitle: 'Pakai Preset Standar Bengkel: TIFF RGB + Spot_white · Netral',
        detail:
          'Preset bawaan ini mempertahankan warna piksel sRGB IEC61966-2.1 secara bit-exact tanpa menggeser abu-abu maupun warna kulit, sekaligus mengunci hitam pekat CMYK K=100% agar tetap #000000 sebelum masuk ke ICC printer RIP Anda (mis. FlexiPRINT).',
      },
      {
        stepTitle: 'Simulasi & Unggah Profil ICC Mesin Anda (.icc / .icm)',
        detail:
          'Buka menu Warna & ICC di bar atas jika ingin melakukan soft-proof (simulasi hasil cetak) profil ICC mesin printer DTF Anda langsung di layar, atau mengatur opsi Rich Black / Vivid untuk warna khusus.',
      },
      {
        stepTitle: 'Cetak Katalog Fisik Chart Pantone® 374 Warna + CMYK',
        detail:
          'Klik tombol "Chart Pantone" di panel kiri, pilih paket lengkap 374 warna (A3 29 cm atau Roll 53 cm 1 panel), lalu export dengan setting RIP yang sama dengan produksi harian. Press ke kain sebagai acuan fisik bagi customer saat memilih kode Pantone & CMYK.',
      },
    ],
    callout: {
      tone: 'advantage',
      title: 'Solusi Komplain Repeat Order',
      body: 'Jika pelanggan lama kembali memesan desain yang sama, buka arsip proyek (.nestprint) dan gunakan mode Kalibrasi Netral + Export TIFF RGB + Spot_white agar hasil tinta di RIP sama persis dengan workflow Photoshop Action sebelumnya.',
    },
  },
  {
    id: 'export_arsip_shortcut',
    numberLabel: 'BAB 6',
    title: 'Ekspor Siap RIP, Hot Folder, Arsip Proyek & Shortcut',
    subtitle: 'Alur ekspor cepat ke FlexiPRINT/Maintop/AcroRIP serta panduan tombol cepat operator.',
    intro:
      'Tahap akhir di SofNest Studio dirancang agar produksi berjalan otomatis tanpa menumpuk file mentah yang membingungkan di komputer. Anda bisa menghubungkan folder tujuan RIP secara langsung (Hot Folder) dan mengamankan seluruh file pelanggan ke dalam arsip proyek berkalender.',
    diagramId: 'workflow_speed',
    diagramCaption:
      'Gambar 6.1 — Integrasi ekspor multi-format (.TIFF RGB+Spot, .TIFF CMYK+Spot, .PRT langsung print, dan .PNG) dengan penyimpanan proyek per tanggal.',
    steps: [
      {
        stepTitle: 'Pilih Format Export Sesuai Mesin & RIP',
        detail:
          'Gunakan "TIFF RGB + Spot_white" (Rekomendasi Utama) jika warna dikelola oleh RIP seperti FlexiPRINT/PhotoPrint/AcroRIP; pilih "TIFF CMYK + Spot" jika menginginkan pemisahan CMYK langsung; atau ".PRT" untuk printer berbasis board langsung tanpa RIP perantara.',
      },
      {
        stepTitle: 'Aktifkan Hot Folder RIP & Arsip Proyek Per Tanggal',
        detail:
          'Di tab Kalkulator & Export (Alt+3) atau jendela Proyek (Ctrl+S), arahkan Hot Folder ke folder pantau RIP dan simpan proyek per tanggal. Saat ada revisi atau cetak ulang, seluruh aset asli dapat diunduh ulang sebagai PNG individual dari dalam arsip.',
      },
      {
        stepTitle: 'Gunakan Shortcut Keyboard Untuk Kerja 2× Lebih Cepat',
        detail:
          'Hafalkan 5 tombol utama: Ctrl+O (Buka File), Ctrl+N (Susun Otomatis), Alt+1/2/3 (Pindah Tab Kanvas/Spot/Export), Ctrl+S (Simpan Proyek), dan Ctrl+E (Export TIFF Siap RIP).',
      },
    ],
    callout: {
      tone: 'tip',
      title: 'Pembaruan Otomatis Versi Desktop (.exe)',
      body: 'Klik menu Tentang di kanan atas untuk mengecek rilis terbaru SofNest Studio langsung dari GitHub Releases tanpa harus instal ulang manual dari awal.',
    },
  },
];

export const MANUAL_SHORTCUTS: ManualShortcutRow[] = [
  { keys: 'Ctrl + O', action: 'Impor File Desain', benefit: 'Buka .AI, .PSD, .PDF, .SVG, atau .PNG secara instan' },
  { keys: 'Ctrl + N', action: 'Susun Otomatis (Auto-Nest)', benefit: 'Menata ulang semua desain ke panel roll secara optimal' },
  { keys: 'Ctrl + Z / Y', action: 'Undo / Redo Kanvas', benefit: 'Kembalikan posisi, rotasi, atau perubahan panel (25 langkah)' },
  { keys: 'Alt + 1 / 2 / 3', action: 'Pindah Workspace', benefit: 'Berpindah cepat antara Kanvas, Inspeksi Spot White, dan Export' },
  { keys: 'Ctrl + S', action: 'Simpan Proyek (.nestprint)', benefit: 'Update proyek aktif atau arsipkan order per tanggal' },
  { keys: 'Ctrl + E', action: 'Export TIFF Siap RIP', benefit: 'Buka jendela ekspor akhir & kunci panel otomatis' },
];
