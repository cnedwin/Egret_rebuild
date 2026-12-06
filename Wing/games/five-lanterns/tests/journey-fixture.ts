import assert from 'node:assert/strict';
import {castCard} from '../src/rules.ts';
import {state} from '../src/state.ts';

import { rewardAt, stageCount } from '../src/data.ts';

export const offers = Array.from({length:stageCount()-1}, (_,i)=>rewardAt(i)!.cards);

// Arrange an ordinary card without introducing extras into the committed deck.
function drawForFinish(): number {
  let index = state.player.hand.indexOf('spark');
  if (index < 0) {
    const stack = [state.player.draw, state.player.discard].find(p => p.includes('spark'))!;
    const [spark] = stack.splice(stack.indexOf('spark'), 1);
    state.player.hand.push(spark);
    state.player.tempHand.push(false);
    index = state.player.hand.length - 1;
  }
  state.player.energy[0] = 3;
  state.foe.hp = 1;
  return index;
}

export function winHere(): void {
  assert.ok(castCard(drawForFinish()));
}
