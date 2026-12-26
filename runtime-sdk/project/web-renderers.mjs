// SPDX-License-Identifier: Apache-2.0
// What draws a game in a browser is no part of a native package: the player draws there, and there is no canvas. The one
// place of the engine that opens these renderers is `createBrowserGame`, which loads them with `import()` when it runs,
// and a bundler that writes one file puts them into it all the same. The packers of the native players give it this
// module in their place. A page that is made for the game loop of a player, as `play` has it, never comes there.
// The reader and the printers of custom 2D shaders, and what they say of a mistake, are loaded in the same way, for a
// source that has no translation. A project whose `shadersTranslated` is true has none: Wing translated each when it
// wrote the project.
import {fileURLToPath} from 'node:url';

const RENDERERS = /^\.\.\/web(?:gl2|gpu)\.js$/;
const OPENER = /[\\/]packages[\\/]engine[\\/]dist[\\/]web[\\/]game[\\/]BrowserGame\.js$/;
const TRANSLATOR = /[\\/](?:shaderCompiler|shaderMsl2D|shaderDiagnosticText2D)\.js$/;
const SHADERS = /[\\/]packages[\\/]engine[\\/]dist[\\/]web[\\/]shader2d[\\/]shader2D\.js$/;

/** Install before each native packer's workspace resolver. */
export function omitWebRenderers(builder, project) {
  // Use the engine's own display implementation without linking the browser readback and sampler.
  // The player's host still determines snapshot availability and whether a cache falls back to live draws.
  builder.onResolve({filter: /^@egret\/engine\/display$/}, ({kind}) => builder.resolve('#egret-display', {kind}));
  const path = fileURLToPath(new URL('./no-web-renderer.mjs', import.meta.url));
  builder.onResolve({filter: RENDERERS}, ({kind, importer}) => kind === 'dynamic-import' && OPENER.test(importer) ? {path} : undefined);
  if (project?.shadersTranslated !== true) return;
  builder.onResolve({filter: TRANSLATOR}, ({kind, importer}) =>
    kind === 'dynamic-import' && SHADERS.test(importer) ? {path:'none', namespace:'egret-shader-translator'} : undefined);
  builder.onLoad({filter: /./, namespace:'egret-shader-translator'}, () => ({
    contents:"throw Error('This game carries only the shaders translated when it was built')"
  }));
}
