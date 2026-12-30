// SPDX-License-Identifier: Apache-2.0
// Installed only with the optional DXR companion. The WebGPU host binding
// disappears from globalThis before game code starts.
(() => {
  'use strict';
  const native = globalThis.EgretWebGPUHost;
  const liveRays = Object.freeze({
    probe() {
      try {
        const [adapter, adapterLuid, capacity, usage, frequency] = native.liveProbe();
        return {
          available: true, adapter, adapterLuid, dedicatedMiB: Number(capacity) / 1048576,
          localUsageMiB: usage === '' ? null : Number(usage) / 1048576,
          timestampFrequency: Number(frequency)
        };
      } catch (error) {
        return {available: false, reason: String(error.message ?? error)};
      }
    },
    open(positions, albedo, width, height) {
      native.liveOpen(positions, albedo, width, height);
    },
    frame(params, out) {
      // Dispatch timestamps exclude CPU readback, upload and presentation.
      return {gpuMs: native.liveFrame(params, out)};
    },
    close() {
      native.liveClose();
    }
  });
  Object.defineProperty(globalThis.EgretDesktop, 'liveRays', {value: liveRays, enumerable: true});
})();
