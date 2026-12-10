// SPDX-License-Identifier: Apache-2.0
// Real captures and both public Hosts with test-owned ports. No native GPU or pixel claim.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EgretError, Sprite } from '@egret/engine';
import { usingGpu, readyUpload, until as gpuUntil } from '../fixtures/shared-frame-upload-gpu.mjs';
import { hosted, until as glUntil } from './shared-frame-upload-gl-fixture.mjs';

const color = { reason: 'color', width: 3000, height: 2400, depth: 1, requestedBytes: 86400000, limitBytes: 67108864 };
test('details are a locked snapshot of known scalar fields, independent of cause and cleanup', () => {
  let reads = 0;
  const cause = new Error('original');
  Object.defineProperty(cause, 'details', {
    get() {
      reads++;
      throw new Error('foreign');
    }
  });
  const cleanup = new Error('secondary');
  const input = {
    ...color,
    hint: 'Reduce pixelRatio.',
    get secret() {
      reads++;
      return cause;
    }
  };
  const error = new EgretError('WEBGPU_FRAME_BUDGET', { cause, cleanupErrors: [cleanup], details: input });
  input.width = 1;
  assert.deepEqual(error.details, { ...color, hint: 'Reduce pixelRatio.' });
  assert.ok(Object.isFrozen(error.details));
  assert.throws(() => {
    error.details.width = 1;
  }, TypeError);
  assert.throws(() => {
    error.details = input;
  }, TypeError);
  assert.equal(error.cause, cause);
  assert.equal(error.cleanupErrors[0], cleanup);
  assert.ok(Object.isFrozen(error.cleanupErrors));
  const plain = new EgretError(error.code, { cause });
  assert.equal(plain.message, error.message);
  assert.equal(Object.hasOwn(plain, 'details'), false);
  for (const details of [
    { ...color, hint: cause },
    { ...color, hint: 'ok', width: Infinity },
    { ...color, hint: 'ok', reason: 'foreign' },
    { ...color, hint: 'ok', requestedBytes: -1 },
    {
      ...color,
      get hint() {
        reads++;
        return 'foreign';
      }
    },
    new Proxy(
      {},
      {
        getOwnPropertyDescriptor() {
          throw cause;
        }
      }
    )
  ])
    assert.equal(new EgretError('TEST', { details }).details, undefined);
  assert.equal(reads, 0);
});

function run(backend, options, body) {
  if (backend === 'WEBGPU')
    return usingGpu(
      ({ a, f, h }) =>
        body({
          h,
          sprite: a.engine.stage.getChildAt(0),
          capture: (width, height) => a.capture({ width, height }),
          calls: () => f.calls.length,
          ready: t => readyUpload(f, t),
          idle: () => gpuUntil(f, () => h.getStatus().pendingFrames === 0)
        }),
      { options }
    );
  return hosted(
    f =>
      body({
        h: f.host,
        sprite: f.sprite,
        capture: f.frame,
        calls: () => f.ports.events.length,
        ready: t => t.ready,
        idle: () => glUntil(() => f.host.getStatus().pendingFrames === 0)
      }),
    { options }
  );
}

function refused(p, frame, code, expected, action, methods = ['stageSharedFrame', 'renderSharedFrame']) {
  const snapshot = () => [p.calls(), p.h.getStatus(), p.h.getSharedStatus()];
  const before = snapshot();
  for (const method of methods) {
    assert.throws(
      () => p.h[method](frame),
      error => {
        assert.ok(error instanceof EgretError);
        assert.equal(error.code, code);
        assert.equal(error.cause.reason, code.endsWith('BACKPRESSURE') ? 'backpressure' : 'budget');
        assert.ok(error.details, code + ' lacks details');
        const { hint, ...fields } = error.details;
        assert.deepEqual(fields, expected);
        assert.match(hint, action);
        assert.ok(Object.isFrozen(error.details));
        return true;
      }
    );
    assert.deepEqual(snapshot(), before, 'refusal leaves the Host and native ports alone');
  }
}

for (const backend of ['WEBGL2', 'WEBGPU']) {
  test(backend + ' empty nested groups contribute no coverage unless they add alpha', () =>
    run(backend, { enableEffects: true, enableReadback: false }, async p => {
      p.sprite.graphics.clear();
      p.sprite.graphics.beginFill(0xff0000).drawRect(2976, 2376, 16, 16).endFill();
      const child = new Sprite();
      p.sprite.addChild(child);
      p.sprite.renderEffect = child.renderEffect = { blurRadius: 1 };
      try {
        const held = p.h.stageSharedFrame(p.capture(3000, 2400));
        try {
          await p.ready(held);
          assert.equal(p.h.getSharedStatus().pendingColorBytes, 3000 * 2400 * 4 + 8 * (20 * 20 + 1));
        } finally {
          held.dispose();
          await p.idle();
        }
        const colorMatrix = Array(20).fill(0);
        colorMatrix[19] = 120;
        child.renderEffect = { colorMatrix };
        refused(
          p,
          p.capture(3000, 2400),
          backend + '_FRAME_BUDGET',
          { ...color, depth: 2, requestedBytes: 144000000 },
          /pixelRatio/
        );
      } finally {
        child.dispose();
      }
    })
  );

  test(backend + ' charges a full-surface effect at backing size before allocation', () =>
    run(backend, { pixelRatio: 2, enableEffects: true, enableReadback: false }, async p => {
      p.sprite.graphics.clear();
      p.sprite.graphics.beginFill(0xff0000).drawRect(0, 0, 1500, 1200).endFill();
      p.sprite.renderEffect = { blurRadius: 1 };
      refused(p, p.capture(1500, 1200), backend + '_FRAME_BUDGET', color, /pixelRatio/);
    })
  );

  test(backend + ' does not promote details on a foreign upload failure', () =>
    run(backend, {}, async p => {
      let reads = 0;
      const cause = Object.assign(new Error('outside'), { reason: 'budget' });
      Object.defineProperty(cause, 'details', {
        get() {
          reads++;
          return color;
        }
      });
      const options = {
        get signal() {
          throw cause;
        }
      };
      assert.throws(
        () => p.h.stageSharedFrame(p.capture(8, 8), options),
        error => {
          assert.equal(error.code, backend + '_UPLOAD_OPTIONS_INVALID');
          assert.equal(error.cause, cause);
          assert.equal(error.details, undefined);
          return true;
        }
      );
      assert.equal(reads, 0);
    })
  );

  test(backend + ' reports the logical upload before batching', () =>
    run(backend, { maxUploadBytes: 1024 }, async p => {
      for (let i = 0; i < 2; i++) p.sprite.graphics.beginFill(0xff0000).drawRect(0, 0, 8, 8).endFill();
      refused(
        p,
        p.capture(8, 8),
        backend + '_FRAME_BUDGET',
        {
          reason: 'upload',
          width: 8,
          height: 8,
          depth: 0,
          requestedBytes: 1320,
          limitBytes: 1024
        },
        /maxUploadBytes/
      );
    })
  );

  test(backend + ' reports the reserved readback layout including row padding', () =>
    run(backend, { enableReadback: true, maxReadbackBytes: 4096 }, async p => {
      refused(
        p,
        p.capture(65, 10),
        backend + '_FRAME_BUDGET',
        {
          reason: 'readback',
          width: 65,
          height: 10,
          depth: 0,
          requestedBytes: backend === 'WEBGL2' ? 5200 : 7720,
          limitBytes: 4096
        },
        /readback/i,
        ['stageSharedFrame']
      );
    })
  );

  for (const count of [true, false])
    test(backend + ' held upload limits ' + (count ? 'frames' : 'bytes'), () =>
      run(backend, { maxPendingFrames: count ? 1 : 2, maxPendingUploadBytes: 800 }, async p => {
        const frame = p.capture(8, 8);
        const held = p.h.stageSharedFrame(frame);
        try {
          await p.ready(held);
          assert.equal(p.h.getStatus().pendingUploadBytes, 440);
          refused(
            p,
            frame,
            backend + '_BACKPRESSURE',
            {
              width: 8,
              height: 8,
              depth: 0,
              ...(count
                ? { reason: 'pending-frames', requestedFrames: 2, limitFrames: 1 }
                : { reason: 'pending-upload', requestedBytes: 880, limitBytes: 800 })
            },
            /submit|dispose/i
          );
        } finally {
          held.dispose();
          await p.idle();
        }
        const retry = p.h.stageSharedFrame(frame);
        await p.ready(retry);
        retry.dispose();
        await p.idle();
      })
    );
}
