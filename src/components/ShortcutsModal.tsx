import React, { useEffect } from 'react';
import { Keyboard, X } from 'lucide-react';
import { BRANDING } from '../config/branding';
import { SHORTCUT_GROUPS } from '../config/shortcuts';

interface ShortcutsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ShortcutsModal: React.FC<ShortcutsModalProps> = ({ isOpen, onClose }) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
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
        aria-labelledby="shortcuts-modal-title"
        className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-[#F1F5F9]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-md bg-[#141518] border border-[#34373D] flex items-center justify-center shrink-0">
              <Keyboard className="w-4.5 h-4.5 text-sky-400" />
            </div>
            <div className="min-w-0">
              <h2
                id="shortcuts-modal-title"
                className="font-display text-base font-semibold tracking-tight text-slate-100"
              >
                Shortcut Keyboard — {BRANDING.name}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Pintasan cepat untuk mempercepat alur kerja nesting, pre-press, dan ekspor RIP.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup daftar shortcut"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#2A2D32] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Shortcut Grid */}
        <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
          {SHORTCUT_GROUPS.map((group) => (
            <section
              key={group.id}
              aria-labelledby={`shortcut-group-${group.id}`}
              className="bg-[#1A1B1E] border border-[#34373D] rounded-md overflow-hidden flex flex-col"
            >
              <div className="px-4 py-2.5 bg-[#141518] border-b border-[#34373D]">
                <h3
                  id={`shortcut-group-${group.id}`}
                  className="text-[11px] font-semibold uppercase tracking-wider text-sky-400"
                >
                  {group.title}
                </h3>
              </div>

              <div className="divide-y divide-[#34373D]/70">
                {group.items.map((item) => (
                  <div
                    key={item.label}
                    className="px-4 py-2.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100">
                        {item.label}
                      </div>
                      <div className="text-[11px] text-slate-400 leading-snug mt-0.5">
                        {item.description}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 pt-0.5">
                      {item.keys.map((keyLabel, idx) => (
                        <React.Fragment key={`${item.label}-${keyLabel}-${idx}`}>
                          {idx > 0 && keyLabel !== '/' && item.keys[idx - 1] !== '/' && (
                            <span className="text-[10px] text-slate-500">+</span>
                          )}
                          {keyLabel === '/' ? (
                            <span className="text-[11px] text-slate-500 px-0.5">atau</span>
                          ) : (
                            <kbd className="inline-flex items-center justify-center min-w-[24px] px-1.5 py-0.5 text-[11px] font-mono-num font-medium text-sky-300 bg-[#141518] border border-[#434750] rounded shadow-[inset_0_-1px_0_0_rgba(0,0,0,0.6)] whitespace-nowrap">
                              {keyLabel}
                            </kbd>
                          )}
                        </React.Fragment>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#1A1B1E] border-t border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <p className="text-xs text-slate-400">
            Catatan: Pintasan kanvas otomatis nonaktif saat mengetik di kolom angka/teks atau panel terkunci.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 shrink-0"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
