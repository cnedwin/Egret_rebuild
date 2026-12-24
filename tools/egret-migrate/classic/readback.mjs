// SPDX-License-Identifier: Apache-2.0
/**
 * Pixels the classic renderer drew, read back once a frame. Each part is copied to a sheet on the device as it is
 * drawn. When the frame is complete the sheet is read in one go, so the page waits for the device once, however many
 * parts there are.
 */
const FIRST_EDGE = 512;
const LAST_EDGE = 2048;
/** Frames a sheet stays on the device after it was last used. */
const IDLE_FRAMES = 300;

/** The pixels of one part. A sheet holds all parts of a frame, and one that is kept must not keep the others. */
function partOf(bytes, wide, { x, y, width, height }) {
  if (width === wide && bytes.length === width * height * 4) return bytes;
  const own = new Uint8Array(width * height * 4);
  for (let row = 0; row < height; row++) {
    const from = ((y + row) * wide + x) * 4;
    own.set(bytes.subarray(from, from + width * 4), row * width * 4);
  }
  return own;
}

export function createReadback(context) {
  let sheets = [],
    direct = [],
    latest = [],
    frame = 0,
    reads = 0,
    pixels = 0;

  function createSheet(edge) {
    const gl = context.context,
      texture = gl.createTexture(),
      framebuffer = gl.createFramebuffer();
    const boundTexture = gl.getParameter(gl.TEXTURE_BINDING_2D),
      boundFramebuffer = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, edge, edge, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, boundTexture);
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, boundFramebuffer);
    return { edge, texture, framebuffer, parts: [], x: 0, y: 0, row: 0, wide: 0, usedAt: frame };
  }

  function dropSheet(sheet) {
    const gl = context.context;
    gl.deleteFramebuffer(sheet.framebuffer);
    gl.deleteTexture(sheet.texture);
  }

  /** Tells what was read last that its pixels may be nothing but zeros. */
  function doubt() {
    for (const into of latest) into.lost = true;
  }

  /** The next free place of a sheet, in rows from its lower left corner. */
  function fit(sheet, width, height) {
    if (sheet.x + width > sheet.edge) {
      if (width > sheet.edge) return false;
      sheet.x = 0;
      sheet.y += sheet.row;
      sheet.row = 0;
    }
    return sheet.y + height <= sheet.edge;
  }

  return {
    /**
     * Copies a rectangle of the bound framebuffer, given from its lower left corner. `into` gets its pixels as `bytes`
     * once the frame is read, rows from the bottom.
     */
    copy(left, low, width, height, into) {
      let sheet = sheets.find(one => fit(one, width, height));
      if (sheet === undefined) {
        let edge = Math.max(FIRST_EDGE, ...sheets.map(one => one.edge * 2));
        while (edge < width || edge < height) edge *= 2;
        sheet = createSheet(Math.min(edge, Math.max(LAST_EDGE, width, height)));
        sheets.push(sheet);
      }
      const gl = context.context,
        bound = gl.getParameter(gl.TEXTURE_BINDING_2D);
      gl.bindTexture(gl.TEXTURE_2D, sheet.texture);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, sheet.x, sheet.y, left, low, width, height);
      gl.bindTexture(gl.TEXTURE_2D, bound);
      sheet.parts.push({ into, x: sheet.x, y: sheet.y, width, height });
      sheet.x += width;
      sheet.wide = Math.max(sheet.wide, sheet.x);
      sheet.row = Math.max(sheet.row, height);
    },
    /** Reads all of a framebuffer that stays as it is until the frame is read. */
    whole(framebuffer, width, height, into) {
      direct.push({ framebuffer, width, height, into });
    },
    /** Reads what was copied since the last frame. */
    finish() {
      frame++;
      latest = [];
      if (direct.length === 0 && sheets.length === 0) return;
      const gl = context.context,
        bound = gl.getParameter(gl.FRAMEBUFFER_BINDING);
      const read = (framebuffer, width, height) => {
        const bytes = new Uint8Array(width * height * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
        reads++;
        pixels += width * height;
        return bytes;
      };
      let used = 0;
      for (const sheet of sheets) {
        if (sheet.parts.length === 0) continue;
        used++;
        sheet.usedAt = frame;
        const bytes = read(sheet.framebuffer, sheet.wide, sheet.y + sheet.row);
        for (const part of sheet.parts) {
          part.into.bytes = partOf(bytes, sheet.wide, part);
          latest.push(part.into);
        }
        sheet.parts = [];
        sheet.x = sheet.y = sheet.row = sheet.wide = 0;
      }
      for (const { framebuffer, width, height, into } of direct) {
        into.bytes = read(framebuffer, width, height);
        latest.push(into);
      }
      direct = [];
      if (gl.isContextLost()) doubt();
      gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
      // One sheet that holds a whole frame is read faster than several: keep the largest.
      const largest = Math.max(...sheets.map(one => one.edge));
      sheets = sheets.filter(sheet => {
        if (frame - sheet.usedAt < IDLE_FRAMES && !(used > 1 && sheet.edge < largest)) return true;
        dropSheet(sheet);
        return false;
      });
    },
    /** The device is away, maybe since before the last frame was read. */
    doubt,
    /** The device lost what it held. */
    reset() {
      sheets = [];
      direct = [];
    },
    status: () => ({ reads, pixels, sheets: sheets.map(sheet => sheet.edge) })
  };
}
