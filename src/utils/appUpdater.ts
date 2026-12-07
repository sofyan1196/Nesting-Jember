import { BRANDING } from '../config/branding';

export type AppUpdateState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'unconfigured'
  | 'error';

export interface AppUpdaterStatus {
  runtime: 'electron' | 'web';
  currentVersion: string;
  state: AppUpdateState;
  availableVersion?: string;
  releaseNotes?: string;
  downloadPercent?: number;
  feedUrl: string;
  autoCheckOnStartup: boolean;
  lastCheckedAt?: number;
  message?: string;
}

export interface UpdaterPreferences {
  feedUrl: string;
  autoCheckOnStartup: boolean;
}

export interface ElectronUpdaterBridge {
  getStatus: () => Promise<AppUpdaterStatus>;
  checkForUpdates: (feedUrlOverride?: string) => Promise<AppUpdaterStatus>;
  downloadUpdate: () => Promise<AppUpdaterStatus>;
  quitAndInstall: () => Promise<{ ok: boolean; reason?: string }>;
  setPreferences: (prefs: Partial<UpdaterPreferences>) => Promise<AppUpdaterStatus>;
  onStatusChange: (cb: (status: AppUpdaterStatus) => void) => () => void;
}

const WEB_UPDATER_PREFS_KEY = 'sofnest_updater_prefs_v1';

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string;
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^v/i, '');
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(cleaned);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] || '',
  };
}

/**
 * Returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string, b: string): number {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return a.localeCompare(b);
  if (pa.major !== pb.major) return pa.major < pb.major ? -1 : 1;
  if (pa.minor !== pb.minor) return pa.minor < pb.minor ? -1 : 1;
  if (pa.patch !== pb.patch) return pa.patch < pb.patch ? -1 : 1;
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease !== pb.prerelease) {
    return pa.prerelease < pb.prerelease ? -1 : 1;
  }
  return 0;
}

export function normalizeUpdateFeedUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return '';
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function resolveUpdateManifestCandidates(rawUrl: string): string[] {
  const cleanUrl = normalizeUpdateFeedUrl(rawUrl);
  if (!cleanUrl) return [];
  try {
    const parsed = new URL(cleanUrl);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);

    if (host === 'github.com' && parts.length >= 2) {
      const owner = parts[0];
      const repo = parts[1].replace(/\.git$/i, '');
      if (/\.(yml|yaml|json)$/i.test(cleanUrl)) {
        return [cleanUrl];
      }
      return [
        `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
        `https://github.com/${owner}/${repo}/releases/latest/download/latest.yml`,
      ];
    }

    if (host === 'api.github.com' && parts[0] === 'repos' && parts.length >= 3) {
      return [cleanUrl];
    }
  } catch {
    // Fallback to generic handling
  }

  if (/\.(yml|yaml|json)$/i.test(cleanUrl)) {
    return [cleanUrl];
  }
  return [`${cleanUrl}/latest.yml`, `${cleanUrl}/update-manifest.json`];
}

export function loadWebUpdaterPrefs(): UpdaterPreferences {
  try {
    const raw = localStorage.getItem(WEB_UPDATER_PREFS_KEY);
    if (!raw) {
      return { feedUrl: '', autoCheckOnStartup: true };
    }
    const parsed = JSON.parse(raw) as Partial<UpdaterPreferences>;
    return {
      feedUrl: typeof parsed.feedUrl === 'string' ? normalizeUpdateFeedUrl(parsed.feedUrl) : '',
      autoCheckOnStartup: parsed.autoCheckOnStartup ?? true,
    };
  } catch {
    return { feedUrl: '', autoCheckOnStartup: true };
  }
}

export function saveWebUpdaterPrefs(prefs: Partial<UpdaterPreferences>): UpdaterPreferences {
  const current = loadWebUpdaterPrefs();
  const next: UpdaterPreferences = {
    feedUrl:
      prefs.feedUrl !== undefined ? normalizeUpdateFeedUrl(prefs.feedUrl) : current.feedUrl,
    autoCheckOnStartup:
      prefs.autoCheckOnStartup !== undefined
        ? Boolean(prefs.autoCheckOnStartup)
        : current.autoCheckOnStartup,
  };
  try {
    localStorage.setItem(WEB_UPDATER_PREFS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}

interface DesktopWindow {
  nestprintDesktop?: {
    isElectron?: boolean;
    updater?: ElectronUpdaterBridge;
  };
}

export function getElectronUpdaterBridge(): ElectronUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const desktop = (window as unknown as DesktopWindow).nestprintDesktop;
  if (!desktop?.isElectron || !desktop.updater) return null;
  return desktop.updater;
}

export function getInitialWebUpdaterStatus(): AppUpdaterStatus {
  const prefs = loadWebUpdaterPrefs();
  return {
    runtime: 'web',
    currentVersion: BRANDING.version,
    state: prefs.feedUrl ? 'idle' : 'unconfigured',
    feedUrl: prefs.feedUrl,
    autoCheckOnStartup: prefs.autoCheckOnStartup,
    message: prefs.feedUrl
      ? 'Siap memeriksa pembaruan dari server rilis.'
      : 'Tempel URL repo GitHub publik (contoh: https://github.com/username/Nesting-Jember) untuk cek pembaruan Windows .exe.',
  };
}

export function parseUpdateManifestResponse(
  rawText: string,
  currentVersion: string
): { version: string; releaseNotes?: string; hasUpdate: boolean } | null {
  const text = String(rawText || '').trim();
  if (!text) return null;

  // JSON manifest format ({ version, notes/releaseNotes })
  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text) as {
        version?: string;
        tag_name?: string;
        notes?: string;
        releaseNotes?: string;
        body?: string;
      };
      const ver = String(json.version || json.tag_name || '')
        .trim()
        .replace(/^v/i, '');
      if (!parseSemver(ver)) return null;
      return {
        version: ver,
        releaseNotes: json.releaseNotes || json.notes || json.body,
        hasUpdate: compareSemver(currentVersion, ver) < 0,
      };
    } catch {
      return null;
    }
  }

  // electron-builder latest.yml format ("version: 1.0.1")
  const verMatch = /^version:\s*['"]?([^\r\n'"]+)['"]?/m.exec(text);
  if (!verMatch) return null;
  const ver = verMatch[1].trim().replace(/^v/i, '');
  if (!parseSemver(ver)) return null;
  const notesMatch = /^releaseNotes:\s*\|?\s*\r?\n([\s\S]*?)(?:\r?\n[a-zA-Z0-9_-]+:|\s*$)/m.exec(
    text
  );
  return {
    version: ver,
    releaseNotes: notesMatch ? notesMatch[1].trim() : undefined,
    hasUpdate: compareSemver(currentVersion, ver) < 0,
  };
}
