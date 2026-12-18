// SPDX-License-Identifier: Apache-2.0
// The `inputMaxNodes` option of play: what is not a budget is refused before a page is touched, and a budget passes the
// check. play gives a budget to the browser game it makes, as that game's own `inputMaxNodes`; what the game's inputs
// do with it is checked in tests/web/browser-game.test.mjs (BG20). That play forwards it needs a page with browser
// pointer input, which Node does not have, so it is not checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { play } from '@egret/engine/play';

const refusal = async run => {
  try {
    await run();
  } catch (cause) {
    return cause;
  }
  return undefined;
};

test('PM01 an inputMaxNodes that is not a whole number from 1 to 65,536 is refused before a page is touched', async () => {
  for (const inputMaxNodes of [0, 65537, 1.5, -1, Number.NaN, '8', null]) {
    const error = await refusal(() => play({ width: 480, height: 270, inputMaxNodes }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID', String(inputMaxNodes));
    assert.match(error.cause?.message ?? '', /^inputMaxNodes /, String(inputMaxNodes));
  }
  // A budget passes the check: what refuses these is the missing page.
  for (const inputMaxNodes of [undefined, 1, 4096, 65536]) {
    const error = await refusal(() => play({ width: 480, height: 270, inputMaxNodes }));
    assert.equal(error?.code, 'PLAY_OPTIONS_INVALID', String(inputMaxNodes));
    assert.equal(error.cause?.message, 'play needs a page', String(inputMaxNodes));
  }
});
