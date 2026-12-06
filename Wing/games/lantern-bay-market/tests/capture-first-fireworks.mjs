import assert from 'node:assert/strict';
import path from 'node:path';
import { mkdir } from 'node:fs/promises';

/** Called by tools/check-opening.mjs --showcase against a fresh autoplay session.
 * Playwright's clock renders each frame, then holds it while the compositor is photographed. */
export async function captureFirstFireworks(page, output) {
  await mkdir(output, { recursive: true });
  const read = () =>
    page.evaluate(() => {
      const c = window.__wingController,
        game = c.runtime.rawGame;
      const found = {};
      function walk(node) {
        if (!node || node.visible === false || node.isDisposed) return;
        if (node.name?.startsWith('board-dish-') || node.name?.startsWith('quay-')) {
          (found[node.name] ??= []).push({ x: node.x, y: node.y, alpha: node.alpha, scale: node.scaleX });
        }
        for (let i = 0; i < node.numChildren; i++) walk(node.getChildAt(i));
      }
      walk(game.world);
      walk(game.ui);
      return {
        at: performance.now(),
        scene: c.wing.scenes.current,
        scale: game.timeScale,
        state: c.runtime.latestState,
        tier: c.runtime.latestState.highestMergedTier,
        art: c.getSlotArt().shown,
        standIns: c.getSlotArt().standIns,
        found
      };
    });
  async function until(label, condition, step = 32, budget = 3200) {
    let state;
    for (let ms = 0; ms <= budget; ms += step) {
      state = await read();
      if (condition(state)) return state;
      await page.clock.runFor(step);
    }
    throw Error('Missed ' + label + ' ' + JSON.stringify(state));
  }
  const samples = [];
  async function take(label, state) {
    assert.equal(state.scene, 'market');
    assert.deepEqual(state.standIns, [], 'every visible slot must be drawable for this capture');
    const file = 'first-fireworks-' + label + '.png';
    await page.screenshot({ path: path.join(output, file), timeout: 8000 });
    const nodes = Object.fromEntries(
      Object.entries(state.found).filter(
        ([name]) => name.startsWith('quay-') || name === 'board-dish-A4' || name === 'board-dish-A5'
      )
    );
    samples.push({ label, file, at: state.at, tier: state.tier, nodes });
  }
  const pair = await until(
    'two drawn grade fours',
    s =>
      s.scene === 'market' &&
      s.scale === 1 &&
      s.tier === 4 &&
      s.found['board-dish-A4']?.length === 2 &&
      ['food-a04', 'prep-board', 'bay-skyline', 'bay-quay'].every(id => s.art.includes(id)) &&
      !s.standIns.length,
    96,
    40000
  );
  await take('pair', pair);
  const anchors = pair.found['board-dish-A4'];
  const drag = await until(
    'one lifted portion',
    s =>
      s.tier === 4 && s.found['board-dish-A4']?.some((p, i) => Math.hypot(p.x - anchors[i].x, p.y - anchors[i].y) > 5)
  );
  await take('drag', drag);
  const drop = await until(
    'grade five on board',
    s =>
      s.tier === 5 &&
      s.found['board-dish-A5']?.length &&
      s.found['quay-ember']?.[0].alpha > 0 &&
      s.art.includes('food-a05')
  );
  await take('drop', drop);
  const bloom = await until('first rooftop flower', s => s.found['quay-bloom-0']?.[0].scale > 0.65);
  await take('west-bloom', bloom);
  const east = await until('last rooftop flower', s => s.found['quay-bloom-1']?.[0].scale > 0.65);
  await take('east-bloom', east);
  const reflection = await until(
    'reflection lingers after the burst',
    s => s.found['quay-reflection']?.[0].alpha > 0.35 && s.found['quay-bloom-1']?.[0].alpha < 0.6
  );
  await take('reflection', reflection);
  const faded = await until(
    'water settles before leaving',
    s => s.scene === 'market' && !s.found['quay-ember'] && s.found['board-dish-A5']?.length
  );
  await take('settled', faded);
  const ledger = await until('recipe detail after the exhibition', s => s.scene === 'food');
  const repeatPair = await until(
    'a second pair of grade fours on the board',
    s =>
      s.scene === 'market' &&
      s.scale === 2 &&
      s.found['board-dish-A4']?.length >= 2 &&
      !s.found['quay-ember'] &&
      !s.standIns.length,
    32,
    40000
  );
  await take('encore-pair', repeatPair);
  const repeat = await until(
    'repeat grade five launches a fresh ember',
    s =>
      s.scene === 'market' && s.scale === 2 && s.found['board-dish-A5']?.length && s.found['quay-ember']?.[0].alpha > 0
  );
  await take('encore-drop', repeat);
  const repeatBloom = await until('repeat flower on the west roof', s => s.found['quay-bloom-0']?.[0].scale > 0.65);
  await take('encore-west', repeatBloom);
  const repeatEast = await until('repeat flower on the east roof', s => s.found['quay-bloom-1']?.[0].scale > 0.65);
  await take('encore-east', repeatEast);
  const repeatWater = await until(
    'repeat flower reflected in the quay',
    s => s.found['quay-reflection']?.[0].alpha > 0.35 && s.found['quay-bloom-1']?.[0].alpha < 0.6
  );
  await take('encore-water', repeatWater);
  await until('repeat display settles on the market', s => s.scene === 'market' && !s.found['quay-ember']);
  const feast = await until(
    'tier-ten feast',
    s => s.scene === 'feast' && s.state.outcome === 'won' && s.tier === 10,
    240,
    85000
  );
  const returned = await until(
    'post-feast order and all seven stamps',
    s => s.scene === 'market' && s.state.signedDays === 7 && s.state.deliveredOrders > feast.state.deliveredOrders,
    120,
    12000
  );
  const diagnostics = await page.evaluate(() => {
    const { errors, warnings } = window.__wingController.runtime;
    return [...errors, ...warnings];
  });
  assert.deepEqual(diagnostics, [], 'Wing should load every frame without errors or provider warnings');
  return {
    samples: samples.map(s => ({ ...s, msFromFirstPair: Math.round(s.at - pair.at) })),
    ledgerAfterPairMs: Math.round(ledger.at - pair.at),
    postFeastOrders: returned.state.deliveredOrders,
    sevenStamps: returned.state.signedDays,
    returnAfterFirstPairMs: Math.round(returned.at - pair.at)
  };
}
