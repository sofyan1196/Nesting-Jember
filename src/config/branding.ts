export interface TechStackItem {
  name: string;
  role: string;
}

export const BRANDING = {
  name: 'SofNest Studio',
  monogram: 'SN',
  tagline: 'DTF AUTO-NESTING & PRE-PRESS',
  version: typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '1.0.1',
  description:
    'SofNest Studio merupakan aplikasi desktop untuk membantu proses persiapan produksi DTF melalui automatic nesting, pengaturan layout desain, inspeksi Spot White, optimasi penggunaan film PET, dan ekspor file siap RIP.',
  developer: {
    name: 'Sofyan Hadi',
    role: 'Creator & Software Developer',
    creditLine: 'Created by Sofyan Hadi',
  },
  copyright: 'Copyright © 2026 SofNest Studio',
  windowTitle: 'SofNest Studio — DTF Auto-Nesting & Pre-Press',
  techStack: [
    {
      name: 'React 19 & TypeScript',
      role: 'Antarmuka reaktif dan engine state pre-press yang aman secara tipe.',
    },
    {
      name: 'Electron Desktop',
      role: 'Runtime desktop Windows mandiri dan jembatan tulis langsung Hot Folder RIP.',
    },
    {
      name: 'Vite & Tailwind CSS v4',
      role: 'Build toolchain modern dan sistem desain dark industrial presisi tinggi.',
    },
    {
      name: 'Canvas 2D & Engine TIFF / 8BIM',
      role: 'Komputasi nesting kontur, contract/choke Spot White (W1), dan ekspor TIFF siap RIP.',
    },
    {
      name: 'ag-psd, PDF.js & jsPDF',
      role: 'Pembacaan dokumen PSD/AI/PDF multi-layer serta dukungan ekspor multi-format.',
    },
    {
      name: 'IndexedDB & Storage Lokal',
      role: 'Pemulihan ruang kerja otomatis dan arsip proyek per tanggal secara offline.',
    },
    {
      name: 'Motion & Lucide Icons',
      role: 'Transisi antarmuka halus dan ikonografi teknis pre-press.',
    },
  ] as readonly TechStackItem[],
} as const;
