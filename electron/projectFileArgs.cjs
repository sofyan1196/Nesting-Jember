const path = require('path');

/**
 * Checks whether a path has a .nestprint (or .json) project extension.
 */
function isNestPrintExtension(filePath) {
  if (typeof filePath !== 'string') return false;
  const trimmed = filePath.trim().replace(/^"+|"+$/g, '');
  if (!trimmed) return false;
  const ext = path.extname(trimmed).toLowerCase();
  return ext === '.nestprint' || ext === '.json';
}

/**
 * Extracts the first valid existing .nestprint (or .json) project file path from CLI argv.
 * Skips executable path (argv[0]), Electron flags (--...), and non-file arguments.
 */
function extractProjectFilePathFromArgv(argv, isExistingFile) {
  if (!Array.isArray(argv) || typeof isExistingFile !== 'function') return null;

  let jsonFallback = null;

  for (let i = 1; i < argv.length; i++) {
    const raw = argv[i];
    if (typeof raw !== 'string') continue;
    const cleaned = raw.trim().replace(/^"+|"+$/g, '');
    if (!cleaned || cleaned.startsWith('-')) continue;
    if (cleaned === '.' || cleaned === '..') continue;
    const lower = cleaned.toLowerCase();
    if (
      lower.endsWith('electron.exe') ||
      lower.endsWith('main.cjs') ||
      lower.endsWith('package.json') ||
      lower.endsWith('tsconfig.json')
    ) {
      continue;
    }
    if (!isNestPrintExtension(cleaned)) continue;

    // On Windows/POSIX, keep UNC paths intact while normalizing relative paths
    const candidate =
      cleaned.startsWith('\\\\') || /^[a-zA-Z]:[\\/]/.test(cleaned)
        ? cleaned
        : path.resolve(cleaned);

    if (isExistingFile(candidate)) {
      if (lower.endsWith('.nestprint')) {
        return candidate;
      }
      if (!jsonFallback) {
        jsonFallback = candidate;
      }
    }
  }

  return jsonFallback;
}

module.exports = {
  isNestPrintExtension,
  extractProjectFilePathFromArgv,
};
