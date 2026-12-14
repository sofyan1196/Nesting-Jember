import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  Check,
  CheckCircle2,
  Download,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  HardDriveDownload,
  Image as ImageIcon,
  Layers,
  Plus,
  Save,
  Search,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import type { DesignAsset } from '../types/dtf';
import {
  buildProjectFilename,
  formatProjectDateLabel,
  getTodayDateKey,
  normalizeDateKey,
  type RestoredProjectState,
  type SavedProjectSummary,
} from '../utils/workspaceStorage';
import {
  isElectronDesktop,
  openDesktopProjectFileByPath,
  scanDesktopProjectFolder,
  type DesktopScannedNestprintItem,
} from '../utils/hotFolderBridge';
import {
  buildAssetArchiveFilename,
  dedupeArchiveFilenames,
  formatCmCompact,
} from '../utils/assetArchive';

interface ProjectManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: SavedProjectSummary[];
  isLoadingList: boolean;
  activeProjectId: string | null;
  activeProjectName: string;
  activeProjectDate: string;
  assetCount: number;
  placedCount: number;
  sheetCount: number;
  usedLengthCm: number;
  rollLabel: string;
  localProjectFolderName: string | null;
  localProjectFolderError: string | null;
  dualSaveToLocalFolder: boolean;
  onPickLocalProjectFolder: (dateSubdir?: string) => Promise<void>;
  onClearLocalProjectFolder: () => Promise<void>;
  onToggleDualSaveLocal: (enabled: boolean) => void;
  askSaveLocationEachSave?: boolean;
  onPromptCarryoverSaveLocation?: (opts: { name: string; projectDate: string }) => void;
  onSaveToLibrary: (opts: {
    name: string;
    projectDate: string;
    overwriteId?: string;
    isNewBranch?: boolean;
  }) => Promise<void>;
  onExportCurrentFile: (opts: { name: string; projectDate: string }) => Promise<void>;
  onLoadProject: (id: string) => Promise<void>;
  onExportSavedProjectFile: (id: string) => Promise<void>;
  onImportProjectFile: (file: File) => Promise<void>;
  onImportDesktopProjectPayload?: (payload: {
    name: string;
    filePath: string;
    content: string;
  }) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onInspectSavedProject: (id: string) => Promise<RestoredProjectState | null>;
  onInspectProjectFile: (file: File) => Promise<RestoredProjectState>;
  onInspectDesktopProjectPayload?: (payload: {
    name: string;
    filePath: string;
    content: string;
  }) => Promise<RestoredProjectState>;
  onDownloadArchivedAssetPng: (
    asset: DesignAsset,
    filenameOverride?: string
  ) => Promise<void>;
  onAddArchivedAssetsToCanvas: (
    assets: DesignAsset[],
    options?: { preserveArchiveQuantity?: boolean; sourceProjectName?: string }
  ) => void;
}

function formatTimeHm(ts: number): string {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

export const ProjectManagerModal: React.FC<ProjectManagerModalProps> = ({
  isOpen,
  onClose,
  projects,
  isLoadingList,
  activeProjectId,
  activeProjectName,
  activeProjectDate,
  assetCount,
  placedCount,
  sheetCount,
  usedLengthCm,
  rollLabel,
  localProjectFolderName,
  localProjectFolderError,
  dualSaveToLocalFolder,
  onPickLocalProjectFolder,
  onClearLocalProjectFolder,
  onToggleDualSaveLocal,
  askSaveLocationEachSave = false,
  onPromptCarryoverSaveLocation,
  onSaveToLibrary,
  onExportCurrentFile,
  onLoadProject,
  onExportSavedProjectFile,
  onImportProjectFile,
  onImportDesktopProjectPayload,
  onDeleteProject,
  onInspectSavedProject,
  onInspectProjectFile,
  onInspectDesktopProjectPayload,
  onDownloadArchivedAssetPng,
  onAddArchivedAssetsToCanvas,
}) => {
  const [nameInput, setNameInput] = useState<string>('');
  const [dateInput, setDateInput] = useState<string>(getTodayDateKey());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('all');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [scannedFolderDir, setScannedFolderDir] = useState<string | null>(null);
  const [scannedFolderItems, setScannedFolderItems] = useState<DesktopScannedNestprintItem[]>([]);
  const [inspectedArchive, setInspectedArchive] = useState<RestoredProjectState | null>(null);
  const [inspectSearchQuery, setInspectSearchQuery] = useState<string>('');
  const [batchDownloadProgress, setBatchDownloadProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);
  const [recentlyAddedIds, setRecentlyAddedIds] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement>(null);
  const inspectFileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) {
      setInspectedArchive(null);
      setInspectSearchQuery('');
      setBatchDownloadProgress(null);
      setRecentlyAddedIds({});
      return;
    }
    const today = getTodayDateKey();
    setDateInput(normalizeDateKey(activeProjectDate || today));
    setNameInput(activeProjectName || `Order DTF ${today}`);
    setErrorMsg(null);
    setConfirmDeleteId(null);
  }, [isOpen, activeProjectName, activeProjectDate]);

  const dateGroupsMeta = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of projects) {
      map.set(p.projectDate, (map.get(p.projectDate) || 0) + 1);
    }
    return Array.from(map.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [projects]);

  const groupedProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = projects.filter((p) => {
      if (dateFilter !== 'all' && p.projectDate !== dateFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.projectDate.toLowerCase().includes(q) ||
        formatProjectDateLabel(p.projectDate).toLowerCase().includes(q)
      );
    });

    const groups = new Map<string, SavedProjectSummary[]>();
    for (const p of filtered) {
      const arr = groups.get(p.projectDate);
      if (arr) arr.push(p);
      else groups.set(p.projectDate, [p]);
    }
    return Array.from(groups.entries()).sort((a, b) => b[0].localeCompare(a[0]));
  }, [projects, searchQuery, dateFilter]);

  const filteredInspectedAssets = useMemo(() => {
    if (!inspectedArchive) return [];
    const q = inspectSearchQuery.trim().toLowerCase();
    if (!q) return inspectedArchive.assets;
    return inspectedArchive.assets.filter((a) => {
      const archiveName = buildAssetArchiveFilename(a.name, a.widthCm, a.heightCm).toLowerCase();
      return a.name.toLowerCase().includes(q) || archiveName.includes(q);
    });
  }, [inspectedArchive, inspectSearchQuery]);

  if (!isOpen) return null;

  const todayKey = getTodayDateKey();
  const hasWorkspaceItems = assetCount > 0;
  const previewFilename = buildProjectFilename(nameInput || 'Order_DTF', dateInput);

  const handleSave = async (asNew: boolean) => {
    if (!hasWorkspaceItems) {
      setErrorMsg('Tambahkan minimal 1 desain di kanvas sebelum menyimpan proyek.');
      return;
    }
    const cleanDate = normalizeDateKey(dateInput);
    const cleanName = nameInput.trim() || `Order DTF ${cleanDate}`;
    if (askSaveLocationEachSave && !activeProjectId && onPromptCarryoverSaveLocation) {
      onPromptCarryoverSaveLocation({ name: cleanName, projectDate: cleanDate });
      return;
    }
    setErrorMsg(null);
    setBusyAction(asNew ? 'save_new' : 'save_update');
    try {
      await onSaveToLibrary({
        name: cleanName,
        projectDate: cleanDate,
        overwriteId: !asNew && activeProjectId ? activeProjectId : undefined,
        isNewBranch: asNew && Boolean(activeProjectId),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCurrent = async () => {
    if (!hasWorkspaceItems) {
      setErrorMsg('Tambahkan minimal 1 desain di kanvas sebelum menyimpan file proyek.');
      return;
    }
    setErrorMsg(null);
    setBusyAction('export_file');
    try {
      await onExportCurrentFile({
        name: nameInput.trim() || `Order DTF ${normalizeDateKey(dateInput)}`,
        projectDate: normalizeDateKey(dateInput),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor file proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenSaved = async (id: string) => {
    setErrorMsg(null);
    setBusyAction(`load_${id}`);
    try {
      await onLoadProject(id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadSavedFile = async (id: string) => {
    setErrorMsg(null);
    setBusyAction(`file_${id}`);
    try {
      await onExportSavedProjectFile(id);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh file proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBusyAction('import_file');
    try {
      await onImportProjectFile(file);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka file .nestprint.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleScanDesktopFolder = async () => {
    setErrorMsg(null);
    setBusyAction('scan_folder');
    try {
      const res = await scanDesktopProjectFolder();
      if (!res.handled || res.canceled || !res.dirPath) return;
      setScannedFolderDir(res.dirPath);
      setScannedFolderItems(res.items || []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Gagal memindai folder file .nestprint.'
      );
    } finally {
      setBusyAction(null);
    }
  };

  const handleOpenScannedFile = async (item: DesktopScannedNestprintItem) => {
    if (!onImportDesktopProjectPayload) return;
    setErrorMsg(null);
    setBusyAction(`scan_open_${item.filePath}`);
    try {
      const payload = await openDesktopProjectFileByPath(item.filePath);
      if (!payload) {
        throw new Error(`File "${item.name}" tidak bisa dibaca dari disk.`);
      }
      await onImportDesktopProjectPayload(payload);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membuka file .nestprint.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDelete = async (id: string) => {
    setErrorMsg(null);
    setBusyAction(`del_${id}`);
    try {
      await onDeleteProject(id);
      setConfirmDeleteId(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menghapus proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectSaved = async (id: string) => {
    setErrorMsg(null);
    setBusyAction(`inspect_${id}`);
    try {
      const restored = await onInspectSavedProject(id);
      if (!restored) {
        throw new Error('Data proyek tidak ditemukan atau sudah terhapus.');
      }
      setInspectedArchive(restored);
      setInspectSearchQuery('');
      setRecentlyAddedIds({});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca isi proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    setBusyAction('inspect_file');
    try {
      const restored = await onInspectProjectFile(file);
      setInspectedArchive(restored);
      setInspectSearchQuery('');
      setRecentlyAddedIds({});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca isi file .nestprint.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleInspectScannedFile = async (item: DesktopScannedNestprintItem) => {
    if (!onInspectDesktopProjectPayload) return;
    setErrorMsg(null);
    setBusyAction(`scan_inspect_${item.filePath}`);
    try {
      const payload = await openDesktopProjectFileByPath(item.filePath);
      if (!payload) {
        throw new Error(`File "${item.name}" tidak bisa dibaca dari disk.`);
      }
      const restored = await onInspectDesktopProjectPayload(payload);
      setInspectedArchive(restored);
      setInspectSearchQuery('');
      setRecentlyAddedIds({});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal membaca isi file .nestprint.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadOneArchiveAsset = async (asset: DesignAsset) => {
    setErrorMsg(null);
    setBusyAction(`dl_asset_${asset.id}`);
    try {
      await onDownloadArchivedAssetPng(asset);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengekspor file PNG.');
    } finally {
      setBusyAction(null);
    }
  };

  const handleDownloadAllArchiveAssets = async (targetAssets: DesignAsset[]) => {
    if (targetAssets.length === 0) return;
    setErrorMsg(null);
    setBusyAction('dl_all_assets');
    const filenames = dedupeArchiveFilenames(
      targetAssets.map((a) => buildAssetArchiveFilename(a.name, a.widthCm, a.heightCm))
    );
    try {
      for (let i = 0; i < targetAssets.length; i++) {
        setBatchDownloadProgress({ current: i + 1, total: targetAssets.length });
        await onDownloadArchivedAssetPng(targetAssets[i], filenames[i]);
        if (i < targetAssets.length - 1) {
          await new Promise((r) => setTimeout(r, 180));
        }
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal mengunduh seluruh file PNG.');
    } finally {
      setBatchDownloadProgress(null);
      setBusyAction(null);
    }
  };

  const markAssetAddedFeedback = (assetIds: string[]) => {
    setRecentlyAddedIds((prev) => {
      const next = { ...prev };
      for (const id of assetIds) next[id] = true;
      return next;
    });
    window.setTimeout(() => {
      setRecentlyAddedIds((prev) => {
        const next = { ...prev };
        for (const id of assetIds) delete next[id];
        return next;
      });
    }, 2200);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="project-manager-title"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#34373D] flex items-start justify-between gap-4 shrink-0">
          {inspectedArchive ? (
            <div className="flex items-start gap-3 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setInspectedArchive(null);
                  setInspectSearchQuery('');
                }}
                disabled={busyAction !== null}
                className="mt-0.5 inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Kembali</span>
              </button>
              <div className="min-w-0">
                <h2
                  id="project-manager-title"
                  className="font-display text-base font-semibold text-slate-100 truncate"
                >
                  Isi Desain: {inspectedArchive.name}
                </h2>
                <p className="text-xs font-mono tabular-nums text-slate-400 mt-0.5 truncate">
                  {inspectedArchive.projectDate} · {inspectedArchive.assets.length} file desain ·{' '}
                  {inspectedArchive.placedItems.length} pcs tersusun
                </p>
              </div>
            </div>
          ) : (
            <div>
              <h2
                id="project-manager-title"
                className="font-display text-base font-semibold text-slate-100"
              >
                Simpan &amp; Buka Proyek Per Tanggal
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Simpan susunan nesting beserta ukuran &amp; pengaturan Spot White per tanggal agar
                tinggal buka kembali atau ambil filenya saat cetak ulang.
              </p>
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#2C2F35] transition-colors shrink-0"
            aria-label="Tutup jendela proyek"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-5 space-y-5">
          {errorMsg && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3.5 py-2.5 rounded-md">
              {errorMsg}
            </div>
          )}

          {inspectedArchive ? (
            <section className="space-y-4">
              {/* Archive Inspector Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={inspectSearchQuery}
                    onChange={(e) => setInspectSearchQuery(e.target.value)}
                    placeholder="Cari file desain di dalam arsip..."
                    className="w-full h-9 pl-8 pr-3 text-xs bg-[#1A1B1E] border border-[#34373D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={filteredInspectedAssets.length === 0 || busyAction !== null}
                    onClick={() => handleDownloadAllArchiveAssets(filteredInspectedAssets)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-emerald-500/40 disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-400" />
                    <span>
                      {batchDownloadProgress
                        ? `Mengunduh ${batchDownloadProgress.current}/${batchDownloadProgress.total}...`
                        : `Unduh Semua PNG (${filteredInspectedAssets.length})`}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={filteredInspectedAssets.length === 0 || busyAction !== null}
                    onClick={() => {
                      onAddArchivedAssetsToCanvas(filteredInspectedAssets, {
                        preserveArchiveQuantity: true,
                        sourceProjectName: inspectedArchive.name,
                      });
                      markAssetAddedFeedback(filteredInspectedAssets.map((a) => a.id));
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Semua ke Kanvas</span>
                  </button>
                </div>
              </div>

              {inspectedArchive.assets.length === 0 ? (
                <div className="py-10 px-4 text-center bg-[#1A1B1E] border border-[#34373D] rounded-lg space-y-2">
                  <p className="text-xs text-slate-300 font-medium">
                    Arsip proyek ini tidak memiliki file desain.
                  </p>
                  <button
                    type="button"
                    onClick={() => setInspectedArchive(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Kembali ke Daftar Proyek</span>
                  </button>
                </div>
              ) : filteredInspectedAssets.length === 0 ? (
                <div className="py-10 px-4 text-center bg-[#1A1B1E] border border-[#34373D] rounded-lg">
                  <p className="text-xs text-slate-300">
                    Tidak ada file desain yang cocok dengan &ldquo;{inspectSearchQuery}&rdquo;.
                  </p>
                </div>
              ) : (
                <div className="bg-[#1A1B1E] border border-[#34373D] rounded-lg divide-y divide-[#2B2E34] overflow-hidden">
                  {filteredInspectedAssets.map((asset) => {
                    const outFilename = buildAssetArchiveFilename(
                      asset.name,
                      asset.widthCm,
                      asset.heightCm
                    );
                    const isAdded = Boolean(recentlyAddedIds[asset.id]);
                    const isDownloadingThis = busyAction === `dl_asset_${asset.id}`;
                    return (
                      <div
                        key={asset.id}
                        className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[#232529]/60 transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-12 h-12 rounded checkerboard-sm border border-[#34373D] shrink-0 overflow-hidden flex items-center justify-center p-0.5">
                            <img
                              src={asset.previewUrl}
                              alt={asset.name}
                              decoding="async"
                              className="max-w-full max-h-full object-contain"
                            />
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <p
                              className="text-xs font-medium text-slate-100 truncate"
                              title={asset.name}
                            >
                              {asset.name}
                            </p>
                            <p
                              className="text-[11px] font-mono text-sky-300/90 truncate"
                              title={outFilename}
                            >
                              {outFilename}
                            </p>
                            <p className="text-[11px] font-mono tabular-nums text-slate-400 truncate">
                              {formatCmCompact(asset.widthCm)} × {formatCmCompact(asset.heightCm)} cm
                              {' · '}
                              {asset.pixelWidth} × {asset.pixelHeight} px
                              {' · '}
                              {asset.sourceDpi} DPI
                              {' · '}
                              Qty arsip {asset.quantity} pcs
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => handleDownloadOneArchiveAsset(asset)}
                            title={`Unduh PNG transparan (${outFilename})`}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:text-emerald-300 hover:border-emerald-500/40 disabled:opacity-40 transition-colors whitespace-nowrap"
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{isDownloadingThis ? 'Menyimpan...' : 'Unduh PNG'}</span>
                          </button>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => {
                              onAddArchivedAssetsToCanvas([asset], {
                                preserveArchiveQuantity: false,
                                sourceProjectName: inspectedArchive.name,
                              });
                              markAssetAddedFeedback([asset.id]);
                            }}
                            title="Tambahkan desain ini ke kanvas aktif tanpa menimpa susunan lain"
                            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md text-white transition-colors whitespace-nowrap disabled:opacity-40 ${
                              isAdded
                                ? 'bg-emerald-600 hover:bg-emerald-500'
                                : 'bg-sky-600 hover:bg-sky-500'
                            }`}
                          >
                            {isAdded ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Ditambahkan</span>
                              </>
                            ) : (
                              <>
                                <Plus className="w-3.5 h-3.5" />
                                <span>+ Ke Kanvas</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          ) : (
            <>

          {/* Save Current Workspace Card */}
          <section className="bg-[#1A1B1E] border border-[#34373D] rounded-lg p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                  Simpan Kanvas Aktif
                </h3>
                <p className="text-[11px] text-slate-400 mt-0.5 font-mono tabular-nums">
                  {hasWorkspaceItems
                    ? `${assetCount} desain · ${placedCount} pcs · ${sheetCount} panel · ${usedLengthCm.toFixed(1)} cm · Roll ${rollLabel}`
                    : 'Kanvas masih kosong — muat desain terlebih dahulu untuk menyimpan.'}
                </p>
              </div>
              {activeProjectId && (
                <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  Proyek Aktif: {activeProjectName}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-7">
                <label
                  htmlFor="project-name-input"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Nama Proyek / Order Pelanggan
                </label>
                <input
                  id="project-name-input"
                  type="text"
                  value={nameInput}
                  onChange={(e) => setNameInput(e.target.value)}
                  placeholder="Misal: Order Kaos Komunitas"
                  className="w-full h-9 px-3 text-xs bg-[#232529] border border-[#34373D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="sm:col-span-5">
                <label
                  htmlFor="project-date-input"
                  className="block text-[11px] font-medium text-slate-400 mb-1"
                >
                  Tanggal Penyimpanan
                </label>
                <div className="relative">
                  <input
                    id="project-date-input"
                    type="date"
                    value={dateInput}
                    onChange={(e) => setDateInput(e.target.value || getTodayDateKey())}
                    className="w-full h-9 px-3 text-xs bg-[#232529] border border-[#34373D] rounded-md text-slate-100 font-mono focus:outline-none focus:border-sky-500"
                  />
                </div>
              </div>
            </div>

            {/* Dual Save: Local Folder + Auto Date Subfolder */}
            <div className="bg-[#232529]/70 border border-[#34373D] rounded-md p-3 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <FolderPlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="text-[11px] font-semibold text-slate-200">
                    Simpan Ganda ke Folder Lokal (Auto-Folder Tanggal)
                  </span>
                  {localProjectFolderName && (
                    <span className="inline-flex items-center gap-1 text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      <CheckCircle2 className="w-2.5 h-2.5" />
                      {localProjectFolderName}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void onPickLocalProjectFolder(normalizeDateKey(dateInput));
                    }}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/50 transition-colors"
                  >
                    <FolderOpen className="w-3 h-3 text-sky-400" />
                    {localProjectFolderName ? 'Ganti Folder' : 'Pilih Folder Lokal'}
                  </button>
                  {localProjectFolderName && (
                    <button
                      type="button"
                      onClick={() => {
                        void onClearLocalProjectFolder();
                      }}
                      disabled={busyAction !== null}
                      title="Putuskan folder lokal"
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] rounded bg-[#1A1B1E] border border-[#34373D] text-slate-400 hover:text-red-300 hover:border-red-500/40 transition-colors"
                    >
                      <Unlink className="w-3 h-3" />
                      Putus
                    </button>
                  )}
                </div>
              </div>

              {localProjectFolderName ? (
                <div className="space-y-1.5">
                  <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={dualSaveToLocalFolder}
                      onChange={(e) => onToggleDualSaveLocal(e.target.checked)}
                      className="rounded border-[#34373D] bg-[#1A1B1E] text-sky-500 focus:ring-0"
                    />
                    <span>
                      Simpan ganda otomatis ke Arsip Aplikasi + Folder Lokal saat Simpan / Ctrl+S
                    </span>
                  </label>
                  <p className="text-[11px] text-slate-400 font-mono truncate">
                    Tujuan lokal:{' '}
                    <span className="text-emerald-300">
                      {localProjectFolderName}/{normalizeDateKey(dateInput)}/{previewFilename}
                    </span>
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Pilih folder induk di komputer Anda. Saat menyimpan atau menekan{' '}
                  <span className="text-slate-200 font-mono">Ctrl+S</span>, aplikasi otomatis
                  menyimpan ke Arsip Aplikasi sekaligus membuat folder tanggal (
                  <span className="font-mono text-slate-300">{normalizeDateKey(dateInput)}</span>) di
                  lokasi lokal tersebut.
                </p>
              )}

              {localProjectFolderError && (
                <div className="bg-amber-500/10 border border-amber-500/30 text-amber-200 text-[11px] px-2.5 py-1.5 rounded">
                  {localProjectFolderError}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <div className="space-y-0.5 min-w-0 max-w-full sm:max-w-[320px]">
                <span className="block text-[11px] text-slate-500 font-mono truncate">
                  File: {previewFilename}
                </span>
                <span className="block text-[10px] text-slate-500">
                  {askSaveLocationEachSave && !activeProjectId ? (
                    'Belum dipilih folder simpan: tombol Simpan / Ctrl+S akan menanyakan lokasi tujuan.'
                  ) : (
                    <>
                      Tip: <span className="font-mono text-slate-400">Ctrl+S</span> langsung update
                      proyek aktif · <span className="font-mono text-slate-400">Ctrl+Shift+S</span>{' '}
                      Simpan Baru.
                    </>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportCurrent}
                  disabled={!hasWorkspaceItems || busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-slate-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  title={
                    isElectronDesktop()
                      ? 'Simpan file .nestprint ke folder tanggal di komputer Anda'
                      : 'Unduh file cadangan .nestprint dengan awalan tanggal'
                  }
                >
                  <HardDriveDownload className="w-3.5 h-3.5 text-sky-400" />
                  {busyAction === 'export_file' ? 'Menyiapkan...' : 'Simpan ke File (.nestprint)'}
                </button>

                {activeProjectId ? (
                  <>
                    <button
                      type="button"
                      onClick={() => handleSave(true)}
                      disabled={!hasWorkspaceItems || busyAction !== null}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      {busyAction === 'save_new' ? 'Menyimpan...' : 'Simpan Baru'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSave(false)}
                      disabled={!hasWorkspaceItems || busyAction !== null}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {busyAction === 'save_update' ? 'Menyimpan...' : 'Update Proyek'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSave(true)}
                    disabled={!hasWorkspaceItems || busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {busyAction === 'save_new' ? 'Menyimpan...' : 'Simpan Proyek'}
                  </button>
                )}
              </div>
            </div>
          </section>

          {/* Archive Browser Section */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                Daftar Proyek Tersimpan ({projects.length})
              </h3>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".nestprint,.json"
                  onChange={handleFilePicked}
                  className="hidden"
                />
                <input
                  ref={inspectFileInputRef}
                  type="file"
                  accept=".nestprint,.json"
                  onChange={handleInspectFilePicked}
                  className="hidden"
                />
                {isElectronDesktop() && (
                  <button
                    type="button"
                    onClick={handleScanDesktopFolder}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/50 transition-colors whitespace-nowrap"
                  >
                    <FolderSearch className="w-3.5 h-3.5 text-emerald-400" />
                    {busyAction === 'scan_folder'
                      ? 'Memindai...'
                      : 'Pratinjau Folder .nestprint'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => inspectFileInputRef.current?.click()}
                  disabled={busyAction !== null}
                  title="Ambil atau unduh file desain tertentu dari file .nestprint tanpa menimpa kanvas aktif"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-emerald-500/50 transition-colors whitespace-nowrap"
                >
                  <Layers className="w-3.5 h-3.5 text-emerald-400" />
                  {busyAction === 'inspect_file' ? 'Membaca isi...' : 'Ambil dari .nestprint'}
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/50 transition-colors whitespace-nowrap"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-sky-400" />
                  {busyAction === 'import_file' ? 'Membuka file...' : 'Buka File .nestprint'}
                </button>
              </div>
            </div>

            {scannedFolderDir && (
              <div className="bg-[#1A1B1E] border border-emerald-500/35 rounded-lg p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span className="block text-[11px] font-semibold text-emerald-300">
                      Pratinjau Thumbnail Folder ({scannedFolderItems.length} file .nestprint)
                    </span>
                    <span className="block text-[10px] font-mono text-slate-400 truncate">
                      {scannedFolderDir}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannedFolderDir(null)}
                    className="px-2 py-1 text-[10px] rounded border border-[#34373D] text-slate-400 hover:text-white"
                  >
                    Tutup
                  </button>
                </div>
                {scannedFolderItems.length === 0 ? (
                  <p className="text-[11px] text-slate-400 py-2">
                    Tidak ada file .nestprint ditemukan di folder ini.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-56 overflow-y-auto pr-1">
                    {scannedFolderItems.map((item) => (
                      <div
                        key={item.filePath}
                        className="flex items-center gap-2.5 p-2 rounded border border-[#2C3036] bg-[#141518]"
                      >
                        <div className="w-12 h-14 rounded border border-[#34373D] bg-[#1B1E24] shrink-0 overflow-hidden flex items-center justify-center">
                          {item.thumbnailDataUrl ? (
                            <img
                              src={item.thumbnailDataUrl}
                              alt={`Thumbnail ${item.projectName || item.name}`}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <ImageIcon className="w-4 h-4 text-slate-500" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="text-[11px] font-medium text-slate-100 truncate">
                            {item.projectName || item.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {item.assetCount ?? 0} desain · {item.placedCount ?? 0} pcs ·{' '}
                            {(item.sizeBytes / 1024).toFixed(0)} KB
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={busyAction !== null}
                              onClick={() => handleOpenScannedFile(item)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 whitespace-nowrap"
                            >
                              Buka
                            </button>
                            {onInspectDesktopProjectPayload && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() => handleInspectScannedFile(item)}
                                className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-[#232529] border border-[#34373D] text-slate-200 hover:border-emerald-500/40 hover:text-emerald-300 disabled:opacity-40 whitespace-nowrap"
                              >
                                <Layers className="w-2.5 h-2.5" />
                                <span>
                                  {busyAction === `scan_inspect_${item.filePath}`
                                    ? 'Memuat...'
                                    : 'Isi File'}
                                </span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Filter & Search Bar */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-7 relative">
                <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama proyek atau tanggal..."
                  className="w-full h-9 pl-8 pr-3 text-xs bg-[#1A1B1E] border border-[#34373D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                />
              </div>
              <div className="sm:col-span-5">
                <select
                  aria-label="Filter tanggal proyek"
                  value={dateFilter}
                  onChange={(e) => setDateFilter(e.target.value)}
                  className="w-full h-9 px-3 text-xs bg-[#1A1B1E] border border-[#34373D] rounded-md text-slate-200 focus:outline-none focus:border-sky-500"
                >
                  <option value="all">Semua Tanggal ({projects.length})</option>
                  {dateGroupsMeta.map(([dt, count]) => (
                    <option key={dt} value={dt}>
                      {dt} — {formatProjectDateLabel(dt)} ({count})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Date-grouped Project List */}
            {isLoadingList ? (
              <div className="py-10 text-center text-xs text-slate-400 bg-[#1A1B1E] border border-[#34373D] rounded-lg">
                Memuat daftar proyek tersimpan...
              </div>
            ) : groupedProjects.length === 0 ? (
              <div className="py-10 px-4 text-center bg-[#1A1B1E] border border-dashed border-[#34373D] rounded-lg">
                <p className="text-xs text-slate-300 font-medium">
                  {projects.length === 0
                    ? 'Belum ada proyek yang disimpan di arsip aplikasi.'
                    : 'Tidak ada proyek yang cocok dengan pencarian atau filter tanggal.'}
                </p>
                <p className="text-[11px] text-slate-500 mt-1">
                  Simpan kanvas di atas atau klik &ldquo;Buka File .nestprint&rdquo; untuk memuat
                  proyek dari folder komputer Anda.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {groupedProjects.map(([dateKey, items]) => (
                  <div
                    key={dateKey}
                    className="bg-[#1A1B1E] border border-[#34373D] rounded-lg overflow-hidden"
                  >
                    <div className="px-3.5 py-2 bg-[#202226] border-b border-[#34373D] flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Calendar className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span className="text-xs font-semibold text-slate-200 truncate">
                          {formatProjectDateLabel(dateKey)}
                        </span>
                        {dateKey === todayKey && (
                          <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                            Hari Ini
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] font-mono text-slate-400">{dateKey}</span>
                        <span className="text-[11px] text-slate-500">· {items.length} proyek</span>
                      </div>
                    </div>

                    <div className="divide-y divide-[#2B2E34]">
                      {items.map((p) => {
                        const isCurrent = p.id === activeProjectId;
                        const isConfirmingDel = confirmDeleteId === p.id;
                        return (
                          <div
                            key={p.id}
                            className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-[#232529]/70 transition-colors"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div
                                className="w-11 h-14 rounded border border-[#34373D] bg-[#14161A] shrink-0 overflow-hidden flex items-center justify-center"
                                title="Pratinjau susunan gang-sheet"
                              >
                                {p.thumbnailDataUrl ? (
                                  <img
                                    src={p.thumbnailDataUrl}
                                    alt={`Pratinjau ${p.name}`}
                                    className="w-full h-full object-contain"
                                  />
                                ) : (
                                  <ImageIcon className="w-4 h-4 text-slate-500" />
                                )}
                              </div>
                              <div className="min-w-0 space-y-0.5">
                                <div className="flex items-center gap-2">
                                  <span className="text-xs font-medium text-slate-100 truncate">
                                    {p.name}
                                  </span>
                                  {isCurrent && (
                                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 border border-sky-500/30 shrink-0">
                                      Dibuka
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span>{formatTimeHm(p.savedAt)}</span>
                                  <span>·</span>
                                  <span>{p.assetCount} desain</span>
                                  <span>·</span>
                                  <span>{p.placedCount} pcs</span>
                                  <span>·</span>
                                  <span>
                                    {p.sheetCount} panel ({p.usedLengthCm} cm)
                                  </span>
                                  <span>·</span>
                                  <span>Roll {p.rollLabel}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleInspectSaved(p.id)}
                                disabled={busyAction !== null}
                                title="Lihat daftar desain di proyek ini untuk diunduh PNG atau diambil ke kanvas"
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-[#232529] border border-[#34373D] text-slate-200 hover:text-emerald-300 hover:border-emerald-500/40 disabled:opacity-40 transition-colors whitespace-nowrap"
                              >
                                <Layers className="w-3.5 h-3.5" />
                                <span>
                                  {busyAction === `inspect_${p.id}` ? 'Memuat...' : 'Isi File'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenSaved(p.id)}
                                disabled={busyAction !== null}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 transition-colors whitespace-nowrap"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                <span>{busyAction === `load_${p.id}` ? 'Membuka...' : 'Buka'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSavedFile(p.id)}
                                disabled={busyAction !== null}
                                title="Simpan ke file .nestprint"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#232529] border border-[#34373D] text-slate-300 hover:text-slate-100 hover:bg-[#2C2F35] disabled:opacity-40 transition-colors whitespace-nowrap"
                              >
                                <Download className="w-3.5 h-3.5" />
                                <span className="hidden md:inline">.nestprint</span>
                              </button>

                              {isConfirmingDel ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleDelete(p.id)}
                                    disabled={busyAction !== null}
                                    className="px-2 py-1.5 text-[11px] font-medium rounded bg-red-600 text-white hover:bg-red-500 transition-colors"
                                  >
                                    Hapus
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteId(null)}
                                    className="px-2 py-1.5 text-[11px] rounded bg-[#232529] border border-[#34373D] text-slate-300 hover:bg-[#2C2F35]"
                                  >
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(p.id)}
                                  disabled={busyAction !== null}
                                  title="Hapus proyek ini"
                                  className="p-1.5 rounded bg-[#232529] border border-[#34373D] text-slate-400 hover:text-red-400 hover:border-red-500/40 transition-colors"
                                  aria-label={`Hapus proyek ${p.name}`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
