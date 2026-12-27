/**
 * Pure, deterministic Master Craftsman economy & transaction ledger.
 * Zero side effects — tested directly via node:test so double input,
 * interruptions, cancellations, and save/load stay provably consistent.
 */

export interface LedgerEntry {
  id: number;
  label: string;
  deltaCapital: number;
  deltaOak: number;
  deltaStools: number;
}

export interface CraftState {
  capital: number;
  oak: number;
  stools: number;
  craftedTotal: number;
  soldTotal: number;
  nextLedgerId: number;
  ledger: LedgerEntry[];
}

export const ECONOMY_CONFIG = {
  startingCapital: 2500,
  startingOak: 2,
  maxOakCarry: 12,
  maxStoolsCarry: 12,
  oakBundleQty: 2,
  oakBundleCost: 0, // Starter yard pickup free; hardware brass fasteners cost $40 when crafting
  craftOakCost: 2,
  craftHardwareCost: 40,
  craftDurationSec: 2.4,
  stoolSalePrice: 180,
  maxLedgerEntries: 6,
  saveStorageKey: 'megacity_craft_save_v1',
} as const;

export function createInitialCraftState(): CraftState {
  return {
    capital: ECONOMY_CONFIG.startingCapital,
    oak: ECONOMY_CONFIG.startingOak,
    stools: 0,
    craftedTotal: 0,
    soldTotal: 0,
    nextLedgerId: 1,
    ledger: [
      {
        id: 0,
        label: 'Starter workshop kit',
        deltaCapital: 0,
        deltaOak: ECONOMY_CONFIG.startingOak,
        deltaStools: 0,
      },
    ],
  };
}

function appendLedger(state: CraftState, entry: Omit<LedgerEntry, 'id'>): CraftState {
  const full: LedgerEntry = { ...entry, id: state.nextLedgerId };
  return {
    ...state,
    nextLedgerId: state.nextLedgerId + 1,
    ledger: [full, ...state.ledger].slice(0, ECONOMY_CONFIG.maxLedgerEntries),
  };
}

export function canGatherOak(state: CraftState): { ok: boolean; reason?: string } {
  if (state.oak >= ECONOMY_CONFIG.maxOakCarry) {
    return { ok: false, reason: `Carrying max oak (${ECONOMY_CONFIG.maxOakCarry}). Craft a stool first.` };
  }
  return { ok: true };
}

export function gatherOak(state: CraftState, sourceLabel = 'Timber bundle'): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const check = canGatherOak(state);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const added = Math.min(ECONOMY_CONFIG.oakBundleQty, ECONOMY_CONFIG.maxOakCarry - state.oak);
  const next = appendLedger(
    { ...state, oak: state.oak + added },
    { label: sourceLabel, deltaCapital: 0, deltaOak: added, deltaStools: 0 },
  );
  return { state: next, changed: true };
}

export function canCraftStool(state: CraftState): { ok: boolean; reason?: string } {
  if (state.oak < ECONOMY_CONFIG.craftOakCost) {
    return { ok: false, reason: `Need ${ECONOMY_CONFIG.craftOakCost} oak planks.` };
  }
  if (state.capital < ECONOMY_CONFIG.craftHardwareCost) {
    return { ok: false, reason: `Need $${ECONOMY_CONFIG.craftHardwareCost} for brass fasteners.` };
  }
  if (state.stools >= ECONOMY_CONFIG.maxStoolsCarry) {
    return { ok: false, reason: `Inventory full (${ECONOMY_CONFIG.maxStoolsCarry} stools). Sell one first.` };
  }
  return { ok: true };
}

/** Commits crafting output only once the timed workbench action finishes cleanly (no deduction on cancel). */
export function completeCraftStool(state: CraftState): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const check = canCraftStool(state);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const next = appendLedger(
    {
      ...state,
      capital: state.capital - ECONOMY_CONFIG.craftHardwareCost,
      oak: state.oak - ECONOMY_CONFIG.craftOakCost,
      stools: state.stools + 1,
      craftedTotal: state.craftedTotal + 1,
    },
    {
      label: 'Crafted Oak Stool',
      deltaCapital: -ECONOMY_CONFIG.craftHardwareCost,
      deltaOak: -ECONOMY_CONFIG.craftOakCost,
      deltaStools: 1,
    },
  );
  return { state: next, changed: true };
}

export function canSellStool(state: CraftState): { ok: boolean; reason?: string } {
  if (state.stools < 1) {
    return { ok: false, reason: 'No Oak Stools to sell. Craft one at the Workshop.' };
  }
  return { ok: true };
}

export function sellStool(state: CraftState, buyerLabel = 'Sold to Oak & Loom'): {
  state: CraftState;
  changed: boolean;
  reason?: string;
} {
  const check = canSellStool(state);
  if (!check.ok) return { state, changed: false, reason: check.reason };
  const next = appendLedger(
    {
      ...state,
      capital: state.capital + ECONOMY_CONFIG.stoolSalePrice,
      stools: state.stools - 1,
      soldTotal: state.soldTotal + 1,
    },
    {
      label: buyerLabel,
      deltaCapital: ECONOMY_CONFIG.stoolSalePrice,
      deltaOak: 0,
      deltaStools: -1,
    },
  );
  return { state: next, changed: true };
}

/** Safe JSON deserialization with bounds checking so corrupted localStorage never crashes the game. */
export function parseCraftState(raw: string | null): CraftState {
  if (!raw) return createInitialCraftState();
  try {
    const parsed = JSON.parse(raw) as Partial<CraftState>;
    const num = (v: unknown, fallback: number, min: number, max: number): number =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(min, Math.min(max, Math.floor(v)))
        : fallback;

    const ledger = Array.isArray(parsed.ledger)
      ? parsed.ledger
          .filter(
            (e): e is LedgerEntry =>
              !!e &&
              typeof e === 'object' &&
              typeof e.label === 'string' &&
              typeof e.deltaCapital === 'number' &&
              typeof e.deltaOak === 'number' &&
              typeof e.deltaStools === 'number',
          )
          .slice(0, ECONOMY_CONFIG.maxLedgerEntries)
      : createInitialCraftState().ledger;

    return {
      capital: num(parsed.capital, ECONOMY_CONFIG.startingCapital, 0, 99_999_999),
      oak: num(parsed.oak, ECONOMY_CONFIG.startingOak, 0, ECONOMY_CONFIG.maxOakCarry),
      stools: num(parsed.stools, 0, 0, ECONOMY_CONFIG.maxStoolsCarry),
      craftedTotal: num(parsed.craftedTotal, 0, 0, 999_999),
      soldTotal: num(parsed.soldTotal, 0, 0, 999_999),
      nextLedgerId: num(parsed.nextLedgerId, ledger.length + 1, 1, 99_999_999),
      ledger,
    };
  } catch {
    return createInitialCraftState();
  }
}
