// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { waterPreset3D, createWater3D, isBuiltinWaterMaterial3D } from '@egret/engine/world3d';

test('water presets create separate options and never change legacy water', () => {
  for (const name of ['creek', 'river', 'lake', 'coast', 'ocean']) {
    const options = waterPreset3D(name);
    assert.notEqual(options, waterPreset3D(name));
    const surface = createWater3D(options);
    assert.equal(surface.geometry.getAttribute('position').count, (options.segmentsX + 1) * (options.segmentsZ + 1));
    assert.equal(Number.isFinite(surface.heightAt(1, -1)), true);
    surface.dispose();
  }
  assert.throws(() => waterPreset3D('sea'), { code: 'WORLD3D_INPUT_INVALID' });
  const still = createWater3D({ segments: 1, reflectionSize: 0 });
  assert.ok(isBuiltinWaterMaterial3D(still.material));
  assert.throws(() => still.turnWind([0, 1], 1), { code: 'WORLD3D_INPUT_INVALID' });
  still.dispose();
});

test('wind takes the short arc from 359 to zero without turning the swell or jumping when interrupted', () => {
  const angle = -Math.PI / 180;
  const options = { ...waterPreset3D('ocean'), windDirection: [Math.cos(angle), Math.sin(angle)] };
  const moving = createWater3D(options),
    control = createWater3D(options);
  const u = moving.material.shader.uniforms;
  const heading = () => Math.atan2(u[13], u[9]);
  const exact = a => assert.ok(Math.abs(heading() - a) < 2e-7);
  const before = [...u];
  moving.turnWind([1, 0], 2);
  exact(angle);
  moving.update(1);
  exact(angle / 2);
  moving.update(1);
  exact(0);
  moving.turnWind([0, 1], 4);
  moving.time = 4;
  exact(Math.PI / 4);
  moving.turnWind([-1, 0], 2);
  exact(Math.PI / 4);
  for (let step = 0; step <= 120; step++) {
    control.time = moving.time = 4 + step / 60;
    assert.equal(moving.heightAt(4.3, -20.2), control.heightAt(4.3, -20.2));
  }
  assert.ok(Math.abs(Math.abs(heading()) - Math.PI) < 1e-6);
  for (let i = 1; i < 16; i++) if (i !== 9 && i !== 13) assert.equal(u[i], before[i]);
  for (const d of [
    [0, 0],
    [Infinity, 1],
    [0, NaN]
  ]) {
    assert.throws(() => moving.turnWind(d, 1), { code: 'WORLD3D_INPUT_INVALID' });
  }
  assert.throws(() => moving.turnWind([1, 1], -1), { code: 'WORLD3D_INPUT_INVALID' });
  moving.turnWind([0, -1], 0);
  exact(-Math.PI / 2);
  moving.dispose();
  control.dispose();
});

test('wind transitions keep their clock after long sessions even at 240 Hz', () => {
  for (const origin of [86400, 262144]) {
    for (const hz of [60, 120, 240]) {
      const w = createWater3D({ ...waterPreset3D('ocean'), segmentsX: 8, segmentsZ: 8 });
      w.time = origin;
      w.turnWind([0, 1], 2);
      const u = w.material.shader.uniforms;
      for (let step = 0; step < hz; step++) w.update(1 / hz);
      assert.ok(Math.abs(Math.atan2(u[13], u[9]) - Math.PI / 4) < 1e-6, origin + ' at ' + hz);
      for (let step = 0; step < hz; step++) w.update(1 / hz);
      assert.ok(Math.abs(u[13] - 1) < 1e-6);
      u[0] = 25;
      w.update(0.125);
      assert.equal(w.time, 25.125);
      w.dispose();
    }
  }
});
