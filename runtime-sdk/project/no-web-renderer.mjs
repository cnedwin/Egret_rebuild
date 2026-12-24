// SPDX-License-Identifier: Apache-2.0
// Stands in a native package for the renderers of a page. See `web-renderers.mjs`.
function absent() {
  throw new Error('A native package has no renderer for a page: the player opens the game and draws it');
}
export {absent as createSharedWebGL2Host, absent as createSharedWebGPUHost};
