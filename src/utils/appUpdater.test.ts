import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSemver,
  normalizeUpdateFeedUrl,
  parseUpdateManifestResponse,
  resolveUpdateManifestCandidates,
} from './appUpdater';

test('compareSemver orders versions accurately', () => {
  assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
  assert.equal(compareSemver('1.0.0', '1.0.1'), -1);
  assert.equal(compareSemver('1.2.0', '1.10.0'), -1);
  assert.equal(compareSemver('v2.0.0', '1.9.9'), 1);
  assert.equal(compareSemver('1.0.0-beta.1', '1.0.0'), -1);
});

test('normalizeUpdateFeedUrl rejects invalid schemes and strips trailing slashes', () => {
  assert.equal(
    normalizeUpdateFeedUrl('https://updates.example.com/win/ '),
    'https://updates.example.com/win'
  );
  assert.equal(normalizeUpdateFeedUrl('ftp://invalid.example.com'), '');
  assert.equal(normalizeUpdateFeedUrl('not a url'), '');
});

test('resolveUpdateManifestCandidates handles GitHub repo, API, and generic hosts', () => {
  assert.deepEqual(
    resolveUpdateManifestCandidates('https://github.com/sofyanhadi/sofnest/releases'),
    [
      'https://api.github.com/repos/sofyanhadi/sofnest/releases/latest',
      'https://github.com/sofyanhadi/sofnest/releases/latest/download/latest.yml',
    ]
  );
  assert.deepEqual(
    resolveUpdateManifestCandidates('https://api.github.com/repos/sofyanhadi/sofnest/releases/latest'),
    ['https://api.github.com/repos/sofyanhadi/sofnest/releases/latest']
  );
  assert.deepEqual(
    resolveUpdateManifestCandidates('https://rilis.toko.com/win/'),
    [
      'https://rilis.toko.com/win/latest.yml',
      'https://rilis.toko.com/win/update-manifest.json',
    ]
  );
});

test('parseUpdateManifestResponse parses electron-builder latest.yml and JSON feeds', () => {
  const yml = `version: 1.2.0\nfiles:\n  - url: SofNest Studio Setup 1.2.0.exe\nreleaseDate: '2026-12-07T10:00:00.000Z'\n`;
  const parsedYml = parseUpdateManifestResponse(yml, '1.0.0');
  assert.ok(parsedYml);
  assert.equal(parsedYml.version, '1.2.0');
  assert.equal(parsedYml.hasUpdate, true);

  const json = JSON.stringify({
    version: '1.0.0',
    releaseNotes: 'Sudah terbaru',
  });
  const parsedJson = parseUpdateManifestResponse(json, '1.0.0');
  assert.ok(parsedJson);
  assert.equal(parsedJson.hasUpdate, false);
});
