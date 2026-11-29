// SPDX-License-Identifier: Apache-2.0
export const PART_BYTES = 64 * 1024;

// A small resource has one rawfile. Larger resources use independently readable
// rawfiles so compressed HAP entries also support bounded pulls.
export function rawPart(meta, offset) {
  if (meta.bytes <= PART_BYTES) return meta.resource;
  return meta.resource.slice(0, -5) + '-' + Math.floor(offset / PART_BYTES) + '.data';
}
