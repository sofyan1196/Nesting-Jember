import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { BRANDING } from '../config/branding';
import { BrandLogo } from './BrandLogo';

interface SplashScreenProps {
  isAppReady: boolean;
  onFinished: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ isAppReady, onFinished }) => {
  const prefersReducedMotion = useReducedMotion();
  const [minDelayElapsed, setMinDelayElapsed] = useState(false);
  const [forceDismiss, setForceDismiss] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [progress, setProgress] = useState(18);

  // Brief non-blocking minimum display window for smooth brand presentation
  useEffect(() => {
    const minMs = prefersReducedMotion ? 220 : 1050;
    const minTimer = window.setTimeout(() => {
      setMinDelayElapsed(true);
    }, minMs);

    // Safety guard so splash never hangs even if storage is slow
    const safetyTimer = window.setTimeout(() => {
      setForceDismiss(true);
    }, 2600);

    return () => {
      window.clearTimeout(minTimer);
      window.clearTimeout(safetyTimer);
    };
  }, [prefersReducedMotion]);

  // Smooth loading progress bar tied to real readiness
  useEffect(() => {
    if (isAppReady || forceDismiss) {
      setProgress(100);
      return;
    }
    const stepTimer = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 86) return prev;
        return prev + Math.max(2, Math.round((88 - prev) * 0.18));
      });
    }, 110);
    return () => window.clearInterval(stepTimer);
  }, [isAppReady, forceDismiss]);

  useEffect(() => {
    if ((isAppReady && minDelayElapsed) || forceDismiss) {
      setProgress(100);
      const exitDelay = prefersReducedMotion ? 60 : 180;
      const timer = window.setTimeout(() => {
        setIsExiting(true);
      }, exitDelay);
      return () => window.clearTimeout(timer);
    }
  }, [isAppReady, minDelayElapsed, forceDismiss, prefersReducedMotion]);

  return (
    <AnimatePresence onExitComplete={onFinished}>
      {!isExiting && (
        <motion.div
          key="sofnest-splash"
          role="dialog"
          aria-modal="false"
          aria-label={`Memuat ${BRANDING.name}`}
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{
            opacity: 0,
            scale: prefersReducedMotion ? 1 : 1.015,
            transition: {
              duration: prefersReducedMotion ? 0.15 : 0.36,
              ease: [0.22, 1, 0.36, 1],
            },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#141518] text-[#F1F5F9] select-none overflow-hidden"
        >
          {/* Subtle industrial pre-press alignment crosshairs & radial depth */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 44%, rgba(14, 165, 233, 0.08) 0%, rgba(20, 21, 24, 0) 58%)',
            }}
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-gradient-to-r from-transparent via-[#34373D]/45 to-transparent"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-gradient-to-b from-transparent via-[#34373D]/45 to-transparent"
          />

          {/* Corner pre-press crop marks */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-6 left-6 w-5 h-5 border-t border-l border-[#34373D]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-6 right-6 w-5 h-5 border-t border-r border-[#34373D]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-6 left-6 w-5 h-5 border-b border-l border-[#34373D]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute bottom-6 right-6 w-5 h-5 border-b border-r border-[#34373D]"
          />

          {/* Main Brand Centerpiece */}
          <motion.div
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.4, ease: [0.22, 1, 0.36, 1] }}
            className="relative z-10 flex flex-col items-center text-center px-6 max-w-md w-full"
          >
            <div className="relative mb-5">
              <div
                aria-hidden="true"
                className="absolute -inset-3 rounded-2xl bg-sky-500/10 blur-xl"
              />
              <BrandLogo size="xl" className="relative shadow-2xl" />
            </div>

            <h1 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-slate-50">
              {BRANDING.name}
            </h1>

            <p className="mt-1.5 text-[11px] font-semibold tracking-[0.22em] text-sky-400 uppercase">
              {BRANDING.tagline}
            </p>

            {/* Smooth industrial loading bar */}
            <div className="mt-8 w-64 sm:w-72">
              <div className="h-[3px] w-full rounded-full bg-[#232529] border border-[#34373D]/70 overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-sky-600 via-sky-400 to-cyan-300 transition-[width] duration-200 ease-out"
                  style={{ width: `${progress}%` }}
                />
              </div>

              <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {isAppReady ? 'Ruang kerja siap' : 'Menyiapkan ruang kerja...'}
                </span>
                <span className="font-mono-num text-slate-300">
                  v{BRANDING.version}
                </span>
              </div>
            </div>
          </motion.div>

          {/* Bottom Developer Credit */}
          <motion.footer
            initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: prefersReducedMotion ? 0.1 : 0.45, delay: 0.1 }}
            className="absolute bottom-7 inset-x-0 flex flex-col items-center gap-1 text-center px-4"
          >
            <p className="text-xs font-medium text-slate-300">
              {BRANDING.developer.creditLine}
            </p>
            <p className="text-[11px] text-slate-500">
              {BRANDING.copyright}
            </p>
          </motion.footer>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
