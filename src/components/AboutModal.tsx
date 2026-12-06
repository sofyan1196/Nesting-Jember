import React, { useEffect } from 'react';
import { Code2, Layers, User, X } from 'lucide-react';
import { BRANDING } from '../config/branding';
import { BrandLogo } from './BrandLogo';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({ isOpen, onClose }) => {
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
        aria-labelledby="about-sofnest-title"
        className="w-full max-w-2xl max-h-[90vh] flex flex-col bg-[#232529] border border-[#34373D] rounded-lg shadow-2xl overflow-hidden text-[#F1F5F9]"
      >
        {/* Header */}
        <div className="px-6 py-4 bg-[#1A1B1E] border-b border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <BrandLogo size="md" />
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2
                  id="about-sofnest-title"
                  className="font-display text-base font-semibold tracking-tight text-slate-100"
                >
                  {BRANDING.name}
                </h2>
                <span className="font-mono-num text-xs text-sky-400">
                  v{BRANDING.version}
                </span>
              </div>
              <p className="text-[10px] font-semibold tracking-[0.18em] text-slate-400 uppercase mt-0.5">
                {BRANDING.tagline}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup jendela Tentang Aplikasi"
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-100 hover:bg-[#2A2D32] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Application Description */}
          <section aria-labelledby="about-desc-heading" className="space-y-2">
            <h3
              id="about-desc-heading"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
            >
              <Layers className="w-3.5 h-3.5 text-sky-400" />
              Tentang Aplikasi
            </h3>
            <p className="text-[13px] leading-relaxed text-slate-200 bg-[#1A1B1E] border border-[#34373D] rounded-md px-4 py-3.5">
              {BRANDING.description}
            </p>
          </section>

          {/* Developer & Version Identity Grid */}
          <section aria-labelledby="about-dev-heading" className="space-y-2.5">
            <h3
              id="about-dev-heading"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
            >
              <User className="w-3.5 h-3.5 text-sky-400" />
              Identitas Pengembang &amp; Rilis
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 border border-[#34373D] rounded-md bg-[#1A1B1E] divide-y sm:divide-y-0 sm:divide-x divide-[#34373D]">
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-400">Developer</div>
                <div className="mt-0.5 text-[13px] font-semibold text-slate-100">
                  {BRANDING.developer.name}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-400">Role</div>
                <div className="mt-0.5 text-[13px] font-medium text-slate-200">
                  {BRANDING.developer.role}
                </div>
              </div>
              <div className="px-4 py-3">
                <div className="text-[11px] text-slate-400">Versi Aplikasi</div>
                <div className="mt-0.5 text-[13px] font-semibold font-mono-num text-sky-400">
                  v{BRANDING.version}
                </div>
              </div>
            </div>
          </section>

          {/* Actual Technology Stack */}
          <section aria-labelledby="about-tech-heading" className="space-y-2.5">
            <h3
              id="about-tech-heading"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
            >
              <Code2 className="w-3.5 h-3.5 text-sky-400" />
              Teknologi yang Digunakan
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {BRANDING.techStack.map((tech) => (
                <div
                  key={tech.name}
                  className="bg-[#1A1B1E] border border-[#34373D] rounded-md px-3.5 py-2.5"
                >
                  <div className="text-xs font-semibold text-slate-100">{tech.name}</div>
                  <div className="mt-0.5 text-[11px] leading-snug text-slate-400">
                    {tech.role}
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#1A1B1E] border-t border-[#34373D] flex items-center justify-between gap-4 shrink-0">
          <p className="text-xs text-slate-400">{BRANDING.copyright}</p>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
          >
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
};
