import React, { useEffect, useState } from 'react';
import {
  FolderOpen,
  FolderPlus,
  HardDriveDownload,
  Loader2,
  X,
} from 'lucide-react';
import {
  buildProjectFilename,
  getTodayDateKey,
  normalizeDateKey,
} from '../utils/workspaceStorage';
import { isHotFolderApiSupported } from '../utils/hotFolderBridge';

export interface CarryoverSaveLocationModalProps {
  isOpen: boolean;
  mode: 'rollover' | 'ask_again';
  rolledOverFromDate: string | null;
  initialName: string;
  initialDate: string;
  assetCount: number;
  placedCount: number;
  usedLengthCm: number;
  linkedParentFolderName: string | null;
  onClose: () => void;
  onSaveToDateFolder: (opts: {
    name: string;
    projectDate: string;
    syncArchive: boolean;
    useLinkedParent: boolean;
  }) => Promise<boolean>;
  onSaveToCustomFolder: (opts: {
    name: string;
    projectDate: string;
    syncArchive: boolean;
    createDateSubdir: boolean;
  }) => Promise<boolean>;
  onSaveViaDialog: (opts: {
    name: string;
    projectDate: string;
    syncArchive: boolean;
  }) => Promise<boolean>;
}

export const CarryoverSaveLocationModal: React.FC<CarryoverSaveLocationModalProps> = ({
  isOpen,
  mode,
  rolledOverFromDate,
  initialName,
  initialDate,
  assetCount,
  placedCount,
  usedLengthCm,
  linkedParentFolderName,
  onClose,
  onSaveToDateFolder,
  onSaveToCustomFolder,
  onSaveViaDialog,
}) => {
  const [nameInput, setNameInput] = useState<string>(initialName);
  const [dateInput, setDateInput] = useState<string>(initialDate);
  const [syncArchive, setSyncArchive] = useState<boolean>(true);
  const [createSubdirForOther, setCreateSubdirForOther] = useState<boolean>(false);
  const [busyAction, setBusyAction] = useState<
    'date_linked' | 'date_pick' | 'custom_folder' | 'save_as' | null
  >(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setBusyAction(null);
      setErrorMsg(null);
      return;
    }
    const cleanDate = normalizeDateKey(initialDate || getTodayDateKey());
    setDateInput(cleanDate);
    setNameInput(initialName.trim() || `Lanjutan ${cleanDate}`);
    setSyncArchive(true);
    setErrorMsg(null);
    setBusyAction(null);
  }, [isOpen, initialName, initialDate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && busyAction === null) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, busyAction, onClose]);

  if (!isOpen) return null;

  const cleanDate = normalizeDateKey(dateInput);
  const cleanName = nameInput.trim() || `Lanjutan ${cleanDate}`;
  const previewFilename = buildProjectFilename(cleanName, cleanDate);
  const folderApiSupported = isHotFolderApiSupported();
  const isBusy = busyAction !== null;

  const runAction = async (
    actionKey: 'date_linked' | 'date_pick' | 'custom_folder' | 'save_as',
    fn: () => Promise<boolean>
  ) => {
    setErrorMsg(null);
    setBusyAction(actionKey);
    try {
      const saved = await fn();
      if (saved) {
        onClose();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal menyimpan file proyek.');
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 transition-opacity duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="carryover-save-location-title"
    >
      <div className="w-full max-w-lg bg-[#1A1B1E] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 pt-5 pb-4 border-b border-[#2C2F36] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <h2
              id="carryover-save-location-title"
              className="font-display text-base font-semibold text-slate-100 leading-snug"
            >
              {mode === 'rollover'
                ? 'Pilih Lokasi Simpan Proyek Lanjutan'
                : 'Pilih Lokasi Simpan File Proyek'}
            </h2>
            <p className="mt-1 text-xs font-mono tabular-nums text-slate-400">
              {rolledOverFromDate
                ? `${rolledOverFromDate} → ${cleanDate}`
                : `Tanggal ${cleanDate}`}
              {' · '}
              {assetCount} desain
              {' · '}
              {placedCount} pcs
              {' · '}
              {usedLengthCm.toFixed(1)} cm
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isBusy}
            aria-label="Tutup popup lokasi simpan"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#232529] disabled:opacity-40 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <p className="text-xs text-slate-300 leading-relaxed">
            {mode === 'rollover'
              ? 'Panel sisa kemarin kini menjadi Panel 1 untuk hari baru. Tentukan nama dan lokasi penyimpanan proyek agar arsip tanggal kemarin tetap terpisah.'
              : 'Proyek lanjutan ini belum disimpan ke lokasi tujuan. Pilih folder penyimpanan sekali, lalu Ctrl+S berikutnya akan langsung memperbarui file tersebut.'}
          </p>

          {errorMsg && (
            <div className="bg-red-500/10 border border-red-500/30 text-red-300 text-xs px-3.5 py-2.5 rounded-md">
              {errorMsg}
            </div>
          )}

          {/* Project Name & Date Inputs */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-7">
              <label
                htmlFor="carryover-project-name"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Nama Proyek Lanjutan
              </label>
              <input
                id="carryover-project-name"
                type="text"
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                disabled={isBusy}
                autoFocus
                placeholder={`Lanjutan ${cleanDate}`}
                className="w-full min-h-[40px] px-3 text-xs bg-[#232529] border border-[#34373D] rounded-md text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500 disabled:opacity-50"
              />
            </div>

            <div className="sm:col-span-5">
              <label
                htmlFor="carryover-project-date"
                className="block text-xs font-medium text-slate-300 mb-1.5"
              >
                Folder / Tanggal Baru
              </label>
              <input
                id="carryover-project-date"
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value || getTodayDateKey())}
                disabled={isBusy}
                className="w-full min-h-[40px] px-3 text-xs font-mono tabular-nums bg-[#232529] border border-[#34373D] rounded-md text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-50"
              />
            </div>
          </div>

          <p className="text-xs font-mono tabular-nums text-slate-400 truncate">
            File: <span className="text-slate-200">{previewFilename}</span>
          </p>

          {/* Archive Copy Checkbox */}
          <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none min-h-[28px]">
            <input
              type="checkbox"
              checked={syncArchive}
              onChange={(e) => setSyncArchive(e.target.checked)}
              disabled={isBusy}
              className="w-4 h-4 rounded border-[#34373D] bg-[#232529] text-sky-500 focus:ring-0"
            />
            <span>Simpan salinan juga ke Arsip Aplikasi (IndexedDB)</span>
          </label>

          {/* Placement Actions */}
          <div className="pt-4 border-t border-[#2C2F36] space-y-3">
            {/* Primary Action A: Create/Save into Date Subfolder */}
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  const useLinked = Boolean(linkedParentFolderName);
                  void runAction(useLinked ? 'date_linked' : 'date_pick', () =>
                    onSaveToDateFolder({
                      name: cleanName,
                      projectDate: cleanDate,
                      syncArchive,
                      useLinkedParent: useLinked,
                    })
                  );
                }}
                className="w-full min-h-[42px] px-4 py-2 inline-flex items-center justify-center gap-2 text-xs font-medium rounded-md bg-sky-600 hover:bg-sky-500 text-white disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                {busyAction === 'date_linked' || busyAction === 'date_pick' ? (
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                ) : (
                  <FolderPlus className="w-4 h-4 shrink-0" />
                )}
                <span>
                  {busyAction === 'date_linked' || busyAction === 'date_pick'
                    ? `Menyimpan ke folder ${cleanDate}...`
                    : `Buat Folder Tanggal (${cleanDate}) & Simpan`}
                </span>
              </button>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="truncate font-mono tabular-nums">
                  {linkedParentFolderName
                    ? `Tujuan: ${linkedParentFolderName}/${cleanDate}/`
                    : `Pilih folder induk lalu buat subfolder ${cleanDate}/`}
                </span>
                {linkedParentFolderName && folderApiSupported && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void runAction('date_pick', () =>
                        onSaveToDateFolder({
                          name: cleanName,
                          projectDate: cleanDate,
                          syncArchive,
                          useLinkedParent: false,
                        })
                      );
                    }}
                    className="text-sky-400 hover:text-sky-300 underline-offset-2 hover:underline disabled:opacity-40 whitespace-nowrap shrink-0"
                  >
                    atau pilih folder induk lain
                  </button>
                )}
              </div>
            </div>

            {/* Secondary Action B: Other Folder / Custom Save As */}
            <div className="pt-2 border-t border-[#2C2F36] space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {folderApiSupported && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void runAction('custom_folder', () =>
                        onSaveToCustomFolder({
                          name: cleanName,
                          projectDate: cleanDate,
                          syncArchive,
                          createDateSubdir: createSubdirForOther,
                        })
                      );
                    }}
                    className="min-h-[40px] px-3.5 py-2 inline-flex items-center justify-center gap-2 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-emerald-500/40 disabled:opacity-40 transition-colors whitespace-nowrap"
                  >
                    {busyAction === 'custom_folder' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400 shrink-0" />
                    ) : (
                      <FolderOpen className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    )}
                    <span>
                      {busyAction === 'custom_folder'
                        ? 'Membuka Folder...'
                        : 'Pilih Folder Lain...'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    void runAction('save_as', () =>
                      onSaveViaDialog({
                        name: cleanName,
                        projectDate: cleanDate,
                        syncArchive,
                      })
                    );
                  }}
                  className={`${
                    folderApiSupported ? '' : 'sm:col-span-2'
                  } min-h-[40px] px-3.5 py-2 inline-flex items-center justify-center gap-2 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-200 hover:bg-[#2C2F35] hover:border-sky-500/40 disabled:opacity-40 transition-colors whitespace-nowrap`}
                >
                  {busyAction === 'save_as' ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-sky-400 shrink-0" />
                  ) : (
                    <HardDriveDownload className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  )}
                  <span>
                    {busyAction === 'save_as'
                      ? 'Menyiapkan File...'
                      : 'Simpan Sebagai (.nestprint)'}
                  </span>
                </button>
              </div>

              {folderApiSupported && (
                <label className="flex items-center gap-2 text-[11px] text-slate-400 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={createSubdirForOther}
                    onChange={(e) => setCreateSubdirForOther(e.target.checked)}
                    disabled={isBusy}
                    className="w-3.5 h-3.5 rounded border-[#34373D] bg-[#232529] text-emerald-500 focus:ring-0"
                  />
                  <span>
                    Buat subfolder tanggal (<span className="font-mono">{cleanDate}</span>) di
                    dalam folder pilihan
                  </span>
                </label>
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#2C2F36] flex items-center justify-between gap-4">
          <p className="text-[11px] text-slate-400 leading-snug">
            Setelah disimpan ke folder tujuan,{' '}
            <span className="font-mono text-slate-300">Ctrl+S</span> berikutnya langsung memperbarui
            proyek di lokasi tersebut (tekan{' '}
            <span className="font-mono text-slate-300">Ctrl+Shift+S</span> untuk pindah lokasi).
          </p>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 text-xs font-medium rounded-md bg-[#232529] border border-[#34373D] text-slate-300 hover:text-white hover:bg-[#2C2F35] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            Nanti Saja
          </button>
        </div>
      </div>
    </div>
  );
};
