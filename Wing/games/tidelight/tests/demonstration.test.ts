import test from 'node:test';
import assert from 'node:assert/strict';
import {campaign,sliders} from './studio-data.ts';
import { applyAction, initialBoard, solve, trace } from '../src/rules.ts';
import type { Level } from '../src/rules.ts';
import { demonstrationTurn, goldExposure } from '../src/demo-timing.ts';

test('并线演示先保持红绿入棱镜，再留足一个光脉周期看金光到达晶体',()=>{
  const levels: Level[] = campaign.levels.rows;
  const level = levels.find(row => row.id === '19')!;
  const initial = initialBoard(level);
  const path = solve(level,initial)!;
  const intermediate = applyAction(level,initial,demonstrationTurn(level.demo,initial,path))!;
  const split = intermediate.find(piece => piece.kind === 'prism')!;
  const before = trace(level,intermediate);
  assert.deepEqual(new Set(before.segments.filter(edge => edge.to === split.cell).map(edge => edge.color)),new Set([1,2]));
  assert.equal(before.won,false);
  const last = solve(level,intermediate)!;
  assert.equal(last.length,1);
  const after = trace(level,applyAction(level,intermediate,last[0])!);
  assert.equal(after.won,true);
  assert.equal(after.received[level.targets[0].cell],3);
  const slider=key=>sliders.find(row=>row.key===key);
  const pulse=slider('pulsePeriod');
  for (const period of [pulse.min,pulse.value,pulse.max]) {
    const exposure=goldExposure(level.demo,intermediate,after.winningSegments,period,slider('mixLead').value,slider('mixRest').value)!;
    const edges=after.winningSegments.filter(edge=>edge.color===3);
    assert.equal(exposure.phase,edges.find(edge=>edge.from===split.cell)!.sourceDepth);
    assert.ok(exposure.lead>edges.length*period);
    if (period===pulse.value) assert.equal(exposure.lead,slider('mixLead').value);
  }
});
