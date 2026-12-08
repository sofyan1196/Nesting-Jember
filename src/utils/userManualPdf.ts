import { jsPDF } from 'jspdf';
import { BRANDING } from '../config/branding';
import {
  MANUAL_CHAPTERS,
  MANUAL_SHORTCUTS,
  MANUAL_WORKSPACE_BUTTON_ZONES,
  SOFTWARE_COMPARISON_ROWS,
  type ManualDiagramId,
} from './userManualContent';
import { renderManualDiagramToDataUrl } from './userManualDiagrams';

export interface BuildUserManualPdfOptions {
  appVersion?: string;
  developerName?: string;
  copyright?: string;
  diagramProvider?: (id: ManualDiagramId) => string | null;
}

export interface GeneratedUserManualPdf {
  doc: jsPDF;
  filename: string;
  pageCount: number;
  blob: Blob;
}

/**
 * Built-in Helvetica in jsPDF uses WinAnsi encoding; replace non-WinAnsi glyphs
 * (e.g. Unicode arrows) cleanly so exported text never shows garbled glyphs.
 */
export function sanitizePdfText(input: string): string {
  return input
    .replace(/\u2192/g, ' -> ')
    .replace(/\u2190/g, ' <- ')
    .replace(/\u2265/g, '>=')
    .replace(/\u2264/g, '<=')
    .replace(/\u2022/g, '-')
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function defaultDiagramProvider(id: ManualDiagramId): string | null {
  if (typeof document === 'undefined') return null;
  try {
    return renderManualDiagramToDataUrl(id);
  } catch {
    return null;
  }
}

export function buildUserManualPdf(
  options: BuildUserManualPdfOptions = {}
): GeneratedUserManualPdf {
  const version = options.appVersion || BRANDING.version;
  const developerName = options.developerName || BRANDING.developer.name;
  const copyright = options.copyright || BRANDING.copyright;
  const getDiagramUrl = options.diagramProvider || defaultDiagramProvider;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2;
  const bottomLimitY = 276;

  // Cache rendered diagrams so shared diagrams (e.g. workflow_speed) are rendered once
  const diagramCache = new Map<ManualDiagramId, string | null>();
  const resolveDiagram = (id: ManualDiagramId): string | null => {
    if (!diagramCache.has(id)) {
      diagramCache.set(id, getDiagramUrl(id));
    }
    return diagramCache.get(id) ?? null;
  };

  // =========================================================================
  // PAGE 1: OFFICIAL COVER PAGE
  // =========================================================================
  doc.setFillColor(15, 23, 42); // Slate-900 dark industrial hero
  doc.rect(0, 0, pageW, 108, 'F');

  // Top sky accent bar
  doc.setFillColor(2, 132, 199);
  doc.rect(0, 0, pageW, 4, 'F');

  // Geometric Monogram Badge ("SN")
  doc.setFillColor(14, 165, 233);
  doc.roundedRect(marginX, 16, 16, 16, 3, 3, 'F');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('SN', marginX + 8, 26, { align: 'center' });

  doc.setTextColor(186, 230, 253);
  doc.setFontSize(10);
  doc.text(sanitizePdfText(`${BRANDING.name.toUpperCase()} · v${version}`), marginX + 20, 22);
  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text('DTF AUTO-NESTING, SPOT WHITE & PRE-PRESS WORKSTATION', marginX + 20, 28);

  // Main Cover Title
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(22);
  doc.text('BUKU PANDUAN PENGGUNA', marginX, 48);
  doc.text('& ANALISIS KEUNGGULAN SOFTWARE', marginX, 58);

  doc.setTextColor(203, 213, 225);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  const coverSub = doc.splitTextToSize(
    sanitizePdfText(
      'Panduan lengkap produksi sablon DTF: Otomatisasi Auto-Nesting True-Shape, Spot White & Contract/Choke, Kalibrasi Warna Hitam Pekat & Repeat Order, Chart Pantone® 374 Warna + CMYK, serta perbandingan tuntas vs Adobe Illustrator, CorelDRAW, Photoshop, dan Software RIP.'
    ),
    contentW
  );
  doc.text(coverSub, marginX, 68);

  // 3 Value Pillars Row
  const kpiCards = [
    { val: '25 - 40%', lbl: 'Lebih Hemat Film PET', sub: 'True-Shape Multi-Sudut 15°' },
    { val: '< 1 Menit', lbl: 'Susun + Spot White', sub: 'Menggantikan 4 aplikasi manual' },
    { val: '374 Warna', lbl: 'Pantone® + CMYK Chart', sub: 'Standar Netral Repeat Order' },
  ];
  kpiCards.forEach((kpi, idx) => {
    const kx = marginX + idx * (contentW / 3 + 1.5);
    const kw = contentW / 3 - 2;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(kx, 114, kw, 24, 2, 2, 'FD');

    doc.setTextColor(2, 132, 199);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.text(kpi.val, kx + 4, 122);

    doc.setTextColor(15, 23, 42);
    doc.setFontSize(9);
    doc.text(kpi.lbl, kx + 4, 128);

    doc.setTextColor(71, 85, 105);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.text(kpi.sub, kx + 4, 133.5);
  });

  // Embedded Workflow Diagram on Cover
  const coverImg = resolveDiagram('workflow_speed');
  if (coverImg) {
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(marginX, 144, contentW, 101, 2, 2, 'S');
    doc.addImage(coverImg, 'PNG', marginX + 0.5, 144.5, contentW - 1, 100);
  } else {
    doc.setFillColor(241, 245, 249);
    doc.roundedRect(marginX, 144, contentW, 101, 2, 2, 'F');
  }

  // Table of Contents Summary Box at bottom of Cover
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(marginX, 250, contentW, 31, 2, 2, 'FD');
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('DAFTAR ISI RINGKAS:', marginX + 4, 256);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  const tocCol1 = [
    'Peta UI : Pengenalan Fitur & Fungsi Semua Tombol (5 Zona)',
    'Analisis: Keunggulan vs AI, CorelDRAW, Photoshop & RIP',
    'Bab 1-2 : Revolusi Alur Kerja DTF & Desain vs Produksi',
  ];
  const tocCol2 = [
    'Bab 3   : Auto-Nesting True-Shape, Hemat Panel & Color Bar',
    'Bab 4   : Spot White (Spot_white/W1) & Choke Anti-Halo',
    'Bab 5-6 : Kalibrasi Hitam, Pantone CMYK, Export & Shortcut',
  ];
  tocCol1.forEach((t, i) => doc.text(t, marginX + 4, 262 + i * 5));
  tocCol2.forEach((t, i) => doc.text(t, marginX + 94, 262 + i * 5));

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Disusun oleh ${developerName} · ${copyright} · Versi Dokumen v${version}`),
    pageW / 2,
    290,
    { align: 'center' }
  );

  // =========================================================================
  // HELPER FOR STRUCTURED CONTENT PAGES
  // =========================================================================
  let cursorY = 22;

  const startNewPage = () => {
    doc.addPage();
    cursorY = 22;
  };

  const ensureRoom = (neededHeightMm: number) => {
    if (cursorY + neededHeightMm > bottomLimitY) {
      startNewPage();
    }
  };

  const drawSectionHeading = (badge: string, title: string, subtitle?: string) => {
    ensureRoom(22);
    doc.setFillColor(2, 132, 199);
    doc.roundedRect(marginX, cursorY, 24, 6, 1.5, 1.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(badge, marginX + 12, cursorY + 4.3, { align: 'center' });

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    const titleLines = doc.splitTextToSize(sanitizePdfText(title), contentW - 28);
    doc.text(titleLines, marginX + 27, cursorY + 4.5);
    cursorY += Math.max(8, titleLines.length * 5.8);

    if (subtitle) {
      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      const subLines = doc.splitTextToSize(sanitizePdfText(subtitle), contentW);
      doc.text(subLines, marginX, cursorY + 2);
      cursorY += subLines.length * 4.2 + 3;
    } else {
      cursorY += 3;
    }

    doc.setDrawColor(203, 213, 225);
    doc.line(marginX, cursorY, pageW - marginX, cursorY);
    cursorY += 5;
  };

  // =========================================================================
  // FEATURE & BUTTON REFERENCE SECTION (Peta Antarmuka & Fungsi Semua Tombol)
  // =========================================================================
  startNewPage();
  drawSectionHeading(
    'FITUR UI',
    'Pengenalan Fitur, Peta Layar Kerja & Fungsi Semua Tombol',
    'Panduan cepat mengenali posisi dan fungsi setiap tombol di 5 zona SofNest Studio sebelum mulai produksi.'
  );

  const anatomyImg = resolveDiagram('workspace_anatomy');
  if (anatomyImg) {
    ensureRoom(106);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(marginX, cursorY, contentW, 99, 2, 2, 'S');
    doc.addImage(anatomyImg, 'PNG', marginX + 0.5, cursorY + 0.5, contentW - 1, 98);
    cursorY += 101.5;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Peta 4 Zona Antarmuka Utama: (1) Bar Atas, (2) Panel Kiri Antrean, (3) Kanvas Roll Tengah, dan (4) Panel Kanan Roll & Spot White.',
      marginX,
      cursorY
    );
    cursorY += 6;
  }

  for (const zone of MANUAL_WORKSPACE_BUTTON_ZONES) {
    ensureRoom(24);
    doc.setFillColor(15, 23, 42);
    doc.roundedRect(marginX, cursorY, contentW, 9, 1.5, 1.5, 'F');
    doc.setTextColor(56, 189, 248);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.text(sanitizePdfText(zone.zoneBadge), marginX + 3, cursorY + 5.8);
    doc.setTextColor(255, 255, 255);
    doc.setFontSize(9);
    doc.text(sanitizePdfText(zone.zoneTitle), marginX + 44, cursorY + 5.8);
    cursorY += 10.5;

    zone.controls.forEach((ctrl, cIdx) => {
      const labelText = ctrl.shortcut
        ? `${ctrl.buttonLabel} [${ctrl.shortcut}]`
        : ctrl.buttonLabel;
      const labelLines = doc.splitTextToSize(sanitizePdfText(labelText), 54);
      const purposeLines = doc.splitTextToSize(sanitizePdfText(ctrl.purpose), contentW - 62);
      const rowH = Math.max(labelLines.length, purposeLines.length) * 3.7 + 4.2;

      if (cursorY + rowH > bottomLimitY) {
        startNewPage();
        doc.setFillColor(241, 245, 249);
        doc.rect(marginX, cursorY, contentW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(15, 23, 42);
        doc.text(sanitizePdfText(`${zone.zoneBadge} - ${zone.zoneTitle} (lanjutan)`), marginX + 3, cursorY + 4.5);
        cursorY += 7.5;
      }

      doc.setFillColor(
        cIdx % 2 === 0 ? 255 : 248,
        cIdx % 2 === 0 ? 255 : 250,
        cIdx % 2 === 0 ? 255 : 252
      );
      doc.setDrawColor(203, 213, 225);
      doc.rect(marginX, cursorY, contentW, rowH, 'FD');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.8);
      doc.setTextColor(2, 132, 199);
      doc.text(labelLines, marginX + 2.5, cursorY + 4.3);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 41, 59);
      doc.text(purposeLines, marginX + 59, cursorY + 4.3);

      cursorY += rowH;
    });

    cursorY += 4.5;
  }

  // =========================================================================
  // DETAILED COMPARISON MATRIX VS AI, CORELDRAW, PHOTOSHOP, RIP
  // =========================================================================
  startNewPage();
  drawSectionHeading(
    'ANALISIS',
    'Keunggulan SofNest Studio Dibanding Software Desain & RIP Lain',
    'Mengapa Adobe Illustrator, CorelDRAW, dan Photoshop tetap hebat untuk mendesain, namun lambat dan boros jika dipaksa menjadi mesin layout produksi DTF.'
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.2);
  doc.setTextColor(30, 41, 59);
  const compIntro = doc.splitTextToSize(
    sanitizePdfText(
      'Banyak bengkel sablon DTF mengalami kendala serupa setiap hari: komputer terasa sangat berat saat menyusun 15 file desain di satu artboard Illustrator atau CorelDRAW, operator sering lupa menjalankan Action Spot White di Photoshop, film PET terbuang karena penataan kotak manual, serta warna hitam pekat atau abu-abu berubah saat repeat order. Tabel di bawah merangkum perbandingan langsung berdasarkan kondisi kerja nyata di workshop.'
    ),
    contentW
  );
  doc.text(compIntro, marginX, cursorY);
  cursorY += compIntro.length * 4.3 + 5;

  // Table Columns: Aspect (32mm) | SofNest Studio (52mm) | AI / CorelDRAW (50mm) | Photoshop / RIP (48mm)
  const colWidths = [32, 52, 50, 48];
  const drawComparisonHeader = () => {
    doc.setFillColor(15, 23, 42);
    doc.rect(marginX, cursorY, contentW, 8.5, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    const headers = [
      'Aspek Produksi',
      'SofNest Studio (Pre-Press DTF)',
      'Adobe Illustrator & CorelDRAW',
      'Photoshop Action & RIP',
    ];
    let cx = marginX;
    headers.forEach((h, i) => {
      doc.text(h, cx + 2, cursorY + 5.6);
      cx += colWidths[i];
    });
    cursorY += 8.5;
  };

  drawComparisonHeader();

  SOFTWARE_COMPARISON_ROWS.forEach((row, idx) => {
    const c1 = doc.splitTextToSize(sanitizePdfText(row.aspect), colWidths[0] - 4);
    const c2 = doc.splitTextToSize(sanitizePdfText(row.sofnest), colWidths[1] - 4);
    const c3 = doc.splitTextToSize(
      sanitizePdfText(`AI: ${row.illustrator}\nCorel: ${row.coreldraw}`),
      colWidths[2] - 4
    );
    const c4 = doc.splitTextToSize(
      sanitizePdfText(`PS: ${row.photoshop}\nRIP: ${row.ripOnly}`),
      colWidths[3] - 4
    );
    const maxLines = Math.max(c1.length, c2.length, c3.length, c4.length);
    const rowH = maxLines * 3.8 + 4.5;

    if (cursorY + rowH > bottomLimitY) {
      startNewPage();
      drawComparisonHeader();
    }

    // Zebra background + highlighted green/blue SofNest column
    doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
    doc.rect(marginX, cursorY, contentW, rowH, 'F');
    doc.setFillColor(239, 246, 255);
    doc.rect(marginX + colWidths[0], cursorY, colWidths[1], rowH, 'F');

    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, cursorY, contentW, rowH, 'S');

    let cx = marginX;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    doc.text(c1, cx + 2, cursorY + 4.5);
    cx += colWidths[0];

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(3, 105, 161);
    doc.text(c2, cx + 2, cursorY + 4.5);
    cx += colWidths[1];

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(c3, cx + 2, cursorY + 4.5);
    cx += colWidths[2];

    doc.text(c4, cx + 2, cursorY + 4.5);
    cursorY += rowH;
  });

  cursorY += 6;
  const scorecardImg = resolveDiagram('software_scorecard');
  if (scorecardImg) {
    ensureRoom(106);
    doc.setDrawColor(148, 163, 184);
    doc.roundedRect(marginX, cursorY, contentW, 99, 2, 2, 'S');
    doc.addImage(scorecardImg, 'PNG', marginX + 0.5, cursorY + 0.5, contentW - 1, 98);
    cursorY += 102;
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Grafik perbandingan skor efisiensi kerja harian bengkel DTF (0-100).',
      marginX,
      cursorY
    );
    cursorY += 6;
  }

  // =========================================================================
  // CHAPTERS 1 TO 6 WITH EMBEDDED DIAGRAMS & SOP STEPS
  // =========================================================================
  for (const ch of MANUAL_CHAPTERS) {
    startNewPage();
    drawSectionHeading(ch.numberLabel, ch.title, ch.subtitle);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.4);
    doc.setTextColor(30, 41, 59);
    const introLines = doc.splitTextToSize(sanitizePdfText(ch.intro), contentW);
    doc.text(introLines, marginX, cursorY);
    cursorY += introLines.length * 4.4 + 4;

    // Embedded Visual Diagram
    const imgData = resolveDiagram(ch.diagramId);
    if (imgData) {
      ensureRoom(105);
      doc.setDrawColor(148, 163, 184);
      doc.roundedRect(marginX, cursorY, contentW, 99, 2, 2, 'S');
      doc.addImage(imgData, 'PNG', marginX + 0.5, cursorY + 0.5, contentW - 1, 98);
      cursorY += 101.5;

      doc.setFont('helvetica', 'italic');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      const capLines = doc.splitTextToSize(sanitizePdfText(ch.diagramCaption), contentW);
      doc.text(capLines, marginX, cursorY);
      cursorY += capLines.length * 3.8 + 4;
    }

    // Numbered SOP Steps
    ch.steps.forEach((st, idx) => {
      const detailLines = doc.splitTextToSize(sanitizePdfText(st.detail), contentW - 14);
      const blockH = 7 + detailLines.length * 4 + 3;
      ensureRoom(blockH);

      // Step circle badge
      doc.setFillColor(15, 23, 42);
      doc.circle(marginX + 4, cursorY + 3.5, 3.2, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.text(String(idx + 1), marginX + 4, cursorY + 4.7, { align: 'center' });

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.text(sanitizePdfText(st.stepTitle), marginX + 10, cursorY + 4.5);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.8);
      doc.setTextColor(51, 65, 85);
      doc.text(detailLines, marginX + 10, cursorY + 9.5);

      cursorY += blockH;
    });

    // Callout Box
    const callLines = doc.splitTextToSize(sanitizePdfText(ch.callout.body), contentW - 10);
    const callH = 10 + callLines.length * 4;
    ensureRoom(callH + 2);

    if (ch.callout.tone === 'warning') {
      doc.setFillColor(254, 243, 199);
      doc.setDrawColor(217, 119, 6);
    } else if (ch.callout.tone === 'advantage') {
      doc.setFillColor(236, 253, 245);
      doc.setDrawColor(5, 150, 105);
    } else {
      doc.setFillColor(239, 246, 255);
      doc.setDrawColor(2, 132, 199);
    }
    doc.roundedRect(marginX, cursorY + 1, contentW, callH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.8);
    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(ch.callout.title), marginX + 4, cursorY + 6.2);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.4);
    doc.setTextColor(30, 41, 59);
    doc.text(callLines, marginX + 4, cursorY + 11.2);
    cursorY += callH + 5;
  }

  // =========================================================================
  // FINAL PAGE: PRODUCTION PRESET CHECKLIST & KEYBOARD SHORTCUTS
  // =========================================================================
  startNewPage();
  drawSectionHeading(
    'REFERENSI',
    'Setting Rekomendasi Produksi & Daftar Shortcut Operator',
    'Gunakan acuan cepat berikut agar seluruh operator di bengkel memakai standar ekspor yang seragam.'
  );

  const recommendedSettings = [
    { label: 'Format Export Utama (FlexiPRINT / PhotoPrint / Maintop)', val: 'TIFF RGB + Spot_white (Channel 8BIM)', note: 'Paling stabil untuk menjaga hitam pekat & kompatibilitas warna dengan workflow Photoshop Action sebelumnya.' },
    { label: 'Mode Kalibrasi Warna (Default Bengkel)', val: 'Netral (Bit-Exact sRGB + K=100% Lock)', note: 'Tidak menggeser warna abu-abu & kulit; pas untuk order ulang (repeat order) pelanggan lama.' },
    { label: 'Contract / Choke & Densitas Putih', val: 'Contract 2 px (0.17 mm) · Densitas 100%', note: 'Bersih dari tepi putih bocor di kaos hitam; turunkan ke 70% untuk kaos putih/pastel.' },
    { label: 'Color Bar & Hemat Panel', val: 'Aktif (Color Bar CMYK-W + Hemat Panel Nx)', note: 'Menjaga head print tidak mampet & mempercepat cetak massal ratusan pcs.' },
    { label: 'Chart Acuan Pelanggan', val: 'Chart Pantone® Solid Coated 374 Warna + CMYK', note: 'Cetak 1 panel ke kaos sebagai buku sampel fisik di meja kasir / desain.' },
  ];

  recommendedSettings.forEach((item) => {
    const noteLines = doc.splitTextToSize(sanitizePdfText(item.note), contentW - 8);
    const boxH = 12.5 + noteLines.length * 3.8;
    ensureRoom(boxH + 3);

    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(marginX, cursorY, contentW, boxH, 1.5, 1.5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(sanitizePdfText(item.label), marginX + 4, cursorY + 5);

    doc.setTextColor(2, 132, 199);
    doc.setFontSize(9.5);
    doc.text(sanitizePdfText(item.val), marginX + 4, cursorY + 10);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text(noteLines, marginX + 4, cursorY + 14.8);
    cursorY += boxH + 3;
  });

  cursorY += 4;
  ensureRoom(62);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text('Daftar Shortcut Keyboard Operator', marginX, cursorY);
  cursorY += 4;

  // Shortcut table
  doc.setFillColor(15, 23, 42);
  doc.rect(marginX, cursorY, contentW, 8, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(8.2);
  doc.text('Tombol Cepat', marginX + 3, cursorY + 5.2);
  doc.text('Perintah', marginX + 42, cursorY + 5.2);
  doc.text('Manfaat Produksi', marginX + 95, cursorY + 5.2);
  cursorY += 8;

  MANUAL_SHORTCUTS.forEach((sc, idx) => {
    const rowH = 8.5;
    doc.setFillColor(idx % 2 === 0 ? 255 : 248, idx % 2 === 0 ? 255 : 250, idx % 2 === 0 ? 255 : 252);
    doc.setDrawColor(203, 213, 225);
    doc.rect(marginX, cursorY, contentW, rowH, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(2, 132, 199);
    doc.text(sanitizePdfText(sc.keys), marginX + 3, cursorY + 5.6);

    doc.setTextColor(15, 23, 42);
    doc.text(sanitizePdfText(sc.action), marginX + 42, cursorY + 5.6);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(51, 65, 85);
    doc.text(sanitizePdfText(sc.benefit), marginX + 95, cursorY + 5.6);
    cursorY += rowH;
  });

  // =========================================================================
  // RUNNING HEADERS & FOOTERS FOR PAGES 2..N
  // =========================================================================
  const totalPages = doc.getNumberOfPages();
  for (let p = 2; p <= totalPages; p++) {
    doc.setPage(p);
    // Running Header
    doc.setDrawColor(226, 232, 240);
    doc.line(marginX, 13, pageW - marginX, 13);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(sanitizePdfText(`${BRANDING.name} v${version} — Buku Panduan Pengguna & Keunggulan`), marginX, 10.5);
    doc.setFont('helvetica', 'normal');
    doc.text('DTF Pre-Press Workstation', pageW - marginX, 10.5, { align: 'right' });

    // Running Footer
    doc.line(marginX, pageH - 14, pageW - marginX, pageH - 14);
    doc.setFontSize(7.5);
    doc.text(sanitizePdfText(`${copyright} · ${developerName}`), marginX, pageH - 9.5);
    doc.text(`Halaman ${p} dari ${totalPages}`, pageW - marginX, pageH - 9.5, { align: 'right' });
  }

  const filename = `SofNest_Studio_Buku_Panduan_Lengkap_v${version}.pdf`;
  const blob = doc.output('blob');
  return {
    doc,
    filename,
    pageCount: totalPages,
    blob,
  };
}
