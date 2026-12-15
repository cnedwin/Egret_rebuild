// SPDX-License-Identifier: Apache-2.0
/**
 * Texture atlas reader for the libGDX / Spine 4.x atlas text format.
 *
 * The format is a sequence of pages separated by blank lines. A page starts with its image name, followed by
 * `key: value` page fields (`size`, `format`, `filter`, `repeat`, `pma`), followed by regions. A region is a name
 * line followed by region fields: `bounds: x, y, width, height`, `offsets: offsetX, offsetY, originalWidth,
 * originalHeight` and `rotate:` in the 4.x spelling, or the older `xy:`, `size:`, `orig:`, `offset:` fields.
 *
 * Conventions used by the returned regions:
 * - `x`, `y` are the top-left pixel of the region on its page (y down, as in the page image).
 * - `width`, `height` are the packed (trimmed) size of the image in its own, unrotated orientation. A region
 *   rotated by 90 or 270 degrees occupies `height` x `width` pixels on the page. `rotate` is the turn of the stored
 *   image, counter-clockwise as seen on the page: with 90 the image's top edge runs up the left side of its page
 *   rectangle. (MotionForge packs with 0 and 90 only; for 270 this reader swaps the footprint geometrically.)
 * - `offsetX`, `offsetY` place the packed rectangle inside the original image of `originalWidth` x
 *   `originalHeight` pixels, measured from the left and from the bottom of the original image.
 * - `u`, `v`, `u2`, `v2` are the page-normalised corners of the occupied page rectangle.
 *
 * Independently written from the public description of the atlas text format.
 */

/** Refuse atlas texts larger than this many characters (64 MiB). */
const MAX_ATLAS_CHARS = 64 * 1024 * 1024;
/** Largest page edge accepted, in pixels. */
const MAX_PAGE_SIZE = 65536;

/**
 * @typedef {object} AtlasPage
 * @property {string} name Image file name of the page.
 * @property {number} width Page width in pixels.
 * @property {number} height Page height in pixels.
 * @property {[string, string]} filter Minification and magnification filter names.
 * @property {boolean} pma True when the page image uses premultiplied alpha.
 * @property {string} format Pixel format name (informational).
 * @property {string} repeat Repeat mode (`none`, `x`, `y` or `xy`).
 */

/**
 * @typedef {object} AtlasRegion
 * @property {string} name Region name.
 * @property {number} page Index of the page in `pages`.
 * @property {number} x Left pixel of the occupied page rectangle.
 * @property {number} y Top pixel of the occupied page rectangle.
 * @property {number} width Packed width in the image's own orientation.
 * @property {number} height Packed height in the image's own orientation.
 * @property {0 | 90 | 180 | 270} rotate Rotation of the stored image on the page, in degrees.
 * @property {number} offsetX Left trim of the packed rectangle inside the original image.
 * @property {number} offsetY Bottom trim of the packed rectangle inside the original image.
 * @property {number} originalWidth Untrimmed image width.
 * @property {number} originalHeight Untrimmed image height.
 * @property {number} index Frame index (`-1` when absent).
 * @property {number} u Page-normalised left edge.
 * @property {number} v Page-normalised top edge.
 * @property {number} u2 Page-normalised right edge.
 * @property {number} v2 Page-normalised bottom edge.
 */

/**
 * Parses atlas text.
 *
 * @param {string} text Atlas file contents.
 * @returns {{pages: AtlasPage[], regions: AtlasRegion[]}}
 */
export function parseAtlas(text) {
  if (typeof text !== 'string') throw new TypeError('parseAtlas: the atlas text must be a string');
  if (text.length > MAX_ATLAS_CHARS) {
    throw new RangeError(`parseAtlas: the atlas text exceeds ${MAX_ATLAS_CHARS} characters`);
  }
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const lines = source.split(/\r\n|\n|\r/);

  /** @type {AtlasPage[]} */
  const pages = [];
  /** @type {AtlasRegion[]} */
  const regions = [];
  const pageNames = new Set();
  const regionNames = new Set();

  /** @type {null | {name: string, line: number, fields: Map<string, string[]>}} */
  let page = null;
  /** @type {null | {name: string, line: number, fields: Map<string, string[]>}} */
  let region = null;
  let expectPage = true;

  const finishRegion = () => {
    if (region === null) return;
    regions.push(buildRegion(region, pages.length - 1, pages[pages.length - 1]));
    region = null;
  };
  const finishPage = () => {
    if (page === null) return;
    pages.push(buildPage(page));
    page = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNumber = i + 1;
    const line = lines[i].trim();
    if (line === '') {
      finishPage();
      finishRegion();
      expectPage = true;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon < 0) {
      if (expectPage) {
        if (pageNames.has(line)) throw new Error(`parseAtlas: line ${lineNumber}: duplicate page "${line}"`);
        pageNames.add(line);
        page = { name: line, line: lineNumber, fields: new Map() };
        expectPage = false;
      } else {
        finishPage();
        finishRegion();
        if (regionNames.has(line)) throw new Error(`parseAtlas: line ${lineNumber}: duplicate region "${line}"`);
        regionNames.add(line);
        region = { name: line, line: lineNumber, fields: new Map() };
      }
      continue;
    }
    if (expectPage) throw new Error(`parseAtlas: line ${lineNumber}: field "${line}" appears before a page name`);
    const key = line.slice(0, colon).trim();
    const values = line
      .slice(colon + 1)
      .split(',')
      .map(value => value.trim());
    if (key === '') throw new Error(`parseAtlas: line ${lineNumber}: empty field name`);
    const target = region ?? page;
    if (target === null) throw new Error(`parseAtlas: line ${lineNumber}: field "${key}" has no page or region`);
    if (target.fields.has(key)) {
      throw new Error(`parseAtlas: line ${lineNumber}: duplicate field "${key}" in "${target.name}"`);
    }
    target.fields.set(key, values);
  }
  finishPage();
  finishRegion();
  if (pages.length === 0) throw new Error('parseAtlas: the atlas has no pages');
  return { pages, regions };
}

/**
 * @param {{name: string, line: number, fields: Map<string, string[]>}} raw
 * @returns {AtlasPage}
 */
function buildPage(raw) {
  const where = `page "${raw.name}" (line ${raw.line})`;
  const size = raw.fields.get('size');
  if (!size) throw new Error(`parseAtlas: ${where} has no size`);
  const [width, height] = integers(size, 2, `${where} size`);
  if (width < 1 || height < 1 || width > MAX_PAGE_SIZE || height > MAX_PAGE_SIZE) {
    throw new RangeError(`parseAtlas: ${where} size ${width}x${height} is outside 1..${MAX_PAGE_SIZE}`);
  }
  const filterValues = raw.fields.get('filter');
  /** @type {[string, string]} */
  let filter = ['Nearest', 'Nearest'];
  if (filterValues) {
    if (filterValues.length < 1 || filterValues.length > 2 || filterValues.some(value => value === '')) {
      throw new Error(`parseAtlas: ${where} filter must name one or two filters`);
    }
    filter = [filterValues[0], filterValues[filterValues.length - 1]];
  }
  let pma = false;
  const pmaValues = raw.fields.get('pma');
  if (pmaValues) pma = boolean(pmaValues, `${where} pma`);
  const format = (raw.fields.get('format') ?? ['RGBA8888'])[0];
  const repeat = (raw.fields.get('repeat') ?? ['none'])[0];
  return { name: raw.name, width, height, filter, pma, format, repeat };
}

/**
 * @param {{name: string, line: number, fields: Map<string, string[]>}} raw
 * @param {number} pageIndex
 * @param {AtlasPage} page
 * @returns {AtlasRegion}
 */
function buildRegion(raw, pageIndex, page) {
  const where = `region "${raw.name}" (line ${raw.line})`;
  const fields = raw.fields;
  let x;
  let y;
  let width;
  let height;
  if (fields.has('bounds')) {
    if (fields.has('xy') || fields.has('size')) throw new Error(`parseAtlas: ${where} mixes bounds with xy/size`);
    [x, y, width, height] = integers(fields.get('bounds'), 4, `${where} bounds`);
  } else {
    if (!fields.has('xy') || !fields.has('size')) throw new Error(`parseAtlas: ${where} has no bounds`);
    [x, y] = integers(fields.get('xy'), 2, `${where} xy`);
    [width, height] = integers(fields.get('size'), 2, `${where} size`);
  }
  let offsetX = 0;
  let offsetY = 0;
  let originalWidth = width;
  let originalHeight = height;
  if (fields.has('offsets')) {
    if (fields.has('offset') || fields.has('orig')) {
      throw new Error(`parseAtlas: ${where} mixes offsets with offset/orig`);
    }
    [offsetX, offsetY, originalWidth, originalHeight] = integers(fields.get('offsets'), 4, `${where} offsets`);
  } else {
    if (fields.has('orig')) [originalWidth, originalHeight] = integers(fields.get('orig'), 2, `${where} orig`);
    if (fields.has('offset')) [offsetX, offsetY] = integers(fields.get('offset'), 2, `${where} offset`);
  }
  let rotate = 0;
  if (fields.has('rotate')) {
    const values = fields.get('rotate');
    if (values.length !== 1) throw new Error(`parseAtlas: ${where} rotate must have one value`);
    const value = values[0].toLowerCase();
    if (value === 'true') rotate = 90;
    else if (value === 'false') rotate = 0;
    else {
      const degrees = Number(value);
      if (!(degrees === 0 || degrees === 90 || degrees === 180 || degrees === 270) || !/^\d+$/.test(value)) {
        throw new Error(`parseAtlas: ${where} rotate "${values[0]}" must be true, false, 0, 90, 180 or 270`);
      }
      rotate = degrees;
    }
  }
  let index = -1;
  if (fields.has('index')) {
    const values = fields.get('index');
    if (values.length !== 1 || !/^-?\d+$/.test(values[0])) {
      throw new Error(`parseAtlas: ${where} index must be an integer`);
    }
    index = Number(values[0]);
  }

  if (width < 1 || height < 1) throw new RangeError(`parseAtlas: ${where} has an empty size ${width}x${height}`);
  if (originalWidth < 1 || originalHeight < 1) {
    throw new RangeError(`parseAtlas: ${where} has an empty original size ${originalWidth}x${originalHeight}`);
  }
  if (offsetX + width > originalWidth || offsetY + height > originalHeight) {
    throw new RangeError(`parseAtlas: ${where} packed rectangle does not fit its original size`);
  }
  const swapped = rotate === 90 || rotate === 270;
  const pageWidth = swapped ? height : width;
  const pageHeight = swapped ? width : height;
  if (x + pageWidth > page.width || y + pageHeight > page.height) {
    throw new RangeError(
      `parseAtlas: ${where} (${x}, ${y}, ${pageWidth}x${pageHeight} on the page) lies outside page "${page.name}"` +
        ` (${page.width}x${page.height})`
    );
  }
  return {
    name: raw.name,
    page: pageIndex,
    x,
    y,
    width,
    height,
    rotate,
    offsetX,
    offsetY,
    originalWidth,
    originalHeight,
    index,
    u: x / page.width,
    v: y / page.height,
    u2: (x + pageWidth) / page.width,
    v2: (y + pageHeight) / page.height
  };
}

/**
 * @param {string[]} values
 * @param {number} count
 * @param {string} where
 * @returns {number[]}
 */
function integers(values, count, where) {
  if (values.length !== count) throw new Error(`parseAtlas: ${where} must have ${count} values`);
  return values.map(value => {
    if (!/^\d+$/.test(value)) throw new Error(`parseAtlas: ${where} value "${value}" is not a non-negative integer`);
    const number = Number(value);
    if (number > MAX_PAGE_SIZE) throw new RangeError(`parseAtlas: ${where} value ${number} exceeds ${MAX_PAGE_SIZE}`);
    return number;
  });
}

/**
 * @param {string[]} values
 * @param {string} where
 * @returns {boolean}
 */
function boolean(values, where) {
  if (values.length !== 1) throw new Error(`parseAtlas: ${where} must have one value`);
  const value = values[0].toLowerCase();
  if (value === 'true') return true;
  if (value === 'false') return false;
  throw new Error(`parseAtlas: ${where} must be true or false`);
}
