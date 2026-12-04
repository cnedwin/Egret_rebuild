// SPDX-License-Identifier: Apache-2.0
/**
 * Zero-Dependency ISO/IEC 18004 QR Code Vector SVG Encoder (Versions 1..6, ECC Level L, Byte Mode)
 * Used by Egret Wing to render instant LAN Mobile Companion QR Codes with zero external packages.
 */

const VERSION_SPECS = [
  null,
  { totalCw: 26, ecCw: 7, align: [] },        // v1 (21x21, max 17 bytes)
  { totalCw: 44, ecCw: 10, align: [6, 18] },  // v2 (25x25, max 32 bytes)
  { totalCw: 70, ecCw: 15, align: [6, 22] },  // v3 (29x29, max 53 bytes)
  { totalCw: 100, ecCw: 20, align: [6, 26] }, // v4 (33x33, max 78 bytes)
  { totalCw: 134, ecCw: 26, align: [6, 30] }  // v5 (37x37, max 106 bytes)
];

// Precomputed BCH(15,5) Format Info Strings for ECC Level L (01) across Masks 0..7
const FORMAT_BITS_LEVEL_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976
];

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeRemainder(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

export function generateQrSvg(text, { dark = '#060913', light = '#ffffff', margin = 3 } = {}) {
  const bytes = Buffer.from(String(text || ''), 'utf8');
  let version = 1;
  while (version <= 5 && bytes.length > (VERSION_SPECS[version].totalCw - VERSION_SPECS[version].ecCw - 2)) {
    version++;
  }
  if (version > 5) {
    throw new Error('QR payload exceeds 106 bytes');
  }

  const spec = VERSION_SPECS[version];
  const dataCwCount = spec.totalCw - spec.ecCw;

  // Build Byte-mode bit stream: 0100 + 8-bit count + payload + terminator + pad bytes
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = dataCwCount * 8;
  for (let i = 0; i < 4 && bits.length < maxBits; i++) bits.push(0);
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw = new Uint8Array(dataCwCount);
  for (let i = 0; i < bits.length / 8; i++) {
    let v = 0;
    for (let b = 0; b < 8; b++) v = (v << 1) | bits[i * 8 + b];
    dataCw[i] = v;
  }
  let padToggle = true;
  for (let i = bits.length / 8; i < dataCwCount; i++) {
    dataCw[i] = padToggle ? 0xec : 0x11;
    padToggle = !padToggle;
  }

  const ecCw = rsComputeRemainder(dataCw, spec.ecCw);
  const allCodewords = new Uint8Array(spec.totalCw);
  allCodewords.set(dataCw, 0);
  allCodewords.set(ecCw, dataCwCount);

  const size = 17 + version * 4;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, darkBit) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = darkBit ? 1 : 0;
    isFunc[r][c] = 1;
  };

  // Finder patterns + separators
  const drawFinder = (topR, leftC) => {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const r = topR + dr, c = leftC + dc;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const onRing = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const inCenter = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFunc(r, c, inOuter && (onRing || inCenter));
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = spec.align;
  for (const cr of centers) {
    for (const cc of centers) {
      if ((cr === 6 && cc === 6) || (cr === 6 && cc === size - 7) || (cr === size - 7 && cc === 6)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          const dist = Math.max(Math.abs(dr), Math.abs(dc));
          setFunc(cr + dr, cc + dc, dist !== 1);
        }
      }
    }
  }

  // Reserve Format Info areas & Dark Module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      if (!isFunc[8][i]) setFunc(8, i, false);
      if (!isFunc[i][8]) setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    setFunc(8, size - 1 - i, false);
    setFunc(size - 1 - i, 8, false);
  }
  setFunc(size - 8, 8, true); // Always-dark module

  // Zigzag data placement
  let bitIdx = 0;
  const totalDataBits = allCodewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? (size - 1 - vert) : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        if (!isFunc[r][c]) {
          let darkBit = 0;
          if (bitIdx < totalDataBits) {
            darkBit = (allCodewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
            bitIdx++;
          }
          modules[r][c] = darkBit;
        }
      }
    }
    upward = !upward;
  }

  // Apply Mask 0: (r + c) % 2 === 0
  const maskId = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c] && (r + c) % 2 === 0) {
        modules[r][c] ^= 1;
      }
    }
  }

  // Write Format Information bits for Level L + Mask 0
  const fmt = FORMAT_BITS_LEVEL_L[maskId];
  const fmtBit = (i) => (fmt >>> i) & 1;
  // Top-left around finder
  for (let i = 0; i <= 5; i++) modules[8][i] = fmtBit(14 - i);
  modules[8][7] = fmtBit(8);
  modules[8][8] = fmtBit(7);
  modules[7][8] = fmtBit(6);
  for (let i = 9; i < 15; i++) modules[14 - i][8] = fmtBit(14 - i);
  // Top-right & bottom-left
  for (let i = 0; i < 8; i++) modules[8][size - 1 - i] = fmtBit(i);
  for (let i = 8; i < 15; i++) modules[size - 15 + i][8] = fmtBit(i);
  modules[size - 8][8] = 1;

  const full = size + margin * 2;
  const rects = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (modules[r][c]) {
        rects.push(`M${c + margin},${r + margin}h1v1h-1z`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${full} ${full}" width="220" height="220" shape-rendering="crispEdges">
  <rect width="${full}" height="${full}" rx="2.5" fill="${light}"/>
  <path d="${rects.join('')}" fill="${dark}"/>
</svg>`;
}
