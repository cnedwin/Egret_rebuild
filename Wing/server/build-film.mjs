// SPDX-License-Identifier: Apache-2.0
/**
 * What the creator sees of a build while it runs and after it: the pictures taken of the game as it is made, and a
 * clip of the game playing itself after each step. Together they are the build's film.
 *
 * A build runs for hours. The creator saw lines of text, and a playtest's pictures after each step, every 12 to 25
 * minutes. Meanwhile the agent took pictures of its own checks in its copy's `.wing/scratch/` (one build left more than
 * a hundred) and Wing's playtests left theirs in `.wing/studio/playtest/`; the copy, and the pictures with it, went
 * when the build ended. The film takes each new picture as it is written (`watchCopy`): once its size has stopped
 * changing, a picture too small, nearly blank or nearly the same as one just taken is passed over, and every other is
 * kept, a full copy and a thumbnail, with when it came, the step under way and what the agent last said it was doing.
 * After each step Wing records a few seconds of the game playing itself (`playtest.mjs`); the clips in order are the
 * build's growth replay.
 *
 * A film is kept in Wing's home while its build runs, and moves into the game's `.wing/film/<build>/` when the build
 * ends (`BuildFilms.settle`), so that it outlives the copy and stays with the game. A game keeps its last
 * `FILM_LIMITS.keep` films, and Wing's home those of the last builds that made no game. `.wing/film/` is Wing's own
 * (`wing-folder.mjs`) and none of it ships: an export names the files it takes, the hub's snapshots leave it out, a
 * fork of the game leaves it out, and a template takes only the pictures of `.wing/shots/` it names.
 *
 * A picture is decoded, judged and made small in a worker thread of the build's (`PictureDeveloper`), so that the
 * server goes on answering while a playtest's pictures come in. Nothing of the film may fail or hold up the build:
 * a file another program holds open is left for a later look, and a recording that does not come is passed over.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { decodePngToRgba } from './atlas-baker.mjs';
import { encodeRgbaToJpeg } from './jpeg-encoder.mjs';
import { fitRgba } from './studio-pictures.mjs';

/** The folder of a game's `.wing/` that holds the films of its builds, one folder each. */
export const FILM_FOLDER = 'film';

/** How much a film keeps, and how many films are kept. */
export const FILM_LIMITS = Object.freeze({
  // Pictures a film keeps; past it, those taken closest together are let go.
  pictures: 200,
  // Bytes of a film's pictures, full copies and thumbnails together.
  bytes: 64 * 1024 * 1024,
  // A picture file larger than this is passed over.
  pictureBytes: 12 * 1024 * 1024,
  // A clip larger than this is not kept, nor one that would take a film's clips past `clipsBytes`.
  clipBytes: 6 * 1024 * 1024,
  clipsBytes: 48 * 1024 * 1024,
  // The films a game keeps, the latest, and those of builds that made no game kept in Wing's home.
  keep: 5,
  homeless: 6,
  // A picture whose shorter side is under this many pixels is an icon or a piece of one, not a look at the game.
  minSide: 160
});

/** How long a step's clip of the game playing itself lasts, in seconds. */
export const CLIP_SECONDS = 8;

/** How wide a thumbnail is at most, on its longer side. */
export const THUMB_SIDE = 320;

/** Where in a copy the pictures are written: the agent's scratch work, and Wing's playtests. */
export const WATCHED_FOLDERS = ['.wing/scratch', '.wing/studio/playtest'];

/** What of a copy a creator playing it would see changed: its code, its art and sound, its tables and tuning. */
const DRAFT_FOLDERS = ['src', 'assets'];
const DRAFT_FILES = ['tables.json', 'tuning.json', 'layout.json', 'game.mjs'];

const PICTURE_FILE = /\.(?:png|jpe?g|webp)$/i;
const INDEX_FILE = 'index.json';
const SAFE_ID = /^[\w-]{8,64}$/;

/**
 * Two pictures are nearly the same when their hashes differ in this many of their 64 bits or fewer and their grey
 * levels, on a 16 × 16 grid, differ by less than `SIMILAR_GREY` on average (of 255). The hash alone was not enough: a
 * market game's screens, a panel opened over the same street, differed in one or two bits and by 6 to 11 grey levels,
 * while a game whose ball had moved a little differed by under 2.
 */
const SIMILAR_BITS = 6;
const SIMILAR_GREY = 2.5;
/** How many of the pictures taken last a new one is compared with. */
const COMPARED = 3;
/** A picture whose grey levels vary less than this (their standard deviation, of 255) is nearly blank. */
const BLANK_SPREAD = 4;
/**
 * A JPEG or WebP, which Wing does not decode, this few bytes a pixel is taken to be nearly blank: a browser's JPEG of a
 * screen of one colour is about 0.005 bytes a pixel, and of a game's screen at its usual quality 0.1 to 0.4.
 */
const BLANK_BYTES_PER_PIXEL = 0.02;
/** A PNG larger than this, and opaque, is kept as a JPEG of the same size. */
const KEEP_PNG_BYTES = 600 * 1024;
/** The colour a thumbnail of a transparent picture is laid on: the workbench's night. */
const THUMB_BACKGROUND = [16, 24, 32];
/** How long a film that could not be removed is left before it is tried again. */
const STUCK_MS = 10 * 60 * 1000;

/**
 * A picture's kind, width and height read from its first bytes: a PNG's header, a JPEG's frame, a WebP's first chunk.
 * Null when it is none of them.
 */
export function pictureHeader(bytes) {
  if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47 && bytes.toString('ascii', 12, 16) === 'IHDR') {
    return { kind: 'png', width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at++;
        continue;
      }
      const marker = bytes[at + 1];
      // A run of fill bytes, and the markers that have no length.
      if (marker === 0xff) {
        at++;
        continue;
      }
      if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
        at += 2;
        continue;
      }
      // Any start of frame holds the size; 0xC4, 0xC8 and 0xCC are other segments.
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { kind: 'jpeg', height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
      }
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return null;
  }
  if (bytes.length >= 30 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
    const chunk = bytes.toString('ascii', 12, 16);
    if (chunk === 'VP8 ') {
      return { kind: 'webp', width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
    }
    if (chunk === 'VP8L') {
      const bits = bytes.readUInt32LE(21);
      return { kind: 'webp', width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
    }
    if (chunk === 'VP8X') {
      return { kind: 'webp', width: bytes.readUIntLE(24, 3) + 1, height: bytes.readUIntLE(27, 3) + 1 };
    }
  }
  return null;
}

/** The grey level of each cell of a `columns` × `rows` grid over the picture, laid on black, and how opaque it is. */
function greyGrid({ width, height, rgba }, columns, rows) {
  const grey = new Float64Array(columns * rows);
  let alpha = 0;
  let samples = 0;
  for (let row = 0; row < rows; row++) {
    const top = Math.floor((row * height) / rows);
    const bottom = Math.max(top + 1, Math.floor(((row + 1) * height) / rows));
    const stepY = Math.max(1, Math.floor((bottom - top) / 6));
    for (let column = 0; column < columns; column++) {
      const left = Math.floor((column * width) / columns);
      const right = Math.max(left + 1, Math.floor(((column + 1) * width) / columns));
      const stepX = Math.max(1, Math.floor((right - left) / 6));
      let sum = 0;
      let count = 0;
      for (let y = top; y < bottom; y += stepY) {
        for (let x = left; x < right; x += stepX) {
          const at = (y * width + x) * 4;
          const a = rgba[at + 3] / 255;
          sum += (0.299 * rgba[at] + 0.587 * rgba[at + 1] + 0.114 * rgba[at + 2]) * a;
          alpha += a;
          count++;
          samples++;
        }
      }
      grey[row * columns + column] = count ? sum / count : 0;
    }
  }
  return { grey, cover: samples ? alpha / samples : 0 };
}

/**
 * What a picture looks like, small: its difference hash, 64 bits of whether each cell of a 9 × 8 grid of grey levels
 * is darker than the next on its row, written as 16 hexadecimal digits; its grey levels on a 16 × 16 grid, a byte each,
 * in base64 (`grid`); how much they vary (`spread`, their standard deviation over a 32 × 32 grid, of 255); and how much
 * of it is opaque (`cover`, 0 to 1).
 */
export function pictureLook(picture) {
  const hashGrid = greyGrid(picture, 9, 8).grey;
  let hash = 0n;
  for (let row = 0; row < 8; row++) {
    for (let column = 0; column < 8; column++) {
      hash = (hash << 1n) | (hashGrid[row * 9 + column] < hashGrid[row * 9 + column + 1] ? 1n : 0n);
    }
  }
  const grid = Buffer.from(greyGrid(picture, 16, 16).grey.map(value => Math.round(value))).toString('base64');
  const { grey, cover } = greyGrid(picture, 32, 32);
  const mean = grey.reduce((sum, value) => sum + value, 0) / grey.length;
  const spread = Math.sqrt(grey.reduce((sum, value) => sum + (value - mean) ** 2, 0) / grey.length);
  return { hash: hash.toString(16).padStart(16, '0'), grid, spread, cover };
}

/** How far apart two looks are in grey, on average over their 16 × 16 grids (of 255). */
export function greyDistance(a, b) {
  const one = Buffer.from(a, 'base64');
  const two = Buffer.from(b, 'base64');
  if (!one.length || one.length !== two.length) return Infinity;
  let sum = 0;
  for (let at = 0; at < one.length; at++) sum += Math.abs(one[at] - two[at]);
  return sum / one.length;
}

/** Whether two looks are nearly the same picture: close in their hashes and in their grey levels. */
export function nearlySame(a, b) {
  if (!a?.hash || !b?.hash || hashDistance(a.hash, b.hash) > SIMILAR_BITS) return false;
  return a.grid && b.grid ? greyDistance(a.grid, b.grid) < SIMILAR_GREY : hashDistance(a.hash, b.hash) <= 1;
}

/** In how many of their 64 bits two difference hashes differ. */
export function hashDistance(a, b) {
  let bits = BigInt('0x' + a) ^ BigInt('0x' + b);
  let count = 0;
  while (bits) {
    bits &= bits - 1n;
    count++;
  }
  return count;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(value, null, 1));
  fs.renameSync(temporary, file);
}

function sizeOf(file) {
  try {
    return fs.statSync(file).size;
  } catch {
    return 0;
  }
}

/**
 * Removes `target`, a file or a folder, and tells whether it is gone. A file another program holds open (an image
 * viewer, an indexer, another Wing) cannot be removed on Windows: it is left, for a later look to remove.
 */
function remove(target, { retries = 0 } = {}) {
  try {
    fs.rmSync(target, { recursive: true, force: true, maxRetries: retries, retryDelay: 200 });
    return true;
  } catch {
    return false;
  }
}

/**
 * The bytes of `file`, at most `most` of them: null when the file is larger, which is then not read. Its size is read
 * from the file opened, so that a file that grew since it was listed is not read whole either.
 */
function readAtMost(file, most) {
  const handle = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(handle).size;
    if (size > most) return null;
    const bytes = Buffer.alloc(size);
    let read = 0;
    while (read < size) {
      const count = fs.readSync(handle, bytes, read, size - read, read);
      if (!count) break;
      read += count;
    }
    return bytes.subarray(0, read);
  } finally {
    fs.closeSync(handle);
  }
}

/** A line of what the agent was doing, as a caption: one line, at most 160 characters. */
function captionOf(text) {
  return String(text ?? '')
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 160);
}

/** What Wing's playtest pictures show, by the start of their file names (`playtest.mjs`). */
const PLAYTEST_LABELS = [
  [/^1-opening/, '开场'],
  [/^2-playing/, '操作中'],
  [/^3-later/, '几秒后'],
  [/^4-autoplay/, '自动试玩'],
  [/^5-scene/, '自动试玩的一个画面'],
  [/^6-screen/, '一个界面'],
  [/^7-language/, '换一种语言'],
  [/^8-motion-focus/, '角色动作局部'],
  [/^8-motion/, '连续四个瞬间'],
  [/^9-phone/, '手机上']
];

/**
 * What a film keeps of the picture `bytes`, of the kind and size its header gives (`kind`, `width`, `height`), worked
 * out from its pixels: whether it is nearly blank, or nearly one of `recent`, the looks of the pictures taken last; its
 * look; its thumbnail, a JPEG at most `THUMB_SIDE` on its longer side; and, when `keepAsJpeg` and it is opaque, the full
 * picture as a JPEG of the same size. A JPEG or WebP, which Wing does not decode, is judged by its bytes a pixel alone.
 * Returns `{ skipped }` and why, or `{ look, full, thumb }`, each null when there is nothing of it: the picture is
 * then kept as it was taken. It touches no file, and runs in a film's worker (`PictureDeveloper`) or, failing that, on
 * the server's thread, with the same result.
 */
export function developPicture(bytes, { kind, width, height, recent = [], keepAsJpeg = false }) {
  let pixels = null;
  if (kind === 'png') {
    try {
      pixels = decodePngToRgba(bytes);
    } catch {}
  }
  if (!pixels) {
    // A JPEG or WebP is not decoded here: one this small for its size holds next to nothing.
    return bytes.length / (width * height) < BLANK_BYTES_PER_PIXEL
      ? { skipped: 'blank' }
      : { look: null, full: null, thumb: null };
  }
  const look = pictureLook(pixels);
  if (look.cover < 0.04 || look.spread < BLANK_SPREAD) return { skipped: 'blank' };
  if (recent.some(entry => nearlySame(entry, look))) return { skipped: 'similar' };
  // A large opaque PNG is kept as a JPEG of the same size: a playtest's picture of a 960 × 540 game is about a megabyte
  // as a PNG and a seventh of that as a JPEG.
  const full = keepAsJpeg && look.cover > 0.995 ? encodeRgbaToJpeg(pixels.width, pixels.height, pixels.rgba, 90) : null;
  const small = fitRgba(pixels, THUMB_SIDE);
  const thumb = encodeRgbaToJpeg(small.width, small.height, small.rgba, 74, THUMB_BACKGROUND);
  return { look, full, thumb };
}

/** The script of a film's worker thread. */
export const DEVELOPER_SCRIPT = new URL('./build-film-worker.mjs', import.meta.url);

/**
 * Develops a build's pictures (`developPicture`) in a worker thread of its own. On the server's thread a 960 × 540
 * picture held it 100 to 170 ms and a 1080 × 1920 one 350 to 570 ms, and a playtest leaves ten or so at once: the
 * workbench and the stage stopped answering meanwhile. The worker starts with the first picture, holds the process
 * open only while it develops one, and ends with `close()`, when the build ends. When it cannot start or fails, the
 * picture it had and every one after are developed on the server's thread, as before, with the same result.
 * `script` is the worker's script, `DEVELOPER_SCRIPT`; `worker: false` develops every picture on the server's thread.
 */
export class PictureDeveloper {
  constructor({ script = DEVELOPER_SCRIPT, worker = true } = {}) {
    this.script = script;
    this.useWorker = worker;
    this.worker = null;
    this.pending = new Map();
    this.serial = 0;
    this.closed = false;
  }

  /** What `developPicture` makes of the picture `bytes` with `options`, in the worker while it works. */
  develop(bytes, options) {
    const worker = this.start();
    if (!worker) return Promise.resolve().then(() => developPicture(bytes, options));
    const id = ++this.serial;
    // A copy of its own is handed over whole, as the bytes read may share their memory with others.
    const copy = new Uint8Array(bytes);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { bytes, options, resolve, reject });
      if (this.pending.size === 1) worker.ref();
      try {
        worker.postMessage({ id, bytes: copy, options }, [copy.buffer]);
      } catch {
        this.fail(worker);
      }
    });
  }

  /** The worker, started at the first picture; null once it has failed or the build ended. */
  start() {
    if (!this.useWorker || this.closed) return null;
    if (this.worker) return this.worker;
    let worker;
    try {
      worker = new Worker(this.script);
    } catch {
      this.useWorker = false;
      return null;
    }
    // An idle worker keeps no process alive.
    worker.unref();
    worker.on('message', ({ id, result, error } = {}) => {
      const job = this.pending.get(id);
      if (!job) return;
      this.pending.delete(id);
      if (!this.pending.size) worker.unref();
      if (error) job.reject(new Error(error));
      else job.resolve(result);
    });
    worker.on('error', () => this.fail(worker));
    worker.on('messageerror', () => this.fail(worker));
    worker.on('exit', () => this.fail(worker));
    this.worker = worker;
    return worker;
  }

  /** The worker failed or ended: what it was developing is developed here, and so is every picture after. */
  fail(worker) {
    if (worker !== this.worker) return;
    this.worker = null;
    this.useWorker = false;
    this.terminate(worker);
    this.developHere();
  }

  /** Develops on the server's thread the pictures the worker had not answered. */
  developHere() {
    const jobs = [...this.pending.values()];
    this.pending.clear();
    for (const job of jobs) {
      try {
        job.resolve(developPicture(job.bytes, job.options));
      } catch (error) {
        job.reject(error);
      }
    }
  }

  terminate(worker) {
    try {
      worker?.terminate().catch(() => {});
    } catch {}
  }

  /** Ends the worker; a picture it had not answered, and any after, is developed on the server's thread. */
  close() {
    this.closed = true;
    const worker = this.worker;
    this.worker = null;
    this.terminate(worker);
    this.developHere();
  }
}

/**
 * The film of one build, in its folder `dir`: the pictures taken (`take`), the clips recorded (`clip`) and the index of
 * both, `index.json`. `build` names the build, its kind, title and project. `develop(bytes, options)` works out what
 * the film keeps of a picture, as `developPicture` does; by default on the server's thread.
 */
export class BuildFilm {
  constructor(
    dir,
    {
      build = null,
      limits = {},
      now = () => Date.now(),
      develop = (bytes, options) => developPicture(bytes, options)
    } = {}
  ) {
    this.dir = dir;
    this.limits = { ...FILM_LIMITS, ...limits };
    this.now = now;
    this.develop = develop;
    // The picture being taken: one at a time, each in the order it was handed.
    this.taking = Promise.resolve();
    const saved = readJson(path.join(dir, INDEX_FILE));
    this.index = {
      version: 1,
      build: {},
      // The title of each step the film saw, by its number.
      titles: {},
      pictures: [],
      clips: [],
      firstAt: null,
      serial: 0,
      skipped: {},
      ...(saved && typeof saved === 'object' ? saved : {})
    };
    // An index written by hand or cut short still reads as a film.
    for (const list of ['pictures', 'clips']) {
      if (!Array.isArray(this.index[list])) this.index[list] = [];
    }
    for (const table of ['build', 'titles', 'skipped']) {
      const value = this.index[table];
      if (!value || typeof value !== 'object' || Array.isArray(value)) this.index[table] = {};
    }
    if (build) this.index.build = { ...this.index.build, ...build };
  }

  get pictures() {
    return this.index.pictures;
  }

  get clips() {
    return this.index.clips;
  }

  save() {
    writeJson(path.join(this.dir, INDEX_FILE), this.index);
  }

  /** Bytes the pictures of the film take. */
  pictureBytes() {
    return this.index.pictures.reduce((sum, entry) => sum + (entry.bytes || 0), 0);
  }

  skip(reason) {
    this.index.skipped[reason] = (this.index.skipped[reason] || 0) + 1;
    return { skipped: reason };
  }

  /**
   * Takes the picture `bytes` (read from a file of the copy) into the film, with when it came (`at`), the step under way
   * (`step`, 0 for a build without steps), what the agent was doing (`caption`) and where it came from (`source`, the
   * agent's scratch work or Wing's playtest). Resolves with `{ taken }`, the entry kept, or `{ skipped }` and why: too
   * large a file, not a picture, too small (`tiny`), nearly blank, the same bytes as one taken, or nearly the same look
   * as one of the last taken (`similar`). Pictures are taken one at a time, in the order they were handed.
   */
  take(bytes, details = {}) {
    const at = details.at === undefined ? this.now() : details.at;
    const turn = this.taking.then(() => this.takeNow(bytes, { ...details, at }));
    this.taking = turn.then(
      () => {},
      () => {}
    );
    return turn;
  }

  async takeNow(bytes, { at, step = 0, title = '', caption = '', source = 'agent', name = '' }) {
    if (step > 0 && title && this.index.titles[step] !== captionOf(title).slice(0, 80)) {
      this.index.titles = { ...this.index.titles, [step]: captionOf(title).slice(0, 80) };
    }
    if (!bytes?.length || bytes.length > this.limits.pictureBytes) return this.skip('large');
    const header = pictureHeader(bytes);
    if (!header || !header.width || !header.height) return this.skip('unknown');
    if (Math.min(header.width, header.height) < this.limits.minSide) return this.skip('tiny');
    const digest = crypto.createHash('sha256').update(bytes).digest('hex').slice(0, 20);
    if (this.index.pictures.some(entry => entry.digest === digest)) return this.skip('same');
    const recent = this.index.pictures
      .filter(entry => entry.hash)
      .slice(-COMPARED)
      .map(({ hash, grid }) => ({ hash, grid }));
    const developed = await this.develop(bytes, {
      kind: header.kind,
      width: header.width,
      height: header.height,
      recent,
      keepAsJpeg: bytes.length > KEEP_PNG_BYTES
    });
    if (developed.skipped) return this.skip(developed.skipped);
    const { look } = developed;
    const n = ++this.index.serial;
    const stem = String(n).padStart(4, '0');
    fs.mkdirSync(path.join(this.dir, 'p'), { recursive: true });
    fs.mkdirSync(path.join(this.dir, 't'), { recursive: true });
    // The full picture as it was taken, or the JPEG of the same size it was made into.
    let full;
    let fullBytes;
    if (developed.full) {
      full = `p/${stem}.jpg`;
      fs.writeFileSync(path.join(this.dir, full), developed.full);
      fullBytes = developed.full.length;
    } else {
      full = `p/${stem}.${header.kind === 'jpeg' ? 'jpg' : header.kind}`;
      fs.writeFileSync(path.join(this.dir, full), bytes);
      fullBytes = bytes.length;
    }
    // A thumbnail of a picture Wing cannot decode is the picture itself, which the workbench draws small.
    let thumb = full;
    let thumbBytes = 0;
    if (developed.thumb) {
      thumb = `t/${stem}.jpg`;
      fs.writeFileSync(path.join(this.dir, thumb), developed.thumb);
      thumbBytes = developed.thumb.length;
    }
    const label = source === 'playtest' ? PLAYTEST_LABELS.find(([pattern]) => pattern.test(name))?.[1] : '';
    const entry = {
      n,
      at,
      step: Number.isInteger(step) && step > 0 ? step : 0,
      caption: captionOf(label ? `Wing 试玩：${label}` : caption),
      source,
      full,
      thumb,
      width: header.width,
      height: header.height,
      bytes: fullBytes + thumbBytes,
      digest,
      ...(look ? { hash: look.hash, grid: look.grid } : {})
    };
    this.index.pictures.push(entry);
    this.index.firstAt ??= at;
    this.thin();
    this.save();
    return { taken: entry };
  }

  /**
   * Keeps the film within its bounds: while it holds more pictures or bytes than it may, the picture taken closest
   * after the one before it goes, but the first of each step and the last, so that the film still spans the build.
   */
  thin() {
    const pictures = this.index.pictures;
    let bytes = this.pictureBytes();
    while (pictures.length > 2 && (pictures.length > this.limits.pictures || bytes > this.limits.bytes)) {
      let drop = -1;
      let gap = Infinity;
      for (let index = 1; index < pictures.length - 1; index++) {
        if (pictures[index].step !== pictures[index - 1].step) continue;
        const since = pictures[index].at - pictures[index - 1].at;
        if (since < gap) {
          gap = since;
          drop = index;
        }
      }
      if (drop < 0) drop = 1;
      const [gone] = pictures.splice(drop, 1);
      bytes -= gone.bytes || 0;
      for (const name of new Set([gone.full, gone.thumb])) remove(path.join(this.dir, name));
      this.index.skipped.thinned = (this.index.skipped.thinned || 0) + 1;
    }
  }

  /** Whether a clip of `step` is kept already. */
  hasClip(step) {
    return this.index.clips.some(entry => entry.step === step);
  }

  /**
   * Keeps the clip recorded of `step` (`file`, a WebM, and its `poster`, a JPEG, both in the film's folder) with its
   * title, what the step added (`said`), how many minutes the step took, how long the clip plays (`seconds`) and where
   * in it the game begins (`start`, seconds). Refused (and its files removed) when the step has a clip already, when the
   * clip is larger than `clipBytes`, or when it would take the film's clips past `clipsBytes`.
   */
  clip({
    step = 0,
    file,
    poster,
    title = '',
    said = '',
    minutes = 0,
    seconds = CLIP_SECONDS,
    start = 0,
    width,
    height
  }) {
    const discard = reason => {
      for (const one of [file, poster]) if (one) remove(one);
      return this.skip(reason);
    };
    const bytes = sizeOf(file);
    if (!bytes) return discard('clip-missing');
    if (this.hasClip(step)) return discard('clip-recorded');
    if (bytes > this.limits.clipBytes) return discard('clip-large');
    const all = this.index.clips.reduce((sum, entry) => sum + (entry.bytes || 0), 0);
    if (all + bytes > this.limits.clipsBytes) return discard('clip-full');
    const relative = one => path.relative(this.dir, one).split(path.sep).join('/');
    const entry = {
      step,
      at: this.now(),
      title: captionOf(title).slice(0, 80),
      said: captionOf(said),
      minutes: Math.max(0, Math.round(minutes)),
      seconds: Math.max(1, Math.round(seconds * 10) / 10),
      start: Math.max(0, Math.round(start * 100) / 100),
      file: relative(file),
      poster: poster && sizeOf(poster) ? relative(poster) : '',
      bytes: bytes + sizeOf(poster),
      ...(width && height ? { width, height } : {})
    };
    this.index.clips = [...this.index.clips, entry].sort((a, b) => a.step - b.step);
    this.save();
    return { taken: entry };
  }

  /**
   * What the workbench is told of the film with its build: how many pictures, the latest `recent` of them, every clip,
   * when the first picture came and how long the clips play together.
   */
  summary(recent = 12) {
    const pictures = this.index.pictures;
    const strip = ({ digest: _digest, hash: _hash, grid: _grid, bytes: _bytes, ...entry }) => entry;
    return {
      count: pictures.length,
      firstAt: this.index.firstAt,
      recent: pictures.slice(-recent).map(strip),
      clips: this.index.clips.map(({ bytes: _bytes, ...entry }) => entry),
      seconds: Math.round(this.index.clips.reduce((sum, entry) => sum + (entry.seconds || 0), 0))
    };
  }

  /** Everything the film holds, as the workbench shows it whole: the build, every picture and every clip. */
  whole() {
    const strip = ({ digest: _digest, hash: _hash, grid: _grid, bytes: _bytes, ...entry }) => entry;
    return {
      build: this.index.build,
      titles: this.index.titles,
      firstAt: this.index.firstAt,
      pictures: this.index.pictures.map(strip),
      clips: this.index.clips.map(({ bytes: _bytes, ...entry }) => entry)
    };
  }
}

/** Every file under `root`, by its path from `base` with forward slashes, with its size and time; at most `most`. */
function listFiles(base, root, accept, most = 4000) {
  const found = [];
  const walk = (folder, depth) => {
    if (found.length >= most || depth > 6) return;
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found.length >= most) return;
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') walk(full, depth + 1);
      } else if (entry.isFile() && accept(entry.name)) {
        try {
          const stat = fs.statSync(full);
          found.push({
            file: full,
            rel: path.relative(base, full).split(path.sep).join('/'),
            size: stat.size,
            mtimeMs: stat.mtimeMs
          });
        } catch {}
      }
    }
  };
  walk(root, 0);
  return found;
}

/**
 * Watches the copy of a game an agent works in, `dir`, for its film and for the creator playing it:
 *
 * - every new picture in its `.wing/scratch/` and `.wing/studio/playtest/`, once its size and time have not changed for
 *   `settleMs`, is handed to `take(bytes, { name, rel, source })` in the order the pictures were written; a file
 *   written again later is new again. What was there when the watch began is not taken. A file larger than `largest`
 *   bytes is not read: it is handed with `bytes` null, to be passed over;
 * - every change of the game's own files a creator playing the copy would see (`src/`, `assets/`, the tables and
 *   tuning) is noted with its time, the latest of each file (`changes`), and `onChange()` is told.
 *
 * The copy is looked at every `everyMs`, and soon after the system says a file of it changed. `stop()` ends the watch
 * with a last look that reads every new picture as it is then, at once, so that the copy may be removed right after;
 * it resolves once they are taken.
 */
export function watchCopy(
  dir,
  {
    take,
    onChange = () => {},
    everyMs = 1500,
    settleMs = 800,
    largest = FILM_LIMITS.pictureBytes,
    now = () => Date.now(),
    watch = true
  } = {}
) {
  const seen = new Set();
  const pending = new Map();
  const drafts = new Map();
  const changed = new Map();
  const keyOf = entry => `${entry.rel}|${entry.size}|${entry.mtimeMs}`;
  const pictures = () =>
    WATCHED_FOLDERS.flatMap(folder => listFiles(dir, path.join(dir, folder), name => PICTURE_FILE.test(name)));
  const draftFiles = () => [
    ...DRAFT_FOLDERS.flatMap(folder => listFiles(dir, path.join(dir, folder), () => true)),
    ...DRAFT_FILES.flatMap(name => {
      try {
        const stat = fs.statSync(path.join(dir, name));
        return stat.isFile() ? [{ file: path.join(dir, name), rel: name, size: stat.size, mtimeMs: stat.mtimeMs }] : [];
      } catch {
        return [];
      }
    })
  ];
  for (const entry of pictures()) seen.add(keyOf(entry));
  for (const entry of draftFiles()) drafts.set(entry.rel, `${entry.size}|${entry.mtimeMs}`);

  let queue = Promise.resolve();
  let stopped = false;

  /** Notes the game's files that changed since the last look, each with the time it was seen to. */
  const lookAtDrafts = () => {
    const at = now();
    const present = new Set();
    let moved = false;
    for (const entry of draftFiles()) {
      present.add(entry.rel);
      const stamp = `${entry.size}|${entry.mtimeMs}`;
      if (drafts.get(entry.rel) !== stamp) {
        drafts.set(entry.rel, stamp);
        changed.set(entry.rel, at);
        moved = true;
      }
    }
    for (const rel of [...drafts.keys()]) {
      if (present.has(rel)) continue;
      drafts.delete(rel);
      changed.set(rel, at);
      moved = true;
    }
    if (moved) {
      try {
        onChange();
      } catch {}
    }
  };

  /**
   * The pictures ready to take now, read: all that are new when `final`, otherwise those that have settled. One larger
   * than `largest` is passed over by its size, unread, and not looked at again until it is written again.
   */
  const readyPictures = final => {
    const at = now();
    const ready = [];
    for (const entry of pictures().sort((a, b) => a.mtimeMs - b.mtimeMs)) {
      const key = keyOf(entry);
      if (seen.has(key) || !entry.size) continue;
      if (entry.size > largest) {
        seen.add(key);
        pending.delete(entry.rel);
        ready.push({ entry, bytes: null });
        continue;
      }
      const before = pending.get(entry.rel);
      if (!final && (!before || before.key !== key)) {
        pending.set(entry.rel, { key, since: at });
        continue;
      }
      if (!final && at - before.since < settleMs) continue;
      seen.add(key);
      pending.delete(entry.rel);
      try {
        ready.push({ entry, bytes: readAtMost(entry.file, largest) });
      } catch {}
    }
    return ready;
  };

  /** Hands the pictures read to `take`, one at a time, letting the server answer between two. */
  const hand = ready => {
    queue = queue.then(async () => {
      for (const { entry, bytes } of ready) {
        try {
          await take(bytes, {
            name: path.basename(entry.rel),
            rel: entry.rel,
            source: entry.rel.startsWith('.wing/studio/playtest/') ? 'playtest' : 'agent'
          });
        } catch {}
        await new Promise(resolve => setImmediate(resolve));
      }
    });
    return queue;
  };

  const scan = () => {
    if (stopped) return queue;
    lookAtDrafts();
    return hand(readyPictures(false));
  };

  const timer = setInterval(scan, everyMs);
  timer.unref?.();
  let watcher = null;
  let soon = null;
  if (watch) {
    try {
      watcher = fs.watch(fs.realpathSync.native(dir), { recursive: true }, () => {
        if (soon || stopped) return;
        soon = setTimeout(() => {
          soon = null;
          scan();
        }, settleMs + 50);
        soon.unref?.();
      });
      watcher.on('error', () => {});
      watcher.unref?.();
    } catch {
      watcher = null;
    }
  }

  return {
    scan,
    /** The time each of the game's files was last seen to change, oldest first, at most the latest 200. */
    changes: () => [...changed.values()].sort((a, b) => a - b).slice(-200),
    stop() {
      if (stopped) return queue;
      clearInterval(timer);
      clearTimeout(soon);
      try {
        watcher?.close();
      } catch {}
      lookAtDrafts();
      const last = readyPictures(true);
      stopped = true;
      return hand(last);
    }
  };
}

/**
 * The films of the builds Wing runs: each kept in Wing's home (`home/films/<build>/`) while its build runs, and moved
 * into its game's `.wing/film/<build>/` when it ends. `projectDir(id)` says where a game lies; `onChange(job)` is told
 * when a film takes a picture or a clip, for the workbench to hear of it. Each running build's pictures are developed
 * in a worker of its own (`PictureDeveloper`, made with `developer`), ended with the build.
 */
export class BuildFilms {
  constructor({
    home,
    projectDir = () => null,
    onChange = () => {},
    limits = {},
    now = () => Date.now(),
    developer = {}
  }) {
    this.root = path.join(home, 'films');
    this.projectDir = projectDir;
    this.onChange = onChange;
    this.limits = { ...FILM_LIMITS, ...limits };
    this.now = now;
    this.developer = developer;
    // The builds at work with a film: the film, the copy watched, the build and its pictures' worker, by the build's id.
    this.live = new Map();
    // What the workbench is told of the films of builds that ended, read once.
    this.told = new Map();
    // The films that could not be removed, with when: not tried again for a while, so that settling every recent build
    // as Wing starts does not wait on the same held file again and again.
    this.stuck = new Map();
  }

  /** Where the film of build `id` is kept while the build runs, and where it lies in its game after. */
  homeFolder(id) {
    return path.join(this.root, id);
  }

  gameFolder(projectId, id) {
    let dir = null;
    try {
      dir = projectId ? this.projectDir(projectId) : null;
    } catch {}
    return dir ? path.join(dir, '.wing', FILM_FOLDER, id) : null;
  }

  /** The folder the film of build `id` lies in now, or null: in Wing's home, or in the game `projectId`. */
  locate(id, projectId = null) {
    if (!SAFE_ID.test(String(id))) return null;
    const home = this.homeFolder(id);
    if (fs.existsSync(path.join(home, INDEX_FILE))) return home;
    const game = this.gameFolder(projectId, id);
    return game && fs.existsSync(path.join(game, INDEX_FILE)) ? game : null;
  }

  /** The film of the running build `job`, made when it takes its first picture or clip. */
  film(job) {
    let live = this.live.get(job.id);
    if (!live) {
      live = { job, film: null, watcher: null, studioId: '', clipping: false };
      this.live.set(job.id, live);
    }
    live.job = job;
    live.film ??= new BuildFilm(this.homeFolder(job.id), {
      build: { id: job.id, kind: job.kind, title: job.title, startedAt: job.startedAt },
      limits: this.limits,
      now: this.now,
      develop: (bytes, options) => (live.developer ??= new PictureDeveloper(this.developer)).develop(bytes, options)
    });
    return live.film;
  }

  /** Ends the pictures' workers of the builds still at work, as Wing closes. */
  close() {
    for (const live of this.live.values()) live.developer?.close();
  }

  /** The step the build `job` is at, its title and what the agent last said it was doing. */
  moment(job) {
    const step = job.milestone?.index || 0;
    return {
      step,
      title: (step && job.milestone?.titles?.[step - 1]) || job.title || '',
      caption: job.notes?.at(-1)?.text || job.detail || ''
    };
  }

  /**
   * Watches the copy `dir` the build `job` works in, played on the stage as `studioId`: new pictures go into the build's
   * film, and the copy's changed files are told with the build. Returns what ends the watch, which looks at the copy a
   * last time; a build that ended meanwhile has its film moved to its game then. What it returns resolves once the
   * last pictures are taken, and never rejects: the build does not wait for it.
   */
  watch(job, { studioId, dir }) {
    const film = this.film(job);
    const live = this.live.get(job.id);
    live.studioId = studioId;
    const watcher = watchCopy(dir, {
      now: this.now,
      largest: this.limits.pictureBytes,
      // The copy's files changed: the creator playing it is told at once.
      onChange: () => this.onChange(live.job),
      take: async (bytes, { name, source }) => {
        const { step, title, caption } = this.moment(live.job);
        const result = await film.take(bytes, { at: this.now(), step, title, caption, source, name });
        if (result.taken) this.onChange(live.job);
      }
    });
    live.watcher = watcher;
    let ended = false;
    return () => {
      if (ended) return Promise.resolve();
      ended = true;
      return watcher
        .stop()
        .then(() => {
          if (live.watcher === watcher) {
            live.watcher = null;
            live.studioId = '';
          }
          try {
            this.onChange(live.job);
          } catch {}
          if (live.settle) this.settle(live.settle);
        })
        .catch(() => {});
    };
  }

  /**
   * Whether the playtest under way of the build `job` records a clip: one for each step, the first time the game is
   * played after it is built. Returns where to record it and what keeps it (`done(result)`), or null.
   */
  planClip(job) {
    if (!job?.id) return null;
    const film = this.film(job);
    const live = this.live.get(job.id);
    const { step, title } = this.moment(job);
    if (live.clipping || film.hasClip(step)) return null;
    live.clipping = true;
    const folder = path.join(film.dir, 'c');
    fs.mkdirSync(folder, { recursive: true });
    const file = path.join(folder, `step-${step}.webm`);
    const poster = path.join(folder, `step-${step}.jpg`);
    const begun = job.milestone?.begun?.[step] ?? job.startedAt;
    return {
      file,
      poster,
      seconds: CLIP_SECONDS,
      done: recorded => {
        live.clipping = false;
        if (!recorded || recorded.skipped || !sizeOf(file)) {
          for (const one of [file, poster]) remove(one);
          return null;
        }
        const now = live.job;
        const result = film.clip({
          step,
          file,
          poster,
          title,
          said: now.milestone?.said?.[step] || now.notes?.at(-1)?.text || '',
          minutes: (this.now() - begun) / 60000,
          seconds: recorded.seconds || CLIP_SECONDS,
          start: recorded.start || 0,
          width: recorded.width,
          height: recorded.height
        });
        this.told.delete(job.id);
        if (result.taken) this.onChange(now);
        return result;
      }
    };
  }

  /**
   * What the workbench is told of the film of `job` with the build: the copy played on the stage as `studioId` while it
   * is watched, the times its files changed (`draft`), and the film's summary: of a build that ended, with its last
   * picture only, as the list of builds needs no more and the whole film is read on its own.
   */
  describe(job) {
    try {
      const live = this.live.get(job.id);
      if (live?.film) {
        return {
          studioId: live.watcher ? live.studioId : '',
          draft: live.watcher ? { changes: live.watcher.changes() } : null,
          film: live.film.summary()
        };
      }
      if (!this.told.has(job.id)) {
        const folder = this.locate(job.id, job.projectId);
        this.told.set(job.id, folder ? new BuildFilm(folder, { limits: this.limits }).summary(1) : null);
      }
      return { studioId: '', draft: null, film: this.told.get(job.id) };
    } catch {
      // A film that cannot be read is told as none: the build is told all the same.
      return { studioId: '', draft: null, film: null };
    }
  }

  /** The whole film of build `id`, for its viewer and replay, with where it lies; null when there is none. */
  whole(id, projectId = null) {
    const live = this.live.get(id);
    if (live?.film) return { folder: live.film.dir, ...live.film.whole() };
    const folder = this.locate(id, projectId);
    return folder ? { folder, ...new BuildFilm(folder, { limits: this.limits }).whole() } : null;
  }

  /**
   * After the build `job` ended, moves its film from Wing's home into its game's `.wing/film/`, once its copy is no
   * longer watched, ends the worker that developed its pictures, and keeps the latest `keep` films of the game and
   * `homeless` of the home. It never throws: Wing settles every recent build as it starts, and tells a build that ended
   * right after settling it.
   */
  settle(job) {
    const live = this.live.get(job.id);
    if (live?.watcher) {
      live.settle = job;
      return;
    }
    live?.developer?.close();
    this.live.delete(job.id);
    this.told.delete(job.id);
    const from = this.homeFolder(job.id);
    // How the build ended and the game it made, as the film's replay tells it.
    try {
      if (fs.existsSync(path.join(from, INDEX_FILE))) {
        const film = new BuildFilm(from, { limits: this.limits });
        film.index.build = {
          ...film.index.build,
          ...(job.title ? { title: job.title } : {}),
          projectId: job.projectId || null,
          state: job.state,
          endedAt: job.endedAt || this.now()
        };
        film.save();
      }
    } catch {}
    const to = this.gameFolder(job.projectId, job.id);
    try {
      if (to && fs.existsSync(from) && !fs.existsSync(to)) {
        fs.mkdirSync(path.dirname(to), { recursive: true });
        try {
          fs.renameSync(from, to);
        } catch {
          fs.cpSync(from, to, { recursive: true });
          // What another program holds open stays in Wing's home, its copy in the game, till a later settling.
          remove(from, { retries: 3 });
        }
        this.prune(path.dirname(to), this.limits.keep, job.id);
      }
    } catch {}
    this.prune(this.root, this.limits.homeless, job.id);
  }

  /**
   * Keeps the latest `most` films in `folder`, by when their builds began, and the film of `keeping`. A film that
   * cannot be removed whole, as another program holds one of its files open, is left for the next time.
   */
  prune(folder, most, keeping) {
    let names = [];
    try {
      names = fs.readdirSync(folder).filter(name => SAFE_ID.test(name) && !this.live.has(name));
    } catch {
      return;
    }
    const began = name => {
      const index = readJson(path.join(folder, name, INDEX_FILE));
      if (Number.isFinite(index?.build?.startedAt)) return index.build.startedAt;
      try {
        return fs.statSync(path.join(folder, name)).mtimeMs;
      } catch {
        return 0;
      }
    };
    const ordered = names.map(name => ({ name, at: began(name) })).sort((a, b) => b.at - a.at);
    for (const { name } of ordered.slice(most)) {
      if (name === keeping) continue;
      const target = path.join(folder, name);
      if (this.now() - (this.stuck.get(target) ?? -Infinity) < STUCK_MS) continue;
      if (remove(target, { retries: 3 })) this.stuck.delete(target);
      else this.stuck.set(target, this.now());
    }
  }
}
