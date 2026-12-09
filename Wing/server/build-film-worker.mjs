// SPDX-License-Identifier: Apache-2.0
/**
 * The worker thread a build's film develops its pictures in (`PictureDeveloper` in `build-film.mjs`), so that decoding
 * a picture, judging it and making its thumbnail leave the server's thread free. Each message is a picture's bytes and
 * what to judge it against; the answer is what `developPicture` makes of it, or why it could not.
 */
import { parentPort } from 'node:worker_threads';
import { developPicture } from './build-film.mjs';

parentPort.on('message', ({ id, bytes, options }) => {
  let answer;
  try {
    answer = { id, result: developPicture(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength), options) };
  } catch (error) {
    answer = { id, error: String(error?.message || error) };
  }
  parentPort.postMessage(answer);
});
