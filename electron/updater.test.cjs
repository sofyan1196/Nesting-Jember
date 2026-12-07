const test = require('node:test');
const assert = require('node:assert/strict');
const {
  compareSemver,
  normalizeFeedUrl,
  resolveReleaseFeedTargets,
  parseReleaseFeedText,
} = require('./updater.cjs');

test('electron updater semver & latest.yml resolution works with relative installer path', () => {
  assert.equal(compareSemver('1.0.0', '1.1.0'), -1);
  assert.equal(
    normalizeFeedUrl('https://cdn.example.com/releases/win///'),
    'https://cdn.example.com/releases/win'
  );

  const yml = [
    'version: 1.3.2',
    'path: SofNest Studio Setup 1.3.2.exe',
    'releaseNotes: |',
    '  Perbaikan strip render 3 meter',
  ].join('\n');

  const parsed = parseReleaseFeedText(
    yml,
    '1.0.0',
    'https://cdn.example.com/releases/win/latest.yml'
  );
  assert.ok(parsed);
  assert.equal(parsed.version, '1.3.2');
  assert.equal(parsed.hasUpdate, true);
  assert.equal(
    parsed.downloadUrl,
    'https://cdn.example.com/releases/win/SofNest%20Studio%20Setup%201.3.2.exe'
  );
});

test('electron updater resolves GitHub repository and Releases URLs automatically', () => {
  const fromRepo = resolveReleaseFeedTargets('https://github.com/sofyanhadi/sofnest-studio');
  assert.deepEqual(fromRepo.github, { owner: 'sofyanhadi', repo: 'sofnest-studio' });
  assert.equal(
    fromRepo.genericBaseUrl,
    'https://github.com/sofyanhadi/sofnest-studio/releases/latest/download'
  );
  assert.deepEqual(fromRepo.candidates, [
    'https://github.com/sofyanhadi/sofnest-studio/releases/latest/download/latest.yml',
    'https://api.github.com/repos/sofyanhadi/sofnest-studio/releases/latest',
  ]);

  const fromApi = resolveReleaseFeedTargets(
    'https://api.github.com/repos/sofyanhadi/sofnest-studio/releases/latest'
  );
  assert.deepEqual(fromApi.candidates, [
    'https://api.github.com/repos/sofyanhadi/sofnest-studio/releases/latest',
  ]);
});

test('electron updater parses GitHub Releases style JSON payload', () => {
  const ghJson = JSON.stringify({
    tag_name: 'v2.0.0',
    body: 'Rilis mayor',
    assets: [
      {
        name: 'SofNest Studio Setup 2.0.0.exe',
        browser_download_url: 'https://github.com/org/repo/releases/download/v2.0.0/setup.exe',
      },
    ],
  });
  const parsed = parseReleaseFeedText(ghJson, '1.5.0', 'https://api.github.com');
  assert.ok(parsed);
  assert.equal(parsed.version, '2.0.0');
  assert.equal(parsed.hasUpdate, true);
  assert.equal(
    parsed.downloadUrl,
    'https://github.com/org/repo/releases/download/v2.0.0/setup.exe'
  );
});

test('electron updater prioritizes Setup installer over Portable EXE in GitHub Releases assets', () => {
  const ghJson = JSON.stringify({
    tag_name: 'v2.1.0',
    body: 'Tambah auto-release',
    assets: [
      {
        name: 'SofNest-Studio-Portable-2.1.0.exe',
        browser_download_url:
          'https://github.com/org/Nesting-Jember/releases/download/v2.1.0/SofNest-Studio-Portable-2.1.0.exe',
      },
      {
        name: 'SofNest-Studio-Setup-2.1.0.exe',
        browser_download_url:
          'https://github.com/org/Nesting-Jember/releases/download/v2.1.0/SofNest-Studio-Setup-2.1.0.exe',
      },
    ],
  });
  const parsed = parseReleaseFeedText(ghJson, '1.0.0', 'https://api.github.com');
  assert.ok(parsed);
  assert.equal(parsed.version, '2.1.0');
  assert.equal(
    parsed.downloadUrl,
    'https://github.com/org/Nesting-Jember/releases/download/v2.1.0/SofNest-Studio-Setup-2.1.0.exe'
  );
});
