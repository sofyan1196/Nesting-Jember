import type { ManualDiagramId } from './userManualContent';

export interface DiagramMetadata {
  id: ManualDiagramId;
  width: number;
  height: number;
  title: string;
  subtitle: string;
}

export const MANUAL_DIAGRAM_SPECS: Record<ManualDiagramId, DiagramMetadata> = {
  workflow_speed: {
    id: 'workflow_speed',
    width: 1280,
    height: 700,
    title: 'Perbandingan Alur Kerja Produksi DTF',
    subtitle: '4 Software Terpisah (15–25 Menit) vs 1 Aplikasi Terpadu SofNest Studio (< 1 Menit)',
  },
  software_scorecard: {
    id: 'software_scorecard',
    width: 1280,
    height: 700,
    title: 'Matriks Skor Performa Software Pre-Press DTF',
    subtitle: 'Skala 0–100 berdasarkan kecepatan operator, penghematan bahan film PET, & konsistensi RIP',
  },
  nesting_pro: {
    id: 'nesting_pro',
    width: 1280,
    height: 700,
    title: 'Susun Manual Kotak vs True-Shape ProNest Multi-Sudut',
    subtitle: 'Roll Film PET 57 × 100 cm · Hemat ruang rongga + Hemat Panel N× + Color Bar CMYK-W',
  },
  spotwhite_anatomy: {
    id: 'spotwhite_anatomy',
    width: 1280,
    height: 700,
    title: 'Anatomi Lapisan Spot White (Spot_white / W1) & Choke 2 px',
    subtitle: 'Mencegah garis putih bocor (haloing) di atas kain gelap secara otomatis tanpa Photoshop Action',
  },
  color_icc_parity: {
    id: 'color_icc_parity',
    width: 1280,
    height: 700,
    title: 'Akurasi Warna Hitam Pekat, Repeat Order & Chart Pantone® CMYK',
    subtitle: 'Preset Netral TIFF RGB + Spot_white menjaga K=100% (#000000) & abu-abu identik antar orderan',
  },
};

function drawRoundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill?: string,
  stroke?: string,
  lineWidth = 2
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function drawArrowRight(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y: number,
  x2: number,
  color: string
) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(x1, y);
  ctx.lineTo(x2 - 9, y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x2, y);
  ctx.lineTo(x2 - 12, y - 6);
  ctx.lineTo(x2 - 12, y + 6);
  ctx.closePath();
  ctx.fill();
}

function drawDiagramHeader(ctx: CanvasRenderingContext2D, spec: DiagramMetadata) {
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(0, 0, spec.width, spec.height);

  // Subtle blueprint grid
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x < spec.width; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, spec.height);
    ctx.stroke();
  }
  for (let y = 0; y < spec.height; y += 40) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(spec.width, y);
    ctx.stroke();
  }

  // Header strip
  drawRoundRect(ctx, 32, 24, spec.width - 64, 78, 12, '#1E293B', '#334155', 1.5);
  ctx.fillStyle = '#38BDF8';
  ctx.fillRect(48, 42, 6, 42);

  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 24px "Inter", Arial, sans-serif';
  ctx.textBaseline = 'top';
  ctx.fillText(spec.title, 68, 38);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 15px "Inter", Arial, sans-serif';
  ctx.fillText(spec.subtitle, 68, 70);
}

function drawWorkflowSpeedDiagram(ctx: CanvasRenderingContext2D) {
  // Top Lane: Manual Legacy Workflow
  drawRoundRect(ctx, 32, 124, 1216, 232, 14, '#18181B', '#7F1D1D', 2);
  drawRoundRect(ctx, 52, 140, 260, 32, 6, '#991B1B');
  ctx.fillStyle = '#FEE2E2';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('CARA LAMA (4 SOFTWARE · ~20 MENIT)', 64, 149);

  const legacySteps = [
    { app: '1. Corel / AI', desc: 'Susun kotak manual\n& ekspor PNG 300 DPI', badge: '~7 mnt', color: '#F59E0B' },
    { app: '2. Photoshop', desc: 'Buka PNG, Load Selection\n& Contract 2px Action', badge: '~6 mnt', color: '#3B82F6' },
    { app: '3. Save Channel', desc: 'Cek Spot_white, flatten\n& Save TIFF berulang', badge: '~4 mnt', color: '#8B5CF6' },
    { app: '4. Software RIP', desc: 'Atur ulang margin & jumlah\ncopy antrean manual', badge: '~3 mnt', color: '#EC4899' },
  ];

  legacySteps.forEach((st, idx) => {
    const bx = 56 + idx * 302;
    const by = 192;
    drawRoundRect(ctx, bx, by, 246, 140, 10, '#27272A', '#3F3F46', 1.5);
    drawRoundRect(ctx, bx + 14, by + 14, 72, 24, 5, st.color);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 12px "Inter", Arial, sans-serif';
    ctx.fillText(st.badge, bx + 28, by + 20);

    ctx.fillStyle = '#F4F4F5';
    ctx.font = '700 18px "Inter", Arial, sans-serif';
    ctx.fillText(st.app, bx + 14, by + 48);

    ctx.fillStyle = '#A1A1AA';
    ctx.font = '500 14px "Inter", Arial, sans-serif';
    const lines = st.desc.split('\n');
    lines.forEach((ln, li) => ctx.fillText(ln, bx + 14, by + 78 + li * 20));

    if (idx < legacySteps.length - 1) {
      drawArrowRight(ctx, bx + 254, by + 70, bx + 294, '#EF4444');
    }
  });

  // Bottom Lane: SofNest Studio Integrated Workflow
  drawRoundRect(ctx, 32, 378, 1216, 294, 14, '#0B192C', '#0284C7', 2.5);
  drawRoundRect(ctx, 52, 396, 355, 34, 6, '#0284C7');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('SOFNEST STUDIO (1 APLIKASI TERPADU · < 1 MENIT)', 64, 406);

  const sofnestSteps = [
    { step: '1. Drop File Mentah', desc: 'AI / PSD / PDF / SVG / PNG\nAuto-DPI & Pemilih Layer' },
    { step: '2. ProNest Otomatis', desc: 'Susun kontur 15°, isi lubang\n& Hemat Panel cetak N×' },
    { step: '3. Spot White + ICC', desc: 'Auto Spot_white Choke 2px\n+ Warna Netral K=100%' },
    { step: '4. Export → Hot Folder', desc: 'TIFF RGB + Spot 8BIM / PRT\nlangsung masuk RIP' },
  ];

  sofnestSteps.forEach((st, idx) => {
    const bx = 56 + idx * 302;
    const by = 450;
    drawRoundRect(ctx, bx, by, 246, 134, 10, '#132844', '#38BDF8', 1.5);
    drawRoundRect(ctx, bx + 14, by + 14, 28, 28, 14, '#38BDF8');
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 14px "Inter", Arial, sans-serif';
    ctx.fillText(String(idx + 1), bx + 24, by + 21);

    ctx.fillStyle = '#E0F2FE';
    ctx.font = '700 17px "Inter", Arial, sans-serif';
    ctx.fillText(st.step, bx + 52, by + 19);

    ctx.fillStyle = '#BAE6FD';
    ctx.font = '500 14px "Inter", Arial, sans-serif';
    const lines = st.desc.split('\n');
    lines.forEach((ln, li) => ctx.fillText(ln, bx + 14, by + 62 + li * 22));

    if (idx < sofnestSteps.length - 1) {
      drawArrowRight(ctx, bx + 254, by + 67, bx + 294, '#38BDF8');
    }
  });

  // Bottom KPI ribbon inside SofNest container
  drawRoundRect(ctx, 56, 604, 1168, 48, 8, '#082F49', '#0369A1', 1);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 15px "Inter", Arial, sans-serif';
  ctx.fillText('HASIL NYATA DI PRODUKSI:', 76, 620);
  ctx.fillStyle = '#F0F9FF';
  ctx.font = '600 15px "Inter", Arial, sans-serif';
  ctx.fillText(
    '10× Lebih Cepat · Hemat Film PET hingga 38% · Bebas Error Action Photoshop · Warna Repeat Order Konsisten',
    305,
    620
  );
}

function drawSoftwareScorecardDiagram(ctx: CanvasRenderingContext2D) {
  // Legend
  drawRoundRect(ctx, 32, 120, 1216, 48, 10, '#1E293B', '#334155', 1);
  const legends = [
    { label: 'SofNest Studio v1.0.3', color: '#38BDF8' },
    { label: 'Adobe Illustrator', color: '#F59E0B' },
    { label: 'CorelDRAW', color: '#22C55E' },
    { label: 'Photoshop (Action Manual)', color: '#A855F7' },
  ];
  legends.forEach((lg, idx) => {
    const lx = 56 + idx * 295;
    drawRoundRect(ctx, lx, 136, 18, 18, 4, lg.color);
    ctx.fillStyle = '#F8FAFC';
    ctx.font = '600 15px "Inter", Arial, sans-serif';
    ctx.fillText(lg.label, lx + 28, 136);
  });

  const rows = [
    { label: 'Auto-Nesting Kontur (Hemat Film)', scores: [98, 25, 30, 10] },
    { label: 'Kecepatan Siap Cetak per Roll', scores: [96, 35, 38, 32] },
    { label: 'Otomatisasi Spot White & Choke', scores: [97, 15, 22, 68] },
    { label: 'Stabilitas RAM (Multi-File 300 DPI)', scores: [94, 40, 35, 45] },
    { label: 'Konsistensi Hitam & Repeat Order', scores: [95, 65, 60, 72] },
    { label: 'Kemudahan Operator Pemula', scores: [96, 42, 48, 38] },
  ];

  drawRoundRect(ctx, 32, 184, 1216, 488, 12, '#111827', '#334155', 1.5);
  const barColors = ['#38BDF8', '#F59E0B', '#22C55E', '#A855F7'];
  const chartX = 370;
  const chartMaxW = 810;

  rows.forEach((row, rIdx) => {
    const ry = 208 + rIdx * 74;
    ctx.fillStyle = '#E2E8F0';
    ctx.font = '700 16px "Inter", Arial, sans-serif';
    ctx.fillText(row.label, 54, ry + 18);

    // Subtle divider
    if (rIdx < rows.length - 1) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(54, ry + 64);
      ctx.lineTo(1224, ry + 64);
      ctx.stroke();
    }

    row.scores.forEach((score, sIdx) => {
      const by = ry + sIdx * 13;
      const bw = Math.round((score / 100) * chartMaxW);
      drawRoundRect(ctx, chartX, by, chartMaxW, 9, 4, '#1E293B');
      drawRoundRect(ctx, chartX, by, bw, 9, 4, barColors[sIdx]);
      if (sIdx === 0) {
        ctx.fillStyle = '#38BDF8';
        ctx.font = '700 12px "JetBrains Mono", monospace';
        ctx.fillText(`${score}%`, chartX + bw + 10, by - 2);
      }
    });
  });
}

function drawNestingProDiagram(ctx: CanvasRenderingContext2D) {
  // Left Sheet: Manual Bounding Box (AI / Corel)
  drawRoundRect(ctx, 32, 122, 586, 550, 12, '#18181B', '#7F1D1D', 2);
  ctx.fillStyle = '#FCA5A5';
  ctx.font = '700 18px "Inter", Arial, sans-serif';
  ctx.fillText('CARA MANUAL KOTAK (Corel / AI)', 56, 144);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Roll 57 × 100 cm · Hanya muat 5 desain · Limbah ~48%', 56, 170);

  // Sheet background left
  drawRoundRect(ctx, 56, 204, 538, 444, 8, '#09090B', '#52525B', 1.5);
  const manualBoxes = [
    { x: 76, y: 224, w: 235, h: 190, name: 'Logo Punggung A3' },
    { x: 325, y: 224, w: 235, h: 190, name: 'Desain Depan A3' },
    { x: 76, y: 428, w: 150, h: 150, name: 'Badge 1' },
    { x: 240, y: 428, w: 150, h: 150, name: 'Badge 2' },
    { x: 404, y: 428, w: 150, h: 150, name: 'Badge 3' },
  ];
  manualBoxes.forEach((b) => {
    ctx.save();
    ctx.setLineDash([6, 4]);
    drawRoundRect(ctx, b.x, b.y, b.w, b.h, 4, 'rgba(239, 68, 68, 0.10)', '#EF4444', 1.5);
    ctx.restore();
    // Draw inner irregular ring / graphic showing wasted box space
    ctx.fillStyle = '#F59E0B';
    ctx.beginPath();
    ctx.arc(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#09090B';
    ctx.beginPath();
    ctx.arc(b.x + b.w / 2, b.y + b.h / 2, Math.min(b.w, b.h) * 0.16, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#FCA5A5';
    ctx.font = '600 12px "Inter", Arial, sans-serif';
    ctx.fillText('Ruang Kosong Terbuang', b.x + 12, b.y + b.h - 20);
  });

  // Right Sheet: SofNest True-Shape ProNest
  drawRoundRect(ctx, 646, 122, 602, 550, 12, '#0B192C', '#0284C7', 2.5);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 18px "Inter", Arial, sans-serif';
  ctx.fillText('SOFNEST TRUE-SHAPE PRONEST (OTOMATIS)', 670, 144);
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Roll 57 × 100 cm · Muat 11 desain + Color Bar · Efisiensi ~86%', 670, 170);

  // Sheet background right
  drawRoundRect(ctx, 670, 204, 554, 444, 8, '#090D16', '#38BDF8', 1.5);

  // Big ring 1 + small logo nested INSIDE the hollow hole!
  ctx.fillStyle = '#22C55E';
  ctx.beginPath();
  ctx.arc(795, 315, 95, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#090D16';
  ctx.beginPath();
  ctx.arc(795, 315, 50, 0, Math.PI * 2);
  ctx.fill();
  // Tucked inner logo!
  drawRoundRect(ctx, 767, 287, 56, 56, 10, '#38BDF8');
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 11px "Inter", Arial, sans-serif';
  ctx.fillText('ISI', 786, 304);
  ctx.fillText('LUBANG', 772, 319);

  // Interlocked rotated pieces
  ctx.fillStyle = '#F59E0B';
  ctx.beginPath();
  ctx.arc(990, 315, 90, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#090D16';
  ctx.beginPath();
  ctx.arc(990, 315, 45, 0, Math.PI * 2);
  ctx.fill();
  drawRoundRect(ctx, 965, 290, 50, 50, 25, '#EC4899');

  // Tightly packed lower row + angled strips
  const tightBadges = [
    { x: 690, y: 428, w: 120, h: 112, c: '#A855F7', t: '0°' },
    { x: 818, y: 428, w: 112, h: 112, c: '#38BDF8', t: '90°' },
    { x: 938, y: 428, w: 120, h: 112, c: '#10B981', t: '15°' },
    { x: 1066, y: 428, w: 138, h: 112, c: '#F97316', t: '270°' },
  ];
  tightBadges.forEach((tb) => {
    drawRoundRect(ctx, tb.x, tb.y, tb.w, tb.h, 8, tb.c);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 16px "Inter", Arial, sans-serif';
    ctx.fillText(`Rotasi ${tb.t}`, tb.x + 16, tb.y + 46);
  });

  // Side tucked strip
  drawRoundRect(ctx, 1100, 224, 104, 188, 8, '#EAB308');
  ctx.fillStyle = '#0F172A';
  ctx.font = '700 13px "Inter", Arial, sans-serif';
  ctx.fillText('SISA TEPI', 1116, 298);
  ctx.fillText('TERISI', 1126, 318);

  // Automatic CMYK-W Color Bar at bottom
  drawRoundRect(ctx, 690, 560, 514, 44, 6, '#1E293B', '#475569', 1);
  const purgeColors = ['#00AEEF', '#EC008C', '#FFF200', '#000000', '#FFFFFF'];
  purgeColors.forEach((pc, idx) => {
    drawRoundRect(ctx, 704 + idx * 54, 570, 44, 24, 3, pc, '#64748B', 1);
  });
  ctx.fillStyle = '#E2E8F0';
  ctx.font = '600 13px "Inter", Arial, sans-serif';
  ctx.fillText('Color Bar CMYK-W Anti-Mampet', 974, 575);

  // Hemat Panel N× badge
  drawRoundRect(ctx, 690, 612, 514, 24, 5, '#0369A1');
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 12px "Inter", Arial, sans-serif';
  ctx.fillText('FITUR HEMAT PANEL: 1 Panel Master Siap Cetak N× · Kunci Panel Terproteksi', 706, 618);
}

function drawSpotWhiteAnatomyDiagram(ctx: CanvasRenderingContext2D) {
  // Left Panel: 3-Layer Stack Anatomy
  drawRoundRect(ctx, 32, 122, 620, 550, 12, '#111827', '#334155', 1.5);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 19px "Inter", Arial, sans-serif';
  ctx.fillText('STRUKTUR LAPISAN SABLON DTF DI KAOS HITAM', 56, 148);

  // Layer 3 (Top): CMYK Ink
  drawRoundRect(ctx, 76, 200, 532, 108, 10, '#1E293B', '#38BDF8', 2);
  drawRoundRect(ctx, 96, 224, 110, 60, 8, '#EF4444');
  drawRoundRect(ctx, 116, 236, 70, 36, 5, '#FACC15');
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('3. Lapisan Tinta Warna (RGB / CMYK)', 226, 222);
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Mencetak warna desain penuh tepat di atas', 226, 250);
  ctx.fillText('lapisan tinta putih agar warna tetap menyala.', 226, 270);

  // Layer 2 (Middle): Spot White Choked
  drawRoundRect(ctx, 76, 336, 532, 116, 10, '#1E293B', '#E2E8F0', 2);
  // White box slightly narrower to visualize choke
  drawRoundRect(ctx, 104, 366, 94, 52, 6, '#FFFFFF');
  ctx.strokeStyle = '#38BDF8';
  ctx.setLineDash([4, 3]);
  ctx.strokeRect(96, 360, 110, 64);
  ctx.setLineDash([]);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('2. Channel Spot_white / W1 (Contract 2 px)', 226, 358);
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Batas tinta putih ditarik masuk 0.17 mm (2 px)', 226, 386);
  ctx.fillText('sehingga tidak melebihi tepi warna CMYK.', 226, 406);
  ctx.fillStyle = '#34D399';
  ctx.font = '700 13px "Inter", Arial, sans-serif';
  ctx.fillText('Densitas: 100% (Kaos Gelap) / 70% (Kaos Terang)', 226, 428);

  // Layer 1 (Bottom): Kaos Hitam + Lem Powder
  drawRoundRect(ctx, 76, 480, 532, 108, 10, '#09090B', '#52525B', 2);
  drawRoundRect(ctx, 96, 504, 110, 60, 8, '#18181B', '#71717A', 1.5);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('1. Media Kaos Hitam / Katun / Fleece', 226, 504);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Tampilan Simulasi "Kaos Hitam" di SofNest langsung', 226, 532);
  ctx.fillText('menunjukkan hasil press asli sebelum cetak film.', 226, 552);

  drawRoundRect(ctx, 76, 608, 532, 42, 8, '#082F49', '#0284C7', 1);
  ctx.fillStyle = '#E0F2FE';
  ctx.font = '600 14px "Inter", Arial, sans-serif';
  ctx.fillText('Kompatibel: Spot_white (PS) · Spot_White (Flexi) · W1 (Maintop) · Spot1', 96, 622);

  // Right Panel: Magnified Edge Comparison (Halo vs Clean Choke)
  drawRoundRect(ctx, 676, 122, 572, 550, 12, '#111827', '#334155', 1.5);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 19px "Inter", Arial, sans-serif';
  ctx.fillText('PERBANDINGAN TEPI DESAIN (ZOOM 800%)', 702, 148);

  // Bad: Choke 0 px (Haloing)
  drawRoundRect(ctx, 702, 198, 520, 204, 10, '#09090B', '#EF4444', 2);
  // White halo behind red shape
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(822, 300, 72, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(822, 300, 62, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#FCA5A5';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('TANPA CHOKE (0 px / Salah Action)', 924, 240);
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Tinta putih meluber keluar batas warna.', 924, 274);
  ctx.fillText('Muncul garis/bingkai putih jelek saat', 924, 296);
  ctx.fillText('sablon menempel di kaos hitam.', 924, 318);

  // Good: Choke 2 px (Clean)
  drawRoundRect(ctx, 702, 424, 520, 220, 10, '#09090B', '#10B981', 2);
  // Hidden white underbase inside red shape
  ctx.fillStyle = '#DC2626';
  ctx.beginPath();
  ctx.arc(822, 534, 68, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.65)';
  ctx.setLineDash([5, 4]);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(822, 534, 58, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = '#6EE7B7';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('SOFNEST CHOKE 2 px (0.17 mm)', 924, 468);
  ctx.fillStyle = '#CBD5E1';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText('Batas Spot_white masuk 2 piksel ke dalam.', 924, 502);
  ctx.fillText('Pinggir desain tajam menyatu dengan kaos,', 924, 524);
  ctx.fillText('bebas garis putih & hemat waktu edit.', 924, 546);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '600 13px "Inter", Arial, sans-serif';
  ctx.fillText('Otomatis dicek di tab Inspeksi Spot White (Alt+2)', 924, 586);
}

function drawColorIccParityDiagram(ctx: CanvasRenderingContext2D) {
  // Top Half: Black & Gray Neutrality Comparison
  drawRoundRect(ctx, 32, 122, 594, 300, 12, '#18181B', '#7F1D1D', 2);
  ctx.fillStyle = '#FCA5A5';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('MASALAH UMUM SAAT KONVERSI MANUAL', 56, 146);

  drawRoundRect(ctx, 56, 186, 170, 150, 8, '#3B2F2F', '#7F1D1D', 1.5);
  ctx.fillStyle = '#FEE2E2';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('Hitam K=100% Pucat', 70, 350);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Tampak kecokelatan / RGB #30292B', 56, 372);

  drawRoundRect(ctx, 244, 186, 170, 150, 8, '#6B6257', '#7F1D1D', 1.5);
  ctx.fillStyle = '#FEE2E2';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('Abu-abu Bergeser', 268, 350);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Beda setting saat repeat order', 244, 372);

  drawRoundRect(ctx, 432, 186, 170, 150, 8, '#D97706', '#7F1D1D', 1.5);
  ctx.fillStyle = '#FEE2E2';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('Komplain Klien', 462, 350);
  ctx.fillStyle = '#A1A1AA';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Cetakan lama vs baru belang', 432, 372);

  // Top Right: SofNest Neutral + ICC Parity
  drawRoundRect(ctx, 646, 122, 602, 300, 12, '#0B192C', '#0284C7', 2.5);
  ctx.fillStyle = '#38BDF8';
  ctx.font = '700 17px "Inter", Arial, sans-serif';
  ctx.fillText('STANDAR SOFNEST: TIFF RGB + SPOT_WHITE · NETRAL', 670, 146);

  drawRoundRect(ctx, 670, 186, 170, 150, 8, '#000000', '#38BDF8', 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('K=100% → #000000', 694, 350);
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Hitam pekat murni siap RIP', 676, 372);

  drawRoundRect(ctx, 862, 186, 170, 150, 8, '#585858', '#38BDF8', 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('Abu-abu Bit-Exact', 886, 350);
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Profil sRGB IEC61966-2.1 asli', 862, 372);

  drawRoundRect(ctx, 1054, 186, 170, 150, 8, '#10B981', '#38BDF8', 2);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 14px "Inter", Arial, sans-serif';
  ctx.fillText('Repeat Order Identik', 1070, 350);
  ctx.fillStyle = '#BAE6FD';
  ctx.font = '500 12px "Inter", Arial, sans-serif';
  ctx.fillText('Cocok dengan FlexiPRINT ICC', 1054, 372);

  // Bottom Half: Integrated 374-Color Pantone® CMYK Print Chart Preview
  drawRoundRect(ctx, 32, 444, 1216, 228, 12, '#111827', '#334155', 1.5);
  ctx.fillStyle = '#F8FAFC';
  ctx.font = '700 18px "Inter", Arial, sans-serif';
  ctx.fillText('ACUAN WARNA FISIK: GENERATOR CHART PANTONE® SOLID COATED (374 WARNA + CMYK)', 56, 466);
  ctx.fillStyle = '#94A3B8';
  ctx.font = '500 14px "Inter", Arial, sans-serif';
  ctx.fillText(
    'Cetak langsung ke film & press ke kaos sebagai buku sampel fisik workshop — tiap kotak mencantumkan kode PMS, nilai CMYK, Hex, dan RGB.',
    56,
    494
  );

  const sampleSwatches = [
    { code: 'Yellow C', cmyk: 'C0 M13 Y100 K0', hex: '#FEDD00' },
    { code: 'Orange 021 C', cmyk: 'C0 M69 Y100 K0', hex: '#FE5000' },
    { code: '186 C', cmyk: 'C0 M92 Y77 K22', hex: '#C8102E' },
    { code: 'Rhodamine C', cmyk: 'C0 M100 Y33 K12', hex: '#E10098' },
    { code: '2685 C', cmyk: 'C55 M100 Y0 K55', hex: '#330072' },
    { code: '286 C', cmyk: 'C100 M69 Y0 K37', hex: '#0032A0' },
    { code: '326 C', cmyk: 'C100 M0 Y5 K30', hex: '#00B2A9' },
    { code: '348 C', cmyk: 'C100 M0 Y54 K48', hex: '#00843D' },
    { code: '469 C', cmyk: 'C0 M40 Y67 K59', hex: '#693F23' },
    { code: 'Black C', cmyk: 'C0 M9 Y16 K82', hex: '#2D2926' },
  ];

  sampleSwatches.forEach((sw, idx) => {
    const sx = 56 + idx * 117;
    const sy = 530;
    drawRoundRect(ctx, sx, sy, 108, 122, 7, '#FFFFFF', '#475569', 1);
    ctx.fillStyle = sw.hex;
    ctx.fillRect(sx + 6, sy + 6, 96, 56);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 11px "Inter", Arial, sans-serif';
    ctx.fillText(sw.code, sx + 8, sy + 70);
    ctx.fillStyle = '#1E293B';
    ctx.font = '600 9.5px "JetBrains Mono", monospace';
    ctx.fillText(sw.cmyk, sx + 8, sy + 88);
    ctx.fillStyle = '#64748B';
    ctx.font = '500 9px "JetBrains Mono", monospace';
    ctx.fillText(sw.hex, sx + 8, sy + 104);
  });
}

export function renderManualDiagramToCanvas(diagramId: ManualDiagramId): HTMLCanvasElement {
  const spec = MANUAL_DIAGRAM_SPECS[diagramId];
  const canvas = document.createElement('canvas');
  canvas.width = spec.width;
  canvas.height = spec.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  drawDiagramHeader(ctx, spec);

  switch (diagramId) {
    case 'workflow_speed':
      drawWorkflowSpeedDiagram(ctx);
      break;
    case 'software_scorecard':
      drawSoftwareScorecardDiagram(ctx);
      break;
    case 'nesting_pro':
      drawNestingProDiagram(ctx);
      break;
    case 'spotwhite_anatomy':
      drawSpotWhiteAnatomyDiagram(ctx);
      break;
    case 'color_icc_parity':
      drawColorIccParityDiagram(ctx);
      break;
  }

  return canvas;
}

export function renderManualDiagramToDataUrl(diagramId: ManualDiagramId): string {
  const canvas = renderManualDiagramToCanvas(diagramId);
  return canvas.toDataURL('image/png');
}
