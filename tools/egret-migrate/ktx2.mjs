// SPDX-License-Identifier: Apache-2.0
// Only an existing standalone RES image opts a game into the Web texture path.
// No encoder or project-supplied transcoder runs during inspection or conversion.
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { inspectKtx2Image2D } from '@egret/engine/web/ktx2';

// The conversion and verification paths must agree even when a project pins an older bundle.
export function supportsLegacyKtx2(version) {
  return ['7.3.2', '7.4.0', '7.5.0', '7.6.0', '7.7.0'].includes(version);
}

const identifier = Buffer.from('ab4b5458203230bb0d0a1a0a', 'hex');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

// Basis Universal v2_50, the same reviewed release as the engine's content pipeline.
// Include the upstream notices in each distribution. The Web verifier stages them as plain text.
const basis = {
  'basis_transcoder.js': '720dd9bd09c7cada6d87f1b7b70cec713df04da88cd641ac3212559353834dc8',
  'basis_transcoder.wasm': 'a0f65d4a30ecb3269d01ead7d0a3477d2b0208146d083625a90623f473f6c139',
  LICENSE: '065fcf48d6af21c0b75e23be5ed5753aee75c892e1c2cf178fa6736305614a5c',
  NOTICE: 'a710c77f53231533f19fbc00e04a7109077f2dec74232b62a96f2ac1a1c04c85'
};

export function basisFiles() {
  const installed = import.meta.url.endsWith('/cli.mjs');
  return Object.entries(basis).map(([name, sha256]) => {
    const key = 'basis/' + (name.includes('.') ? name : name + '.txt');
    const source = installed ? './' + key : '../../third-party/basis-universal-2.50/' + name;
    const bytes = fs.readFileSync(new URL(source, import.meta.url));
    if (digest(bytes) !== sha256) throw new Error('Unexpected Basis Universal 2.50 file: ' + name);
    return { key, bytes, sha256 };
  });
}

// Snapshot serialization can reorder project files. Compare the same path-ordered inventory on both sides.
export function ktx2Record(images, runtime) {
  return {
    version: '2.50',
    images: images.toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
    files: runtime.map(({ key, sha256 }) => ({ path: key, sha256 }))
  };
}

export function inspectLegacyKtx2(bytes, { file, imageFile, nonImageFile, sheetPage }, engineVersion) {
  const path = file.destinationPath;
  if (!/\.ktx2$/i.test(path) && (!imageFile || !bytes.subarray(0, identifier.length).equals(identifier))) return;
  function unsupported(message, suggestedAction) {
    throw Object.assign(new Error(message), {
      code: 'MIGRATE_RES_UNSUPPORTED',
      details: { path, type: 'KTX2', suggestedAction }
    });
  }
  if (/\.ktx2$/i.test(path) && (!imageFile || nonImageFile))
    unsupported(
      'KTX2 requires a dedicated RES image.',
      'Declare the .ktx2 file only as an image and separate other data.'
    );
  if (!path.endsWith('.ktx2'))
    unsupported('KTX2 image bytes require a matching RES path.', 'Use a .ktx2 filename and update the RES image URL.');
  if (sheetPage)
    unsupported(
      'A classic sprite sheet can require CPU pixels.',
      'Keep this sheet page as PNG and update its descriptor.'
    );
  if (!supportsLegacyKtx2(engineVersion))
    unsupported(
      'This engine target has no verified KTX2 bridge.',
      'Use a supported Web bundle with KTX2 support, or keep a PNG for the pinned target.'
    );
  let info;
  try {
    info = inspectKtx2Image2D(bytes);
  } catch (error) {
    unsupported(
      'Invalid 2D KTX2 image: ' + (error.cause?.message ?? error.message),
      'Use one sRGB UASTC 4x4 level with premultiplied alpha, or restore the original PNG.'
    );
  }
  return { path, ...info, sha256: digest(bytes) };
}
