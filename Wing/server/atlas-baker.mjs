// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Server-Side PNG Codec, Vector SVG Software Rasterizer & Shelf Texture Atlas Baker (P0-3)
 *
 * Solves the critical WeChat / Douyin Mini-Game JSVM limitation:
 *  - Mini-Game JSVM has NO full browser DOM and CANNOT rasterize `.svg` / `Blob` URLs at runtime.
 *  - Loose small `.png` files inflate WebGL2 DrawCalls.
 * This pure-Node zero-native-dependency pipeline decodes `.png`s, rasterizes `.svg`s to RGBA pixels,
 * and Shelf-packs all project sprites/frames into a single standard `atlas-0.png` + `atlas-0.json`!
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

// Precomputed IEEE 802.3 CRC32 lookup table for PNG chunk integrity
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(typeAscii, dataBuf) {
  const len = dataBuf.length;
  const out = Buffer.alloc(12 + len);
  out.writeUInt32BE(len, 0);
  out.write(typeAscii, 4, 4, 'ascii');
  if (len > 0) dataBuf.copy(out, 8);
  const crcVal = crc32(out.subarray(4, 8 + len));
  out.writeUInt32BE(crcVal, 8 + len);
  return out;
}

/**
 * Encodes an 8-bit RGBA pixel buffer (`width * height * 4`) into a standard binary `.png` Buffer.
 */
export function encodeRgbaToPng(width, height, rgba) {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 8-bit depth
  ihdr[9] = 6; // RGBA color type
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = w * 4;
  const rawScanlines = Buffer.alloc((stride + 1) * h);
  for (let y = 0; y < h; y++) {
    const rowStart = y * (stride + 1);
    rawScanlines[rowStart] = 0; // Filter type 0 (None)
    const srcStart = y * stride;
    for (let i = 0; i < stride; i++) {
      rawScanlines[rowStart + 1 + i] = rgba[srcStart + i] || 0;
    }
  }

  const compressed = zlib.deflateSync(rawScanlines, { level: 6 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0))
  ]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/**
 * Decodes an 8-bit PNG Buffer (RGBA, RGB, Indexed Palette, Grayscale, Grayscale+Alpha) into `{ width, height, rgba }`.
 */
export function decodePngToRgba(pngBuf) {
  const buf = Buffer.isBuffer(pngBuf) ? pngBuf : Buffer.from(pngBuf);
  if (buf.length < 24 || buf[0] !== 137 || buf[1] !== 80 || buf[2] !== 78 || buf[3] !== 71) {
    throw new Error('Invalid PNG header');
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 8;
  let colorType = 6;
  let palette = null;
  let trns = null;
  const idatChunks = [];

  while (offset + 8 <= buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'PLTE') {
      palette = data;
    } else if (type === 'tRNS') {
      trns = data;
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  if (!width || !height || !idatChunks.length) {
    throw new Error('Incomplete PNG stream');
  }

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks));
  const channels = colorType === 6 ? 4 : colorType === 2 ? 3 : colorType === 4 ? 2 : 1;
  const bpp = Math.max(1, Math.ceil((channels * bitDepth) / 8));
  const rowBytes = Math.ceil((width * channels * bitDepth) / 8);

  const unfiltered = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (rowBytes + 1)];
    const srcOff = y * (rowBytes + 1) + 1;
    const dstOff = y * rowBytes;
    for (let x = 0; x < rowBytes; x++) {
      const raw = inflated[srcOff + x] || 0;
      const a = x >= bpp ? unfiltered[dstOff + x - bpp] : 0;
      const b = y > 0 ? unfiltered[(y - 1) * rowBytes + x] : 0;
      const c = x >= bpp && y > 0 ? unfiltered[(y - 1) * rowBytes + x - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + a) & 0xff;
      else if (filter === 2) val = (raw + b) & 0xff;
      else if (filter === 3) val = (raw + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(a, b, c)) & 0xff;
      unfiltered[dstOff + x] = val;
    }
  }

  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dst = (y * width + x) * 4;
      if (colorType === 6) {
        const src = y * rowBytes + x * 4;
        rgba[dst] = unfiltered[src];
        rgba[dst + 1] = unfiltered[src + 1];
        rgba[dst + 2] = unfiltered[src + 2];
        rgba[dst + 3] = unfiltered[src + 3];
      } else if (colorType === 2) {
        const src = y * rowBytes + x * 3;
        rgba[dst] = unfiltered[src];
        rgba[dst + 1] = unfiltered[src + 1];
        rgba[dst + 2] = unfiltered[src + 2];
        rgba[dst + 3] = 255;
      } else if (colorType === 4) {
        const src = y * rowBytes + x * 2;
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = unfiltered[src];
        rgba[dst + 3] = unfiltered[src + 1];
      } else if (colorType === 3 && palette) {
        const idx = unfiltered[y * rowBytes + x];
        rgba[dst] = palette[idx * 3] || 0;
        rgba[dst + 1] = palette[idx * 3 + 1] || 0;
        rgba[dst + 2] = palette[idx * 3 + 2] || 0;
        rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255;
      } else {
        const g = unfiltered[y * rowBytes + x];
        rgba[dst] = rgba[dst + 1] = rgba[dst + 2] = g;
        rgba[dst + 3] = 255;
      }
    }
  }
  return { width, height, rgba };
}

export function cropRgba(srcRgba, srcW, srcH, rx, ry, rw, rh) {
  const out = new Uint8Array(rw * rh * 4);
  for (let y = 0; y < rh; y++) {
    const sy = ry + y;
    if (sy < 0 || sy >= srcH) continue;
    for (let x = 0; x < rw; x++) {
      const sx = rx + x;
      if (sx < 0 || sx >= srcW) continue;
      const sOff = (sy * srcW + sx) * 4;
      const dOff = (y * rw + x) * 4;
      out[dOff] = srcRgba[sOff];
      out[dOff + 1] = srcRgba[sOff + 1];
      out[dOff + 2] = srcRgba[sOff + 2];
      out[dOff + 3] = srcRgba[sOff + 3];
    }
  }
  return out;
}

export function blitRgba(dstRgba, dstW, dstH, srcRgba, srcW, srcH, dx, dy) {
  for (let y = 0; y < srcH; y++) {
    const ty = dy + y;
    if (ty < 0 || ty >= dstH) continue;
    for (let x = 0; x < srcW; x++) {
      const tx = dx + x;
      if (tx < 0 || tx >= dstW) continue;
      const sOff = (y * srcW + x) * 4;
      const dOff = (ty * dstW + tx) * 4;
      dstRgba[dOff] = srcRgba[sOff];
      dstRgba[dOff + 1] = srcRgba[sOff + 1];
      dstRgba[dOff + 2] = srcRgba[sOff + 2];
      dstRgba[dOff + 3] = srcRgba[sOff + 3];
    }
  }
}

// ============================================================================
// Pure-Node 2D Software Canvas & Vector SVG Rasterizer (Zero DOM Needed!)
// ============================================================================

export function parseCssColor(str, gradients = new Map(), fallbackAlpha = 1) {
  if (!str || str === 'none' || str === 'transparent') return null;
  const s = String(str).trim();
  const urlMatch = /^url\(#([^)]+)\)$/i.exec(s);
  if (urlMatch && gradients.has(urlMatch[1])) {
    const c = gradients.get(urlMatch[1]);
    return { ...c, a: Math.round(c.a * fallbackAlpha) };
  }
  if (s.startsWith('#')) {
    const hex = s.slice(1);
    if (hex.length === 3) {
      return {
        r: parseInt(hex[0] + hex[0], 16),
        g: parseInt(hex[1] + hex[1], 16),
        b: parseInt(hex[2] + hex[2], 16),
        a: Math.round(255 * fallbackAlpha)
      };
    }
    if (hex.length >= 6) {
      const aByte = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) : 255;
      return {
        r: parseInt(hex.slice(0, 2), 16),
        g: parseInt(hex.slice(2, 4), 16),
        b: parseInt(hex.slice(4, 6), 16),
        a: Math.round(aByte * fallbackAlpha)
      };
    }
  }
  const rgbaMatch = /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i.exec(s);
  if (rgbaMatch) {
    return {
      r: Number(rgbaMatch[1]) | 0,
      g: Number(rgbaMatch[2]) | 0,
      b: Number(rgbaMatch[3]) | 0,
      a: Math.round(255 * (rgbaMatch[4] !== undefined ? Number(rgbaMatch[4]) : 1) * fallbackAlpha)
    };
  }
  const named = {
    white: [255, 255, 255],
    black: [16, 24, 32],
    cyan: [101, 220, 209],
    gold: [251, 191, 36],
    orange: [249, 115, 22],
    red: [244, 63, 94]
  }[s.toLowerCase()];
  if (named) return { r: named[0], g: named[1], b: named[2], a: Math.round(255 * fallbackAlpha) };
  return { r: 101, g: 220, b: 209, a: Math.round(255 * fallbackAlpha) };
}

export function blendPixel(rgba, w, h, x, y, color) {
  if (x < 0 || x >= w || y < 0 || y >= h || !color || color.a <= 0) return;
  const idx = (y * w + x) * 4;
  const sa = color.a / 255;
  const da = rgba[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  rgba[idx] = Math.round((color.r * sa + rgba[idx] * da * (1 - sa)) / outA);
  rgba[idx + 1] = Math.round((color.g * sa + rgba[idx + 1] * da * (1 - sa)) / outA);
  rgba[idx + 2] = Math.round((color.b * sa + rgba[idx + 2] * da * (1 - sa)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

export function drawFilledRoundRect(rgba, w, h, rx, ry, rw, rh, radius, color) {
  if (!color) return;
  const x0 = Math.max(0, Math.floor(rx));
  const y0 = Math.max(0, Math.floor(ry));
  const x1 = Math.min(w - 1, Math.ceil(rx + rw));
  const y1 = Math.min(h - 1, Math.ceil(ry + rh));
  const r = Math.max(0, Math.min(radius || 0, rw / 2, rh / 2));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const cx = x + 0.5;
      const cy = y + 0.5;
      if (cx < rx || cx > rx + rw || cy < ry || cy > ry + rh) continue;
      if (r > 0) {
        const qx = Math.max(rx + r - cx, 0, cx - (rx + rw - r));
        const qy = Math.max(ry + r - cy, 0, cy - (ry + rh - r));
        if (qx * qx + qy * qy > r * r) continue;
      }
      blendPixel(rgba, w, h, x, y, color);
    }
  }
}

export function drawFilledEllipse(rgba, w, h, cx, cy, rx, ry, color) {
  if (!color || rx <= 0 || ry <= 0) return;
  const x0 = Math.max(0, Math.floor(cx - rx - 1));
  const y0 = Math.max(0, Math.floor(cy - ry - 1));
  const x1 = Math.min(w - 1, Math.ceil(cx + rx + 1));
  const y1 = Math.min(h - 1, Math.ceil(cy + ry + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const nx = (x + 0.5 - cx) / rx;
      const ny = (y + 0.5 - cy) / ry;
      const d = nx * nx + ny * ny;
      if (d <= 1.0) {
        blendPixel(rgba, w, h, x, y, color);
      }
    }
  }
}

export function drawCapsuleSegment(rgba, w, h, x1, y1, x2, y2, thickness, color) {
  if (!color || thickness <= 0) return;
  const r = Math.max(0.75, thickness * 0.5);
  const minX = Math.max(0, Math.floor(Math.min(x1, x2) - r - 1));
  const maxX = Math.min(w - 1, Math.ceil(Math.max(x1, x2) + r + 1));
  const minY = Math.max(0, Math.floor(Math.min(y1, y2) - r - 1));
  const maxY = Math.min(h - 1, Math.ceil(Math.max(y1, y2) + r + 1));
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq)) : 0;
      const projX = x1 + t * dx;
      const projY = y1 + t * dy;
      const distSq = (px - projX) ** 2 + (py - projY) ** 2;
      if (distSq <= r * r) {
        blendPixel(rgba, w, h, x, y, color);
      }
    }
  }
}

export function drawFilledPolygon(rgba, w, h, pts, color) {
  if (!color || pts.length < 3) return;
  let minY = h;
  let maxY = 0;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(h - 1, Math.ceil(maxY));
  for (let y = yStart; y <= yEnd; y++) {
    const sy = y + 0.5;
    const nodes = [];
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const pi = pts[i];
      const pj = pts[j];
      if ((pi.y < sy && pj.y >= sy) || (pj.y < sy && pi.y >= sy)) {
        nodes.push(pi.x + ((sy - pi.y) / (pj.y - pi.y)) * (pj.x - pi.x));
      }
    }
    nodes.sort((a, b) => a - b);
    for (let k = 0; k + 1 < nodes.length; k += 2) {
      const xStart = Math.max(0, Math.floor(nodes[k]));
      const xEnd = Math.min(w - 1, Math.ceil(nodes[k + 1]));
      for (let x = xStart; x <= xEnd; x++) {
        blendPixel(rgba, w, h, x, y, color);
      }
    }
  }
}

function flattenSvgPath(dAttr, sx, sy) {
  const tokens = String(dAttr || '').match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || [];
  const subpaths = [];
  let cur = [];
  let i = 0;
  let cmd = '';
  let cx = 0,
    cy = 0,
    startX = 0,
    startY = 0;

  const num = () => Number(tokens[i++] || 0);

  while (i < tokens.length) {
    if (/^[a-zA-Z]$/.test(tokens[i])) {
      cmd = tokens[i++];
    }
    if (cmd === 'M' || cmd === 'm') {
      if (cur.length) subpaths.push(cur);
      const x = num() + (cmd === 'm' ? cx : 0);
      const y = num() + (cmd === 'm' ? cy : 0);
      cx = startX = x;
      cy = startY = y;
      cur = [{ x: cx * sx, y: cy * sy }];
      cmd = cmd === 'm' ? 'l' : 'L';
    } else if (cmd === 'L' || cmd === 'l') {
      cx = num() + (cmd === 'l' ? cx : 0);
      cy = num() + (cmd === 'l' ? cy : 0);
      cur.push({ x: cx * sx, y: cy * sy });
    } else if (cmd === 'H' || cmd === 'h') {
      cx = num() + (cmd === 'h' ? cx : 0);
      cur.push({ x: cx * sx, y: cy * sy });
    } else if (cmd === 'V' || cmd === 'v') {
      cy = num() + (cmd === 'v' ? cy : 0);
      cur.push({ x: cx * sx, y: cy * sy });
    } else if (cmd === 'Q' || cmd === 'q') {
      const x1 = num() + (cmd === 'q' ? cx : 0);
      const y1 = num() + (cmd === 'q' ? cy : 0);
      const x2 = num() + (cmd === 'q' ? cx : 0);
      const y2 = num() + (cmd === 'q' ? cy : 0);
      for (let s = 1; s <= 8; s++) {
        const t = s / 8;
        const mt = 1 - t;
        const px = mt * mt * cx + 2 * mt * t * x1 + t * t * x2;
        const py = mt * mt * cy + 2 * mt * t * y1 + t * t * y2;
        cur.push({ x: px * sx, y: py * sy });
      }
      cx = x2;
      cy = y2;
    } else if (cmd === 'C' || cmd === 'c') {
      const x1 = num() + (cmd === 'c' ? cx : 0);
      const y1 = num() + (cmd === 'c' ? cy : 0);
      const x2 = num() + (cmd === 'c' ? cx : 0);
      const y2 = num() + (cmd === 'c' ? cy : 0);
      const x3 = num() + (cmd === 'c' ? cx : 0);
      const y3 = num() + (cmd === 'c' ? cy : 0);
      for (let s = 1; s <= 10; s++) {
        const t = s / 10;
        const mt = 1 - t;
        const px = mt ** 3 * cx + 3 * mt ** 2 * t * x1 + 3 * mt * t ** 2 * x2 + t ** 3 * x3;
        const py = mt ** 3 * cy + 3 * mt ** 2 * t * y1 + 3 * mt * t ** 2 * y2 + t ** 3 * y3;
        cur.push({ x: px * sx, y: py * sy });
      }
      cx = x3;
      cy = y3;
    } else if (cmd === 'Z' || cmd === 'z') {
      cx = startX;
      cy = startY;
      if (cur.length) {
        cur.push({ x: startX * sx, y: startY * sy, closed: true });
        subpaths.push(cur);
        cur = [];
      }
    } else {
      // Skip unsupported command args safely
      i++;
    }
  }
  if (cur.length) subpaths.push(cur);
  return subpaths;
}

function getAttr(tag, name) {
  const m = new RegExp(`\\b${name}=["']([^"']+)["']`, 'i').exec(tag);
  return m ? m[1] : null;
}

/**
 * Rasterizes an SVG string directly into `{ width, height, rgba }` in pure Node.js (<2ms).
 */
export function rasterizeSvgToRgba(svgText, targetWidth = 128, targetHeight = 128) {
  const w = Math.max(8, Math.floor(targetWidth));
  const h = Math.max(8, Math.floor(targetHeight));
  const rgba = new Uint8Array(w * h * 4);

  const vbMatch = /viewBox=["']\s*([-\d.]+)[\s,]+([-\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)\s*["']/i.exec(svgText);
  const vbW = vbMatch ? Number(vbMatch[3]) : Number(getAttr(svgText, 'width')) || 128;
  const vbH = vbMatch ? Number(vbMatch[4]) : Number(getAttr(svgText, 'height')) || 128;
  const sx = w / Math.max(1, vbW);
  const sy = h / Math.max(1, vbH);

  // Extract gradient primary stop colors
  const gradients = new Map();
  const gradBlocks = svgText.matchAll(
    /<(?:linearGradient|radialGradient)\b([^>]*)>([\s\S]*?)<\/(?:linearGradient|radialGradient)>/gi
  );
  for (const gm of gradBlocks) {
    const id = getAttr(gm[1], 'id');
    const firstStop = /stop-color=["']([^"']+)["']/i.exec(gm[2]);
    if (id && firstStop) {
      const parsed = parseCssColor(firstStop[1]);
      if (parsed) gradients.set(id, parsed);
    }
  }

  const elemRegex = /<(rect|circle|ellipse|polygon|line|path)\b([^>]*?)\/?>/gi;
  let m;
  while ((m = elemRegex.exec(svgText)) !== null) {
    const type = m[1].toLowerCase();
    const attrs = m[2];
    const opacity = Number(getAttr(attrs, 'opacity') ?? 1);
    const fillOpacity = Number(getAttr(attrs, 'fill-opacity') ?? 1) * opacity;
    const strokeOpacity = Number(getAttr(attrs, 'stroke-opacity') ?? 1) * opacity;
    const rawFill = getAttr(attrs, 'fill');
    const fill = rawFill === 'none' ? null : parseCssColor(rawFill || '#65DCD1', gradients, fillOpacity);
    const stroke = parseCssColor(getAttr(attrs, 'stroke'), gradients, strokeOpacity);
    const strokeW = Number(getAttr(attrs, 'stroke-width') || 1.5) * ((sx + sy) * 0.5);

    if (type === 'rect') {
      const x = Number(getAttr(attrs, 'x') || 0) * sx;
      const y = Number(getAttr(attrs, 'y') || 0) * sy;
      const rw = Number(getAttr(attrs, 'width') || 0) * sx;
      const rh = Number(getAttr(attrs, 'height') || 0) * sy;
      const rx = Number(getAttr(attrs, 'rx') || 0) * sx;
      drawFilledRoundRect(rgba, w, h, x, y, rw, rh, rx, fill);
    } else if (type === 'circle') {
      const cx = Number(getAttr(attrs, 'cx') || 0) * sx;
      const cy = Number(getAttr(attrs, 'cy') || 0) * sy;
      const r = Number(getAttr(attrs, 'r') || 0);
      drawFilledEllipse(rgba, w, h, cx, cy, r * sx, r * sy, fill);
      if (stroke && r > 0) {
        const steps = 28;
        for (let s = 0; s < steps; s++) {
          const a0 = (s / steps) * Math.PI * 2;
          const a1 = ((s + 1) / steps) * Math.PI * 2;
          drawCapsuleSegment(
            rgba,
            w,
            h,
            cx + Math.cos(a0) * r * sx,
            cy + Math.sin(a0) * r * sy,
            cx + Math.cos(a1) * r * sx,
            cy + Math.sin(a1) * r * sy,
            strokeW,
            stroke
          );
        }
      }
    } else if (type === 'ellipse') {
      const cx = Number(getAttr(attrs, 'cx') || 0) * sx;
      const cy = Number(getAttr(attrs, 'cy') || 0) * sy;
      const rx = Number(getAttr(attrs, 'rx') || 0) * sx;
      const ry = Number(getAttr(attrs, 'ry') || 0) * sy;
      drawFilledEllipse(rgba, w, h, cx, cy, rx, ry, fill);
    } else if (type === 'line' && stroke) {
      const x1 = Number(getAttr(attrs, 'x1') || 0) * sx;
      const y1 = Number(getAttr(attrs, 'y1') || 0) * sy;
      const x2 = Number(getAttr(attrs, 'x2') || 0) * sx;
      const y2 = Number(getAttr(attrs, 'y2') || 0) * sy;
      drawCapsuleSegment(rgba, w, h, x1, y1, x2, y2, strokeW, stroke);
    } else if (type === 'polygon') {
      const ptsRaw = (getAttr(attrs, 'points') || '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const pts = [];
      for (let k = 0; k + 1 < ptsRaw.length; k += 2) {
        pts.push({ x: ptsRaw[k] * sx, y: ptsRaw[k + 1] * sy });
      }
      drawFilledPolygon(rgba, w, h, pts, fill);
    } else if (type === 'path') {
      const d = getAttr(attrs, 'd');
      if (d) {
        const subpaths = flattenSvgPath(d, sx, sy);
        for (const sp of subpaths) {
          if (fill && sp.length >= 3) drawFilledPolygon(rgba, w, h, sp, fill);
          if (stroke && sp.length >= 2) {
            for (let k = 0; k + 1 < sp.length; k++) {
              drawCapsuleSegment(rgba, w, h, sp[k].x, sp[k].y, sp[k + 1].x, sp[k + 1].y, strokeW, stroke);
            }
          }
        }
      }
    }
  }

  return { width: w, height: h, rgba };
}

function nextPow2(v, max = 2048) {
  let p = 64;
  while (p < v && p < max) p *= 2;
  return Math.max(p, v);
}

/**
 * Shelf Bin-Packer: packs multiple `{ key, width, height, rgba }` entries into one `atlas-0.png` + `atlas-0.json`.
 */
export function packRgbaSpritesToAtlas(sprites, padding = 2) {
  if (!sprites.length) {
    const empty = new Uint8Array(64 * 64 * 4);
    return {
      width: 64,
      height: 64,
      pngBuffer: encodeRgbaToPng(64, 64, empty),
      atlasJson: { file: 'atlas-0.png', format: 'RGBA8888', size: { w: 64, h: 64 }, spriteCount: 0, frames: {} }
    };
  }

  const sorted = [...sprites].sort((a, b) => b.height - a.height || b.width - a.width);
  const totalArea = sorted.reduce((acc, s) => acc + (s.width + padding * 2) * (s.height + padding * 2), 0);
  const targetWidth = nextPow2(Math.max(sorted[0].width + padding * 2, Math.ceil(Math.sqrt(totalArea * 1.25))));

  let cursorX = padding;
  let cursorY = padding;
  let shelfHeight = 0;
  const placements = [];

  for (const sp of sorted) {
    if (cursorX + sp.width + padding > targetWidth) {
      cursorX = padding;
      cursorY += shelfHeight + padding;
      shelfHeight = 0;
    }
    placements.push({ ...sp, x: cursorX, y: cursorY });
    cursorX += sp.width + padding;
    if (sp.height > shelfHeight) shelfHeight = sp.height;
  }

  const atlasW = targetWidth;
  const atlasH = nextPow2(cursorY + shelfHeight + padding, 8192);
  const atlasRgba = new Uint8Array(atlasW * atlasH * 4);
  const frames = {};

  for (const pl of placements) {
    blitRgba(atlasRgba, atlasW, atlasH, pl.rgba, pl.width, pl.height, pl.x, pl.y);
    frames[pl.key] = {
      frame: { x: pl.x, y: pl.y, w: pl.width, h: pl.height },
      offX: 0,
      offY: 0,
      sourceW: pl.width,
      sourceH: pl.height
    };
  }

  return {
    width: atlasW,
    height: atlasH,
    pngBuffer: encodeRgbaToPng(atlasW, atlasH, atlasRgba),
    atlasJson: {
      file: 'atlas-0.png',
      meta: {
        app: 'Egret Wing 7 Atlas Baker',
        format: 'RGBA8888',
        size: { w: atlasW, h: atlasH },
        scale: 1,
        spriteCount: placements.length,
        drawCallsBefore: Math.max(1, placements.length),
        drawCallsAfter: 1
      },
      frames
    }
  };
}

/**
 * Scans `<projectDir>/assets` and `slots.json`, rasterizes all `.svg` files into standalone `.png`s (eliminating WeChat JSVM SVG errors),
 * and packs all 2D `.png` + `.svg` sprites into `assets/atlas-0.png` & `assets/atlas-0.json`!
 */
export function bakeProjectTextureAtlas(projectDir, projectId = '') {
  const assetsDir = path.join(projectDir, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });

  const sprites = [];
  const bakedSvgMap = {}; // relFile.svg -> relFile.baked.png

  const files = fs.readdirSync(assetsDir);
  for (const fname of files) {
    if (fname === 'atlas-0.png' || fname.endsWith('-strip.svg') || fname.endsWith('.baked.png')) continue;
    const full = path.join(assetsDir, fname);
    if (!fs.statSync(full).isFile()) continue;

    const ext = path.extname(fname).toLowerCase();
    if (ext === '.svg') {
      const svgText = fs.readFileSync(full, 'utf8');
      const { width, height, rgba } = rasterizeSvgToRgba(svgText, 128, 128);
      const bakedName = fname.replace(/\.svg$/i, '.baked.png');
      fs.writeFileSync(path.join(assetsDir, bakedName), encodeRgbaToPng(width, height, rgba));
      bakedSvgMap[fname] = bakedName;
      sprites.push({ key: fname.replace(/\.svg$/i, ''), width, height, rgba });
    } else if (ext === '.png') {
      try {
        const decoded = decodePngToRgba(fs.readFileSync(full));
        if (decoded.width <= 512 && decoded.height <= 512) {
          sprites.push({
            key: fname.replace(/\.png$/i, ''),
            width: decoded.width,
            height: decoded.height,
            rgba: decoded.rgba
          });
        }
      } catch {}
    }
  }

  // If project uses purely procedural fallback sprites so far, bake slot placeholder sprites so atlas preview is always visual!
  if (!sprites.length) {
    const slotsPath = path.join(projectDir, 'slots.json');
    if (fs.existsSync(slotsPath)) {
      const slotsDoc = JSON.parse(fs.readFileSync(slotsPath, 'utf8'));
      const palette = ['#65DCD1', '#FBBF24', '#FB7185', '#34D399'];
      (slotsDoc.slots || [])
        .filter(s => s.kind !== 'audio' && s.kind !== 'mesh3d')
        .forEach((s, idx) => {
          const hex = palette[idx % palette.length];
          const svg = `<svg viewBox="0 0 96 96"><rect x="10" y="14" width="76" height="68" rx="18" fill="${hex}"/><circle cx="34" cy="42" r="7" fill="#0B141B"/><circle cx="62" cy="42" r="7" fill="#0B141B"/></svg>`;
          const { width, height, rgba } = rasterizeSvgToRgba(svg, 96, 96);
          sprites.push({ key: s.id, width, height, rgba });
        });
    }
  }

  const packed = packRgbaSpritesToAtlas(sprites, 2);
  fs.writeFileSync(path.join(assetsDir, 'atlas-0.png'), packed.pngBuffer);
  fs.writeFileSync(path.join(assetsDir, 'atlas-0.json'), JSON.stringify(packed.atlasJson, null, 2) + '\n', 'utf8');

  return {
    atlasPngPath: path.join(assetsDir, 'atlas-0.png'),
    atlasJsonPath: path.join(assetsDir, 'atlas-0.json'),
    atlasUrl: projectId ? `/games-live/${projectId}/assets/atlas-0.png` : 'assets/atlas-0.png',
    atlasJson: packed.atlasJson,
    bakedSvgMap,
    width: packed.width,
    height: packed.height,
    spriteCount: packed.atlasJson.meta?.spriteCount ?? 0,
    drawCallsBefore: packed.atlasJson.meta?.drawCallsBefore ?? 1,
    drawCallsAfter: 1
  };
}
