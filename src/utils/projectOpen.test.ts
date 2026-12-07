import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  buildProjectFilename,
  normalizeDateKey,
  validateProjectPayloadText,
} from './workspaceStorage';

const require = createRequire(import.meta.url);
const {
  isNestPrintExtension,
  extractProjectFilePathFromArgv,
} = require('../../electron/projectFileArgs.cjs') as {
  isNestPrintExtension: (filePath: unknown) => boolean;
  extractProjectFilePathFromArgv: (
    argv: unknown,
    isExistingFile: (p: string) => boolean
  ) => string | null;
};

test('isNestPrintExtension recognizes .nestprint and .json case-insensitively', () => {
  assert.equal(isNestPrintExtension('Z:\\Panel print\\Order.nestprint'), true);
  assert.equal(isNestPrintExtension('"Z:\\Panel print\\Order.NESTPRINT"'), true);
  assert.equal(isNestPrintExtension('backup.json'), true);
  assert.equal(isNestPrintExtension('design.png'), false);
  assert.equal(isNestPrintExtension(''), false);
  assert.equal(isNestPrintExtension(null), false);
});

test('extractProjectFilePathFromArgv extracts mapped Windows drive path and ignores flags', () => {
  const target =
    'Z:\\Panel print\\2026\\Desember\\07.12.2026\\DTF\\2026-12-07\\2026-12-07_Order_DTF_2026-12-07.nestprint';
  const argv = [
    'C:\\Program Files\\SofNest Studio\\SofNest Studio.exe',
    '--allow-file-access-from-files',
    `"${target}"`,
  ];

  const found = extractProjectFilePathFromArgv(argv, (p) => p === target);
  assert.equal(found, target);
});

test('extractProjectFilePathFromArgv preserves UNC network share paths', () => {
  const uncTarget =
    '\\\\MYCLOUD-0DESVP\\Panel print\\2026\\Desember\\2026-12-07_Order.nestprint';
  const argv = ['SofNest Studio.exe', uncTarget];

  const found = extractProjectFilePathFromArgv(argv, (p) => p === uncTarget);
  assert.equal(found, uncTarget);
});

test('extractProjectFilePathFromArgv prefers .nestprint over .json and skips config json files', () => {
  const existing = new Set([
    '/app/package.json',
    '/app/tsconfig.json',
    '/tmp/fallback.json',
    '/tmp/order.nestprint',
  ]);
  const found = extractProjectFilePathFromArgv(
    ['electron.exe', '/app/package.json', '/tmp/fallback.json', '/tmp/order.nestprint'],
    (p) => existing.has(p)
  );
  assert.equal(found, '/tmp/order.nestprint');

  const onlyConfig = extractProjectFilePathFromArgv(
    ['electron.exe', '/app/package.json', '/app/tsconfig.json'],
    (p) => existing.has(p)
  );
  assert.equal(onlyConfig, null);
});

test('extractProjectFilePathFromArgv returns null when target file does not exist', () => {
  const found = extractProjectFilePathFromArgv(
    ['SofNest Studio.exe', 'Z:\\Missing\\order.nestprint'],
    () => false
  );
  assert.equal(found, null);
});

test('validateProjectPayloadText parses valid payload and strips UTF-8 BOM', () => {
  const sample = JSON.stringify({
    format: 'nestprint_project_v1',
    name: 'Order_DTF_2026-12-07',
    projectDate: '2026-12-07',
    savedAt: 1733560000000,
    assets: [],
    placedItems: [],
  });

  const parsed = validateProjectPayloadText(`\uFEFF  ${sample}  `);
  assert.equal(parsed.format, 'nestprint_project_v1');
  assert.equal(parsed.name, 'Order_DTF_2026-12-07');
  assert.deepEqual(parsed.assets, []);
});

test('validateProjectPayloadText rejects invalid JSON or wrong project format', () => {
  assert.throws(() => validateProjectPayloadText('{broken json'), /rusak|valid/i);
  assert.throws(
    () => validateProjectPayloadText(JSON.stringify({ format: 'other_v1', assets: [] })),
    /tidak dikenali/i
  );
});

test('buildProjectFilename and normalizeDateKey keep date-prefixed .nestprint naming', () => {
  assert.equal(normalizeDateKey('2026-12-07'), '2026-12-07');
  assert.equal(
    buildProjectFilename('Order DTF 2026-12-07', '2026-12-07'),
    '2026-12-07_Order_DTF_2026-12-07.nestprint'
  );
});
