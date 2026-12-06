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
  marginCm: number;
  gapCm: number;
  allowRotation: boolean;
  packingMode: PackingMode;
  pricePerMeterIdr: number;
}

export interface SpotWhiteConfig {
  mode: 'all_opaque' | 'exclude_pure_white';
  chokeMm: number;
  chokeUnit?: ChokeUnit;
  chokePx?: number;
  alphaThreshold: number;
  whiteDensityPercent: number;
  ripPreset: RipPresetId;
  spotChannelName: string;
  spotPolarity?: SpotChannelPolarity;
  spotDisplayColor?: SpotDisplayColorMode;
}

export interface ExportSettings {
  format: 'tiff_cmyk_w1' | 'tiff_rgb_w1' | 'png_rgba' | 'pdf_print' | 'w1_mask_png';
  dpi: 150 | 300;
  mirrorHorizontal: boolean;
  includeCutMarks: boolean;
  includeColorBar: boolean;
  autoLockOnExport: boolean;
  filePrefix: string;
  repeatCount: number;
}

export interface SheetMetrics {
  sheetCount: number;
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
}

export interface ImportSession {
  fileName: string;
  sourceFormat: SourceFormat;
  totalArtboardsOrGroups: number;
  candidates: ImportCandidate[];
}
