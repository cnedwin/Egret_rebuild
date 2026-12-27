// SPDX-License-Identifier: Apache-2.0
// A classic Bitmap is the event target. Its 7.x bitmap is a non-interactive child, sometimes a mesh or a tile fill.
// Bind a local mask to the classic owner so transparent pixels reach the next candidate in the engine's draw order.
function coverage(width, height, solid) {
  const bits = new Uint8Array(Math.ceil((width * height) / 8));
  for (let i = 0; i < width * height; i++) if (solid(i)) bits[i >> 3] |= 1 << (i & 7);
  return { width, height, bits };
}

function contains({ width, height, bits }, x, y) {
  if (x < 0 || y < 0 || x >= width || y >= height) return false;
  const i = y * width + x;
  return (bits[i >> 3] & (1 << (i & 7))) !== 0;
}

// Preserve both fixed borders and map only the stretched center to its source texels.
function slice(x, size, target, start, end) {
  if (x < start) return x;
  if (x >= target - end) return size - (target - x);
  return start + ((x - start) * (size - start - end)) / (target - start - end);
}

function project(page, frame, width, height, mode) {
  if (!frame && page.width === width && page.height === height) return page;
  const sourceWidth = frame?.sourceWidth ?? page.width,
    sourceHeight = frame?.sourceHeight ?? page.height;
  const w = frame?.width ?? page.width,
    h = frame?.height ?? page.height;
  const ox = frame?.offsetX ?? 0,
    oy = frame?.offsetY ?? 0;
  const insets = mode.includes(',') ? mode.split(',').map(Number) : undefined;
  // The 7.6 local hit map takes one sample per local unit. Use the center of each covered cell.
  const columns = Math.ceil(width);
  return coverage(columns, Math.ceil(height), i => {
    const col = i % columns,
      row = Math.floor(i / columns);
    let x = col + Math.min(1, width - col) / 2,
      y = row + Math.min(1, height - row) / 2;
    if (insets) {
      x = slice(x - ox, w, width - sourceWidth + w, insets[0], insets[2]);
      y = slice(y - oy, h, height - sourceHeight + h, insets[1], insets[3]);
    } else {
      if (mode === 'scale') {
        x *= sourceWidth / width;
        y *= sourceHeight / height;
      } else if (mode === 'repeat') {
        x %= sourceWidth;
        y %= sourceHeight;
      }
      x -= ox;
      y -= oy;
    }
    x = Math.floor(x);
    y = Math.floor(y);
    if (x < 0 || y < 0 || x >= w || y >= h) return false;
    if (!frame) return contains(page, x, y);
    return frame.rotated ? contains(page, frame.x + h - 1 - y, frame.y + x) : contains(page, frame.x + x, frame.y + y);
  });
}

export function createLegacyPixelHit(sdk, onWarning) {
  const pages = new WeakMap(),
    active = new WeakMap(),
    warned = new Set();
  function unavailable(reason) {
    if (!warned.has(reason)) {
      warned.add(reason);
      const code = 'LEGACY_WEB_PIXEL_HIT_UNAVAILABLE',
        message = reason + ' Using geometric hit testing.';
      if (onWarning) onWarning({ code, message });
      else console.warn('[egret-migrate] ' + code + ': ' + message);
    }
  }

  function read(entry, width, height, mode) {
    if (width > 4096 || height > 4096 || entry.tiles)
      return unavailable('A local mask requires one page and at most 4096 units per edge.');
    const texture = (entry.page ?? entry).value;
    // The RGBA getter throws on compressed pages, including those backing a sheet.
    const image = texture.compressedImageData ? null : texture.imageData;
    if (!image || typeof sdk.copyImageData2DPixels !== 'function')
      return unavailable('Supply a readable RGBA texture instead of a compressed or GPU-only image.');
    let page = pages.get(image);
    if (!page) {
      // RES pages are immutable. Keep only a bit per texel and share it across crops, never the whole RGBA copy.
      let pixels;
      try {
        pixels = sdk.copyImageData2DPixels(image);
      } catch (error) {
        if (error?.code !== 'IMAGE_DATA_UNREADABLE') throw error;
        return unavailable('The image pixels could not be read.');
      }
      page = coverage(image.width, image.height, i => pixels[i * 4 + 3] !== 0);
      pages.set(image, page);
    }
    return project(page, entry.frame, width, height, mode);
  }

  function clear(node) {
    active.get(node)?.binding?.dispose();
    active.delete(node);
  }

  function select(node, entry, mode) {
    const { width, height } = node;
    const last = active.get(node);
    if (last && last.entry === entry && last.width === width && last.height === height && last.mode === mode)
      return last;
    clear(node);
    const mask = read(entry, width, height, mode);
    const state = { entry, width, height, mode, mask };
    active.set(node, state);
    return state;
  }

  return {
    clear,
    bind(node, entry, mode) {
      if (!entry || !(node.width > 0 && node.height > 0)) {
        clear(node);
        return false;
      }
      if (typeof sdk.enablePixelHit !== 'function' || typeof sdk.createPixelHitMask !== 'function') {
        clear(node);
        unavailable('Use an engine bundle with the optional display entry.');
        return false;
      }
      const state = select(node, entry, mode);
      if (!state.mask) return false;
      state.mask.native ??= sdk.createPixelHitMask(state.mask);
      state.binding ??= sdk.enablePixelHit(node, { mask: state.mask.native });
      return true;
    },
    test(node, entry, mode, point) {
      if (!entry || !(node.width > 0 && node.height > 0)) return false;
      const { mask } = select(node, entry, mode);
      return !mask || contains(mask, Math.floor(point.x), Math.floor(point.y));
    }
  };
}
