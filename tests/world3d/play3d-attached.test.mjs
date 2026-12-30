// SPDX-License-Identifier: Apache-2.0
// Built public entry: the attached companion rejects ambiguous ownership before opening a page.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as webgl2 from '@egret/engine/webgl2/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';

test('Attached Play3D is shared by both explicit World3D browser backends', () => {
  assert.equal(typeof webgl2.play3dAttached, 'function');
  assert.equal(webgl2.play3dAttached, webgpu.play3dAttached);
});

test('Attached Play3D refuses invalid factories and setup before touching a page', async () => {
  const { play3dAttached } = webgl2;
  for (const options of [
    null,
    {},
    { width: 128, height: 96, world: 2 },
    { width: 128, height: 96, world() {}, setup: 2 }
  ])
    await assert.rejects(play3dAttached(options), { code: 'PLAY_OPTIONS_INVALID' });
});

test('Attached Play3D owns its input', async () => {
  await assert.rejects(
    webgl2.play3dAttached({ width: 128, height: 96, world() {}, passThroughTo: {} }),
    error => error.code === 'PLAY_OPTIONS_INVALID' && /takes no passThroughTo/.test(error.message)
  );
});

test('Attached Play3D takes no orientation: the picture under it is not turned', async () => {
  for (const orientation of ['landscape', 'portrait', 'any'])
    await assert.rejects(
      webgl2.play3dAttached({ width: 128, height: 96, world() {}, orientation }),
      error => error.code === 'PLAY_OPTIONS_INVALID' && /play3dAttached takes no orientation/.test(error.message)
    );
});

test('Attached Play3D validates the Play timing callback before touching a page', async () => {
  await assert.rejects(
    webgl2.play3dAttached({ width: 128, height: 96, world() {}, onFrameTiming: 7 }),
    error => error.code === 'PLAY_OPTIONS_INVALID' && /onFrameTiming/.test(error.message)
  );
});

test('Both Attached Play3D entries reject an unknown WebGL2 page or sampling policy before touching a page', async () => {
  for (const entry of [webgl2, webgpu]) {
    await assert.rejects(
      entry.play3dAttached({ width: 128, height: 96, world() {}, webgl2PageBatching: 'bogus' }),
      error => error.code === 'PLAY_OPTIONS_INVALID' && /webgl2PageBatching/.test(error.message)
    );
    await assert.rejects(
      entry.play3dAttached({ width: 128, height: 96, world() {}, webgl2Sampling: 'bogus' }),
      error => error.code === 'PLAY_OPTIONS_INVALID' && /webgl2Sampling/.test(error.message)
    );
  }
});

// Its world is drawn as the game steps, so a limit of the game is one of the world too.
test('Attached Play3D takes the frameRate of Play and refuses what is none before touching a page', async () => {
  const start = frameRate => webgl2.play3dAttached({ width: 128, height: 96, world() {}, frameRate });
  await assert.rejects(start(5), error => error.code === 'PLAY_OPTIONS_INVALID' && /frameRate/.test(error.message));
  await assert.rejects(start(30), error => /needs a page$/.test(error.message));
});
