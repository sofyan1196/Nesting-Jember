import React, { useEffect, useState } from 'react';
import { MonitorDown } from 'lucide-react';
import { isElectronDesktop } from '../utils/hotFolderBridge';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

export const PWAInstallButton: React.FC = () => {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [showWindowsTip, setShowWindowsTip] = useState(false);
  const runningInDesktopExe = isElectronDesktop();

  useEffect(() => {
    if (runningInDesktopExe) return;
    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true;
    setIsInstalled(isStandalone);

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };

    const handleAppInstalled = () => {
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, [runningInDesktopExe]);

  if (runningInDesktopExe || isInstalled) return null;

  const handleClick = async () => {
    if (deferredPrompt) {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === 'accepted') {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
      return;
    }
    setShowWindowsTip((prev) => !prev);
  };

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={handleClick}
        className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-md border border-[#34373D] bg-[#2A2D32] text-slate-200 hover:bg-[#32363D] hover:text-white transition-colors whitespace-nowrap"
      >
        <MonitorDown className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span>{deferredPrompt ? 'Pasang Aplikasi Windows' : 'Mode Desktop Windows'}</span>
      </button>
      {showWindowsTip && !deferredPrompt && (
        <p className="text-[11px] leading-relaxed text-slate-400 px-1">
          Di Chrome/Edge Windows, klik ikon instalasi di bilah alamat kanan atas untuk
          menjalankan NestPrint Studio sebagai jendela aplikasi Windows mandiri.
        </p>
      )}
    </div>
  );
};
