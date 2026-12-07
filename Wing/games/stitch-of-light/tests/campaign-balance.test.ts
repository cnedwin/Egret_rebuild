import test from 'node:test';
import assert from 'node:assert/strict';
import { content } from '../src/data.ts';
import { playCampaign } from './fixture.ts';

test('三侠各演四出，熟练与休闲两策比较九关胜率和用时星', t => {
  const skilled = playCampaign('skilled'), casual = playCampaign('casual');
  for (const result of [skilled, casual]) {
    t.diagnostic('balance ' + JSON.stringify(result));
    assert.ok(result.checkpointLoads >= result.wins && result.retries > 0 && result.lossLoads === result.losses);
  }
  assert.ok(skilled.completions >= 9 && skilled.winRate >= .70 && skilled.winRate <= .95);
  assert.ok(casual.winRate >= .45 && casual.winRate <= .80);
  assert.ok(skilled.winRate >= casual.winRate + .15);
  assert.ok(content.levels.some(level => !level.arena && skilled.stages[level.id].losses > 0));
  for (const level of content.levels) {
    assert.ok(skilled.stages[level.id].damageMet > 0, level.id);
    assert.ok(casual.stages[level.id].wins + casual.stages[level.id].losses > 0, level.id);
  }
  assert.ok(skilled.timeRate >= .40 && skilled.timeRate <= .90);
  assert.ok(skilled.medianMinutes >= 3 && skilled.medianMinutes <= 8);
  assert.ok(skilled.medianStars >= 16 && skilled.medianStars <= 24);
  assert.ok(skilled.medianWicks >= 2 && skilled.medianWicks <= 3);
});
