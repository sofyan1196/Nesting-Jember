import React, { useEffect, useState } from 'react';
import {
  BookOpen,
  CheckCircle2,
  Code2,
  Download,
  Layers,
  RefreshCw,
  RotateCcw,
  User,
  X,
} from 'lucide-react';
import { BRANDING } from '../config/branding';
import { BrandLogo } from './BrandLogo';
import {
  getElectronUpdaterBridge,
  getInitialWebUpdaterStatus,
  normalizeUpdateFeedUrl,
  parseUpdateManifestResponse,
  resolveUpdateManifestCandidates,
  saveWebUpdaterPrefs,
  type AppUpdaterStatus,
} from '../utils/appUpdater';

interface AboutModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenManual?: () => void;
  onOpenShopProfiles?: () => void;
  onOpenOnboarding?: () => void;
}

export const AboutModal: React.FC<AboutModalProps> = ({
  isOpen,
  onClose,
  onOpenManual,
  onOpenShopProfiles,
  onOpenOnboarding,
}) => {
  const [updaterStatus, setUpdaterStatus] = useState<AppUpdaterStatus>(() =>
    getInitialWebUpdaterStatus()
  );
  const [feedUrlInput, setFeedUrlInput] = useState<string>('');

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

  useEffect(() => {
    if (!isOpen) return;
    const bridge = getElectronUpdaterBridge();
    if (bridge) {
      let unsub = () => {};
      bridge
        .getStatus()
        .then((st) => {
          if (st) {
            setUpdaterStatus(st);
            setFeedUrlInput(st.feedUrl || '');
          }
        })
        .catch(() => {});
      unsub = bridge.onStatusChange((st) => {
        setUpdaterStatus(st);
      });
      return () => unsub();
    }

    const initial = getInitialWebUpdaterStatus();
    setUpdaterStatus(initial);
    setFeedUrlInput(initial.feedUrl);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSaveFeedPrefs = async (nextAutoCheck?: boolean) => {
    const cleanUrl = normalizeUpdateFeedUrl(feedUrlInput);
    const bridge = getElectronUpdaterBridge();
    if (bridge) {
      const updated = await bridge.setPreferences({
        feedUrl: cleanUrl,
        autoCheckOnStartup:
          nextAutoCheck !== undefined ? nextAutoCheck : updaterStatus.autoCheckOnStartup,
      });
      if (updated) setUpdaterStatus(updated);
      return;
    }

    const saved = saveWebUpdaterPrefs({
      feedUrl: cleanUrl,
      autoCheckOnStartup:
        nextAutoCheck !== undefined ? nextAutoCheck : updaterStatus.autoCheckOnStartup,
    });
    setFeedUrlInput(saved.feedUrl);
    setUpdaterStatus((prev) => ({
      ...prev,
      feedUrl: saved.feedUrl,
      autoCheckOnStartup: saved.autoCheckOnStartup,
      state: saved.feedUrl ? 'idle' : 'unconfigured',
      message: saved.feedUrl
        ? 'URL server pembaruan disimpan.'
        : 'Isi URL server rilis (GitHub Releases / hosting) untuk mengaktifkan Auto-Updater Windows .exe.',
    }));
  };

  const handleCheckUpdates = async () => {
    const cleanUrl = normalizeUpdateFeedUrl(feedUrlInput);
    const bridge = getElectronUpdaterBridge();
    if (bridge) {
      setUpdaterStatus((prev) => ({
        ...prev,
        state: 'checking',
        message: 'Menghubungi server pembaruan...',
      }));
      const next = await bridge.checkForUpdates(cleanUrl);
      if (next) setUpdaterStatus(next);
      return;
    }

    const saved = saveWebUpdaterPrefs({ feedUrl: cleanUrl });
    setFeedUrlInput(saved.feedUrl);
    if (!saved.feedUrl) {
      setUpdaterStatus((prev) => ({
        ...prev,
        feedUrl: '',
        state: 'unconfigured',
        message:
          'Tempel URL repo GitHub publik terlebih dahulu (contoh: https://github.com/username/Nesting-Jember) lalu klik Cek Pembaruan.',
      }));
      return;
    }

    setUpdaterStatus((prev) => ({
      ...prev,
      feedUrl: saved.feedUrl,
      state: 'checking',
      message: 'Memeriksa versi terbaru dari server rilis...',
    }));

    const candidates = resolveUpdateManifestCandidates(saved.feedUrl);

    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (!res.ok) continue;
        const text = await res.text();
        const parsed = parseUpdateManifestResponse(text, BRANDING.version);
        if (!parsed) continue;
        setUpdaterStatus((prev) => ({
          ...prev,
          state: parsed.hasUpdate ? 'available' : 'not-available',
          availableVersion: parsed.hasUpdate ? parsed.version : undefined,
          releaseNotes: parsed.releaseNotes,
          lastCheckedAt: Date.now(),
          message: parsed.hasUpdate
            ? `Tersedia versi baru v${parsed.version}. Unduh pembaruan tersedia di aplikasi Windows .exe.`
            : `Aplikasi sudah versi terbaru (v${BRANDING.version}).`,
        }));
        return;
      } catch {
        // Try next candidate
      }
    }

    setUpdaterStatus((prev) => ({
      ...prev,
      state: 'error',
      lastCheckedAt: Date.now(),
      message:
        'Tidak dapat menjangkau latest.yml atau manifest JSON dari URL tersebut (pastikan CORS aktif di hosting atau jalankan di aplikasi .exe Windows).',
    }));
  };

  const handleDownloadUpdate = async () => {
    const bridge = getElectronUpdaterBridge();
    if (!bridge) return;
    const next = await bridge.downloadUpdate();
    if (next) setUpdaterStatus(next);
  };

  const handleQuitAndInstall = async () => {
    const bridge = getElectronUpdaterBridge();
    if (!bridge) return;
    const res = await bridge.quitAndInstall();
    if (!res.ok && res.reason) {
      setUpdaterStatus((prev) => ({
        ...prev,
        state: 'error',
        message: res.reason,
      }));
    }
  };

  const isBusyUpdater =
    updaterStatus.state === 'checking' || updaterStatus.state === 'downloading';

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

          {/* Desktop Auto-Updater Section */}
          <section aria-labelledby="about-updater-heading" className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3
                id="about-updater-heading"
                className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
                Auto-Updater Windows (.exe)
              </h3>
              <span
                className={`text-[10px] font-mono-num px-2 py-0.5 rounded border ${
                  updaterStatus.state === 'available' || updaterStatus.state === 'downloaded'
                    ? 'bg-emerald-500/15 border-emerald-500/45 text-emerald-300'
                    : updaterStatus.state === 'error'
                      ? 'bg-red-500/15 border-red-500/45 text-red-300'
                      : 'bg-[#1A1B1E] border-[#34373D] text-slate-300'
                }`}
              >
                {updaterStatus.state === 'available'
                  ? `Tersedia v${updaterStatus.availableVersion}`
                  : updaterStatus.state === 'downloaded'
                    ? `Siap Pasang v${updaterStatus.availableVersion}`
                    : updaterStatus.state === 'not-available'
                      ? 'Versi Terbaru'
                      : updaterStatus.state === 'checking'
                        ? 'Memeriksa...'
                        : updaterStatus.state === 'downloading'
                          ? `Mengunduh ${updaterStatus.downloadPercent ?? 0}%`
                          : `v${BRANDING.version}`}
              </span>
            </div>

            <div className="bg-[#1A1B1E] border border-[#34373D] rounded-md p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                <label className="flex-1 block">
                  <span className="block text-[11px] text-slate-400 mb-1">
                    URL Repositori GitHub Public / Folder Rilis (<span className="font-mono-num">latest.yml</span>)
                  </span>
                  <input
                    type="url"
                    value={feedUrlInput}
                    disabled={isBusyUpdater}
                    onChange={(e) => setFeedUrlInput(e.target.value)}
                    onBlur={() => void handleSaveFeedPrefs()}
                    placeholder="https://github.com/username/Nesting-Jember"
                    className="w-full h-9 px-3 text-xs font-mono-num bg-[#141518] border border-[#34373D] rounded text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
                  />
                </label>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isBusyUpdater}
                    onClick={handleCheckUpdates}
                    className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-45 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${
                        updaterStatus.state === 'checking' ? 'animate-spin' : ''
                      }`}
                    />
                    <span>Cek Pembaruan</span>
                  </button>

                  {updaterStatus.runtime === 'electron' &&
                    updaterStatus.state === 'available' && (
                      <button
                        type="button"
                        onClick={handleDownloadUpdate}
                        className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Unduh</span>
                      </button>
                    )}

                  {updaterStatus.runtime === 'electron' &&
                    updaterStatus.state === 'downloaded' && (
                      <button
                        type="button"
                        onClick={handleQuitAndInstall}
                        className="inline-flex items-center gap-1.5 h-9 px-3 text-xs font-medium rounded bg-emerald-600 text-white hover:bg-emerald-500 transition-colors whitespace-nowrap"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Restart &amp; Pasang</span>
                      </button>
                    )}
                </div>
              </div>

              {updaterStatus.state === 'downloading' && (
                <div className="h-1.5 w-full bg-[#141518] rounded overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-150"
                    style={{ width: `${updaterStatus.downloadPercent ?? 0}%` }}
                  />
                </div>
              )}

              {(updaterStatus.state === 'available' || updaterStatus.state === 'downloaded') &&
                updaterStatus.releaseNotes && (
                  <div className="rounded border border-emerald-500/30 bg-emerald-950/20 px-3 py-2 text-[11px] text-emerald-100/90 whitespace-pre-line max-h-28 overflow-y-auto">
                    <div className="font-semibold text-emerald-300 mb-0.5">
                      Catatan Rilis v{updaterStatus.availableVersion}:
                    </div>
                    {updaterStatus.releaseNotes}
                  </div>
                )}

              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pt-1 border-t border-[#2A2D33]">
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={updaterStatus.autoCheckOnStartup}
                    onChange={(e) => void handleSaveFeedPrefs(e.target.checked)}
                    className="accent-sky-500 w-3.5 h-3.5"
                  />
                  <span>Cek pembaruan otomatis saat aplikasi dibuka</span>
                </label>

                <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                  {updaterStatus.state === 'not-available' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  )}
                  <span data-testid="updater-status-message">
                    {updaterStatus.message ||
                      'Siap digunakan pada build installer Windows (.exe).'}
                  </span>
                </span>
              </div>

              <details className="pt-1 border-t border-[#2A2D33] text-[11px] text-slate-400">
                <summary className="cursor-pointer select-none text-slate-300 hover:text-sky-300 transition-colors">
                  Cara rilis &amp; update otomatis lewat GitHub Releases (Public)
                </summary>
                <ol className="mt-2 space-y-1 pl-4 list-decimal text-slate-400 leading-relaxed">
                  <li>
                    Pastikan repositori GitHub bersifat <strong className="text-slate-200">Public</strong>, lalu tempel URL repo (contoh <span className="font-mono-num text-slate-300">https://github.com/username/Nesting-Jember</span>) pada kolom di atas.
                  </li>
                  <li>
                    Setiap kali ada perubahan fitur, naikkan nomor <span className="font-mono-num text-slate-300">version</span> di <span className="font-mono-num text-slate-300">package.json</span> (misal <span className="font-mono-num text-slate-300">1.0.0 → 1.0.1</span>) lalu <span className="font-mono-num text-slate-300">push</span> ke branch <span className="font-mono-num text-slate-300">main</span> atau <span className="font-mono-num text-slate-300">master</span>.
                  </li>
                  <li>
                    GitHub Actions otomatis menerbitkan GitHub Release baru berisi installer <span className="font-mono-num text-slate-300">Setup .exe</span> &amp; <span className="font-mono-num text-slate-300">latest.yml</span>. Di aplikasi PC produksi tinggal klik <strong className="text-slate-200">Cek Pembaruan → Unduh → Restart &amp; Pasang</strong>.
                  </li>
                </ol>
              </details>
            </div>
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
          <div className="flex flex-wrap items-center gap-2">
            {onOpenOnboarding && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenOnboarding();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/60 hover:text-white transition-colors"
              >
                <span>Setup Awal</span>
              </button>
            )}
            {onOpenShopProfiles && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenShopProfiles();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/60 hover:text-white transition-colors"
              >
                <span>Profil Mesin &amp; Toko</span>
              </button>
            )}
            {onOpenManual && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenManual();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#34373D] bg-[#232529] text-slate-200 hover:border-sky-500/60 hover:text-white transition-colors"
              >
                <BookOpen className="w-3.5 h-3.5 text-sky-400" />
                <span>Buku Panduan PDF</span>
              </button>
            )}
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
    </div>
  );
};

