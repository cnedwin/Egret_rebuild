import test from 'node:test';
import assert from 'node:assert/strict';
import { harbourSiteAt } from '../src/camera.ts';

test('A visible pennant opens its own site after an orbit, never an obscured neighbour', () => {
    const flag = { x: 594, y: 188, visible: true };
    const tap = (x:number, y:number) => harbourSiteAt(flag, 106, 'ring', x, y, () => 'behind');
    assert.equal(tap(594, 188), 'ring');
    assert.equal(tap(647, 205), 'ring');
    assert.equal(tap(648, 188), 'behind');
    flag.x += 116;
    assert.equal(tap(594, 188), 'behind');
    assert.equal(tap(710, 188), 'ring');
    flag.visible = false;
    assert.equal(tap(710, 188), 'behind');
});
