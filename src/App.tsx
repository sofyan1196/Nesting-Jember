import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PanelLeftOpen, PanelRightOpen } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { AssetSidebar } from './components/AssetSidebar';
import { GangSheetCanvas } from './components/GangSheetCanvas';
import { InspectorSidebar } from './components/InspectorSidebar';
import { SpotWhiteInspectorView } from './components/SpotWhiteInspectorView';
import { ExportCostView } from './components/ExportCostView';
import { ExportModal } from './components/ExportModal';
import { ImportPickerModal } from './components/ImportPickerModal';
import { ProjectManagerModal } from './components/ProjectManagerModal';
import { CarryoverSaveLocationModal } from './components/CarryoverSaveLocationModal';
import { AboutModal } from './components/AboutModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { ColorCalibrationModal } from './components/ColorCalibrationModal';
import { PantoneChartModal } from './components/PantoneChartModal';
import { UserManualModal } from './components/UserManualModal';
import { ShopProfilesModal } from './components/ShopProfilesModal';
import { ShopOnboardingModal } from './components/ShopOnboardingModal';
import { ManualCropModal } from './components/ManualCropModal';
import { MobileMonitorView } from './components/MobileMonitorView';
import { SplashScreen } from './components/SplashScreen';
import { BRANDING } from './config/branding';
import {
  auth,
  onAuthStateChanged,
  saveLiveWorkspaceMonitor,
  signInWithGooglePopup,
  signOutFirebase,
  subscribeLiveWorkspaceMonitor,
  type User,
} from './firebase';
import {
  buildCloudWorkspaceMonitorPayload,
  computeMonitorSyncSignature,
  type CloudWorkspaceMonitorPayload,
} from './utils/cloudMonitor';
import type {
  CanvasAlignMode,
  CanvasCutLine,
  CanvasSnapConfig,
  CanvasTextLabel,
  CustomIccMetadata,
  DesignAsset,
  ExportSettings,
  ImportCandidate,
  ImportSession,
  ItemCutMarkMode,
  MachineProfile,
  ManualCropRectPx,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
  RotationDeg,
  ShopProfile,
  SpotPreviewLayerMode,
  SpotWhiteConfig,
  SubstratePreviewMode,
  WorkspaceTab,
} from './types/dtf';
import {
  candidatesToDesignAssets,
  createSampleDesignAssets,
  extractImportSession,
  parseDesignFile,
  splitDesignAsset,
  trimDesignAsset,
  type RasterImportDpiMode,
} from './utils/fileParsers';
import {
  calculateSheetMetrics,
  compactPartialPanels,
  getPanelHeightCm,
  reconcileIncrementalNesting,
  runAutoNesting,
  smartFillRemainingSpace,
} from './utils/nestingEngine';
import { getBottomReserveCm, getColorBarPlacementCm } from './utils/colorBarLayout';
import {
  clampPanelLengthCm,
  freezePanelDimensionsForIndices,
  getPanelWidthCm,
  normalizePanelDimensionsMap,
  retainLockedPanelDimensions,
} from './utils/panelDimensions';
import {
  getSheetRepeatCount,
  normalizePanelRepeatCounts,
} from './utils/repeatPlanner';
import type { ExportModalTarget } from './utils/exportSelection';
import {
  findBestUnlockedSheetIndex,
  resolveActiveSheetIndexAfterLock,
} from './utils/panelFocus';
import {
  closeLockedPanelsAndReindex,
  closePanelAndReindex,
  resolveCarryoverSuggestedName,
  rolloverProjectContextToToday,
  shouldKeepSessionTargetOnOpen,
  shouldPromptLocationOnQuickSave,
} from './utils/panelClose';
import { getDefaultSpotChannelForRip } from './utils/tiffEncoder';
import {
  clearSavedHotFolderHandle,
  clearSavedProjectFolderHandle,
  clearSavedSessionSaveTarget,
  consumePendingDesktopProjectFile,
  loadSavedHotFolderHandle,
  loadSavedProjectFolderHandle,
  loadSavedSessionSaveTarget,
  pickAndSaveHotFolder,
  pickAndSaveProjectFolder,
  pickOneOffProjectFolder,
  saveProjectFileAs,
  saveProjectFileViaDesktop,
  saveSessionSaveTarget,
  subscribeDesktopOpenAbout,
  subscribeDesktopOpenProjectFile,
  subscribeDesktopOpenShortcuts,
  writeProjectFileToFolder,
  writeProjectToLocalFolder,
  writeProjectToSessionTarget,
  type HotFolderDirectoryHandle,
  type SessionSaveTarget,
} from './utils/hotFolderBridge';
import {
  clearSavedWorkspace,
  createProjectId,
  deleteProjectFromLibrary,
  getTodayDateKey,
  listSavedProjects,
  loadProjectFromLibrary,
  loadSavedWorkspace,
  normalizeDateKey,
  parseProjectContent,
  parseProjectFile,
  saveProjectToLibrary,
  saveWorkspaceState,
  serializeProjectToFileContent,
  serializeSavedProjectIdToFileContent,
  type RestoredProjectState,
  type SavedProjectSummary,
} from './utils/workspaceStorage';
import { DEFAULT_COLOR_CALIBRATION } from './utils/colorCalibration';
import {
  clearCustomIccBytes,
  loadCustomIccBytes,
  parseIccProfile,
  saveCustomIccBytes,
} from './utils/iccProfile';
import { getElectronUpdaterBridge } from './utils/appUpdater';
import {
  buildAssetArchiveFilename,
  cloneAssetForCanvasAppend,
  exportAssetToPngBlob,
  triggerBlobDownload,
} from './utils/assetArchive';
import {
  DEFAULT_CANVAS_SNAP_CONFIG,
  alignOrDistributeItems,
  setItemsRotationAngle,
  toggleItemsMirror,
} from './utils/canvasLayoutTools';
import { createMitigatedAssetCanvas } from './utils/dtfPreflight';
import {
  clampCutLinePosCm,
  clampTextLabelPosition,
  computeCroppedAssetPhysicalSize,
  createDefaultTextLabel,
  cropDesignAssetByPx,
} from './utils/canvasAnnotations';
import { makeThumbUrl } from './utils/canvasTrimmer';
import {
  createMachineProfileFromState,
  deleteMachineProfile,
  duplicateMachineProfile,
  exportProfilesBundleJson,
  loadMachineProfiles,
  loadShopProfile,
  parseProfilesBundleJson,
  resetFactoryCommercialDefaults,
  saveMachineProfiles,
  saveShopProfile,
} from './utils/shopProfiles';

interface HistorySnapshot {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  textLabels: CanvasTextLabel[];
  manualCutLines: CanvasCutLine[];
  lockedSheetIndices: number[];
  panelRepeatCounts: Record<number, number>;
  panelDimensionsCm: PanelDimensionsMap;
  effectiveSheetLengthCm: number;
  unplacedCount: number;
  activeSheetIndex: number;
}

const MAX_HISTORY_STEPS = 25;

const STORAGE_KEY_PREFS = 'nestprint_studio_prefs_v1';

const DEFAULT_ROLL: RollConfig = {
  presetName: '57x100',
  widthCm: 57,
  lengthCm: 100,
  autoExtendLength: false,
  fitToObjects: false,
  compactRepeatMode: true,
  marginCm: 1.0,
  gapCm: 0.5,
  allowRotation: true,
  packingMode: 'pro_nest',
  pricePerMeterIdr: 35000,
};

const DEFAULT_SPOT: SpotWhiteConfig = {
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
};

const DEFAULT_EXPORT: ExportSettings = {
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
  organizeByDateFolder: true,
  filePrefix: 'DTF',
  repeatCount: 1,
  colorCalibration: DEFAULT_COLOR_CALIBRATION,
};

const MIGRATION_KEY_POLARITY = 'nestprint_polarity_v3_migrated';

function loadSavedPrefs(): {
  roll: RollConfig;
  spot: SpotWhiteConfig;
  exportSettings: ExportSettings;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (!raw) {
      return { roll: DEFAULT_ROLL, spot: DEFAULT_SPOT, exportSettings: DEFAULT_EXPORT };
    }
    const parsed = JSON.parse(raw);
    const mergedSpot: SpotWhiteConfig = { ...DEFAULT_SPOT, ...(parsed.spot || {}) };
    const mergedExport: ExportSettings = {
      ...DEFAULT_EXPORT,
      ...(parsed.exportSettings || {}),
      organizeByDateFolder: parsed.exportSettings?.organizeByDateFolder ?? true,
      colorCalibration: {
        ...DEFAULT_COLOR_CALIBRATION,
        ...(parsed.exportSettings?.colorCalibration || {}),
      },
      repeatCount: 1,
    };
    if (!localStorage.getItem(MIGRATION_KEY_POLARITY)) {
      mergedSpot.spotPolarity = 'photoshop_inverted';
      if (!parsed.exportSettings?.format) {
        mergedExport.format = 'tiff_rgb_w1';
      }
      localStorage.setItem(MIGRATION_KEY_POLARITY, '1');
    }
    return {
      roll: { ...DEFAULT_ROLL, ...(parsed.roll || {}) },
      spot: mergedSpot,
      exportSettings: mergedExport,
    };
  } catch {
    return { roll: DEFAULT_ROLL, spot: DEFAULT_SPOT, exportSettings: DEFAULT_EXPORT };
  }
}

export default function App() {
  const saved = useMemo(() => loadSavedPrefs(), []);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('nesting');
  const [assets, setAssets] = useState<DesignAsset[]>([]);
  const [placedItems, setPlacedItems] = useState<PlacedItem[]>([]);
  const [effectiveSheetLengthCm, setEffectiveSheetLengthCm] = useState<number>(saved.roll.lengthCm);
  const [unplacedCount, setUnplacedCount] = useState<number>(0);

  const [roll, setRoll] = useState<RollConfig>(saved.roll);
  const [spotConfig, setSpotConfig] = useState<SpotWhiteConfig>(saved.spot);
  const [exportSettings, setExportSettings] = useState<ExportSettings>(saved.exportSettings);

  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [selectedItemIds, setSelectedItemIds] = useState<string[]>([]);
  const [textLabels, setTextLabels] = useState<CanvasTextLabel[]>([]);
  const [manualCutLines, setManualCutLines] = useState<CanvasCutLine[]>([]);
  const [selectedLabelId, setSelectedLabelId] = useState<string | null>(null);
  const [selectedCutLineId, setSelectedCutLineId] = useState<string | null>(null);
  const [cropAssetId, setCropAssetId] = useState<string | null>(null);
  const labelEditBurstRef = useRef<boolean>(false);
  const labelEditBurstTimerRef = useRef<number | null>(null);
  const cutMarkLabelBurstRef = useRef<boolean>(false);
  const cutMarkLabelBurstTimerRef = useRef<number | null>(null);
  const selectedItemId = selectedItemIds[0] ?? null;
  const setSelectedItemId = useCallback((id: string | null) => {
    setSelectedItemIds(id ? [id] : []);
  }, []);
  const [snapConfig, setSnapConfig] = useState<CanvasSnapConfig>(DEFAULT_CANVAS_SNAP_CONFIG);
  const [activeSheetIndex, setActiveSheetIndex] = useState<number>(0);

  const [substrateMode, setSubstrateMode] = useState<SubstratePreviewMode>('transparent');
  const [showSpotOverlayOnCanvas, setShowSpotOverlayOnCanvas] = useState<boolean>(false);
  const [spotInitialLayerMode, setSpotInitialLayerMode] = useState<SpotPreviewLayerMode | undefined>(undefined);

  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [exportTarget, setExportTarget] = useState<ExportModalTarget>(0);
  const [importQueue, setImportQueue] = useState<ImportSession[]>([]);
  const [lockedSheetIndices, setLockedSheetIndices] = useState<number[]>([]);
  const [panelRepeatCounts, setPanelRepeatCounts] = useState<Record<number, number>>({});
  const [panelDimensionsCm, setPanelDimensionsCm] = useState<PanelDimensionsMap>({});
  const [hotFolderHandle, setHotFolderHandle] = useState<HotFolderDirectoryHandle | null>(null);
  const [hotFolderError, setHotFolderError] = useState<string | null>(null);
  const [isWorkspaceHydrated, setIsWorkspaceHydrated] = useState<boolean>(false);
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  const [isProjectModalOpen, setIsProjectModalOpen] = useState<boolean>(false);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState<boolean>(false);
  const [isShortcutsModalOpen, setIsShortcutsModalOpen] = useState<boolean>(false);
  const [isColorModalOpen, setIsColorModalOpen] = useState<boolean>(false);
  const [isPantoneModalOpen, setIsPantoneModalOpen] = useState<boolean>(false);
  const [isManualModalOpen, setIsManualModalOpen] = useState<boolean>(false);
  const [isShopProfilesModalOpen, setIsShopProfilesModalOpen] = useState<boolean>(false);
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState<boolean>(false);
  const [machineProfiles, setMachineProfiles] = useState<MachineProfile[]>(() => loadMachineProfiles());
  const [shopProfile, setShopProfile] = useState<ShopProfile>(() => loadShopProfile());
  const [onboardingBannerDismissed, setOnboardingBannerDismissed] = useState<boolean>(false);
  const [customIccBytes, setCustomIccBytes] = useState<Uint8Array | null>(null);
  const [showSplash, setShowSplash] = useState<boolean>(true);
  const [isLeftSidebarCollapsed, setIsLeftSidebarCollapsed] = useState<boolean>(false);
  const [isRightSidebarCollapsed, setIsRightSidebarCollapsed] = useState<boolean>(false);
  const [isMobileMonitorMode, setIsMobileMonitorMode] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const mobileModeUserOverrideRef = useRef<boolean>(false);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudPayload, setCloudPayload] = useState<CloudWorkspaceMonitorPayload | null>(null);
  const [cloudUpdatedAtMs, setCloudUpdatedAtMs] = useState<number | null>(null);
  const [isCloudSyncing, setIsCloudSyncing] = useState<boolean>(false);
  const [cloudSyncError, setCloudSyncError] = useState<string | null>(null);
  const lastCloudSignatureRef = useRef<string>('');
  const globalImportInputRef = useRef<HTMLInputElement>(null);
  const nudgeBurstActiveRef = useRef<boolean>(false);
  const toastTimerRef = useRef<number | null>(null);
  const nudgeBurstTimerRef = useRef<number | null>(null);
  const [savedProjects, setSavedProjects] = useState<SavedProjectSummary[]>([]);
  const [isLoadingProjects, setIsLoadingProjects] = useState<boolean>(false);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [activeProjectName, setActiveProjectName] = useState<string>('');
  const [activeProjectDate, setActiveProjectDate] = useState<string>(() => getTodayDateKey());
  const [askSaveLocationEachSave, setAskSaveLocationEachSave] = useState<boolean>(false);
  const [sessionSaveTarget, setSessionSaveTargetState] =
    useState<SessionSaveTarget | null>(null);
  const updateSessionSaveTarget = useCallback(
    (next: SessionSaveTarget | null) => {
      setSessionSaveTargetState(next);
      void saveSessionSaveTarget(next);
    },
    []
  );
  const [carryoverSavePrompt, setCarryoverSavePrompt] = useState<{
    mode: 'rollover' | 'ask_again';
    rolledOverFromDate: string | null;
    initialName: string;
    initialDate: string;
  } | null>(null);
  const [localProjectFolderHandle, setLocalProjectFolderHandle] =
    useState<HotFolderDirectoryHandle | null>(null);
  const [localProjectFolderError, setLocalProjectFolderError] = useState<string | null>(null);
  const [dualSaveToLocalFolder, setDualSaveToLocalFolder] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sofnest_dual_save_local_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const [rasterImportDpiMode, setRasterImportDpiMode] = useState<RasterImportDpiMode>(() => {
    try {
      const savedMode = localStorage.getItem('sofnest_raster_import_dpi_v1');
      if (savedMode === 'auto_300' || savedMode === 'auto_600' || savedMode === 'force_600') {
        return savedMode;
      }
    } catch {
      // Ignore storage errors
    }
    return 'auto_300';
  });
  const isQuickSavingRef = useRef<boolean>(false);

  const stateSnapshotRef = useRef<HistorySnapshot>({
    assets: [],
    placedItems: [],
    textLabels: [],
    manualCutLines: [],
    lockedSheetIndices: [],
    panelRepeatCounts: {},
    panelDimensionsCm: {},
    effectiveSheetLengthCm: saved.roll.lengthCm,
    unplacedCount: 0,
    activeSheetIndex: 0,
  });

  stateSnapshotRef.current = {
    assets,
    placedItems,
    textLabels,
    manualCutLines,
    lockedSheetIndices,
    panelRepeatCounts,
    panelDimensionsCm,
    effectiveSheetLengthCm,
    unplacedCount,
    activeSheetIndex,
  };

  const hasUserInteractedRef = useRef<boolean>(false);

  const showToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.title = `${BRANDING.windowTitle} (v${BRANDING.version})`;
    const unsubAbout = subscribeDesktopOpenAbout(() => {
      setIsAboutModalOpen(true);
    });
    const unsubShortcuts = subscribeDesktopOpenShortcuts(() => {
      setIsShortcutsModalOpen((prev) => !prev);
    });
    return () => {
      unsubAbout();
      unsubShortcuts();
    };
  }, []);

  useEffect(() => {
    loadSavedHotFolderHandle().then((h) => {
      if (h) setHotFolderHandle(h);
    });
    loadSavedProjectFolderHandle().then((h) => {
      if (h) setLocalProjectFolderHandle(h);
    });
    loadCustomIccBytes().then((bytes) => {
      if (!bytes) return;
      setCustomIccBytes(bytes);
      setExportSettings((prev) => {
        const existingMeta = prev.colorCalibration?.customIccMeta;
        if (!existingMeta) return prev;
        const parsed = parseIccProfile(bytes, existingMeta.fileName);
        if (!parsed.valid || !parsed.meta) return prev;
        const metaChanged =
          existingMeta.mediaName !== parsed.meta.mediaName ||
          existingMeta.qualityMode !== parsed.meta.qualityMode ||
          existingMeta.resolutionLabel !== parsed.meta.resolutionLabel;
        if (!metaChanged) return prev;
        const followIcc = prev.colorCalibration?.iccMode === 'custom_icc';
        return {
          ...prev,
          ...(followIcc && !prev.prtMediaName ? { prtMediaName: 'auto' } : {}),
          ...(followIcc && parsed.meta.qualityMode && !prev.prtQualityMode
            ? { prtQualityMode: parsed.meta.qualityMode }
            : {}),
          colorCalibration: {
            ...prev.colorCalibration!,
            customIccMeta: parsed.meta,
          },
        };
      });
    });
  }, []);

  const handleUploadCustomIcc = useCallback(
    async (bytes: Uint8Array, meta: CustomIccMetadata) => {
      await saveCustomIccBytes(bytes);
      setCustomIccBytes(bytes);
      const extras = [
        meta.mediaName ? `Media: ${meta.mediaName}` : null,
        meta.resolutionLabel ? `Resolusi: ${meta.resolutionLabel}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      showToast(
        extras
          ? `Profil ICC "${meta.description}" (${meta.colorSpace}) dimuat — ${extras}.`
          : `Profil ICC "${meta.description}" (${meta.colorSpace}) dimuat.`
      );
    },
    [showToast]
  );

  const handleRemoveCustomIcc = useCallback(async () => {
    await clearCustomIccBytes();
    setCustomIccBytes(null);
    showToast('Profil ICC kustom dihapus.');
  }, [showToast]);

  // Restore double-clicked .nestprint file (Electron/PWA) or fallback to last workspace in IndexedDB
  useEffect(() => {
    let active = true;
    let openedExternalFile = false;

    const hydrate = async () => {
      try {
        const pendingDesktopFile = await consumePendingDesktopProjectFile();
        if (active && pendingDesktopFile && pendingDesktopFile.content) {
          openedExternalFile = true;
          hasUserInteractedRef.current = true;
          const restored = await parseProjectContent(
            pendingDesktopFile.content,
            pendingDesktopFile.name
          );
          if (!active) return;
          await importRestoredProjectRef.current(restored, pendingDesktopFile.filePath);
          return;
        }
      } catch (err) {
        if (active) {
          showToast(
            err instanceof Error ? err.message : 'Gagal membuka file .nestprint.'
          );
        }
      }

      if (!active || hasUserInteractedRef.current || openedExternalFile) return;

      try {
        const restored = await loadSavedWorkspace();
        if (!active || hasUserInteractedRef.current) return;
        if (restored && restored.assets.length > 0) {
          const restoredMaxSheet = restored.placedItems.reduce(
            (m, it) => Math.max(m, it.sheetIndex),
            0
          );
          const restoredDimensions = freezePanelDimensionsForIndices({
            targetIndices: restored.lockedSheetIndices,
            placedItems: restored.placedItems,
            roll,
            effectiveSheetLengthCm: restored.effectiveSheetLengthCm,
            includeColorBar: exportSettings.includeColorBar,
            existingDimensions: normalizePanelDimensionsMap(restored.panelDimensionsCm),
            lockedSheetIndices: restored.lockedSheetIndices,
          });
          setAssets(restored.assets);
          setPlacedItems(restored.placedItems);
          setTextLabels(restored.textLabels || []);
          setManualCutLines(restored.manualCutLines || []);
          setLockedSheetIndices(restored.lockedSheetIndices);
          setPanelRepeatCounts(normalizePanelRepeatCounts(restored.panelRepeatCounts));
          setPanelDimensionsCm(restoredDimensions);
          setEffectiveSheetLengthCm(restored.effectiveSheetLengthCm);
          setActiveSheetIndex(
            findBestUnlockedSheetIndex(
              restoredMaxSheet + 1,
              restored.lockedSheetIndices,
              restored.activeSheetIndex
            )
          );
          setSelectedAssetId(restored.assets[0].id);
          setActiveProjectId(restored.projectId);
          setActiveProjectName(restored.projectName);
          setActiveProjectDate(restored.projectDate);
          const savedTarget = await loadSavedSessionSaveTarget();
          const usableTarget = !restored.askSaveLocationEachSave ? savedTarget : null;
          setSessionSaveTargetState(usableTarget);
          setAskSaveLocationEachSave(usableTarget ? false : restored.askSaveLocationEachSave);
          showToast(
            `Proyek terakhir (${restored.assets.length} desain) dipulihkan otomatis.`
          );
        } else {
          void clearSavedSessionSaveTarget();
        }
      } catch {
        // Ignore IndexedDB unavailability
      }
    };

    hydrate().finally(() => {
      if (active) setIsWorkspaceHydrated(true);
    });

    return () => {
      active = false;
    };
  }, [showToast]);

  // Debounced auto-save to IndexedDB whenever project state changes
  useEffect(() => {
    if (!isWorkspaceHydrated) return;
    const timer = window.setTimeout(() => {
      saveWorkspaceState({
        projectId: activeProjectId,
        projectName: activeProjectName,
        projectDate: activeProjectDate,
        askSaveLocationEachSave,
        assets,
        placedItems,
        textLabels,
        manualCutLines,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        effectiveSheetLengthCm,
        activeSheetIndex,
      }).catch(() => {
        // Ignore silent persistence failures
      });
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    isWorkspaceHydrated,
    activeProjectId,
    activeProjectName,
    activeProjectDate,
    askSaveLocationEachSave,
    assets,
    placedItems,
    textLabels,
    manualCutLines,
    lockedSheetIndices,
    panelRepeatCounts,
    panelDimensionsCm,
    effectiveSheetLengthCm,
    activeSheetIndex,
  ]);

  // Persist operator defaults (57x100cm, RIP preset, choke, film price, export format/mirror)
  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY_PREFS,
        JSON.stringify({ roll, spot: spotConfig, exportSettings })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [roll, spotConfig, exportSettings]);

  const cloneSnapshot = useCallback((snap: HistorySnapshot): HistorySnapshot => {
    const clonedDims: PanelDimensionsMap = {};
    for (const [k, val] of Object.entries(snap.panelDimensionsCm)) {
      clonedDims[Number(k)] = { ...val };
    }
    return {
      assets: snap.assets.map((a) => ({ ...a })),
      placedItems: snap.placedItems.map((it) => ({ ...it })),
      textLabels: snap.textLabels.map((l) => ({ ...l })),
      manualCutLines: snap.manualCutLines.map((c) => ({ ...c })),
      lockedSheetIndices: [...snap.lockedSheetIndices],
      panelRepeatCounts: { ...snap.panelRepeatCounts },
      panelDimensionsCm: clonedDims,
      effectiveSheetLengthCm: snap.effectiveSheetLengthCm,
      unplacedCount: snap.unplacedCount,
      activeSheetIndex: snap.activeSheetIndex,
    };
  }, []);

  const pushHistory = useCallback(() => {
    hasUserInteractedRef.current = true;
    const snap = cloneSnapshot(stateSnapshotRef.current);
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), snap]);
    setRedoStack([]);
  }, [cloneSnapshot]);

  const applySnapshot = useCallback((snap: HistorySnapshot) => {
    setAssets(snap.assets);
    setPlacedItems(snap.placedItems);
    setTextLabels(snap.textLabels || []);
    setManualCutLines(snap.manualCutLines || []);
    setLockedSheetIndices(snap.lockedSheetIndices);
    setPanelRepeatCounts(normalizePanelRepeatCounts(snap.panelRepeatCounts));
    setPanelDimensionsCm(normalizePanelDimensionsMap(snap.panelDimensionsCm));
    setEffectiveSheetLengthCm(snap.effectiveSheetLengthCm);
    setUnplacedCount(snap.unplacedCount);
    setActiveSheetIndex(snap.activeSheetIndex);
    setSelectedItemIds((prev) =>
      prev.filter((id) => snap.placedItems.some((it) => it.id === id))
    );
    setSelectedLabelId((prev) =>
      prev && (snap.textLabels || []).some((l) => l.id === prev) ? prev : null
    );
    setSelectedCutLineId((prev) =>
      prev && (snap.manualCutLines || []).some((c) => c.id === prev) ? prev : null
    );
    setSelectedAssetId((prev) =>
      prev && snap.assets.some((a) => a.id === prev)
        ? prev
        : snap.assets[0]?.id || null
    );
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const prevSnap = undoStack[undoStack.length - 1];
    const currentSnap = cloneSnapshot(stateSnapshotRef.current);
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), currentSnap]);
    applySnapshot(prevSnap);
  }, [undoStack, cloneSnapshot, applySnapshot]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const currentSnap = cloneSnapshot(stateSnapshotRef.current);
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev.slice(-(MAX_HISTORY_STEPS - 1)), currentSnap]);
    applySnapshot(nextSnap);
  }, [redoStack, cloneSnapshot, applySnapshot]);

  const handleUpdateSpot = useCallback(
    (patch: Partial<SpotWhiteConfig>) => {
      const dpi = exportSettings.dpi || 300;
      setSpotConfig((prev) => {
        const next = { ...prev, ...patch };
        if (patch.ripPreset === 'photoshop_action') {
          if (patch.spotChannelName === undefined) next.spotChannelName = 'Spot_white';
          if (patch.chokeUnit === undefined) next.chokeUnit = 'px';
          if (patch.chokePx === undefined) next.chokePx = 2;
          if (patch.chokeMm === undefined) {
            next.chokeMm = Number((((next.chokePx ?? 2) / dpi) * 25.4).toFixed(2));
          }
          if (patch.alphaThreshold === undefined) next.alphaThreshold = 128;
          if (patch.whiteDensityPercent === undefined) next.whiteDensityPercent = 100;
          if (patch.spotPolarity === undefined) next.spotPolarity = 'photoshop_inverted';
          if (patch.spotDisplayColor === undefined) next.spotDisplayColor = 'cmyk_100';
          if (patch.mode === undefined) next.mode = 'all_opaque';
        } else if (patch.ripPreset && patch.spotChannelName === undefined) {
          next.spotChannelName = getDefaultSpotChannelForRip(patch.ripPreset);
        }

        if (patch.chokePx !== undefined) {
          next.chokeUnit = 'px';
          next.chokeMm = Number(((Math.max(0, patch.chokePx) / dpi) * 25.4).toFixed(2));
        } else if (patch.chokeMm !== undefined && patch.chokeUnit !== 'px') {
          next.chokeUnit = 'mm';
          next.chokePx = Math.round((Math.max(0, patch.chokeMm) / 25.4) * dpi);
        }
        return next;
      });
    },
    [exportSettings.dpi]
  );

  const handlePickHotFolder = useCallback(async () => {
    setHotFolderError(null);
    const res = await pickAndSaveHotFolder();
    if (res.handle) {
      setHotFolderHandle(res.handle);
      showToast(`Hot Folder "${res.handle.name}" terhubung untuk FlexiPRINT Titan.`);
    } else if (res.error) {
      setHotFolderError(res.error);
    }
  }, [showToast]);

  const handleClearHotFolder = useCallback(async () => {
    await clearSavedHotFolderHandle();
    setHotFolderHandle(null);
    setHotFolderError(null);
    showToast('Koneksi Hot Folder FlexiPRINT Titan diputuskan.');
  }, [showToast]);

  const handlePickLocalProjectFolder = useCallback(
    async (dateSubdir?: string) => {
      setLocalProjectFolderError(null);
      const targetSubdir = dateSubdir || activeProjectDate || getTodayDateKey();
      const res = await pickAndSaveProjectFolder(targetSubdir);
      if (res.handle) {
        setLocalProjectFolderHandle(res.handle);
        setDualSaveToLocalFolder(true);
        updateSessionSaveTarget(null);
        try {
          localStorage.setItem('sofnest_dual_save_local_v1', 'true');
        } catch {
          // Ignore storage errors
        }
        showToast(
          res.createdSubdir
            ? `Folder proyek lokal "${res.handle.name}" terhubung (folder ${targetSubdir} siap).`
            : `Folder proyek lokal "${res.handle.name}" terhubung.`
        );
      } else if (res.error) {
        setLocalProjectFolderError(res.error);
      }
    },
    [activeProjectDate, showToast, updateSessionSaveTarget]
  );

  const handleClearLocalProjectFolder = useCallback(async () => {
    await clearSavedProjectFolderHandle();
    setLocalProjectFolderHandle(null);
    setLocalProjectFolderError(null);
    showToast('Koneksi Folder Proyek Lokal diputuskan.');
  }, [showToast]);

  const handleToggleDualSaveLocal = useCallback(
    (enabled: boolean) => {
      setDualSaveToLocalFolder(enabled);
      if (enabled && localProjectFolderHandle) {
        updateSessionSaveTarget(null);
      }
      try {
        localStorage.setItem('sofnest_dual_save_local_v1', enabled ? 'true' : 'false');
      } catch {
        // Ignore storage errors
      }
    },
    [localProjectFolderHandle, updateSessionSaveTarget]
  );

  const executeAutoNest = useCallback(
    (
      targetAssets: DesignAsset[],
      targetRoll: RollConfig,
      currentPlaced: PlacedItem[] = placedItems,
      currentLocked: number[] = lockedSheetIndices,
      colorBarEnabled: boolean = exportSettings.includeColorBar,
      currentRepeatCounts: Record<number, number> = panelRepeatCounts,
      currentDimensions: PanelDimensionsMap = panelDimensionsCm
    ) => {
      const result = runAutoNesting(
        targetAssets,
        targetRoll,
        currentPlaced,
        currentLocked,
        colorBarEnabled,
        currentRepeatCounts
      );
      setPlacedItems(result.placedItems);
      setPanelRepeatCounts(result.panelRepeatCounts);
      setPanelDimensionsCm(retainLockedPanelDimensions(currentDimensions, currentLocked));
      setEffectiveSheetLengthCm(result.effectiveSheetLengthCm);
      setUnplacedCount(result.unplacedCount);
      setActiveSheetIndex((prev) => {
        const maxSheet = result.placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
        return findBestUnlockedSheetIndex(
          maxSheet + 1,
          currentLocked,
          Math.min(prev, maxSheet)
        );
      });
      setSelectedItemId(null);
    },
    [
      placedItems,
      lockedSheetIndices,
      exportSettings.includeColorBar,
      panelRepeatCounts,
      panelDimensionsCm,
    ]
  );

  const commitAssetsIncremental = useCallback(
    (
      nextAssets: DesignAsset[],
      options?: { focusLanded?: boolean; toastBuilder?: (landed: number[]) => string | null }
    ) => {
      setAssets(nextAssets);
      const res = reconcileIncrementalNesting(
        nextAssets,
        placedItems,
        lockedSheetIndices,
        roll,
        exportSettings.includeColorBar,
        panelRepeatCounts,
        panelDimensionsCm
      );
      setPlacedItems(res.placedItems);
      setPanelRepeatCounts(res.panelRepeatCounts);
      setEffectiveSheetLengthCm(res.effectiveSheetLengthCm);
      setUnplacedCount(res.unplacedCount);

      if (nextAssets.length === 0 && res.placedItems.length === 0) {
        setLockedSheetIndices([]);
        setPanelRepeatCounts({});
        setPanelDimensionsCm({});
        setActiveSheetIndex(0);
      } else if (options?.focusLanded !== false && res.landedSheetIndices.length > 0) {
        setActiveSheetIndex(res.landedSheetIndices[0]);
      }

      if (options?.toastBuilder) {
        const msg = options.toastBuilder(res.landedSheetIndices);
        if (msg) showToast(msg);
      }
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      exportSettings.includeColorBar,
      panelRepeatCounts,
      panelDimensionsCm,
      showToast,
    ]
  );

  const handleToggleLockSheet = useCallback(
    (sheetIndex: number) => {
      pushHistory();
      const exists = lockedSheetIndices.includes(sheetIndex);
      const nextLocked = exists
        ? lockedSheetIndices.filter((i) => i !== sheetIndex)
        : [...lockedSheetIndices, sheetIndex].sort((a, b) => a - b);

      if (!exists) {
        const frozenDims = freezePanelDimensionsForIndices({
          targetIndices: [sheetIndex],
          placedItems,
          roll,
          effectiveSheetLengthCm,
          includeColorBar: exportSettings.includeColorBar,
          existingDimensions: panelDimensionsCm,
          lockedSheetIndices,
        });
        setPanelDimensionsCm(frozenDims);
      }
      setLockedSheetIndices(nextLocked);

      const totalSheets = Math.max(
        1,
        placedItems.reduce((m, it) => Math.max(m, it.sheetIndex + 1), 1)
      );
      if (!exists) {
        const nextFocus = resolveActiveSheetIndexAfterLock({
          sheetCount: totalSheets,
          lockedSheetIndices: nextLocked,
          currentActiveIndex: activeSheetIndex,
          newlyLockedIndices: [sheetIndex],
        });
        if (nextFocus !== activeSheetIndex) {
          setActiveSheetIndex(nextFocus);
          showToast(
            `Panel ${sheetIndex + 1} dikunci (Sudah Print). Ukuran dibekukan & fokus dipindah ke Panel ${nextFocus + 1}.`
          );
          return;
        }
        showToast(
          `Panel ${sheetIndex + 1} dikunci (Sudah Print). Ukuran & susunan panel dibekukan.`
        );
      } else {
        showToast(
          `Kunci Panel ${sheetIndex + 1} dibuka. Ukuran terakhirnya tetap dipertahankan sampai diubah manual.`
        );
      }
    },
    [
      lockedSheetIndices,
      placedItems,
      roll,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      panelDimensionsCm,
      activeSheetIndex,
      pushHistory,
      showToast,
    ]
  );

  const handleLockSheets = useCallback(
    (sheetIndices: number[]) => {
      const current = stateSnapshotRef.current;
      const currentLocked = current.lockedSheetIndices;
      const hasNewLocks = !sheetIndices.every((idx) => currentLocked.includes(idx));
      const merged = new Set([...currentLocked, ...sheetIndices]);
      const nextLocked = Array.from(merged).sort((a, b) => a - b);
      const totalSheets = Math.max(
        1,
        current.placedItems.reduce((m, it) => Math.max(m, it.sheetIndex + 1), 1)
      );
      const nextFocus = resolveActiveSheetIndexAfterLock({
        sheetCount: totalSheets,
        lockedSheetIndices: nextLocked,
        currentActiveIndex: current.activeSheetIndex,
        newlyLockedIndices: sheetIndices,
      });

      if (!hasNewLocks) {
        if (nextFocus !== current.activeSheetIndex) {
          stateSnapshotRef.current = { ...current, activeSheetIndex: nextFocus };
          setActiveSheetIndex(nextFocus);
        }
        return;
      }

      pushHistory();
      const frozenDims = freezePanelDimensionsForIndices({
        targetIndices: sheetIndices,
        placedItems: current.placedItems,
        roll,
        effectiveSheetLengthCm: current.effectiveSheetLengthCm,
        includeColorBar: exportSettings.includeColorBar,
        existingDimensions: current.panelDimensionsCm,
        lockedSheetIndices: currentLocked,
      });

      stateSnapshotRef.current = {
        ...current,
        panelDimensionsCm: frozenDims,
        lockedSheetIndices: nextLocked,
        activeSheetIndex: nextFocus,
      };

      setPanelDimensionsCm(frozenDims);
      setLockedSheetIndices(nextLocked);
      if (nextFocus !== current.activeSheetIndex) {
        setActiveSheetIndex(nextFocus);
      }

      if (isWorkspaceHydrated) {
        saveWorkspaceState({
          assets: current.assets,
          placedItems: current.placedItems,
          textLabels: current.textLabels,
          manualCutLines: current.manualCutLines,
          lockedSheetIndices: nextLocked,
          panelRepeatCounts: current.panelRepeatCounts,
          panelDimensionsCm: frozenDims,
          effectiveSheetLengthCm: current.effectiveSheetLengthCm,
          activeSheetIndex: nextFocus,
        }).catch(() => {
          // Ignore silent persistence failures
        });
      }
    },
    [
      roll,
      exportSettings.includeColorBar,
      isWorkspaceHydrated,
      pushHistory,
    ]
  );

  const handleLockedEditAttempt = useCallback(
    (sheetIndex: number) => {
      showToast(
        `Panel ${sheetIndex + 1} terkunci (Sudah Print). Klik "Buka Kunci" di header panel untuk mengedit.`
      );
    },
    [showToast]
  );

  const handleSetActivePanelLength = useCallback(
    (targetLengthCm: number, customToast?: string) => {
      if (lockedSheetIndices.includes(activeSheetIndex)) {
        handleLockedEditAttempt(activeSheetIndex);
        return;
      }
      const nextLength = clampPanelLengthCm(targetLengthCm);
      const currentW = getPanelWidthCm(activeSheetIndex, roll, panelDimensionsCm);
      const existing = panelDimensionsCm[activeSheetIndex];
      if (existing && existing.lengthCm === nextLength && existing.widthCm === currentW) {
        return;
      }

      if (assets.length > 0) {
        pushHistory();
      }
      const nextDimensions: PanelDimensionsMap = {
        ...panelDimensionsCm,
        [activeSheetIndex]: {
          widthCm: currentW,
          lengthCm: nextLength,
        },
      };
      setPanelDimensionsCm(nextDimensions);

      if (assets.length > 0) {
        const res = reconcileIncrementalNesting(
          assets,
          placedItems,
          lockedSheetIndices,
          roll,
          exportSettings.includeColorBar,
          panelRepeatCounts,
          nextDimensions
        );
        setPlacedItems(res.placedItems);
        setPanelRepeatCounts(res.panelRepeatCounts);
        setEffectiveSheetLengthCm(res.effectiveSheetLengthCm);
        setUnplacedCount(res.unplacedCount);
      }
      if (customToast) {
        showToast(customToast);
      }
    },
    [
      lockedSheetIndices,
      activeSheetIndex,
      roll,
      panelDimensionsCm,
      assets,
      placedItems,
      exportSettings.includeColorBar,
      panelRepeatCounts,
      handleLockedEditAttempt,
      pushHistory,
      showToast,
    ]
  );

  const handleToggleLockRotation = useCallback(
    (assetId: string) => {
      const target = assets.find((a) => a.id === assetId);
      if (!target) return;
      const nextLock = !target.lockRotation;
      pushHistory();
      const nextAssets = assets.map((a) =>
        a.id === assetId ? { ...a, lockRotation: nextLock } : a
      );
      setAssets(nextAssets);
      executeAutoNest(
        nextAssets,
        roll,
        placedItems,
        lockedSheetIndices,
        exportSettings.includeColorBar,
        panelRepeatCounts,
        panelDimensionsCm
      );
      showToast(
        nextLock
          ? `"${target.name}" dikunci 0° — tidak akan diputar saat susun otomatis.`
          : `Kunci rotasi "${target.name}" dibuka — bebas diputar 4 arah agar susunan lebih padat.`
      );
    },
    [
      assets,
      roll,
      placedItems,
      lockedSheetIndices,
      exportSettings.includeColorBar,
      panelRepeatCounts,
      panelDimensionsCm,
      pushHistory,
      executeAutoNest,
      showToast,
    ]
  );

  const handleCompactPanels = useCallback(() => {
    if (assets.length === 0) return;
    const res = compactPartialPanels({
      assets,
      placedItems,
      lockedSheetIndices,
      roll,
      includeColorBar: exportSettings.includeColorBar,
      panelRepeatCounts,
      panelDimensionsCm,
      effectiveSheetLengthCm,
    });
    if (!res.changed) {
      showToast(res.summary);
      return;
    }
    pushHistory();
    setAssets(res.assets);
    setPlacedItems(res.placedItems);
    setPanelRepeatCounts(res.panelRepeatCounts);
    setEffectiveSheetLengthCm(res.effectiveSheetLengthCm);
    setUnplacedCount(res.unplacedCount);
    const maxSheet = res.placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
    setActiveSheetIndex((prev) =>
      findBestUnlockedSheetIndex(maxSheet + 1, lockedSheetIndices, Math.min(prev, maxSheet))
    );
    showToast(res.summary);
  }, [
    assets,
    placedItems,
    lockedSheetIndices,
    roll,
    exportSettings.includeColorBar,
    panelRepeatCounts,
    panelDimensionsCm,
    effectiveSheetLengthCm,
    pushHistory,
    showToast,
  ]);

  const handleFitActivePanelToObjects = useCallback(() => {
    if (lockedSheetIndices.includes(activeSheetIndex)) {
      handleLockedEditAttempt(activeSheetIndex);
      return;
    }
    const bottomReserve = getBottomReserveCm(roll.marginCm, exportSettings.includeColorBar);
    const activeItems = placedItems.filter((it) => it.sheetIndex === activeSheetIndex);
    if (activeItems.length === 0) return;
    let maxBottom = 0;
    for (const it of activeItems) {
      maxBottom = Math.max(maxBottom, it.yCm + it.heightCm + bottomReserve);
    }
    const fittedLen = clampPanelLengthCm(Math.ceil(maxBottom * 10) / 10);
    handleSetActivePanelLength(
      fittedLen,
      lockedSheetIndices.length > 0
        ? `Panel ${activeSheetIndex + 1} dipaskan ke ${fittedLen} cm (${lockedSheetIndices.length} panel terkunci & panel lain tetap utuh).`
        : `Panel ${activeSheetIndex + 1} dipaskan ke ${fittedLen} cm (panel lain tetap ${roll.lengthCm} cm).`
    );
  }, [
    lockedSheetIndices,
    activeSheetIndex,
    roll.marginCm,
    roll.lengthCm,
    exportSettings.includeColorBar,
    placedItems,
    handleLockedEditAttempt,
    handleSetActivePanelLength,
  ]);

  const handleResetActivePanelDimensions = useCallback(() => {
    if (lockedSheetIndices.includes(activeSheetIndex)) {
      handleLockedEditAttempt(activeSheetIndex);
      return;
    }
    if (!panelDimensionsCm[activeSheetIndex]) return;
    if (assets.length > 0) {
      pushHistory();
    }
    const nextDimensions: PanelDimensionsMap = { ...panelDimensionsCm };
    delete nextDimensions[activeSheetIndex];
    setPanelDimensionsCm(nextDimensions);

    if (assets.length > 0) {
      const res = reconcileIncrementalNesting(
        assets,
        placedItems,
        lockedSheetIndices,
        roll,
        exportSettings.includeColorBar,
        panelRepeatCounts,
        nextDimensions
      );
      setPlacedItems(res.placedItems);
      setPanelRepeatCounts(res.panelRepeatCounts);
      setEffectiveSheetLengthCm(res.effectiveSheetLengthCm);
      setUnplacedCount(res.unplacedCount);
    }
    showToast(
      `Ukuran Panel ${activeSheetIndex + 1} dikembalikan ke standar roll (${roll.widthCm} × ${roll.lengthCm} cm).`
    );
  }, [
    lockedSheetIndices,
    activeSheetIndex,
    panelDimensionsCm,
    assets,
    placedItems,
    roll,
    exportSettings.includeColorBar,
    panelRepeatCounts,
    handleLockedEditAttempt,
    pushHistory,
    showToast,
  ]);

  const handleUpdateRoll = useCallback(
    (patch: Partial<RollConfig>) => {
      const nextRoll: RollConfig = { ...roll, ...patch };
      if (patch.fitToObjects === true) {
        nextRoll.autoExtendLength = false;
      } else if (patch.autoExtendLength === true) {
        nextRoll.fitToObjects = false;
      }

      const lengthOnlyChange =
        patch.lengthCm !== undefined &&
        patch.lengthCm !== roll.lengthCm &&
        patch.widthCm === undefined &&
        patch.marginCm === undefined &&
        patch.gapCm === undefined &&
        patch.allowRotation === undefined &&
        patch.packingMode === undefined &&
        patch.compactRepeatMode === undefined &&
        !nextRoll.autoExtendLength &&
        !nextRoll.fitToObjects;

      const geometryChanged =
        (patch.widthCm !== undefined && patch.widthCm !== roll.widthCm) ||
        (patch.lengthCm !== undefined && patch.lengthCm !== roll.lengthCm) ||
        (patch.marginCm !== undefined && patch.marginCm !== roll.marginCm) ||
        (patch.gapCm !== undefined && patch.gapCm !== roll.gapCm) ||
        (patch.allowRotation !== undefined && patch.allowRotation !== roll.allowRotation) ||
        (patch.packingMode !== undefined && patch.packingMode !== roll.packingMode) ||
        (patch.compactRepeatMode !== undefined &&
          patch.compactRepeatMode !== roll.compactRepeatMode) ||
        (patch.autoExtendLength !== undefined &&
          patch.autoExtendLength !== roll.autoExtendLength) ||
        (patch.fitToObjects !== undefined && patch.fitToObjects !== roll.fitToObjects);

      if (geometryChanged && assets.length > 0) {
        pushHistory();
      }

      const resetGlobalDims =
        patch.widthCm !== undefined ||
        patch.lengthCm !== undefined ||
        patch.fitToObjects !== undefined ||
        patch.autoExtendLength !== undefined
          ? retainLockedPanelDimensions(panelDimensionsCm, lockedSheetIndices)
          : panelDimensionsCm;

      if (resetGlobalDims !== panelDimensionsCm) {
        setPanelDimensionsCm(resetGlobalDims);
      }
      setRoll(nextRoll);

      if (lengthOnlyChange) {
        const res = reconcileIncrementalNesting(
          assets,
          placedItems,
          lockedSheetIndices,
          nextRoll,
          exportSettings.includeColorBar,
          panelRepeatCounts,
          resetGlobalDims
        );
        setPlacedItems(res.placedItems);
        setPanelRepeatCounts(res.panelRepeatCounts);
        setEffectiveSheetLengthCm(res.effectiveSheetLengthCm);
        setUnplacedCount(res.unplacedCount);
        setActiveSheetIndex((prev) => {
          const maxSheet = res.placedItems.reduce((m, it) => Math.max(m, it.sheetIndex), 0);
          return findBestUnlockedSheetIndex(
            maxSheet + 1,
            lockedSheetIndices,
            Math.min(prev, maxSheet)
          );
        });
      } else if (geometryChanged) {
        executeAutoNest(
          assets,
          nextRoll,
          placedItems,
          lockedSheetIndices,
          exportSettings.includeColorBar,
          panelRepeatCounts,
          resetGlobalDims
        );
        if (
          lockedSheetIndices.length > 0 &&
          ((patch.widthCm !== undefined && patch.widthCm !== roll.widthCm) ||
            (patch.lengthCm !== undefined && patch.lengthCm !== roll.lengthCm))
        ) {
          showToast(
            `Ukuran panel diubah; ${lockedSheetIndices.length} panel terkunci tetap dipertahankan.`
          );
        }
      }
    },
    [
      roll,
      assets,
      placedItems,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      exportSettings.includeColorBar,
      executeAutoNest,
      pushHistory,
      showToast,
    ]
  );

  const handleFilesSelected = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const projectFiles = files.filter((f) => f.name.toLowerCase().endsWith('.nestprint'));
    const designFiles = files.filter((f) => !f.name.toLowerCase().endsWith('.nestprint'));

    if (projectFiles.length > 0) {
      setIsParsing(true);
      setParseError(null);
      try {
        hasUserInteractedRef.current = true;
        await handleImportProjectRef.current(projectFiles[0]);
      } catch (err) {
        setParseError(
          err instanceof Error
            ? err.message
            : `Gagal membuka file proyek "${projectFiles[0].name}".`
        );
      } finally {
        setIsParsing(false);
      }
      if (designFiles.length === 0) return;
    }

    setIsParsing(true);
    setParseError(null);
    const newlyAdded: DesignAsset[] = [];
    const sessionsToPick: ImportSession[] = [];

    for (const f of designFiles) {
      const ext = f.name.split('.').pop()?.toLowerCase() || '';
      try {
        if (ext === 'ai' || ext === 'pdf' || ext === 'psd') {
          const session = await extractImportSession(f);
          // For single-layer flattened PSD with only 1 item and no groups, still allow quick pick or direct add
          if (ext === 'psd' && session.candidates.length === 1) {
            const direct = candidatesToDesignAssets(session.candidates, session.fileName);
            newlyAdded.push(...direct);
          } else {
            sessionsToPick.push(session);
          }
        } else {
          const parsed = await parseDesignFile(f, { dpiMode: rasterImportDpiMode });
          newlyAdded.push(parsed);
        }
      } catch (err) {
        setParseError(
          err instanceof Error ? err.message : `Gagal memproses file "${f.name}".`
        );
      }
    }

    if (newlyAdded.length > 0) {
      pushHistory();
      const nextAssets = [...assets, ...newlyAdded];
      setSelectedAssetId(newlyAdded[0].id);
      commitAssetsIncremental(nextAssets, {
        toastBuilder: (landed) => {
          const targetTxt =
            landed.length > 0
              ? `Panel ${landed.map((idx) => idx + 1).join(', ')}`
              : 'kanvas';
          return lockedSheetIndices.length > 0
            ? `${newlyAdded.length} desain ditambahkan ke ${targetTxt} (panel terkunci tetap aman).`
            : `${newlyAdded.length} desain berhasil dimuat ke ${targetTxt}.`;
        },
      });
    }
    if (sessionsToPick.length > 0) {
      setImportQueue((prev) => [...prev, ...sessionsToPick]);
    }
    setIsParsing(false);
  };

  const activeImportSession = importQueue[0] || null;

  const handleConfirmImportSession = (selectedCandidates: ImportCandidate[]) => {
    if (!activeImportSession) return;
    const created = candidatesToDesignAssets(
      selectedCandidates,
      activeImportSession.fileName
    );
    if (created.length > 0) {
      pushHistory();
      const nextAssets = [...assets, ...created];
      setSelectedAssetId(created[0].id);
      commitAssetsIncremental(nextAssets, {
        toastBuilder: (landed) => {
          const targetTxt =
            landed.length > 0
              ? `Panel ${landed.map((idx) => idx + 1).join(', ')}`
              : 'antrean';
          return `${created.length} desain dari "${activeImportSession.fileName}" dimasukkan ke ${targetTxt}.`;
        },
      });
    }
    setImportQueue((prev) => prev.slice(1));
  };

  const handleCancelImportSession = () => {
    setImportQueue((prev) => prev.slice(1));
  };

  const handleTrimAsset = (assetId: string) => {
    let message: string | null = null;
    let changed = false;
    const nextAssets = assets.map((a) => {
      if (a.id !== assetId) return a;
      const trimmed = trimDesignAsset(a);
      if (trimmed === a) {
        message = `"${a.name}" sudah pas tanpa tepi transparan kosong.`;
      } else {
        changed = true;
        message = `"${a.name}" dipotong ke ${trimmed.widthCm} × ${trimmed.heightCm} cm.`;
      }
      return trimmed;
    });
    if (!changed) {
      if (message) showToast(message);
      return;
    }
    pushHistory();
    commitAssetsIncremental(nextAssets, {
      focusLanded: false,
      toastBuilder: () => message,
    });
  };

  const handleSplitAsset = (assetId: string) => {
    const target = assets.find((a) => a.id === assetId);
    if (!target) return;
    const lockedPanels = Array.from(
      new Set(
        placedItems
          .filter((it) => it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex))
          .map((it) => it.sheetIndex)
      )
    );
    if (lockedPanels.length > 0) {
      showToast(
        `Desain "${target.name}" ada di Panel ${lockedPanels.map((i) => i + 1).join(', ')} yang terkunci. Buka kunci dulu untuk memecah objek.`
      );
      return;
    }

    const parts = splitDesignAsset(target, 4);
    if (parts.length <= 1) {
      showToast(`"${target.name}" hanya berisi 1 objek desain utuh.`);
      return;
    }
    const idx = assets.findIndex((a) => a.id === assetId);
    if (idx === -1) return;
    pushHistory();
    const nextAssets = [...assets];
    nextAssets.splice(idx, 1, ...parts);
    setSelectedAssetId(parts[0].id);
    commitAssetsIncremental(nextAssets, {
      toastBuilder: () =>
        `"${target.name}" dipecah menjadi ${parts.length} desain terpisah.`,
    });
  };

  const handleDownloadSingleAssetPng = useCallback(
    async (asset: DesignAsset, filenameOverride?: string) => {
      try {
        const blob = await exportAssetToPngBlob(asset);
        const filename =
          filenameOverride ||
          buildAssetArchiveFilename(asset.name, asset.widthCm, asset.heightCm);
        triggerBlobDownload(blob, filename);
        showToast(`File "${filename}" diunduh.`);
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'Gagal mengekspor desain ke PNG.';
        showToast(msg);
        throw err;
      }
    },
    [showToast]
  );

  const handleAddArchivedAssetsToCanvas = useCallback(
    (
      archivedAssets: DesignAsset[],
      options?: { preserveArchiveQuantity?: boolean; sourceProjectName?: string }
    ) => {
      if (archivedAssets.length === 0) return;
      hasUserInteractedRef.current = true;
      pushHistory();
      const cloned = archivedAssets.map((a, idx) =>
        cloneAssetForCanvasAppend(a, {
          quantity: options?.preserveArchiveQuantity
            ? Math.max(1, a.quantity || 1)
            : 1,
          idGenerator: () =>
            `arch_${Date.now().toString(36)}_${idx}_${Math.random()
              .toString(36)
              .slice(2, 7)}`,
        })
      );
      const nextAssets = [...assets, ...cloned];
      setSelectedAssetId(cloned[0].id);
      setActiveTab('nesting');
      commitAssetsIncremental(nextAssets, {
        toastBuilder: (landed) => {
          const targetTxt =
            landed.length > 0
              ? `Panel ${landed.map((i) => i + 1).join(', ')}`
              : 'antrean';
          const sourceLabel = options?.sourceProjectName
            ? ` dari "${options.sourceProjectName}"`
            : '';
          if (cloned.length === 1) {
            return `"${cloned[0].name}"${sourceLabel} ditambahkan ke ${targetTxt}.`;
          }
          return `${cloned.length} desain${sourceLabel} ditambahkan ke ${targetTxt}.`;
        },
      });
    },
    [assets, commitAssetsIncremental, pushHistory]
  );

  const handleLoadSamples = () => {
    pushHistory();
    const samples = createSampleDesignAssets();
    const nextAssets = [...assets, ...samples];
    setSelectedAssetId(samples[0].id);
    setParseError(null);
    commitAssetsIncremental(nextAssets, {
      toastBuilder: (landed) =>
        landed.length > 0 && lockedSheetIndices.length > 0
          ? `4 contoh desain ditambahkan ke Panel ${landed.map((i) => i + 1).join(', ')}.`
          : `4 contoh desain DTF dimuat ke roll ${roll.widthCm} × ${roll.lengthCm} cm.`,
    });
  };

  const handleAddPantoneAsset = (asset: DesignAsset) => {
    pushHistory();
    const nextAssets = [...assets, asset];
    setSelectedAssetId(asset.id);
    setActiveTab('nesting');
    setParseError(null);
    commitAssetsIncremental(nextAssets, {
      toastBuilder: (landed) =>
        landed.length > 0
          ? `Chart Pantone (${asset.widthCm} × ${asset.heightCm} cm) ditambahkan ke Panel ${landed.map((i) => i + 1).join(', ')}.`
          : `Chart Pantone (${asset.widthCm} × ${asset.heightCm} cm) ditambahkan ke antrean.`,
    });
  };

  const handleUpdateAsset = (assetId: string, patch: Partial<DesignAsset>) => {
    const lockedCount = placedItems.reduce((sum, it) => {
      if (it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex)) {
        return sum + getSheetRepeatCount(panelRepeatCounts, it.sheetIndex);
      }
      return sum;
    }, 0);

    let safePatch = patch;
    if (patch.quantity !== undefined && patch.quantity < lockedCount) {
      safePatch = { ...patch, quantity: lockedCount };
      showToast(
        `Minimal qty ${lockedCount} karena sudah terpasang di panel terkunci (Sudah Print).`
      );
    }

    pushHistory();
    const nextAssets = assets.map((a) =>
      a.id === assetId ? { ...a, ...safePatch } : a
    );
    const onlyLockAspect =
      Object.keys(safePatch).length === 1 && safePatch.lockAspect !== undefined;

    if (onlyLockAspect) {
      setAssets(nextAssets);
      return;
    }

    commitAssetsIncremental(nextAssets, {
      focusLanded: patch.quantity !== undefined,
    });
  };

  const handleToggleAssetPriority = useCallback(
    (assetId: string) => {
      const target = assets.find((a) => a.id === assetId);
      if (!target) return;

      const nextPriority = !target.isPriority;
      const maxPriorityOrder = assets.reduce(
        (max, a) =>
          a.isPriority && typeof a.priorityOrder === 'number'
            ? Math.max(max, a.priorityOrder)
            : max,
        0
      );
      const nextPriorityOrder = nextPriority ? maxPriorityOrder + 1 : undefined;

      const lockedCount = placedItems.reduce((sum, it) => {
        if (it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex)) {
          return sum + getSheetRepeatCount(panelRepeatCounts, it.sheetIndex);
        }
        return sum;
      }, 0);

      pushHistory();
      const nextAssets = assets.map((a) =>
        a.id === assetId
          ? { ...a, isPriority: nextPriority, priorityOrder: nextPriorityOrder }
          : a
      );
      setAssets(nextAssets);
      if (nextPriority) {
        setSelectedAssetId(assetId);
      }

      const result = runAutoNesting(
        nextAssets,
        roll,
        placedItems,
        lockedSheetIndices,
        exportSettings.includeColorBar,
        panelRepeatCounts
      );

      setPlacedItems(result.placedItems);
      setPanelRepeatCounts(result.panelRepeatCounts);
      setPanelDimensionsCm(retainLockedPanelDimensions(panelDimensionsCm, lockedSheetIndices));
      setEffectiveSheetLengthCm(result.effectiveSheetLengthCm);
      setUnplacedCount(result.unplacedCount);
      setSelectedItemId(null);

      const lockedSet = new Set(lockedSheetIndices);
      const unlockedTargetSheets = Array.from(
        new Set(
          result.placedItems
            .filter((it) => it.assetId === assetId && !lockedSet.has(it.sheetIndex))
            .map((it) => it.sheetIndex)
        )
      ).sort((a, b) => a - b);

      if (nextPriority) {
        if (unlockedTargetSheets.length > 0) {
          setActiveSheetIndex(unlockedTargetSheets[0]);
          showToast(
            `"${target.name}" diprioritaskan (Express) ke bagian bawah Panel ${unlockedTargetSheets[0] + 1} agar keluar cetak lebih dulu.`
          );
        } else if (target.quantity <= 0) {
          showToast(
            `"${target.name}" ditandai Express. Tambah qty cetak agar masuk ke kanvas.`
          );
        } else if (lockedCount >= target.quantity) {
          showToast(
            `"${target.name}" ditandai Express, seluruh pcs sudah berada di panel terkunci.`
          );
        } else {
          showToast(`"${target.name}" ditandai Express dan antrean diperbarui.`);
        }
      } else {
        const maxSheet = result.placedItems.reduce(
          (m, it) => Math.max(m, it.sheetIndex),
          0
        );
        setActiveSheetIndex((prev) =>
          findBestUnlockedSheetIndex(maxSheet + 1, lockedSheetIndices, Math.min(prev, maxSheet))
        );
        showToast(`Prioritas Express "${target.name}" dimatikan.`);
      }
    },
    [
      assets,
      placedItems,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      roll,
      exportSettings.includeColorBar,
      pushHistory,
      showToast,
    ]
  );

  const handleRemoveAsset = (assetId: string) => {
    const lockedPanels = Array.from(
      new Set(
        placedItems
          .filter((it) => it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex))
          .map((it) => it.sheetIndex)
      )
    ).sort((a, b) => a - b);

    if (lockedPanels.length > 0) {
      showToast(
        `Desain masih berada di Panel ${lockedPanels.map((i) => i + 1).join(', ')} yang terkunci (Sudah Print). Buka kunci dulu untuk menghapus.`
      );
      return;
    }

    pushHistory();
    const nextAssets = assets.filter((a) => a.id !== assetId);
    if (selectedAssetId === assetId) setSelectedAssetId(null);
    commitAssetsIncremental(nextAssets, { focusLanded: false });
  };

  const handleResetWorkspace = useCallback(() => {
    if (
      assets.length === 0 &&
      placedItems.length === 0 &&
      textLabels.length === 0 &&
      manualCutLines.length === 0
    ) {
      return;
    }
    pushHistory();
    setAssets([]);
    setPlacedItems([]);
    setTextLabels([]);
    setManualCutLines([]);
    setLockedSheetIndices([]);
    setPanelRepeatCounts({});
    setPanelDimensionsCm({});
    setUnplacedCount(0);
    setSelectedAssetId(null);
    setSelectedItemId(null);
    setSelectedLabelId(null);
    setSelectedCutLineId(null);
    setCropAssetId(null);
    setActiveSheetIndex(0);
    setEffectiveSheetLengthCm(roll.lengthCm);
    setActiveProjectId(null);
    setActiveProjectName('');
    setActiveProjectDate(getTodayDateKey());
    setAskSaveLocationEachSave(false);
    updateSessionSaveTarget(null);
    setCarryoverSavePrompt(null);
    clearSavedWorkspace().catch(() => {});
    showToast('Kanvas dibersihkan untuk roll produksi baru.');
  }, [
    assets.length,
    placedItems.length,
    textLabels.length,
    manualCutLines.length,
    pushHistory,
    roll.lengthCm,
    setSelectedItemId,
    showToast,
    updateSessionSaveTarget,
  ]);

  const handleCloseSheet = useCallback(
    (targetSheetIndex: number) => {
      if (
        assets.length === 0 &&
        placedItems.length === 0 &&
        lockedSheetIndices.length === 0 &&
        textLabels.length === 0 &&
        manualCutLines.length === 0
      ) {
        return;
      }
      pushHistory();
      const res = closePanelAndReindex({
        targetSheetIndex,
        assets,
        placedItems,
        textLabels,
        manualCutLines,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        activeSheetIndex,
        selectedItemId,
        selectedAssetId,
      });

      setAssets(res.assets);
      setPlacedItems(res.placedItems);
      setTextLabels(res.textLabels);
      setManualCutLines(res.manualCutLines);
      setLockedSheetIndices(res.lockedSheetIndices);
      setPanelRepeatCounts(res.panelRepeatCounts);
      setPanelDimensionsCm(res.panelDimensionsCm);
      setActiveSheetIndex(res.activeSheetIndex);
      setSelectedItemId(res.selectedItemId);
      setSelectedAssetId(res.selectedAssetId);
      setSelectedLabelId((prev) =>
        prev && res.textLabels.some((l) => l.id === prev) ? prev : null
      );
      setSelectedCutLineId((prev) =>
        prev && res.manualCutLines.some((c) => c.id === prev) ? prev : null
      );

      const todayKey = getTodayDateKey();
      const rolled = rolloverProjectContextToToday({
        projectId: activeProjectId,
        projectName: activeProjectName,
        projectDate: activeProjectDate,
        todayDateKey: todayKey,
        hasRemainingAssets: res.assets.length > 0,
      });
      if (rolled.rolledOverFromDate) {
        setActiveProjectId(rolled.projectId);
        setActiveProjectName(rolled.projectName);
        setActiveProjectDate(rolled.projectDate);
        if (rolled.shouldPromptSaveLocation) {
          setAskSaveLocationEachSave(true);
          updateSessionSaveTarget(null);
          setCarryoverSavePrompt({
            mode: 'rollover',
            rolledOverFromDate: rolled.rolledOverFromDate,
            initialName: resolveCarryoverSuggestedName(rolled.projectName, todayKey),
            initialDate: todayKey,
          });
        }
      }

      if (res.assets.length === 0) {
        setAskSaveLocationEachSave(false);
        updateSessionSaveTarget(null);
        setUnplacedCount(0);
        setEffectiveSheetLengthCm(roll.lengthCm);
        showToast(
          `Panel ${targetSheetIndex + 1} ditutup. Roll kosong siap cetak berikutnya di Panel 1 (${exportSettings.filePrefix || 'DTF'}1).`
        );
        return;
      }

      if (res.placedItems.length === 0) {
        setEffectiveSheetLengthCm(roll.lengthCm);
      } else if (roll.fitToObjects) {
        setEffectiveSheetLengthCm(
          getPanelHeightCm(
            res.placedItems,
            res.activeSheetIndex,
            roll,
            roll.lengthCm,
            exportSettings.includeColorBar,
            res.panelDimensionsCm,
            res.lockedSheetIndices
          )
        );
      }

      const prefix = (exportSettings.filePrefix || 'DTF').trim() || 'DTF';
      const rolloverSuffix = rolled.rolledOverFromDate
        ? ` Tanggal proyek diperbarui ke ${todayKey}.`
        : '';
      if (targetSheetIndex === 0) {
        showToast(
          `Panel 1 ditutup (${res.removedPieceCount} pcs selesai). Panel berikutnya bergeser menjadi Panel 1 (siap export ${prefix}1).${rolloverSuffix}`
        );
      } else {
        showToast(
          `Panel ${targetSheetIndex + 1} ditutup (${res.removedPieceCount} pcs selesai) & antrean panel dirapikan.${rolloverSuffix}`
        );
      }
    },
    [
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      activeSheetIndex,
      selectedItemId,
      selectedAssetId,
      activeProjectId,
      activeProjectName,
      activeProjectDate,
      roll,
      exportSettings.includeColorBar,
      exportSettings.filePrefix,
      pushHistory,
      setSelectedItemId,
      showToast,
      updateSessionSaveTarget,
    ]
  );

  const handleCloseLockedSheets = useCallback(() => {
    if (lockedSheetIndices.length === 0) return;
    pushHistory();
    const res = closeLockedPanelsAndReindex({
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      activeSheetIndex,
      selectedItemId,
      selectedAssetId,
    });

    setAssets(res.assets);
    setPlacedItems(res.placedItems);
    setTextLabels(res.textLabels);
    setManualCutLines(res.manualCutLines);
    setLockedSheetIndices(res.lockedSheetIndices);
    setPanelRepeatCounts(res.panelRepeatCounts);
    setPanelDimensionsCm(res.panelDimensionsCm);
    setActiveSheetIndex(res.activeSheetIndex);
    setSelectedItemId(res.selectedItemId);
    setSelectedAssetId(res.selectedAssetId);
    setSelectedLabelId((prev) =>
      prev && res.textLabels.some((l) => l.id === prev) ? prev : null
    );
    setSelectedCutLineId((prev) =>
      prev && res.manualCutLines.some((c) => c.id === prev) ? prev : null
    );

    const todayKey = getTodayDateKey();
    const rolled = rolloverProjectContextToToday({
      projectId: activeProjectId,
      projectName: activeProjectName,
      projectDate: activeProjectDate,
      todayDateKey: todayKey,
      hasRemainingAssets: res.assets.length > 0,
    });
    if (rolled.rolledOverFromDate) {
      setActiveProjectId(rolled.projectId);
      setActiveProjectName(rolled.projectName);
      setActiveProjectDate(rolled.projectDate);
      if (rolled.shouldPromptSaveLocation) {
        setAskSaveLocationEachSave(true);
        updateSessionSaveTarget(null);
        setCarryoverSavePrompt({
          mode: 'rollover',
          rolledOverFromDate: rolled.rolledOverFromDate,
          initialName: resolveCarryoverSuggestedName(rolled.projectName, todayKey),
          initialDate: todayKey,
        });
      }
    }

    const prefix = (exportSettings.filePrefix || 'DTF').trim() || 'DTF';
    if (res.assets.length === 0) {
      setAskSaveLocationEachSave(false);
      updateSessionSaveTarget(null);
      setUnplacedCount(0);
      setEffectiveSheetLengthCm(roll.lengthCm);
      showToast(
        `${res.closedPanelCount} panel terkunci ditutup (${res.removedPieceCount} pcs selesai). Roll kosong siap cetak baru di Panel 1 (${prefix}1).`
      );
      return;
    }

    if (res.placedItems.length === 0) {
      setEffectiveSheetLengthCm(roll.lengthCm);
    } else if (roll.fitToObjects) {
      setEffectiveSheetLengthCm(
        getPanelHeightCm(
          res.placedItems,
          res.activeSheetIndex,
          roll,
          roll.lengthCm,
          exportSettings.includeColorBar,
          res.panelDimensionsCm,
          res.lockedSheetIndices
        )
      );
    }

    const rolloverSuffix = rolled.rolledOverFromDate
      ? ` Tanggal proyek diperbarui ke ${todayKey}.`
      : '';
    showToast(
      `${res.closedPanelCount} panel terkunci ditutup (${res.removedPieceCount} pcs selesai). Panel sisa menjadi Panel 1 (siap export ${prefix}1).${rolloverSuffix}`
    );
  }, [
    lockedSheetIndices,
    assets,
    placedItems,
    textLabels,
    manualCutLines,
    panelRepeatCounts,
    panelDimensionsCm,
    activeSheetIndex,
    selectedItemId,
    selectedAssetId,
    activeProjectId,
    activeProjectName,
    activeProjectDate,
    roll,
    exportSettings.includeColorBar,
    exportSettings.filePrefix,
    pushHistory,
    setSelectedItemId,
    showToast,
    updateSessionSaveTarget,
  ]);

  const syncFittedSheetLength = useCallback(
    (
      nextItems: PlacedItem[],
      targetSheetIdx: number = activeSheetIndex,
      colorBarEnabled: boolean = exportSettings.includeColorBar
    ) => {
      if (!roll.fitToObjects && !roll.autoExtendLength) return;
      if (roll.fitToObjects) {
        setEffectiveSheetLengthCm(
          getPanelHeightCm(
            nextItems,
            targetSheetIdx,
            roll,
            roll.lengthCm,
            colorBarEnabled,
            panelDimensionsCm,
            lockedSheetIndices
          )
        );
        return;
      }
      const lockedSet = new Set(lockedSheetIndices);
      const bottomReserve = getBottomReserveCm(roll.marginCm, colorBarEnabled);
      let maxB = 0;
      for (const it of nextItems) {
        if (!lockedSet.has(it.sheetIndex)) {
          maxB = Math.max(maxB, it.yCm + it.heightCm + bottomReserve);
        }
      }
      setEffectiveSheetLengthCm(
        Math.max(roll.lengthCm, Math.ceil(Math.max(bottomReserve, maxB)))
      );
    },
    [roll, activeSheetIndex, lockedSheetIndices, panelDimensionsCm, exportSettings.includeColorBar]
  );

  const handleMoveItems = useCallback(
    (moves: Array<{ itemId: string; xCm: number; yCm: number }>) => {
      if (moves.length === 0) return;
      const moveMap = new Map(moves.map((m) => [m.itemId, m]));
      let touchedSheet = activeSheetIndex;
      const next = placedItems.map((it) => {
        const m = moveMap.get(it.id);
        if (!m) return it;
        if (lockedSheetIndices.includes(it.sheetIndex)) return it;
        touchedSheet = it.sheetIndex;
        return { ...it, xCm: m.xCm, yCm: m.yCm };
      });
      setPlacedItems(next);
      syncFittedSheetLength(next, touchedSheet);
    },
    [placedItems, lockedSheetIndices, activeSheetIndex, syncFittedSheetLength]
  );

  const handleRotateItem = useCallback(
    (itemId: string) => {
      const target = placedItems.find((it) => it.id === itemId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      pushHistory();
      const targetW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelLimitH =
        roll.fitToObjects && !panelDimensionsCm[target.sheetIndex]
          ? Math.max(
              roll.lengthCm,
              getPanelHeightCm(
                placedItems,
                target.sheetIndex,
                roll,
                effectiveSheetLengthCm,
                exportSettings.includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              )
            )
          : getPanelHeightCm(
              placedItems,
              target.sheetIndex,
              roll,
              effectiveSheetLengthCm,
              exportSettings.includeColorBar,
              panelDimensionsCm,
              lockedSheetIndices
            );
      const next = placedItems.map((it) => {
        if (it.id !== itemId) return it;
        const nextDeg = (((it.rotationDeg || 0) + 90) % 360) as RotationDeg;
        const nextW = it.heightCm;
        const nextH = it.widthCm;
        const clampedX = Math.min(it.xCm, Math.max(0, targetW - nextW));
        const clampedY = Math.min(it.yCm, Math.max(0, panelLimitH - nextH));
        return {
          ...it,
          widthCm: nextW,
          heightCm: nextH,
          xCm: Number(clampedX.toFixed(2)),
          yCm: Number(clampedY.toFixed(2)),
          rotationDeg: nextDeg,
        };
      });
      setPlacedItems(next);
      syncFittedSheetLength(next, target.sheetIndex);
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
    ]
  );

  const handleDuplicateItems = useCallback(
    (itemIds: string[]) => {
      const idSet = new Set(itemIds);
      const targets = placedItems.filter((it) => idSet.has(it.id));
      if (targets.length === 0) return;
      const unlockedTargets = targets.filter((t) => !lockedSheetIndices.includes(t.sheetIndex));
      if (unlockedTargets.length === 0) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }
      pushHistory();
      const clones: PlacedItem[] = [];
      for (const target of unlockedTargets) {
        const targetW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
        const panelLimitH =
          roll.fitToObjects && !panelDimensionsCm[target.sheetIndex]
            ? Math.max(
                roll.lengthCm,
                getPanelHeightCm(
                  placedItems,
                  target.sheetIndex,
                  roll,
                  effectiveSheetLengthCm,
                  exportSettings.includeColorBar,
                  panelDimensionsCm,
                  lockedSheetIndices
                )
              )
            : getPanelHeightCm(
                placedItems,
                target.sheetIndex,
                roll,
                effectiveSheetLengthCm,
                exportSettings.includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              );
        const offsetX = Math.min(target.xCm + 1.5, Math.max(0, targetW - target.widthCm));
        const offsetY = Math.min(target.yCm + 1.5, Math.max(0, panelLimitH - target.heightCm));
        clones.push({
          ...target,
          id: `dup_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          xCm: Number(offsetX.toFixed(2)),
          yCm: Number(offsetY.toFixed(2)),
        });
      }
      const next = [...placedItems, ...clones];
      setPlacedItems(next);
      setSelectedItemIds(clones.map((c) => c.id));
      syncFittedSheetLength(next, unlockedTargets[0].sheetIndex);
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
    ]
  );

  const handleDeleteItems = useCallback(
    (itemIds: string[]) => {
      const idSet = new Set(itemIds);
      const targets = placedItems.filter((it) => idSet.has(it.id));
      if (targets.length === 0) return;
      const unlockedTargets = targets.filter((t) => !lockedSheetIndices.includes(t.sheetIndex));
      if (unlockedTargets.length === 0) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }
      pushHistory();
      const removeSet = new Set(unlockedTargets.map((u) => u.id));
      const next = placedItems.filter((it) => !removeSet.has(it.id));
      setPlacedItems(next);
      setSelectedItemIds((prev) => prev.filter((id) => !removeSet.has(id)));
      syncFittedSheetLength(next, unlockedTargets[0].sheetIndex);
    },
    [placedItems, lockedSheetIndices, handleLockedEditAttempt, pushHistory, syncFittedSheetLength]
  );

  const handleAlignItems = useCallback(
    (itemIds: string[], mode: CanvasAlignMode) => {
      const first = placedItems.find((it) => itemIds.includes(it.id));
      if (!first) return;
      if (lockedSheetIndices.includes(first.sheetIndex)) {
        handleLockedEditAttempt(first.sheetIndex);
        return;
      }
      const panelW = getPanelWidthCm(first.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        first.sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      const bottomReserve = getBottomReserveCm(roll.marginCm, exportSettings.includeColorBar);
      const next = alignOrDistributeItems({
        placedItems,
        selectedIds: itemIds,
        mode,
        panelWidthCm: panelW,
        panelHeightCm: panelH,
        marginCm: roll.marginCm,
        bottomReserveCm: bottomReserve,
        gapCm: roll.gapCm,
        lockedSheetIndices,
      });
      if (next !== placedItems) {
        pushHistory();
        setPlacedItems(next);
        syncFittedSheetLength(next, first.sheetIndex);
      }
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
    ]
  );

  const handleMirrorItems = useCallback(
    (itemIds: string[]) => {
      const targets = placedItems.filter((it) => itemIds.includes(it.id));
      if (targets.length === 0) return;
      if (targets.every((t) => lockedSheetIndices.includes(t.sheetIndex))) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }
      pushHistory();
      setPlacedItems(toggleItemsMirror(placedItems, itemIds, lockedSheetIndices));
    },
    [placedItems, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleSetItemsAngle = useCallback(
    (itemIds: string[], angleDeg: number) => {
      const targets = placedItems.filter((it) => itemIds.includes(it.id));
      if (targets.length === 0) return;
      if (targets.every((t) => lockedSheetIndices.includes(t.sheetIndex))) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }
      const targetSheet = targets[0].sheetIndex;
      const panelW = getPanelWidthCm(targetSheet, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        targetSheet,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      pushHistory();
      const next = setItemsRotationAngle({
        placedItems,
        selectedIds: itemIds,
        angleDeg,
        assets,
        panelWidthCm: panelW,
        panelHeightCm: panelH,
        lockedSheetIndices,
      });
      setPlacedItems(next);
      syncFittedSheetLength(next, targetSheet);
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      assets,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
    ]
  );

  const handleApplyPreflightFix = useCallback(
    (assetId: string, action: 'thicken_lines' | 'harden_alpha' | 'reset') => {
      const target = assets.find((a) => a.id === assetId);
      if (!target) return;
      if (action === 'reset') {
        if (!target.originalCanvas) return;
        pushHistory();
        const restoredUrl = target.originalCanvas.toDataURL('image/png');
        setAssets((prev) =>
          prev.map((a) =>
            a.id === assetId
              ? {
                  ...a,
                  canvas: target.originalCanvas!,
                  previewUrl: restoredUrl,
                  originalCanvas: undefined,
                }
              : a
          )
        );
        showToast(`"${target.name}" dikembalikan ke kanvas asli.`);
        return;
      }

      const baseOriginal = target.originalCanvas || target.canvas;
      const fixedCanvas = createMitigatedAssetCanvas(target.canvas, action);
      const fixedUrl = fixedCanvas.toDataURL('image/png');
      pushHistory();
      setAssets((prev) =>
        prev.map((a) =>
          a.id === assetId
            ? {
                ...a,
                canvas: fixedCanvas,
                previewUrl: fixedUrl,
                originalCanvas: baseOriginal,
              }
            : a
        )
      );
      showToast(
        action === 'thicken_lines'
          ? `"${target.name}" diperkuat (+1 px non-destruktif) agar garis tipis aman saat press.`
          : `Tepi alpha "${target.name}" dikeraskan agar bayangan tidak mencetak putih pucat.`
      );
    },
    [assets, pushHistory, showToast]
  );

  const handleApplyManualCrop = useCallback(
    (assetId: string, rectPx: ManualCropRectPx) => {
      const target = assets.find((a) => a.id === assetId);
      if (!target) return;
      const lockedPanels = Array.from(
        new Set(
          placedItems
            .filter((it) => it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex))
            .map((it) => it.sheetIndex)
        )
      );
      if (lockedPanels.length > 0) {
        showToast(
          `Desain "${target.name}" berada di Panel ${lockedPanels
            .map((i) => i + 1)
            .join(', ')} yang terkunci. Buka kunci dulu untuk crop.`
        );
        return;
      }
      const cropped = cropDesignAssetByPx(target, rectPx);
      if (cropped === target) {
        setCropAssetId(null);
        return;
      }
      pushHistory();
      const nextAssets = assets.map((a) => (a.id === assetId ? cropped : a));
      setCropAssetId(null);
      commitAssetsIncremental(nextAssets, {
        focusLanded: false,
        toastBuilder: () =>
          `"${target.name}" di-crop menjadi ${cropped.widthCm} × ${cropped.heightCm} cm.`,
      });
    },
    [assets, placedItems, lockedSheetIndices, pushHistory, commitAssetsIncremental, showToast]
  );

  const handleRestoreOriginalAsset = useCallback(
    (assetId: string) => {
      const target = assets.find((a) => a.id === assetId);
      if (!target || !target.originalCanvas) return;
      const lockedPanels = Array.from(
        new Set(
          placedItems
            .filter((it) => it.assetId === assetId && lockedSheetIndices.includes(it.sheetIndex))
            .map((it) => it.sheetIndex)
        )
      );
      if (lockedPanels.length > 0) {
        showToast(
          `Desain "${target.name}" berada di Panel ${lockedPanels
            .map((i) => i + 1)
            .join(', ')} yang terkunci.`
        );
        return;
      }
      const orig = target.originalCanvas;
      const restoredDims = computeCroppedAssetPhysicalSize({
        srcWidthPx: target.canvas.width,
        srcHeightPx: target.canvas.height,
        srcWidthCm: target.widthCm,
        srcHeightCm: target.heightCm,
        cropWidthPx: orig.width,
        cropHeightPx: orig.height,
      });
      const restoredAsset: DesignAsset = {
        ...target,
        canvas: orig,
        originalCanvas: undefined,
        pixelWidth: orig.width,
        pixelHeight: orig.height,
        widthCm: restoredDims.widthCm,
        heightCm: restoredDims.heightCm,
        previewUrl: makeThumbUrl(orig),
      };
      pushHistory();
      const nextAssets = assets.map((a) => (a.id === assetId ? restoredAsset : a));
      setCropAssetId(null);
      commitAssetsIncremental(nextAssets, {
        focusLanded: false,
        toastBuilder: () =>
          `"${target.name}" dipulihkan ke file asli (${restoredAsset.widthCm} × ${restoredAsset.heightCm} cm).`,
      });
    },
    [assets, placedItems, lockedSheetIndices, pushHistory, commitAssetsIncremental, showToast]
  );

  const handleSetItemsCutMark = useCallback(
    (itemIds: string[], mode: ItemCutMarkMode, offsetMm?: number) => {
      const idSet = new Set(itemIds);
      const targets = placedItems.filter((it) => idSet.has(it.id));
      if (targets.length === 0) return;
      if (targets.every((t) => lockedSheetIndices.includes(t.sheetIndex))) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }
      pushHistory();
      const lockedSet = new Set(lockedSheetIndices);
      const safeOffset =
        offsetMm === undefined
          ? undefined
          : Math.max(0, Math.min(8, Number(offsetMm.toFixed(1))));
      setPlacedItems((prev) =>
        prev.map((it) =>
          idSet.has(it.id) && !lockedSet.has(it.sheetIndex)
            ? {
                ...it,
                cutMarkMode: mode,
                cutMarkOffsetMm: safeOffset ?? it.cutMarkOffsetMm ?? 2,
              }
            : it
        )
      );
    },
    [placedItems, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleSetItemsCutMarkLabel = useCallback(
    (itemIds: string[], label: string, pos?: 'auto' | 'top' | 'bottom') => {
      const idSet = new Set(itemIds);
      const targets = placedItems.filter((it) => idSet.has(it.id));
      if (targets.length === 0) return;
      if (targets.every((t) => lockedSheetIndices.includes(t.sheetIndex))) {
        handleLockedEditAttempt(targets[0].sheetIndex);
        return;
      }

      const nextLabel = label.slice(0, 32);
      const prevFirstLabel = targets[0].cutMarkLabel || '';
      const nextPos = pos ?? targets[0].cutMarkLabelPos ?? 'auto';
      const isPosOnly =
        pos !== undefined &&
        nextPos !== (targets[0].cutMarkLabelPos ?? 'auto') &&
        nextLabel === prevFirstLabel;
      const isSingleCharEdit =
        !isPosOnly &&
        nextLabel !== '' &&
        Math.abs(nextLabel.length - prevFirstLabel.length) <= 1;

      if (isSingleCharEdit) {
        if (!cutMarkLabelBurstRef.current) {
          pushHistory();
          cutMarkLabelBurstRef.current = true;
        }
        if (cutMarkLabelBurstTimerRef.current !== null) {
          window.clearTimeout(cutMarkLabelBurstTimerRef.current);
        }
        cutMarkLabelBurstTimerRef.current = window.setTimeout(() => {
          cutMarkLabelBurstRef.current = false;
          cutMarkLabelBurstTimerRef.current = null;
        }, 450);
      } else {
        pushHistory();
      }

      const lockedSet = new Set(lockedSheetIndices);
      setPlacedItems((prev) =>
        prev.map((it) =>
          idSet.has(it.id) && !lockedSet.has(it.sheetIndex)
            ? {
                ...it,
                cutMarkLabel: nextLabel.length > 0 ? nextLabel : undefined,
                cutMarkLabelPos:
                  nextLabel.length > 0 ? (pos ?? it.cutMarkLabelPos ?? 'auto') : undefined,
              }
            : it
        )
      );
    },
    [placedItems, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleTogglePanelContourCut = useCallback(
    (sheetIndex: number) => {
      if (lockedSheetIndices.includes(sheetIndex)) {
        handleLockedEditAttempt(sheetIndex);
        return;
      }
      const targets = placedItems.filter((it) => it.sheetIndex === sheetIndex);
      if (targets.length === 0) return;
      const allContour = targets.every((it) => it.cutMarkMode === 'contour');
      const nextMode: ItemCutMarkMode = allContour ? 'none' : 'contour';
      pushHistory();
      setPlacedItems((prev) =>
        prev.map((it) =>
          it.sheetIndex === sheetIndex
            ? {
                ...it,
                cutMarkMode: nextMode,
                cutMarkOffsetMm: it.cutMarkOffsetMm ?? 2,
              }
            : it
        )
      );
      showToast(
        nextMode === 'contour'
          ? `Garis potong kontur (ikuti bentuk objek) dipasang ke ${targets.length} desain di Panel ${sheetIndex + 1} (CMYK saja).`
          : `Garis potong kontur di Panel ${sheetIndex + 1} dimatikan.`
      );
    },
    [placedItems, lockedSheetIndices, handleLockedEditAttempt, pushHistory, showToast]
  );

  const handleAddTextLabel = useCallback(
    (sheetIndex: number) => {
      if (lockedSheetIndices.includes(sheetIndex)) {
        handleLockedEditAttempt(sheetIndex);
        return;
      }
      const panelW = getPanelWidthCm(sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      pushHistory();
      const label = createDefaultTextLabel({
        sheetIndex,
        panelWidthCm: panelW,
        panelHeightCm: panelH,
        existingCount: textLabels.filter((l) => l.sheetIndex === sheetIndex).length,
      });
      setTextLabels((prev) => [...prev, label]);
      setSelectedItemIds([]);
      setSelectedCutLineId(null);
      setSelectedLabelId(label.id);
    },
    [
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      textLabels,
      handleLockedEditAttempt,
      pushHistory,
    ]
  );

  const handleUpdateTextLabel = useCallback(
    (labelId: string, patch: Partial<CanvasTextLabel>) => {
      const target = textLabels.find((l) => l.id === labelId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      const isTextOnly = Object.keys(patch).length === 1 && patch.text !== undefined;
      if (isTextOnly) {
        if (!labelEditBurstRef.current) {
          pushHistory();
          labelEditBurstRef.current = true;
        }
        if (labelEditBurstTimerRef.current !== null) {
          window.clearTimeout(labelEditBurstTimerRef.current);
        }
        labelEditBurstTimerRef.current = window.setTimeout(() => {
          labelEditBurstRef.current = false;
          labelEditBurstTimerRef.current = null;
        }, 450);
      } else {
        pushHistory();
      }
      const panelW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        target.sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      setTextLabels((prev) =>
        prev.map((l) =>
          l.id === labelId
            ? clampTextLabelPosition({ ...l, ...patch }, panelW, panelH)
            : l
        )
      );
    },
    [
      textLabels,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
    ]
  );

  const handleMoveTextLabel = useCallback(
    (labelId: string, xCm: number, yCm: number) => {
      const target = textLabels.find((l) => l.id === labelId);
      if (!target || lockedSheetIndices.includes(target.sheetIndex)) return;
      const panelW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        target.sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      setTextLabels((prev) =>
        prev.map((l) =>
          l.id === labelId
            ? clampTextLabelPosition({ ...l, xCm, yCm }, panelW, panelH)
            : l
        )
      );
    },
    [
      textLabels,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
    ]
  );

  const handleDuplicateTextLabel = useCallback(
    (labelId: string) => {
      const target = textLabels.find((l) => l.id === labelId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      const panelW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        target.sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      pushHistory();
      const dup = clampTextLabelPosition(
        {
          ...target,
          id: `lbl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
          xCm: target.xCm + 1.2,
          yCm: target.yCm + 1.2,
        },
        panelW,
        panelH
      );
      setTextLabels((prev) => [...prev, dup]);
      setSelectedLabelId(dup.id);
    },
    [
      textLabels,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
    ]
  );

  const handleDeleteTextLabel = useCallback(
    (labelId: string) => {
      const target = textLabels.find((l) => l.id === labelId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      pushHistory();
      setTextLabels((prev) => prev.filter((l) => l.id !== labelId));
      setSelectedLabelId((prev) => (prev === labelId ? null : prev));
    },
    [textLabels, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleAddCutLine = useCallback(
    (sheetIndex: number, orientation: 'horizontal' | 'vertical') => {
      if (lockedSheetIndices.includes(sheetIndex)) {
        handleLockedEditAttempt(sheetIndex);
        return;
      }
      const panelW = getPanelWidthCm(sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      const sameSheetCount = manualCutLines.filter(
        (l) => l.sheetIndex === sheetIndex && l.orientation === orientation
      ).length;
      const basePos =
        orientation === 'horizontal'
          ? panelH * 0.5 + ((sameSheetCount % 5) - 2) * 3
          : panelW * 0.5 + ((sameSheetCount % 5) - 2) * 3;
      const posCm = clampCutLinePosCm(basePos, orientation, panelW, panelH);

      pushHistory();
      const line: CanvasCutLine = {
        id: `cut_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        sheetIndex,
        orientation,
        posCm,
        style: 'dashed',
        colorMode: 'dark',
        skipWhiteInk: true,
      };
      setManualCutLines((prev) => [...prev, line]);
      setSelectedItemIds([]);
      setSelectedLabelId(null);
      setSelectedCutLineId(line.id);
    },
    [
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      manualCutLines,
      handleLockedEditAttempt,
      pushHistory,
    ]
  );

  const handleUpdateCutLine = useCallback(
    (lineId: string, patch: Partial<CanvasCutLine>) => {
      const target = manualCutLines.find((l) => l.id === lineId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      pushHistory();
      setManualCutLines((prev) =>
        prev.map((l) => (l.id === lineId ? { ...l, ...patch } : l))
      );
    },
    [manualCutLines, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleMoveCutLine = useCallback(
    (lineId: string, posCm: number) => {
      const target = manualCutLines.find((l) => l.id === lineId);
      if (!target || lockedSheetIndices.includes(target.sheetIndex)) return;
      const panelW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        target.sheetIndex,
        roll,
        effectiveSheetLengthCm,
        exportSettings.includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      const clamped = clampCutLinePosCm(posCm, target.orientation, panelW, panelH);
      setManualCutLines((prev) =>
        prev.map((l) => (l.id === lineId ? { ...l, posCm: clamped } : l))
      );
    },
    [
      manualCutLines,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      placedItems,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
    ]
  );

  const handleDeleteCutLine = useCallback(
    (lineId: string) => {
      const target = manualCutLines.find((l) => l.id === lineId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      pushHistory();
      setManualCutLines((prev) => prev.filter((l) => l.id !== lineId));
      setSelectedCutLineId((prev) => (prev === lineId ? null : prev));
    },
    [manualCutLines, lockedSheetIndices, handleLockedEditAttempt, pushHistory]
  );

  const handleUpdateShopProfile = useCallback((patch: Partial<ShopProfile>) => {
    setShopProfile((prev) => {
      const next = { ...prev, ...patch };
      saveShopProfile(next);
      return next;
    });
  }, []);

  const handleApplyMachineProfile = useCallback(
    (profileId: string) => {
      const target = machineProfiles.find((p) => p.id === profileId);
      if (!target) return;
      if (assets.length > 0) pushHistory();
      setRoll({ ...target.roll });
      setSpotConfig({ ...target.spotConfig });
      setExportSettings((prev) => ({
        ...prev,
        ...target.exportSettings,
      }));
      setShopProfile((prev) => {
        const next = { ...prev, activeMachineProfileId: target.id };
        saveShopProfile(next);
        return next;
      });
      if (assets.length > 0) {
        executeAutoNest(
          assets,
          target.roll,
          placedItems,
          lockedSheetIndices,
          target.exportSettings.includeColorBar,
          panelRepeatCounts,
          retainLockedPanelDimensions(panelDimensionsCm, lockedSheetIndices)
        );
      }
      showToast(`Profil mesin "${target.name}" diterapkan.`);
    },
    [
      machineProfiles,
      assets,
      placedItems,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      pushHistory,
      executeAutoNest,
      showToast,
    ]
  );

  const handleSaveCurrentToActiveProfile = useCallback(
    (customName?: string) => {
      const activeId = shopProfile.activeMachineProfileId || machineProfiles[0]?.id;
      const existing = machineProfiles.find((p) => p.id === activeId);
      const updated = createMachineProfileFromState({
        id: existing?.id,
        name: customName?.trim() || existing?.name || 'Profil Mesin Kustom',
        roll,
        spotConfig,
        exportSettings,
      });
      const nextList = existing
        ? machineProfiles.map((p) => (p.id === existing.id ? updated : p))
        : [...machineProfiles, updated];
      setMachineProfiles(nextList);
      saveMachineProfiles(nextList);
      handleUpdateShopProfile({ activeMachineProfileId: updated.id });
      showToast(`Pengaturan disimpan ke profil "${updated.name}".`);
    },
    [
      shopProfile.activeMachineProfileId,
      machineProfiles,
      roll,
      spotConfig,
      exportSettings,
      handleUpdateShopProfile,
      showToast,
    ]
  );

  const handleCreateMachineProfile = useCallback(
    (name: string) => {
      const created = createMachineProfileFromState({
        name,
        roll,
        spotConfig,
        exportSettings,
      });
      const nextList = [...machineProfiles, created];
      setMachineProfiles(nextList);
      saveMachineProfiles(nextList);
      handleUpdateShopProfile({ activeMachineProfileId: created.id });
      showToast(`Profil mesin baru "${created.name}" dibuat.`);
    },
    [machineProfiles, roll, spotConfig, exportSettings, handleUpdateShopProfile, showToast]
  );

  const handleDuplicateMachineProfile = useCallback(
    (profileId: string) => {
      const res = duplicateMachineProfile(machineProfiles, profileId);
      if (!res.created) return;
      setMachineProfiles(res.profiles);
      saveMachineProfiles(res.profiles);
      handleUpdateShopProfile({ activeMachineProfileId: res.created.id });
      showToast(`Profil "${res.created.name}" diduplikat.`);
    },
    [machineProfiles, handleUpdateShopProfile, showToast]
  );

  const handleDeleteMachineProfile = useCallback(
    (profileId: string) => {
      if (machineProfiles.length <= 1) return;
      const nextList = deleteMachineProfile(machineProfiles, profileId);
      setMachineProfiles(nextList);
      saveMachineProfiles(nextList);
      if (shopProfile.activeMachineProfileId === profileId && nextList[0]) {
        handleUpdateShopProfile({ activeMachineProfileId: nextList[0].id });
      }
      showToast('Profil mesin dihapus.');
    },
    [machineProfiles, shopProfile.activeMachineProfileId, handleUpdateShopProfile, showToast]
  );

  const handleExportProfilesBundle = useCallback(() => {
    const json = exportProfilesBundleJson(shopProfile, machineProfiles);
    const blob = new Blob([json], { type: 'application/json' });
    triggerBlobDownload(blob, 'sofnest-workshop-profiles.sofprofile.json');
    showToast('Bundel profil mesin & toko diekspor (.sofprofile.json).');
  }, [shopProfile, machineProfiles, showToast]);

  const handleImportProfilesBundle = useCallback(
    (rawJson: string) => {
      const parsed = parseProfilesBundleJson(rawJson);
      setMachineProfiles(parsed.machineProfiles);
      saveMachineProfiles(parsed.machineProfiles);
      setShopProfile(parsed.shopProfile);
      saveShopProfile(parsed.shopProfile);
      const target =
        parsed.machineProfiles.find((m) => m.id === parsed.shopProfile.activeMachineProfileId) ||
        parsed.machineProfiles[0];
      if (target) {
        setRoll({ ...target.roll });
        setSpotConfig({ ...target.spotConfig });
        setExportSettings((prev) => ({ ...prev, ...target.exportSettings }));
      }
      showToast(
        `${parsed.machineProfiles.length} profil mesin dari "${parsed.shopProfile.shopName}" berhasil diimpor.`
      );
    },
    [showToast]
  );

  const handleFactoryResetCommercial = useCallback(() => {
    const defaults = resetFactoryCommercialDefaults();
    setMachineProfiles(defaults.machineProfiles);
    setShopProfile(defaults.shopProfile);
    const first = defaults.machineProfiles[0];
    if (first) {
      setRoll({ ...first.roll });
      setSpotConfig({ ...first.spotConfig });
      setExportSettings((prev) => ({ ...prev, ...first.exportSettings }));
    }
    setIsShopProfilesModalOpen(false);
    showToast('Pengaturan mesin & workshop dikembalikan ke standar pabrik.');
  }, [showToast]);

  const handleCompleteOnboarding = useCallback(
    (nextShop: ShopProfile, selectedMachineId: string) => {
      setShopProfile(nextShop);
      saveShopProfile(nextShop);
      setOnboardingBannerDismissed(true);
      setIsOnboardingModalOpen(false);
      if (selectedMachineId) {
        const target = machineProfiles.find((p) => p.id === selectedMachineId);
        if (target) {
          setRoll({ ...target.roll });
          setSpotConfig({ ...target.spotConfig });
          setExportSettings((prev) => ({ ...prev, ...target.exportSettings }));
        }
      }
      showToast(`Setup workshop "${nextShop.shopName}" selesai dan siap produksi.`);
    },
    [machineProfiles, showToast]
  );

  const handleMoveItemToSheet = useCallback(
    (itemId: string, targetSheetIndex: number) => {
      const target = placedItems.find((it) => it.id === itemId);
      if (!target || target.sheetIndex === targetSheetIndex) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }
      if (lockedSheetIndices.includes(targetSheetIndex)) {
        handleLockedEditAttempt(targetSheetIndex);
        return;
      }
      pushHistory();
      const targetW = getPanelWidthCm(targetSheetIndex, roll, panelDimensionsCm);
      const panelLimitH =
        roll.fitToObjects && !panelDimensionsCm[targetSheetIndex]
          ? Math.max(
              roll.lengthCm,
              getPanelHeightCm(
                placedItems,
                targetSheetIndex,
                roll,
                effectiveSheetLengthCm,
                exportSettings.includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              )
            )
          : getPanelHeightCm(
              placedItems,
              targetSheetIndex,
              roll,
              effectiveSheetLengthCm,
              exportSettings.includeColorBar,
              panelDimensionsCm,
              lockedSheetIndices
            );
      const clampedX = Math.max(
        0,
        Math.min(target.xCm, Math.max(0, targetW - target.widthCm))
      );
      const clampedY = Math.max(
        0,
        Math.min(target.yCm, Math.max(0, panelLimitH - target.heightCm))
      );
      const next = placedItems.map((it) =>
        it.id === itemId
          ? {
              ...it,
              sheetIndex: targetSheetIndex,
              xCm: Number(clampedX.toFixed(2)),
              yCm: Number(clampedY.toFixed(2)),
            }
          : it
      );
      setPlacedItems(next);
      setActiveSheetIndex(targetSheetIndex);
      syncFittedSheetLength(next, targetSheetIndex);
      showToast(`Desain dipindahkan ke Panel ${targetSheetIndex + 1}.`);
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
      showToast,
    ]
  );

  const handleSmartFill = () => {
    if (lockedSheetIndices.includes(activeSheetIndex)) {
      showToast(
        `Panel ${activeSheetIndex + 1} terkunci (Sudah Print). Pilih panel terbuka atau klik "Buka Kunci" untuk Isi Sisa Ruang.`
      );
      return;
    }
    const targetPanelW = getPanelWidthCm(activeSheetIndex, roll, panelDimensionsCm);
    const targetPanelH = getPanelHeightCm(
      placedItems,
      activeSheetIndex,
      roll,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );
    const beforeCount = placedItems.length;
    const filled = smartFillRemainingSpace(
      placedItems,
      assets,
      { ...roll, widthCm: targetPanelW },
      activeSheetIndex,
      targetPanelH,
      selectedAssetId,
      exportSettings.includeColorBar
    );
    const added = filled.length - beforeCount;
    if (added > 0) {
      pushHistory();
      setPlacedItems(filled);
      syncFittedSheetLength(filled, activeSheetIndex);
      showToast(
        `Isi Sisa Ruang menambahkan ${added} desain ke celah film Panel ${activeSheetIndex + 1}.`
      );
    } else {
      showToast(
        `Tidak ada celah kosong di Panel ${activeSheetIndex + 1} yang cukup untuk desain tambahan.`
      );
    }
  };

  const handleNudgeItem = useCallback(
    (itemId: string, dxCm: number, dyCm: number) => {
      const target = placedItems.find((it) => it.id === itemId);
      if (!target) return;
      if (lockedSheetIndices.includes(target.sheetIndex)) {
        handleLockedEditAttempt(target.sheetIndex);
        return;
      }

      if (!nudgeBurstActiveRef.current) {
        pushHistory();
        nudgeBurstActiveRef.current = true;
      }
      if (nudgeBurstTimerRef.current !== null) {
        window.clearTimeout(nudgeBurstTimerRef.current);
      }
      nudgeBurstTimerRef.current = window.setTimeout(() => {
        nudgeBurstActiveRef.current = false;
        nudgeBurstTimerRef.current = null;
      }, 450);

      const targetW = getPanelWidthCm(target.sheetIndex, roll, panelDimensionsCm);
      const panelLimitH =
        roll.fitToObjects && !panelDimensionsCm[target.sheetIndex]
          ? Math.max(
              roll.lengthCm,
              getPanelHeightCm(
                placedItems,
                target.sheetIndex,
                roll,
                effectiveSheetLengthCm,
                exportSettings.includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              )
            )
          : getPanelHeightCm(
              placedItems,
              target.sheetIndex,
              roll,
              effectiveSheetLengthCm,
              exportSettings.includeColorBar,
              panelDimensionsCm,
              lockedSheetIndices
            );
      const maxX = Math.max(0, targetW - target.widthCm);
      const maxY = Math.max(0, panelLimitH - target.heightCm);
      const nextX = Number(Math.min(maxX, Math.max(0, target.xCm + dxCm)).toFixed(2));
      const nextY = Number(Math.min(maxY, Math.max(0, target.yCm + dyCm)).toFixed(2));
      if (nextX === target.xCm && nextY === target.yCm) return;

      const next = placedItems.map((it) =>
        it.id === itemId ? { ...it, xCm: nextX, yCm: nextY } : it
      );
      setPlacedItems(next);
      syncFittedSheetLength(next, target.sheetIndex);
    },
    [
      placedItems,
      lockedSheetIndices,
      roll,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      exportSettings.includeColorBar,
      handleLockedEditAttempt,
      pushHistory,
      syncFittedSheetLength,
    ]
  );

  const handleAutoNestAction = useCallback(() => {
    if (assets.length === 0) return;
    pushHistory();
    executeAutoNest(assets, roll, placedItems, lockedSheetIndices);
    showToast(
      lockedSheetIndices.length > 0
        ? `Panel terbuka disusun ulang otomatis (${lockedSheetIndices.length} panel terkunci tetap utuh).`
        : 'Layout disusun ulang otomatis untuk efisiensi film maksimal.'
    );
  }, [assets, roll, placedItems, lockedSheetIndices, pushHistory, executeAutoNest, showToast]);

  const handleSmartFillCallback = useCallback(() => {
    if (assets.length === 0) return;
    handleSmartFill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assets, placedItems, roll, panelDimensionsCm, activeSheetIndex, effectiveSheetLengthCm, selectedAssetId, lockedSheetIndices]);

  const handleUpdateExportSettings = useCallback(
    (patch: Partial<ExportSettings>) => {
      const prevColorBar = exportSettings.includeColorBar;
      setExportSettings((prev) => ({ ...prev, ...patch }));

      if (patch.includeColorBar !== undefined && patch.includeColorBar !== prevColorBar) {
        const nextColorBar = patch.includeColorBar;
        if (nextColorBar && !roll.fitToObjects && assets.length > 0) {
          const lockedSet = new Set(lockedSheetIndices);
          const hasOverlap = placedItems.some((it) => {
            if (lockedSet.has(it.sheetIndex)) return false;
            const panelH = getPanelHeightCm(
              placedItems,
              it.sheetIndex,
              roll,
              effectiveSheetLengthCm,
              true,
              panelDimensionsCm,
              lockedSheetIndices
            );
            const barTop = getColorBarPlacementCm(panelH).topCm;
            return it.yCm + it.heightCm > barTop - 0.15;
          });
          if (hasOverlap) {
            pushHistory();
            executeAutoNest(assets, roll, placedItems, lockedSheetIndices, true);
            showToast(
              'Layout panel terbuka dirapikan otomatis agar strip CMYK-W di bawah tidak menimpa objek.'
            );
            return;
          }
        }
        syncFittedSheetLength(placedItems, activeSheetIndex, nextColorBar);
      }
    },
    [
      exportSettings.includeColorBar,
      roll,
      assets,
      lockedSheetIndices,
      placedItems,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      activeSheetIndex,
      pushHistory,
      executeAutoNest,
      syncFittedSheetLength,
      showToast,
    ]
  );

  const metrics = useMemo(
    () =>
      calculateSheetMetrics(
        placedItems,
        assets,
        roll,
        effectiveSheetLengthCm,
        activeSheetIndex,
        lockedSheetIndices,
        exportSettings.includeColorBar,
        panelRepeatCounts,
        panelDimensionsCm
      ),
    [
      placedItems,
      assets,
      roll,
      effectiveSheetLengthCm,
      activeSheetIndex,
      lockedSheetIndices,
      exportSettings.includeColorBar,
      panelRepeatCounts,
      panelDimensionsCm,
    ]
  );

  const activeMachineProfileName = useMemo(
    () =>
      machineProfiles.find((p) => p.id === shopProfile.activeMachineProfileId)?.name ||
      'Printer DTF',
    [machineProfiles, shopProfile.activeMachineProfileId]
  );

  const localCloudMonitorPayload = useMemo(
    () =>
      buildCloudWorkspaceMonitorPayload({
        ownerId: cloudUser?.uid || 'local',
        shopName: shopProfile.shopName || 'Workshop DTF',
        operatorName: shopProfile.operatorDefault || 'Operator Utama',
        projectName: activeProjectName || 'Roll Produksi Aktif',
        machineName: activeMachineProfileName,
        roll,
        metrics,
        assets,
        placedItems,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        includeColorBar: exportSettings.includeColorBar,
      }),
    [
      cloudUser?.uid,
      shopProfile.shopName,
      shopProfile.operatorDefault,
      activeProjectName,
      activeMachineProfileName,
      roll,
      metrics,
      assets,
      placedItems,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      exportSettings.includeColorBar,
    ]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setCloudUser(user);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady || !cloudUser) {
      setCloudPayload(null);
      setCloudUpdatedAtMs(null);
      return;
    }
    const unsub = subscribeLiveWorkspaceMonitor(
      cloudUser.uid,
      (payload, updatedAtMs) => {
        setCloudPayload(payload);
        setCloudUpdatedAtMs(updatedAtMs);
        setCloudSyncError(null);
      },
      (err) => {
        setCloudSyncError(err.message);
      }
    );
    return unsub;
  }, [authReady, cloudUser]);

  useEffect(() => {
    if (!authReady || !cloudUser || !isWorkspaceHydrated || assets.length === 0) return;
    const sig = computeMonitorSyncSignature(localCloudMonitorPayload);
    if (sig === lastCloudSignatureRef.current) return;

    const timer = window.setTimeout(() => {
      setIsCloudSyncing(true);
      saveLiveWorkspaceMonitor(cloudUser.uid, localCloudMonitorPayload)
        .then(() => {
          lastCloudSignatureRef.current = sig;
          setCloudSyncError(null);
        })
        .catch((err) => {
          setCloudSyncError(err instanceof Error ? err.message : 'Gagal menyinkronkan ke cloud.');
        })
        .finally(() => {
          setIsCloudSyncing(false);
        });
    }, 2500);

    return () => window.clearTimeout(timer);
  }, [
    authReady,
    cloudUser,
    isWorkspaceHydrated,
    assets.length,
    localCloudMonitorPayload,
  ]);

  useEffect(() => {
    const onResize = () => {
      if (mobileModeUserOverrideRef.current) return;
      setIsMobileMonitorMode(window.innerWidth < 768);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleSignInGoogle = useCallback(async () => {
    try {
      setCloudSyncError(null);
      await signInWithGooglePopup();
      showToast('Akun Google terhubung untuk sinkronisasi Monitor HP.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Login Google dibatalkan.';
      setCloudSyncError(msg);
      showToast(msg);
    }
  }, [showToast]);

  const handleSignOutGoogle = useCallback(async () => {
    try {
      await signOutFirebase();
      lastCloudSignatureRef.current = '';
      showToast('Koneksi Cloud Google diputuskan.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal keluar dari akun Google.');
    }
  }, [showToast]);

  const handleForceSyncNow = useCallback(async () => {
    if (!cloudUser) return;
    setIsCloudSyncing(true);
    try {
      await saveLiveWorkspaceMonitor(cloudUser.uid, localCloudMonitorPayload);
      lastCloudSignatureRef.current = computeMonitorSyncSignature(localCloudMonitorPayload);
      setCloudSyncError(null);
      showToast('Status produksi terbaru berhasil disinkronkan ke Cloud.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal sinkronisasi ke Cloud.';
      setCloudSyncError(msg);
      showToast(msg);
    } finally {
      setIsCloudSyncing(false);
    }
  }, [cloudUser, localCloudMonitorPayload, showToast]);

  const handleToggleFocusCanvas = useCallback(() => {
    const bothCollapsed = isLeftSidebarCollapsed && isRightSidebarCollapsed;
    setIsLeftSidebarCollapsed(!bothCollapsed);
    setIsRightSidebarCollapsed(!bothCollapsed);
  }, [isLeftSidebarCollapsed, isRightSidebarCollapsed]);

  const openExportForTarget = useCallback((target: ExportModalTarget) => {
    setExportTarget(target);
    setIsExportModalOpen(true);
  }, []);

  const smartTopBarExportTarget = useMemo<ExportModalTarget>(() => {
    const nonEmpty = Array.from(new Set(placedItems.map((it) => it.sheetIndex))).sort(
      (a, b) => a - b
    );
    const unlockedNonEmpty = nonEmpty.filter((i) => !lockedSheetIndices.includes(i));
    if (lockedSheetIndices.length > 0 && unlockedNonEmpty.length === 1) {
      return unlockedNonEmpty[0];
    }
    if (lockedSheetIndices.length > 0 && unlockedNonEmpty.length > 1) {
      return 'unlocked';
    }
    return metrics.sheetCount > 1 ? 'all' : 0;
  }, [placedItems, lockedSheetIndices, metrics.sheetCount]);

  const refreshSavedProjects = useCallback(async () => {
    setIsLoadingProjects(true);
    try {
      const list = await listSavedProjects();
      setSavedProjects(list);
    } catch {
      // Ignore storage listing errors
    } finally {
      setIsLoadingProjects(false);
    }
  }, []);

  const handleSaveProjectToLibrary = useCallback(
    async (opts: {
      name: string;
      projectDate: string;
      overwriteId?: string;
      isNewBranch?: boolean;
    }) => {
      const summary = await saveProjectToLibrary({
        id: opts.overwriteId,
        name: opts.name,
        projectDate: opts.projectDate,
        assets,
        placedItems,
        textLabels,
        manualCutLines,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        effectiveSheetLengthCm,
        activeSheetIndex,
        sheetCount: metrics.sheetCount,
        usedLengthCm: metrics.totalUsedRollLengthCm,
        roll,
        spotConfig,
        exportSettings,
      });
      setActiveProjectId(summary.id);
      setActiveProjectName(summary.name);
      setActiveProjectDate(summary.projectDate);
      setAskSaveLocationEachSave(false);
      await refreshSavedProjects();

      const activeTarget = opts.isNewBranch ? null : sessionSaveTarget;
      if (opts.isNewBranch && sessionSaveTarget) {
        updateSessionSaveTarget(null);
      }

      if (activeTarget) {
        try {
          const { filename, content } = await serializeProjectToFileContent({
            id: summary.id,
            name: summary.name,
            projectDate: summary.projectDate,
            assets,
            placedItems,
            textLabels,
            manualCutLines,
            lockedSheetIndices,
            panelRepeatCounts,
            panelDimensionsCm,
            effectiveSheetLengthCm,
            activeSheetIndex,
            roll,
            spotConfig,
            exportSettings,
          });
          const writeRes = await writeProjectToSessionTarget({
            target: activeTarget,
            filename,
            projectDate: summary.projectDate,
            content,
          });
          showToast(
            `Proyek "${summary.name}" diperbarui (Arsip + ${writeRes.targetPathLabel}).`
          );
          return;
        } catch (err) {
          updateSessionSaveTarget(null);
          const msg =
            err instanceof Error ? err.message : 'Gagal menulis ke lokasi tujuan.';
          showToast(
            `Arsip aplikasi tersimpan, namun gagal memperbarui file di tujuan: ${msg}`
          );
          return;
        }
      }

      if (dualSaveToLocalFolder && localProjectFolderHandle) {
        try {
          setLocalProjectFolderError(null);
          const { filename, content } = await serializeProjectToFileContent({
            id: summary.id,
            name: summary.name,
            projectDate: summary.projectDate,
            assets,
            placedItems,
            textLabels,
            manualCutLines,
            lockedSheetIndices,
            panelRepeatCounts,
            panelDimensionsCm,
            effectiveSheetLengthCm,
            activeSheetIndex,
            roll,
            spotConfig,
            exportSettings,
          });
          await writeProjectToLocalFolder(
            localProjectFolderHandle,
            summary.projectDate,
            filename,
            content
          );
          showToast(
            `Proyek "${summary.name}" tersimpan (Arsip + ${localProjectFolderHandle.name}/${summary.projectDate}).`
          );
          return;
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : 'Gagal menulis ke folder lokal.';
          setLocalProjectFolderError(msg);
          showToast(
            `Arsip aplikasi tersimpan, namun gagal menulis ke folder lokal: ${msg}`
          );
          return;
        }
      }

      showToast(
        `Proyek "${summary.name}" disimpan di arsip tanggal ${summary.projectDate}.`
      );
    },
    [
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      activeSheetIndex,
      metrics.sheetCount,
      metrics.totalUsedRollLengthCm,
      roll,
      spotConfig,
      exportSettings,
      sessionSaveTarget,
      dualSaveToLocalFolder,
      localProjectFolderHandle,
      refreshSavedProjects,
      showToast,
      updateSessionSaveTarget,
    ]
  );

  const handleQuickSaveShortcut = useCallback(async () => {
    if (assets.length === 0) {
      showToast('Tambahkan minimal 1 desain di kanvas sebelum menyimpan proyek.');
      return;
    }
    if (
      shouldPromptLocationOnQuickSave({
        askSaveLocationEachSave,
        activeProjectId,
        hasSessionFolderTarget: sessionSaveTarget !== null,
      })
    ) {
      const targetDate = normalizeDateKey(activeProjectDate || getTodayDateKey());
      setCarryoverSavePrompt({
        mode: 'ask_again',
        rolledOverFromDate: null,
        initialName: resolveCarryoverSuggestedName(activeProjectName, targetDate),
        initialDate: targetDate,
      });
      return;
    }
    if (isQuickSavingRef.current) return;
    isQuickSavingRef.current = true;
    try {
      const targetDate = activeProjectDate || getTodayDateKey();
      const targetName = activeProjectName.trim() || `Order DTF ${targetDate}`;
      await handleSaveProjectToLibrary({
        name: targetName,
        projectDate: targetDate,
        overwriteId: activeProjectId || undefined,
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan proyek.');
    } finally {
      isQuickSavingRef.current = false;
    }
  }, [
    assets.length,
    askSaveLocationEachSave,
    sessionSaveTarget,
    activeProjectId,
    activeProjectName,
    activeProjectDate,
    handleSaveProjectToLibrary,
    showToast,
  ]);

  const prepareCarryoverPayload = useCallback(
    async (opts: { name: string; projectDate: string; syncArchive: boolean }) => {
      const cleanDate = normalizeDateKey(opts.projectDate);
      const cleanName = resolveCarryoverSuggestedName(opts.name, cleanDate);
      const targetId =
        activeProjectId || (opts.syncArchive ? createProjectId(cleanDate) : undefined);
      const serialized = await serializeProjectToFileContent({
        id: targetId,
        name: cleanName,
        projectDate: cleanDate,
        assets,
        placedItems,
        textLabels,
        manualCutLines,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        effectiveSheetLengthCm,
        activeSheetIndex,
        roll,
        spotConfig,
        exportSettings,
      });
      return { cleanDate, cleanName, targetId, ...serialized };
    },
    [
      activeProjectId,
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      activeSheetIndex,
      roll,
      spotConfig,
      exportSettings,
    ]
  );

  const finalizeCarryoverContext = useCallback(
    async (params: {
      cleanDate: string;
      cleanName: string;
      targetId?: string;
      syncArchive: boolean;
      toastMessage: string;
    }) => {
      let nextProjectId = activeProjectId;
      if (params.syncArchive) {
        const summary = await saveProjectToLibrary({
          id: params.targetId,
          name: params.cleanName,
          projectDate: params.cleanDate,
          assets,
          placedItems,
          textLabels,
          manualCutLines,
          lockedSheetIndices,
          panelRepeatCounts,
          panelDimensionsCm,
          effectiveSheetLengthCm,
          activeSheetIndex,
          sheetCount: metrics.sheetCount,
          usedLengthCm: metrics.totalUsedRollLengthCm,
          roll,
          spotConfig,
          exportSettings,
        });
        nextProjectId = summary.id;
        await refreshSavedProjects();
      }
      setActiveProjectId(nextProjectId);
      setActiveProjectName(params.cleanName);
      setActiveProjectDate(params.cleanDate);
      // Once saved to a folder/archive, subsequent Ctrl+S updates directly without re-prompting
      setAskSaveLocationEachSave(false);
      showToast(params.toastMessage);
    },
    [
      activeProjectId,
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      activeSheetIndex,
      metrics.sheetCount,
      metrics.totalUsedRollLengthCm,
      roll,
      spotConfig,
      exportSettings,
      refreshSavedProjects,
      showToast,
    ]
  );

  const handleCarryoverSaveToDateFolder = useCallback(
    async (opts: {
      name: string;
      projectDate: string;
      syncArchive: boolean;
      useLinkedParent: boolean;
    }): Promise<boolean> => {
      const usingLinked = Boolean(opts.useLinkedParent && localProjectFolderHandle);
      let targetHandle: HotFolderDirectoryHandle | null = usingLinked
        ? localProjectFolderHandle
        : null;

      if (!targetHandle) {
        const picked = await pickOneOffProjectFolder({
          title: `Pilih Folder Induk Proyek (Subfolder ${normalizeDateKey(opts.projectDate)})`,
          buttonLabel: 'Buat Folder Tanggal & Simpan',
        });
        if (picked.canceled) return false;
        if (!picked.handle) {
          throw new Error(picked.error || 'Folder induk belum dipilih.');
        }
        targetHandle = picked.handle;
      }

      const payload = await prepareCarryoverPayload(opts);
      const writeRes = await writeProjectFileToFolder({
        handle: targetHandle,
        filename: payload.filename,
        content: payload.content,
        dateSubdir: payload.cleanDate,
      });

      updateSessionSaveTarget(
        usingLinked && dualSaveToLocalFolder
          ? null
          : { kind: 'folder', handle: targetHandle, useDateSubdir: true }
      );

      await finalizeCarryoverContext({
        cleanDate: payload.cleanDate,
        cleanName: payload.cleanName,
        targetId: payload.targetId,
        syncArchive: opts.syncArchive,
        toastMessage: `Proyek "${payload.cleanName}" disimpan ke ${writeRes.targetPathLabel}/${payload.filename}.`,
      });
      return true;
    },
    [
      localProjectFolderHandle,
      dualSaveToLocalFolder,
      prepareCarryoverPayload,
      finalizeCarryoverContext,
      updateSessionSaveTarget,
    ]
  );

  const handleCarryoverSaveToCustomFolder = useCallback(
    async (opts: {
      name: string;
      projectDate: string;
      syncArchive: boolean;
      createDateSubdir: boolean;
    }): Promise<boolean> => {
      const picked = await pickOneOffProjectFolder({
        title: 'Pilih Folder Tujuan Simpan Proyek (.nestprint)',
        buttonLabel: 'Simpan ke Folder Ini',
      });
      if (picked.canceled) return false;
      if (!picked.handle) {
        throw new Error(picked.error || 'Folder tujuan belum dipilih.');
      }

      const payload = await prepareCarryoverPayload(opts);
      const writeRes = await writeProjectFileToFolder({
        handle: picked.handle,
        filename: payload.filename,
        content: payload.content,
        dateSubdir: opts.createDateSubdir ? payload.cleanDate : undefined,
      });

      updateSessionSaveTarget({
        kind: 'folder',
        handle: picked.handle,
        useDateSubdir: opts.createDateSubdir,
      });

      await finalizeCarryoverContext({
        cleanDate: payload.cleanDate,
        cleanName: payload.cleanName,
        targetId: payload.targetId,
        syncArchive: opts.syncArchive,
        toastMessage: `Proyek "${payload.cleanName}" disimpan ke ${writeRes.targetPathLabel}/${payload.filename}.`,
      });
      return true;
    },
    [prepareCarryoverPayload, finalizeCarryoverContext, updateSessionSaveTarget]
  );

  const handleCarryoverSaveViaDialog = useCallback(
    async (opts: {
      name: string;
      projectDate: string;
      syncArchive: boolean;
    }): Promise<boolean> => {
      const payload = await prepareCarryoverPayload(opts);
      const saveRes = await saveProjectFileAs({
        filename: payload.filename,
        content: payload.content,
      });
      if (saveRes.canceled) return false;

      if (saveRes.fileHandle) {
        updateSessionSaveTarget({
          kind: 'web_file',
          handle: saveRes.fileHandle,
          name: saveRes.savedName || payload.filename,
        });
      } else if (saveRes.filePath) {
        updateSessionSaveTarget({
          kind: 'desktop_file',
          filePath: saveRes.filePath,
          name: saveRes.savedName || payload.filename,
        });
      } else {
        updateSessionSaveTarget(null);
      }

      await finalizeCarryoverContext({
        cleanDate: payload.cleanDate,
        cleanName: payload.cleanName,
        targetId: payload.targetId,
        syncArchive: opts.syncArchive,
        toastMessage: `File "${saveRes.savedName || payload.filename}" disimpan (${saveRes.targetLabel || 'lokasi pilihan'}).`,
      });
      return true;
    },
    [prepareCarryoverPayload, finalizeCarryoverContext, updateSessionSaveTarget]
  );

  // Global keyboard shortcuts
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      const targetEl = e.target;
      const isTyping =
        targetEl instanceof HTMLInputElement ||
        targetEl instanceof HTMLSelectElement ||
        targetEl instanceof HTMLTextAreaElement ||
        (targetEl instanceof HTMLElement && targetEl.isContentEditable);

      const hasModalOpen =
        showSplash ||
        isExportModalOpen ||
        isProjectModalOpen ||
        carryoverSavePrompt !== null ||
        isAboutModalOpen ||
        isColorModalOpen ||
        isPantoneModalOpen ||
        isManualModalOpen ||
        isShopProfilesModalOpen ||
        isOnboardingModalOpen ||
        cropAssetId !== null ||
        activeImportSession !== null;

      const modKey = e.ctrlKey || e.metaKey;
      const keyLower = e.key.toLowerCase();

      // Prevent browser native save dialog and always allow Ctrl+S quick save
      // even if focus is still on a sidebar number input or dropdown
      if (modKey && keyLower === 's') {
        e.preventDefault();
        if (!showSplash && !isExportModalOpen && carryoverSavePrompt === null && !isAboutModalOpen && !isColorModalOpen && !isPantoneModalOpen && !isManualModalOpen && !isShopProfilesModalOpen && !isOnboardingModalOpen && !isShortcutsModalOpen && cropAssetId === null && activeImportSession === null) {
          if (e.shiftKey) {
            setIsProjectModalOpen(true);
          } else if (!isProjectModalOpen) {
            void handleQuickSaveShortcut();
          }
        }
        return;
      }

      // Prevent browser native open/bookmark/export dialogs inside studio
      if (modKey && ['o', 'e', 'd'].includes(keyLower) && !isTyping) {
        e.preventDefault();
      }

      if (isTyping) return;

      // Shortcut help modal toggle (? or F1)
      if ((e.key === '?' || e.key === 'F1') && !hasModalOpen) {
        e.preventDefault();
        setIsShortcutsModalOpen((prev) => !prev);
        return;
      }

      if (hasModalOpen || isShortcutsModalOpen) return;

      // Undo / Redo
      if (modKey && keyLower === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }

      if (modKey && keyLower === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      // File / Project / Export shortcuts
      if (modKey && keyLower === 'o') {
        globalImportInputRef.current?.click();
        return;
      }

      if (modKey && keyLower === 'e') {
        if (placedItems.length > 0) {
          openExportForTarget(smartTopBarExportTarget);
        } else {
          showToast('Tambahkan desain ke kanvas terlebih dahulu sebelum export.');
        }
        return;
      }

      // Workspace Tab switching (Alt+1 / Alt+2 / Alt+3) and Pre-press actions (Alt+S / Alt+F / Alt+W)
      if (e.altKey && !modKey) {
        if (e.key === '1') {
          e.preventDefault();
          setActiveTab('nesting');
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          setActiveTab('spot_white');
          return;
        }
        if (e.key === '3') {
          e.preventDefault();
          setActiveTab('export_cost');
          return;
        }
        if (keyLower === 's') {
          e.preventDefault();
          handleAutoNestAction();
          return;
        }
        if (keyLower === 'f') {
          e.preventDefault();
          handleSmartFillCallback();
          return;
        }
        if (keyLower === 'w') {
          e.preventDefault();
          setShowSpotOverlayOnCanvas((v) => !v);
          return;
        }
      }

      if (activeTab !== 'nesting') return;

      // Selected Canvas Label or Cut Line actions
      if (selectedItemIds.length === 0 && (selectedLabelId || selectedCutLineId)) {
        if (e.key === 'Escape') {
          setSelectedLabelId(null);
          setSelectedCutLineId(null);
          return;
        }
        if (modKey && keyLower === 'd' && selectedLabelId) {
          handleDuplicateTextLabel(selectedLabelId);
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          if (selectedLabelId) handleDeleteTextLabel(selectedLabelId);
          else if (selectedCutLineId) handleDeleteCutLine(selectedCutLineId);
          return;
        }
      }

      // Selected Canvas Item actions
      if (selectedItemIds.length === 0) return;

      if (e.key === 'Escape') {
        setSelectedItemIds([]);
        return;
      }

      if (modKey && keyLower === 'd') {
        handleDuplicateItems(selectedItemIds);
        return;
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteItems(selectedItemIds);
        return;
      }

      if (keyLower === 'r' && !modKey && !e.altKey && selectedItemId) {
        handleRotateItem(selectedItemId);
        return;
      }

      if (selectedItemId) {
        const stepCm = e.shiftKey ? 0.5 : 0.1;
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          handleNudgeItem(selectedItemId, -stepCm, 0);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          handleNudgeItem(selectedItemId, stepCm, 0);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          handleNudgeItem(selectedItemId, 0, -stepCm);
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          handleNudgeItem(selectedItemId, 0, stepCm);
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [
    showSplash,
    isExportModalOpen,
    isProjectModalOpen,
    carryoverSavePrompt,
    isAboutModalOpen,
    isColorModalOpen,
    isPantoneModalOpen,
    isManualModalOpen,
    isShopProfilesModalOpen,
    isOnboardingModalOpen,
    isShortcutsModalOpen,
    cropAssetId,
    activeImportSession,
    activeTab,
    selectedItemId,
    selectedItemIds,
    selectedLabelId,
    selectedCutLineId,
    placedItems.length,
    smartTopBarExportTarget,
    openExportForTarget,
    showToast,
    handleUndo,
    handleRedo,
    handleAutoNestAction,
    handleSmartFillCallback,
    handleDuplicateItems,
    handleDeleteItems,
    handleDuplicateTextLabel,
    handleDeleteTextLabel,
    handleDeleteCutLine,
    handleRotateItem,
    handleNudgeItem,
    handleQuickSaveShortcut,
  ]);

  useEffect(() => {
    if (isProjectModalOpen) {
      refreshSavedProjects();
    }
  }, [isProjectModalOpen, refreshSavedProjects]);

  const deliverProjectFile = useCallback(
    async (filename: string, content: string) => {
      const desktopRes = await saveProjectFileViaDesktop(filename, content);
      if (desktopRes.handled) {
        if (!desktopRes.canceled) {
          showToast(`File proyek "${desktopRes.savedName || filename}" berhasil disimpan.`);
        }
        return;
      }

      const blob = new Blob([content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      showToast(`File proyek "${filename}" diunduh.`);
    },
    [showToast]
  );

  const applyRestoredProject = useCallback(
    (restored: RestoredProjectState) => {
      hasUserInteractedRef.current = true;
      if (assets.length > 0 || placedItems.length > 0) {
        pushHistory();
      }
      const restoredRoll = restored.roll ? { ...roll, ...restored.roll } : roll;
      const restoredExport = restored.exportSettings
        ? { ...exportSettings, ...restored.exportSettings }
        : exportSettings;
      const restoredDimensions = freezePanelDimensionsForIndices({
        targetIndices: restored.lockedSheetIndices,
        placedItems: restored.placedItems,
        roll: restoredRoll,
        effectiveSheetLengthCm: restored.effectiveSheetLengthCm,
        includeColorBar: restoredExport.includeColorBar,
        existingDimensions: normalizePanelDimensionsMap(restored.panelDimensionsCm),
        lockedSheetIndices: restored.lockedSheetIndices,
      });
      setAssets(restored.assets);
      setPlacedItems(restored.placedItems);
      setTextLabels(restored.textLabels || []);
      setManualCutLines(restored.manualCutLines || []);
      setLockedSheetIndices(restored.lockedSheetIndices);
      setPanelRepeatCounts(normalizePanelRepeatCounts(restored.panelRepeatCounts));
      setPanelDimensionsCm(restoredDimensions);
      setEffectiveSheetLengthCm(restored.effectiveSheetLengthCm);
      const restoredMaxSheet = restored.placedItems.reduce(
        (m, it) => Math.max(m, it.sheetIndex),
        0
      );
      setActiveSheetIndex(
        findBestUnlockedSheetIndex(
          restoredMaxSheet + 1,
          restored.lockedSheetIndices,
          restored.activeSheetIndex
        )
      );
      setUnplacedCount(0);
      setSelectedAssetId(restored.assets[0]?.id || null);
      setSelectedItemId(null);
      setSelectedLabelId(null);
      setSelectedCutLineId(null);
      if (restored.roll) {
        setRoll((prev) => ({ ...prev, ...restored.roll }));
      }
      if (restored.spotConfig) {
        setSpotConfig((prev) => ({
          ...DEFAULT_SPOT,
          ...prev,
          ...restored.spotConfig,
          blackWhiteMode: restored.spotConfig?.blackWhiteMode ?? prev.blackWhiteMode ?? 'anti_luber_auto',
        }));
      }
      if (restored.exportSettings) {
        setExportSettings((prev) => ({ ...prev, ...restored.exportSettings }));
      }
      setActiveProjectId(restored.id);
      setActiveProjectName(restored.name);
      setActiveProjectDate(restored.projectDate);
      setAskSaveLocationEachSave(false);
      updateSessionSaveTarget(null);
      setCarryoverSavePrompt(null);
    },
    [
      assets.length,
      placedItems.length,
      pushHistory,
      roll,
      exportSettings,
      setSelectedItemId,
      updateSessionSaveTarget,
    ]
  );

  const handleExportCurrentProjectFile = useCallback(
    async (opts: { name: string; projectDate: string }) => {
      const cleanDate = normalizeDateKey(opts.projectDate);
      const cleanName = opts.name.trim() || `Order DTF ${cleanDate}`;
      const { filename, content } = await serializeProjectToFileContent({
        id: activeProjectId || undefined,
        name: cleanName,
        projectDate: cleanDate,
        assets,
        placedItems,
        textLabels,
        manualCutLines,
        lockedSheetIndices,
        panelRepeatCounts,
        panelDimensionsCm,
        effectiveSheetLengthCm,
        activeSheetIndex,
        roll,
        spotConfig,
        exportSettings,
      });
      const saveRes = await saveProjectFileAs({ filename, content });
      if (saveRes.canceled) return;

      setAskSaveLocationEachSave(false);
      if (!activeProjectName.trim()) {
        setActiveProjectName(cleanName);
        setActiveProjectDate(cleanDate);
      }

      if (saveRes.fileHandle) {
        updateSessionSaveTarget({
          kind: 'web_file',
          handle: saveRes.fileHandle,
          name: saveRes.savedName || filename,
        });
      } else if (saveRes.filePath) {
        updateSessionSaveTarget({
          kind: 'desktop_file',
          filePath: saveRes.filePath,
          name: saveRes.savedName || filename,
        });
      }

      showToast(
        `File "${saveRes.savedName || filename}" disimpan (${saveRes.targetLabel || 'lokasi pilihan'}).`
      );
    },
    [
      activeProjectId,
      activeProjectName,
      assets,
      placedItems,
      textLabels,
      manualCutLines,
      lockedSheetIndices,
      panelRepeatCounts,
      panelDimensionsCm,
      effectiveSheetLengthCm,
      activeSheetIndex,
      roll,
      spotConfig,
      exportSettings,
      showToast,
      updateSessionSaveTarget,
    ]
  );

  const handleLoadSavedProject = useCallback(
    async (id: string) => {
      const restored = await loadProjectFromLibrary(id);
      if (!restored) {
        throw new Error('Data proyek tidak ditemukan atau sudah terhapus.');
      }
      applyRestoredProject(restored);
      showToast(
        `Proyek "${restored.name}" (${restored.projectDate}) dibuka dan siap cetak ulang.`
      );
    },
    [applyRestoredProject, showToast]
  );

  const handleExportSavedProjectFile = useCallback(
    async (id: string) => {
      const res = await serializeSavedProjectIdToFileContent(id);
      if (!res) {
        throw new Error('Proyek tidak ditemukan untuk diekspor.');
      }
      await deliverProjectFile(res.filename, res.content);
    },
    [deliverProjectFile]
  );

  const importRestoredProject = useCallback(
    async (restored: RestoredProjectState, desktopFilePath?: string) => {
      hasUserInteractedRef.current = true;
      applyRestoredProject(restored);
      setActiveTab('nesting');
      setIsProjectModalOpen(false);
      const savedRoll = restored.roll || roll;
      const savedSpot = restored.spotConfig || spotConfig;
      const savedExport = restored.exportSettings || exportSettings;
      const savedDimensions = freezePanelDimensionsForIndices({
        targetIndices: restored.lockedSheetIndices,
        placedItems: restored.placedItems,
        roll: savedRoll,
        effectiveSheetLengthCm: restored.effectiveSheetLengthCm,
        includeColorBar: savedExport.includeColorBar,
        existingDimensions: normalizePanelDimensionsMap(restored.panelDimensionsCm),
        lockedSheetIndices: restored.lockedSheetIndices,
      });
      const computedMetrics = calculateSheetMetrics(
        restored.placedItems,
        restored.assets,
        savedRoll,
        restored.effectiveSheetLengthCm,
        restored.activeSheetIndex,
        restored.lockedSheetIndices,
        savedExport.includeColorBar,
        restored.panelRepeatCounts,
        savedDimensions
      );
      const summary = await saveProjectToLibrary({
        id: restored.id,
        name: restored.name,
        projectDate: restored.projectDate,
        assets: restored.assets,
        placedItems: restored.placedItems,
        textLabels: restored.textLabels || [],
        manualCutLines: restored.manualCutLines || [],
        lockedSheetIndices: restored.lockedSheetIndices,
        panelRepeatCounts: restored.panelRepeatCounts,
        panelDimensionsCm: savedDimensions,
        effectiveSheetLengthCm: restored.effectiveSheetLengthCm,
        activeSheetIndex: restored.activeSheetIndex,
        sheetCount: computedMetrics.sheetCount,
        usedLengthCm: computedMetrics.totalUsedRollLengthCm,
        roll: savedRoll,
        spotConfig: savedSpot,
        exportSettings: savedExport,
      });
      setActiveProjectId(summary.id);
      if (desktopFilePath && shouldKeepSessionTargetOnOpen(restored.projectDate, getTodayDateKey())) {
        updateSessionSaveTarget({
          kind: 'desktop_file',
          filePath: desktopFilePath,
          name: desktopFilePath.split(/[\\/]/).pop() || restored.name,
        });
      }
      await refreshSavedProjects();
      showToast(
        `File proyek "${restored.name}" (${restored.projectDate}) berhasil dibuka.`
      );
    },
    [
      applyRestoredProject,
      roll,
      spotConfig,
      exportSettings,
      refreshSavedProjects,
      showToast,
      updateSessionSaveTarget,
    ]
  );

  const handleImportProjectFile = useCallback(
    async (file: File) => {
      const restored = await parseProjectFile(file);
      await importRestoredProject(restored);
    },
    [importRestoredProject]
  );

  const handleImportProjectRef = useRef(handleImportProjectFile);
  handleImportProjectRef.current = handleImportProjectFile;

  const importRestoredProjectRef = useRef(importRestoredProject);
  importRestoredProjectRef.current = importRestoredProject;

  // Listen for double-clicked .nestprint files while app is already open (Electron second-instance / File menu),
  // PWA file_handlers launchQueue, and global window drag-and-drop.
  useEffect(() => {
    const unsubOpenProject = subscribeDesktopOpenProjectFile(async (payload) => {
      if (!payload || !payload.content) return;
      hasUserInteractedRef.current = true;
      try {
        const restored = await parseProjectContent(payload.content, payload.name);
        await importRestoredProjectRef.current(restored, payload.filePath);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : `Gagal membuka file proyek "${payload.name}".`
        );
      }
    });

    interface LaunchQueueWindow {
      launchQueue?: {
        setConsumer: (
          cb: (params: { files?: Array<{ getFile: () => Promise<File> }> }) => void
        ) => void;
      };
    }
    const lq = (window as unknown as LaunchQueueWindow).launchQueue;
    if (lq && typeof lq.setConsumer === 'function') {
      lq.setConsumer(async (launchParams) => {
        const firstHandle = launchParams?.files?.[0];
        if (!firstHandle || typeof firstHandle.getFile !== 'function') return;
        try {
          const file = await firstHandle.getFile();
          hasUserInteractedRef.current = true;
          await handleImportProjectRef.current(file);
        } catch (err) {
          showToast(
            err instanceof Error ? err.message : 'Gagal membuka file .nestprint.'
          );
        }
      });
    }

    const onWindowDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
      }
    };
    const onWindowDrop = (e: DragEvent) => {
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;
      e.preventDefault();
      const dropped = Array.from(files);
      const nestFile = dropped.find((f) => f.name.toLowerCase().endsWith('.nestprint'));
      if (nestFile) {
        hasUserInteractedRef.current = true;
        void handleImportProjectRef.current(nestFile).catch((err) => {
          showToast(
            err instanceof Error ? err.message : `Gagal membuka "${nestFile.name}".`
          );
        });
      }
    };

    window.addEventListener('dragover', onWindowDragOver);
    window.addEventListener('drop', onWindowDrop);

    const updaterBridge = getElectronUpdaterBridge();
    const unsubUpdater = updaterBridge
      ? updaterBridge.onStatusChange((st) => {
          if (st?.state === 'available' && st.availableVersion) {
            showToast(
              `Pembaruan SofNest Studio v${st.availableVersion} tersedia — buka menu Tentang untuk mengunduh.`
            );
          } else if (st?.state === 'downloaded' && st.availableVersion) {
            showToast(
              `Pembaruan v${st.availableVersion} siap dipasang — buka menu Tentang lalu klik Restart & Pasang.`
            );
          }
        })
      : () => {};

    return () => {
      unsubOpenProject();
      unsubUpdater();
      window.removeEventListener('dragover', onWindowDragOver);
      window.removeEventListener('drop', onWindowDrop);
    };
  }, [showToast]);

  const handleDeleteSavedProject = useCallback(
    async (id: string) => {
      await deleteProjectFromLibrary(id);
      if (activeProjectId === id) {
        setActiveProjectId(null);
      }
      await refreshSavedProjects();
      showToast('Proyek dihapus dari daftar arsip.');
    },
    [activeProjectId, refreshSavedProjects, showToast]
  );

  if (isMobileMonitorMode) {
    return (
      <>
        <MobileMonitorView
          localPayload={localCloudMonitorPayload}
          cloudPayload={cloudPayload}
          cloudUpdatedAtMs={cloudUpdatedAtMs}
          cloudUser={cloudUser}
          authReady={authReady}
          isSyncing={isCloudSyncing}
          cloudError={cloudSyncError}
          pricePerMeterIdr={roll.pricePerMeterIdr}
          hasLocalAssets={assets.length > 0}
          onSignInGoogle={handleSignInGoogle}
          onSignOutGoogle={handleSignOutGoogle}
          onForceSyncNow={handleForceSyncNow}
          onSwitchToDesktop={() => {
            mobileModeUserOverrideRef.current = true;
            setIsMobileMonitorMode(false);
          }}
          onLoadSamples={handleLoadSamples}
          onDismissCloudError={() => setCloudSyncError(null)}
        />
        {showSplash && (
          <SplashScreen
            isAppReady={isWorkspaceHydrated}
            onFinished={() => setShowSplash(false)}
          />
        )}
        {toastMsg && (
          <div
            role="status"
            data-testid="studio-toast"
            className="fixed bottom-20 left-3 right-3 z-[70] flex items-center gap-2 bg-[#1E242E] border border-sky-500/60 text-slate-100 px-3.5 py-2.5 rounded-md shadow-2xl text-xs font-medium"
          >
            <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
        )}
      </>
    );
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#1A1B1E] text-[#F1F5F9]">
      <input
        ref={globalImportInputRef}
        type="file"
        multiple
        accept=".png,.svg,.pdf,.ai,.psd,.jpg,.jpeg,.webp,.nestprint,image/png,image/jpeg,image/webp,image/svg+xml,application/pdf"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
      />

      <TopBar
        activeTab={activeTab}
        onTabChange={setActiveTab}
        onOpenProjects={() => setIsProjectModalOpen(true)}
        onOpenExport={() => openExportForTarget(smartTopBarExportTarget)}
        onOpenAbout={() => setIsAboutModalOpen(true)}
        onOpenManual={() => setIsManualModalOpen(true)}
        onOpenShortcuts={() => setIsShortcutsModalOpen(true)}
        onOpenColorCalibration={() => setIsColorModalOpen(true)}
        onToggleMobileMonitor={() => {
          mobileModeUserOverrideRef.current = true;
          setIsMobileMonitorMode(true);
        }}
        isCloudSignedIn={Boolean(cloudUser)}
        isColorCalibrationActive={Boolean(exportSettings.colorCalibration?.enabled)}
        hasPlacedItems={placedItems.length > 0}
        activeProjectName={activeProjectName}
      />

      {!shopProfile.onboardingCompleted && !onboardingBannerDismissed && (
        <div className="shrink-0 bg-[#1B222D] border-b border-sky-500/35 px-4 py-1.5 flex items-center justify-between gap-3 text-xs">
          <span className="text-slate-200 truncate">
            Workshop baru? Lengkapi nama percetakan, preset mesin, &amp; folder RIP Anda agar estimasi HPP dan output langsung sesuai.
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="open-onboarding-banner-btn"
              onClick={() => setIsOnboardingModalOpen(true)}
              className="px-2.5 py-1 text-[11px] font-medium rounded bg-sky-600 text-white hover:bg-sky-500 transition-colors whitespace-nowrap"
            >
              Setup Workshop (3 Langkah)
            </button>
            <button
              type="button"
              onClick={() => setOnboardingBannerDismissed(true)}
              className="px-2 py-1 text-[11px] text-slate-400 hover:text-slate-200 whitespace-nowrap"
            >
              Nanti
            </button>
          </div>
        </div>
      )}

      <main className="flex-1 min-h-0 flex overflow-hidden">
        {activeTab === 'nesting' && (
          <>
            {isLeftSidebarCollapsed ? (
              <div className="w-9 shrink-0 bg-[#1C1E22] border-r border-[#34373D] flex flex-col items-center py-2.5 gap-2">
                <button
                  type="button"
                  data-testid="expand-left-sidebar-rail-btn"
                  onClick={() => setIsLeftSidebarCollapsed(false)}
                  title="Buka Panel Desain Kiri"
                  aria-label="Buka Panel Desain Kiri"
                  className="p-1.5 rounded bg-[#24272D] border border-[#34373D] text-slate-300 hover:text-sky-300 hover:border-sky-500/50 transition-colors"
                >
                  <PanelLeftOpen className="w-4 h-4" />
                </button>
                <span className="text-[10px] font-medium text-slate-500 [writing-mode:vertical-rl] rotate-180 tracking-wider uppercase select-none">
                  Desain ({assets.length})
                </span>
              </div>
            ) : (
              <AssetSidebar
                assets={assets}
                selectedAssetId={selectedAssetId}
                spotConfig={spotConfig}
                exportDpi={exportSettings.dpi}
                isParsing={isParsing}
                parseError={parseError}
                rasterImportDpiMode={rasterImportDpiMode}
                onChangeRasterImportDpiMode={(mode) => {
                  setRasterImportDpiMode(mode);
                  try {
                    localStorage.setItem('sofnest_raster_import_dpi_v1', mode);
                  } catch {
                    // Ignore storage errors
                  }
                }}
                onFilesSelected={handleFilesSelected}
                onLoadSamples={handleLoadSamples}
                onOpenPantoneChart={() => setIsPantoneModalOpen(true)}
                onSelectAsset={(id) => setSelectedAssetId(id)}
                onUpdateAsset={handleUpdateAsset}
                onTogglePriority={handleToggleAssetPriority}
                onToggleLockRotation={handleToggleLockRotation}
                onRemoveAsset={handleRemoveAsset}
                onManualCropAsset={(assetId) => setCropAssetId(assetId)}
                onTrimAsset={handleTrimAsset}
                onSplitAsset={handleSplitAsset}
                onInspectSpotWhite={(assetId, initialLayer) => {
                  setSelectedAssetId(assetId);
                  setSpotInitialLayerMode(initialLayer || 'overlay_magenta');
                  setActiveTab('spot_white');
                }}
                onDownloadAssetPng={(assetId) => {
                  const target = assets.find((a) => a.id === assetId);
                  if (!target) return;
                  return handleDownloadSingleAssetPng(target);
                }}
                onResetWorkspace={handleResetWorkspace}
                onClearError={() => setParseError(null)}
              />
            )}

            <GangSheetCanvas
              assets={assets}
              placedItems={placedItems}
              textLabels={textLabels}
              manualCutLines={manualCutLines}
              roll={roll}
              sheetHeightCm={metrics.activeSheetHeightCm}
              sheetCount={metrics.sheetCount}
              activeSheetIndex={activeSheetIndex}
              selectedItemIds={selectedItemIds}
              selectedLabelId={selectedLabelId}
              selectedCutLineId={selectedCutLineId}
              snapConfig={snapConfig}
              substrateMode={substrateMode}
              showSpotOverlayOnCanvas={showSpotOverlayOnCanvas}
              includeColorBar={exportSettings.includeColorBar}
              spotConfig={spotConfig}
              unplacedCount={unplacedCount}
              lockedSheetIndices={lockedSheetIndices}
              panelRepeatCounts={panelRepeatCounts}
              panelDimensionsCm={panelDimensionsCm}
              canUndo={undoStack.length > 0}
              canRedo={redoStack.length > 0}
              onUndo={handleUndo}
              onRedo={handleRedo}
              onBeginDragHistory={pushHistory}
              onMoveItemToSheet={handleMoveItemToSheet}
              onSelectSheet={setActiveSheetIndex}
              onSelectItems={setSelectedItemIds}
              onSelectLabel={setSelectedLabelId}
              onSelectCutLine={setSelectedCutLineId}
              onMoveItems={handleMoveItems}
              onRotateItem={handleRotateItem}
              onSetItemsAngle={handleSetItemsAngle}
              onMirrorItems={handleMirrorItems}
              onAlignItems={handleAlignItems}
              onSetItemsCutMark={handleSetItemsCutMark}
              onSetItemsCutMarkLabel={handleSetItemsCutMarkLabel}
              onTogglePanelContourCut={handleTogglePanelContourCut}
              onDuplicateItems={handleDuplicateItems}
              onDeleteItems={handleDeleteItems}
              onAddTextLabel={handleAddTextLabel}
              onUpdateTextLabel={handleUpdateTextLabel}
              onMoveTextLabel={handleMoveTextLabel}
              onDuplicateTextLabel={handleDuplicateTextLabel}
              onDeleteTextLabel={handleDeleteTextLabel}
              onAddCutLine={handleAddCutLine}
              onUpdateCutLine={handleUpdateCutLine}
              onMoveCutLine={handleMoveCutLine}
              onDeleteCutLine={handleDeleteCutLine}
              onUpdateSnapConfig={(patch) =>
                setSnapConfig((prev) => ({ ...prev, ...patch }))
              }
              onToggleLockSheet={handleToggleLockSheet}
              onLockedEditAttempt={handleLockedEditAttempt}
              onAutoNest={handleAutoNestAction}
              onSmartFill={handleSmartFill}
              onCompactPanels={handleCompactPanels}
              isLeftSidebarCollapsed={isLeftSidebarCollapsed}
              isRightSidebarCollapsed={isRightSidebarCollapsed}
              onToggleLeftSidebar={() => setIsLeftSidebarCollapsed((v) => !v)}
              onToggleRightSidebar={() => setIsRightSidebarCollapsed((v) => !v)}
              onToggleFocusCanvas={handleToggleFocusCanvas}
              onSubstrateChange={setSubstrateMode}
              onToggleSpotOverlay={() => setShowSpotOverlayOnCanvas((v) => !v)}
              onLoadSamples={handleLoadSamples}
              onOpenSpotInspector={(assetId) => {
                setSelectedAssetId(assetId);
                setSpotInitialLayerMode('overlay_magenta');
                setActiveTab('spot_white');
              }}
              onExportSheet={(sheetIdx) => openExportForTarget(sheetIdx)}
              onCloseSheet={handleCloseSheet}
              onCloseLockedSheets={handleCloseLockedSheets}
            />

            {isRightSidebarCollapsed ? (
              <div className="w-9 shrink-0 bg-[#1C1E22] border-l border-[#34373D] flex flex-col items-center py-2.5 gap-2">
                <button
                  type="button"
                  data-testid="expand-right-sidebar-rail-btn"
                  onClick={() => setIsRightSidebarCollapsed(false)}
                  title="Buka Panel Pengaturan Kanan"
                  aria-label="Buka Panel Pengaturan Kanan"
                  className="p-1.5 rounded bg-[#24272D] border border-[#34373D] text-slate-300 hover:text-sky-300 hover:border-sky-500/50 transition-colors"
                >
                  <PanelRightOpen className="w-4 h-4" />
                </button>
                <span className="text-[10px] font-medium text-slate-500 [writing-mode:vertical-rl] tracking-wider uppercase select-none">
                  Roll &amp; Biaya
                </span>
              </div>
            ) : (
              <InspectorSidebar
                roll={roll}
                spotConfig={spotConfig}
                exportDpi={exportSettings.dpi}
                includeColorBar={exportSettings.includeColorBar}
                colorCalibration={exportSettings.colorCalibration}
                metrics={metrics}
                activeSheetIndex={activeSheetIndex}
                isActiveSheetLocked={lockedSheetIndices.includes(activeSheetIndex)}
                hasCustomActivePanelDimensions={Boolean(panelDimensionsCm[activeSheetIndex])}
                machineProfiles={machineProfiles}
                activeMachineProfileId={shopProfile.activeMachineProfileId}
                shopName={shopProfile.shopName}
                onboardingCompleted={shopProfile.onboardingCompleted}
                onSelectMachineProfile={handleApplyMachineProfile}
                onOpenShopProfiles={() => setIsShopProfilesModalOpen(true)}
                onOpenOnboarding={() => setIsOnboardingModalOpen(true)}
                onUpdateRoll={handleUpdateRoll}
                onFitActivePanelToObjects={handleFitActivePanelToObjects}
                onSetActivePanelLength={(len) => handleSetActivePanelLength(len)}
                onResetActivePanelDimensions={handleResetActivePanelDimensions}
                onUpdateSpot={handleUpdateSpot}
                onToggleColorBar={(enabled) =>
                  handleUpdateExportSettings({ includeColorBar: enabled })
                }
                onOpenSpotTab={() => {
                  setSpotInitialLayerMode('overlay_magenta');
                  setActiveTab('spot_white');
                }}
                onOpenColorCalibration={() => setIsColorModalOpen(true)}
              />
            )}
          </>
        )}

        {activeTab === 'spot_white' && (
          <SpotWhiteInspectorView
            assets={assets}
            selectedAssetId={selectedAssetId}
            spotConfig={spotConfig}
            exportDpi={exportSettings.dpi}
            exportFormat={exportSettings.format}
            initialLayerMode={spotInitialLayerMode}
            onSelectAsset={setSelectedAssetId}
            onUpdateSpot={handleUpdateSpot}
            onUpdateExportFormat={(format) =>
              handleUpdateExportSettings({ format })
            }
            onApplyPreflightFix={handleApplyPreflightFix}
            onLoadSamples={handleLoadSamples}
          />
        )}

        {activeTab === 'export_cost' && (
          <ExportCostView
            assets={assets}
            placedItems={placedItems}
            roll={roll}
            spotConfig={spotConfig}
            metrics={metrics}
            exportSettings={exportSettings}
            shopProfile={shopProfile}
            hotFolderName={hotFolderHandle?.name || null}
            hotFolderError={hotFolderError}
            lockedSheetIndices={lockedSheetIndices}
            panelRepeatCounts={panelRepeatCounts}
            panelDimensionsCm={panelDimensionsCm}
            onUpdateRoll={handleUpdateRoll}
            onUpdateSpot={handleUpdateSpot}
            onUpdateExportSettings={handleUpdateExportSettings}
            onUpdateShopProfile={handleUpdateShopProfile}
            onOpenShopProfiles={() => setIsShopProfilesModalOpen(true)}
            onPickHotFolder={handlePickHotFolder}
            onClearHotFolder={handleClearHotFolder}
            onToggleLockSheet={handleToggleLockSheet}
            onTriggerExport={openExportForTarget}
            onCloseSheet={handleCloseSheet}
            onCloseLockedSheets={handleCloseLockedSheets}
            onOpenColorCalibration={() => setIsColorModalOpen(true)}
          />
        )}
      </main>

      <ExportModal
        isOpen={isExportModalOpen}
        assets={assets}
        placedItems={placedItems}
        textLabels={textLabels}
        manualCutLines={manualCutLines}
        roll={roll}
        sheetHeightCm={metrics.activeSheetHeightCm}
        sheetCount={metrics.sheetCount}
        initialTarget={exportTarget}
        spotConfig={spotConfig}
        exportSettings={exportSettings}
        hotFolderHandle={hotFolderHandle}
        hotFolderError={hotFolderError}
        lockedSheetIndices={lockedSheetIndices}
        panelRepeatCounts={panelRepeatCounts}
        panelDimensionsCm={panelDimensionsCm}
        customIccBytes={customIccBytes}
        onPickHotFolder={handlePickHotFolder}
        onClearHotFolder={handleClearHotFolder}
        onUpdateSpot={handleUpdateSpot}
        onUpdateExportSettings={handleUpdateExportSettings}
        onLockSheets={handleLockSheets}
        onOpenColorCalibration={() => setIsColorModalOpen(true)}
        onClose={() => setIsExportModalOpen(false)}
        onExportSuccess={(msg) => showToast(msg)}
      />

      <ManualCropModal
        asset={assets.find((a) => a.id === cropAssetId) || null}
        onApplyCrop={handleApplyManualCrop}
        onRestoreOriginal={handleRestoreOriginalAsset}
        onClose={() => setCropAssetId(null)}
      />

      <ColorCalibrationModal
        isOpen={isColorModalOpen}
        assets={assets}
        selectedAssetId={selectedAssetId}
        exportSettings={exportSettings}
        customIccBytes={customIccBytes}
        onUpdateExportSettings={(patch) =>
          setExportSettings((prev) => ({ ...prev, ...patch }))
        }
        onUploadCustomIcc={handleUploadCustomIcc}
        onRemoveCustomIcc={handleRemoveCustomIcc}
        onClose={() => setIsColorModalOpen(false)}
      />

      <PantoneChartModal
        isOpen={isPantoneModalOpen}
        onClose={() => setIsPantoneModalOpen(false)}
        onAddChartToCanvas={handleAddPantoneAsset}
      />

      <ImportPickerModal
        session={activeImportSession}
        onConfirm={handleConfirmImportSession}
        onCancel={handleCancelImportSession}
      />

      <ProjectManagerModal
        isOpen={isProjectModalOpen}
        onClose={() => setIsProjectModalOpen(false)}
        projects={savedProjects}
        isLoadingList={isLoadingProjects}
        activeProjectId={activeProjectId}
        activeProjectName={activeProjectName}
        activeProjectDate={activeProjectDate}
        assetCount={assets.length}
        placedCount={placedItems.length}
        sheetCount={metrics.sheetCount}
        usedLengthCm={metrics.totalUsedRollLengthCm}
        rollLabel={`${roll.widthCm} × ${roll.lengthCm} cm`}
        localProjectFolderName={localProjectFolderHandle?.name || null}
        localProjectFolderError={localProjectFolderError}
        dualSaveToLocalFolder={dualSaveToLocalFolder}
        askSaveLocationEachSave={
          shouldPromptLocationOnQuickSave({
            askSaveLocationEachSave,
            activeProjectId,
            hasSessionFolderTarget: sessionSaveTarget !== null,
          })
        }
        onPromptCarryoverSaveLocation={({ name, projectDate }) => {
          setIsProjectModalOpen(false);
          setCarryoverSavePrompt({
            mode: 'ask_again',
            rolledOverFromDate: null,
            initialName: name,
            initialDate: projectDate,
          });
        }}
        onPickLocalProjectFolder={handlePickLocalProjectFolder}
        onClearLocalProjectFolder={handleClearLocalProjectFolder}
        onToggleDualSaveLocal={handleToggleDualSaveLocal}
        onSaveToLibrary={handleSaveProjectToLibrary}
        onExportCurrentFile={handleExportCurrentProjectFile}
        onLoadProject={handleLoadSavedProject}
        onExportSavedProjectFile={handleExportSavedProjectFile}
        onImportProjectFile={handleImportProjectFile}
        onImportDesktopProjectPayload={async (payload) => {
          const restored = await parseProjectContent(payload.content, payload.name);
          await importRestoredProjectRef.current(restored, payload.filePath);
        }}
        onDeleteProject={handleDeleteSavedProject}
        onInspectSavedProject={loadProjectFromLibrary}
        onInspectProjectFile={parseProjectFile}
        onInspectDesktopProjectPayload={(payload) =>
          parseProjectContent(payload.content, payload.name)
        }
        onDownloadArchivedAssetPng={handleDownloadSingleAssetPng}
        onAddArchivedAssetsToCanvas={handleAddArchivedAssetsToCanvas}
      />

      <CarryoverSaveLocationModal
        isOpen={carryoverSavePrompt !== null}
        mode={carryoverSavePrompt?.mode || 'rollover'}
        rolledOverFromDate={carryoverSavePrompt?.rolledOverFromDate || null}
        initialName={carryoverSavePrompt?.initialName || activeProjectName || `Lanjutan ${getTodayDateKey()}`}
        initialDate={carryoverSavePrompt?.initialDate || activeProjectDate || getTodayDateKey()}
        assetCount={assets.length}
        placedCount={placedItems.length}
        usedLengthCm={metrics.totalUsedRollLengthCm}
        linkedParentFolderName={localProjectFolderHandle?.name || null}
        onClose={() => setCarryoverSavePrompt(null)}
        onSaveToDateFolder={handleCarryoverSaveToDateFolder}
        onSaveToCustomFolder={handleCarryoverSaveToCustomFolder}
        onSaveViaDialog={handleCarryoverSaveViaDialog}
      />

      <ShortcutsModal
        isOpen={isShortcutsModalOpen}
        onClose={() => setIsShortcutsModalOpen(false)}
      />

      <AboutModal
        isOpen={isAboutModalOpen}
        onClose={() => setIsAboutModalOpen(false)}
        onOpenManual={() => setIsManualModalOpen(true)}
        onOpenShopProfiles={() => setIsShopProfilesModalOpen(true)}
        onOpenOnboarding={() => setIsOnboardingModalOpen(true)}
      />

      <ShopProfilesModal
        isOpen={isShopProfilesModalOpen}
        shopProfile={shopProfile}
        machineProfiles={machineProfiles}
        onClose={() => setIsShopProfilesModalOpen(false)}
        onApplyMachineProfile={handleApplyMachineProfile}
        onSaveCurrentToActiveProfile={handleSaveCurrentToActiveProfile}
        onCreateMachineProfile={handleCreateMachineProfile}
        onDuplicateMachineProfile={handleDuplicateMachineProfile}
        onDeleteMachineProfile={handleDeleteMachineProfile}
        onUpdateShopProfile={handleUpdateShopProfile}
        onExportBundle={handleExportProfilesBundle}
        onImportBundle={handleImportProfilesBundle}
        onFactoryReset={handleFactoryResetCommercial}
        onOpenOnboarding={() => setIsOnboardingModalOpen(true)}
      />

      <ShopOnboardingModal
        isOpen={isOnboardingModalOpen}
        shopProfile={shopProfile}
        machineProfiles={machineProfiles}
        hotFolderName={hotFolderHandle?.name || null}
        onPickHotFolder={handlePickHotFolder}
        onComplete={handleCompleteOnboarding}
        onClose={() => setIsOnboardingModalOpen(false)}
      />

      <UserManualModal
        isOpen={isManualModalOpen}
        onClose={() => setIsManualModalOpen(false)}
        onExportSuccess={(msg) => showToast(msg)}
      />

      {showSplash && (
        <SplashScreen
          isAppReady={isWorkspaceHydrated}
          onFinished={() => setShowSplash(false)}
        />
      )}

      {toastMsg && (
        <div
          role="status"
          data-testid="studio-toast"
          className="fixed bottom-4 right-4 z-[70] flex items-center gap-2 bg-[#1E242E] border border-sky-500/60 text-slate-100 px-4 py-2.5 rounded-md shadow-2xl text-xs font-medium"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 shrink-0" aria-hidden="true" />
          <span>{toastMsg}</span>
        </div>
      )}
    </div>
  );
}
