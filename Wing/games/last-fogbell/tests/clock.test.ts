import test from 'node:test';
import assert from 'node:assert/strict';
import { game, advance } from './fixtures.ts';
import { restoreSave } from '../src/rules.ts';
import { titleSave, resumeAt } from '../src/persistence.ts';
import { createState } from '../src/state.ts';

test('标题继续优先接回玩家的出勤，仅有试玩存档时接回其交割后的藏身处', () => {
  const slots = new Map();
  const progress = { load: (slot: string) => slots.get(slot) ?? null };
  const target = createState();
  assert.equal(titleSave(progress), null);

  const demo = game(5);
  settle(demo, 'won', 'escaped');
  slots.set('demonstration', structuredClone(demo));
  assert.equal(resumeAt(target, titleSave(progress)), 'home');
  assert.deepEqual(target, demo);

  const player = game(7);
  advance(player, 5);
  slots.set('auto', structuredClone(player));
  assert.equal(resumeAt(target, titleSave(progress)), 'mission');
  assert.equal(target.remainingSeconds, 535);
  assert.deepEqual(target, player);
});
test('五秒出勤与断点续存', () => {
  const s = game();
  advance(s, 5);
  assert.equal(s.remainingSeconds, 535);
  const target = game(7);
  assert.ok(restoreSave(target, JSON.parse(JSON.stringify(s))));
  assert.deepEqual(target, s);
});
import { report } from '../src/state.ts';
import {startRun} from '../src/rules.ts';
import {settle} from '../src/sim/settlement.ts';
test('出勤、交割与读档保留永久改造、通航城区、分区胜绩和母摆', () => {
  const s = game();
  assert.deepEqual(s.installedUpgradeIds, []);
  assert.deepEqual(s.unlockedDistrictIds, ['quay']);
  assert.equal(s.heartInstalled, false);
  s.installedUpgradeIds.push('bench1');
  s.unlockedDistrictIds.push('arcade');
  s.heartInstalled = true;
  settle(s, 'won', 'escaped');
  assert.equal(s.districtWins.quay, 1);
  startRun(s, 2);
  const loaded = game();
  assert.ok(restoreSave(loaded, JSON.parse(JSON.stringify(s))));
  assert.equal(loaded.districtWins.quay, 1);
  assert.equal(report(loaded).installedUpgradeCount, 1);
  assert.equal(report(loaded).accessibleDistrictCount, 2);
  assert.equal(report(loaded).heartInstalled, true);
  const incomplete = structuredClone(s) as Partial<typeof s>;
  delete incomplete.districtWins;
  const before = structuredClone(loaded);
  assert.equal(restoreSave(loaded, incomplete), false);
  assert.deepEqual(loaded, before);
});
