// SPDX-License-Identifier: Apache-2.0
// The names of the one-file engine that a native game is not given, each with what keeps it out and what there is
// instead. A game may import any of them: the one that it calls tells it so. A test holds this list and the names that
// the session gives against the engine, so that a new name is given or explained.

const ABSENT = [
  ['createTouchButton createTouchStick', 'they are elements of a page', 'game.touchButton() and game.touchStick() draw theirs on the stage'],
  ['downloadBrowserTextFile pickBrowserTextFile', 'the browser shows the file dialog', 'game.save() and game.load() keep data in the player'],
  ['openBrowserAssetBundle openBrowserBundleCache', 'a native game has its files in its package and downloads none', 'fetch() and game.browser.loadTexture() read them'],
  ['createManifestByteSource createManifestContentLoader createManifestFontContentLoader createManifestTextureProvider',
    'a native game has its files in its package and downloads none', 'fetch() and game.browser.loadTexture() read them'],
  ['createBrowserTextureProvider', 'a native game has its pictures in its package', 'game.browser.loadTexture() reads them, and decodeBrowserImage() takes the bytes of one'],
  ['createCanvasKitFontSetProvider createCanvasKitParagraphProvider createCanvasParagraphProvider chooseParagraphProvider createCanvasTextRasterProvider',
    'a page draws these words', 'game.text(), the labels of createSkinUi() and game.browser.createAtlasLabel() draw words with the fonts of the device'],
  ['createBackgroundLayer mountBackgroundPainter', 'it is a second canvas of a page', 'a Sprite below the others is drawn there'],
  ['createBrowserGame createBrowserFrameLoop', 'the player opens the game and draws its frames', 'wingPlay() gives the game, with game.browser and its loop'],
  ['createSharedWebGL2Host', 'the player draws the frames', 'what is on the stage is drawn'],
  ['createBrowserStatsPanel', 'it is an element of a page', 'game.text() can show what game.browser.getFrameUsage() tells'],
  ['createMouseInput createBitmapButton createBrowserPointerInput', 'they listen to the canvas of a page', 'game.browser.pointer has the touches, for createActionControl() too'],
  ['createBrowserKeyboardInput', 'it listens to a page', 'game.keys and game.browser.keyboard have the keys'],
  ['createBrowserHoverInput', 'a phone tells a game of no wheel and of no pointer that presses nothing', 'createHoverInput() takes what the game itself knows of'],
  ['createBrowserSemantics', 'a page describes a game for a screen reader', 'game.browser.semantics has the tree of the game'],
  ['createBrowserTextEditor createBrowserEditorFontProvider', 'they type with a field of a page', 'createBrowserTextInput() and the inputs of createSkinUi() type with the player'],
  ['createBrowserVideo', 'the browser plays the film', 'createSpriteSheet() with createSequenceController() plays the pictures of a short one'],
  ['createWebAudioBackend', 'the browser plays the sounds', 'createBrowserAudio() and game.sfx play them with the player']
];
const UNSHADED = ['compileShader2D createShader2D createShaderFilter2D createShaderMaterial2D prepareShaders2D CustomFilter',
  'no module of it had this name when it was packed', 'write the name in a module of the game, not put together as it runs'];
const RENDERER = ['the player draws the world itself', 'wingPlay3d() gives the scene and the camera that it draws'];
const ABSENT_3D = [
  ['WebGL2Renderer3D createWebGL2Renderer3D World3DView createWorld3DView createWorld3DApp createWorld3DHost createWorld3DOverlay ' +
    'createWorld3DStats startWorld3DLoop prepareFirstFrame3D yieldPreparationFrame3D pickWorld3DBackend pickWorld3DQuality isSoftwareRendered3D', ...RENDERER],
  ['captureCubeTexture3D Atmosphere3D createAtmosphere3D createPostPass3D postPassFromCustom3D POST_PASS_LIMITS_3D', ...RENDERER],
  ['bakeInBackground3D pictureAlbedo3D', 'they bake between the frames of a page and read pictures through a canvas',
    'startLightProbeBake3D() bakes in steps of its own, though a native game draws the plain light of the sky'],
  ['bakeImpostor3D', 'a native world draws no impostors', 'leave the impostor out of createMassInstances3D(): its coarsest model stands in the distance'],
  ['loadCubeTexture3D loadStreamedTexture3D registerWorld3DAssets GLTF_ASSET_3D SCENE_ASSET_3D TEXTURE_ASSET_3D CUBE_TEXTURE_ASSET_3D',
    'the browser downloads what they name', 'loadTexture3D() and loadGltfFromUrl3D() read the package'],
  ['createCanvasFont3D createScreenMarkers3D createNativeScreenMarkers3D createOverlayScreenMarkers3D', 'a page draws these words', 'the text and the sprites of the game are drawn over the world'],
  ['FlyControls3D createFlyControls3D', 'they take the mouse of a page', 'createOrbitControls3D() and createFollowControls3D() are there'],
  ['AudioListener3D PositionalAudio3D createAudioListener3D createPositionalAudio3D', 'the browser places these sounds', 'the pan and the volume of game.sfx place them']
];

export function refusal(name, why, instead) {
  return Object.assign(new Error(`${name} is not in a native game: ${why}. Instead, ${instead}.`), {name:'NotSupportedError'});
}

/**
 * A function for each name that a game of this mode is not given. Calling it, or making one with `new`, says why.
 * `hasShaders` tells whether the game was packed with what makes custom 2D shaders.
 */
export function absentNames(mode, hasShaders = true) {
  const told = {};
  for (const [names, why, instead] of [...ABSENT, ...mode === '3d' ? ABSENT_3D : [], ...hasShaders ? [] : [UNSHADED]])
    for (const name of names.split(' '))
      told[name] = Object.defineProperty(function () { throw refusal(name, why, instead); }, 'name', {value:name});
  return told;
}
