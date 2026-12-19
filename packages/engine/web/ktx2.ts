// SPDX-License-Identifier: Apache-2.0
// Optional KTX2 entry: Basis Universal transcoders and the decode of 2D pictures, outside the default Engine graph.
export {
  createBasisTranscoder2D,
  createBasisWorkerTranscoder2D,
  decodeKtx2Image2D,
  inspectKtx2Image2D
} from './ktx2/BrowserKtx2.js';
export type {
  BasisModule2D,
  BasisWorkerTranscoderOptions2D,
  BrowserKtx2Options,
  Ktx2TextureOptions2D,
  Ktx2TranscodeRequest2D,
  Ktx2TranscodeResult2D,
  Ktx2TranscodeTarget2D,
  Ktx2Transcoder2D
} from './ktx2/BrowserKtx2.js';
export type { Ktx2Image2D, Ktx2ImageInfo2D, Ktx2ImageOptions2D } from '../rendering/ktx2Image2D.js';
