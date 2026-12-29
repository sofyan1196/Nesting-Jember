import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutGrid,
  Sparkles,
  RotateCw,
  Copy,
  Trash2,
  ZoomIn,
  ZoomOut,
  Maximize2,
  Layers,
  Eye,
  Download,
  Lock,
  Unlock,
  Undo2,
  Redo2,
  AlertTriangle,
  X,
  Magnet,
  Grid,
  FlipHorizontal2,
  AlignHorizontalJustifyStart,
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignVerticalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignHorizontalSpaceAround,
  AlignVerticalSpaceAround,
  Type,
  Scissors,
  Shrink,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Maximize,
} from 'lucide-react';
import type {
  CanvasAlignMode,
  CanvasCutLine,
  CanvasSnapConfig,
  CanvasTextLabel,
  DesignAsset,
  ItemCutMarkMode,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
  SnapGuideLine,
  SpotWhiteConfig,
  SubstratePreviewMode,
} from '../types/dtf';
import { sanitizeSpotChannelName } from '../utils/tiffEncoder';
import { evaluateAssetDpi } from '../utils/dpiPreflight';
import { getPanelHeightCm } from '../utils/nestingEngine';
import { getPanelWidthCm } from '../utils/panelDimensions';
import {
  buildColorBarBlocksCm,
  getBottomReserveCm,
  getColorBarPlacementCm,
} from '../utils/colorBarLayout';
import { getSheetRepeatCount } from '../utils/repeatPlanner';
import { PARTIAL_PANEL_FILL_THRESHOLD } from '../utils/exportSelection';
import {
  findBestUnlockedSheetIndex,
  getVisiblePanelIndices,
  type PanelViewMode,
} from '../utils/panelFocus';
import {
  computeLiveDragGapCallouts,
  computeSmartSnap,
  type LiveGapCallout,
} from '../utils/canvasLayoutTools';
import {
  clampCutLinePosCm,
  computeItemCutBoxCm,
  computeItemCutLabelPlacement,
  estimateTextLabelBoxCm,
} from '../utils/canvasAnnotations';
import { getAssetContourCutLoops } from '../utils/contourCutPath';

interface GangSheetCanvasProps {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  textLabels?: CanvasTextLabel[];
  manualCutLines?: CanvasCutLine[];
  roll: RollConfig;
  sheetHeightCm: number;
  sheetCount: number;
  activeSheetIndex: number;
  selectedItemIds: string[];
  selectedLabelId?: string | null;
  selectedCutLineId?: string | null;
  snapConfig: CanvasSnapConfig;
  substrateMode: SubstratePreviewMode;
  showSpotOverlayOnCanvas: boolean;
  includeColorBar?: boolean;
  spotConfig: SpotWhiteConfig;
  unplacedCount: number;
  lockedSheetIndices: number[];
  panelRepeatCounts?: Record<number, number>;
  panelDimensionsCm?: PanelDimensionsMap;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onBeginDragHistory: () => void;
  onMoveItemToSheet: (itemId: string, targetSheetIndex: number) => void;
  onSelectSheet: (index: number) => void;
  onSelectItems: (itemIds: string[]) => void;
  onSelectLabel?: (labelId: string | null) => void;
  onSelectCutLine?: (lineId: string | null) => void;
  onMoveItems: (moves: Array<{ itemId: string; xCm: number; yCm: number }>) => void;
  onRotateItem: (itemId: string) => void;
  onSetItemsAngle: (itemIds: string[], angleDeg: number) => void;
  onMirrorItems: (itemIds: string[]) => void;
  onAlignItems: (itemIds: string[], mode: CanvasAlignMode) => void;
  onSetItemsCutMark?: (itemIds: string[], mode: ItemCutMarkMode, offsetMm?: number) => void;
  onSetItemsCutMarkLabel?: (itemIds: string[], label: string, pos?: 'auto' | 'top' | 'bottom') => void;
  onTogglePanelContourCut?: (sheetIndex: number) => void;
  onDuplicateItems: (itemIds: string[]) => void;
  onDeleteItems: (itemIds: string[]) => void;
  onAddTextLabel?: (sheetIndex: number) => void;
  onUpdateTextLabel?: (labelId: string, patch: Partial<CanvasTextLabel>) => void;
  onMoveTextLabel?: (labelId: string, xCm: number, yCm: number) => void;
  onDuplicateTextLabel?: (labelId: string) => void;
  onDeleteTextLabel?: (labelId: string) => void;
  onAddCutLine?: (sheetIndex: number, orientation: 'horizontal' | 'vertical') => void;
  onUpdateCutLine?: (lineId: string, patch: Partial<CanvasCutLine>) => void;
  onMoveCutLine?: (lineId: string, posCm: number) => void;
  onDeleteCutLine?: (lineId: string) => void;
  onUpdateSnapConfig: (patch: Partial<CanvasSnapConfig>) => void;
  onToggleLockSheet: (sheetIndex: number) => void;
  onLockedEditAttempt: (sheetIndex: number) => void;
  onAutoNest: () => void;
  onSmartFill: () => void;
  onCompactPanels?: () => void;
  isLeftSidebarCollapsed?: boolean;
  isRightSidebarCollapsed?: boolean;
  onToggleLeftSidebar?: () => void;
  onToggleRightSidebar?: () => void;
  onToggleFocusCanvas?: () => void;
  onSubstrateChange: (mode: SubstratePreviewMode) => void;
  onToggleSpotOverlay: () => void;
  onLoadSamples: () => void;
  onOpenSpotInspector: (assetId: string) => void;
  onExportSheet: (sheetIndex: number) => void;
  onCloseSheet: (sheetIndex: number) => void;
  onCloseLockedSheets?: () => void;
}

const HorizontalRuler = React.memo<{
  ticks: number[];
  pxPerCm: number;
  sheetPxW: number;
  rollWidthCm: number;
}>(({ ticks, pxPerCm, sheetPxW, rollWidthCm }) => (
  <div
    className="ml-7 h-6 bg-[#1C1E22] border-t border-l border-r border-[#34373D] relative overflow-hidden"
    style={{ width: sheetPxW }}
  >
    {ticks.map((cm) => {
      const left = cm * pxPerCm;
      const isMajor = cm % 5 === 0;
      return (
        <div
          key={cm}
          className="absolute bottom-0 border-l border-slate-600/70"
          style={{ left, height: isMajor ? 10 : 5 }}
        >
          {isMajor && cm < rollWidthCm - (pxPerCm < 5.5 ? 5 : 2) && (
            <span className="font-mono-num text-[9px] text-slate-400 absolute -top-3.5 left-1">
              {cm}
            </span>
          )}
        </div>
      );
    })}
    <span className="font-mono-num text-[9px] text-slate-500 absolute right-1.5 top-0.5">
      cm
    </span>
  </div>
));

const VerticalRuler = React.memo<{
  ticks: number[];
  pxPerCm: number;
  sheetPxH: number;
  sheetHeightCm: number;
}>(({ ticks, pxPerCm, sheetPxH, sheetHeightCm }) => (
  <div
    className="w-7 bg-[#1C1E22] border-l border-b border-t border-[#34373D] relative overflow-hidden shrink-0"
    style={{ height: sheetPxH }}
  >
    {ticks.map((cm) => {
      const top = cm * pxPerCm;
      const isMajor = cm % 5 === 0;
      return (
        <div
          key={cm}
          className="absolute right-0 border-t border-slate-600/70"
          style={{ top, width: isMajor ? 10 : 5 }}
        >
          {isMajor && cm > 0 && cm < sheetHeightCm - 1 && (
            <span className="font-mono-num text-[9px] text-slate-400 absolute right-3 -top-1.5">
              {cm}
            </span>
          )}
        </div>
      );
    })}
  </div>
));

interface PlacedItemNodeProps {
  item: PlacedItem;
  asset: DesignAsset;
  displayXCm: number;
  displayYCm: number;
  pxPerCm: number;
  isSelected: boolean;
  isLockedPanel: boolean;
  isDragging: boolean;
  showSpotOverlay: boolean;
  substrateMode: SubstratePreviewMode;
  onItemPointerDown: (e: React.PointerEvent, item: PlacedItem, isLocked: boolean) => void;
}

const PlacedItemNode = React.memo<PlacedItemNodeProps>(
  ({
    item,
    asset,
    displayXCm,
    displayYCm,
    pxPerCm,
    isSelected,
    isLockedPanel,
    isDragging,
    showSpotOverlay,
    substrateMode,
    onItemPointerDown,
  }) => {
    const left = displayXCm * pxPerCm;
    const top = displayYCm * pxPerCm;
    const width = item.widthCm * pxPerCm;
    const height = item.heightCm * pxPerCm;

    const deg = item.rotationDeg || 0;
    const isMirrored = Boolean(item.mirrored);
    const unrotW = asset.widthCm * pxPerCm;
    const unrotH = asset.heightCm * pxPerCm;
    const transformStr = `${deg !== 0 ? `rotate(${deg}deg)` : ''}${
      isMirrored ? `${deg !== 0 ? ' ' : ''}scaleX(-1)` : ''
    }`;
    const imgStyle: React.CSSProperties =
      deg === 0 || deg === 180
        ? {
            width: '100%',
            height: '100%',
            ...(transformStr ? { transform: transformStr } : {}),
          }
        : {
            width: unrotW,
            height: unrotH,
            maxWidth: 'none',
            flexShrink: 0,
            transform: transformStr || undefined,
          };

    const cutMode = item.cutMarkMode || 'none';
    const cutOffsetMm = item.cutMarkOffsetMm ?? 2;
    const contourLoops =
      cutMode === 'contour' ? getAssetContourCutLoops(asset, cutOffsetMm) : [];
    const useContourSvg = cutMode === 'contour' && contourLoops.length > 0;
    const contourBaseW = deg === 0 || deg === 180 ? width : unrotW;
    const contourBaseH = deg === 0 || deg === 180 ? height : unrotH;
    const cutBox = cutMode !== 'none' && !useContourSvg ? computeItemCutBoxCm(item) : null;
    const cutLeftPx = cutBox ? (cutBox.xCm - item.xCm) * pxPerCm : 0;
    const cutTopPx = cutBox ? (cutBox.yCm - item.yCm) * pxPerCm : 0;
    const cutW = cutBox ? Math.max(4, cutBox.widthCm * pxPerCm) : 0;
    const cutH = cutBox ? Math.max(4, cutBox.heightCm * pxPerCm) : 0;
    const cutStroke =
      substrateMode === 'light_fabric' ? '#0F172A' : '#E2E8F0';
    const cutCornerLen = Math.min(Math.max(6, pxPerCm * 0.4), cutW * 0.35, cutH * 0.35);

    return (
      <div
        data-testid={`placed-item-${item.id}`}
        onPointerDown={(e) => onItemPointerDown(e, item, isLockedPanel)}
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate3d(${left}px, ${top}px, 0)`,
          width,
          height,
          willChange: isDragging ? 'transform' : undefined,
        }}
        className={`absolute top-0 left-0 group ${isSelected ? 'z-20' : 'z-10'} ${
          isLockedPanel ? 'cursor-default' : 'cursor-move'
        } ${
          isSelected
            ? isLockedPanel || asset.isPriority
              ? 'ring-2 ring-amber-400'
              : 'ring-2 ring-sky-400'
            : asset.isPriority
              ? 'ring-1 ring-amber-400/80 hover:ring-amber-300'
              : isLockedPanel
                ? 'hover:ring-1 hover:ring-amber-400/50'
                : 'hover:ring-1 hover:ring-sky-400/60'
        }`}
      >
        <div className="w-full h-full relative overflow-visible flex items-center justify-center">
          <img
            src={asset.previewUrl}
            alt={asset.name}
            draggable={false}
            decoding="async"
            style={imgStyle}
            className="object-fill pointer-events-none select-none"
          />

          {useContourSvg && (
            <svg
              aria-hidden="true"
              data-testid={`item-cut-mark-${item.id}`}
              data-cut-mode="contour"
              width={contourBaseW}
              height={contourBaseH}
              style={{
                width: contourBaseW,
                height: contourBaseH,
                transform: transformStr || undefined,
              }}
              className="absolute pointer-events-none overflow-visible z-20"
            >
              <path
                d={contourLoops
                  .map(
                    (loop) =>
                      loop
                        .map(
                          (pt, idx) =>
                            `${idx === 0 ? 'M' : 'L'} ${(pt.xNorm * contourBaseW).toFixed(1)} ${(pt.yNorm * contourBaseH).toFixed(1)}`
                        )
                        .join(' ') + ' Z'
                  )
                  .join(' ')}
                fill="none"
                stroke={cutStroke}
                strokeWidth={1.35}
                strokeDasharray="4 3"
                strokeLinejoin="round"
              />
            </svg>
          )}

          {cutBox && cutMode !== 'none' && (
            <svg
              aria-hidden="true"
              data-testid={`item-cut-mark-${item.id}`}
              data-cut-mode={cutMode}
              width={cutW}
              height={cutH}
              style={{ left: cutLeftPx, top: cutTopPx }}
              className="absolute pointer-events-none overflow-visible z-20"
            >
              {cutMode === 'dashed_box' || cutMode === 'contour' ? (
                <rect
                  x={0.5}
                  y={0.5}
                  width={Math.max(1, cutW - 1)}
                  height={Math.max(1, cutH - 1)}
                  fill="none"
                  stroke={cutStroke}
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
              ) : (
                <path
                  d={`M 0 ${cutCornerLen} V 0 H ${cutCornerLen} M ${cutW - cutCornerLen} 0 H ${cutW} V ${cutCornerLen} M 0 ${cutH - cutCornerLen} V ${cutH} H ${cutCornerLen} M ${cutW - cutCornerLen} ${cutH} H ${cutW} V ${cutH - cutCornerLen}`}
                  fill="none"
                  stroke={cutStroke}
                  strokeWidth={1.5}
                />
              )}
            </svg>
          )}

          {asset.isPriority && (
            <div
              aria-hidden="true"
              className="absolute top-0 left-0 pointer-events-none select-none z-20"
            >
              {width >= 44 && height >= 20 ? (
                <span className="inline-flex items-center px-1 py-0.5 bg-amber-500/90 text-[#1A1B1E] font-mono-num text-[9px] font-bold leading-none rounded-br">
                  EXPRESS
                </span>
              ) : (
                <span className="block w-2 h-2 bg-amber-400 rounded-br" />
              )}
            </div>
          )}

          {showSpotOverlay && (
            <div
              aria-hidden="true"
              className="absolute inset-0 pointer-events-none flex items-center justify-center"
            >
              <div
                style={
                  deg === 0 || deg === 180
                    ? {
                        width: '100%',
                        height: '100%',
                        ...(transformStr ? { transform: transformStr } : {}),
                      }
                    : {
                        width: unrotW,
                        height: unrotH,
                        flexShrink: 0,
                        transform: transformStr || undefined,
                      }
                }
                className="border border-pink-400/70 bg-pink-500/20"
              />
            </div>
          )}
        </div>
      </div>
    );
  }
);

export const GangSheetCanvas: React.FC<GangSheetCanvasProps> = ({
  assets,
  placedItems,
  textLabels = [],
  manualCutLines = [],
  roll,
  sheetHeightCm,
  sheetCount,
  activeSheetIndex,
  selectedItemIds,
  selectedLabelId = null,
  selectedCutLineId = null,
  snapConfig,
  substrateMode,
  showSpotOverlayOnCanvas,
  includeColorBar = true,
  spotConfig,
  unplacedCount,
  lockedSheetIndices,
  panelRepeatCounts = {},
  panelDimensionsCm = {},
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onBeginDragHistory,
  onMoveItemToSheet,
  onSelectSheet,
  onSelectItems,
  onSelectLabel,
  onSelectCutLine,
  onMoveItems,
  onRotateItem,
  onSetItemsAngle,
  onMirrorItems,
  onAlignItems,
  onSetItemsCutMark,
  onSetItemsCutMarkLabel,
  onTogglePanelContourCut,
  onDuplicateItems,
  onDeleteItems,
  onAddTextLabel,
  onUpdateTextLabel,
  onMoveTextLabel,
  onDuplicateTextLabel,
  onDeleteTextLabel,
  onAddCutLine,
  onUpdateCutLine,
  onMoveCutLine,
  onDeleteCutLine,
  onUpdateSnapConfig,
  onToggleLockSheet,
  onLockedEditAttempt,
  onAutoNest,
  onSmartFill,
  onCompactPanels,
  isLeftSidebarCollapsed = false,
  isRightSidebarCollapsed = false,
  onToggleLeftSidebar,
  onToggleRightSidebar,
  onToggleFocusCanvas,
  onSubstrateChange,
  onToggleSpotOverlay,
  onLoadSamples,
  onOpenSpotInspector,
  onExportSheet,
  onCloseSheet,
  onCloseLockedSheets,
}) => {
  const viewportRef = useRef<HTMLDivElement>(null);
  const panelRefs = useRef<Record<number, HTMLDivElement | null>>({});
  const dragHistoryCapturedRef = useRef<boolean>(false);
  const labelHistoryCapturedRef = useRef<boolean>(false);
  const cutLineHistoryCapturedRef = useRef<boolean>(false);
  const pendingZoomScrollRef = useRef<{
    contentX: number;
    contentY: number;
    cursorX: number;
    cursorY: number;
    ratio: number;
  } | null>(null);

  const [zoomFactor, setZoomFactor] = useState<number>(1);
  const [basePxPerCm, setBasePxPerCm] = useState<number>(6.2);
  const [panelViewMode, setPanelViewMode] = useState<PanelViewMode>('all');
  const prevSheetCountRef = useRef<number>(sheetCount);
  const prevActiveSheetRef = useRef<number>(activeSheetIndex);
  const [isSpaceHeld, setIsSpaceHeld] = useState<boolean>(false);
  const [panState, setPanState] = useState<{
    startClientX: number;
    startClientY: number;
    origScrollLeft: number;
    origScrollTop: number;
  } | null>(null);
  const [dragState, setDragState] = useState<{
    leadItemId: string;
    sheetIndex: number;
    startClientX: number;
    startClientY: number;
    origPositions: Array<{ itemId: string; origXCm: number; origYCm: number; widthCm: number; heightCm: number }>;
    leadWidthCm: number;
    leadHeightCm: number;
    otherItems: PlacedItem[];
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    sheetIndex: number;
    positions: Record<string, { xCm: number; yCm: number }>;
    guides: SnapGuideLine[];
    callouts: LiveGapCallout[];
  } | null>(null);
  const dragPreviewRef = useRef<{
    sheetIndex: number;
    positions: Record<string, { xCm: number; yCm: number }>;
    guides: SnapGuideLine[];
    callouts: LiveGapCallout[];
  } | null>(null);
  const dragRafRef = useRef<number | null>(null);

  const [labelDragState, setLabelDragState] = useState<{
    labelId: string;
    sheetIndex: number;
    startClientX: number;
    startClientY: number;
    origXCm: number;
    origYCm: number;
    widthCm: number;
    heightCm: number;
    otherItems: PlacedItem[];
  } | null>(null);
  const [labelDragPreview, setLabelDragPreview] = useState<{
    labelId: string;
    sheetIndex: number;
    xCm: number;
    yCm: number;
    guides: SnapGuideLine[];
  } | null>(null);
  const labelDragPreviewRef = useRef<{
    labelId: string;
    sheetIndex: number;
    xCm: number;
    yCm: number;
    guides: SnapGuideLine[];
  } | null>(null);

  const [cutLineDragState, setCutLineDragState] = useState<{
    lineId: string;
    sheetIndex: number;
    orientation: 'horizontal' | 'vertical';
    startClientX: number;
    startClientY: number;
    origPosCm: number;
  } | null>(null);
  const [cutLineDragPreview, setCutLineDragPreview] = useState<{
    lineId: string;
    posCm: number;
  } | null>(null);
  const cutLineDragPreviewRef = useRef<{
    lineId: string;
    posCm: number;
  } | null>(null);

  const [marqueeState, setMarqueeState] = useState<{
    sheetIndex: number;
    artboardRect: DOMRect;
    startXCm: number;
    startYCm: number;
    currXCm: number;
    currYCm: number;
    additive: boolean;
  } | null>(null);
  const [angleDraft, setAngleDraft] = useState<string>('0');
  const justFinishedMarqueeRef = useRef<boolean>(false);

  const assetMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);

  // Reset to 'all' stacked view whenever multi-panel appears, or single when only 1 sheet
  useEffect(() => {
    if (sheetCount <= 1) {
      setPanelViewMode('single');
    } else if (prevSheetCountRef.current <= 1) {
      setPanelViewMode('all');
    }
    prevSheetCountRef.current = sheetCount;
  }, [sheetCount]);

  // Scroll the focused panel into view whenever activeSheetIndex shifts (e.g. locking shifts focus to unlocked panel)
  useEffect(() => {
    if (prevActiveSheetRef.current !== activeSheetIndex) {
      prevActiveSheetRef.current = activeSheetIndex;
      if (panelViewMode !== 'single' && sheetCount > 1) {
        const raf = window.requestAnimationFrame(() => {
          const el = panelRefs.current[activeSheetIndex];
          if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }
        });
        return () => window.cancelAnimationFrame(raf);
      }
    }
  }, [activeSheetIndex, panelViewMode, sheetCount]);

  // Auto-fit scale on resize or roll change
  const fitToViewport = () => {
    const el = viewportRef.current;
    if (!el) return;
    const activeW = getPanelWidthCm(activeSheetIndex, roll, panelDimensionsCm);
    const availW = Math.max(320, el.clientWidth - 96);
    const availH = Math.max(320, el.clientHeight - 110);
    const fitW = availW / activeW;
    const fitH = availH / sheetHeightCm;
    const nextBase = Math.max(3.5, Math.min(14, Math.min(fitW, fitH)));
    setBasePxPerCm(nextBase);
    setZoomFactor(1);
  };

  useEffect(() => {
    fitToViewport();
    const onResize = () => fitToViewport();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roll.widthCm, sheetHeightCm]);

  const pxPerCm = basePxPerCm * zoomFactor;

  // Cursor-anchored Ctrl/Meta + Wheel Zoom
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const rect = el.getBoundingClientRect();
      const cursorX = e.clientX - rect.left;
      const cursorY = e.clientY - rect.top;
      const contentX = el.scrollLeft + cursorX;
      const contentY = el.scrollTop + cursorY;
      const scaleStep = e.deltaY < 0 ? 1.1 : 0.9;

      setZoomFactor((prev) => {
        const next = Math.min(3, Math.max(0.4, Number((prev * scaleStep).toFixed(3))));
        if (next !== prev) {
          pendingZoomScrollRef.current = {
            contentX,
            contentY,
            cursorX,
            cursorY,
            ratio: next / prev,
          };
        }
        return next;
      });
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  useLayoutEffect(() => {
    const pending = pendingZoomScrollRef.current;
    const el = viewportRef.current;
    if (!pending || !el) return;
    pendingZoomScrollRef.current = null;
    el.scrollLeft = Math.max(0, pending.contentX * pending.ratio - pending.cursorX);
    el.scrollTop = Math.max(0, pending.contentY * pending.ratio - pending.cursorY);
  }, [zoomFactor]);

  // Spacebar tracking for Space+Drag panning & Ctrl+Plus/Minus/0 canvas zoom
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement && e.target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        setIsSpaceHeld(true);
        return;
      }
      if (e.ctrlKey || e.metaKey) {
        if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') {
          e.preventDefault();
          setZoomFactor((z) => Math.min(3, Number((z + 0.15).toFixed(2))));
        } else if (e.key === '-' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          setZoomFactor((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))));
        } else if (e.key === '0' || e.code === 'Numpad0') {
          e.preventDefault();
          fitToViewport();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpaceHeld(false);
      }
    };
    const onBlur = () => setIsSpaceHeld(false);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roll.widthCm, sheetHeightCm]);

  // Panning pointer move/up
  useEffect(() => {
    if (!panState) return;
    const onMove = (e: PointerEvent) => {
      const el = viewportRef.current;
      if (!el) return;
      el.scrollLeft = panState.origScrollLeft - (e.clientX - panState.startClientX);
      el.scrollTop = panState.origScrollTop - (e.clientY - panState.startClientY);
    };
    const onUp = () => setPanState(null);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [panState]);

  // Item drag (supports single or multi-select batch drag + live Smart Snap Guides)
  useEffect(() => {
    if (!dragState) return;

    const currentPanelW = getPanelWidthCm(
      dragState.sheetIndex,
      roll,
      panelDimensionsCm
    );
    const currentPanelH = getPanelHeightCm(
      placedItems,
      dragState.sheetIndex,
      roll,
      sheetHeightCm,
      includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );
    const isFixedDragPanel =
      lockedSheetIndices.includes(dragState.sheetIndex) ||
      Boolean(panelDimensionsCm[dragState.sheetIndex]);
    const dragLimitH =
      roll.fitToObjects && !isFixedDragPanel
        ? Math.max(roll.lengthCm, currentPanelH)
        : currentPanelH;
    const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);

    const leadOrig = dragState.origPositions.find(
      (p) => p.itemId === dragState.leadItemId
    ) || dragState.origPositions[0];

    const maxLeadX = Math.max(0, currentPanelW - leadOrig.widthCm);
    const maxLeadY = Math.max(0, dragLimitH - leadOrig.heightCm);

    const handleMove = (e: PointerEvent) => {
      if (
        !dragHistoryCapturedRef.current &&
        Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) > 1.5
      ) {
        dragHistoryCapturedRef.current = true;
        onBeginDragHistory();
      }

      const rawDx = (e.clientX - dragState.startClientX) / pxPerCm;
      const rawDy = (e.clientY - dragState.startClientY) / pxPerCm;

      const rawLeadX = leadOrig.origXCm + rawDx;
      const rawLeadY = leadOrig.origYCm + rawDy;

      const effectiveSnapConfig = e.shiftKey
        ? { ...snapConfig, enabled: false }
        : snapConfig;

      const snapped = computeSmartSnap({
        rawXCm: rawLeadX,
        rawYCm: rawLeadY,
        itemWidthCm: leadOrig.widthCm,
        itemHeightCm: leadOrig.heightCm,
        panelWidthCm: currentPanelW,
        panelHeightCm: dragLimitH,
        marginCm: roll.marginCm,
        bottomReserveCm: bottomReserve,
        gapCm: roll.gapCm,
        otherItems: dragState.otherItems,
        snapConfig: effectiveSnapConfig,
        maxXCm: maxLeadX,
        maxYCm: maxLeadY,
      });

      const appliedDx = snapped.xCm - leadOrig.origXCm;
      const appliedDy = snapped.yCm - leadOrig.origYCm;
      const positions: Record<string, { xCm: number; yCm: number }> = {};

      for (const p of dragState.origPositions) {
        const itemMaxX = Math.max(0, currentPanelW - p.widthCm);
        const itemMaxY = Math.max(0, dragLimitH - p.heightCm);
        positions[p.itemId] = {
          xCm: Number(Math.min(itemMaxX, Math.max(0, p.origXCm + appliedDx)).toFixed(2)),
          yCm: Number(Math.min(itemMaxY, Math.max(0, p.origYCm + appliedDy)).toFixed(2)),
        };
      }

      const callouts = computeLiveDragGapCallouts({
        xCm: snapped.xCm,
        yCm: snapped.yCm,
        widthCm: leadOrig.widthCm,
        heightCm: leadOrig.heightCm,
        panelWidthCm: currentPanelW,
        panelHeightCm: dragLimitH,
        marginCm: roll.marginCm,
        bottomReserveCm: bottomReserve,
        gapCm: roll.gapCm,
        otherItems: dragState.otherItems,
      });

      dragPreviewRef.current = {
        sheetIndex: dragState.sheetIndex,
        positions,
        guides: snapped.guides,
        callouts,
      };

      if (dragRafRef.current === null) {
        dragRafRef.current = window.requestAnimationFrame(() => {
          dragRafRef.current = null;
          if (dragPreviewRef.current) {
            setDragPreview(dragPreviewRef.current);
          }
        });
      }
    };

    const handleUp = () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      const finalPreview = dragPreviewRef.current;
      dragPreviewRef.current = null;
      dragHistoryCapturedRef.current = false;
      setDragPreview(null);
      setDragState(null);
      if (finalPreview) {
        const moves: Array<{ itemId: string; xCm: number; yCm: number }> = [];
        for (const orig of dragState.origPositions) {
          const nextPos = finalPreview.positions[orig.itemId];
          if (nextPos && (nextPos.xCm !== orig.origXCm || nextPos.yCm !== orig.origYCm)) {
            moves.push({ itemId: orig.itemId, xCm: nextPos.xCm, yCm: nextPos.yCm });
          }
        }
        if (moves.length > 0) {
          onMoveItems(moves);
        }
      }
    };

    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
    return () => {
      if (dragRafRef.current !== null) {
        window.cancelAnimationFrame(dragRafRef.current);
        dragRafRef.current = null;
      }
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
  }, [
    dragState,
    pxPerCm,
    roll,
    sheetHeightCm,
    includeColorBar,
    placedItems,
    panelDimensionsCm,
    lockedSheetIndices,
    snapConfig,
    onBeginDragHistory,
    onMoveItems,
  ]);

  // Marquee box selection pointer move / up
  useEffect(() => {
    if (!marqueeState) return;
    const onMove = (e: PointerEvent) => {
      const nextXCm = Math.max(0, (e.clientX - marqueeState.artboardRect.left) / pxPerCm);
      const nextYCm = Math.max(0, (e.clientY - marqueeState.artboardRect.top) / pxPerCm);
      setMarqueeState((prev) =>
        prev ? { ...prev, currXCm: nextXCm, currYCm: nextYCm } : null
      );
    };
    const onUp = () => {
      const minX = Math.min(marqueeState.startXCm, marqueeState.currXCm);
      const maxX = Math.max(marqueeState.startXCm, marqueeState.currXCm);
      const minY = Math.min(marqueeState.startYCm, marqueeState.currYCm);
      const maxY = Math.max(marqueeState.startYCm, marqueeState.currYCm);
      const draggedEnough = maxX - minX > 0.25 || maxY - minY > 0.25;
      if (draggedEnough) {
        justFinishedMarqueeRef.current = true;
        window.setTimeout(() => {
          justFinishedMarqueeRef.current = false;
        }, 50);
        const hitIds = placedItems
          .filter(
            (it) =>
              it.sheetIndex === marqueeState.sheetIndex &&
              it.xCm + it.widthCm >= minX &&
              it.xCm <= maxX &&
              it.yCm + it.heightCm >= minY &&
              it.yCm <= maxY
          )
          .map((it) => it.id);
        if (marqueeState.additive) {
          const merged = Array.from(new Set([...selectedItemIds, ...hitIds]));
          onSelectItems(merged);
        } else {
          onSelectItems(hitIds);
        }
      }
      setMarqueeState(null);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [marqueeState, pxPerCm, placedItems, selectedItemIds, onSelectItems]);

  // Text Label drag + Smart Snap
  useEffect(() => {
    if (!labelDragState) return;
    const currentPanelW = getPanelWidthCm(
      labelDragState.sheetIndex,
      roll,
      panelDimensionsCm
    );
    const currentPanelH = getPanelHeightCm(
      placedItems,
      labelDragState.sheetIndex,
      roll,
      sheetHeightCm,
      includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );
    const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);
    const maxX = Math.max(0, currentPanelW - labelDragState.widthCm);
    const maxY = Math.max(0, currentPanelH - labelDragState.heightCm);

    const onMove = (e: PointerEvent) => {
      if (
        !labelHistoryCapturedRef.current &&
        Math.hypot(e.clientX - labelDragState.startClientX, e.clientY - labelDragState.startClientY) > 1.5
      ) {
        labelHistoryCapturedRef.current = true;
        onBeginDragHistory();
      }
      const rawX = labelDragState.origXCm + (e.clientX - labelDragState.startClientX) / pxPerCm;
      const rawY = labelDragState.origYCm + (e.clientY - labelDragState.startClientY) / pxPerCm;
      const effectiveSnap = e.shiftKey ? { ...snapConfig, enabled: false } : snapConfig;
      const snapped = computeSmartSnap({
        rawXCm: rawX,
        rawYCm: rawY,
        itemWidthCm: labelDragState.widthCm,
        itemHeightCm: labelDragState.heightCm,
        panelWidthCm: currentPanelW,
        panelHeightCm: currentPanelH,
        marginCm: roll.marginCm,
        bottomReserveCm: bottomReserve,
        gapCm: roll.gapCm,
        otherItems: labelDragState.otherItems,
        snapConfig: effectiveSnap,
        maxXCm: maxX,
        maxYCm: maxY,
      });
      const preview = {
        labelId: labelDragState.labelId,
        sheetIndex: labelDragState.sheetIndex,
        xCm: snapped.xCm,
        yCm: snapped.yCm,
        guides: snapped.guides,
      };
      labelDragPreviewRef.current = preview;
      setLabelDragPreview(preview);
    };

    const onUp = () => {
      const fin = labelDragPreviewRef.current;
      labelDragPreviewRef.current = null;
      labelHistoryCapturedRef.current = false;
      setLabelDragPreview(null);
      setLabelDragState(null);
      if (
        fin &&
        onMoveTextLabel &&
        (fin.xCm !== labelDragState.origXCm || fin.yCm !== labelDragState.origYCm)
      ) {
        onMoveTextLabel(fin.labelId, fin.xCm, fin.yCm);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [
    labelDragState,
    pxPerCm,
    roll,
    sheetHeightCm,
    includeColorBar,
    placedItems,
    panelDimensionsCm,
    lockedSheetIndices,
    snapConfig,
    onBeginDragHistory,
    onMoveTextLabel,
  ]);

  // Manual Cut Line drag (horizontal or vertical)
  useEffect(() => {
    if (!cutLineDragState) return;
    const currentPanelW = getPanelWidthCm(
      cutLineDragState.sheetIndex,
      roll,
      panelDimensionsCm
    );
    const currentPanelH = getPanelHeightCm(
      placedItems,
      cutLineDragState.sheetIndex,
      roll,
      sheetHeightCm,
      includeColorBar,
      panelDimensionsCm,
      lockedSheetIndices
    );

    const onMove = (e: PointerEvent) => {
      if (
        !cutLineHistoryCapturedRef.current &&
        Math.hypot(e.clientX - cutLineDragState.startClientX, e.clientY - cutLineDragState.startClientY) > 1.5
      ) {
        cutLineHistoryCapturedRef.current = true;
        onBeginDragHistory();
      }
      const deltaCm =
        cutLineDragState.orientation === 'horizontal'
          ? (e.clientY - cutLineDragState.startClientY) / pxPerCm
          : (e.clientX - cutLineDragState.startClientX) / pxPerCm;
      let rawPos = cutLineDragState.origPosCm + deltaCm;
      if (snapConfig.snapToGrid && !e.shiftKey && snapConfig.gridStepCm > 0) {
        rawPos = Math.round(rawPos / snapConfig.gridStepCm) * snapConfig.gridStepCm;
      }
      const clamped = clampCutLinePosCm(
        rawPos,
        cutLineDragState.orientation,
        currentPanelW,
        currentPanelH
      );
      const nextPreview = { lineId: cutLineDragState.lineId, posCm: clamped };
      cutLineDragPreviewRef.current = nextPreview;
      setCutLineDragPreview(nextPreview);
    };

    const onUp = () => {
      const fin = cutLineDragPreviewRef.current;
      cutLineDragPreviewRef.current = null;
      cutLineHistoryCapturedRef.current = false;
      setCutLineDragPreview(null);
      setCutLineDragState(null);
      if (fin && onMoveCutLine && fin.posCm !== cutLineDragState.origPosCm) {
        onMoveCutLine(fin.lineId, fin.posCm);
      }
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [
    cutLineDragState,
    pxPerCm,
    roll,
    sheetHeightCm,
    includeColorBar,
    placedItems,
    panelDimensionsCm,
    lockedSheetIndices,
    snapConfig.snapToGrid,
    snapConfig.gridStepCm,
    onBeginDragHistory,
    onMoveCutLine,
  ]);

  const handleItemPointerDown = React.useCallback(
    (e: React.PointerEvent, item: PlacedItem, isLockedPanel: boolean) => {
      if (e.button === 1 || isSpaceHeld) return;
      e.stopPropagation();
      onSelectSheet(item.sheetIndex);

      let nextSelection: string[];
      if (e.shiftKey) {
        const exists = selectedItemIds.includes(item.id);
        const sameSheetExisting = selectedItemIds.filter((id) => {
          const found = placedItems.find((p) => p.id === id);
          return found && found.sheetIndex === item.sheetIndex;
        });
        nextSelection = exists
          ? sameSheetExisting.filter((id) => id !== item.id)
          : [...sameSheetExisting, item.id];
        onSelectItems(nextSelection);
      } else if (selectedItemIds.includes(item.id)) {
        nextSelection = selectedItemIds;
      } else {
        nextSelection = [item.id];
        onSelectItems(nextSelection);
      }
      onSelectLabel?.(null);
      onSelectCutLine?.(null);

      if (isLockedPanel) {
        onLockedEditAttempt(item.sheetIndex);
        return;
      }

      const activeGroupIds = nextSelection.includes(item.id)
        ? nextSelection
        : [item.id];
      const groupSet = new Set(activeGroupIds);
      const groupItems = placedItems.filter(
        (it) => groupSet.has(it.id) && it.sheetIndex === item.sheetIndex
      );
      if (groupItems.length === 0) return;

      const otherItems = placedItems.filter(
        (it) => !groupSet.has(it.id) && it.sheetIndex === item.sheetIndex
      );

      dragHistoryCapturedRef.current = false;
      const initialPositions: Record<string, { xCm: number; yCm: number }> = {};
      for (const g of groupItems) {
        initialPositions[g.id] = { xCm: g.xCm, yCm: g.yCm };
      }
      dragPreviewRef.current = {
        sheetIndex: item.sheetIndex,
        positions: initialPositions,
        guides: [],
        callouts: [],
      };
      setDragState({
        leadItemId: item.id,
        sheetIndex: item.sheetIndex,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origPositions: groupItems.map((g) => ({
          itemId: g.id,
          origXCm: g.xCm,
          origYCm: g.yCm,
          widthCm: g.widthCm,
          heightCm: g.heightCm,
        })),
        leadWidthCm: item.widthCm,
        leadHeightCm: item.heightCm,
        otherItems,
      });
    },
    [
      isSpaceHeld,
      selectedItemIds,
      onSelectSheet,
      onSelectItems,
      onLockedEditAttempt,
      placedItems,
    ]
  );

  const sheetBgClass =
    substrateMode === 'transparent'
      ? 'checkerboard-film'
      : substrateMode === 'dark_fabric'
        ? 'bg-[#0C0E12]'
        : substrateMode === 'light_fabric'
          ? 'bg-[#F1F5F9]'
          : 'bg-[#1D2430]';

  const bottomReserveCm = getBottomReserveCm(roll.marginCm, includeColorBar);

  const panelSummaries = useMemo(() => {
    return Array.from({ length: sheetCount }).map((_, idx) => {
      const items = placedItems.filter((it) => it.sheetIndex === idx);
      const panelW = getPanelWidthCm(idx, roll, panelDimensionsCm);
      let maxBottom = 0;
      let area = 0;
      for (const it of items) {
        area += it.widthCm * it.heightCm;
        maxBottom = Math.max(maxBottom, it.yCm + it.heightCm + bottomReserveCm);
      }
      const denom = panelW * Math.max(0.5, maxBottom);
      const efficiency = items.length === 0 ? 0 : Math.min(99.9, (area / denom) * 100);
      return {
        sheetIndex: idx,
        items,
        usedCm: Number(maxBottom.toFixed(1)),
        efficiency: Number(efficiency.toFixed(1)),
      };
    });
  }, [placedItems, sheetCount, roll, panelDimensionsCm, bottomReserveCm]);

  const visiblePanelIndices = useMemo(
    () =>
      getVisiblePanelIndices({
        sheetCount,
        lockedSheetIndices,
        activeSheetIndex,
        viewMode: panelViewMode,
      }),
    [sheetCount, lockedSheetIndices, activeSheetIndex, panelViewMode]
  );

  const panelsToRender = useMemo(() => {
    const visibleSet = new Set(visiblePanelIndices);
    return panelSummaries.filter((p) => visibleSet.has(p.sheetIndex));
  }, [panelSummaries, visiblePanelIndices]);

  const unlockedTabCount = useMemo(
    () =>
      panelSummaries.filter((p) => !lockedSheetIndices.includes(p.sheetIndex)).length,
    [panelSummaries, lockedSheetIndices]
  );
  const lockedTabCount = sheetCount - unlockedTabCount;
  const bestUnlockedIndex = useMemo(
    () => findBestUnlockedSheetIndex(sheetCount, lockedSheetIndices, activeSheetIndex),
    [sheetCount, lockedSheetIndices, activeSheetIndex]
  );

  const selectedItemsList = useMemo(() => {
    const idSet = new Set(selectedItemIds);
    return placedItems.filter((it) => idSet.has(it.id));
  }, [placedItems, selectedItemIds]);
  const selectedItem = selectedItemsList[0] || null;

  useEffect(() => {
    if (selectedItem) {
      setAngleDraft(String(selectedItem.rotationDeg || 0));
    }
  }, [selectedItem?.id, selectedItem?.rotationDeg]);

  const handleQuickTabClick = (idx: number) => {
    onSelectSheet(idx);
    if (panelViewMode !== 'single') {
      window.requestAnimationFrame(() => {
        const el = panelRefs.current[idx];
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    }
  };

  return (
    <section className="flex-1 min-w-0 flex flex-col bg-[#141518] h-full overflow-hidden">
      {/* Studio Action Toolbar */}
      <div className="min-h-[42px] shrink-0 bg-[#1E2024] border-b border-[#34373D] px-3 py-1.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {onToggleLeftSidebar && (
            <button
              type="button"
              data-testid="toggle-left-sidebar-btn"
              onClick={onToggleLeftSidebar}
              title={isLeftSidebarCollapsed ? 'Tampilkan Panel Desain Kiri' : 'Lipat Panel Desain Kiri'}
              aria-label={isLeftSidebarCollapsed ? 'Tampilkan Panel Kiri' : 'Lipat Panel Kiri'}
              className={`inline-flex items-center justify-center p-1.5 rounded border transition-colors shrink-0 ${
                isLeftSidebarCollapsed
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-[#34373D] bg-[#232529] text-slate-400 hover:text-slate-100 hover:bg-[#2F333B]'
              }`}
            >
              {isLeftSidebarCollapsed ? (
                <PanelLeftOpen className="w-3.5 h-3.5" />
              ) : (
                <PanelLeftClose className="w-3.5 h-3.5" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={onAutoNest}
            disabled={assets.length === 0}
            title="Susun ulang layout otomatis (Alt+S)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded bg-sky-600 text-white hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span>Susun Otomatis</span>
          </button>

          <button
            type="button"
            onClick={onSmartFill}
            disabled={assets.length === 0}
            title="Isi sisa ruang kosong dengan desain aktif (Alt+F)"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#282B31] text-slate-200 hover:bg-[#32363E] disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
          >
            <Sparkles className="w-3.5 h-3.5 text-sky-400" />
            <span>Isi Sisa Ruang</span>
          </button>

          {onCompactPanels && (
            <button
              type="button"
              data-testid="canvas-compact-panels-btn"
              onClick={onCompactPanels}
              disabled={assets.length === 0}
              title="Auto-rapatkan panel terakhir yang tanggung (<38%) ke celah panel terbuka sebelumnya"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#282B31] text-slate-200 hover:bg-[#32363E] hover:border-sky-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Shrink className="w-3.5 h-3.5 text-emerald-400" />
              <span>Rapatkan Panel</span>
            </button>
          )}

          <div className="flex items-center gap-1 pl-1.5 border-l border-[#34373D] shrink-0">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Urungkan langkah terakhir (Ctrl+Z)"
              aria-label="Urungkan (Undo)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:bg-[#2F333B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Ulangi langkah (Ctrl+Y)"
              aria-label="Ulangi (Redo)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:bg-[#2F333B] disabled:opacity-35 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>Redo</span>
            </button>
          </div>
          <div className="flex items-center gap-1 pl-1.5 border-l border-[#34373D] shrink-0">
            <button
              type="button"
              onClick={() => onUpdateSnapConfig({ enabled: !snapConfig.enabled })}
              title="Aktifkan / matikan Smart Snap Guides (tahan Shift saat seret untuk bebas)"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                snapConfig.enabled
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-[#34373D] bg-[#232529] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Magnet className="w-3.5 h-3.5" />
              <span>Snap</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateSnapConfig({ snapToGrid: !snapConfig.snapToGrid })}
              title="Tampilkan & tempelkan ke Grid 0.5 cm"
              className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                snapConfig.snapToGrid
                  ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                  : 'border-[#34373D] bg-[#232529] text-slate-400 hover:text-slate-200'
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Grid</span>
            </button>
          </div>

          <div className="flex items-center gap-1 pl-1.5 border-l border-[#34373D] shrink-0">
            <button
              type="button"
              data-testid="add-text-label-btn"
              disabled={!onAddTextLabel || assets.length === 0}
              onClick={() => onAddTextLabel?.(activeSheetIndex)}
              title="Tambahkan Teks Label Order / Ukuran langsung ke panel aktif (tajam saat export)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:text-sky-300 hover:border-sky-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Type className="w-3.5 h-3.5 text-sky-400" />
              <span>+ Label</span>
            </button>
            <button
              type="button"
              data-testid="add-cut-line-h-btn"
              disabled={!onAddCutLine || assets.length === 0}
              onClick={() => onAddCutLine?.(activeSheetIndex, 'horizontal')}
              title="Tambah garis potong horizontal (CMYK tanpa tinta putih agar mudah gunting film)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:text-sky-300 hover:border-sky-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="w-3.5 h-3.5 text-slate-400" />
              <span>+ Potong H</span>
            </button>
            <button
              type="button"
              data-testid="add-cut-line-v-btn"
              disabled={!onAddCutLine || assets.length === 0}
              onClick={() => onAddCutLine?.(activeSheetIndex, 'vertical')}
              title="Tambah garis potong vertikal (CMYK tanpa tinta putih agar mudah gunting film)"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border border-[#34373D] bg-[#232529] text-slate-200 hover:text-sky-300 hover:border-sky-500/50 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
            >
              <Scissors className="w-3.5 h-3.5 text-slate-400 rotate-90" />
              <span>+ Potong V</span>
            </button>
            {(() => {
              const activeSheetItems = placedItems.filter(
                (it) => it.sheetIndex === activeSheetIndex
              );
              const allActiveContour =
                activeSheetItems.length > 0 &&
                activeSheetItems.every((it) => it.cutMarkMode === 'contour');
              return (
                <button
                  type="button"
                  data-testid="toggle-all-contour-cut-btn"
                  disabled={!onTogglePanelContourCut || activeSheetItems.length === 0}
                  onClick={() => onTogglePanelContourCut?.(activeSheetIndex)}
                  title="Pasang atau matikan garis potong mengikuti bentuk kontur semua desain di panel aktif (CMYK saja)"
                  className={`inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 disabled:opacity-40 disabled:cursor-not-allowed ${
                    allActiveContour
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                      : 'border-[#34373D] bg-[#232529] text-slate-200 hover:text-sky-300 hover:border-sky-500/50'
                  }`}
                >
                  <Scissors className="w-3.5 h-3.5 text-sky-400" />
                  <span>Kontur Objek</span>
                </button>
              );
            })()}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Substrate background switcher */}
          <div className="flex items-center bg-[#15171A] border border-[#34373D] rounded p-0.5 shrink-0">
            {(
              [
                { id: 'transparent', label: 'Transparan' },
                { id: 'dark_fabric', label: 'Kaos Hitam' },
                { id: 'light_fabric', label: 'Kaos Putih' },
                { id: 'pet_film', label: 'Film PET' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onSubstrateChange(opt.id)}
                className={`px-2 py-1 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                  substrateMode === opt.id
                    ? 'bg-[#2B2F37] text-slate-100'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onToggleSpotOverlay}
            title="Tampilkan / sembunyikan overlay Spot White di kanvas (Alt+W)"
            className={`flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
              showSpotOverlayOnCanvas
                ? 'border-pink-500/60 bg-pink-500/15 text-pink-300'
                : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>
              Overlay {sanitizeSpotChannelName(spotConfig.spotChannelName)} (
              {spotConfig.chokeUnit === 'px'
                ? `${spotConfig.chokePx ?? 2} px`
                : `${spotConfig.chokeMm.toFixed(2)} mm`}
              )
            </span>
          </button>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 border-l border-[#34373D] pl-2 shrink-0">
            <button
              type="button"
              onClick={() => setZoomFactor((z) => Math.max(0.4, Number((z - 0.15).toFixed(2))))}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2A2D32]"
              title="Perkecil kanvas (Ctrl+-)"
              aria-label="Perkecil kanvas"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-num text-[11px] text-slate-300 w-11 text-center">
              {Math.round(zoomFactor * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoomFactor((z) => Math.min(3, Number((z + 0.15).toFixed(2))))}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2A2D32]"
              title="Perbesar kanvas (Ctrl++)"
              aria-label="Perbesar kanvas"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={fitToViewport}
              className="p-1.5 text-slate-400 hover:text-white rounded hover:bg-[#2A2D32]"
              title="Paskan ke layar (Ctrl+0)"
              aria-label="Paskan ke layar"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {(onToggleFocusCanvas || onToggleRightSidebar) && (
            <div className="flex items-center gap-1 border-l border-[#34373D] pl-2 shrink-0">
              {onToggleFocusCanvas && (
                <button
                  type="button"
                  data-testid="toggle-focus-canvas-btn"
                  onClick={onToggleFocusCanvas}
                  title="Mode Fokus Kanvas (lipat sidebar kiri & kanan agar kanvas lebih lega)"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                    isLeftSidebarCollapsed && isRightSidebarCollapsed
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                      : 'border-[#34373D] bg-[#232529] text-slate-300 hover:text-white hover:bg-[#2F333B]'
                  }`}
                >
                  <Maximize className="w-3 h-3" />
                  <span>
                    {isLeftSidebarCollapsed && isRightSidebarCollapsed ? 'Tampilkan Panel' : 'Fokus Kanvas'}
                  </span>
                </button>
              )}
              {onToggleRightSidebar && (
                <button
                  type="button"
                  data-testid="toggle-right-sidebar-btn"
                  onClick={onToggleRightSidebar}
                  title={isRightSidebarCollapsed ? 'Tampilkan Panel Pengaturan Kanan' : 'Lipat Panel Pengaturan Kanan'}
                  aria-label={isRightSidebarCollapsed ? 'Tampilkan Panel Kanan' : 'Lipat Panel Kanan'}
                  className={`inline-flex items-center justify-center p-1.5 rounded border transition-colors shrink-0 ${
                    isRightSidebarCollapsed
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                      : 'border-[#34373D] bg-[#232529] text-slate-400 hover:text-slate-100 hover:bg-[#2F333B]'
                  }`}
                >
                  {isRightSidebarCollapsed ? (
                    <PanelRightOpen className="w-3.5 h-3.5" />
                  ) : (
                    <PanelRightClose className="w-3.5 h-3.5" />
                  )}
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Dedicated Adjustable Panel Mini-Map & Tab Strip */}
      {assets.length > 0 && (
        <div
          data-testid="panel-tab-strip"
          aria-label="Navigasi Tab Panel"
          className="shrink-0 bg-[#1A1C20] border-b border-[#34373D] px-4 py-1.5 flex flex-wrap items-center gap-2"
        >
          {sheetCount > 1 && (
            <div className="flex items-center gap-1.5 shrink-0">
              <div className="flex items-center bg-[#141518] border border-[#34373D] rounded p-0.5">
                <button
                  type="button"
                  onClick={() => setPanelViewMode('all')}
                  className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                    panelViewMode === 'all'
                      ? 'bg-sky-600/20 text-sky-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Semua ({sheetCount})
                </button>
                {lockedTabCount > 0 && unlockedTabCount > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPanelViewMode('unlocked');
                      if (lockedSheetIndices.includes(activeSheetIndex)) {
                        onSelectSheet(bestUnlockedIndex);
                      }
                    }}
                    className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                      panelViewMode === 'unlocked'
                        ? 'bg-sky-600/20 text-sky-300 font-medium'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    Terbuka ({unlockedTabCount})
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPanelViewMode('single')}
                  className={`px-2 py-1 text-[11px] rounded transition-colors whitespace-nowrap ${
                    panelViewMode === 'single'
                      ? 'bg-sky-600/20 text-sky-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  1 Panel
                </button>
              </div>

              {lockedSheetIndices.includes(activeSheetIndex) && unlockedTabCount > 0 && (
                <button
                  type="button"
                  onClick={() => handleQuickTabClick(bestUnlockedIndex)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-sky-500/50 bg-sky-600/15 text-sky-300 hover:bg-sky-600/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <Unlock className="w-3 h-3" />
                  <span>Fokus P{bestUnlockedIndex + 1}</span>
                </button>
              )}

              {lockedTabCount > 0 && onCloseLockedSheets && (
                <button
                  type="button"
                  data-testid="close-locked-panels-btn"
                  onClick={onCloseLockedSheets}
                  title={`Tutup ${lockedTabCount} panel terkunci (Sudah Print) sekaligus & geser panel sisa ke Panel 1 / DTF1`}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded border border-red-500/40 bg-red-500/15 text-red-200 hover:bg-red-500/25 hover:border-red-400/60 transition-colors whitespace-nowrap shrink-0"
                >
                  <X className="w-3 h-3 shrink-0" />
                  <span>Tutup Terkunci ({lockedTabCount})</span>
                </button>
              )}
            </div>
          )}

          <div className="flex items-center gap-1.5 overflow-x-auto min-w-0 flex-1 pb-0.5">
            {panelSummaries.map((p) => {
              const isActiveTab = p.sheetIndex === activeSheetIndex;
              const isLockedTab = lockedSheetIndices.includes(p.sheetIndex);
              const tabRepeat = getSheetRepeatCount(panelRepeatCounts, p.sheetIndex);
              const panelH = getPanelHeightCm(
                placedItems,
                p.sheetIndex,
                roll,
                sheetHeightCm,
                includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              );
              const hasCustomPanelLength = Boolean(panelDimensionsCm[p.sheetIndex]);
              const isPartialTab =
                !isLockedTab &&
                !hasCustomPanelLength &&
                tabRepeat <= 1 &&
                p.items.length > 0 &&
                !roll.autoExtendLength &&
                !roll.fitToObjects &&
                panelH > 0 &&
                p.usedCm < panelH * PARTIAL_PANEL_FILL_THRESHOLD;
              const fillPct =
                panelH > 0 ? Math.min(100, Math.round((p.usedCm / panelH) * 100)) : 0;

              return (
                <button
                  key={p.sheetIndex}
                  type="button"
                  data-testid={`panel-tab-${p.sheetIndex}`}
                  onClick={() => {
                    if (isLockedTab && panelViewMode === 'unlocked') {
                      setPanelViewMode('all');
                    }
                    handleQuickTabClick(p.sheetIndex);
                  }}
                  title={
                    isLockedTab
                      ? `Panel ${p.sheetIndex + 1} terkunci (Sudah Print) · ${p.items.length} pcs · ${p.efficiency}% efisiensi — klik untuk lihat`
                      : `Panel ${p.sheetIndex + 1} terbuka · ${p.items.length} pcs · ${p.efficiency}% efisiensi (${fillPct}% terisi) — klik untuk lompat`
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-mono-num rounded border transition-colors whitespace-nowrap shrink-0 ${
                    isActiveTab
                      ? isLockedTab
                        ? 'bg-amber-500/20 border-amber-400/60 text-amber-200 font-medium'
                        : 'bg-sky-600/20 border-sky-500/60 text-sky-200 font-medium'
                      : isLockedTab
                        ? 'bg-[#1D1B18] border-amber-500/25 text-amber-300/75 hover:text-amber-200 hover:border-amber-500/45'
                        : 'bg-[#23262C] border-[#34373D] text-slate-200 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  {isLockedTab && <Lock className="w-3 h-3 text-amber-400 shrink-0" />}
                  <span>
                    P{p.sheetIndex + 1} ({p.items.length}
                    {tabRepeat > 1 ? `·${tabRepeat}×` : ''})
                  </span>
                  <span
                    className={`text-[10px] font-mono-num ${
                      isLockedTab
                        ? 'text-amber-300/80'
                        : isPartialTab
                          ? 'text-amber-300'
                          : 'text-emerald-400/90'
                    }`}
                  >
                    {p.efficiency}%
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Warning banner if designs exceed fixed sheet */}
      {unplacedCount > 0 && (
        <div className="bg-amber-950/70 border-b border-amber-700/50 px-4 py-1.5 text-xs text-amber-200 flex items-center justify-between">
          <span>
            {unplacedCount} desain melebihi batas lebar roll {roll.widthCm} cm atau tinggi maksimal panel {roll.fitToObjects ? roll.lengthCm : sheetHeightCm} cm. Perkecil dimensi agar muat.
          </span>
        </div>
      )}

      {/* Main Scrollable Artboard Well */}
      <div
        ref={viewportRef}
        onPointerDown={(e) => {
          const el = viewportRef.current;
          if (!el) return;
          if (e.button === 1 || (isSpaceHeld && e.button === 0)) {
            e.preventDefault();
            setPanState({
              startClientX: e.clientX,
              startClientY: e.clientY,
              origScrollLeft: el.scrollLeft,
              origScrollTop: el.scrollTop,
            });
          }
        }}
        onClick={() => {
          if (!panState && !justFinishedMarqueeRef.current) {
            onSelectItems([]);
            onSelectLabel?.(null);
            onSelectCutLine?.(null);
          }
        }}
        className={`flex-1 overflow-auto relative p-8 flex flex-col items-center ${
          panState ? 'cursor-grabbing select-none' : isSpaceHeld ? 'cursor-grab' : ''
        }`}
      >
        {assets.length === 0 ? (
          <div
            onClick={(e) => e.stopPropagation()}
            className="my-auto max-w-md text-center space-y-4 bg-[#1E2024] border border-[#34373D] rounded-lg p-7"
          >
            <h3 className="font-display text-base font-semibold text-slate-100">
              Kanvas Roll DTF Siap Digunakan ({roll.widthCm} × {sheetHeightCm} cm)
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Impor file desain <span className="text-slate-200 font-medium">.AI, .PSD, .PDF, .SVG,</span> atau{' '}
              <span className="text-slate-200 font-medium">.PNG</span> di panel kiri. Sistem akan menyusun
              otomatis per meter dengan rotasi 4 arah (0°/90°/180°/270°), memindahkan kelebihan ke Panel 2 dst, lalu mengekspor TIFF siap RIP.
            </p>
            <button
              type="button"
              onClick={onLoadSamples}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-md bg-sky-600 text-white hover:bg-sky-500 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Muat 4 Contoh Desain DTF</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-10 pb-20">
            {panelsToRender.map((panel) => {
              const isFocusedPanel = panel.sheetIndex === activeSheetIndex;
              const isLockedPanel = lockedSheetIndices.includes(panel.sheetIndex);
              const hasCustomDim = Boolean(panelDimensionsCm[panel.sheetIndex]);
              const panelRepeat = getSheetRepeatCount(panelRepeatCounts, panel.sheetIndex);
              const panelWidthCm = getPanelWidthCm(
                panel.sheetIndex,
                roll,
                panelDimensionsCm
              );
              const panelPxW = panelWidthCm * pxPerCm;
              const panelHorizontalTicks: number[] = [];
              for (let cm = 0; cm <= Math.ceil(panelWidthCm); cm++) {
                panelHorizontalTicks.push(cm);
              }
              const panelColorBarBlocksCm = buildColorBarBlocksCm(
                panelWidthCm,
                roll.marginCm
              );
              const basePanelHeightCm = getPanelHeightCm(
                placedItems,
                panel.sheetIndex,
                roll,
                sheetHeightCm,
                includeColorBar,
                panelDimensionsCm,
                lockedSheetIndices
              );
              const dragBottomCm = (() => {
                if (!dragPreview || dragPreview.sheetIndex !== panel.sheetIndex) return 0;
                let maxB = 0;
                for (const p of panel.items) {
                  const pos = dragPreview.positions[p.id];
                  if (pos) {
                    maxB = Math.max(maxB, pos.yCm + p.heightCm + bottomReserveCm);
                  }
                }
                return maxB;
              })();
              const panelHeightCm =
                roll.fitToObjects &&
                !isLockedPanel &&
                !hasCustomDim &&
                dragBottomCm > basePanelHeightCm
                  ? Math.max(0.5, Math.ceil(dragBottomCm * 10) / 10)
                  : basePanelHeightCm;
              const panelPxH = panelHeightCm * pxPerCm;
              const colorBarPlacement = getColorBarPlacementCm(panelHeightCm);
              const panelVerticalTicks: number[] = [];
              for (let cm = 0; cm <= Math.ceil(panelHeightCm); cm++) panelVerticalTicks.push(cm);
              const isPartialPanel =
                sheetCount > 1 &&
                !isLockedPanel &&
                !hasCustomDim &&
                panelRepeat <= 1 &&
                panel.items.length > 0 &&
                !roll.autoExtendLength &&
                !roll.fitToObjects &&
                panelHeightCm > 0 &&
                panel.usedCm < panelHeightCm * PARTIAL_PANEL_FILL_THRESHOLD;
              const fillPct =
                panelHeightCm > 0
                  ? Math.min(100, Math.round((panel.usedCm / panelHeightCm) * 100))
                  : 0;
              return (
                <div
                  key={panel.sheetIndex}
                  ref={(el) => {
                    panelRefs.current[panel.sheetIndex] = el;
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectSheet(panel.sheetIndex);
                  }}
                  className="relative select-none"
                >
                  {/* Per-Panel Header Bar */}
                  <div
                    className={`ml-7 mb-2 px-3 py-1.5 rounded border flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 text-xs transition-colors ${
                      isLockedPanel
                        ? 'bg-[#26221B] border-amber-500/45 text-slate-100'
                        : isFocusedPanel
                          ? 'bg-[#232529] border-sky-500/40 text-slate-100'
                          : 'bg-[#1C1E22] border-[#34373D] text-slate-300'
                    }`}
                    style={{ width: Math.max(panelPxW, 280) }}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono-num text-[11px] min-w-0">
                      <span className="font-sans font-semibold text-slate-100 whitespace-nowrap">
                        Panel {panel.sheetIndex + 1}
                      </span>
                      {panelRepeat > 1 && (
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-500/20 border border-sky-400/50 text-sky-200 font-semibold whitespace-nowrap">
                          Cetak {panelRepeat}× ({panel.items.length * panelRepeat} pcs)
                        </span>
                      )}
                      <span className="text-slate-400 whitespace-nowrap">
                        {panelWidthCm} × {panelHeightCm} cm
                      </span>
                      <span className="text-slate-300 whitespace-nowrap">
                        {panel.items.length} desain
                      </span>
                      <span className="text-slate-400 whitespace-nowrap">
                        {panel.usedCm} cm terpakai
                      </span>
                      <span className="text-emerald-400 font-medium whitespace-nowrap">
                        {panel.efficiency}% efisiensi
                      </span>
                      {isPartialPanel && (
                        <span
                          title={`Panel belum mencapai ${panelHeightCm} cm; bisa dilewati saat export agar tetap Terbuka untuk order berikutnya`}
                          className="inline-flex items-center px-1.5 py-0.5 rounded bg-slate-700/70 border border-slate-500/60 text-slate-200 font-sans text-[10px] font-medium whitespace-nowrap"
                        >
                          Sisa {fillPct}%
                        </span>
                      )}
                      {includeColorBar && (
                        <span
                          title="Color Bar CMYK-W aktif di sisi bawah panel saat preview & ekspor"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#141518] border border-[#34373D] text-slate-200 font-sans text-[10px] whitespace-nowrap"
                        >
                          <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-[#00AEEF]" />
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-[#EC008C]" />
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-[#FFF200]" />
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-black border border-slate-600" />
                            <span className="w-1.5 h-1.5 rounded-[1px] bg-white border border-slate-500" />
                          </span>
                          <span>CMYK-W</span>
                        </span>
                      )}
                      {isLockedPanel && (
                        <span className="font-sans text-amber-300 font-medium whitespace-nowrap">
                          · Terkunci (Sudah Print)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 ml-auto">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLockSheet(panel.sheetIndex);
                        }}
                        title={
                          isLockedPanel
                            ? 'Buka kunci panel agar bisa ditambah desain atau disusun ulang'
                            : 'Kunci panel (Sudah Print) agar file baru tidak masuk ke panel ini'
                        }
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
                          isLockedPanel
                            ? 'bg-amber-500/15 border-amber-500/50 text-amber-200 hover:bg-amber-500/25'
                            : 'bg-[#24272D] border-[#3A3E46] text-slate-300 hover:text-white hover:border-slate-500'
                        }`}
                      >
                        {isLockedPanel ? (
                          <Lock className="w-3 h-3 text-amber-300" />
                        ) : (
                          <Unlock className="w-3 h-3 text-slate-400" />
                        )}
                        <span>{isLockedPanel ? 'Buka Kunci' : 'Kunci Panel'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={panel.items.length === 0}
                        onClick={(e) => {
                          e.stopPropagation();
                          onExportSheet(panel.sheetIndex);
                        }}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded bg-[#2A2E35] border border-[#3A3E46] text-slate-200 hover:bg-sky-600 hover:border-sky-500 hover:text-white disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3 h-3" />
                        <span>
                          Export Panel {panel.sheetIndex + 1}
                          {panelRepeat > 1 ? ` (${panelRepeat}×)` : ''}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onCloseSheet(panel.sheetIndex);
                        }}
                        aria-label={`Tutup Panel ${panel.sheetIndex + 1}`}
                        title={`Tutup Panel ${panel.sheetIndex + 1} (selesai cetak) — panel berikutnya otomatis bergeser ke Panel 1 / DTF1`}
                        className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded bg-[#24272D] border border-[#3A3E46] text-slate-300 hover:bg-red-500/20 hover:border-red-500/50 hover:text-red-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        <X className="w-3 h-3" />
                        <span>Tutup</span>
                      </button>
                    </div>
                  </div>

                  {/* Top Horizontal Ruler (cm) */}
                  <HorizontalRuler
                    ticks={panelHorizontalTicks}
                    pxPerCm={pxPerCm}
                    sheetPxW={panelPxW}
                    rollWidthCm={panelWidthCm}
                  />

                  <div className="flex items-start">
                    {/* Left Vertical Ruler (cm) */}
                    <VerticalRuler
                      ticks={panelVerticalTicks}
                      pxPerCm={pxPerCm}
                      sheetPxH={panelPxH}
                      sheetHeightCm={panelHeightCm}
                    />

                    {/* PET Film Gang Sheet Artboard */}
                    <div
                      className={`relative border shadow-lg overflow-hidden ${sheetBgClass} ${
                        isLockedPanel
                          ? 'border-amber-500/45'
                          : isFocusedPanel && sheetCount > 1
                            ? 'border-sky-500/60'
                            : 'border-[#434750]'
                      }`}
                      style={{
                        width: panelPxW,
                        height: panelPxH,
                        contain: 'layout style paint',
                      }}
                      onPointerDown={(e) => {
                        if (e.button !== 0 || isSpaceHeld) return;
                        const rect = e.currentTarget.getBoundingClientRect();
                        const xCm = Math.max(0, (e.clientX - rect.left) / pxPerCm);
                        const yCm = Math.max(0, (e.clientY - rect.top) / pxPerCm);
                        onSelectSheet(panel.sheetIndex);
                        setMarqueeState({
                          sheetIndex: panel.sheetIndex,
                          artboardRect: rect,
                          startXCm: xCm,
                          startYCm: yCm,
                          currXCm: xCm,
                          currYCm: yCm,
                          additive: e.shiftKey,
                        });
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSheet(panel.sheetIndex);
                        if (!justFinishedMarqueeRef.current && !e.shiftKey) {
                          onSelectItems([]);
                          onSelectLabel?.(null);
                          onSelectCutLine?.(null);
                        }
                      }}
                    >
                      {/* Optional 0.5 cm / 1 cm Precision Grid */}
                      {snapConfig.snapToGrid && (
                        <div
                          aria-hidden="true"
                          className="absolute inset-0 pointer-events-none z-0 opacity-25"
                          style={{
                            backgroundImage:
                              'linear-gradient(to right, rgba(56,189,248,0.45) 1px, transparent 1px), linear-gradient(to bottom, rgba(56,189,248,0.45) 1px, transparent 1px)',
                            backgroundSize: `${Math.max(4, snapConfig.gridStepCm * pxPerCm)}px ${Math.max(
                              4,
                              snapConfig.gridStepCm * pxPerCm
                            )}px`,
                          }}
                        />
                      )}

                      {/* Margin Safe Guide */}
                      {(roll.marginCm > 0 || includeColorBar) && (
                        <div
                          className="absolute pointer-events-none border border-dashed border-sky-400/35"
                          style={{
                            left: roll.marginCm * pxPerCm,
                            top: roll.marginCm * pxPerCm,
                            width: Math.max(0, (panelWidthCm - roll.marginCm * 2) * pxPerCm),
                            height: Math.max(
                              0,
                              (panelHeightCm - roll.marginCm - bottomReserveCm) * pxPerCm
                            ),
                          }}
                        />
                      )}

                      {/* Automatic Bottom CMYK+W Purge Color Bar */}
                      {includeColorBar && (
                        <div
                          data-testid={`panel-${panel.sheetIndex}-color-bar`}
                          className="absolute left-0 right-0 pointer-events-none z-0"
                          style={{
                            top: colorBarPlacement.topCm * pxPerCm,
                            height: colorBarPlacement.heightCm * pxPerCm,
                          }}
                        >
                          {panelColorBarBlocksCm.map((blk, blkIdx) => (
                            <div
                              key={`${blk.kind}_${blkIdx}`}
                              className={`absolute top-0 bottom-0 flex items-center justify-center ${
                                blk.kind === 'W'
                                  ? 'border border-slate-400/70'
                                  : 'border border-black/15'
                              }`}
                              style={{
                                left: blk.startCm * pxPerCm,
                                width: blk.widthCm * pxPerCm,
                                backgroundColor: blk.fill,
                              }}
                            >
                              {blk.widthCm * pxPerCm >= 10 &&
                                colorBarPlacement.heightCm * pxPerCm >= 8 && (
                                  <span
                                    className={`font-mono-num text-[8px] font-bold leading-none select-none ${
                                      blk.kind === 'K'
                                        ? 'text-white/70'
                                        : blk.kind === 'W'
                                          ? 'text-slate-600'
                                          : 'text-black/45'
                                    }`}
                                  >
                                    {blk.label}
                                  </span>
                                )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Placed Design Instances (largest-first so part-in-hole items stay clickable on top) */}
                      {[...panel.items]
                        .sort((a, b) => b.widthCm * b.heightCm - a.widthCm * a.heightCm)
                        .map((item) => {
                        const asset = assetMap.get(item.assetId);
                        if (!asset) return null;
                        const dragPos =
                          dragPreview && dragPreview.sheetIndex === panel.sheetIndex
                            ? dragPreview.positions[item.id]
                            : undefined;
                        const isDragging = Boolean(dragPos);
                        return (
                          <PlacedItemNode
                            key={item.id}
                            item={item}
                            asset={asset}
                            displayXCm={dragPos ? dragPos.xCm : item.xCm}
                            displayYCm={dragPos ? dragPos.yCm : item.yCm}
                            pxPerCm={pxPerCm}
                            isSelected={selectedItemIds.includes(item.id)}
                            isLockedPanel={isLockedPanel}
                            isDragging={isDragging}
                            showSpotOverlay={showSpotOverlayOnCanvas}
                            substrateMode={substrateMode}
                            onItemPointerDown={handleItemPointerDown}
                          />
                        );
                      })}

                      {/* Per-Item Contour/Cut Curved & Collision-Free Marker Text Overlay */}
                      {(() => {
                        const labeledItems = panel.items.filter(
                          (it) => (it.cutMarkLabel || '').trim().length > 0
                        );
                        if (labeledItems.length === 0) return null;
                        const panelLiveItems = panel.items.map((it) => {
                          const dp =
                            dragPreview && dragPreview.sheetIndex === panel.sheetIndex
                              ? dragPreview.positions[it.id]
                              : undefined;
                          return dp ? { ...it, xCm: dp.xCm, yCm: dp.yCm } : it;
                        });
                        const panelSheetLabels = textLabels.filter(
                          (l) => l.sheetIndex === panel.sheetIndex
                        );
                        const cutStroke =
                          substrateMode === 'light_fabric' ? '#0F172A' : '#E2E8F0';
                        const haloStroke =
                          substrateMode === 'light_fabric'
                            ? 'rgba(255,255,255,0.92)'
                            : 'rgba(15,23,42,0.92)';

                        return (
                          <svg
                            aria-hidden="true"
                            width={panelPxW}
                            height={panelPxH}
                            className="absolute inset-0 pointer-events-none overflow-visible z-30"
                          >
                            {labeledItems.map((rawItem) => {
                              const liveItem =
                                panelLiveItems.find((li) => li.id === rawItem.id) || rawItem;
                              const cutLabelText = (liveItem.cutMarkLabel || '').trim();
                              const asset = assetMap.get(liveItem.assetId);
                              const placement = computeItemCutLabelPlacement({
                                item: liveItem,
                                asset,
                                otherItems: panelLiveItems,
                                assetById: assetMap,
                                textLabels: panelSheetLabels,
                                sheetWidthCm: panelWidthCm,
                                sheetHeightCm: panelHeightCm,
                              });
                              if (!placement || placement.glyphs.length === 0) return null;
                              const cutLabelFontPx = placement.fontSizeCm * pxPerCm;
                              const cutHaloWidth = Math.max(0.4, cutLabelFontPx * 0.16);
                              return (
                                <g
                                  key={`cut-lbl-${liveItem.id}`}
                                  data-testid={`item-cut-mark-label-${liveItem.id}`}
                                  data-curved={placement.isCurved ? 'true' : 'false'}
                                  data-collision={placement.hasCollision ? 'true' : 'false'}
                                  aria-label={cutLabelText}
                                >
                                  {placement.glyphs.map((g, idx) => {
                                    const gx = g.xCm * pxPerCm;
                                    const gy = g.yCm * pxPerCm;
                                    return (
                                      <text
                                        key={idx}
                                        x={gx}
                                        y={gy}
                                        transform={`rotate(${g.angleDeg.toFixed(2)} ${gx.toFixed(2)} ${gy.toFixed(2)})`}
                                        textAnchor="middle"
                                        dominantBaseline="central"
                                        fontSize={cutLabelFontPx.toFixed(2)}
                                        fontWeight={700}
                                        fontFamily='"JetBrains Mono", monospace'
                                        fill={cutStroke}
                                        stroke={haloStroke}
                                        strokeWidth={cutHaloWidth.toFixed(2)}
                                        strokeLinejoin="round"
                                        paintOrder="stroke"
                                      >
                                        {g.char}
                                      </text>
                                    );
                                  })}
                                </g>
                              );
                            })}
                          </svg>
                        );
                      })()}

                      {/* Production Text Labels (Vector-rendered on export) */}
                      {textLabels
                        .filter((lbl) => lbl.sheetIndex === panel.sheetIndex)
                        .map((label) => {
                          const isLabelDragging =
                            labelDragPreview && labelDragPreview.labelId === label.id;
                          const drawX = isLabelDragging ? labelDragPreview.xCm : label.xCm;
                          const drawY = isLabelDragging ? labelDragPreview.yCm : label.yCm;
                          const box = estimateTextLabelBoxCm(label);
                          const isLabelSelected = selectedLabelId === label.id;
                          const rot = ((label.rotationDeg || 0) % 360 + 360) % 360;
                          const fontPx = Math.max(8, Math.round(label.fontSizeCm * pxPerCm));

                          return (
                            <div
                              key={label.id}
                              data-testid={`canvas-text-label-${label.id}`}
                              onPointerDown={(e) => {
                                if (e.button !== 0 || isSpaceHeld) return;
                                e.stopPropagation();
                                onSelectSheet(panel.sheetIndex);
                                onSelectItems([]);
                                onSelectCutLine?.(null);
                                onSelectLabel?.(label.id);
                                if (isLockedPanel) {
                                  onLockedEditAttempt(panel.sheetIndex);
                                  return;
                                }
                                labelHistoryCapturedRef.current = false;
                                const initPreview = {
                                  labelId: label.id,
                                  sheetIndex: panel.sheetIndex,
                                  xCm: label.xCm,
                                  yCm: label.yCm,
                                  guides: [],
                                };
                                labelDragPreviewRef.current = initPreview;
                                setLabelDragState({
                                  labelId: label.id,
                                  sheetIndex: panel.sheetIndex,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  origXCm: label.xCm,
                                  origYCm: label.yCm,
                                  widthCm: box.widthCm,
                                  heightCm: box.heightCm,
                                  otherItems: panel.items,
                                });
                              }}
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                transform: `translate3d(${drawX * pxPerCm}px, ${drawY * pxPerCm}px, 0)`,
                                width: box.widthCm * pxPerCm,
                                height: box.heightCm * pxPerCm,
                              }}
                              className={`absolute top-0 left-0 z-20 flex items-center justify-center select-none ${
                                isLockedPanel ? 'cursor-default' : 'cursor-move'
                              } ${
                                isLabelSelected
                                  ? 'ring-2 ring-sky-400'
                                  : 'hover:ring-1 hover:ring-sky-400/70'
                              }`}
                            >
                              <div
                                style={{
                                  width: box.unrotWidthCm * pxPerCm,
                                  height: box.unrotHeightCm * pxPerCm,
                                  transform: rot !== 0 ? `rotate(${rot}deg)` : undefined,
                                  backgroundColor: label.withWhiteBacking ? '#FFFFFF' : 'transparent',
                                  borderColor: label.withWhiteBacking ? '#CBD5E1' : 'transparent',
                                  borderWidth: label.withWhiteBacking ? 1 : 0,
                                  color: label.colorHex || '#111827',
                                  fontSize: fontPx,
                                }}
                                className="shrink-0 flex items-center justify-center font-mono-num font-bold leading-none whitespace-nowrap"
                              >
                                {label.text || 'LABEL'}
                              </div>
                              {showSpotOverlayOnCanvas &&
                                (label.withWhiteBacking || label.printWhiteUnder) && (
                                  <div
                                    aria-hidden="true"
                                    className="absolute inset-0 border border-pink-400/80 bg-pink-500/20 pointer-events-none"
                                  />
                                )}
                            </div>
                          );
                        })}

                      {/* Manual Panel-Wide Cut Divider Lines (CMYK-only by default) */}
                      {manualCutLines
                        .filter((line) => line.sheetIndex === panel.sheetIndex)
                        .map((line) => {
                          const isLineDragging =
                            cutLineDragPreview && cutLineDragPreview.lineId === line.id;
                          const posCm = isLineDragging ? cutLineDragPreview.posCm : line.posCm;
                          const isLineSelected = selectedCutLineId === line.id;
                          const strokeHex =
                            line.colorMode === 'cyan'
                              ? substrateMode === 'light_fabric'
                                ? '#0284C7'
                                : '#38BDF8'
                              : substrateMode === 'light_fabric'
                                ? '#0F172A'
                                : '#E2E8F0';
                          const isHoriz = line.orientation === 'horizontal';

                          return (
                            <div
                              key={line.id}
                              data-testid={`canvas-cut-line-${line.id}`}
                              onPointerDown={(e) => {
                                if (e.button !== 0 || isSpaceHeld) return;
                                e.stopPropagation();
                                onSelectSheet(panel.sheetIndex);
                                onSelectItems([]);
                                onSelectLabel?.(null);
                                onSelectCutLine?.(line.id);
                                if (isLockedPanel) {
                                  onLockedEditAttempt(panel.sheetIndex);
                                  return;
                                }
                                cutLineHistoryCapturedRef.current = false;
                                cutLineDragPreviewRef.current = { lineId: line.id, posCm: line.posCm };
                                setCutLineDragState({
                                  lineId: line.id,
                                  sheetIndex: panel.sheetIndex,
                                  orientation: line.orientation,
                                  startClientX: e.clientX,
                                  startClientY: e.clientY,
                                  origPosCm: line.posCm,
                                });
                              }}
                              onClick={(e) => e.stopPropagation()}
                              style={
                                isHoriz
                                  ? { top: posCm * pxPerCm - 5, left: 0, right: 0, height: 10 }
                                  : { left: posCm * pxPerCm - 5, top: 0, bottom: 0, width: 10 }
                              }
                              className={`absolute z-20 flex items-center justify-center ${
                                isLockedPanel
                                  ? 'cursor-default'
                                  : isHoriz
                                    ? 'cursor-ns-resize'
                                    : 'cursor-ew-resize'
                              }`}
                            >
                              <div
                                style={
                                  isHoriz
                                    ? {
                                        width: '100%',
                                        height: 0,
                                        borderTopWidth: isLineSelected ? 2 : 1.5,
                                        borderTopStyle: line.style,
                                        borderTopColor: isLineSelected ? '#38BDF8' : strokeHex,
                                      }
                                    : {
                                        height: '100%',
                                        width: 0,
                                        borderLeftWidth: isLineSelected ? 2 : 1.5,
                                        borderLeftStyle: line.style,
                                        borderLeftColor: isLineSelected ? '#38BDF8' : strokeHex,
                                      }
                                }
                              />
                              {(isLineSelected || isLineDragging) && (
                                <span
                                  className={`absolute pointer-events-none px-1.5 py-0.5 rounded bg-[#141518]/95 border border-sky-400/70 text-sky-200 font-mono-num text-[9px] leading-none whitespace-nowrap ${
                                    isHoriz ? 'left-2 -top-3.5' : 'top-2 left-2.5'
                                  }`}
                                >
                                  {isHoriz ? 'Potong Y' : 'Potong X'}: {posCm} cm
                                </span>
                              )}
                            </div>
                          );
                        })}

                      {/* Live Smart Snap Guide Hairlines */}
                      {((dragPreview && dragPreview.sheetIndex === panel.sheetIndex && dragPreview.guides) ||
                        (labelDragPreview &&
                          labelDragPreview.sheetIndex === panel.sheetIndex &&
                          labelDragPreview.guides) ||
                        []).map((g, gIdx) => {
                          const isCenter = g.kind === 'center';
                          const lineColor = isCenter ? 'bg-pink-400' : 'bg-sky-400';
                          const textColor = isCenter ? 'text-pink-200 bg-[#141518]/90 border-pink-500/50' : 'text-sky-200 bg-[#141518]/90 border-sky-500/50';
                          if (g.axis === 'x') {
                            return (
                              <div
                                key={`gx_${gIdx}`}
                                aria-hidden="true"
                                className={`absolute top-0 bottom-0 w-px ${lineColor} pointer-events-none z-30`}
                                style={{ left: g.posCm * pxPerCm }}
                              >
                                <span
                                  className={`absolute top-1 left-1 px-1 py-0.5 font-mono-num text-[9px] leading-none border rounded whitespace-nowrap ${textColor}`}
                                >
                                  {g.label ? `${g.label} (${g.posCm} cm)` : `${g.posCm} cm`}
                                </span>
                              </div>
                            );
                          }
                          return (
                            <div
                              key={`gy_${gIdx}`}
                              aria-hidden="true"
                              className={`absolute left-0 right-0 h-px ${lineColor} pointer-events-none z-30`}
                              style={{ top: g.posCm * pxPerCm }}
                            >
                              <span
                                className={`absolute left-1 -top-4 px-1 py-0.5 font-mono-num text-[9px] leading-none border rounded whitespace-nowrap ${textColor}`}
                              >
                                {g.label ? `${g.label} (${g.posCm} cm)` : `${g.posCm} cm`}
                              </span>
                            </div>
                          );
                        })}

                      {/* Live Gap Ruler (Nearest clearance in mm to neighbor object / safe margin during manual drag) */}
                      {dragPreview &&
                        dragPreview.sheetIndex === panel.sheetIndex &&
                        dragPreview.callouts.length > 0 && (
                          <svg
                            data-testid="live-gap-ruler-svg"
                            aria-hidden="true"
                            width={panelPxW}
                            height={panelPxH}
                            className="absolute inset-0 pointer-events-none overflow-visible z-35"
                          >
                            {dragPreview.callouts.map((c, idx) => {
                              const x1 = c.x1Cm * pxPerCm;
                              const y1 = c.y1Cm * pxPerCm;
                              const x2 = c.x2Cm * pxPerCm;
                              const y2 = c.y2Cm * pxPerCm;
                              const midX = (x1 + x2) / 2;
                              const midY = (y1 + y2) / 2;
                              const strokeColor = c.isTooClose
                                ? '#F87171'
                                : c.targetKind === 'object'
                                  ? '#34D399'
                                  : '#38BDF8';
                              const labelBg = c.isTooClose
                                ? '#7F1D1D'
                                : '#0F172A';
                              const labelText = c.isOverlap
                                ? `Tabrak (${Math.abs(c.gapMm).toFixed(1)} mm)`
                                : `${c.gapMm.toFixed(1)} mm`;
                              const pillW = Math.max(38, labelText.length * 6.2 + 8);
                              const tick = 3.5;

                              return (
                                <g
                                  key={`gap_${c.direction}_${idx}`}
                                  data-testid={`live-gap-callout-${c.direction}`}
                                >
                                  <line
                                    x1={x1}
                                    y1={y1}
                                    x2={x2}
                                    y2={y2}
                                    stroke={strokeColor}
                                    strokeWidth={1.3}
                                    strokeDasharray={c.targetKind === 'margin' ? '3 2' : undefined}
                                  />
                                  {c.axis === 'x' ? (
                                    <>
                                      <line x1={x1} y1={y1 - tick} x2={x1} y2={y1 + tick} stroke={strokeColor} strokeWidth={1.3} />
                                      <line x1={x2} y1={y2 - tick} x2={x2} y2={y2 + tick} stroke={strokeColor} strokeWidth={1.3} />
                                    </>
                                  ) : (
                                    <>
                                      <line x1={x1 - tick} y1={y1} x2={x1 + tick} y2={y1} stroke={strokeColor} strokeWidth={1.3} />
                                      <line x1={x2 - tick} y1={y2} x2={x2 + tick} y2={y2} stroke={strokeColor} strokeWidth={1.3} />
                                    </>
                                  )}
                                  <g transform={`translate(${midX}, ${midY})`}>
                                    <rect
                                      x={-pillW / 2}
                                      y={-8}
                                      width={pillW}
                                      height={16}
                                      rx={3}
                                      fill={labelBg}
                                      stroke={strokeColor}
                                      strokeWidth={0.9}
                                    />
                                    <text
                                      x={0}
                                      y={0}
                                      textAnchor="middle"
                                      dominantBaseline="central"
                                      fontSize={9.5}
                                      fontWeight={700}
                                      fontFamily='"JetBrains Mono", monospace'
                                      fill={c.isTooClose ? '#FECACA' : '#E2E8F0'}
                                    >
                                      {labelText}
                                    </text>
                                  </g>
                                </g>
                              );
                            })}
                          </svg>
                        )}

                      {/* Marquee Drag Selection Box */}
                      {marqueeState &&
                        marqueeState.sheetIndex === panel.sheetIndex &&
                        (Math.abs(marqueeState.currXCm - marqueeState.startXCm) > 0.1 ||
                          Math.abs(marqueeState.currYCm - marqueeState.startYCm) > 0.1) && (
                          <div
                            aria-hidden="true"
                            className="absolute border border-sky-400 bg-sky-500/15 pointer-events-none z-40"
                            style={{
                              left: Math.min(marqueeState.startXCm, marqueeState.currXCm) * pxPerCm,
                              top: Math.min(marqueeState.startYCm, marqueeState.currYCm) * pxPerCm,
                              width: Math.abs(marqueeState.currXCm - marqueeState.startXCm) * pxPerCm,
                              height: Math.abs(marqueeState.currYCm - marqueeState.startYCm) * pxPerCm,
                            }}
                          />
                        )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Items Floating Action Bar (Align, Distribute, Mirror H, Free Angle) */}
      {selectedItemsList.length > 0 && selectedItem && (() => {
        const selectedAsset = assetMap.get(selectedItem.assetId);
        const selectedDpi = selectedAsset ? evaluateAssetDpi(selectedAsset) : null;
        const isMulti = selectedItemsList.length > 1;
        const isItemLocked = selectedItemsList.every((it) =>
          lockedSheetIndices.includes(it.sheetIndex)
        );
        const anyMirrored = selectedItemsList.some((it) => Boolean(it.mirrored));
        const dragPos =
          dragPreview && dragPreview.sheetIndex === selectedItem.sheetIndex
            ? dragPreview.positions[selectedItem.id]
            : undefined;
        const shownX = dragPos ? dragPos.xCm : selectedItem.xCm;
        const shownY = dragPos ? dragPos.yCm : selectedItem.yCm;
        const actionIds = selectedItemsList.map((it) => it.id);

        return (
          <div
            onClick={(e) => e.stopPropagation()}
            data-testid="canvas-selection-bar"
            className="shrink-0 mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 bg-[#232529] border border-[#34373D] rounded-md px-3.5 py-2 text-xs shadow-xl"
          >
            <div className="flex items-center gap-2.5 font-mono-num text-[11px] text-slate-300 min-w-0">
              <span className="font-sans font-medium text-slate-100 truncate max-w-[160px]">
                {isMulti ? `${selectedItemsList.length} desain terpilih` : selectedAsset?.name}
              </span>
              <span className={isItemLocked ? 'text-amber-300' : 'text-sky-300'}>
                Panel {selectedItem.sheetIndex + 1}
                {isItemLocked ? ' (Terkunci)' : ''}
              </span>
              {!isMulti && (
                <>
                  <span>
                    {selectedItem.widthCm} × {selectedItem.heightCm} cm
                  </span>
                  <span className="text-slate-400">
                    X:{shownX} Y:{shownY} cm
                  </span>
                </>
              )}
              {!isMulti && selectedDpi && selectedDpi.level !== 'good' && (
                <span
                  className={`inline-flex items-center gap-1 ${
                    selectedDpi.level === 'critical' ? 'text-red-400' : 'text-amber-300'
                  }`}
                >
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>{selectedDpi.shortLabel}</span>
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full">
              {/* Align & Distribute Tools */}
              {!isItemLocked && (
                <div className="flex items-center bg-[#181A1E] border border-[#34373D] rounded p-0.5">
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'left')}
                    title={isMulti ? 'Rata Kiri (sesama objek)' : 'Rata Kiri ke Margin Panel'}
                    aria-label="Rata Kiri"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignHorizontalJustifyStart className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'center_x')}
                    title={isMulti ? 'Rata Tengah Horizontal' : 'Pusatkan Horizontal di Panel'}
                    aria-label="Rata Tengah Horizontal"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignHorizontalJustifyCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'right')}
                    title={isMulti ? 'Rata Kanan (sesama objek)' : 'Rata Kanan ke Margin Panel'}
                    aria-label="Rata Kanan"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignHorizontalJustifyEnd className="w-3.5 h-3.5" />
                  </button>
                  <span className="w-px h-3.5 bg-[#34373D] mx-0.5" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'top')}
                    title={isMulti ? 'Rata Atas' : 'Rata Atas ke Margin Panel'}
                    aria-label="Rata Atas"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignVerticalJustifyStart className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'center_y')}
                    title={isMulti ? 'Rata Tengah Vertikal' : 'Pusatkan Vertikal di Panel'}
                    aria-label="Rata Tengah Vertikal"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignVerticalJustifyCenter className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAlignItems(actionIds, 'bottom')}
                    title={isMulti ? 'Rata Bawah' : 'Rata Bawah ke Area Cetak Panel'}
                    aria-label="Rata Bawah"
                    className="p-1 rounded text-slate-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                  >
                    <AlignVerticalJustifyEnd className="w-3.5 h-3.5" />
                  </button>
                  {isMulti && (
                    <>
                      <span className="w-px h-3.5 bg-[#34373D] mx-0.5" aria-hidden="true" />
                      <button
                        type="button"
                        onClick={() => onAlignItems(actionIds, 'distribute_x')}
                        title="Samakan Jarak Horizontal"
                        aria-label="Sebar Horizontal"
                        className="p-1 rounded text-sky-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                      >
                        <AlignHorizontalSpaceAround className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onAlignItems(actionIds, 'distribute_y')}
                        title="Samakan Jarak Vertikal"
                        aria-label="Sebar Vertikal"
                        className="p-1 rounded text-sky-300 hover:bg-[#2C3038] hover:text-white transition-colors"
                      >
                        <AlignVerticalSpaceAround className="w-3.5 h-3.5" />
                      </button>
                    </>
                  )}
                </div>
              )}

              {!isMulti && !isItemLocked && (
                <label className="flex items-center gap-1.5 mr-0.5 text-[11px] text-slate-400">
                  <span className="whitespace-nowrap">Panel:</span>
                  <select
                    value={String(selectedItem.sheetIndex)}
                    onChange={(e) =>
                      onMoveItemToSheet(selectedItem.id, parseInt(e.target.value, 10))
                    }
                    className="font-mono-num text-[11px] bg-[#1A1B1E] border border-[#34373D] rounded px-1.5 py-1 text-slate-200 focus:outline-none focus:border-sky-500"
                  >
                    {Array.from({ length: sheetCount }).map((_, idx) => {
                      const locked = lockedSheetIndices.includes(idx);
                      return (
                        <option key={idx} value={String(idx)} disabled={locked}>
                          Panel {idx + 1}
                          {locked ? ' (Terkunci)' : ''}
                        </option>
                      );
                    })}
                    <option value={String(sheetCount)}>
                      + Panel {sheetCount + 1}
                    </option>
                  </select>
                </label>
              )}

              {/* Mirror Horizontal */}
              <button
                type="button"
                disabled={isItemLocked}
                onClick={() => onMirrorItems(actionIds)}
                title="Balik cermin horizontal (Mirror H) untuk objek terpilih"
                className={`flex items-center gap-1 px-2 py-1 rounded border transition-colors whitespace-nowrap disabled:opacity-40 ${
                  anyMirrored
                    ? 'border-sky-500/60 bg-sky-500/15 text-sky-300'
                    : 'border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:bg-[#31343B]'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" />
                <span>Mirror H</span>
              </button>

              {/* Per-Item Cut Marks Selector */}
              {onSetItemsCutMark && (
                <div className="flex items-center bg-[#1A1B1E] border border-[#34373D] rounded px-1.5 py-0.5 gap-1">
                  <Scissors className="w-3 h-3 text-slate-400 shrink-0" />
                  <select
                    aria-label="Mode garis potong objek"
                    data-testid="item-cut-mark-select"
                    disabled={isItemLocked}
                    value={selectedItem.cutMarkMode || 'none'}
                    onChange={(e) =>
                      onSetItemsCutMark(
                        actionIds,
                        e.target.value as ItemCutMarkMode,
                        selectedItem.cutMarkOffsetMm ?? 2
                      )
                    }
                    className="text-[11px] bg-transparent text-slate-200 focus:outline-none disabled:opacity-40"
                  >
                    <option value="none" className="bg-[#1A1B1E]">Potong: Off</option>
                    <option value="contour" className="bg-[#1A1B1E]">Ikuti Objek (Kontur)</option>
                    <option value="corner_marks" className="bg-[#1A1B1E]">Sudut L</option>
                    <option value="dashed_box" className="bg-[#1A1B1E]">Garis Putus</option>
                  </select>
                  {(selectedItem.cutMarkMode || 'none') !== 'none' && (
                    <>
                      <input
                        type="number"
                        min={0}
                        max={8}
                        step={0.5}
                        disabled={isItemLocked}
                        aria-label="Jarak offset garis potong (mm)"
                        data-testid="item-cut-mark-offset-input"
                        value={selectedItem.cutMarkOffsetMm ?? 2}
                        onChange={(e) => {
                          const v = parseFloat(e.target.value);
                          if (Number.isFinite(v)) {
                            onSetItemsCutMark(
                              actionIds,
                              selectedItem.cutMarkMode || 'contour',
                              Math.max(0, Math.min(8, v))
                            );
                          }
                        }}
                        className="w-8 text-right font-mono-num text-[11px] bg-[#141518] border border-[#34373D] rounded px-1 text-slate-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                      />
                      <span className="font-mono-num text-[10px] text-slate-400">mm</span>
                    </>
                  )}
                </div>
              )}

              {/* Per-Item Marker Text (CMYK-only print, 0% Spot White) */}
              {onSetItemsCutMarkLabel && (
                <div className="flex items-center bg-[#1A1B1E] border border-[#34373D] rounded px-1.5 py-0.5 gap-1">
                  <Type className="w-3 h-3 text-sky-400 shrink-0" />
                  <input
                    type="text"
                    maxLength={32}
                    disabled={isItemLocked}
                    aria-label="Penanda teks kontur objek"
                    data-testid="item-cut-mark-label-input"
                    placeholder="Penanda objek..."
                    value={selectedItem.cutMarkLabel || ''}
                    onChange={(e) =>
                      onSetItemsCutMarkLabel(
                        actionIds,
                        e.target.value,
                        selectedItem.cutMarkLabelPos ?? 'auto'
                      )
                    }
                    className="w-28 text-[11px] bg-transparent text-slate-100 placeholder:text-slate-500 focus:outline-none disabled:opacity-40"
                  />
                  {selectedAsset && !isMulti && (
                    <button
                      type="button"
                      disabled={isItemLocked}
                      data-testid="item-cut-mark-label-autofill-btn"
                      onClick={() => {
                        const cleanName = selectedAsset.name
                          .replace(/\.[^/.]+$/, '')
                          .slice(0, 28);
                        onSetItemsCutMarkLabel(
                          actionIds,
                          cleanName,
                          selectedItem.cutMarkLabelPos ?? 'auto'
                        );
                      }}
                      title="Isi penanda otomatis dari nama file desain"
                      className="px-1 py-0.5 rounded bg-[#232529] hover:bg-[#31343B] text-[10px] text-sky-300 transition-colors whitespace-nowrap disabled:opacity-40"
                    >
                      Nama File
                    </button>
                  )}
                  {(selectedItem.cutMarkLabel || '').trim() !== '' && (
                    <>
                      <button
                        type="button"
                        disabled={isItemLocked}
                        data-testid="item-cut-mark-label-pos-btn"
                        onClick={() => {
                          const curPos = selectedItem.cutMarkLabelPos ?? 'auto';
                          const nextPos: 'auto' | 'top' | 'bottom' =
                            curPos === 'auto'
                              ? 'top'
                              : curPos === 'top'
                                ? 'bottom'
                                : 'auto';
                          onSetItemsCutMarkLabel(
                            actionIds,
                            selectedItem.cutMarkLabel || '',
                            nextPos
                          );
                        }}
                        title="Mode posisi penanda: Auto (cari celah bebas tabrakan), Atas, atau Bawah"
                        className={`px-1 py-0.5 rounded text-[10px] transition-colors whitespace-nowrap disabled:opacity-40 ${
                          (selectedItem.cutMarkLabelPos ?? 'auto') === 'auto'
                            ? 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/30'
                            : 'bg-[#232529] hover:bg-[#31343B] text-slate-200'
                        }`}
                      >
                        {(selectedItem.cutMarkLabelPos ?? 'auto') === 'auto'
                          ? 'Auto'
                          : selectedItem.cutMarkLabelPos === 'top'
                            ? 'Atas'
                            : 'Bawah'}
                      </button>
                      <button
                        type="button"
                        disabled={isItemLocked}
                        data-testid="item-cut-mark-label-clear-btn"
                        onClick={() =>
                          onSetItemsCutMarkLabel(
                            actionIds,
                            '',
                            selectedItem.cutMarkLabelPos ?? 'auto'
                          )
                        }
                        title="Hapus penanda teks objek"
                        aria-label="Hapus penanda objek"
                        className="p-0.5 rounded text-slate-400 hover:text-red-300 hover:bg-[#232529] transition-colors disabled:opacity-40"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </>
                  )}
                </div>
              )}

              {/* Free Rotation Angle Input + +90° */}
              <div className="flex items-center bg-[#1A1B1E] border border-[#34373D] rounded px-1.5 py-0.5 gap-1">
                <input
                  type="number"
                  min={0}
                  max={359}
                  step={5}
                  disabled={isItemLocked}
                  aria-label="Sudut rotasi kustom (derajat)"
                  value={angleDraft}
                  onChange={(e) => setAngleDraft(e.target.value)}
                  onBlur={() => {
                    const parsed = parseFloat(angleDraft);
                    if (Number.isFinite(parsed)) {
                      onSetItemsAngle(actionIds, parsed);
                    } else {
                      setAngleDraft(String(selectedItem.rotationDeg || 0));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const parsed = parseFloat(angleDraft);
                      if (Number.isFinite(parsed)) {
                        onSetItemsAngle(actionIds, parsed);
                      }
                    }
                  }}
                  className="w-10 text-right font-mono-num text-[11px] bg-transparent text-slate-100 focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
                <span className="font-mono-num text-[10px] text-slate-400">°</span>
                <button
                  type="button"
                  disabled={isItemLocked}
                  onClick={() => onRotateItem(selectedItem.id)}
                  title="Putar desain +90° (R)"
                  className="flex items-center gap-1 pl-1.5 ml-0.5 border-l border-[#34373D] text-slate-200 hover:text-sky-300 transition-colors whitespace-nowrap disabled:opacity-40"
                >
                  <RotateCw className="w-3 h-3 text-sky-400" />
                  <span>+90°</span>
                </button>
              </div>

              <button
                type="button"
                disabled={isItemLocked}
                onClick={() => onDuplicateItems(actionIds)}
                title="Duplikat desain terpilih (Ctrl+D)"
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 transition-colors whitespace-nowrap disabled:opacity-40"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplikat</span>
              </button>

              {!isMulti && (
                <button
                  type="button"
                  onClick={() => onOpenSpotInspector(selectedItem.assetId)}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 transition-colors whitespace-nowrap"
                >
                  <Eye className="w-3.5 h-3.5 text-pink-400" />
                  <span>Spot White</span>
                </button>
              )}

              <button
                type="button"
                disabled={isItemLocked}
                onClick={() => onDeleteItems(actionIds)}
                title="Hapus desain terpilih (Del / Backspace)"
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-red-950/60 text-red-400 transition-colors whitespace-nowrap disabled:opacity-40"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Hapus</span>
              </button>
            </div>
          </div>
        );
      })()}

      {/* Selected Text Label Action Bar */}
      {selectedItemsList.length === 0 &&
        selectedLabelId &&
        (() => {
          const activeLabel = textLabels.find((l) => l.id === selectedLabelId);
          if (!activeLabel) return null;
          const isLblLocked = lockedSheetIndices.includes(activeLabel.sheetIndex);
          const swatches = ['#111827', '#FFFFFF', '#DC2626', '#0284C7'];

          return (
            <div
              onClick={(e) => e.stopPropagation()}
              data-testid="label-selection-bar"
              className="shrink-0 mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 bg-[#232529] border border-[#34373D] rounded-md px-3.5 py-2 text-xs shadow-xl"
            >
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="font-medium text-sky-300 whitespace-nowrap">
                  Label · Panel {activeLabel.sheetIndex + 1}
                  {isLblLocked ? ' (Terkunci)' : ''}
                </span>
                <input
                  type="text"
                  maxLength={64}
                  disabled={isLblLocked}
                  aria-label="Teks label produksi"
                  data-testid="selected-label-text-input"
                  value={activeLabel.text}
                  onChange={(e) =>
                    onUpdateTextLabel?.(activeLabel.id, { text: e.target.value })
                  }
                  className="w-48 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1 text-slate-100 focus:outline-none focus:border-sky-500 disabled:opacity-40"
                />
                <label className="flex items-center gap-1 text-[11px] text-slate-400">
                  <span>Ukuran</span>
                  <input
                    type="number"
                    min={0.25}
                    max={2}
                    step={0.05}
                    disabled={isLblLocked}
                    value={activeLabel.fontSizeCm}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) {
                        onUpdateTextLabel?.(activeLabel.id, {
                          fontSizeCm: Math.max(0.25, Math.min(2, Number(v.toFixed(2)))),
                        });
                      }
                    }}
                    className="w-14 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-1.5 py-1 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <span>cm</span>
                </label>
                <div className="flex items-center gap-1 bg-[#141518] border border-[#34373D] rounded px-1.5 py-1">
                  {swatches.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      disabled={isLblLocked}
                      aria-label={`Warna label ${hex}`}
                      onClick={() =>
                        onUpdateTextLabel?.(activeLabel.id, { colorHex: hex })
                      }
                      style={{ backgroundColor: hex }}
                      className={`w-4 h-4 rounded-sm border transition-transform ${
                        activeLabel.colorHex === hex
                          ? 'border-sky-400 scale-110'
                          : 'border-slate-500/70'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isLblLocked}
                  onClick={() =>
                    onUpdateTextLabel?.(activeLabel.id, {
                      withWhiteBacking: !activeLabel.withWhiteBacking,
                    })
                  }
                  className={`px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap disabled:opacity-40 ${
                    activeLabel.withWhiteBacking
                      ? 'border-sky-500/60 bg-sky-500/15 text-sky-200'
                      : 'border-[#34373D] bg-[#1A1B1E] text-slate-300'
                  }`}
                >
                  Latar Putih
                </button>
                <button
                  type="button"
                  disabled={isLblLocked}
                  onClick={() =>
                    onUpdateTextLabel?.(activeLabel.id, {
                      printWhiteUnder: !activeLabel.printWhiteUnder,
                    })
                  }
                  title="Paksa tinta Spot White di bawah teks agar terbaca di kaos gelap"
                  className={`px-2 py-1 rounded border text-[11px] transition-colors whitespace-nowrap disabled:opacity-40 ${
                    activeLabel.printWhiteUnder
                      ? 'border-pink-500/50 bg-pink-500/15 text-pink-200'
                      : 'border-[#34373D] bg-[#1A1B1E] text-slate-300'
                  }`}
                >
                  Tinta Putih
                </button>
                <button
                  type="button"
                  disabled={isLblLocked}
                  onClick={() =>
                    onUpdateTextLabel?.(activeLabel.id, {
                      rotationDeg: (((activeLabel.rotationDeg || 0) + 90) % 360) as
                        | 0
                        | 90
                        | 180
                        | 270,
                    })
                  }
                  className="flex items-center gap-1 px-2 py-1 rounded border border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:text-sky-300 whitespace-nowrap disabled:opacity-40"
                >
                  <RotateCw className="w-3 h-3 text-sky-400" />
                  <span>+90°</span>
                </button>
                <button
                  type="button"
                  disabled={isLblLocked}
                  onClick={() => onDuplicateTextLabel?.(activeLabel.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 whitespace-nowrap disabled:opacity-40"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>Duplikat</span>
                </button>
                <button
                  type="button"
                  disabled={isLblLocked}
                  onClick={() => onDeleteTextLabel?.(activeLabel.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-red-950/60 text-red-400 whitespace-nowrap disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              </div>
            </div>
          );
        })()}

      {/* Selected Manual Cut Line Action Bar */}
      {selectedItemsList.length === 0 &&
        !selectedLabelId &&
        selectedCutLineId &&
        (() => {
          const activeLine = manualCutLines.find((l) => l.id === selectedCutLineId);
          if (!activeLine) return null;
          const isLineLocked = lockedSheetIndices.includes(activeLine.sheetIndex);

          return (
            <div
              onClick={(e) => e.stopPropagation()}
              data-testid="cutline-selection-bar"
              className="shrink-0 mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 bg-[#232529] border border-[#34373D] rounded-md px-3.5 py-2 text-xs shadow-xl"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="font-medium text-sky-300 whitespace-nowrap">
                  Garis Potong {activeLine.orientation === 'horizontal' ? 'Horizontal' : 'Vertikal'} · Panel{' '}
                  {activeLine.sheetIndex + 1}
                  {isLineLocked ? ' (Terkunci)' : ''}
                </span>
                <label className="flex items-center gap-1.5 text-[11px] text-slate-400">
                  <span>{activeLine.orientation === 'horizontal' ? 'Posisi Y' : 'Posisi X'}</span>
                  <input
                    type="number"
                    min={0.2}
                    max={500}
                    step={0.5}
                    disabled={isLineLocked}
                    value={activeLine.posCm}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      if (Number.isFinite(v)) {
                        onMoveCutLine?.(activeLine.id, v);
                      }
                    }}
                    className="w-16 font-mono-num text-xs bg-[#141518] border border-[#34373D] rounded px-2 py-1 text-slate-100 focus:outline-none focus:border-sky-500"
                  />
                  <span>cm</span>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isLineLocked}
                  onClick={() =>
                    onUpdateCutLine?.(activeLine.id, {
                      style: activeLine.style === 'dashed' ? 'solid' : 'dashed',
                    })
                  }
                  className="px-2.5 py-1 rounded border border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:border-sky-500/50 text-[11px] whitespace-nowrap disabled:opacity-40"
                >
                  {activeLine.style === 'dashed' ? 'Garis Putus-putus' : 'Garis Solid'}
                </button>
                <button
                  type="button"
                  disabled={isLineLocked}
                  onClick={() =>
                    onUpdateCutLine?.(activeLine.id, {
                      colorMode: activeLine.colorMode === 'cyan' ? 'dark' : 'cyan',
                    })
                  }
                  className="px-2.5 py-1 rounded border border-[#34373D] bg-[#1A1B1E] text-slate-200 hover:border-sky-500/50 text-[11px] whitespace-nowrap disabled:opacity-40"
                >
                  Warna: {activeLine.colorMode === 'cyan' ? 'Cyan' : 'Gelap'}
                </button>
                <button
                  type="button"
                  disabled={isLineLocked}
                  onClick={() =>
                    onUpdateCutLine?.(activeLine.id, {
                      skipWhiteInk: !activeLine.skipWhiteInk,
                    })
                  }
                  title="Jika aktif, garis potong dicetak CMYK saja tanpa tinta putih sehingga lem tidak menempel di kaos"
                  className={`px-2.5 py-1 rounded border text-[11px] transition-colors whitespace-nowrap disabled:opacity-40 ${
                    activeLine.skipWhiteInk
                      ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-200'
                      : 'border-pink-500/50 bg-pink-500/15 text-pink-200'
                  }`}
                >
                  {activeLine.skipWhiteInk ? 'CMYK Saja (0% Putih)' : 'Dengan Tinta Putih'}
                </button>
                <button
                  type="button"
                  disabled={isLineLocked}
                  onClick={() => onDeleteCutLine?.(activeLine.id)}
                  className="flex items-center gap-1 px-2 py-1 rounded hover:bg-red-950/60 text-red-400 whitespace-nowrap disabled:opacity-40"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Hapus</span>
                </button>
              </div>
            </div>
          );
        })()}
    </section>
  );
};
