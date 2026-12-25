// SPDX-License-Identifier: Apache-2.0
/**
 * Takes the pictures of a classic project as single files: those that stand alone as they are, and each part of a sheet
 * cut out of it, with the empty border that the sheet had left out put back.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cutPicture, decodePng, encodePng } from './png.mjs';
import { pictureKind } from './resources.mjs';

const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp'
};

/** A picture that is no PNG, seen by a browser. The colours of dots that let light through stay as they are. */
async function seenBy(browser, bytes, type) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    const { width, height, data } = await page.evaluate(
      async ({ url }) => {
        const bitmap = await createImageBitmap(await (await fetch(url)).blob(), {
            premultiplyAlpha: 'none',
            colorSpaceConversion: 'none'
          }),
          { width, height } = bitmap,
          gl = new OffscreenCanvas(1, 1).getContext('webgl2'),
          pixels = new Uint8Array(width * height * 4);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
        gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          gl.getParameter(gl.TEXTURE_BINDING_2D),
          0
        );
        gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        let data = '';
        for (let at = 0; at < pixels.length; at += 0x8000)
          data += String.fromCharCode(...pixels.subarray(at, at + 0x8000));
        return { width, height, data: btoa(data) };
      },
      { url: `data:${type};base64,${bytes.toString('base64')}` }
    );
    return { width, height, data: Buffer.from(data, 'base64'), colour: [] };
  } finally {
    await context.close();
  }
}

/** The dots of a picture file. `browser` opens one when it is needed first. */
export async function readPicture(file, browser) {
  const bytes = fs.readFileSync(file),
    kind = pictureKind(bytes) ?? path.extname(file).toLowerCase();
  if (kind === '.png') return decodePng(bytes);
  const type = TYPES[kind];
  if (!type) throw new Error(`${path.basename(file)} is no picture that can be read.`);
  if (!browser) throw new Error(`${path.basename(file)} is read with a browser, and there is none.`);
  return seenBy(await browser(), bytes, type);
}

/** `x,y,width,height` of the middle of a picture, as the widths of its edges. */
export const edgesOf = (grid, width, height) => {
  const [x, y, wide, high] = String(grid).split(',').map(Number);
  return [x, y, Math.max(0, width - x - wide), Math.max(0, height - y - high)];
};

/** Where a file lay below the folder of the resources, without the folders that every project has. */
const homeOf = (file, lists) => {
  const base =
    lists
      .map(one => one.base)
      .filter(one => one && file.startsWith(one + '/'))
      .sort((a, b) => b.length - a.length)[0] ?? '';
  return path.posix
    .dirname(file.slice(base ? base.length + 1 : 0))
    .replace(/^(?:resource\/)?(?:assets|res)(?=\/|$)\/?/, '')
    .replace(/^\.$/, '');
};

/**
 * File names that no other file has, on systems that take large and small letters for the same as well: there, a folder
 * called `Button` and one called `button` are one, and it keeps the name that came first. `names.folder` answers it.
 */
export function createNames() {
  const files = new Set(),
    folders = new Map(),
    // Plain letters only: a file goes to phones and mini games, whose packers know no others.
    clean = word =>
      word
        .replace(/[^\x00-\x7f]/gu, one => 'u' + one.codePointAt(0).toString(16))
        .replace(/[^\w.-]+/g, '_')
        .replace(/^\.+|\.+$/g, '');
  const folderOf = folder =>
    folder
      .split('/')
      .map(clean)
      .filter(Boolean)
      .reduce((at, word) => {
        const next = `${at}${word}/`,
          same = next.toLowerCase();
        if (!folders.has(same)) folders.set(same, next);
        return folders.get(same);
      }, '');
  const names = (folder, name, extension) => {
    const base = folderOf(folder) + (clean(name) || 'file');
    let made = base + extension;
    for (let i = 2; files.has(made.toLowerCase()); i++) made = `${base}-${i}${extension}`;
    files.add(made.toLowerCase());
    return made;
  };
  return Object.assign(names, { folder: folderOf });
}

/** More parts than this are too many for a slot each. */
const MOST = 1000;

// Rewrite targets the current Web engine. A large source sheet can be split offline;
// the limit applies to the resulting pictures, including the border put back around a part.
export function checkPicture(name, width, height, problems, say) {
  if ([width, height].every(n => Number.isInteger(n) && n >= 1 && n <= 4096)) return true;
  problems.push(
    say(
      `${name} is ${width}x${height}. Each output picture needs sides of 1 to 4096 pixels. Split the picture or correct the frame size.`,
      `${name} 的尺寸是 ${width}×${height}。每张输出图片的边长应在 1 到 4096 像素之间，请拆分图片或修正帧尺寸。`
    )
  );
  return false;
}

/**
 * Writes every picture that the resource lists name to `folder` and gives back, by name, where it is, how large it is,
 * and which file it came from. `resources` is what `readResources` gave. A picture in `skip` belongs to something else,
 * such as an armature. `wanted` are names that somebody asks for: those that no list holds are looked for among the parts
 * of armatures. A sheet of very many pictures stays `whole`, as pixel art has them, and only what is wanted is cut from it.
 */
export async function takePictures({
  owner,
  resources,
  folder,
  browser,
  names = createNames(),
  skip = new Set(),
  wanted = [],
  say = en => en
}) {
  const pictures = new Map(),
    problems = [],
    whole = new Map(),
    asked = new Set(wanted),
    plain = name => name.replace(/_(?:png|jpe?g|webp|gif)$/i, ''),
    write = (file, bytes) => {
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), bytes);
    },
    sheets = new Map(),
    sheetOf = async file => {
      if (!sheets.has(file)) sheets.set(file, await readPicture(path.join(owner, file), browser));
      return sheets.get(file);
    };
  fs.mkdirSync(folder, { recursive: true });
  for (const one of resources.items.values()) {
    if (one.missing || one.outside || skip.has(one.name)) continue;
    if (one.size) {
      const [width, height] = one.size,
        bytes = fs.readFileSync(path.join(owner, one.file)),
        file = names(homeOf(one.file, resources.lists), plain(one.name), pictureKind(bytes));
      write(file, bytes);
      pictures.set(one.name, {
        file,
        width,
        height,
        from: one.file,
        ...(one.grid && { slice: edgesOf(one.grid, width, height) })
      });
      continue;
    }
    if (one.holds !== 'sheet' || !one.picture) continue;
    let sheet;
    try {
      sheet = await sheetOf(one.picture);
    } catch (error) {
      problems.push(`${one.picture}: ${error.message}`);
      continue;
    }
    const { frames } = JSON.parse(fs.readFileSync(path.join(owner, one.file), 'utf8').replace(/^\uFEFF/, '')),
      count = Object.keys(frames).length,
      beyond = [];
    if (count > MOST) whole.set(one.name, count);
    for (const [name, frame] of Object.entries(frames)) {
      if (count > MOST && !asked.has(name) && !asked.has(`${one.name}.${name}`)) continue;
      const { x, y, w, h, offX = 0, offY = 0, sourceW = w, sourceH = h, scale9grid } = frame;
      if (!checkPicture(`${one.file}#${name}`, sourceW, sourceH, problems, say)) continue;
      if (x < 0 || y < 0 || x + w > sheet.width || y + h > sheet.height) beyond.push(name);
      const file = names(homeOf(one.file, resources.lists), plain(name), '.png'),
        cut = cutPicture(sheet, {
          x,
          y,
          width: w,
          height: h,
          toX: offX,
          toY: offY,
          fullWidth: sourceW,
          fullHeight: sourceH
        });
      write(file, encodePng(cut));
      const made = {
        file,
        width: sourceW,
        height: sourceH,
        from: `${one.picture}#${name}`,
        cut: true,
        // How much the sheet had kept of a picture that it had cut off its empty borders.
        ...((w !== sourceW || h !== sourceH) && { kept: [w, h] }),
        ...(scale9grid && { slice: edgesOf(scale9grid, sourceW, sourceH) })
      };
      if (!pictures.has(name)) pictures.set(name, made);
      pictures.set(`${one.name}.${name}`, made);
    }
    if (beyond.length)
      problems.push(
        say(
          `${one.file} and ${one.picture} do not belong together: parts lie beyond the picture. Look at ${beyond.join(', ')}.`,
          `${one.file} 和 ${one.picture} 对不上，有小图超出了整张图，请看一下：${beyond.join('、')}。`
        )
      );
  }
  // A game may show a part of an armature as a picture of its own.
  const missing = new Set([...wanted].filter(name => !pictures.has(name) && !resources.items.has(name)));
  for (const one of missing.size ? resources.items.values() : []) {
    if (one.holds !== 'bones-atlas') continue;
    const atlas = JSON.parse(fs.readFileSync(path.join(owner, one.file), 'utf8').replace(/^\uFEFF/, '')),
      at = path.posix.join(path.posix.dirname(one.file), atlas.imagePath ?? '');
    for (const part of atlas.SubTexture) {
      if (!missing.has(part.name) || pictures.has(part.name)) continue;
      const { x, y, width, height, frameX = 0, frameY = 0, frameWidth = width, frameHeight = height } = part;
      if (!checkPicture(`${one.file}#${part.name}`, frameWidth, frameHeight, problems, say)) continue;
      const file = names(homeOf(one.file, resources.lists), part.name, '.png');
      try {
        write(
          file,
          encodePng(
            cutPicture(await sheetOf(at), {
              x,
              y,
              width,
              height,
              toX: -frameX,
              toY: -frameY,
              fullWidth: frameWidth,
              fullHeight: frameHeight
            })
          )
        );
        pictures.set(part.name, {
          file,
          width: frameWidth,
          height: frameHeight,
          from: `${at}#${part.name}`,
          cut: true
        });
      } catch (error) {
        problems.push(`${at}: ${error.message}`);
      }
    }
  }
  return { pictures, problems, whole, homeOf: file => homeOf(file, resources.lists) };
}
