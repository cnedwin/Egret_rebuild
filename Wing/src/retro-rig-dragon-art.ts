// SPDX-License-Identifier: Apache-2.0
import { dragonParts } from './retro-rig-dragon';

export type DragonDirection = { palette: string[]; tempo: number; stroke: number };

// Grade the original local illustration by material and value. Only a locally
// formatted RGB integer can enter the SVG, never text from a model.
export function directDragon({ palette, tempo, stroke }: DragonDirection) {
  if (
    !Array.isArray(palette) ||
    palette.length !== 6 ||
    !palette.every(p => /^#[0-9a-f]{6}$/i.test(p)) ||
    !(tempo >= 0.8 && tempo <= 1.25 && stroke >= 0.75 && stroke <= 1.12)
  )
    throw Error('火龙配色或动作参数无效。');
  const rgb = (color: string) => [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const ramp = palette.map(rgb);
  const { parts, clips, ...stage } = dragonParts();
  const grade = (hex: string) => {
    const [r, g, b] = rgb(hex);
    const value = Math.min(4, Math.max(0, (0.36 * r + 0.53 * g + 0.11 * b - 32) / 51));
    const band = Math.min(3, Math.floor(value));
    const mix = value - band;
    // Crown and iris carry the accent. Leave the hottest highlights almost white.
    const light = Math.max(0, (value - 3.5) * 1.4);
    const accent = r > 226 && g > 149 && b < 148 ? 0.72 : 0;
    return (
      '#' +
      ramp[band]
        .map((low, i) => {
          const shade = low + (ramp[band + 1][i] - low) * mix;
          const tone = shade + (ramp[5][i] - shade) * accent;
          return Math.round(tone + (255 - tone) * light)
            .toString(16)
            .padStart(2, '0');
        })
        .join('')
    );
  };
  for (const part of parts) part.svg = part.svg.replace(/#[a-f\d]{6}\b/gi, grade);
  for (const clip of clips) {
    clip.duration /= tempo;
    for (const { pose } of clip.keys as { pose: Record<string, { rotate?: number }> }[])
      for (const name of ['wing', 'wing_far']) if (pose[name]?.rotate) pose[name].rotate! *= stroke;
  }
  return { ...stage, parts, clips };
}
