// SPDX-License-Identifier: Apache-2.0
/**
 * Text and shapes are drawn by two readers: the stage pass of this module and, inside filters, masks and render
 * targets, the classic renderer. The classic modules mark a changed node with one flag, which the first reader would
 * clear for both. The flag is turned into a count that each reader compares with the one it last drew.
 */
export function versionOf(node) {
  if (node.dirtyRender) {
    node.$egret7Version = (node.$egret7Version | 0) + 1;
    node.dirtyRender = false;
  }
  return node.$egret7Version | 0;
}

let generation = 0;

/** Sets the flag again for the classic renderer when the node changed since that renderer last drew it. */
export function markForClassic(node) {
  const version = versionOf(node);
  if (node.$egret7Classic !== version || node.$egret7Generation !== generation) {
    node.$egret7Classic = version;
    node.$egret7Generation = generation;
    if (node.$texture && node.$egret7Lost !== generation) node.$texture = null;
    node.$egret7Lost = generation;
    node.dirtyRender = true;
  }
}

/** The classic renderer lost every texture it had. */
export function forgetClassic() {
  generation++;
}
