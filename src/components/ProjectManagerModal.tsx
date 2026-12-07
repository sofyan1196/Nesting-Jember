import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Download,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  HardDriveDownload,
  Image as ImageIcon,
  Plus,
  Save,
  Search,
  Trash2,
  Unlink,
  X,
} from 'lucide-react';
import {
  buildProjectFilename,
  formatProjectDateLabel,
  getTodayDateKey,
  normalizeDateKey,
  type SavedProjectSummary,
} from '../utils/workspaceStorage';
import {
  isElectronDesktop,
  openDesktopProjectFileByPath,
  scanDesktopProjectFolder,
  type DesktopScannedNestprintItem,
} from '../utils/hotFolderBridge';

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
  onSaveToLibrary: (opts: {
    name: string;
    projectDate: string;
    overwriteId?: string;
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
  onSaveToLibrary,
  onExportCurrentFile,
  onLoadProject,
  onExportSavedProjectFile,
  onImportProjectFile,
  onImportDesktopProjectPayload,
  onDeleteProject,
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

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isOpen) return;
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

  if (!isOpen) return null;

  const todayKey = getTodayDateKey();
  const hasWorkspaceItems = assetCount > 0;
  const previewFilename = buildProjectFilename(nameInput || 'Order_DTF', dateInput);

  const handleSave = async (asNew: boolean) => {
    if (!hasWorkspaceItems) {
      setErrorMsg('Tambahkan minimal 1 desain di kanvas sebelum menyimpan proyek.');
      return;
    }
    setErrorMsg(null);
    setBusyAction(asNew ? 'save_new' : 'save_update');
    try {
      await onSaveToLibrary({
        name: nameInput.trim() || `Order DTF ${normalizeDateKey(dateInput)}`,
        projectDate: normalizeDateKey(dateInput),
        overwriteId: !asNew && activeProjectId ? activeProjectId : undefined,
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
          <div>
            <h2
              id="project-manager-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              Simpan &amp; Buka Proyek Per Tanggal
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Simpan susunan nesting beserta ukuran &amp; pengaturan Spot White per tanggal agar
              tinggal buka kembali saat cetak ulang.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#2C2F35] transition-colors"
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
                  Tip: <span className="font-mono text-slate-400">Ctrl+S</span> langsung update
                  proyek aktif · <span className="font-mono text-slate-400">Ctrl+Shift+S</span>{' '}
                  Simpan Baru.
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
                {isElectronDesktop() && (
                  <button
                    type="button"
                    onClick={handleScanDesktopFolder}
                    disabled={busyAction !== null}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/50 transition-colors"
                  >
                    <FolderSearch className="w-3.5 h-3.5 text-emerald-400" />
                    {busyAction === 'scan_folder'
                      ? 'Memindai...'
                      : 'Pratinjau Folder .nestprint'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={busyAction !== null}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md bg-[#1A1B1E] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/50 transition-colors"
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
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-[11px] font-medium text-slate-100 truncate">
                            {item.projectName || item.name}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {item.assetCount ?? 0} desain · {item.placedCount ?? 0} pcs ·{' '}
                            {(item.sizeBytes / 1024).toFixed(0)} KB
                          </div>
                          <button
                            type="button"
                            disabled={busyAction !== null}
                            onClick={() => handleOpenScannedFile(item)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40"
                          >
                            Buka
                          </button>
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
                                onClick={() => handleOpenSaved(p.id)}
                                disabled={busyAction !== null}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 transition-colors"
                              >
                                <FolderOpen className="w-3.5 h-3.5" />
                                {busyAction === `load_${p.id}` ? 'Membuka...' : 'Buka'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDownloadSavedFile(p.id)}
                                disabled={busyAction !== null}
                                title="Simpan ke file .nestprint"
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded bg-[#232529] border border-[#34373D] text-slate-300 hover:text-slate-100 hover:bg-[#2C2F35] disabled:opacity-40 transition-colors"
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
        </div>
      </div>
    </div>
  );
};
