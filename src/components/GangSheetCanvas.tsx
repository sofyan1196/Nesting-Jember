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
} from 'lucide-react';
import type {
  DesignAsset,
  PanelDimensionsMap,
  PlacedItem,
  RollConfig,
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

interface GangSheetCanvasProps {
  assets: DesignAsset[];
  placedItems: PlacedItem[];
  roll: RollConfig;
  sheetHeightCm: number;
  sheetCount: number;
  activeSheetIndex: number;
  selectedItemId: string | null;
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
  onSelectItem: (itemId: string | null) => void;
  onMoveItem: (itemId: string, xCm: number, yCm: number) => void;
  onRotateItem: (itemId: string) => void;
  onDuplicateItem: (itemId: string) => void;
  onDeleteItem: (itemId: string) => void;
  onToggleLockSheet: (sheetIndex: number) => void;
  onLockedEditAttempt: (sheetIndex: number) => void;
  onAutoNest: () => void;
  onSmartFill: () => void;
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
    onItemPointerDown,
  }) => {
    const left = displayXCm * pxPerCm;
    const top = displayYCm * pxPerCm;
    const width = item.widthCm * pxPerCm;
    const height = item.heightCm * pxPerCm;

    const deg = item.rotationDeg || 0;
    const unrotW = asset.widthCm * pxPerCm;
    const unrotH = asset.heightCm * pxPerCm;
    const imgStyle: React.CSSProperties =
      deg === 0
        ? {
            width: '100%',
            height: '100%',
          }
        : deg === 180
          ? {
              width: '100%',
              height: '100%',
              transform: 'rotate(180deg)',
            }
          : {
              width: unrotW,
              height: unrotH,
              maxWidth: 'none',
              flexShrink: 0,
              transform: `rotate(${deg}deg)`,
            };

    return (
      <div
        onPointerDown={(e) => onItemPointerDown(e, item, isLockedPanel)}
        onClick={(e) => e.stopPropagation()}
        style={{
          transform: `translate3d(${left}px, ${top}px, 0)`,
          width,
          height,
          willChange: isDragging ? 'transform' : undefined,
        }}
        className={`absolute top-0 left-0 group z-10 ${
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
                    ? { width: '100%', height: '100%' }
                    : {
                        width: unrotW,
                        height: unrotH,
                        flexShrink: 0,
                        transform: `rotate(${deg}deg)`,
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
  roll,
  sheetHeightCm,
  sheetCount,
  activeSheetIndex,
  selectedItemId,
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
  onSelectItem,
  onMoveItem,
  onRotateItem,
  onDuplicateItem,
  onDeleteItem,
  onToggleLockSheet,
  onLockedEditAttempt,
  onAutoNest,
  onSmartFill,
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
    itemId: string;
    sheetIndex: number;
    startClientX: number;
    startClientY: number;
    origXCm: number;
    origYCm: number;
    itemWidthCm: number;
    itemHeightCm: number;
    snapXs: number[];
    snapYs: number[];
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{
    itemId: string;
    xCm: number;
    yCm: number;
  } | null>(null);
  const dragPreviewRef = useRef<{ itemId: string; xCm: number; yCm: number } | null>(null);
  const dragRafRef = useRef<number | null>(null);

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

  // Item drag with one-time undo snapshot, precomputed snap targets, rAF batching, and single commit on pointerup
  useEffect(() => {
    if (!dragState) return;

    const minX = 0;
    const minY = 0;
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
    const maxX = Math.max(0, currentPanelW - dragState.itemWidthCm);
    const maxY = Math.max(0, dragLimitH - dragState.itemHeightCm);
    const snapThresholdCm = 0.35;

    const handleMove = (e: PointerEvent) => {
      if (
        !dragHistoryCapturedRef.current &&
        Math.hypot(e.clientX - dragState.startClientX, e.clientY - dragState.startClientY) > 1.5
      ) {
        dragHistoryCapturedRef.current = true;
        onBeginDragHistory();
      }

      const dxCm = (e.clientX - dragState.startClientX) / pxPerCm;
      const dyCm = (e.clientY - dragState.startClientY) / pxPerCm;

      let nextX = Math.min(maxX, Math.max(minX, dragState.origXCm + dxCm));
      let nextY = Math.min(maxY, Math.max(minY, dragState.origYCm + dyCm));

      if (!e.shiftKey) {
        let bestXDist = snapThresholdCm;
        for (let i = 0; i < dragState.snapXs.length; i++) {
          const cx = dragState.snapXs[i];
          const dist = Math.abs(nextX - cx);
          if (dist < bestXDist) {
            bestXDist = dist;
            nextX = cx;
          }
        }

        let bestYDist = snapThresholdCm;
        for (let i = 0; i < dragState.snapYs.length; i++) {
          const cy = dragState.snapYs[i];
          const dist = Math.abs(nextY - cy);
          if (dist < bestYDist) {
            bestYDist = dist;
            nextY = cy;
          }
        }

        nextX = Math.min(maxX, Math.max(minX, nextX));
        nextY = Math.min(maxY, Math.max(minY, nextY));
      }

      dragPreviewRef.current = {
        itemId: dragState.itemId,
        xCm: Number(nextX.toFixed(2)),
        yCm: Number(nextY.toFixed(2)),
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
      const finalPos = dragPreviewRef.current;
      dragPreviewRef.current = null;
      dragHistoryCapturedRef.current = false;
      setDragPreview(null);
      setDragState(null);
      if (
        finalPos &&
        finalPos.itemId === dragState.itemId &&
        (finalPos.xCm !== dragState.origXCm || finalPos.yCm !== dragState.origYCm)
      ) {
        onMoveItem(finalPos.itemId, finalPos.xCm, finalPos.yCm);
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
    onBeginDragHistory,
    onMoveItem,
  ]);

  const handleItemPointerDown = React.useCallback(
    (e: React.PointerEvent, item: PlacedItem, isLockedPanel: boolean) => {
      if (e.button === 1 || isSpaceHeld) return;
      e.stopPropagation();
      onSelectSheet(item.sheetIndex);
      onSelectItem(item.id);
      if (isLockedPanel) {
        onLockedEditAttempt(item.sheetIndex);
        return;
      }

      const panelW = getPanelWidthCm(item.sheetIndex, roll, panelDimensionsCm);
      const panelH = getPanelHeightCm(
        placedItems,
        item.sheetIndex,
        roll,
        sheetHeightCm,
        includeColorBar,
        panelDimensionsCm,
        lockedSheetIndices
      );
      const bottomReserve = getBottomReserveCm(roll.marginCm, includeColorBar);
      const snapXs = [
        roll.marginCm,
        Math.max(0, panelW - roll.marginCm - item.widthCm),
      ];
      const snapYs = [
        roll.marginCm,
        Math.max(0, panelH - bottomReserve - item.heightCm),
      ];
      for (const other of placedItems) {
        if (other.id === item.id || other.sheetIndex !== item.sheetIndex) continue;
        snapXs.push(
          other.xCm,
          other.xCm + other.widthCm + roll.gapCm,
          other.xCm - roll.gapCm - item.widthCm,
          other.xCm + other.widthCm - item.widthCm
        );
        snapYs.push(
          other.yCm,
          other.yCm + other.heightCm + roll.gapCm,
          other.yCm - roll.gapCm - item.heightCm,
          other.yCm + other.heightCm - item.heightCm
        );
      }

      dragHistoryCapturedRef.current = false;
      dragPreviewRef.current = { itemId: item.id, xCm: item.xCm, yCm: item.yCm };
      setDragState({
        itemId: item.id,
        sheetIndex: item.sheetIndex,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origXCm: item.xCm,
        origYCm: item.yCm,
        itemWidthCm: item.widthCm,
        itemHeightCm: item.heightCm,
        snapXs,
        snapYs,
      });
    },
    [
      isSpaceHeld,
      onSelectSheet,
      onSelectItem,
      onLockedEditAttempt,
      roll,
      sheetHeightCm,
      includeColorBar,
      placedItems,
      panelDimensionsCm,
      lockedSheetIndices,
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

  const selectedItem = placedItems.find((it) => it.id === selectedItemId) || null;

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
        </div>
      </div>

      {/* Dedicated Adjustable Panel Tabs Strip */}
      {sheetCount > 1 && (
        <div
          aria-label="Navigasi Tab Panel"
          className="shrink-0 bg-[#1A1C20] border-b border-[#34373D] px-4 py-1.5 flex flex-wrap items-center gap-2"
        >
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
                <span>Fokus Panel {bestUnlockedIndex + 1}</span>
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

          <div className="flex items-center gap-1.5 flex-wrap min-w-0 flex-1 max-h-[68px] overflow-y-auto">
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
                  onClick={() => {
                    if (isLockedTab && panelViewMode === 'unlocked') {
                      setPanelViewMode('all');
                    }
                    handleQuickTabClick(p.sheetIndex);
                  }}
                  title={
                    isLockedTab
                      ? `Panel ${p.sheetIndex + 1} terkunci (Sudah Print) — klik untuk lihat`
                      : `Panel ${p.sheetIndex + 1} terbuka — klik untuk fokus`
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
                    Panel {p.sheetIndex + 1} ({p.items.length}
                    {tabRepeat > 1 ? ` · ${tabRepeat}×` : ''})
                  </span>
                  {isPartialTab && (
                    <span className="text-[10px] text-slate-400 font-sans">
                      {fillPct}%
                    </span>
                  )}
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
          if (!panState) onSelectItem(null);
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
              const dragBottomCm =
                dragPreview && dragState && dragState.sheetIndex === panel.sheetIndex
                  ? dragPreview.yCm + dragState.itemHeightCm + bottomReserveCm
                  : 0;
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
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectSheet(panel.sheetIndex);
                        onSelectItem(null);
                      }}
                    >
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
                        const isDragging = Boolean(dragPreview && dragPreview.itemId === item.id);
                        return (
                          <PlacedItemNode
                            key={item.id}
                            item={item}
                            asset={asset}
                            displayXCm={isDragging && dragPreview ? dragPreview.xCm : item.xCm}
                            displayYCm={isDragging && dragPreview ? dragPreview.yCm : item.yCm}
                            pxPerCm={pxPerCm}
                            isSelected={item.id === selectedItemId}
                            isLockedPanel={isLockedPanel}
                            isDragging={isDragging}
                            showSpotOverlay={showSpotOverlayOnCanvas}
                            onItemPointerDown={handleItemPointerDown}
                          />
                        );
                      })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Selected Item Floating Action Bar */}
      {selectedItem && (() => {
        const selectedAsset = assetMap.get(selectedItem.assetId);
        const selectedDpi = selectedAsset ? evaluateAssetDpi(selectedAsset) : null;
        const isItemLocked = lockedSheetIndices.includes(selectedItem.sheetIndex);
        const isSelectedDragging = Boolean(dragPreview && dragPreview.itemId === selectedItem.id);
        const shownX = isSelectedDragging && dragPreview ? dragPreview.xCm : selectedItem.xCm;
        const shownY = isSelectedDragging && dragPreview ? dragPreview.yCm : selectedItem.yCm;
        return (
          <div
            onClick={(e) => e.stopPropagation()}
            className="shrink-0 mx-4 mb-3 flex flex-wrap items-center justify-between gap-2 bg-[#232529] border border-[#34373D] rounded-md px-3.5 py-2 text-xs shadow-xl"
          >
            <div className="flex items-center gap-3 font-mono-num text-[11px] text-slate-300 min-w-0">
              <span className="font-sans font-medium text-slate-100 truncate max-w-[160px]">
                {selectedAsset?.name}
              </span>
              <span className={isItemLocked ? 'text-amber-300' : 'text-sky-300'}>
                Panel {selectedItem.sheetIndex + 1}
                {isItemLocked ? ' (Terkunci)' : ''}
              </span>
              <span>
                {selectedItem.widthCm} × {selectedItem.heightCm} cm
              </span>
              <span className="text-slate-400">
                X:{shownX} Y:{shownY} cm
              </span>
              <span className="text-slate-300">Sudut: {selectedItem.rotationDeg}°</span>
              {selectedDpi && selectedDpi.level !== 'good' && (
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
            <div className="flex items-center gap-1.5 shrink-0">
              {!isItemLocked && (
                <label className="flex items-center gap-1.5 mr-1 text-[11px] text-slate-400">
                  <span className="whitespace-nowrap">Pindah ke:</span>
                  <select
                    value={String(selectedItem.sheetIndex)}
                    onChange={(e) =>
                      onMoveItemToSheet(selectedItem.id, parseInt(e.target.value, 10))
                    }
                    className="font-mono-num text-[11px] bg-[#1A1B1E] border border-[#34373D] rounded px-2 py-1 text-slate-200 focus:outline-none focus:border-sky-500"
                  >
                    {Array.from({ length: sheetCount }).map((_, idx) => {
                      const locked = lockedSheetIndices.includes(idx);
                      return (
                        <option key={idx} value={String(idx)} disabled={locked}>
                          Panel {idx + 1}
                          {locked ? ' (Terkunci)' : idx === selectedItem.sheetIndex ? ' (Aktif)' : ''}
                        </option>
                      );
                    })}
                    <option value={String(sheetCount)}>
                      + Panel {sheetCount + 1} (Baru)
                    </option>
                  </select>
                </label>
              )}
              <button
                type="button"
                onClick={() => onRotateItem(selectedItem.id)}
                title="Putar desain +90° (R)"
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 transition-colors whitespace-nowrap"
              >
                <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                <span>Putar +90°</span>
              </button>
              <button
                type="button"
                onClick={() => onDuplicateItem(selectedItem.id)}
                title="Duplikat desain di panel (Ctrl+D)"
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 transition-colors whitespace-nowrap"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplikat</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenSpotInspector(selectedItem.assetId)}
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-[#31343B] text-slate-200 transition-colors whitespace-nowrap"
              >
                <Eye className="w-3.5 h-3.5 text-pink-400" />
                <span>Spot White</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteItem(selectedItem.id)}
                title="Hapus desain terpilih (Del / Backspace)"
                className="flex items-center gap-1 px-2 py-1 rounded hover:bg-red-950/60 text-red-400 transition-colors whitespace-nowrap"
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
