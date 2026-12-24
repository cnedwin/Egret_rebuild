// SPDX-License-Identifier: Apache-2.0
// `Path2D` for a WeChat or Douyin mini-game. The canvases of these platforms draw paths, but keep none. A path is kept here
// as the player of a native game keeps it, also one that is written in SVG, and drawn where a page would draw it.
// Bundled into the games that use it.
import { Outline, Path2D } from './native-path.mjs';

/** Makes the calls of a path on a pen, those of the paths that it took in through their own matrix. */
function follow(pen, { calls }) {
  for (const [name, ...values] of calls)
    if (name === 'addPath') {
      const [path, matrix] = values;
      pen.save();
      pen.transform(...matrix);
      follow(pen, path);
      pen.restore();
    } else pen[name](...values);
}
/** What a pen has no call for, such as an ellipse, it draws as the short lines that a native game draws. */
const knows = (pen, { calls }) =>
  calls.every(([name, path]) => (name === 'addPath' ? knows(pen, path) : typeof pen[name] === 'function'));
function sketch(pen, path) {
  const outline = new Outline();
  path.trace(outline);
  for (const line of outline.lines) {
    pen.moveTo(line[0], line[1]);
    for (let i = 2; i < line.length; i += 2) pen.lineTo(line[i], line[i + 1]);
    if (line.closed) pen.closePath();
  }
}

/** Has a pen take kept paths where a page's does. It has one path at a time: the one begun on it ends with that. */
export function takePaths(pen) {
  for (const name of ['fill', 'stroke', 'clip', 'isPointInPath', 'isPointInStroke']) {
    if (typeof pen[name] !== 'function') continue;
    const own = pen[name].bind(pen);
    pen[name] = (...values) => {
      const [path, ...rest] = values;
      if (!(path instanceof Path2D)) return own(...values);
      pen.beginPath();
      (knows(pen, path) ? follow : sketch)(pen, path);
      return own(...rest);
    };
  }
}
export { Path2D };
