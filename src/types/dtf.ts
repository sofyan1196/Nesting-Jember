export type SourceFormat = 'ai' | 'psd' | 'pdf' | 'png' | 'svg' | 'jpg';

export type RipPresetId =
  | 'photoshop_action'
  | 'flexiprint_titan'
  | 'maintop_photoprint'
  | 'acrorip_cadlink'
  | 'standard_spot';

export type SpotChannelPolarity = 'photoshop_inverted' | 'positive_alpha';
export type SpotDisplayColorMode = 'cmyk_100' | 'cmyk_white';
export type ChokeUnit = 'px' | 'mm';
export type WhiteUnderBlackMode =
  | 'anti_luber_auto'
  | 'dark_garment'
  | 'knockout_black'
  | 'full_100';

export type WorkspaceTab = 'nesting' | 'spot_white' | 'export_cost';

export type SubstratePreviewMode =
  | 'transparent'
  | 'dark_fabric'
  | 'light_fabric'
  | 'pet_film';

export type SpotPreviewLayerMode =
  | 'composite_cmyk'
  | 'overlay_magenta'
  | 'spot_white_only'
  | 'press_simulation';

export interface DesignAsset {
  id: string;
  name: string;
  sourceFormat: SourceFormat;
  pixelWidth: number;
  pixelHeight: number;
  sourceDpi: number;
  widthCm: number;
  heightCm: number;
  lockAspect: boolean;
  quantity: number;
  canvas: HTMLCanvasElement;
  previewUrl: string;
  hasTransparency: boolean;
  layerCount?: number;
  fileSizeBytes?: number;
  isPriority?: boolean;
  priorityOrder?: number;
}

export type RotationDeg = number;

export type PackingMode = 'pro_nest' | 'contour' | 'fast_box';

export interface PlacedItem {
  id: string;
  assetId: string;
  sheetIndex: number;
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  rotationDeg: RotationDeg;
}

export interface RollConfig {
  presetName: string;
  widthCm: number;
  lengthCm: number;
  autoExtendLength: boolean;
  fitToObjects?: boolean;
  compactRepeatMode?: boolean;
  marginCm: number;
  gapCm: number;
  allowRotation: boolean;
  packingMode: PackingMode;
  pricePerMeterIdr: number;
}

export interface PanelDimensionSpec {
  widthCm: number;
  lengthCm: number;
}

export type PanelDimensionsMap = Record<number, PanelDimensionSpec>;

export interface SpotWhiteConfig {
  mode: 'all_opaque' | 'exclude_pure_white';
  chokeMm: number;
  chokeUnit?: ChokeUnit;
  chokePx?: number;
  alphaThreshold: number;
  whiteDensityPercent: number;
  blackWhiteMode?: WhiteUnderBlackMode;
  ripPreset: RipPresetId;
  spotChannelName: string;
  spotPolarity?: SpotChannelPolarity;
  spotDisplayColor?: SpotDisplayColorMode;
}

export type ColorCalibrationPresetId =
  | 'neutral'
  | 'dtf_vivid'
  | 'dtf_bright_skin'
  | 'custom';

export type IccProfileMode = 'none' | 'built_in_srgb' | 'custom_icc';

export type DeepBlackMode = 'off' | 'rich_dtf' | 'ultra_rich';

export interface CustomIccMetadata {
  fileName: string;
  description: string;
  colorSpace: 'RGB' | 'CMYK' | 'GRAY' | 'OTHER';
  deviceClass: string;
  version: string;
  sizeBytes: number;
  mediaName?: string;
  resolutionLabel?: string;
  xDpi?: number;
  yDpi?: number;
  passes?: number;
  qualityMode?: PrtQualityMode;
  deviceManufacturer?: string;
  deviceModel?: string;
  blackPointLStar?: number;
  whitePointLStar?: number;
  b2aTagType?: string;
  b2aGridSize?: number;
}

export interface ColorCalibrationConfig {
  enabled: boolean;
  preset: ColorCalibrationPresetId;
  brightness: number;
  contrast: number;
  gamma: number;
  saturation: number;
  cyanOffset: number;
  magentaOffset: number;
  yellowOffset: number;
  blackOffset: number;
  blueDePurple: number;
  totalInkLimitPercent: number;
  iccMode: IccProfileMode;
  richBlackMode?: DeepBlackMode;
  customIccMeta?: CustomIccMetadata | null;
}

export type PrtQualityMode =
  | '360x1200_2p'
  | '360x1800_3p'
  | '360x2400_4p'
  | '720x600_2p'
  | '720x1200_4p'
  | '720x1800_6p'
  | '720x2400_8p'
  | '720x3600_12p'
  | '360x600_1p'
  | 'icc_auto';
export type PrtColorCorrectionMode = 'use_icc' | 'none';
export type PrtDitherMode = 'stochastic_fs' | 'smooth_stochastic';

export interface ExportSettings {
  format: 'tiff_cmyk_w1' | 'tiff_rgb_w1' | 'hoson_prt' | 'png_rgba' | 'pdf_print' | 'w1_mask_png';
  dpi: 150 | 300;
  prtQualityMode?: PrtQualityMode;
  prtColorCorrection?: PrtColorCorrectionMode;
  prtMediaName?: string;
  prtDitherMode?: PrtDitherMode;
  prtSmoothGradients?: boolean;
  mirrorHorizontal: boolean;
  includeCutMarks: boolean;
  includeColorBar: boolean;
  autoLockOnExport: boolean;
  organizeByDateFolder?: boolean;
  filePrefix: string;
  repeatCount: number;
  colorCalibration?: ColorCalibrationConfig;
}

export interface SheetMetrics {
  sheetCount: number;
  totalPrintSheets?: number;
  activeSheetWidthCm?: number;
  activeSheetHeightCm: number;
  activeUsedLengthCm?: number;
  totalUsedRollLengthCm: number;
  totalDesignAreaCm2: number;
  totalFilmAreaCm2: number;
  efficiencyPercent: number;
  wastePercent: number;
  estimatedCostIdr: number;
  placedCount: number;
  requestedCount: number;
}

export interface ImportCandidate {
  id: string;
  label: string;
  kind: 'artboard' | 'psd_composite' | 'psd_group' | 'split_object';
  sourceFormat: SourceFormat;
  sourceDpi: number;
  rawCanvas: HTMLCanvasElement;
  rawWidthCm: number;
  rawHeightCm: number;
  rawPreviewUrl: string;
  trimmedCanvas: HTMLCanvasElement;
  trimmedWidthCm: number;
  trimmedHeightCm: number;
  trimmedPreviewUrl: string;
  hasEmptyPadding: boolean;
  isEmpty: boolean;
  autoTrim: boolean;
  selected: boolean;
  quantity: number;
  cmykBlackNormalized?: boolean;
}

export interface ImportSession {
  fileName: string;
  sourceFormat: SourceFormat;
  totalArtboardsOrGroups: number;
  cmykBlackNormalized?: boolean;
  candidates: ImportCandidate[];
}
