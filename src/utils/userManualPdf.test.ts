import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BRANDING } from '../config/branding';
import {
  MANUAL_CHAPTERS,
  MANUAL_SHORTCUTS,
  MANUAL_WORKSPACE_BUTTON_ZONES,
  SOFTWARE_COMPARISON_ROWS,
  type ManualDiagramId,
} from './userManualContent';
import { MANUAL_DIAGRAM_SPECS } from './userManualDiagrams';
import { buildUserManualPdf, sanitizePdfText } from './userManualPdf';

// Minimal 1x1 transparent PNG data URL for testing image embedding inside Node
const SAMPLE_PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('User manual content defines all 6 chapters, 5 UI button zones, competitor matrix rows, and valid diagram references', () => {
  assert.equal(MANUAL_CHAPTERS.length, 6);
  assert.equal(MANUAL_WORKSPACE_BUTTON_ZONES.length, 5);
  assert.ok(MANUAL_DIAGRAM_SPECS.workspace_anatomy, 'Missing workspace_anatomy diagram spec');
  assert.ok(SOFTWARE_COMPARISON_ROWS.length >= 8);
  assert.ok(MANUAL_SHORTCUTS.length >= 6);

  for (const zone of MANUAL_WORKSPACE_BUTTON_ZONES) {
    assert.ok(zone.controls.length >= 4, `Zone ${zone.id} should document at least 4 controls`);
  }

  for (const ch of MANUAL_CHAPTERS) {
    assert.ok(ch.steps.length >= 3, `Chapter ${ch.id} should have at least 3 SOP steps`);
    assert.ok(MANUAL_DIAGRAM_SPECS[ch.diagramId], `Missing diagram spec: ${ch.diagramId}`);
  }

  const allText = JSON.stringify(SOFTWARE_COMPARISON_ROWS);
  assert.match(allText, /Illustrator|AI:/i);
  assert.match(allText, /CorelDRAW/i);
  assert.match(allText, /Photoshop/i);
  assert.match(allText, /AcroRIP|Flexi|Maintop/i);
});

test('sanitizePdfText converts non-WinAnsi Unicode glyphs cleanly', () => {
  assert.equal(sanitizePdfText('Step 1 → Step 2 · ≥ 95%'), 'Step 1 -> Step 2 · >= 95%');
  assert.equal(sanitizePdfText('“Kaos Hitam”'), '"Kaos Hitam"');
});

test('BRANDING.version fallback stays in sync with package.json version', () => {
  const pkg = JSON.parse(
    readFileSync(new URL('../../package.json', import.meta.url), 'utf8')
  ) as { version: string };
  assert.equal(BRANDING.version, pkg.version);
});

test('buildUserManualPdf generates a valid multi-page illustrated A4 PDF document including UI anatomy', () => {
  const requestedDiagrams = new Set<ManualDiagramId>();
  const result = buildUserManualPdf({
    appVersion: BRANDING.version,
    diagramProvider: (id) => {
      requestedDiagrams.add(id);
      return SAMPLE_PNG_DATA_URL;
    },
  });

  assert.equal(result.filename, `SofNest_Studio_Buku_Panduan_Lengkap_v${BRANDING.version}.pdf`);
  assert.ok(requestedDiagrams.has('workspace_anatomy'), 'PDF must embed workspace_anatomy diagram');
  assert.ok(
    result.pageCount >= 10,
    `Expected >= 10 pages for cover + UI anatomy/buttons + comparison + 6 chapters + reference, got ${result.pageCount}`
  );
  assert.ok(result.blob.size > 15000, `PDF blob unexpectedly small: ${result.blob.size} bytes`);
});
