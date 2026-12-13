import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_COLOR_CALIBRATION } from './colorCalibration';
import {
  buildBuiltinMachineProfiles,
  createMachineProfileFromState,
  DEFAULT_SHOP_PROFILE,
  deleteMachineProfile,
  duplicateMachineProfile,
  exportProfilesBundleJson,
  parseProfilesBundleJson,
} from './shopProfiles';
import type { ExportSettings, RollConfig, SpotWhiteConfig } from '../types/dtf';

const SAMPLE_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: true,
  marginCm: 0.5,
  gapCm: 0.4,
  allowRotation: true,
  packingMode: 'pro_nest',
  pricePerMeterIdr: 35000,
};

const SAMPLE_SPOT: SpotWhiteConfig = {
  mode: 'all_opaque',
  chokeMm: 0.17,
  chokeUnit: 'px',
  chokePx: 2,
  alphaThreshold: 128,
  whiteDensityPercent: 100,
  blackWhiteMode: 'anti_luber_auto',
  ripPreset: 'photoshop_action',
  spotChannelName: 'Spot_white',
};

const SAMPLE_EXPORT: ExportSettings = {
  format: 'tiff_rgb_w1',
  dpi: 300,
  prtQualityMode: '720x2400_8p',
  prtColorCorrection: 'use_icc',
  prtDitherMode: 'stochastic_fs',
  prtSmoothGradients: false,
  mirrorHorizontal: false,
  includeCutMarks: false,
  includeColorBar: true,
  autoLockOnExport: true,
  filePrefix: 'DTF',
  repeatCount: 1,
  colorCalibration: DEFAULT_COLOR_CALIBRATION,
};

test('buildBuiltinMachineProfiles provides starter presets and duplicate/delete preserve minimum 1 profile', () => {
  const builtins = buildBuiltinMachineProfiles();
  assert.ok(builtins.length >= 4);

  const dup = duplicateMachineProfile(builtins, builtins[0].id);
  assert.equal(dup.profiles.length, builtins.length + 1);
  assert.ok(dup.created?.name.includes('Salinan'));

  // Deleting down to last profile leaves at least 1 profile intact
  let remaining = dup.profiles;
  while (remaining.length > 1) {
    remaining = deleteMachineProfile(remaining, remaining[0].id);
  }
  assert.equal(remaining.length, 1);
  const afterBlockedDelete = deleteMachineProfile(remaining, remaining[0].id);
  assert.equal(afterBlockedDelete.length, 1);
});

test('exportProfilesBundleJson & parseProfilesBundleJson round-trip shop and machine profiles cleanly', () => {
  const created = createMachineProfileFromState({
    name: 'Cabang Surabaya i3200',
    roll: SAMPLE_ROLL,
    spotConfig: SAMPLE_SPOT,
    exportSettings: SAMPLE_EXPORT,
  });
  const shop = {
    ...DEFAULT_SHOP_PROFILE,
    shopName: 'Sablon DTF Nusantara',
    operatorDefault: 'Budi',
    onboardingCompleted: true,
    activeMachineProfileId: created.id,
  };

  const json = exportProfilesBundleJson(shop, [created]);
  const parsed = parseProfilesBundleJson(json);

  assert.equal(parsed.shopProfile.shopName, 'Sablon DTF Nusantara');
  assert.equal(parsed.shopProfile.operatorDefault, 'Budi');
  assert.equal(parsed.machineProfiles.length, 1);
  assert.equal(parsed.machineProfiles[0].name, 'Cabang Surabaya i3200');
});

test('parseProfilesBundleJson rejects invalid JSON format', () => {
  assert.throws(() => parseProfilesBundleJson('{"format":"wrong"}'), /tidak valid/);
});
