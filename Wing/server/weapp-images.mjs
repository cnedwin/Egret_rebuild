// SPDX-License-Identifier: Apache-2.0
import { findBrowser } from './playtest.mjs';

// Bound the transfer into Chromium and the decoded RGBA surface separately. These are memory limits, not upload rules.
const MAX_BYTES = 16 * 1024 * 1024;
const MAX_SIDE = 8192;
const MAX_PIXELS = 16 * 1024 * 1024;

/** Inspect both the extended canvas and the actual frame before asking the browser to allocate any pixels. */
function staticWebp(name, bytes) {
  function corrupt() {
    throw new Error('WebP 文件损坏：' + name);
  }
  function dimensions(width, height) {
    if (!width || !height) corrupt();
    if (width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS) {
      throw new Error('WebP 图片尺寸过大：' + name + ' (' + width + ' × ' + height + ')');
    }
    return { width, height };
  }
  if (
    bytes.length < 12 ||
    bytes.toString('latin1', 0, 4) !== 'RIFF' ||
    bytes.readUInt32LE(4) !== bytes.length - 8 ||
    bytes.toString('latin1', 8, 12) !== 'WEBP'
  )
    corrupt();

  let canvas, frame;
  for (let at = 12; at < bytes.length; ) {
    if (at + 8 > bytes.length) corrupt();
    const tag = bytes.toString('latin1', at, at + 4);
    const size = bytes.readUInt32LE(at + 4);
    const start = at + 8;
    const end = start + size;
    // RIFF pads odd chunks to an even boundary. Never scan compressed data for apparent chunk names.
    if (end > bytes.length || (size & 1 && bytes[end] !== 0)) corrupt();
    if (tag === 'ANIM' || tag === 'ANMF' || (tag === 'VP8X' && size && bytes[start] & 2)) {
      throw new Error('不支持动画 WebP，请使用静态图片：' + name);
    }
    if (tag === 'VP8X') {
      if (at !== 12 || size !== 10) corrupt();
      canvas = dimensions(bytes.readUIntLE(start + 4, 3) + 1, bytes.readUIntLE(start + 7, 3) + 1);
    } else if (tag === 'VP8L') {
      if (frame || size < 5 || bytes[start] !== 0x2f) corrupt();
      const bits = bytes.readUInt32LE(start + 1);
      if (bits >>> 29) corrupt(); // Only lossless bitstream version zero is defined.
      frame = dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1);
    } else if (tag === 'VP8 ') {
      if (frame || size < 10 || bytes[start] & 1 || bytes.readUIntBE(start + 3, 3) !== 0x9d012a) corrupt();
      frame = dimensions(bytes.readUInt16LE(start + 6) & 0x3fff, bytes.readUInt16LE(start + 8) & 0x3fff);
    } else if (at === 12) corrupt();
    at = end + (size & 1);
  }
  if (!frame || (canvas && (canvas.width !== frame.width || canvas.height !== frame.height))) corrupt();
  return frame;
}

// Runs only in an offline about:blank page. No project path, markup or script crosses into the page.
async function renderPng({ data, width, height, type = 'image/webp' }) {
  // Image.decode() can resolve for a broken WebP stream and silently draw transparent pixels.
  // Decoding the Blob into a bitmap requires Chromium to finish decoding the frame.
  const binary = atob(data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const canvas = document.createElement('canvas');
  let image;
  try {
    image = await createImageBitmap(new Blob([bytes], { type }));
    if (image.width !== width || image.height !== height) return null;
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(image, 0, 0);
    const url = canvas.toDataURL('image/png');
    const prefix = 'data:image/png;base64,';
    return url.startsWith(prefix) ? url.slice(prefix.length) : null;
  } catch {
    return null;
  } finally {
    image?.close();
    canvas.width = 0;
  }
}

/** Convert only static WebP entries. The caller owns the names and the original byte views. */
export async function convertWechatPictures(files) {
  const pictures = new Map();
  let browser, page;
  try {
    for (const [name, input] of Object.entries(files)) {
      if (!/\.webp$/i.test(name)) continue;
      if (!(input instanceof Uint8Array)) throw new TypeError('无效的 WebP 数据：' + name);
      if (input.byteLength > MAX_BYTES) throw new Error('WebP 文件过大：' + name);
      // Keep the validated frame stable across awaits, including for a slice of a larger buffer.
      const bytes = Buffer.from(input);
      const size = staticWebp(name, bytes);
      if (!page) {
        const executablePath = findBrowser();
        if (!executablePath) throw new Error('转换 WebP 需要 Chrome 或 Edge，请设置 WING_BROWSER_EXE：' + name);
        const { chromium } = await import('playwright-core');
        browser = await chromium.launch({ executablePath, headless: true });
        page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
      }
      const png = await page.evaluate(renderPng, { ...size, data: bytes.toString('base64') });
      if (!png) throw new Error('WebP 解码或 PNG 编码失败：' + name);
      pictures.set(name, Buffer.from(png, 'base64'));
    }
    return pictures;
  } finally {
    await browser?.close();
  }
}

// DevTools 2.02 may write a baseline JPEG even when --qr-output ends
// in .png. Accept one bounded frame and one scan only. Reject trailers,
// malformed markers and hidden extra frames before starting a decoder.
export async function previewJpegToPng(bytes) {
  let side = 0;
  const invalid = () => {
    throw Error('Invalid preview JPEG');
  };
  if (bytes.length > 4 * 1024 * 1024 || bytes.readUInt16BE(0) !== 0xffd8) invalid();
  let p = 2;
  for (;;) {
    if (bytes[p++] !== 255) invalid();
    const marker = bytes[p++];
    const n = bytes.readUInt16BE(p);
    if (n < 2 || p + n > bytes.length) invalid();
    if (marker === 0xc0) {
      if (side || n < 11 || bytes[p + 2] !== 8 || n !== 8 + 3 * bytes[p + 7]) invalid();
      side = bytes.readUInt16BE(p + 3);
      if (side < 21 || side > 2048 || side !== bytes.readUInt16BE(p + 5)) invalid();
    } else if (marker === 0xda) {
      if (!side || n < 8 || n !== 6 + 2 * bytes[p + 2]) invalid();
      p += n;
      break;
    } else if (![0xc4, 0xdb, 0xdd, 0xfe].includes(marker) && !(marker >= 0xe0 && marker <= 0xef)) invalid();
    p += n;
  }
  const end = bytes.length - 2;
  if (p >= end || bytes.readUInt16BE(end) !== 0xffd9) invalid();
  while (p < end) {
    if (bytes[p++] !== 255) continue;
    const marker = bytes[p++];
    if (marker !== 0 && !(marker >= 0xd0 && marker <= 0xd7)) invalid();
  }
  const executablePath = findBrowser();
  if (!executablePath) throw Error('Missing preview decoder');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true });
  try {
    const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
    const png = await page.evaluate(renderPng, {
      data: bytes.toString('base64'),
      width: side,
      height: side,
      type: 'image/jpeg'
    });
    if (!png) invalid();
    return Buffer.from(png, 'base64');
  } finally {
    await browser.close();
  }
}
