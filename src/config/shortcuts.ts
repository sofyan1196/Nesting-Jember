export interface ShortcutEntry {
  keys: string[];
  label: string;
  description: string;
}

export interface ShortcutGroup {
  id: string;
  title: string;
  items: ShortcutEntry[];
}

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: 'canvas_item',
    title: 'Kanvas & Desain Terpilih',
    items: [
      {
        keys: ['R'],
        label: 'Putar 90°',
        description: 'Memutar desain terpilih searah jarum jam 90°.',
      },
      {
        keys: ['Ctrl', 'D'],
        label: 'Duplikat Desain',
        description: 'Menggandakan item terpilih pada panel aktif.',
      },
      {
        keys: ['↑', '↓', '←', '→'],
        label: 'Geser Halus (1 mm)',
        description: 'Menggeser posisi desain sebesar 0.1 cm per tekan.',
      },
      {
        keys: ['Shift', 'Panah'],
        label: 'Geser Cepat (5 mm)',
        description: 'Menggeser posisi desain sebesar 0.5 cm per tekan.',
      },
      {
        keys: ['Del'],
        label: 'Hapus Item',
        description: 'Menghapus item terpilih dari panel (Del / Backspace).',
      },
      {
        keys: ['Esc'],
        label: 'Batal Pilihan / Tutup',
        description: 'Melepas seleksi desain atau menutup jendela modal.',
      },
    ],
  },
  {
    id: 'nesting_prepress',
    title: 'Riwayat & Aksi Pre-Press',
    items: [
      {
        keys: ['Ctrl', 'Z'],
        label: 'Undo',
        description: 'Mengurungkan perubahan tata letak atau desain terakhir.',
      },
      {
        keys: ['Ctrl', 'Y'],
        label: 'Redo',
        description: 'Mengulangi langkah yang baru diurungkan (atau Ctrl+Shift+Z).',
      },
      {
        keys: ['Alt', 'S'],
        label: 'Susun Otomatis',
        description: 'Menjalankan Auto-Nest ulang pada panel yang tidak terkunci.',
      },
      {
        keys: ['Alt', 'F'],
        label: 'Isi Sisa Ruang',
        description: 'Mengisi celah film PET kosong dengan Smart Fill.',
      },
      {
        keys: ['Alt', 'W'],
        label: 'Overlay Spot White',
        description: 'Menampilkan/menyembunyikan pratinjau layer Spot White di kanvas.',
      },
    ],
  },
  {
    id: 'workspace_files',
    title: 'File, Proyek & Navigasi Tab',
    items: [
      {
        keys: ['Ctrl', 'O'],
        label: 'Impor File Desain',
        description: 'Membuka dialog impor file .AI, .PSD, .PDF, .SVG, atau .PNG.',
      },
      {
        keys: ['Ctrl', 'S'],
        label: 'Simpan Cepat / Update Proyek',
        description:
          'Langsung update proyek aktif (Arsip + Folder Lokal); jika belum tersimpan akan meminta Simpan Baru.',
      },
      {
        keys: ['Ctrl', 'Shift', 'S'],
        label: 'Simpan Baru / Arsip Proyek',
        description: 'Membuka jendela Simpan Baru, atur Folder Lokal & Arsip per Tanggal.',
      },
      {
        keys: ['Ctrl', 'E'],
        label: 'Export TIFF Siap RIP',
        description: 'Membuka dialog ekspor TIFF/PDF siap cetak RIP.',
      },
      {
        keys: ['Alt', '1 / 2 / 3'],
        label: 'Pindah Tab Workspace',
        description: 'Beralih cepat antara Kanvas Nesting, Spot White, dan Kalkulator.',
      },
      {
        keys: ['?', '/', 'F1'],
        label: 'Daftar Shortcut',
        description: 'Membuka panduan cepat shortcut keyboard ini.',
      },
    ],
  },
  {
    id: 'zoom_pan',
    title: 'Zoom & Navigasi Kanvas',
    items: [
      {
        keys: ['Spasi', 'Drag'],
        label: 'Geser Kanvas (Pan)',
        description: 'Menahan Spasi sambil drag atau drag klik tengah mouse.',
      },
      {
        keys: ['Ctrl', 'Scroll'],
        label: 'Zoom di Kursor',
        description: 'Memperbesar atau memperkecil kanvas tepat di titik kursor.',
      },
      {
        keys: ['Ctrl', '+ / -'],
        label: 'Zoom In / Out',
        description: 'Mengatur tingkat zoom kanvas melalui keyboard.',
      },
      {
        keys: ['Ctrl', '0'],
        label: 'Paskan ke Layar',
        description: 'Mengembalikan zoom agar seluruh panel pas di viewport.',
      },
      {
        keys: ['Shift', 'Drag'],
        label: 'Geser Bebas (Tanpa Snap)',
        description: 'Menonaktifkan snap magnetik sementara saat menggeser desain.',
      },
    ],
  },
] as const;
