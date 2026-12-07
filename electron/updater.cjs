const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');

function parseSemver(raw) {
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

function compareSemver(a, b) {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) return String(a).localeCompare(String(b));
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

function normalizeFeedUrl(rawUrl) {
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

function resolveReleaseFeedTargets(rawUrl) {
  const cleanUrl = normalizeFeedUrl(rawUrl);
  if (!cleanUrl) {
    return { genericBaseUrl: '', github: null, candidates: [] };
  }
  try {
    const parsed = new URL(cleanUrl);
    const host = parsed.hostname.toLowerCase();
    const parts = parsed.pathname.split('/').filter(Boolean);

    if (host === 'github.com' && parts.length >= 2) {
      const owner = parts[0];
      const repo = parts[1].replace(/\.git$/i, '');
      const genericBase = `https://github.com/${owner}/${repo}/releases/latest/download`;
      if (/\.(yml|yaml|json)$/i.test(cleanUrl)) {
        return {
          genericBaseUrl: genericBase,
          github: { owner, repo },
          candidates: [cleanUrl],
        };
      }
      return {
        genericBaseUrl: genericBase,
        github: { owner, repo },
        candidates: [
          `${genericBase}/latest.yml`,
          `https://api.github.com/repos/${owner}/${repo}/releases/latest`,
        ],
      };
    }

    if (host === 'api.github.com' && parts[0] === 'repos' && parts.length >= 3) {
      const owner = parts[1];
      const repo = parts[2];
      return {
        genericBaseUrl: `https://github.com/${owner}/${repo}/releases/latest/download`,
        github: { owner, repo },
        candidates: [cleanUrl],
      };
    }
  } catch {
    // Fallback to generic URL handling
  }

  if (/\.(yml|yaml|json)$/i.test(cleanUrl)) {
    return {
      genericBaseUrl: cleanUrl.replace(/\/[^/]+$/, ''),
      github: null,
      candidates: [cleanUrl],
    };
  }

  return {
    genericBaseUrl: cleanUrl,
    github: null,
    candidates: [`${cleanUrl}/latest.yml`, `${cleanUrl}/update-manifest.json`],
  };
}

function resolveRelativeDownloadUrl(rawDownloadUrl, baseUrl) {
  if (!rawDownloadUrl || !baseUrl || /^https?:\/\//i.test(rawDownloadUrl)) {
    return rawDownloadUrl;
  }
  try {
    const effectiveBase =
      /\.(yml|yaml|json)$/i.test(baseUrl) || baseUrl.endsWith('/')
        ? baseUrl
        : `${baseUrl}/`;
    return new URL(rawDownloadUrl, effectiveBase).toString();
  } catch {
    return rawDownloadUrl;
  }
}

function parseReleaseFeedText(rawText, currentVersion, baseUrl) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  if (text.startsWith('{')) {
    try {
      const json = JSON.parse(text);
      const ver = String(json.version || json.tag_name || '')
        .trim()
        .replace(/^v/i, '');
      if (!parseSemver(ver)) return null;
      let downloadUrl = json.downloadUrl || json.url || '';
      if (!downloadUrl && Array.isArray(json.assets)) {
        const exeAssets = json.assets.filter(
          (a) =>
            a &&
            typeof a.name === 'string' &&
            /\.exe$/i.test(a.name) &&
            typeof a.browser_download_url === 'string' &&
            a.browser_download_url.length > 0
        );
        const preferredExe =
          exeAssets.find((a) => /(setup|installer)/i.test(a.name) && !/portable/i.test(a.name)) ||
          exeAssets.find((a) => !/portable/i.test(a.name)) ||
          exeAssets[0];
        if (preferredExe) {
          downloadUrl = preferredExe.browser_download_url;
        }
      }
      downloadUrl = resolveRelativeDownloadUrl(downloadUrl, baseUrl);
      return {
        version: ver,
        releaseNotes: json.releaseNotes || json.notes || json.body || '',
        downloadUrl,
        hasUpdate: compareSemver(currentVersion, ver) < 0,
      };
    } catch {
      return null;
    }
  }

  const verMatch = /^version:\s*['"]?([^\r\n'"]+)['"]?/m.exec(text);
  if (!verMatch) return null;
  const ver = verMatch[1].trim().replace(/^v/i, '');
  if (!parseSemver(ver)) return null;
  const pathMatch = /^(?:path|url):\s*['"]?([^\r\n'"]+)['"]?/m.exec(text);
  const downloadUrl = resolveRelativeDownloadUrl(
    pathMatch ? pathMatch[1].trim() : '',
    baseUrl
  );
  const multiNotesMatch = /^releaseNotes:\s*\|?\s*\r?\n([\s\S]*?)(?:\r?\n[a-zA-Z0-9_-]+:|\s*$)/m.exec(
    text
  );
  const inlineNotesMatch = /^releaseNotes:\s*['"]?([^\r\n|'"]+)['"]?/m.exec(text);
  const releaseNotes = multiNotesMatch
    ? multiNotesMatch[1].trim()
    : inlineNotesMatch
      ? inlineNotesMatch[1].trim()
      : '';
  return {
    version: ver,
    releaseNotes,
    downloadUrl,
    hasUpdate: compareSemver(currentVersion, ver) < 0,
  };
}

function fetchTextUrl(targetUrl, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    let parsed;
    try {
      parsed = new URL(targetUrl);
    } catch {
      reject(new Error('URL server update tidak valid.'));
      return;
    }
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed,
      {
        headers: {
          'User-Agent': 'SofNest-Studio-Updater',
          Accept: 'application/json, text/yaml, text/plain, */*',
        },
        timeout: 12000,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          resolve(fetchTextUrl(nextUrl, redirectsLeft - 1));
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`Server merespons HTTP ${res.statusCode || 0}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (body.length < 1024 * 1024) body += chunk;
        });
        res.on('end', () => resolve(body));
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Koneksi cek update timeout.'));
    });
    req.on('error', reject);
  });
}

function downloadFileWithProgress(targetUrl, destFilePath, onPercent, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(targetUrl);
    const client = parsed.protocol === 'https:' ? https : http;
    const req = client.get(
      parsed,
      {
        headers: { 'User-Agent': 'SofNest-Studio-Updater' },
        timeout: 30000,
      },
      (res) => {
        if (
          res.statusCode &&
          res.statusCode >= 300 &&
          res.statusCode < 400 &&
          res.headers.location &&
          redirectsLeft > 0
        ) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          resolve(downloadFileWithProgress(nextUrl, destFilePath, onPercent, redirectsLeft - 1));
          return;
        }
        if (!res.statusCode || res.statusCode < 200 || res.statusCode >= 300) {
          res.resume();
          reject(new Error(`Gagal mengunduh installer (HTTP ${res.statusCode || 0}).`));
          return;
        }
        const totalBytes = Number(res.headers['content-length'] || 0);
        let received = 0;
        const out = fs.createWriteStream(destFilePath);
        res.on('data', (chunk) => {
          received += chunk.length;
          if (totalBytes > 0) {
            onPercent(Math.min(99, Math.round((received / totalBytes) * 100)));
          }
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            onPercent(100);
            resolve(destFilePath);
          });
        });
        out.on('error', (err) => {
          out.close(() => {
            fs.unlink(destFilePath, () => {});
            reject(err);
          });
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Unduhan installer timeout.')));
    req.on('error', reject);
  });
}

function createDesktopUpdaterController({ app, shell, getMainWindow }) {
  const currentVersion = app.getVersion();
  const configPath = path.join(app.getPath('userData'), 'updater-config.json');

  let prefs = {
    feedUrl: '',
    autoCheckOnStartup: true,
  };

  try {
    const raw = fs.readFileSync(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (typeof parsed.feedUrl === 'string') {
      prefs.feedUrl = normalizeFeedUrl(parsed.feedUrl);
    }
    if (typeof parsed.autoCheckOnStartup === 'boolean') {
      prefs.autoCheckOnStartup = parsed.autoCheckOnStartup;
    }
  } catch {
    // First launch
  }

  function savePrefs() {
    try {
      fs.mkdirSync(app.getPath('userData'), { recursive: true });
      fs.writeFileSync(configPath, JSON.stringify(prefs, null, 2), 'utf8');
    } catch {
      // Ignore config write failures
    }
  }

  let nativeAutoUpdater = null;
  try {
    const mod = require('electron-updater');
    if (mod && mod.autoUpdater) {
      nativeAutoUpdater = mod.autoUpdater;
      nativeAutoUpdater.autoDownload = false;
      nativeAutoUpdater.autoInstallOnAppQuit = true;
    }
  } catch {
    nativeAutoUpdater = null;
  }

  let pendingInstallerPath = null;
  let pendingDownloadUrl = '';
  let status = {
    runtime: 'electron',
    currentVersion,
    state: prefs.feedUrl ? 'idle' : 'unconfigured',
    feedUrl: prefs.feedUrl,
    autoCheckOnStartup: prefs.autoCheckOnStartup,
    message: prefs.feedUrl
      ? 'Auto-Updater siap memeriksa pembaruan.'
      : 'Atur URL server rilis (GitHub Releases / hosting) untuk mengaktifkan Auto-Updater.',
  };

  function broadcast(nextPatch) {
    status = {
      ...status,
      ...nextPatch,
      runtime: 'electron',
      currentVersion,
      feedUrl: prefs.feedUrl,
      autoCheckOnStartup: prefs.autoCheckOnStartup,
    };
    const win = getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('nestprint:updater-status', status);
    }
    return status;
  }

  if (nativeAutoUpdater) {
    nativeAutoUpdater.on('checking-for-update', () => {
      broadcast({ state: 'checking', message: 'Memeriksa versi terbaru...' });
    });
    nativeAutoUpdater.on('update-available', (info) => {
      broadcast({
        state: 'available',
        availableVersion: info.version,
        releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
        lastCheckedAt: Date.now(),
        message: `Tersedia versi baru v${info.version}.`,
      });
    });
    nativeAutoUpdater.on('update-not-available', () => {
      broadcast({
        state: 'not-available',
        availableVersion: undefined,
        lastCheckedAt: Date.now(),
        message: `Aplikasi sudah versi terbaru (v${currentVersion}).`,
      });
    });
    nativeAutoUpdater.on('download-progress', (prog) => {
      broadcast({
        state: 'downloading',
        downloadPercent: Math.round(prog.percent || 0),
        message: `Mengunduh pembaruan (${Math.round(prog.percent || 0)}%)...`,
      });
    });
    nativeAutoUpdater.on('update-downloaded', (info) => {
      broadcast({
        state: 'downloaded',
        availableVersion: info.version,
        downloadPercent: 100,
        message: `Versi v${info.version} selesai diunduh dan siap dipasang.`,
      });
    });
    nativeAutoUpdater.on('error', (err) => {
      broadcast({
        state: 'error',
        message: err?.message || 'Gagal memeriksa pembaruan.',
      });
    });
  }

  async function checkForUpdates(feedUrlOverride) {
    if (typeof feedUrlOverride === 'string') {
      prefs.feedUrl = normalizeFeedUrl(feedUrlOverride);
      savePrefs();
    }
    if (!prefs.feedUrl) {
      return broadcast({
        state: 'unconfigured',
        message: 'Tempel URL repo GitHub publik terlebih dahulu (contoh: https://github.com/username/Nesting-Jember).',
      });
    }

    const resolved = resolveReleaseFeedTargets(prefs.feedUrl);

    if (nativeAutoUpdater && app.isPackaged) {
      try {
        if (resolved.github) {
          nativeAutoUpdater.setFeedURL({
            provider: 'github',
            owner: resolved.github.owner,
            repo: resolved.github.repo,
          });
        } else {
          nativeAutoUpdater.setFeedURL({
            provider: 'generic',
            url: resolved.genericBaseUrl || prefs.feedUrl,
          });
        }
        broadcast({ state: 'checking', message: 'Menghubungi server pembaruan...' });
        await nativeAutoUpdater.checkForUpdates();
        return status;
      } catch (err) {
        return broadcast({
          state: 'error',
          lastCheckedAt: Date.now(),
          message: err?.message || 'Gagal memeriksa pembaruan.',
        });
      }
    }

    // Fallback pure Node HTTPS feed checker (supports latest.yml, update-manifest.json, or GitHub Releases API)
    broadcast({ state: 'checking', message: 'Memeriksa feed rilis...' });
    const candidates = resolved.candidates;

    let lastErr = null;
    for (const candidateUrl of candidates) {
      try {
        const raw = await fetchTextUrl(candidateUrl);
        const parsed = parseReleaseFeedText(raw, currentVersion, candidateUrl);
        if (!parsed) continue;
        pendingDownloadUrl = parsed.downloadUrl || '';
        if (parsed.hasUpdate) {
          return broadcast({
            state: 'available',
            availableVersion: parsed.version,
            releaseNotes: parsed.releaseNotes,
            lastCheckedAt: Date.now(),
            message: `Versi baru v${parsed.version} tersedia (saat ini v${currentVersion}).`,
          });
        }
        return broadcast({
          state: 'not-available',
          availableVersion: undefined,
          lastCheckedAt: Date.now(),
          message: `Aplikasi sudah versi terbaru (v${currentVersion}).`,
        });
      } catch (err) {
        lastErr = err;
      }
    }

    return broadcast({
      state: 'error',
      lastCheckedAt: Date.now(),
      message:
        lastErr?.message || 'Tidak dapat membaca latest.yml atau manifest JSON dari URL rilis.',
    });
  }

  async function downloadUpdate() {
    if (nativeAutoUpdater && app.isPackaged) {
      broadcast({ state: 'downloading', downloadPercent: 0, message: 'Memulai unduhan...' });
      await nativeAutoUpdater.downloadUpdate();
      return status;
    }

    if (!pendingDownloadUrl) {
      return broadcast({
        state: 'error',
        message: 'URL file installer .exe tidak ditemukan di manifest rilis.',
      });
    }

    const safeFileName = `SofNest-Studio-Update-${status.availableVersion || 'latest'}.exe`;
    const destPath = path.join(app.getPath('temp'), safeFileName);
    broadcast({
      state: 'downloading',
      downloadPercent: 0,
      message: 'Mengunduh installer pembaruan...',
    });
    try {
      await downloadFileWithProgress(pendingDownloadUrl, destPath, (pct) => {
        broadcast({
          state: 'downloading',
          downloadPercent: pct,
          message: `Mengunduh installer (${pct}%)...`,
        });
      });
      pendingInstallerPath = destPath;
      return broadcast({
        state: 'downloaded',
        downloadPercent: 100,
        message: 'Installer pembaruan siap dipasang. Klik Restart & Pasang.',
      });
    } catch (err) {
      return broadcast({
        state: 'error',
        message: err?.message || 'Gagal mengunduh file pembaruan.',
      });
    }
  }

  async function quitAndInstall() {
    if (nativeAutoUpdater && app.isPackaged) {
      setImmediate(() => nativeAutoUpdater.quitAndInstall());
      return { ok: true };
    }
    if (pendingInstallerPath && fs.existsSync(pendingInstallerPath)) {
      const openErr = await shell.openPath(pendingInstallerPath);
      if (openErr) {
        return { ok: false, reason: openErr };
      }
      setTimeout(() => app.quit(), 400);
      return { ok: true };
    }
    return { ok: false, reason: 'File pembaruan belum selesai diunduh.' };
  }

  function setPreferences(patch) {
    if (patch && typeof patch.feedUrl === 'string') {
      prefs.feedUrl = normalizeFeedUrl(patch.feedUrl);
    }
    if (patch && typeof patch.autoCheckOnStartup === 'boolean') {
      prefs.autoCheckOnStartup = patch.autoCheckOnStartup;
    }
    savePrefs();
    return broadcast({
      state: prefs.feedUrl ? (status.state === 'unconfigured' ? 'idle' : status.state) : 'unconfigured',
      message: prefs.feedUrl
        ? 'Pengaturan Auto-Updater disimpan.'
        : 'URL server rilis dikosongkan.',
    });
  }

  function getStatus() {
    return status;
  }

  function scheduleStartupCheck() {
    if (!prefs.autoCheckOnStartup || !prefs.feedUrl) return;
    setTimeout(() => {
      checkForUpdates().catch(() => {});
    }, 3500);
  }

  return {
    getStatus,
    checkForUpdates,
    downloadUpdate,
    quitAndInstall,
    setPreferences,
    scheduleStartupCheck,
  };
}

module.exports = {
  compareSemver,
  normalizeFeedUrl,
  resolveReleaseFeedTargets,
  parseReleaseFeedText,
  createDesktopUpdaterController,
};
