import assert from 'node:assert/strict';
import test from 'node:test';
import {
  completeCraftStool,
  createInitialCraftState,
  ECONOMY_CONFIG,
  gatherOak,
  parseCraftState,
  sellStool,
} from './economy.ts';

test('gather -> craft -> sell updates capital, inventory, and ledger consistently', () => {
  const s0 = createInitialCraftState();
  assert.equal(s0.capital, ECONOMY_CONFIG.startingCapital);
  assert.equal(s0.oak, 2);
  assert.equal(s0.stools, 0);

  const g1 = gatherOak(s0, 'Workshop lumber rack');
  assert.equal(g1.changed, true);
  assert.equal(g1.state.oak, 4);

  const c1 = completeCraftStool(g1.state);
  assert.equal(c1.changed, true);
  assert.equal(c1.state.oak, 2);
  assert.equal(c1.state.stools, 1);
  assert.equal(c1.state.capital, ECONOMY_CONFIG.startingCapital - ECONOMY_CONFIG.craftHardwareCost);
  assert.equal(c1.state.craftedTotal, 1);

  const sold = sellStool(c1.state, 'Sold to Oak & Loom');
  assert.equal(sold.changed, true);
  assert.equal(sold.state.stools, 0);
  assert.equal(sold.state.soldTotal, 1);
  assert.equal(
    sold.state.capital,
    ECONOMY_CONFIG.startingCapital - ECONOMY_CONFIG.craftHardwareCost + ECONOMY_CONFIG.stoolSalePrice,
  );
  assert.equal(sold.state.ledger[0].label, 'Sold to Oak & Loom');
});

test('double sell or crafting without oak fails cleanly with no duplicate change', () => {
  const empty = { ...createInitialCraftState(), oak: 0, stools: 0 };
  const c = completeCraftStool(empty);
  assert.equal(c.changed, false);
  assert.equal(c.state.capital, empty.capital);

  const s = sellStool(empty);
  assert.equal(s.changed, false);
  assert.equal(s.state.capital, empty.capital);

  const one = { ...createInitialCraftState(), stools: 1 };
  const s1 = sellStool(one);
  const s2 = sellStool(s1.state);
  assert.equal(s1.changed, true);
  assert.equal(s2.changed, false);
  assert.equal(s2.state.capital, s1.state.capital);
});

test('parseCraftState restores saved progress and safely ignores corrupt storage', () => {
  const base = completeCraftStool(createInitialCraftState()).state;
  const restored = parseCraftState(JSON.stringify(base));
  assert.equal(restored.capital, base.capital);
  assert.equal(restored.stools, 1);
  assert.equal(restored.craftedTotal, 1);

  const fallback = parseCraftState('{not valid json');
  assert.equal(fallback.capital, ECONOMY_CONFIG.startingCapital);
});
