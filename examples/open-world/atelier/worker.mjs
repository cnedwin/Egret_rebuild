// SPDX-License-Identifier: Apache-2.0
import { preparePortrait, buffers } from './prepare.mjs';
self.onmessage = ({ data: { recipe, quality } }) => {
  try {
    const job = preparePortrait(recipe, quality);
    self.postMessage({ job }, buffers(job));
  } catch (error) {
    self.postMessage({ failure: String(error) });
  }
};
