// SPDX-License-Identifier: Apache-2.0
// The 32 effect groups a frame may have, on both public Hosts with test-owned GL and GPU ports: the parameters each
// group is drawn with, and what the frame is charged. No pixel claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EgretError, Sprite } from '@egret/engine';
import { passes } from '../fixtures/gpu-shared-rendering.mjs';
import { usingGpu, until as gpuUntil } from '../fixtures/shared-frame-upload-gpu.mjs';
import { hosted } from './shared-frame-upload-gl-fixture.mjs';

const GROUPS = 32,
  UNIFORM_BYTES = 576,
  options = { enableEffects: true, enableReadback: false };
const order = Array.from({ length: GROUPS }, (_, i) => i);
/** The red offset of a group's colour matrix, which is the number of the group here. */
const redOffset = bytes => Math.round(new Float32Array(bytes.slice().buffer)[140] * 255);

const backends = {
  WEBGL2: body =>
    hosted(
      f =>
        body({
          ...f,
          capture: () => f.frame(64, 8),
          idle: () => f.host.whenIdle(),
          drawn() {
            const read = [];
            let bound;
            for (const [name, ...args] of f.ports.events)
              if (name === 'bindBufferRange') bound = args;
              else if (name === 'drawArrays' && bound?.[4] === UNIFORM_BYTES) {
                read.push(redOffset(bound[2].bytes.subarray(bound[3], bound[3] + UNIFORM_BYTES)));
                bound = undefined;
              }
            return read;
          }
        }),
      { options }
    ),
  WEBGPU: body =>
    usingGpu(
      ({ a, f, h }) =>
        body({
          scope: a.scope,
          engine: a.engine,
          host: h,
          capture: () => a.capture({ width: 64, height: 8 }),
          idle: () => gpuUntil(f, () => h.getStatus().pendingFrames === 0),
          drawn() {
            const held = new Map();
            for (const [name, buffer, offset, bytes] of f.calls)
              if (name === 'writeBuffer') held.set(buffer, [...(held.get(buffer) ?? []), { offset, bytes }]);
            const read = ({ buffer, offset = 0 }) => {
              const from = held.get(buffer).findLast(w => w.offset <= offset && w.offset + w.bytes.length > offset);
              return redOffset(from.bytes.subarray(offset - from.offset, offset - from.offset + UNIFORM_BYTES));
            };
            return passes(f.calls)
              .flatMap(pass => pass.draws)
              .map(draw => draw.binding.descriptor.entries.find(entry => entry.binding === 0).resource)
              .filter(resource => resource.size === UNIFORM_BYTES)
              .map(read);
          }
        }),
      { options }
    )
};

for (const [backend, run] of Object.entries(backends))
  test(backend + ' draws 32 effect groups in a frame, each with its own parameters, on the targets of one', () =>
    run(async p => {
      const icons = order.map(i => {
        const icon = p.scope.use(new Sprite());
        icon.x = 2 * i;
        icon.graphics.beginFill(0x808080).drawRect(0, 0, 1, 1).endFill();
        return p.engine.stage.addChild(icon);
      });
      const color = () => p.host.getSharedStatus().pendingColorBytes,
        upload = () => p.host.getStatus().pendingUploadBytes;
      p.host.renderSharedFrame(p.capture());
      const plain = [color(), upload()];
      await p.idle();
      icons.forEach((icon, i) => {
        icon.renderEffect = { colorMatrix: [1, 0, 0, 0, i, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0] };
      });
      const frame = p.capture();
      p.host.renderSharedFrame(frame);
      // The two targets hold one icon and a pixel round it, which is three across and, at the top edge, two down.
      assert.deepEqual([color(), upload()], [plain[0] + 2 * 4 * 3 * 2, plain[1] + GROUPS * UNIFORM_BYTES]);
      await p.idle();
      assert.deepEqual(p.drawn(), order);
      assert.deepEqual([color(), upload()], [0, 0]);

      const last = p.scope.use(new Sprite());
      last.renderEffect = { blurRadius: 1 };
      p.engine.stage.addChild(last);
      assert.throws(p.capture, error => error instanceof EgretError && error.code === 'FRAME_EFFECT_BUDGET');
      last.renderEffect = undefined;
      p.host.renderSharedFrame(p.capture());
      await p.idle();
      assert.deepEqual(p.drawn(), [...order, ...order]);
    })
  );
