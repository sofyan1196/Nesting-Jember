import React, { useEffect, useState } from 'react';
import { ArrowRight, Check, FolderOutput, Printer, Store, X } from 'lucide-react';
import type { MachineProfile, ShopProfile } from '../types/dtf';

interface ShopOnboardingModalProps {
  isOpen: boolean;
  shopProfile: ShopProfile;
  machineProfiles: MachineProfile[];
  hotFolderName: string | null;
  onPickHotFolder: () => void;
  onComplete: (nextShop: ShopProfile, selectedMachineId: string) => void;
  onClose: () => void;
}

export const ShopOnboardingModal: React.FC<ShopOnboardingModalProps> = ({
  isOpen,
  shopProfile,
  machineProfiles,
  hotFolderName,
  onPickHotFolder,
  onComplete,
  onClose,
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [shopName, setShopName] = useState(shopProfile.shopName);
  const [operatorDefault, setOperatorDefault] = useState(shopProfile.operatorDefault);
  const [inkPowderCost, setInkPowderCost] = useState(shopProfile.inkPowderCostPerMeterIdr);
  const [sellPrice, setSellPrice] = useState(shopProfile.sellPricePerMeterIdr);
  const [selectedMachineId, setSelectedMachineId] = useState(
    shopProfile.activeMachineProfileId || machineProfiles[0]?.id || ''
  );

  useEffect(() => {
    if (isOpen) {
      setStep(1);
      setShopName(shopProfile.shopName);
      setOperatorDefault(shopProfile.operatorDefault);
      setInkPowderCost(shopProfile.inkPowderCostPerMeterIdr);
      setSellPrice(shopProfile.sellPricePerMeterIdr);
      setSelectedMachineId(
        shopProfile.activeMachineProfileId || machineProfiles[0]?.id || ''
      );
    }
  }, [isOpen, shopProfile, machineProfiles]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleFinish = () => {
    onComplete(
      {
        ...shopProfile,
        shopName: shopName.trim() || 'Workshop DTF',
        operatorDefault: operatorDefault.trim(),
        inkPowderCostPerMeterIdr: Math.max(0, inkPowderCost),
        sellPricePerMeterIdr: Math.max(0, sellPrice),
        activeMachineProfileId: selectedMachineId,
        onboardingCompleted: true,
      },
      selectedMachineId
    );
  };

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
        aria-labelledby="onboarding-title"
        data-testid="shop-onboarding-modal"
        className="w-full max-w-xl bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-slate-100"
      >
        <div className="px-6 py-4 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4">
          <div>
            <h2 id="onboarding-title" className="font-display text-sm font-semibold text-slate-100">
              Panduan Pengaturan Awal Workshop (Langkah {step} / 3)
            </h2>
            <p className="text-[11px] text-slate-400 mt-0.5">
              Siapkan identitas percetakan, profil printer utama, dan folder tujuan RIP dalam 30 detik.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="p-1.5 rounded text-slate-400 hover:text-white hover:bg-[#2A2D32]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Step Indicator */}
        <div className="px-6 pt-4 grid grid-cols-3 gap-2">
          {[
            { num: 1 as const, label: '1. Identitas & Tarif', icon: Store },
            { num: 2 as const, label: '2. Profil Mesin', icon: Printer },
            { num: 3 as const, label: '3. Folder RIP', icon: FolderOutput },
          ].map((s) => {
            const Icon = s.icon;
            const active = step === s.num;
            const passed = step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                onClick={() => setStep(s.num)}
                className={`flex items-center gap-1.5 px-2.5 py-2 rounded border text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-600/15 text-sky-200'
                    : passed
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : 'border-[#34373D] bg-[#1A1B1E] text-slate-400'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{s.label}</span>
              </button>
            );
          })}
        </div>

        <div className="p-6 space-y-4">
          {step === 1 && (
            <div className="space-y-3">
              <label className="block">
                <span className="block text-xs text-slate-300 mb-1">Nama Percetakan / Brand DTF</span>
                <input
                  type="text"
                  value={shopName}
                  onChange={(e) => setShopName(e.target.value)}
                  placeholder="Contoh: Sablon DTF Nusantara"
                  className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <label className="block">
                <span className="block text-xs text-slate-300 mb-1">Nama Operator Utama (Opsional)</span>
                <input
                  type="text"
                  value={operatorDefault}
                  onChange={(e) => setOperatorDefault(e.target.value)}
                  placeholder="Contoh: Shift Pagi"
                  className="w-full text-xs bg-[#141518] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="block text-xs text-slate-300 mb-1">Modal Tinta + Powder / m (Rp)</span>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={inkPowderCost}
                    onChange={(e) => setInkPowderCost(Math.max(0, parseInt(e.target.value || '0', 10)))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
                <label className="block">
                  <span className="block text-xs text-slate-300 mb-1">Harga Jual Standar / m (Rp)</span>
                  <input
                    type="number"
                    min="0"
                    step="5000"
                    value={sellPrice}
                    onChange={(e) => setSellPrice(Math.max(0, parseInt(e.target.value || '0', 10)))}
                    className="w-full font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-3 py-2 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                </label>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-300">
                Pilih preset mesin &amp; software RIP yang paling sesuai dengan printer Anda:
              </p>
              <div className="space-y-2 max-h-[240px] overflow-y-auto">
                {machineProfiles.map((mp) => {
                  const selected = mp.id === selectedMachineId;
                  return (
                    <button
                      key={mp.id}
                      type="button"
                      onClick={() => setSelectedMachineId(mp.id)}
                      className={`w-full text-left p-3 rounded border transition-colors ${
                        selected
                          ? 'border-sky-500 bg-sky-600/15'
                          : 'border-[#34373D] bg-[#1A1B1E] hover:border-slate-500'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-slate-100">{mp.name}</span>
                        {selected && <Check className="w-4 h-4 text-sky-400 shrink-0" />}
                      </div>
                      <p className="text-[11px] text-slate-400 mt-0.5">{mp.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-4 space-y-2">
                <div className="text-xs font-semibold text-slate-100">
                  Sambungkan Hot Folder RIP (Opsional)
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Jika Anda memakai FlexiPRINT, PhotoPrint, Maintop, atau PrintExp, Anda bisa menautkan folder input agar file ekspor langsung masuk antrean cetak.
                </p>
                <div className="pt-1 flex items-center justify-between gap-3">
                  <span className="font-mono-num text-[11px] text-sky-300 truncate">
                    {hotFolderName ? `Terhubung: ${hotFolderName}` : 'Belum ada Hot Folder dipilih (bisa diatur nanti)'}
                  </span>
                  <button
                    type="button"
                    onClick={onPickHotFolder}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/60 whitespace-nowrap"
                  >
                    <FolderOutput className="w-3.5 h-3.5 text-sky-400" />
                    <span>{hotFolderName ? 'Ganti Folder' : 'Pilih Folder'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-[#1A1B1E] border-t border-[#34373D] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="text-xs text-slate-400 hover:text-slate-200"
          >
            Lewati Dulu
          </button>
          <div className="flex items-center gap-2">
            {step > 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 3 ? 2 : 1))}
                className="px-3 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:bg-[#2C3038]"
              >
                Kembali
              </button>
            )}
            {step < 3 ? (
              <button
                type="button"
                onClick={() => setStep((s) => (s === 1 ? 2 : 3))}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 transition-colors"
              >
                <span>Lanjut</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleFinish}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-500 transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                <span>Simpan &amp; Mulai Produksi</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
