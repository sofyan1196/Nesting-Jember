import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  BookOpen,
  CheckCircle2,
  Download,
  Keyboard,
  Lightbulb,
  X,
} from 'lucide-react';
import { BRANDING } from '../config/branding';
import {
  MANUAL_CHAPTERS,
  MANUAL_SHORTCUTS,
  MANUAL_WORKSPACE_BUTTON_ZONES,
  SOFTWARE_COMPARISON_ROWS,
  type ManualDiagramId,
} from '../utils/userManualContent';
import { renderManualDiagramToDataUrl } from '../utils/userManualDiagrams';
import { buildUserManualPdf } from '../utils/userManualPdf';

interface UserManualModalProps {
  isOpen: boolean;
  onClose: () => void;
  onExportSuccess?: (message: string) => void;
}

type ManualViewId =
  | 'features_buttons'
  | 'comparison'
  | (typeof MANUAL_CHAPTERS)[number]['id'];

export const UserManualModal: React.FC<UserManualModalProps> = ({
  isOpen,
  onClose,
  onExportSuccess,
}) => {
  const [activeViewId, setActiveViewId] = useState<ManualViewId>('features_buttons');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  const diagramUrls = useMemo<Partial<Record<ManualDiagramId, string>>>(() => {
    if (!isOpen) return {};
    const ids: ManualDiagramId[] = [
      'workspace_anatomy',
      'workflow_speed',
      'software_scorecard',
      'nesting_pro',
      'spotwhite_anatomy',
      'color_icc_parity',
    ];
    const map: Partial<Record<ManualDiagramId, string>> = {};
    for (const id of ids) {
      map[id] = renderManualDiagramToDataUrl(id);
    }
    return map;
  }, [isOpen]);

  if (!isOpen) return null;

  const activeChapter = MANUAL_CHAPTERS.find((ch) => ch.id === activeViewId) || null;

  const handleDownloadPdf = async () => {
    if (isGeneratingPdf) return;
    setIsGeneratingPdf(true);
    try {
      await new Promise((resolve) => setTimeout(resolve, 15));
      const result = buildUserManualPdf({
        appVersion: BRANDING.version,
        developerName: BRANDING.developer.name,
        copyright: BRANDING.copyright,
        diagramProvider: (id) => diagramUrls[id] || renderManualDiagramToDataUrl(id),
      });

      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);

      onExportSuccess?.(
        `Buku Panduan PDF (${result.pageCount} halaman bergambar) berhasil diunduh: ${result.filename}`
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-manual-modal-title"
        className="w-full max-w-6xl max-h-[92vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-[#F1F5F9]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <BookOpen className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2
                id="user-manual-modal-title"
                className="font-display text-sm sm:text-base font-semibold text-slate-100 truncate"
              >
                Buku Panduan Resmi &amp; Keunggulan SofNest Studio (v{BRANDING.version})
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Panduan produksi DTF bergambar &amp; perbandingan lengkap vs Adobe Illustrator, CorelDRAW, Photoshop, dan RIP
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isGeneratingPdf ? 'Menyusun PDF...' : 'Unduh PDF Lengkap (+ Gambar)'}
              </span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Tutup Buku Panduan"
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2E3138]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Chapter Navigation */}
          <nav
            aria-label="Daftar Isi Buku Panduan"
            className="lg:col-span-3 bg-[#1B1D21] border-b lg:border-b-0 lg:border-r border-[#34373D] p-3 overflow-y-auto space-y-1.5"
          >
            <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Daftar Isi Panduan
            </div>

            <button
              type="button"
              onClick={() => setActiveViewId('features_buttons')}
              className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                activeViewId === 'features_buttons'
                  ? 'bg-sky-600/20 border-sky-500/60 text-sky-100'
                  : 'bg-[#22252A] border-transparent text-slate-300 hover:border-[#3A3E46] hover:text-white'
              }`}
            >
              <div className="text-[10px] font-mono-num font-semibold text-emerald-400">
                MULAI DI SINI
              </div>
              <div className="text-xs font-medium mt-0.5 leading-snug">
                Pengenalan Fitur &amp; Fungsi Semua Tombol
              </div>
            </button>

            <button
              type="button"
              onClick={() => setActiveViewId('comparison')}
              className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                activeViewId === 'comparison'
                  ? 'bg-sky-600/20 border-sky-500/60 text-sky-100'
                  : 'bg-[#22252A] border-transparent text-slate-300 hover:border-[#3A3E46] hover:text-white'
              }`}
            >
              <div className="text-[10px] font-mono-num font-semibold text-sky-400">
                ANALISIS UTAMA
              </div>
              <div className="text-xs font-medium mt-0.5 leading-snug">
                Keunggulan vs AI, CorelDRAW, Photoshop &amp; RIP
              </div>
            </button>

            {MANUAL_CHAPTERS.map((ch) => {
              const isSelected = activeViewId === ch.id;
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => setActiveViewId(ch.id)}
                  className={`w-full text-left px-3 py-2.5 rounded-md border transition-colors ${
                    isSelected
                      ? 'bg-sky-600/20 border-sky-500/60 text-sky-100'
                      : 'bg-[#22252A] border-transparent text-slate-300 hover:border-[#3A3E46] hover:text-white'
                  }`}
                >
                  <div className="text-[10px] font-mono-num font-semibold text-sky-400">
                    {ch.numberLabel}
                  </div>
                  <div className="text-xs font-medium mt-0.5 leading-snug">{ch.title}</div>
                </button>
              );
            })}

            <div className="mt-3 p-3 rounded-md bg-[#141619] border border-[#34373D] space-y-1.5">
              <div className="text-[11px] font-semibold text-slate-200">
                Isi Versi PDF (13 Halaman A4):
              </div>
              <ul className="text-[11px] text-slate-400 space-y-1 list-disc pl-4">
                <li>Sampul + Peta Fitur &amp; Semua Tombol</li>
                <li>Tabel Perbandingan vs AI, Corel &amp; PS</li>
                <li>6 Gambar Diagram Alur &amp; Anatomi</li>
                <li>6 Bab SOP Produksi + Shortcut</li>
              </ul>
            </div>
          </nav>

          {/* Right Illustrated Reader Pane */}
          <div className="lg:col-span-9 overflow-y-auto p-5 sm:p-6 bg-[#181A1E] space-y-6">
            {activeViewId === 'features_buttons' ? (
              <>
                <div className="space-y-2">
                  <span className="inline-block px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-[10px] font-mono-num font-semibold text-emerald-300">
                    PENGENALAN FITUR &amp; FUNGSI TOMBOL
                  </span>
                  <h3 className="font-display text-lg font-semibold text-slate-100">
                    Mengenal Area Layar Kerja &amp; Fungsi Setiap Tombol di SofNest Studio
                  </h3>
                  <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                    Gunakan panduan visual berikut untuk mengenali fungsi setiap tombol di Bar Atas, Panel Kiri Antrean Desain, Kanvas Roll Tengah, Panel Kanan Roll &amp; Spot White, hingga jendela Ekspor &amp; Arsip Proyek.
                  </p>
                </div>

                {diagramUrls.workspace_anatomy && (
                  <figure className="rounded-lg overflow-hidden border border-[#34373D] bg-[#0F172A]">
                    <img
                      src={diagramUrls.workspace_anatomy}
                      alt="Peta area layar kerja utama dan letak tombol di SofNest Studio"
                      className="w-full h-auto block"
                    />
                    <figcaption className="px-4 py-2 text-[11px] text-slate-400 bg-[#14161A] border-t border-[#2D3036]">
                      Peta 4 Zona Antarmuka Utama SofNest Studio: (1) Bar Atas, (2) Antrean Kiri, (3) Kanvas Roll Tengah, dan (4) Panel Kanan Roll &amp; Spot White.
                    </figcaption>
                  </figure>
                )}

                <div className="space-y-4">
                  {MANUAL_WORKSPACE_BUTTON_ZONES.map((zone) => (
                    <section
                      key={zone.id}
                      aria-label={zone.zoneTitle}
                      className="rounded-lg border border-[#34373D] bg-[#1D1F24] overflow-hidden"
                    >
                      <div className="px-4 py-3 bg-[#14161B] border-b border-[#2F333B] flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="text-[10px] font-mono-num font-semibold text-sky-400 block">
                            {zone.zoneBadge}
                          </span>
                          <h4 className="text-sm font-semibold text-slate-100">
                            {zone.zoneTitle}
                          </h4>
                        </div>
                        <p className="text-[11px] text-slate-400 max-w-md">
                          {zone.zoneSubtitle}
                        </p>
                      </div>
                      <div className="divide-y divide-[#2A2D35]">
                        {zone.controls.map((ctrl) => (
                          <div
                            key={ctrl.buttonLabel}
                            className="px-4 py-2.5 grid grid-cols-1 sm:grid-cols-12 gap-2 items-start hover:bg-[#23262C]"
                          >
                            <div className="sm:col-span-4 flex flex-wrap items-center gap-1.5">
                              <span className="inline-block px-2 py-0.5 rounded bg-[#14161B] border border-[#3C414B] text-[11px] font-semibold text-slate-100">
                                {ctrl.buttonLabel}
                              </span>
                              {ctrl.shortcut && (
                                <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded bg-sky-500/10 border border-sky-500/30 text-sky-300">
                                  {ctrl.shortcut}
                                </span>
                              )}
                            </div>
                            <p className="sm:col-span-8 text-xs text-slate-300 leading-relaxed">
                              {ctrl.purpose}
                            </p>
                          </div>
                        ))}
                      </div>
                    </section>
                  ))}
                </div>
              </>
            ) : activeViewId === 'comparison' ? (
              <>
                <div className="space-y-2">
                  <span className="inline-block px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-[10px] font-mono-num font-semibold text-sky-300">
                    PERBANDINGAN SOFTWARE PRE-PRESS DTF
                  </span>
                  <h3 className="font-display text-lg font-semibold text-slate-100">
                    Mengapa SofNest Studio Lebih Cepat &amp; Hemat Dibanding Adobe Illustrator, CorelDRAW, dan Photoshop?
                  </h3>
                  <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
                    Software seperti <strong>Adobe Illustrator</strong> dan <strong>CorelDRAW</strong> dibuat sebagai aplikasi menggambar umum, bukan mesin tata letak roll film DTF. Menggabungkan 10–30 file desain di artboard AI/Corel membuat RAM cepat penuh, penyusunan masih manual kotak-per-kotak, dan tidak menghasilkan channel <strong>Spot White (Spot_white / W1)</strong> maupun kompensasi warna hitam DTF siap RIP. SofNest Studio mengambil alih seluruh tahap produksi tersebut dalam satu layar kerja terpadu.
                  </p>
                </div>

                {/* Diagram 1: Workflow Speed + Scorecard */}
                {diagramUrls.software_scorecard && (
                  <figure className="rounded-lg overflow-hidden border border-[#34373D] bg-[#0F172A]">
                    <img
                      src={diagramUrls.software_scorecard}
                      alt="Grafik perbandingan skor performa SofNest Studio dibanding Adobe Illustrator, CorelDRAW, dan Photoshop"
                      className="w-full h-auto block"
                    />
                    <figcaption className="px-4 py-2 text-[11px] text-slate-400 bg-[#14161A] border-t border-[#2D3036]">
                      Grafik Perbandingan Efisiensi Kerja Harian Bengkel Sablon DTF (Skala 0–100).
                    </figcaption>
                  </figure>
                )}

                {/* Comparison Matrix Table */}
                <div className="rounded-lg border border-[#34373D] overflow-hidden bg-[#1D1F24]">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-[#121418] border-b border-[#34373D] text-slate-200">
                          <th className="p-3 font-semibold w-44">Aspek Produksi</th>
                          <th className="p-3 font-semibold text-sky-300 bg-sky-950/30">
                            SofNest Studio
                          </th>
                          <th className="p-3 font-semibold">Adobe Illustrator</th>
                          <th className="p-3 font-semibold">CorelDRAW</th>
                          <th className="p-3 font-semibold">Photoshop / RIP</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2B2E35]">
                        {SOFTWARE_COMPARISON_ROWS.map((row) => (
                          <tr key={row.aspect} className="align-top hover:bg-[#23262C]">
                            <td className="p-3 font-semibold text-slate-100">{row.aspect}</td>
                            <td className="p-3 text-sky-100 bg-sky-950/20 font-medium">
                              <span className="inline-flex items-start gap-1.5">
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                                <span>{row.sofnest}</span>
                              </span>
                            </td>
                            <td className="p-3 text-slate-300">{row.illustrator}</td>
                            <td className="p-3 text-slate-300">{row.coreldraw}</td>
                            <td className="p-3 text-slate-400">
                              <div>
                                <strong className="text-slate-300">PS:</strong> {row.photoshop}
                              </div>
                              <div className="mt-1">
                                <strong className="text-slate-300">RIP:</strong> {row.ripOnly}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Shortcuts Quick Reference */}
                <div className="rounded-lg border border-[#34373D] bg-[#1D1F24] p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
                    <Keyboard className="w-4 h-4 text-sky-400" />
                    <span>Shortcut Keyboard Utama Operator</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {MANUAL_SHORTCUTS.map((sc) => (
                      <div
                        key={sc.keys}
                        className="rounded border border-[#34373D] bg-[#15171B] p-2.5 space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono-num text-[11px] font-bold text-sky-300 bg-sky-500/10 border border-sky-500/30 px-1.5 py-0.5 rounded">
                            {sc.keys}
                          </span>
                          <span className="text-[11px] font-semibold text-slate-100 truncate">
                            {sc.action}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-snug">{sc.benefit}</p>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              activeChapter && (
                <>
                  <div className="space-y-2">
                    <span className="inline-block px-2 py-0.5 rounded bg-sky-500/15 border border-sky-500/40 text-[10px] font-mono-num font-semibold text-sky-300">
                      {activeChapter.numberLabel}
                    </span>
                    <h3 className="font-display text-lg font-semibold text-slate-100">
                      {activeChapter.title}
                    </h3>
                    <p className="text-xs text-sky-300/90 font-medium">{activeChapter.subtitle}</p>
                    <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed pt-1">
                      {activeChapter.intro}
                    </p>
                  </div>

                  {diagramUrls[activeChapter.diagramId] && (
                    <figure className="rounded-lg overflow-hidden border border-[#34373D] bg-[#0F172A]">
                      <img
                        src={diagramUrls[activeChapter.diagramId]}
                        alt={activeChapter.diagramCaption}
                        className="w-full h-auto block"
                      />
                      <figcaption className="px-4 py-2 text-[11px] text-slate-400 bg-[#14161A] border-t border-[#2D3036]">
                        {activeChapter.diagramCaption}
                      </figcaption>
                    </figure>
                  )}

                  <div className="space-y-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                      Langkah Kerja Standar (SOP)
                    </h4>
                    <div className="space-y-2.5">
                      {activeChapter.steps.map((st, idx) => (
                        <div
                          key={st.stepTitle}
                          className="rounded-lg border border-[#34373D] bg-[#1E2126] p-3.5 flex items-start gap-3"
                        >
                          <span className="w-6 h-6 rounded-full bg-sky-600 text-white text-xs font-bold flex items-center justify-center shrink-0 mt-0.5">
                            {idx + 1}
                          </span>
                          <div className="space-y-1">
                            <div className="text-xs sm:text-[13px] font-semibold text-slate-100">
                              {st.stepTitle}
                            </div>
                            <p className="text-xs text-slate-300 leading-relaxed">{st.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Callout */}
                  <div
                    className={`rounded-lg border p-4 flex items-start gap-3 ${
                      activeChapter.callout.tone === 'warning'
                        ? 'bg-amber-950/25 border-amber-500/40 text-amber-100'
                        : activeChapter.callout.tone === 'advantage'
                          ? 'bg-emerald-950/25 border-emerald-500/40 text-emerald-100'
                          : 'bg-sky-950/25 border-sky-500/40 text-sky-100'
                    }`}
                  >
                    {activeChapter.callout.tone === 'warning' ? (
                      <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    ) : activeChapter.callout.tone === 'advantage' ? (
                      <Award className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Lightbulb className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-1">
                      <div className="text-xs font-semibold">{activeChapter.callout.title}</div>
                      <p className="text-xs opacity-90 leading-relaxed">
                        {activeChapter.callout.body}
                      </p>
                    </div>
                  </div>
                </>
              )
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#1A1B1E] border-t border-[#34373D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <span className="text-[11px] text-slate-400">
            Dokumen PDF berisi 13 halaman A4 bergambar (termasuk peta tombol), siap cetak atau dibagikan ke tim operator.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-medium rounded border border-[#34373D] text-slate-300 hover:text-white hover:bg-[#2A2D32]"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-50 transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isGeneratingPdf ? 'Menyusun Buku Panduan...' : 'Unduh Buku Panduan PDF'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
