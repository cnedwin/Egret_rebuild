// SPDX-License-Identifier: Apache-2.0
import { atelierRevision } from './identity.mjs';
import { preparePortrait, buffers } from './prepare.mjs';

self.onmessage = ({ data }) => {
  // A pooled port may already belong to another request by the time a
  // duplicate event arrives. Legacy single-use ports need no identifier.
  const tag = data?.requestId === undefined ? {} : { requestId: data.requestId };
  try {
    if (Object.hasOwn(data, 'atelierRevision') && data.atelierRevision !== atelierRevision)
      throw Error('Incompatible portrait worker revision');
    const { recipe, quality, prepareBody = false, prepareOutfit = false, powerOfTwo = false } = data;
    const job = preparePortrait(recipe, quality, { prepareBody, prepareOutfit, powerOfTwo });
    self.postMessage({ ...tag, job, atelierRevision }, buffers(job));
  } catch (error) {
    self.postMessage({ ...tag, failure: String(error) });
  }
};
