// SPDX-License-Identifier: Apache-2.0
// An original, generated face atlas, so every test can use real pixels without shipping an asset.
import { encodeRgbaToPng } from '../server/atlas-baker.mjs';

export function expressionFixture(projectId = 'demo', slotId = 'face') {
  const pixels = Buffer.alloc(192 * 128 * 4);
  function oval(cx, cy, rx, ry, color) {
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 192; x++) {
        if (((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1) pixels.set([...color, 255], (y * 192 + x) * 4);
      }
  }
  const ink = [38, 35, 55],
    cream = [255, 220, 158],
    blush = [255, 148, 120];
  oval(64, 63, 61, 63, ink);
  oval(64, 65, 56, 56, cream);
  oval(64, 27, 46, 18, ink);
  oval(34, 36, 19, 18, ink);
  oval(29, 79, 12, 6, blush);
  oval(99, 79, 12, 6, blush);
  oval(144, 16, 7, 11, ink);
  oval(146, 12, 2, 3, [255, 255, 255]);
  oval(176, 16, 10, 2, ink);
  oval(160, 48, 11, 2, ink);
  oval(160, 79, 18, 11, ink);
  oval(160, 85, 10, 4, [235, 114, 121]);
  const png = encodeRgbaToPng(192, 128, pixels);
  const atlasText =
    slotId +
    '.png\nsize: 192,128\nface\nbounds:0,0,128,128\nopen\nbounds:128,0,32,32\nclosed\nbounds:160,0,32,32\nrest\nbounds:128,32,64,32\ngrin\nbounds:128,64,64,32\n';
  const eyes = { open: { width: 32, height: 32 }, closed: { width: 32, height: 32 } };
  const attachments = {
    face: { face: { width: 128, height: 128 } },
    left: eyes,
    right: eyes,
    mouth: { rest: { width: 64, height: 32 }, grin: { width: 64, height: 32 } }
  };
  const base = '/games-live/' + encodeURIComponent(projectId) + '/assets/' + slotId;
  const slot = { id: slotId, kind: 'spine2d', url: base + '.bones.json', animated: true };
  const document = {
    format: 'egret.bones/1',
    skeleton: { width: 128, height: 128, fps: 30 },
    bones: [
      { name: 'root' },
      { name: 'head', parent: 'root' },
      { name: 'left', parent: 'head', x: -22 },
      { name: 'right', parent: 'head', x: 22 },
      { name: 'mouth', parent: 'head', y: -23 }
    ],
    slots: [
      { name: 'face', bone: 'head', attachment: 'face' },
      { name: 'left', bone: 'left', attachment: 'open' },
      { name: 'right', bone: 'right', attachment: 'open' },
      { name: 'mouth', bone: 'mouth', attachment: 'rest' }
    ],
    skins: [{ name: 'default', attachments }],
    animations: { idle: { bones: { head: { translatey: [{}, { time: 0.5, value: 3 }, { time: 1 }] } } } },
    expressions: {
      blink: { attachments: { left: 'closed', right: 'closed' } },
      smile: {
        attachments: { left: 'closed', right: 'closed', mouth: 'grin' },
        bones: { left: { rotate: -12 }, right: { rotate: 12 }, mouth: { scaleX: 1.12, y: 2 } }
      }
    },
    _wingBonesMeta: { atlasUrl: base + '.atlas', pageUrls: { [slotId + '.png']: base + '.png' } }
  };
  const path = 'assets/' + slotId;
  return {
    document,
    atlasText,
    png,
    slot,
    files: { [path + '.bones.json']: JSON.stringify(document), [path + '.atlas']: atlasText, [path + '.png']: png }
  };
}
