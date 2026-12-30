// SPDX-License-Identifier: Apache-2.0
// A bundled navigation script needs a message port and a way to yield
// between slices. It has no page, file access or desktop bridge.
(() => {
  'use strict';
  const listeners = new Set(), tasks = [];
  const send = globalThis.postMessage, schedule = globalThis.setImmediate;
  globalThis.self = globalThis;
  globalThis.onmessage = null;
  globalThis.postMessage = (data, options = []) =>
    send(data, Array.isArray(options) ? options : options.transfer ?? []);
  globalThis.addEventListener = (type, listener) => {
    if (type === 'message') listeners.add(listener);
  };
  globalThis.removeEventListener = (type, listener) => {
    if (type === 'message') listeners.delete(listener);
  };
  globalThis.setImmediate = (callback, ...args) => {
    tasks.push(() => callback(...args));
    schedule();
  };
  return function dispatch(...args) {
    if (!args.length) return tasks.shift()();
    const event = {type: 'message', target: self, data: args[0]};
    self.onmessage?.(event);
    for (const listener of [...listeners]) if (listeners.has(listener)) listener.call(self, event);
  };
})();
