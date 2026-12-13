import type {
  ExportSettings,
  MachineProfile,
  RollConfig,
  ShopProfile,
  SpotWhiteConfig,
} from '../types/dtf';
import { DEFAULT_COLOR_CALIBRATION } from './colorCalibration';

const STORAGE_KEY_MACHINE_PROFILES = 'sofnest_machine_profiles_v1';
const STORAGE_KEY_SHOP_PROFILE = 'sofnest_shop_profile_v1';

export const DEFAULT_SHOP_PROFILE: ShopProfile = {
  shopName: 'Workshop DTF',
  operatorDefault: '',
  phoneOrNote: '',
  inkPowderCostPerMeterIdr: 25000,
  sellPricePerMeterIdr: 95000,
  onboardingCompleted: false,
  activeMachineProfileId: 'preset_4720_8p',
};

export function buildBuiltinMachineProfiles(): MachineProfile[] {
  const now = 1765500000000;
  return [
    {
      id: 'preset_4720_8p',
      name: 'Epson 4720 · 8-Pass Standar (57 cm)',
      description: 'Roll PET 57×100 cm · Anti-Luber Hitam 55% · Spot_white 2 px',
      updatedAt: now,
      roll: {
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
      },
      spotConfig: {
        mode: 'all_opaque',
        chokeMm: 0.17,
        chokeUnit: 'px',
        chokePx: 2,
        alphaThreshold: 128,
        whiteDensityPercent: 100,
        blackWhiteMode: 'anti_luber_auto',
        ripPreset: 'photoshop_action',
        spotChannelName: 'Spot_white',
        spotPolarity: 'photoshop_inverted',
        spotDisplayColor: 'cmyk_100',
      },
      exportSettings: {
        format: 'tiff_rgb_w1',
        dpi: 300,
        prtQualityMode: '720x2400_8p',
        prtColorCorrection: 'use_icc',
        prtDitherMode: 'stochastic_fs',
        prtSmoothGradients: false,
        mirrorHorizontal: false,
        includeCutMarks: false,
        includeColorBar: true,
        filePrefix: 'DTF',
        colorCalibration: DEFAULT_COLOR_CALIBRATION,
      },
    },
    {
      id: 'preset_i3200_4p',
      name: 'Epson i3200 · 4-Pass Produksi Cepat (57 cm)',
      description: 'Cepat 720×1200 4-Pass · Putih 75% · Anti-Luber 55%',
      updatedAt: now,
      roll: {
        presetName: '57x100',
        widthCm: 57,
        lengthCm: 100,
        autoExtendLength: false,
        fitToObjects: false,
        compactRepeatMode: true,
        marginCm: 0.5,
        gapCm: 0.4,
        allowRotation: true,
        packingMode: 'contour',
        pricePerMeterIdr: 35000,
      },
      spotConfig: {
        mode: 'all_opaque',
        chokeMm: 0.17,
        chokeUnit: 'px',
        chokePx: 2,
        alphaThreshold: 128,
        whiteDensityPercent: 75,
        blackWhiteMode: 'anti_luber_auto',
        ripPreset: 'maintop_photoprint',
        spotChannelName: 'W1',
        spotPolarity: 'photoshop_inverted',
        spotDisplayColor: 'cmyk_100',
      },
      exportSettings: {
        format: 'tiff_rgb_w1',
        dpi: 300,
        prtQualityMode: '720x1200_4p',
        prtColorCorrection: 'use_icc',
        prtDitherMode: 'stochastic_fs',
        prtSmoothGradients: false,
        mirrorHorizontal: false,
        includeCutMarks: false,
        includeColorBar: true,
        filePrefix: 'DTF',
        colorCalibration: DEFAULT_COLOR_CALIBRATION,
      },
    },
    {
      id: 'preset_flexi_hoson_prt',
      name: 'Direct .PRT Hoson / FlexiPRINT Titan (57 cm)',
      description: 'Ekspor langsung .PRT 8-Pass · Mirror Otomatis · Spot_White',
      updatedAt: now,
      roll: {
        presetName: '57x100',
        widthCm: 57,
        lengthCm: 100,
        autoExtendLength: false,
        fitToObjects: false,
        compactRepeatMode: true,
        marginCm: 0.3,
        gapCm: 0.3,
        allowRotation: true,
        packingMode: 'pro_nest',
        pricePerMeterIdr: 35000,
      },
      spotConfig: {
        mode: 'all_opaque',
        chokeMm: 0.17,
        chokeUnit: 'px',
        chokePx: 2,
        alphaThreshold: 128,
        whiteDensityPercent: 70,
        blackWhiteMode: 'anti_luber_auto',
        ripPreset: 'flexiprint_titan',
        spotChannelName: 'Spot_White',
        spotPolarity: 'photoshop_inverted',
        spotDisplayColor: 'cmyk_100',
      },
      exportSettings: {
        format: 'hoson_prt',
        dpi: 300,
        prtQualityMode: '720x2400_8p',
        prtColorCorrection: 'use_icc',
        prtDitherMode: 'stochastic_fs',
        prtSmoothGradients: false,
        mirrorHorizontal: true,
        includeCutMarks: false,
        includeColorBar: true,
        filePrefix: 'DTF',
        colorCalibration: DEFAULT_COLOR_CALIBRATION,
      },
    },
    {
      id: 'preset_a3_studio',
      name: 'Mesin A3+ Roll 30 cm · AcroRIP',
      description: 'Roll lebar 30 cm · Spot1 · Choke 2 px · Kaos Gelap',
      updatedAt: now,
      roll: {
        presetName: '30x100',
        widthCm: 30,
        lengthCm: 100,
        autoExtendLength: false,
        fitToObjects: false,
        compactRepeatMode: true,
        marginCm: 0.5,
        gapCm: 0.4,
        allowRotation: true,
        packingMode: 'contour',
        pricePerMeterIdr: 30000,
      },
      spotConfig: {
        mode: 'all_opaque',
        chokeMm: 0.17,
        chokeUnit: 'px',
        chokePx: 2,
        alphaThreshold: 128,
        whiteDensityPercent: 80,
        blackWhiteMode: 'dark_garment',
        ripPreset: 'acrorip_cadlink',
        spotChannelName: 'Spot1',
        spotPolarity: 'photoshop_inverted',
        spotDisplayColor: 'cmyk_100',
      },
      exportSettings: {
        format: 'tiff_rgb_w1',
        dpi: 300,
        prtQualityMode: '720x1800_6p',
        prtColorCorrection: 'use_icc',
        prtDitherMode: 'stochastic_fs',
        prtSmoothGradients: false,
        mirrorHorizontal: false,
        includeCutMarks: false,
        includeColorBar: true,
        filePrefix: 'A3',
        colorCalibration: DEFAULT_COLOR_CALIBRATION,
      },
    },
  ];
}

export function loadMachineProfiles(): MachineProfile[] {
  const defaults = buildBuiltinMachineProfiles();
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MACHINE_PROFILES);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return defaults;
    return parsed.filter(
      (p): p is MachineProfile =>
        Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && p.roll && p.spotConfig && p.exportSettings)
    );
  } catch {
    return defaults;
  }
}

export function saveMachineProfiles(profiles: MachineProfile[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_MACHINE_PROFILES, JSON.stringify(profiles));
  } catch {
    // Ignore quota/storage errors
  }
}

export function loadShopProfile(): ShopProfile {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_SHOP_PROFILE };
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SHOP_PROFILE);
    if (!raw) return { ...DEFAULT_SHOP_PROFILE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SHOP_PROFILE,
      ...(parsed || {}),
      inkPowderCostPerMeterIdr: Number.isFinite(Number(parsed?.inkPowderCostPerMeterIdr))
        ? Math.max(0, Number(parsed.inkPowderCostPerMeterIdr))
        : DEFAULT_SHOP_PROFILE.inkPowderCostPerMeterIdr,
      sellPricePerMeterIdr: Number.isFinite(Number(parsed?.sellPricePerMeterIdr))
        ? Math.max(0, Number(parsed.sellPricePerMeterIdr))
        : DEFAULT_SHOP_PROFILE.sellPricePerMeterIdr,
    };
  } catch {
    return { ...DEFAULT_SHOP_PROFILE };
  }
}

export function saveShopProfile(profile: ShopProfile): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY_SHOP_PROFILE, JSON.stringify(profile));
  } catch {
    // Ignore quota/storage errors
  }
}

export function pickExportProfileSlice(
  exportSettings: ExportSettings
): MachineProfile['exportSettings'] {
  return {
    format: exportSettings.format,
    dpi: exportSettings.dpi,
    prtQualityMode: exportSettings.prtQualityMode,
    prtColorCorrection: exportSettings.prtColorCorrection,
    prtMediaName: exportSettings.prtMediaName,
    prtDitherMode: exportSettings.prtDitherMode,
    prtSmoothGradients: exportSettings.prtSmoothGradients,
    mirrorHorizontal: exportSettings.mirrorHorizontal,
    includeCutMarks: exportSettings.includeCutMarks,
    includeColorBar: exportSettings.includeColorBar,
    filePrefix: exportSettings.filePrefix,
    colorCalibration: exportSettings.colorCalibration,
  };
}

export function createMachineProfileFromState(params: {
  id?: string;
  name: string;
  description?: string;
  roll: RollConfig;
  spotConfig: SpotWhiteConfig;
  exportSettings: ExportSettings;
}): MachineProfile {
  const cleanName = params.name.trim() || 'Profil Mesin Kustom';
  return {
    id:
      params.id ||
      `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    description:
      params.description?.trim() ||
      `Roll ${params.roll.widthCm} cm · ${params.spotConfig.spotChannelName} · ${params.exportSettings.format}`,
    updatedAt: Date.now(),
    roll: { ...params.roll },
    spotConfig: { ...params.spotConfig },
    exportSettings: pickExportProfileSlice(params.exportSettings),
  };
}

export function duplicateMachineProfile(
  profiles: MachineProfile[],
  targetId: string
): { profiles: MachineProfile[]; created: MachineProfile | null } {
  const src = profiles.find((p) => p.id === targetId);
  if (!src) return { profiles, created: null };
  const created: MachineProfile = {
    ...src,
    id: `mp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name: `${src.name} (Salinan)`,
    updatedAt: Date.now(),
    roll: { ...src.roll },
    spotConfig: { ...src.spotConfig },
    exportSettings: { ...src.exportSettings },
  };
  return { profiles: [...profiles, created], created };
}

export function deleteMachineProfile(
  profiles: MachineProfile[],
  targetId: string
): MachineProfile[] {
  if (profiles.length <= 1) return profiles;
  return profiles.filter((p) => p.id !== targetId);
}

export interface ProfilesBundleV1 {
  format: 'sofnest_profiles_v1';
  exportedAt: number;
  shopProfile: ShopProfile;
  machineProfiles: MachineProfile[];
}

export function exportProfilesBundleJson(
  shopProfile: ShopProfile,
  machineProfiles: MachineProfile[]
): string {
  const payload: ProfilesBundleV1 = {
    format: 'sofnest_profiles_v1',
    exportedAt: Date.now(),
    shopProfile,
    machineProfiles,
  };
  return JSON.stringify(payload, null, 2);
}

export function parseProfilesBundleJson(rawText: string): ProfilesBundleV1 {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  const parsed = JSON.parse(cleaned) as Partial<ProfilesBundleV1>;
  if (
    !parsed ||
    parsed.format !== 'sofnest_profiles_v1' ||
    !Array.isArray(parsed.machineProfiles) ||
    parsed.machineProfiles.length === 0
  ) {
    throw new Error('Format berkas profil SofNest (.sofprofile.json) tidak valid.');
  }
  const validMachines = parsed.machineProfiles.filter(
    (p): p is MachineProfile =>
      Boolean(p && typeof p.id === 'string' && typeof p.name === 'string' && p.roll && p.spotConfig && p.exportSettings)
  );
  if (validMachines.length === 0) {
    throw new Error('Tidak ada profil mesin yang valid di dalam berkas.');
  }
  return {
    format: 'sofnest_profiles_v1',
    exportedAt: Number(parsed.exportedAt) || Date.now(),
    shopProfile: {
      ...DEFAULT_SHOP_PROFILE,
      ...(parsed.shopProfile || {}),
    },
    machineProfiles: validMachines,
  };
}

export function resetFactoryCommercialDefaults(): {
  shopProfile: ShopProfile;
  machineProfiles: MachineProfile[];
} {
  const machineProfiles = buildBuiltinMachineProfiles();
  const shopProfile: ShopProfile = {
    ...DEFAULT_SHOP_PROFILE,
    activeMachineProfileId: machineProfiles[0].id,
    onboardingCompleted: false,
  };
  saveMachineProfiles(machineProfiles);
  saveShopProfile(shopProfile);
  return { shopProfile, machineProfiles };
}
