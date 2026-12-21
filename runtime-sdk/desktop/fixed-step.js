// SPDX-License-Identifier: Apache-2.0
// A fixed-step run of the desktop host runs this script before the scene, and
// so does the browser page that replays such a run (compare-page.mjs). Date
// follows the fixed-step clock from a fixed epoch and Math.random() is one
// seeded generator, so both sides repeat the same run.
(() => {
  const epoch = Date.UTC(2026, 0, 1);
  const now = () => epoch + Math.floor(globalThis.performance.now());
  const SystemDate = Date;
  function FixedDate(...values) {
    if (!new.target) return new SystemDate(now()).toString();
    return Reflect.construct(SystemDate, values.length ? values : [now()], new.target);
  }
  FixedDate.prototype = SystemDate.prototype;
  FixedDate.now = now;
  FixedDate.parse = SystemDate.parse;
  FixedDate.UTC = SystemDate.UTC;
  globalThis.Date = FixedDate;
  // sfc32 from fixed seed words.
  let a = 0x9e3779b9, b = 0x243f6a88, c = 0xb7e15162, d = 1;
  Math.random = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
})();
