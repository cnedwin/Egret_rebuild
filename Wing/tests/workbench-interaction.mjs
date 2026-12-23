// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';

const now = () => performance.timeOrigin + performance.now();

// A skipped submission under backpressure is not a retained frame. Observe real clock steps.
export async function retainedFrame(frame) {
  const idle = await frame.evaluate(async () => {
    const { loop } = window.__wingController.runtime.rawGame.browser;
    let before = loop.snapshot();
    for (let i = 0; i < 24; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const next = loop.snapshot();
      if (next.frames !== before.frames || next.skipped !== before.skipped) before = next;
      if (next.frames && next.steps >= before.steps + 3) return next.frames;
    }
    return null;
  });
  assert.ok(idle, 'the static layout must tick without submitting unchanged frames');
  return idle;
}

// The target also exists in the unfiltered list. Wait for the search result
// itself before measuring the time to click a stable button.
export async function filterWorkbenchSlot(page, slot, timeout) {
  const start = now();
  await page.getByTestId('asset-search-input').fill(slot, { timeout });
  const remaining = timeout - (now() - start);
  assert.ok(remaining > 0, 'No time left to verify the slot filter');
  const match = await page.waitForFunction(
    id => {
      const buttons = document.querySelectorAll('[data-testid^="btn-gen-"]');
      return (
        document.querySelector('[data-testid="asset-search-input"]')?.value === id &&
        buttons.length === 1 &&
        buttons[0].dataset.testid === 'btn-gen-' + id &&
        buttons[0].checkVisibility({ visibilityProperty: true })
      );
    },
    slot,
    { timeout: remaining }
  );
  await match.dispose();
}

// Capture in the workbench document, before React handles the click. Reporting
// through a binding preserves the input even if the renderer stops responding.
export async function watchWorkbench(t, page, app) {
  let active;
  await page.exposeBinding('__wingInput', ({ frame }, event) => {
    if (frame === page.mainFrame()) active?.(event);
  });
  await page.addInitScript(() => {
    if (window !== window.top) return;
    for (const type of ['pointerdown', 'pointerup', 'click']) {
      window.addEventListener(
        type,
        event => {
          const target = event.target.closest?.('button')?.dataset.testid;
          void window.__wingInput({
            type,
            target,
            trusted: event.isTrusted,
            at: performance.timeOrigin + performance.now()
          });
        },
        true
      );
    }
  });

  async function click(button, { label, testId, endpoint, opens, sameDocument = false, timeout = 30_000 }) {
    const input = [],
      requests = [],
      server = [];
    const start = now();
    const elapsed = (at = now()) => Math.round(at - start);
    const match = req => req.method() === 'POST' && req.url() === app.url + endpoint;
    const posted = req => {
      if (match(req)) requests.push(elapsed());
    };
    const stop = app?.onTiming(e => {
      if (e.endpoint === endpoint) server.push({ ...e, at: elapsed(e.at) });
    });
    // noWaitAfter may acknowledge a same-document gesture before its binding reaches Node.
    const captured = sameDocument ? Promise.withResolvers() : null;
    active = ({ at, ...event }) => {
      input.push({ ...event, at: elapsed(at) });
      if (event.type === 'click') captured?.resolve();
    };
    let acknowledged, answered, browserStart, lag, dialogVisible;
    if (endpoint) page.on('request', posted);
    try {
      // Register the response first. Both deadlines run concurrently. A response
      // timeout alone cannot tell a disabled button from one behind an overlay.
      const reply =
        endpoint &&
        page
          .waitForResponse(r => match(r.request()), { timeout })
          .then(r => {
            answered = elapsed();
            const { startTime } = r.request().timing();
            if (startTime > 0) browserStart = elapsed(startTime);
            return r;
          });
      // A dialog opens in the current document. Its visible control is the
      // acknowledgement we need, not completion of a navigation in the stage.
      const dialog = opens?.waitFor({ state: 'visible', timeout }).then(() => {
        dialogVisible = elapsed();
      });
      const gesture = button.click(opens || sameDocument ? { timeout, noWaitAfter: true } : { timeout }).then(() => {
        acknowledged = elapsed();
      });
      const outcomes = await Promise.allSettled([gesture, reply, dialog]);
      const network = outcomes[1];
      const errors = [];
      for (const outcome of outcomes) {
        if (outcome.status === 'rejected') {
          t.diagnostic(label + ' ' + outcome.reason.message);
          errors.push(outcome.reason);
        }
      }
      if (errors.length > 1) throw new AggregateError(errors, label + ' interaction failed');
      if (errors.length) throw errors[0];
      if (captured) {
        // Use only the rest of this click's budget. Never send a second gesture.
        const remaining = timeout - (now() - start);
        assert.ok(remaining > 0, label + ' click exceeded its deadline');
        const timer = setTimeout(() => captured.reject(Error(label + ' pointer deadline')), remaining);
        try {
          await captured.promise;
        } finally {
          clearTimeout(timer);
        }
      }

      assert.deepEqual(
        input.map(e => e.type),
        ['pointerdown', 'pointerup', 'click'],
        label + ' pointer sequence'
      );
      assert.ok(
        input.every(e => e.trusted && (!testId || e.target === testId)),
        label + ' trusted target'
      );
      if (endpoint) {
        // A restored project can stream a full bundle after the response headers.
        if (endpoint.endsWith('/git/restore')) await network.value.finished();
        // The round trip also drains earlier timing events from this IPC channel.
        lag = await app.serviceLag(timeout - (now() - start));
        assert.equal(requests.length, 1, label + ' issues exactly one POST');
        const phases = endpoint.endsWith('/generate')
          ? ['request', 'generating', 'generated', 'finish']
          : ['request', 'finish'];
        assert.deepEqual(
          server.map(e => e.phase),
          phases,
          label + ' server phases'
        );
        assert.ok(
          server.every(e => e.id === server[0].id),
          label + ' one HTTP request'
        );
        assert.equal(server.at(-1).status, network.value.status());
        assert.equal(network.value.status(), 200);
      }
      return { response: network.value, elapsed };
    } finally {
      active = undefined;
      stop?.();
      if (endpoint) page.off('request', posted);
      const trace = { input, clickAcknowledged: acknowledged ?? 'missing' };
      if (opens) trace.dialogVisible = dialogVisible ?? 'missing';
      if (endpoint)
        Object.assign(trace, {
          browserStart,
          postObserved: requests,
          server,
          responseObserved: answered ?? 'missing',
          lag
        });
      t.diagnostic(label + ' (ms) ' + JSON.stringify(trace));
    }
  }
  return { click };
}
