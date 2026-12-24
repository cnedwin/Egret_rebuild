// SPDX-License-Identifier: Apache-2.0
// What draws a game in a browser is no part of a native package: the player draws there, and there is no canvas. The one
// place of the engine that opens these renderers is `createBrowserGame`, which loads them with `import()` when it runs,
// and a bundler that writes one file puts them into it all the same. The packers of the native players give it this
// module in their place. A page that is made for the game loop of a player, as `play` has it, never comes there.
import {fileURLToPath} from 'node:url';

const RENDERERS = /^\.\.\/web(?:gl2|gpu)\.js$/;
const OPENER = /[\\/]packages[\\/]engine[\\/]dist[\\/]web[\\/]game[\\/]BrowserGame\.js$/;

/** For the `setup` of an esbuild plugin. An entry that a game imports by its name stays what it is. */
export function omitWebRenderers(builder) {
  const path = fileURLToPath(new URL('./no-web-renderer.mjs', import.meta.url));
  builder.onResolve({filter: RENDERERS}, ({kind, importer}) => kind === 'dynamic-import' && OPENER.test(importer) ? {path} : undefined);
}
