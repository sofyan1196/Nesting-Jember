export interface MasterRepeatAllocation {
  /** Number of copies placed on a single master panel template */
  masterItemsPerSheet: number;
  /** How many times the master panel template should be printed (>= 2, or 0 if not repeated) */
  masterRepeats: number;
  /** Remaining pieces to place on normal 1x / mixed panels */
  mixedQty: number;
}

/**
 * Computes whether a high-quantity asset should be collapsed into a single
 * master panel with repeat print count (e.g. 200 pcs @ 20/panel => 1 panel x 10),
 * and automatically yields 1 repeat (10x -> 9x) into the mixed panel pool when
 * extra/other files are present on the same roll.
 */
export function computeMasterRepeatAllocation(params: {
  capacityPerSheet: number;
  neededQty: number;
  hasOtherItems: boolean;
}): MasterRepeatAllocation {
  const cap = Math.max(0, Math.floor(params.capacityPerSheet));
  const needed = Math.max(0, Math.floor(params.neededQty));

  if (cap <= 0 || needed <= 0) {
    return {
      masterItemsPerSheet: 0,
      masterRepeats: 0,
      mixedQty: needed,
    };
  }

  const rawRepeats = Math.floor(needed / cap);
  if (rawRepeats < 2) {
    return {
      masterItemsPerSheet: 0,
      masterRepeats: 0,
      mixedQty: needed,
    };
  }

  const remainder = needed - rawRepeats * cap;

  if (params.hasOtherItems && remainder === 0) {
    const reducedRepeats = rawRepeats - 1;
    if (reducedRepeats >= 1) {
      return {
        masterItemsPerSheet: cap,
        masterRepeats: reducedRepeats,
        mixedQty: cap,
      };
    }
  }

  return {
    masterItemsPerSheet: cap,
    masterRepeats: rawRepeats,
    mixedQty: remainder,
  };
}

export function getSheetRepeatCount(
  panelRepeatCounts: Record<number, number> | undefined | null,
  sheetIndex: number
): number {
  if (!panelRepeatCounts) return 1;
  const val = panelRepeatCounts[sheetIndex];
  if (typeof val !== 'number' || !Number.isFinite(val)) return 1;
  return Math.max(1, Math.min(9999, Math.round(val)));
}

export function normalizePanelRepeatCounts(
  counts: Record<number, number> | undefined | null
): Record<number, number> {
  const clean: Record<number, number> = {};
  if (!counts || typeof counts !== 'object') return clean;
  for (const [key, raw] of Object.entries(counts)) {
    const idx = Number(key);
    if (!Number.isInteger(idx) || idx < 0) continue;
    if (typeof raw === 'number' && Number.isFinite(raw) && Math.round(raw) > 1) {
      clean[idx] = Math.min(9999, Math.round(raw));
    }
  }
  return clean;
}
