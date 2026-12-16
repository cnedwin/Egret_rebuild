// SPDX-License-Identifier: Apache-2.0
// Drawing the supersampled human is CPU work. Keep it outside the input event loop.
import { drawCharacter } from '../server/motionforge/lib/procedural.mjs';
import { humanPalette } from '../server/retro-human-palette.mjs';

self.onmessage = ({ data: prompt }) => {
  const { source, manifest } = drawCharacter(humanPalette(prompt));
  const bones = 1 + manifest.parts.reduce((n, part) => n + 1 + Number(!!part.mesh_joint), 0);
  self.postMessage({ source, bones }, [source.data.buffer]);
};
