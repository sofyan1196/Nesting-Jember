import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Scissors,
  CheckSquare,
  Square,
  Plus,
  Minus,
  FileCode2,
  Info,
  Crop,
} from 'lucide-react';
import type { ImportCandidate, ImportSession } from '../types/dtf';
import {
  generateIllustratorPasteboardJsx,
  makeThumbUrl,
  splitCanvasIntoIslands,
} from '../utils/canvasTrimmer';

interface ImportPickerModalProps {
  session: ImportSession | null;
  onConfirm: (selectedCandidates: ImportCandidate[]) => void;
  onCancel: () => void;
}

export const ImportPickerModal: React.FC<ImportPickerModalProps> = ({
  session,
  onConfirm,
  onCancel,
}) => {
  const [candidates, setCandidates] = useState<ImportCandidate[]>([]);
  const [globalAutoTrim, setGlobalAutoTrim] = useState<boolean>(true);
  const [mergeGapMm, setMergeGapMm] = useState<number>(4);
  const [psdFilter, setPsdFilter] = useState<'all' | 'groups' | 'composite'>('all');
  const [splitNotice, setSplitNotice] = useState<string | null>(null);

  useEffect(() => {
    if (session) {
      setCandidates(session.candidates);
      setGlobalAutoTrim(true);
      setPsdFilter('all');
      setSplitNotice(null);
    } else {
      setCandidates([]);
    }
  }, [session]);

  const visibleCandidates = useMemo(() => {
    if (!session || session.sourceFormat !== 'psd' || psdFilter === 'all') {
      return candidates;
    }
    if (psdFilter === 'composite') {
      return candidates.filter((c) => c.kind === 'psd_composite');
    }
    return candidates.filter((c) => c.kind !== 'psd_composite');
  }, [candidates, session, psdFilter]);

  if (!session) return null;

  const selectedCandidates = candidates.filter((c) => c.selected && !c.isEmpty);
  const totalPcs = selectedCandidates.reduce((s, c) => s + Math.max(1, c.quantity), 0);

  const toggleAll = (select: boolean) => {
    const visibleIds = new Set(visibleCandidates.map((v) => v.id));
    setCandidates((prev) =>
      prev.map((c) =>
        visibleIds.has(c.id) && !c.isEmpty ? { ...c, selected: select } : c
      )
    );
  };

  const handleGlobalTrimToggle = (nextTrim: boolean) => {
    setGlobalAutoTrim(nextTrim);
    setCandidates((prev) => prev.map((c) => ({ ...c, autoTrim: nextTrim })));
  };

  const updateCandidate = (id: string, patch: Partial<ImportCandidate>) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleSplitCandidate = (target: ImportCandidate) => {
    const sourceCanvas = target.autoTrim ? target.trimmedCanvas : target.rawCanvas;
    const sourceW = target.autoTrim ? target.trimmedWidthCm : target.rawWidthCm;
    const sourceH = target.autoTrim ? target.trimmedHeightCm : target.rawHeightCm;

    const islands = splitCanvasIntoIslands(sourceCanvas, sourceW, sourceH, mergeGapMm);
    if (islands.length <= 1) {
      setSplitNotice(
        `"${target.label}" hanya memiliki 1 kelompok desain yang menyatu (jarak gabung ${mergeGapMm} mm).`
      );
      return;
    }

    const newItems: ImportCandidate[] = islands.map((isl, idx) => {
      const thumb = makeThumbUrl(isl.canvas);
      return {
        id: `${target.id}_split_${idx}_${Date.now().toString(36)}`,
        label: `${target.label} · Objek ${idx + 1}`,
        kind: 'split_object',
        sourceFormat: target.sourceFormat,
        sourceDpi: target.sourceDpi,
        rawCanvas: isl.canvas,
        rawWidthCm: isl.widthCm,
        rawHeightCm: isl.heightCm,
        rawPreviewUrl: thumb,
        trimmedCanvas: isl.canvas,
        trimmedWidthCm: isl.widthCm,
        trimmedHeightCm: isl.heightCm,
        trimmedPreviewUrl: thumb,
        hasEmptyPadding: false,
        isEmpty: false,
        autoTrim: true,
        selected: true,
        quantity: target.quantity,
      };
    });

    setCandidates((prev) => {
      const idx = prev.findIndex((c) => c.id === target.id);
      if (idx === -1) return prev;
      const next = [...prev];
      next.splice(idx, 1, ...newItems);
      return next;
    });
    setSplitNotice(
      `"${target.label}" berhasil dipecah menjadi ${newItems.length} desain terpisah.`
    );
  };

  const handleDownloadJsxScript = () => {
    const scriptText = generateIllustratorPasteboardJsx();
    const blob = new Blob([scriptText], { type: 'text/javascript;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'NestPrint_Siapkan_Pasteboard_Ke_Artboard.jsx';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-5xl max-h-[90vh] bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-slate-100 truncate">
              Pilih Desain dari {session.fileName}
            </h2>
            <p className="font-mono-num text-[11px] text-slate-400 mt-0.5 flex flex-wrap items-center gap-2">
              <span>
                Format {session.sourceFormat.toUpperCase()} · {candidates.length} item terdeteksi
              </span>
              {session.cmykBlackNormalized && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10px]">
                  CMYK → Hitam Pekat #000000
                </span>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#31343B]"
            aria-label="Tutup pop-up pemilih desain"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Filter & Batch Controls Toolbar */}
        <div className="px-5 py-2.5 bg-[#1D1F23] border-b border-[#34373D] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => toggleAll(true)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[#34373D] bg-[#26292F] text-slate-200 hover:bg-[#31353D] whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5 text-sky-400" />
              <span>Pilih Semua</span>
            </button>
            <button
              type="button"
              onClick={() => toggleAll(false)}
              className="flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded border border-[#34373D] bg-[#26292F] text-slate-300 hover:bg-[#31353D] whitespace-nowrap"
            >
              <Square className="w-3.5 h-3.5" />
              <span>Kosongkan</span>
            </button>

            {session.sourceFormat === 'psd' && (
              <div className="flex items-center bg-[#15171A] border border-[#34373D] rounded p-0.5 ml-1">
                {(
                  [
                    { id: 'all', label: 'Semua' },
                    { id: 'groups', label: 'Per Grup/Layer' },
                    { id: 'composite', label: 'Gabungan Utuh' },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPsdFilter(tab.id)}
                    className={`px-2 py-0.5 text-[11px] rounded transition-colors whitespace-nowrap ${
                      psdFilter === tab.id
                        ? 'bg-[#2B2F37] text-sky-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer whitespace-nowrap">
              <input
                type="checkbox"
                checked={globalAutoTrim}
                onChange={(e) => handleGlobalTrimToggle(e.target.checked)}
                className="accent-sky-500 w-3.5 h-3.5"
              />
              <Crop className="w-3.5 h-3.5 text-sky-400" />
              <span>Auto-Trim Transparan</span>
            </label>

            <label className="flex items-center gap-1.5 text-xs text-slate-300 whitespace-nowrap">
              <span>Jarak Pecah Objek:</span>
              <select
                value={mergeGapMm}
                onChange={(e) => setMergeGapMm(parseInt(e.target.value, 10))}
                className="font-mono-num text-xs bg-[#15171A] border border-[#34373D] rounded px-2 py-1 text-slate-100 focus:outline-none focus:border-sky-500"
              >
                <option value={2}>2 mm</option>
                <option value={4}>4 mm</option>
                <option value={8}>8 mm</option>
                <option value={15}>15 mm</option>
              </select>
            </label>
          </div>
        </div>

        {splitNotice && (
          <div className="px-5 py-2 bg-sky-950/50 border-b border-sky-800/50 text-xs text-sky-200 shrink-0">
            {splitNotice}
          </div>
        )}

        {/* Candidate Grid */}
        <div className="flex-1 overflow-y-auto p-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {visibleCandidates.map((cand) => {
              const displayW = cand.autoTrim ? cand.trimmedWidthCm : cand.rawWidthCm;
              const displayH = cand.autoTrim ? cand.trimmedHeightCm : cand.rawHeightCm;
              const previewSrc = cand.autoTrim ? cand.trimmedPreviewUrl : cand.rawPreviewUrl;

              return (
                <div
                  key={cand.id}
                  onClick={() =>
                    !cand.isEmpty && updateCandidate(cand.id, { selected: !cand.selected })
                  }
                  className={`rounded-md border p-3 transition-colors cursor-pointer flex flex-col ${
                    cand.isEmpty
                      ? 'border-[#2E3137] bg-[#191A1E] opacity-55 cursor-not-allowed'
                      : cand.selected
                        ? 'border-sky-500 bg-[#1B222C]'
                        : 'border-[#34373D] bg-[#1A1B1E] hover:border-slate-500'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <label
                      className="flex items-center gap-2 min-w-0 cursor-pointer"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <input
                        type="checkbox"
                        disabled={cand.isEmpty}
                        checked={cand.selected}
                        onChange={(e) =>
                          updateCandidate(cand.id, { selected: e.target.checked })
                        }
                        className="accent-sky-500 w-3.5 h-3.5 shrink-0"
                      />
                      <span
                        className="text-xs font-medium text-slate-100 truncate"
                        title={cand.label}
                      >
                        {cand.label}
                      </span>
                    </label>

                    {!cand.isEmpty && cand.kind !== 'split_object' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSplitCandidate(cand);
                        }}
                        title="Pecah beberapa logo terpisah di kanvas ini"
                        className="flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded border border-[#34373D] bg-[#25282F] text-slate-300 hover:text-sky-300 hover:border-sky-500/40 shrink-0 whitespace-nowrap"
                      >
                        <Scissors className="w-3 h-3" />
                        <span>Pecah Objek</span>
                      </button>
                    )}
                  </div>

                  {/* Thumbnail Preview */}
                  <div className="h-32 rounded checkerboard-sm border border-[#34373D] flex items-center justify-center p-2 overflow-hidden">
                    {cand.isEmpty ? (
                      <span className="text-[11px] text-slate-500">Artboard Kosong</span>
                    ) : (
                      <img
                        src={previewSrc}
                        alt={cand.label}
                        className="max-w-full max-h-full object-contain"
                      />
                    )}
                  </div>

                  {/* Physical Dimensions & Controls */}
                  <div className="mt-2.5 flex items-center justify-between gap-2">
                    <div className="font-mono-num text-[11px] text-slate-300">
                      <span>
                        {displayW} × {displayH} cm
                      </span>
                      {cand.hasEmptyPadding && cand.autoTrim && (
                        <span className="text-sky-400 ml-1.5">· Trimmed</span>
                      )}
                    </div>

                    <div
                      className="flex items-center border border-[#34373D] rounded bg-[#141518]"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        disabled={cand.isEmpty}
                        onClick={() =>
                          updateCandidate(cand.id, {
                            quantity: Math.max(1, cand.quantity - 1),
                          })
                        }
                        className="px-1.5 py-0.5 text-slate-400 hover:text-white disabled:opacity-40"
                        aria-label="Kurangi Qty"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <input
                        type="number"
                        min="1"
                        max="500"
                        disabled={cand.isEmpty}
                        value={cand.quantity}
                        onChange={(e) =>
                          updateCandidate(cand.id, {
                            quantity: Math.max(1, parseInt(e.target.value || '1', 10)),
                          })
                        }
                        className="w-8 text-center font-mono-num text-[11px] bg-transparent text-slate-100 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={cand.isEmpty}
                        onClick={() =>
                          updateCandidate(cand.id, { quantity: cand.quantity + 1 })
                        }
                        className="px-1.5 py-0.5 text-slate-400 hover:text-white disabled:opacity-40"
                        aria-label="Tambah Qty"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Technical Pasteboard Helper Notice for .AI / .PDF */}
        {(session.sourceFormat === 'ai' || session.sourceFormat === 'pdf') && (
          <div className="px-5 py-3 bg-[#1A1C20] border-t border-[#34373D] flex flex-col sm:flex-row sm:items-center justify-between gap-3 shrink-0">
            <div className="flex items-start gap-2.5 text-[11px] text-slate-300 leading-relaxed">
              <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
              <p>
                Jika tim Anda menyimpan objek di <strong>luar area putih Artboard</strong>{' '}
                (area abu-abu Illustrator), Adobe tidak menuliskannya ke stream PDF file{' '}
                <code className="text-sky-300">.ai</code>. Jalankan skrip ini di Illustrator (
                <span className="text-slate-100">File &gt; Scripts &gt; Other Script</span>) untuk
                otomatis membuatkan Artboard pas objek (0 margin) pada semua desain di luar kanvas.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadJsxScript}
              className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-sky-500/40 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20 transition-colors shrink-0 whitespace-nowrap"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span>Unduh Skrip .JSX Illustrator</span>
            </button>
          </div>
        )}

        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-[#1D1F23] border-t border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="font-mono-num text-xs text-slate-300">
            {selectedCandidates.length} desain dipilih · Total {totalPcs} pcs
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-xs font-medium rounded border border-[#34373D] text-slate-300 hover:text-white hover:bg-[#2A2D32]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={selectedCandidates.length === 0}
              onClick={() => onConfirm(selectedCandidates)}
              className="px-4 py-2 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
            >
              Masukkan ke Antrean Nesting
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
