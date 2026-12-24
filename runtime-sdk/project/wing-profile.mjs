// SPDX-License-Identifier: Apache-2.0
// The exporter and the live shared game must negotiate the same renderer lanes.
const flat = ['assets', 'input.touch', 'ui', 'ui.text', 'ui.views', 'images', 'storage', 'audio'];
const world = [
  'skinning', 'residentGeometry', 'streamGeometry', 'instancing', 'composable',
  'composableLighting', 'composableShadows', 'composablePbrMaps', 'composableParticles',
  'composableReflection', 'composablePost', 'composableSamplers', 'composableAdvancedTransparency',
  'composableTiledLights', 'composableSsao', 'composableLargeInstances', 'composableHdrInstances',
  'segmentedGeometry', 'composableIbl', 'composableAdvancedShadows', 'composableUvTransform',
  'composableBillboards', 'composableLinearFog', 'composableSkyCube', 'composableWater',
  'composableThinTransmission'
];

/** The players that tell a game how large their surface is, so that its stage can fill it. */
export const surfacePlayers = ['android', 'ios', 'harmonyos', 'pc'];

/** The players of phones, which vibrate and tell how a phone is held and where it is. */
export const sensePlayers = ['android', 'ios', 'harmonyos'];

export function wingCapabilities(mode) {
  if (mode === '2d') return [...flat];
  if (mode !== '3d') throw TypeError('Expected a 2d or 3d Wing game');
  return [...flat, 'world3d', ...world.map(key => 'world3d.' + key)];
}

export function wingWorldOptions(adaptiveAnisotropy=false) {
  // Wing resolves quality on the actual renderer. Ordinary native worlds
  // retain strict SMP1 semantics unless they opt in explicitly.
  const enabled = {adaptiveAnisotropy};
  for (const lane of world) enabled[lane === 'composable' ? 'composableWorld3D' : lane] = true;
  return enabled;
}
