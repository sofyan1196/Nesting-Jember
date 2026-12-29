import type {
  CanvasAlignMode,
  CanvasSnapConfig,
  DesignAsset,
  PlacedItem,
  SnapGuideLine,
} from '../types/dtf';
import { getRotatedDimensions } from './nestingEngine';

export const DEFAULT_CANVAS_SNAP_CONFIG: CanvasSnapConfig = {
  enabled: true,
  snapToObjects: true,
  snapToCenter: true,
  snapToGrid: false,
  gridStepCm: 0.5,
};

export interface SmartSnapInput {
  rawXCm: number;
  rawYCm: number;
  itemWidthCm: number;
  itemHeightCm: number;
  panelWidthCm: number;
  panelHeightCm: number;
  marginCm: number;
  bottomReserveCm: number;
  gapCm: number;
  otherItems: PlacedItem[];
  snapConfig: CanvasSnapConfig;
  maxXCm: number;
  maxYCm: number;
  thresholdCm?: number;
}

export interface SmartSnapResult {
  xCm: number;
  yCm: number;
  guides: SnapGuideLine[];
}

interface SnapCandidate {
  value: number;
  guidePos: number;
  kind: SnapGuideLine['kind'];
  label?: string;
}

export function computeSmartSnap(input: SmartSnapInput): SmartSnapResult {
  const {
    rawXCm,
    rawYCm,
    itemWidthCm,
    itemHeightCm,
    panelWidthCm,
    panelHeightCm,
    marginCm,
    bottomReserveCm,
    gapCm,
    otherItems,
    snapConfig,
    maxXCm,
    maxYCm,
    thresholdCm = 0.35,
  } = input;

  let nextX = Math.min(maxXCm, Math.max(0, rawXCm));
  let nextY = Math.min(maxYCm, Math.max(0, rawYCm));
  const guides: SnapGuideLine[] = [];

  if (!snapConfig.enabled) {
    return {
      xCm: Number(nextX.toFixed(2)),
      yCm: Number(nextY.toFixed(2)),
      guides,
    };
  }

  const xCandidates: SnapCandidate[] = [
    { value: marginCm, guidePos: marginCm, kind: 'margin' },
    {
      value: Math.max(0, panelWidthCm - marginCm - itemWidthCm),
      guidePos: Math.max(0, panelWidthCm - marginCm),
      kind: 'margin',
    },
  ];

  const usableTop = marginCm;
  const usableBottom = Math.max(usableTop, panelHeightCm - bottomReserveCm);
  const yCandidates: SnapCandidate[] = [
    { value: usableTop, guidePos: usableTop, kind: 'margin' },
    {
      value: Math.max(0, usableBottom - itemHeightCm),
      guidePos: usableBottom,
      kind: 'margin',
    },
  ];

  if (snapConfig.snapToCenter) {
    const centerPanelX = panelWidthCm / 2;
    xCandidates.push({
      value: centerPanelX - itemWidthCm / 2,
      guidePos: centerPanelX,
      kind: 'center',
      label: 'Tengah',
    });
    const centerPanelY = usableTop + (usableBottom - usableTop) / 2;
    yCandidates.push({
      value: centerPanelY - itemHeightCm / 2,
      guidePos: centerPanelY,
      kind: 'center',
      label: 'Tengah',
    });
  }

  if (snapConfig.snapToObjects) {
    for (const o of otherItems) {
      xCandidates.push(
        { value: o.xCm, guidePos: o.xCm, kind: 'edge' },
        { value: o.xCm + o.widthCm - itemWidthCm, guidePos: o.xCm + o.widthCm, kind: 'edge' },
        {
          value: o.xCm + o.widthCm + gapCm,
          guidePos: o.xCm + o.widthCm + gapCm,
          kind: 'gap',
          label: `${gapCm} cm`,
        },
        {
          value: o.xCm - gapCm - itemWidthCm,
          guidePos: o.xCm - gapCm,
          kind: 'gap',
          label: `${gapCm} cm`,
        },
        {
          value: o.xCm + (o.widthCm - itemWidthCm) / 2,
          guidePos: o.xCm + o.widthCm / 2,
          kind: 'center',
        }
      );

      yCandidates.push(
        { value: o.yCm, guidePos: o.yCm, kind: 'edge' },
        { value: o.yCm + o.heightCm - itemHeightCm, guidePos: o.yCm + o.heightCm, kind: 'edge' },
        {
          value: o.yCm + o.heightCm + gapCm,
          guidePos: o.yCm + o.heightCm + gapCm,
          kind: 'gap',
          label: `${gapCm} cm`,
        },
        {
          value: o.yCm - gapCm - itemHeightCm,
          guidePos: o.yCm - gapCm,
          kind: 'gap',
          label: `${gapCm} cm`,
        },
        {
          value: o.yCm + (o.heightCm - itemHeightCm) / 2,
          guidePos: o.yCm + o.heightCm / 2,
          kind: 'center',
        }
      );
    }
  }

  if (snapConfig.snapToGrid && snapConfig.gridStepCm > 0.05) {
    const step = snapConfig.gridStepCm;
    const gx = Math.round(nextX / step) * step;
    const gy = Math.round(nextY / step) * step;
    xCandidates.push({ value: gx, guidePos: gx, kind: 'grid' });
    yCandidates.push({ value: gy, guidePos: gy, kind: 'grid' });
  }

  let bestXDist = thresholdCm;
  let bestXCand: SnapCandidate | null = null;
  for (const cand of xCandidates) {
    if (cand.value < -0.05 || cand.value > maxXCm + 0.05) continue;
    const dist = Math.abs(nextX - cand.value);
    if (dist < bestXDist) {
      bestXDist = dist;
      bestXCand = cand;
    }
  }
  if (bestXCand) {
    nextX = Math.min(maxXCm, Math.max(0, bestXCand.value));
    if (bestXCand.kind !== 'grid') {
      guides.push({
        axis: 'x',
        posCm: Number(bestXCand.guidePos.toFixed(2)),
        kind: bestXCand.kind,
        label: bestXCand.label,
      });
    }
  }

  let bestYDist = thresholdCm;
  let bestYCand: SnapCandidate | null = null;
  for (const cand of yCandidates) {
    if (cand.value < -0.05 || cand.value > maxYCm + 0.05) continue;
    const dist = Math.abs(nextY - cand.value);
    if (dist < bestYDist) {
      bestYDist = dist;
      bestYCand = cand;
    }
  }
  if (bestYCand) {
    nextY = Math.min(maxYCm, Math.max(0, bestYCand.value));
    if (bestYCand.kind !== 'grid') {
      guides.push({
        axis: 'y',
        posCm: Number(bestYCand.guidePos.toFixed(2)),
        kind: bestYCand.kind,
        label: bestYCand.label,
      });
    }
  }

  return {
    xCm: Number(nextX.toFixed(2)),
    yCm: Number(nextY.toFixed(2)),
    guides,
  };
}

export function alignOrDistributeItems(params: {
  placedItems: PlacedItem[];
  selectedIds: string[];
  mode: CanvasAlignMode;
  panelWidthCm: number;
  panelHeightCm: number;
  marginCm: number;
  bottomReserveCm: number;
  gapCm: number;
  lockedSheetIndices: number[];
}): PlacedItem[] {
  const {
    placedItems,
    selectedIds,
    mode,
    panelWidthCm,
    panelHeightCm,
    marginCm,
    bottomReserveCm,
    gapCm,
    lockedSheetIndices,
  } = params;

  const selectedSet = new Set(selectedIds);
  const selected = placedItems.filter(
    (it) => selectedSet.has(it.id) && !lockedSheetIndices.includes(it.sheetIndex)
  );
  if (selected.length === 0) return placedItems;

  // Group alignment uses items on the primary item's sheet so panels never mix coordinates
  const targetSheet = selected[0].sheetIndex;
  const targets = selected.filter((it) => it.sheetIndex === targetSheet);
  if (targets.length === 0) return placedItems;

  const usableLeft = marginCm;
  const usableRight = Math.max(usableLeft + 0.5, panelWidthCm - marginCm);
  const usableTop = marginCm;
  const usableBottom = Math.max(usableTop + 0.5, panelHeightCm - bottomReserveCm);

  const updates = new Map<string, { xCm: number; yCm: number }>();

  const clampPos = (item: PlacedItem, nextX: number, nextY: number) => ({
    xCm: Number(Math.min(Math.max(0, panelWidthCm - item.widthCm), Math.max(0, nextX)).toFixed(2)),
    yCm: Number(Math.min(Math.max(0, panelHeightCm - item.heightCm), Math.max(0, nextY)).toFixed(2)),
  });

  if (targets.length === 1) {
    const it = targets[0];
    let nextX = it.xCm;
    let nextY = it.yCm;
    if (mode === 'left') nextX = usableLeft;
    else if (mode === 'center_x') nextX = usableLeft + (usableRight - usableLeft - it.widthCm) / 2;
    else if (mode === 'right') nextX = usableRight - it.widthCm;
    else if (mode === 'top') nextY = usableTop;
    else if (mode === 'center_y') nextY = usableTop + (usableBottom - usableTop - it.heightCm) / 2;
    else if (mode === 'bottom') nextY = usableBottom - it.heightCm;
    updates.set(it.id, clampPos(it, nextX, nextY));
  } else if (mode === 'distribute_x') {
    const sorted = [...targets].sort((a, b) => a.xCm - b.xCm);
    if (sorted.length === 2) {
      const first = sorted[0];
      const second = sorted[1];
      updates.set(
        second.id,
        clampPos(second, first.xCm + first.widthCm + gapCm, second.yCm)
      );
    } else {
      const minX = sorted[0].xCm;
      const maxRight = sorted.reduce((m, it) => Math.max(m, it.xCm + it.widthCm), minX);
      const totalItemsW = sorted.reduce((s, it) => s + it.widthCm, 0);
      const gap = Math.max(0, (maxRight - minX - totalItemsW) / (sorted.length - 1));
      let cursor = minX;
      for (const it of sorted) {
        updates.set(it.id, clampPos(it, cursor, it.yCm));
        cursor += it.widthCm + gap;
      }
    }
  } else if (mode === 'distribute_y') {
    const sorted = [...targets].sort((a, b) => a.yCm - b.yCm);
    if (sorted.length === 2) {
      const first = sorted[0];
      const second = sorted[1];
      updates.set(
        second.id,
        clampPos(second, second.xCm, first.yCm + first.heightCm + gapCm)
      );
    } else {
      const minY = sorted[0].yCm;
      const maxBottom = sorted.reduce((m, it) => Math.max(m, it.yCm + it.heightCm), minY);
      const totalItemsH = sorted.reduce((s, it) => s + it.heightCm, 0);
      const gap = Math.max(0, (maxBottom - minY - totalItemsH) / (sorted.length - 1));
      let cursor = minY;
      for (const it of sorted) {
        updates.set(it.id, clampPos(it, it.xCm, cursor));
        cursor += it.heightCm + gap;
      }
    }
  } else {
    let minX = Number.POSITIVE_INFINITY;
    let maxX = Number.NEGATIVE_INFINITY;
    let minY = Number.POSITIVE_INFINITY;
    let maxY = Number.NEGATIVE_INFINITY;
    for (const it of targets) {
      minX = Math.min(minX, it.xCm);
      maxX = Math.max(maxX, it.xCm + it.widthCm);
      minY = Math.min(minY, it.yCm);
      maxY = Math.max(maxY, it.yCm + it.heightCm);
    }
    const groupCenterX = (minX + maxX) / 2;
    const groupCenterY = (minY + maxY) / 2;
    for (const it of targets) {
      let nextX = it.xCm;
      let nextY = it.yCm;
      if (mode === 'left') nextX = minX;
      else if (mode === 'center_x') nextX = groupCenterX - it.widthCm / 2;
      else if (mode === 'right') nextX = maxX - it.widthCm;
      else if (mode === 'top') nextY = minY;
      else if (mode === 'center_y') nextY = groupCenterY - it.heightCm / 2;
      else if (mode === 'bottom') nextY = maxY - it.heightCm;
      updates.set(it.id, clampPos(it, nextX, nextY));
    }
  }

  return placedItems.map((it) => {
    const patch = updates.get(it.id);
    return patch ? { ...it, ...patch } : it;
  });
}

export function toggleItemsMirror(
  placedItems: PlacedItem[],
  selectedIds: string[],
  lockedSheetIndices: number[]
): PlacedItem[] {
  const selectedSet = new Set(selectedIds);
  const lockedSet = new Set(lockedSheetIndices);
  return placedItems.map((it) => {
    if (!selectedSet.has(it.id) || lockedSet.has(it.sheetIndex)) return it;
    return { ...it, mirrored: !it.mirrored };
  });
}

export function setItemsRotationAngle(params: {
  placedItems: PlacedItem[];
  selectedIds: string[];
  angleDeg: number;
  assets: DesignAsset[];
  panelWidthCm: number;
  panelHeightCm: number;
  lockedSheetIndices: number[];
}): PlacedItem[] {
  const {
    placedItems,
    selectedIds,
    angleDeg,
    assets,
    panelWidthCm,
    panelHeightCm,
    lockedSheetIndices,
  } = params;
  const normDeg = (((Math.round(angleDeg) % 360) + 360) % 360);
  const selectedSet = new Set(selectedIds);
  const lockedSet = new Set(lockedSheetIndices);
  const assetMap = new Map(assets.map((a) => [a.id, a]));

  return placedItems.map((it) => {
    if (!selectedSet.has(it.id) || lockedSet.has(it.sheetIndex)) return it;
    const asset = assetMap.get(it.assetId);
    if (!asset) return it;
    const { widthCm: nextW, heightCm: nextH } = getRotatedDimensions(
      asset.widthCm,
      asset.heightCm,
      normDeg
    );
    const centerX = it.xCm + it.widthCm / 2;
    const centerY = it.yCm + it.heightCm / 2;
    const rawX = centerX - nextW / 2;
    const rawY = centerY - nextH / 2;
    const maxX = Math.max(0, panelWidthCm - nextW);
    const maxY = Math.max(0, panelHeightCm - nextH);
    return {
      ...it,
      widthCm: nextW,
      heightCm: nextH,
      xCm: Number(Math.min(maxX, Math.max(0, rawX)).toFixed(2)),
      yCm: Number(Math.min(maxY, Math.max(0, rawY)).toFixed(2)),
      rotationDeg: normDeg,
    };
  });
}

export interface LiveGapCallout {
  direction: 'left' | 'right' | 'top' | 'bottom';
  axis: 'x' | 'y';
  x1Cm: number;
  y1Cm: number;
  x2Cm: number;
  y2Cm: number;
  gapCm: number;
  gapMm: number;
  isTooClose: boolean;
  isOverlap: boolean;
  targetKind: 'object' | 'margin';
}

export function computeLiveDragGapCallouts(params: {
  xCm: number;
  yCm: number;
  widthCm: number;
  heightCm: number;
  panelWidthCm: number;
  panelHeightCm: number;
  marginCm: number;
  bottomReserveCm: number;
  gapCm: number;
  otherItems: PlacedItem[];
}): LiveGapCallout[] {
  const {
    xCm,
    yCm,
    widthCm,
    heightCm,
    panelWidthCm,
    panelHeightCm,
    marginCm,
    bottomReserveCm,
    gapCm,
    otherItems,
  } = params;

  const right = xCm + widthCm;
  const bottom = yCm + heightCm;
  const midX = xCm + widthCm / 2;
  const midY = yCm + heightCm / 2;

  const safeLeft = Math.max(0, marginCm);
  const safeRight = Math.max(safeLeft, panelWidthCm - marginCm);
  const safeTop = Math.max(0, marginCm);
  const safeBottom = Math.max(safeTop, panelHeightCm - bottomReserveCm);

  const minReqGap = Math.max(0, gapCm);
  const callouts: LiveGapCallout[] = [];

  // 1. Left & Right clearances (against objects overlapping vertically, or roll margins)
  let bestLeftGap = xCm - safeLeft;
  let leftTargetX = safeLeft;
  let leftKind: 'object' | 'margin' = 'margin';
  let leftSpanMidY = midY;

  let bestRightGap = safeRight - right;
  let rightTargetX = safeRight;
  let rightKind: 'object' | 'margin' = 'margin';
  let rightSpanMidY = midY;

  // 2. Top & Bottom clearances (against objects overlapping horizontally, or roll margins)
  let bestTopGap = yCm - safeTop;
  let topTargetY = safeTop;
  let topKind: 'object' | 'margin' = 'margin';
  let topSpanMidX = midX;

  let bestBottomGap = safeBottom - bottom;
  let bottomTargetY = safeBottom;
  let bottomKind: 'object' | 'margin' = 'margin';
  let bottomSpanMidX = midX;

  for (const o of otherItems) {
    const oRight = o.xCm + o.widthCm;
    const oBottom = o.yCm + o.heightCm;

    // Vertical band overlap check for horizontal neighbors
    const overlapYMin = Math.max(yCm, o.yCm);
    const overlapYMax = Math.min(bottom, oBottom);
    const hasYOverlap = overlapYMax - overlapYMin > 0.02;

    if (hasYOverlap) {
      const spanMidY = (overlapYMin + overlapYMax) / 2;
      const oCenterX = o.xCm + o.widthCm / 2;
      if (oRight <= xCm + 0.01) {
        const g = xCm - oRight;
        if (g < bestLeftGap) {
          bestLeftGap = g;
          leftTargetX = oRight;
          leftKind = 'object';
          leftSpanMidY = spanMidY;
        }
      } else if (o.xCm >= right - 0.01) {
        const g = o.xCm - right;
        if (g < bestRightGap) {
          bestRightGap = g;
          rightTargetX = o.xCm;
          rightKind = 'object';
          rightSpanMidY = spanMidY;
        }
      } else {
        // Overlapping another item horizontally & vertically
        const overlapX = Math.min(right, oRight) - Math.max(xCm, o.xCm);
        const overlapY = overlapYMax - overlapYMin;
        if (overlapX > 0.02 && overlapY > 0.02) {
          if (oCenterX <= midX && -overlapX < bestLeftGap) {
            bestLeftGap = -overlapX;
            leftTargetX = oRight;
            leftKind = 'object';
            leftSpanMidY = spanMidY;
          } else if (oCenterX > midX && -overlapX < bestRightGap) {
            bestRightGap = -overlapX;
            rightTargetX = o.xCm;
            rightKind = 'object';
            rightSpanMidY = spanMidY;
          }
        }
      }
    }

    // Horizontal band overlap check for vertical neighbors
    const overlapXMin = Math.max(xCm, o.xCm);
    const overlapXMax = Math.min(right, oRight);
    const hasXOverlap = overlapXMax - overlapXMin > 0.02;

    if (hasXOverlap) {
      const spanMidX = (overlapXMin + overlapXMax) / 2;
      const oCenterY = o.yCm + o.heightCm / 2;
      if (oBottom <= yCm + 0.01) {
        const g = yCm - oBottom;
        if (g < bestTopGap) {
          bestTopGap = g;
          topTargetY = oBottom;
          topKind = 'object';
          topSpanMidX = spanMidX;
        }
      } else if (o.yCm >= bottom - 0.01) {
        const g = o.yCm - bottom;
        if (g < bestBottomGap) {
          bestBottomGap = g;
          bottomTargetY = o.yCm;
          bottomKind = 'object';
          bottomSpanMidX = spanMidX;
        }
      } else {
        const overlapY = Math.min(bottom, oBottom) - Math.max(yCm, o.yCm);
        if (overlapY > 0.02) {
          if (oCenterY <= midY && -overlapY < bestTopGap) {
            bestTopGap = -overlapY;
            topTargetY = oBottom;
            topKind = 'object';
            topSpanMidX = spanMidX;
          } else if (oCenterY > midY && -overlapY < bestBottomGap) {
            bestBottomGap = -overlapY;
            bottomTargetY = o.yCm;
            bottomKind = 'object';
            bottomSpanMidX = spanMidX;
          }
        }
      }
    }
  }

  const pushHorizontal = (
    direction: 'left' | 'right',
    gapVal: number,
    fromX: number,
    toX: number,
    yPos: number,
    targetKind: 'object' | 'margin'
  ) => {
    const req = targetKind === 'object' ? minReqGap : 0;
    const isOverlap = gapVal < -0.02;
    const isTooClose = isOverlap || (targetKind === 'object' ? gapVal < req - 0.04 : gapVal < -0.02);
    // Skip super-far margin lines if an object line on same axis is way closer? No, always informative if <= 18cm or object or tooClose
    if (!isTooClose && targetKind === 'margin' && gapVal > 18) return;
    const roundedCm = Number(gapVal.toFixed(2));
    callouts.push({
      direction,
      axis: 'x',
      x1Cm: fromX,
      y1Cm: yPos,
      x2Cm: toX,
      y2Cm: yPos,
      gapCm: roundedCm,
      gapMm: Number((gapVal * 10).toFixed(1)),
      isTooClose,
      isOverlap,
      targetKind,
    });
  };

  const pushVertical = (
    direction: 'top' | 'bottom',
    gapVal: number,
    xPos: number,
    fromY: number,
    toY: number,
    targetKind: 'object' | 'margin'
  ) => {
    const req = targetKind === 'object' ? minReqGap : 0;
    const isOverlap = gapVal < -0.02;
    const isTooClose = isOverlap || (targetKind === 'object' ? gapVal < req - 0.04 : gapVal < -0.02);
    if (!isTooClose && targetKind === 'margin' && gapVal > 18) return;
    const roundedCm = Number(gapVal.toFixed(2));
    callouts.push({
      direction,
      axis: 'y',
      x1Cm: xPos,
      y1Cm: fromY,
      x2Cm: xPos,
      y2Cm: toY,
      gapCm: roundedCm,
      gapMm: Number((gapVal * 10).toFixed(1)),
      isTooClose,
      isOverlap,
      targetKind,
    });
  };

  pushHorizontal('left', bestLeftGap, leftTargetX, xCm, leftSpanMidY, leftKind);
  pushHorizontal('right', bestRightGap, right, rightTargetX, rightSpanMidY, rightKind);
  pushVertical('top', bestTopGap, topSpanMidX, topTargetY, yCm, topKind);
  pushVertical('bottom', bestBottomGap, bottomSpanMidX, bottom, bottomTargetY, bottomKind);

  return callouts;
}

