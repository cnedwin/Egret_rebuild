// SPDX-License-Identifier: Apache-2.0
// Native playback is restricted to the package. Render the engine presets and
// declarative table cues with Wing's own SDK, never by importing game code.
export async function prepareEffects(tables) {
  const { SFX_PRESETS, isSfxRecipe, synthesizeSfx, encodeWav } = await import('../vendor/egret2d/egret2d.mjs');
  const rate = 22050;
  const path = 'wing-effects.wav';
  const clips = [],
    ranges = [],
    seen = new Set();
  let length = 0;
  function add(recipe) {
    const key = JSON.stringify(recipe);
    if (seen.has(key)) return;
    const samples = synthesizeSfx(recipe, rate);
    // Match RSDK's limits for PCM16 cue banks. Refuse incomplete banks.
    if (ranges.length >= 2048 || (length + samples.length) * 2 + 44 > 16 * 1024 * 1024)
      throw RangeError('原生音效表超出 2048 条或 16 MiB，请将长音频放入资源槽。');
    seen.add(key);
    clips.push(samples);
    ranges.push({ path, first: length, count: samples.length });
    length += samples.length;
  }
  function visit(value) {
    if (!value || typeof value !== 'object') return;
    if (isSfxRecipe(value)) {
      add(value);
      return;
    }
    // A leading tone followed by a table's optional tail is one cue.
    if (
      isSfxRecipe(value.recipe) &&
      !Array.isArray(value.recipe) &&
      Array.isArray(value.tail) &&
      value.tail.length > 0 &&
      value.tail.length < 32 &&
      isSfxRecipe([value.recipe, ...value.tail])
    )
      add([value.recipe, ...value.tail]);
    for (const item of Object.values(value)) visit(item);
  }
  for (const recipe of Object.values(SFX_PRESETS)) add(recipe);
  visit(tables);
  const bank = new Float32Array(length);
  for (const [index, clip] of clips.entries()) bank.set(clip, ranges[index].first);
  return { path, ranges, bytes: Buffer.from(encodeWav([bank], rate)) };
}
