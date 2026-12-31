// SPDX-License-Identifier: Apache-2.0
// Compile the same exhaustive format table and byte-only consumers as a game written for Engine 7.6.
import {
  BLOCK_BYTES_3D, COMPRESSED_BLOCK_BYTES_3D, createBasisTranscoder3D, isCompressedPixels3D, parseKtx23D, parseKtx2Cube3D,
  parseKtx2Desktop3D, parseKtx2DesktopCube3D,
  type BasisModule3D, type BlockFormat3D, type CompressedFormat3D, type CompressedPixels3D,
  type Ktx2Result3D, type Ktx2CubeResult3D, type TexturePixels3D
} from '@egret/engine/world3d';

const supported: Record<CompressedFormat3D, boolean> = {
  bc1: true, bc3: true, bc7: true, 'etc2-rgb8': true, 'etc2-rgba8': true, 'astc-4x4': true
};
const table: typeof COMPRESSED_BLOCK_BYTES_3D = {
  bc1: 8, bc3: 16, bc7: 16, 'etc2-rgb8': 8, 'etc2-rgba8': 16, 'astc-4x4': 16
};
const bytes = (key: CompressedFormat3D): number => table[key];
const desktopBytes = (key: BlockFormat3D): number => BLOCK_BYTES_3D[key];
const optional = (key: keyof typeof COMPRESSED_BLOCK_BYTES_3D): number | undefined => table[key];
void [bytes, desktopBytes, optional];
type Pixels = TexturePixels3D | CompressedPixels3D;
const pixels = (result: Ktx2Result3D): Pixels => result.source;
const faces = (result: Ktx2CubeResult3D): readonly Pixels[] => result.faces;
declare const file: Uint8Array, basis: BasisModule3D;
const transcode = createBasisTranscoder3D(basis, (format: CompressedFormat3D) => supported[format]);
export const legacy = await parseKtx23D(file, {transcode});
const data = pixels(legacy);
if (isCompressedPixels3D(data)) supported[data.format];
export const legacyCube = await parseKtx2Cube3D(file);
faces(legacyCube);
export const desktop = await parseKtx2Desktop3D(file);
export const cube = await parseKtx2DesktopCube3D(file);
if ('format' in desktop.source) {
  const format: BlockFormat3D = desktop.source.format;
  if (format === 'bc5' || format === 'bc6h') void format;
}
// @ts-expect-error Half-float and desktop block data require a wider consumer.
pixels(desktop);
// @ts-expect-error Half-float and desktop block faces require a wider consumer.
faces(cube);
