// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {
  verifyLineBidi,
  makeLineParagraph,
  inspectLineParagraph
} from '../../examples/paragraph-panel/verify-line-bidi.mjs';
const vendor = new URL('../../examples/paragraph-panel/vendor/', import.meta.url);
// The pixels the earlier runtime, runtime/canvaskit.wasm before final-line bidi, drew for each case. That runtime left
// the repository after commit 5cc30b24e0b8; these SHA-256 digests were recorded from it, where the current runtime
// drew the same pixels. Ordinary wrapped paragraphs must still render as they did before final-line bidi.
const priorPixels = {
  'Latin words for normal wrapping': '9c5ff570f7f4fb65813a3cb46198cc7774f8d600208d809bd8704ec7d25f7489',
  'مرحبا 123 abc tail': '6cd602086c42fe9bffb545c9bf2738d4a294eec3a6cf41006eaa5fad5ed53117',
  'abc xyz': '2f857cbada2f9b8d4ae9dd99075161a1ae37929d63035f927009f1064d9929cb',
  'Cafe\u0301 words tail': 'c656cb08a744f8389bede79cf4be24e933c181c4b09b8572858f6f19c2f0de7c'
};
test('actual optional native final-line bidi, geometry, reflow and ordinary raster compatibility', async () => {
  const temporaryRoot = fs.realpathSync(os.tmpdir());
  const temporary = fs.mkdtempSync(path.join(temporaryRoot, 'egret-line-bidi-'));
  const manifest = JSON.parse(fs.readFileSync(new URL('manifest.json', vendor), 'utf8'));
  const instances = [];
  async function load(glue, wasm, name) {
    const cjs = path.join(temporary, name + '.cjs');
    fs.copyFileSync(new URL(glue, vendor), cjs);
    const ck = await createRequire(import.meta.url)(cjs)({ locateFile: () => fileURLToPath(new URL(wasm, vendor)) });
    const fonts = ck.TypefaceFontProvider.Make();
    instances.push(fonts);
    for (const font of manifest.fonts.slice(0, 2))
      fonts.registerFont(fs.readFileSync(new URL(font.path, vendor)), font.family);
    return { ck, fonts };
  }
  try {
    const current = await load(manifest.runtime.glue, manifest.runtime.wasm, 'current');
    assert.equal(verifyLineBidi(current.ck, current.fonts).reflows, 90);
    for (const [text, digest] of Object.entries(priorPixels))
      for (const rtl of [false, true]) {
        const paragraph = makeLineParagraph(current.ck, current.fonts, text, 95, rtl);
        try {
          const pixels = inspectLineParagraph(current.ck, paragraph, text).pixels;
          assert.equal(createHash('sha256').update(pixels).digest('hex'), digest, text);
        } finally {
          paragraph.delete();
        }
      }
  } finally {
    for (const fonts of instances) fonts.delete();
    assert.equal(path.dirname(temporary), temporaryRoot);
    assert.ok(path.basename(temporary).startsWith('egret-line-bidi-'));
    fs.rmSync(temporary, { recursive: true });
  }
});
