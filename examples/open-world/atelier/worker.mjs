// SPDX-License-Identifier: Apache-2.0
import { atelierRevision } from './identity.mjs';
import { preparePortrait, buffers } from './prepare.mjs';

self.onmessage = ({ data }) => {
  try {
    if (Object.hasOwn(data, 'atelierRevision') && data.atelierRevision !== atelierRevision)
      throw Error('Incompatible portrait worker revision');
    const { recipe, quality, prepareBody = false, prepareOutfit = false, powerOfTwo = false } = data;
    const job = preparePortrait(recipe, quality, { prepareBody, prepareOutfit, powerOfTwo });
    self.postMessage({ job, atelierRevision }, buffers(job));
  } catch (error) {
    self.postMessage({ failure: String(error) });
  }
};
