import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Plus,
  Printer,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type { MachineProfile, ShopProfile } from '../types/dtf';

interface ShopProfilesModalProps {
  isOpen: boolean;
  shopProfile: ShopProfile;
  machineProfiles: MachineProfile[];
  onClose: () => void;
  onApplyMachineProfile: (profileId: string) => void;
  onSaveCurrentToActiveProfile: (name?: string) => void;
  onCreateMachineProfile: (name: string) => void;
  onDuplicateMachineProfile: (profileId: string) => void;
  onDeleteMachineProfile: (profileId: string) => void;
  onUpdateShopProfile: (patch: Partial<ShopProfile>) => void;
  onExportBundle: () => void;
  onImportBundle: (rawJson: string) => void;
  onFactoryReset: () => void;
  onOpenOnboarding: () => void;
}

export const ShopProfilesModal: React.FC<ShopProfilesModalProps> = ({
  isOpen,
  shopProfile,
  machineProfiles,
  onClose,
  onApplyMachineProfile,
  onSaveCurrentToActiveProfile,
  onCreateMachineProfile,
  onDuplicateMachineProfile,
  onDeleteMachineProfile,
  onUpdateShopProfile,
  onExportBundle,
  onImportBundle,
  onFactoryReset,
  onOpenOnboarding,
}) => {
  const [newProfileName, setNewProfileName] = useState('');
  const [activeRename, setActiveRename] = useState('');
  const [confirmFactoryReset, setConfirmFactoryReset] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);

  const activeMachine =
    machineProfiles.find((p) => p.id === shopProfile.activeMachineProfileId) ||
    machineProfiles[0] ||
    null;

  useEffect(() => {
    if (isOpen && activeMachine) {
      setActiveRename(activeMachine.name);
      setImportError(null);
      setConfirmFactoryReset(false);
    }
  }, [isOpen, activeMachine?.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-xs p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="shop-profiles-title"
        data-testid="shop-profiles-modal"
        className="w-full max-w-3xl max-h-[90vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-slate-100"
      >
        <div className="px-6 py-4 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5">
            <Printer className="w-4 h-4 text-sky-400 shrink-0" />
            <div>
              <h2 id="shop-profiles-title" className="font-display text-sm font-semibold text-slate-100">
                Profil Mesin Printer &amp; Identitas Percetakan
              </h2>
              <p className="text-[11px] text-slate-400">
                Simpan preset roll, choke, warna &amp; harga modal agar siap dipakai lintas operator atau dibagikan ke workshop lain.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup pengelola profil"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#2A2D32] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-12 gap-6">
          {/* Left: Machine Profiles */}
          <div className="md:col-span-7 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                Daftar Profil Mesin ({machineProfiles.length})
              </h3>
              {activeMachine && (
                <button
                  type="button"
                  onClick={() => onSaveCurrentToActiveProfile(activeRename)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border border-sky-500/60 bg-sky-600/20 text-sky-200 hover:bg-sky-600/30 transition-colors whitespace-nowrap"
                >
                  <Save className="w-3 h-3" />
                  <span>Perbarui Profil Aktif</span>
                </button>
              )}
            </div>

            {activeMachine && (
              <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-3 space-y-2">
                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">
                    Nama Profil Aktif
                  </span>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={activeRename}
                      onChange={(e) => setActiveRename(e.target.value)}
                      className="flex-1 text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                    />
                    <button
                      type="button"
                      onClick={() => onSaveCurrentToActiveProfile(activeRename)}
                      className="px-3 py-1.5 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 transition-colors whitespace-nowrap"
                    >
                      Simpan Setting
                    </button>
                  </div>
                </label>
              </div>
            )}

            <div className="border border-[#34373D] rounded-md divide-y divide-[#34373D] bg-[#1A1B1E]">
              {machineProfiles.map((mp) => {
                const isActive = mp.id === shopProfile.activeMachineProfileId;
                return (
                  <div
                    key={mp.id}
                    className={`p-3 flex items-center justify-between gap-3 ${
                      isActive ? 'bg-sky-600/10' : 'hover:bg-[#23262C]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onApplyMachineProfile(mp.id)}
                      className="flex-1 text-left min-w-0"
                    >
                      <div className="flex items-center gap-2">
                        {isActive && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                        <span className="text-xs font-medium text-slate-100 truncate">
                          {mp.name}
                        </span>
                      </div>
                      <p className="font-mono-num text-[11px] text-slate-400 mt-0.5 truncate">
                        Roll {mp.roll.widthCm}×{mp.roll.lengthCm}cm · {mp.spotConfig.spotChannelName} ·{' '}
                        {mp.exportSettings.format}
                      </p>
                    </button>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onDuplicateMachineProfile(mp.id)}
                        title="Duplikat profil ini"
                        aria-label={`Duplikat ${mp.name}`}
                        className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#2A2D32] transition-colors"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={machineProfiles.length <= 1}
                        onClick={() => onDeleteMachineProfile(mp.id)}
                        title="Hapus profil"
                        aria-label={`Hapus ${mp.name}`}
                        className="p-1.5 rounded text-slate-400 hover:text-red-400 hover:bg-red-950/40 disabled:opacity-30 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Create New Profile */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newProfileName.trim()) return;
                onCreateMachineProfile(newProfileName.trim());
                setNewProfileName('');
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={newProfileName}
                onChange={(e) => setNewProfileName(e.target.value)}
                placeholder="Nama profil baru (mis. UV DTF 30cm)"
                className="flex-1 text-xs bg-[#141518] border border-[#34373D] rounded px-3 py-1.5 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                disabled={!newProfileName.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#2B2F37] text-slate-100 hover:bg-sky-600 hover:border-sky-500 disabled:opacity-40 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Simpan Baru</span>
              </button>
            </form>
          </div>

          {/* Right: Shop Identity, Cost Defaults, Backup & Handover */}
          <div className="md:col-span-5 space-y-4">
            <h3 className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
              Identitas &amp; Tarif Percetakan
            </h3>
            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-4 space-y-3">
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Nama Percetakan / Studio</span>
                <input
                  data-testid="shop-name-input"
                  type="text"
                  value={shopProfile.shopName}
                  onChange={(e) => onUpdateShopProfile({ shopName: e.target.value })}
                  placeholder="Workshop DTF"
                  className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-[11px] text-slate-400 mb-1">Nama Operator Default</span>
                <input
                  type="text"
                  value={shopProfile.operatorDefault}
                  onChange={(e) => onUpdateShopProfile({ operatorDefault: e.target.value })}
                  placeholder="Opsional"
                  className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">Tinta + Powder /m</span>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={shopProfile.inkPowderCostPerMeterIdr}
                    onChange={(e) =>
                      onUpdateShopProfile({
                        inkPowderCostPerMeterIdr: Math.max(0, parseInt(e.target.value || '0', 10)),
                      })
                    }
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-[11px] text-slate-400 mb-1">Harga Jual /m (Rp)</span>
                  <input
                    type="number"
                    min="0"
                    step="5000"
                    value={shopProfile.sellPricePerMeterIdr}
                    onChange={(e) =>
                      onUpdateShopProfile({
                        sellPricePerMeterIdr: Math.max(0, parseInt(e.target.value || '0', 10)),
                      })
                    }
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
              </div>
            </div>

            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-4 space-y-2.5">
              <div className="text-[11px] font-medium text-slate-200">
                Ekspor &amp; Impor Pengaturan (.sofprofile.json)
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                Bagikan setting mesin &amp; warna standar toko Anda ke komputer operator lain dalam 1 berkas.
              </p>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={onExportBundle}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/50 transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-sky-400" />
                  <span>Ekspor JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => importInputRef.current?.click()}
                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/50 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Impor JSON</span>
                </button>
                <input
                  ref={importInputRef}
                  type="file"
                  accept=".json,.sofprofile.json"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      const text = await file.text();
                      setImportError(null);
                      onImportBundle(text);
                    } catch (err) {
                      setImportError(err instanceof Error ? err.message : 'Gagal membaca berkas.');
                    }
                    e.target.value = '';
                  }}
                />
              </div>
              {importError && <p className="text-[11px] text-red-400">{importError}</p>}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOnboarding();
                }}
                className="text-[11px] text-sky-400 hover:text-sky-300 underline"
              >
                Buka Panduan Setup Awal
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!confirmFactoryReset) {
                    setConfirmFactoryReset(true);
                  } else {
                    setConfirmFactoryReset(false);
                    onFactoryReset();
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors ${
                  confirmFactoryReset
                    ? 'border-red-500/70 bg-red-950/60 text-red-200'
                    : 'border-[#34373D] bg-[#1A1B1E] text-slate-400 hover:text-red-300'
                }`}
              >
                <RotateCcw className="w-3 h-3" />
                <span>{confirmFactoryReset ? 'Konfirmasi Reset Pabrik?' : 'Reset Pabrik'}</span>
              </button>
            </div>
          </div>
        </div>

        <div className="px-6 py-3.5 bg-[#1A1B1E] border-t border-[#34373D] flex justify-end shrink-0">
          <button
            type="button"
            data-testid="shop-profiles-close-btn"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors"
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
};
