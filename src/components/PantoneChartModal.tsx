import React, { useMemo, useState } from 'react';
import {
  X,
  Palette,
  Search,
  Download,
  PlusSquare,
  Check,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import type { DesignAsset } from '../types/dtf';
import { makeThumbUrl } from '../utils/canvasTrimmer';
import {
  DTF_PEKAT_STABILO_SWATCHES,
  PANTONE_CHART_PRESETS,
  PANTONE_FAMILIES,
  PANTONE_SOLID_COATED_SWATCHES,
  computePantoneChartLayout,
  filterPantoneSwatches,
  formatCmykLabel,
  getAllChartCatalogSwatches,
  hexToRgbTuple,
  renderPantoneChartToCanvas,
  type PantoneBackgroundStyle,
  type PantoneChartPresetId,
  type PantoneFamilyId,
  type PantoneSwatch,
} from '../utils/pantoneLibrary';

interface PantoneChartModalProps {
  isOpen: boolean;
  onClose: () => void;
  onAddChartToCanvas: (asset: DesignAsset) => void;
}

type PantoneScopeMode = 'preset' | 'filtered' | 'selected';

export const PantoneChartModal: React.FC<PantoneChartModalProps> = ({
  isOpen,
  onClose,
  onAddChartToCanvas,
}) => {
  const [presetId, setPresetId] = useState<PantoneChartPresetId>('pekat_stabilo_45');
  const [customWidthCm, setCustomWidthCm] = useState<number>(
    PANTONE_CHART_PRESETS.pekat_stabilo_45.widthCm
  );
  const [backgroundStyle, setBackgroundStyle] = useState<PantoneBackgroundStyle>('card_badges');
  const [scopeMode, setScopeMode] = useState<PantoneScopeMode>('preset');
  const [familyFilter, setFamilyFilter] = useState<PantoneFamilyId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);

  const preset = PANTONE_CHART_PRESETS[presetId];
  const allCatalogSwatches = useMemo(() => getAllChartCatalogSwatches(true), []);
  const popularCount = useMemo(
    () => PANTONE_SOLID_COATED_SWATCHES.filter((sw) => sw.popular).length,
    []
  );

  const visibleGridSwatches = useMemo(
    () =>
      filterPantoneSwatches({
        query: searchQuery,
        family: familyFilter,
      }),
    [searchQuery, familyFilter]
  );

  const chartSwatches = useMemo<PantoneSwatch[]>(() => {
    if (scopeMode === 'selected' && selectedCodes.length > 0) {
      const codeSet = new Set(selectedCodes);
      return allCatalogSwatches.filter((sw) => codeSet.has(sw.code));
    }
    if (scopeMode === 'filtered') {
      return visibleGridSwatches.length > 0 ? visibleGridSwatches : allCatalogSwatches;
    }
    if (preset.dtfTestOnly) {
      return DTF_PEKAT_STABILO_SWATCHES;
    }
    if (preset.includeDtfTest) {
      return allCatalogSwatches;
    }
    return preset.popularOnly
      ? PANTONE_SOLID_COATED_SWATCHES.filter((sw) => sw.popular)
      : PANTONE_SOLID_COATED_SWATCHES;
  }, [
    scopeMode,
    selectedCodes,
    allCatalogSwatches,
    visibleGridSwatches,
    preset.dtfTestOnly,
    preset.includeDtfTest,
    preset.popularOnly,
  ]);

  const layoutPreview = useMemo(() => {
    const safeWidthCm = Math.max(8, Math.min(55, Number(customWidthCm) || preset.widthCm));
    const effectiveCols =
      scopeMode === 'selected' && chartSwatches.length > 0
        ? Math.min(preset.maxCols, Math.max(4, chartSwatches.length))
        : scopeMode === 'filtered' && chartSwatches.length > 100 && safeWidthCm >= 40
          ? Math.max(preset.maxCols, 16)
          : preset.maxCols;

    return computePantoneChartLayout({
      swatchCount: chartSwatches.length,
      widthCm: safeWidthCm,
      maxCols: effectiveCols,
      dpi: 300,
    });
  }, [chartSwatches.length, customWidthCm, preset.maxCols, preset.widthCm, scopeMode]);

  if (!isOpen) return null;

  const handleSelectPreset = (nextId: PantoneChartPresetId) => {
    setPresetId(nextId);
    setCustomWidthCm(PANTONE_CHART_PRESETS[nextId].widthCm);
  };

  const toggleSelectCode = (code: string) => {
    setSelectedCodes((prev) =>
      prev.includes(code) ? prev.filter((c) => c !== code) : [...prev, code]
    );
  };

  const buildRenderedChart = () => {
    const familyLabel =
      scopeMode === 'filtered' && familyFilter !== 'all'
        ? PANTONE_FAMILIES.find((f) => f.id === familyFilter)?.label
        : scopeMode === 'selected'
          ? 'Pilihan Kustom'
          : preset.dtfTestOnly
            ? 'Uji CMYK Pekat & Stabilo Nyala'
            : preset.includeDtfTest
              ? '374 Pantone® + 24 CMYK Pekat & Stabilo'
              : undefined;

    return renderPantoneChartToCanvas({
      swatches: chartSwatches,
      widthCm: layoutPreview.widthCm,
      maxCols: layoutPreview.cols,
      dpi: 300,
      backgroundStyle,
      titleSuffix: familyLabel,
    });
  };

  const handleInsertToCanvas = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    try {
      await new Promise((r) => setTimeout(r, 10));
      const { canvas, layout } = buildRenderedChart();
      const scopeTag =
        scopeMode === 'selected'
          ? `Pilihan_${chartSwatches.length}`
          : scopeMode === 'filtered' && familyFilter !== 'all'
            ? familyFilter.toUpperCase()
            : presetId === 'pekat_stabilo_45'
              ? `Pekat_Stabilo_${layout.widthCm}cm`
              : presetId === 'roll_45_full'
                ? `Lengkap_${layout.widthCm}cm_${chartSwatches.length}Warna`
                : presetId === 'compact_a4'
                  ? `A4_${chartSwatches.length}Warna`
                  : presetId === 'jumbo_roll'
                    ? `Roll53_${chartSwatches.length}Warna`
                    : `A3_${chartSwatches.length}Warna`;

      const asset: DesignAsset = {
        id: `pantone_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        name: `Pantone_Chart_${scopeTag}.png`,
        sourceFormat: 'png',
        pixelWidth: canvas.width,
        pixelHeight: canvas.height,
        sourceDpi: 300,
        widthCm: layout.widthCm,
        heightCm: layout.heightCm,
        lockAspect: true,
        quantity: 1,
        canvas,
        previewUrl: makeThumbUrl(canvas),
        hasTransparency: backgroundStyle !== 'white_sheet',
      };
      onAddChartToCanvas(asset);
      onClose();
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownloadPng = async () => {
    if (isGenerating) return;
    setIsGenerating(true);
    try {
      await new Promise((r) => setTimeout(r, 10));
      const { canvas, layout } = buildRenderedChart();
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Gagal merender PNG chart.'))),
          'image/png'
        )
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download =
        presetId === 'pekat_stabilo_45' && scopeMode === 'preset'
          ? `Chart_DTF_CMYK_Pekat_Stabilo_${layout.widthCm}x${layout.heightCm}cm_300DPI.png`
          : `Pantone_Solid_Coated_DTF_${chartSwatches.length}Warna_${layout.widthCm}cm_300DPI.png`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 10000);
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buat Chart Warna Pantone Siap Print"
        className="w-full max-w-6xl max-h-[92vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Palette className="w-4 h-4 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-slate-100 truncate">
                Generator Chart Warna Pantone® Solid Coated (Siap Print DTF)
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                Buat katalog sampel warna fisik 300 DPI (kode PMS + CMYK + Hex + RGB) untuk test cetak ke film &amp; kaos
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Generator Pantone"
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#31343B]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left Configuration Column */}
          <div className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-[#34373D] p-4 overflow-y-auto space-y-4 bg-[#1D1F23]">
            <div>
              <label
                htmlFor="pantone-preset-select"
                className="block text-xs font-medium text-slate-200 mb-1.5"
              >
                Ukuran &amp; Paket Chart
              </label>
              <select
                id="pantone-preset-select"
                value={presetId}
                onChange={(e) => handleSelectPreset(e.target.value as PantoneChartPresetId)}
                className="w-full font-mono-num text-xs bg-[#15171A] border border-[#34373D] rounded px-2.5 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                {Object.values(PANTONE_CHART_PRESETS).map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-slate-400 mt-1.5 leading-relaxed">
                {preset.description}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="pantone-width-input"
                  className="text-xs font-medium text-slate-200"
                >
                  Lebar Maksimal Gambar (cm)
                </label>
                <button
                  type="button"
                  onClick={() => setCustomWidthCm(45)}
                  className={`px-2 py-0.5 text-[10px] font-mono-num rounded border transition-colors ${
                    customWidthCm === 45
                      ? 'bg-sky-600/25 border-sky-500 text-sky-200'
                      : 'bg-[#15171A] border-[#34373D] text-slate-300 hover:border-slate-500'
                  }`}
                >
                  Maks 45 cm
                </button>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="pantone-width-input"
                  type="number"
                  min={8}
                  max={55}
                  step={1}
                  value={customWidthCm}
                  onChange={(e) => setCustomWidthCm(Number(e.target.value))}
                  className="w-24 font-mono-num text-xs bg-[#15171A] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <span className="text-[11px] text-slate-400">
                  Panjang otomatis ({layoutPreview.heightCm} cm)
                </span>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-200 mb-1.5">
                Cakupan Warna yang Dicetak
              </span>
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="radio"
                    name="pantone-scope"
                    checked={scopeMode === 'preset'}
                    onChange={() => setScopeMode('preset')}
                    className="accent-sky-500"
                  />
                  <span>
                    Sesuai Paket (
                    {preset.dtfTestOnly
                      ? `${DTF_PEKAT_STABILO_SWATCHES.length} CMYK Pekat & Stabilo`
                      : preset.includeDtfTest
                        ? `${allCatalogSwatches.length} Lengkap + Pekat`
                        : preset.popularOnly
                          ? `${popularCount} Populer`
                          : `${PANTONE_SOLID_COATED_SWATCHES.length} Lengkap`}
                    )
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="radio"
                    name="pantone-scope"
                    checked={scopeMode === 'filtered'}
                    onChange={() => setScopeMode('filtered')}
                    className="accent-sky-500"
                  />
                  <span>
                    Sesuai Filter / Pencarian Aktif ({visibleGridSwatches.length} warna)
                  </span>
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="radio"
                    name="pantone-scope"
                    checked={scopeMode === 'selected'}
                    onChange={() => setScopeMode('selected')}
                    className="accent-sky-500"
                  />
                  <span>
                    Warna Pilihan Saya ({selectedCodes.length} dipilih di kanan)
                  </span>
                </label>
              </div>
              {selectedCodes.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSelectedCodes([]);
                    if (scopeMode === 'selected') setScopeMode('preset');
                  }}
                  className="mt-2 inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-slate-200"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset {selectedCodes.length} pilihan kustom</span>
                </button>
              )}
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-200 mb-1.5">
                Gaya Latar Kartu (Spot White)
              </span>
              <div className="grid grid-cols-1 gap-1.5">
                {(
                  [
                    {
                      id: 'card_badges',
                      title: 'Kartu Putih Per Warna (Rekomendasi)',
                      desc: 'Teks kode tetap tajam terbaca di kaos hitam maupun putih, hemat tinta putih di sela kotak.',
                    },
                    {
                      id: 'white_sheet',
                      title: 'Lembaran Putih Penuh (Poster Katalog)',
                      desc: 'Satu halaman putih penuh seperti buku Pantone.',
                    },
                    {
                      id: 'swatches_only',
                      title: 'Kotak Warna + Label Minimal',
                      desc: 'Latar luar transparan penuh untuk hemat tinta maksimal.',
                    },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setBackgroundStyle(opt.id)}
                    className={`text-left p-2 rounded border transition-colors ${
                      backgroundStyle === opt.id
                        ? 'border-sky-500 bg-sky-500/10 text-slate-100'
                        : 'border-[#34373D] bg-[#17191C] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    <div className="text-[11px] font-medium">{opt.title}</div>
                    <div className="text-[10px] text-slate-400 mt-0.5 leading-snug">
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Output Physical Spec Summary */}
            <div className="rounded-md bg-[#15171A] border border-[#34373D] p-3 space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Jumlah Kotak Warna</span>
                <span className="font-mono-num font-semibold text-sky-300">
                  {chartSwatches.length} warna ({layoutPreview.cols}×{layoutPreview.rows})
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Ukuran Fisik Cetak</span>
                <span className="font-mono-num text-slate-100">
                  {layoutPreview.widthCm} × {layoutPreview.heightCm} cm
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">Resolusi Render</span>
                <span className="font-mono-num text-slate-300">
                  {layoutPreview.pixelWidth} × {layoutPreview.pixelHeight} px · 300 DPI
                </span>
              </div>
              <p className="text-[10px] text-amber-300/90 pt-1 border-t border-[#2A2D33] leading-relaxed">
                Tip Produksi: Export chart ini dengan format &amp; profil warna yang sama seperti orderan (mis. TIFF RGB + Spot_white · Netral) lalu press ke kaos agar jadi acuan warna akurat.
              </p>
            </div>
          </div>

          {/* Right Swatch Browser & Multi-Select Grid */}
          <div className="lg:col-span-8 flex flex-col min-h-0 bg-[#181A1E]">
            <div className="p-3.5 border-b border-[#34373D] space-y-2.5 shrink-0">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari kode Pantone, Hex, atau CMYK (mis. 186 C, Cool Gray, #C8102E, C0 M92)..."
                    aria-label="Cari kode warna Pantone"
                    className="w-full pl-8 pr-3 py-1.5 text-xs bg-[#111316] border border-[#34373D] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <span className="font-mono-num text-[11px] text-slate-400 whitespace-nowrap">
                  {visibleGridSwatches.length} warna
                </span>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {PANTONE_FAMILIES.map((fam) => (
                  <button
                    key={fam.id}
                    type="button"
                    onClick={() => setFamilyFilter(fam.id)}
                    className={`px-2 py-1 text-[11px] rounded border transition-colors whitespace-nowrap ${
                      familyFilter === fam.id
                        ? 'bg-sky-600/20 border-sky-500/60 text-sky-200 font-medium'
                        : 'bg-[#22252A] border-[#34373D] text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {fam.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5">
              {visibleGridSwatches.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-400">
                  Tidak ada kode Pantone yang cocok dengan pencarian &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
                  {visibleGridSwatches.map((sw) => {
                    const isPicked = selectedCodes.includes(sw.code);
                    const [r, g, b] = hexToRgbTuple(sw.hex);
                    const cmykLabel = formatCmykLabel(sw.hex, sw.cmykOverride);
                    return (
                      <button
                        key={sw.code}
                        type="button"
                        onClick={() => {
                          toggleSelectCode(sw.code);
                        }}
                        title={`Klik untuk pilih/batal pilih ${sw.code} · ${cmykLabel} · ${sw.hex} · RGB ${r},${g},${b}`}
                        className={`group text-left rounded-md overflow-hidden border transition-all bg-white ${
                          isPicked
                            ? 'ring-2 ring-sky-400 border-sky-500 shadow-lg'
                            : 'border-[#34373D] hover:border-sky-400/70'
                        }`}
                      >
                        <div
                          className="h-14 w-full relative"
                          style={{ backgroundColor: sw.hex }}
                        >
                          {isPicked && (
                            <span className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-sky-500 text-white flex items-center justify-center shadow">
                              <Check className="w-3 h-3" />
                            </span>
                          )}
                        </div>
                        <div className="p-2 bg-white space-y-0.5">
                          <div className="text-[11px] font-bold text-slate-900 truncate leading-tight">
                            {sw.code}
                          </div>
                          <div className="font-mono-num text-[9.5px] font-semibold text-slate-800 truncate leading-tight">
                            {cmykLabel}
                          </div>
                          <div className="font-mono-num text-[8.5px] text-slate-500 truncate leading-tight">
                            {sw.hex} · {r},{g},{b}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-4 py-2 border-t border-[#34373D] bg-[#141619] flex items-center justify-between gap-2 text-[11px] text-slate-400 shrink-0">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                <span>
                  Klik warna di atas untuk memilih sampel khusus, atau cetak langsung satu chart penuh.
                </span>
              </span>
              {selectedCodes.length > 0 && scopeMode !== 'selected' && (
                <button
                  type="button"
                  onClick={() => setScopeMode('selected')}
                  className="text-sky-300 hover:text-sky-200 underline whitespace-nowrap"
                >
                  Cetak {selectedCodes.length} warna terpilih saja
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 bg-[#1D1F23] border-t border-[#34373D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-slate-300">
            Siap cetak <strong className="text-slate-100">{chartSwatches.length} warna</strong> ({layoutPreview.widthCm} × {layoutPreview.heightCm} cm @ 300 DPI)
          </div>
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
              disabled={isGenerating || (scopeMode === 'selected' && selectedCodes.length === 0)}
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded border border-[#34373D] bg-[#26292F] text-slate-100 hover:bg-[#31353D] disabled:opacity-40"
            >
              <Download className="w-3.5 h-3.5 text-emerald-400" />
              <span>Unduh PNG 300 DPI</span>
            </button>
            <button
              type="button"
              disabled={isGenerating || (scopeMode === 'selected' && selectedCodes.length === 0)}
              onClick={handleInsertToCanvas}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 transition-colors"
            >
              <PlusSquare className="w-3.5 h-3.5" />
              <span>{isGenerating ? 'Merender Chart...' : 'Masukkan ke Kanvas Nesting'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
