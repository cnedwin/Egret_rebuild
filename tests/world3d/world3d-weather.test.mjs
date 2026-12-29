// SPDX-License-Identifier: Apache-2.0
// The weather and the time of a scene, through the public entries: what may be set, that a saved scene keeps the
// weather, and that a scene in which nothing asks for either is sent to the device as before.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as w from '@egret/engine/world3d';
import * as webgpu from '@egret/engine/webgpu/world3d';
import { recordingDevice } from '../fixtures/world3d-device-recording.mjs';

const refused = pattern => error => error.code === 'WORLD3D_INPUT_INVALID' && pattern.test(error.message);

test('weather is dry and still until told otherwise, and says what a value may be', () => {
  const still = w.createWeather3D();
  assert.deepEqual([still.wetness, still.snow, still.rain, still.gustiness, still.windStrength], [0, 0, 0, 0, 0]);
  assert.deepEqual([...still.windDirection], [1, 0]);
  const storm = w.createWeather3D({ wetness: 1, rain: 0.8, windStrength: 25, windDirection: [3, -4], gustiness: 0.5 });
  assert.ok(storm instanceof w.Weather3D);
  assert.deepEqual(
    [...storm.windDirection].map(v => Math.round(v * 10) / 10),
    [0.6, -0.8]
  );
  for (const name of ['wetness', 'snow', 'rain', 'gustiness'])
    for (const value of [-0.1, 1.1, NaN, '1']) {
      assert.throws(() => (storm[name] = value), refused(new RegExp('weather ' + name + ' is 0 to 1')));
      assert.throws(() => w.createWeather3D({ [name]: value }), refused(/0 to 1/));
    }
  assert.throws(() => (storm.windStrength = 101), refused(/0 to 100 meters a second, not 101/));
  assert.throws(() => storm.setWindDirection(0, 0), refused(/needs a length/));
  assert.throws(() => storm.setWindDirection(Infinity, 0), refused(/needs a length/));
  // A refused value leaves the old one.
  assert.deepEqual([storm.wetness, storm.windStrength], [1, 25]);
});

test('a saved scene keeps its weather, and a scene without any stays without', async () => {
  const scene = new w.Scene3D(),
    given = { wetness: 0.25, snow: 0.5, rain: 0.75, gustiness: 1, windStrength: 8, windDirection: [0, -1] };
  scene.weather = w.createWeather3D(given);
  const document = JSON.parse(JSON.stringify(w.serializeScene3D(scene))),
    { root } = await w.deserializeScene3D(document);
  assert.ok(root.weather instanceof w.Weather3D);
  for (const [name, value] of Object.entries(given))
    assert.deepEqual(typeof value === 'number' ? root.weather[name] : [...root.weather[name]], value, name);
  assert.equal((await w.deserializeScene3D(w.serializeScene3D(new w.Scene3D()))).root.weather, undefined);
});

test('weather and time change nothing that is sent for a scene in which nothing reads them', async t => {
  const frame = async (weather, time) => {
    const recording = recordingDevice(t),
      renderer = await webgpu.createWebGPURenderer3D({ canvas: recording.canvas, device: recording.device }),
      scene = new w.Scene3D(),
      camera = w.createPerspectiveCamera3D({ fov: 60, aspect: 2, near: 0.1, far: 50 });
    scene.addChild(new w.Mesh3D(w.createBoxGeometry3D(), w.createStandardMaterial3D({})));
    scene.weather = weather;
    scene.time = time;
    camera.setPosition(0, 0, 5);
    renderer.render(scene, camera);
    renderer.render(scene, camera);
    renderer.dispose();
    const { draws, writes, bindGroups, buffers } = recording.take();
    assert.deepEqual(Object.keys(renderer.info.features), []);
    return {
      code: draws.map(draw => draw.pipeline.code),
      writes: writes.map(write => write.data?.byteLength ?? write.size),
      groups: bindGroups.map(group => group.entries.length),
      buffers: buffers.map(buffer => buffer.size)
    };
  };
  assert.deepEqual(
    await frame(w.createWeather3D({ wetness: 1, windStrength: 20 }), 12),
    await frame(undefined, undefined)
  );
});
