// SPDX-License-Identifier: Apache-2.0
/**
 * Brings the resources of a classic project into a project of Egret 7: each picture, sound and data file becomes a slot
 * under the name that the game knows it by, so that a creator can look at it and replace it in Wing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile, isFolder, litter, withoutQuery } from '../classic-project.mjs';
import { mapText, readMap } from './maps.mjs';
import { checkPicture, createNames, readPicture, takePictures } from './pictures.mjs';
import { jsonKind, keysUnder, pictureKind, pictureSize } from './resources.mjs';

const SOUND = /\.(?:mp3|wav|ogg|m4a)$/i,
  PICTURE = /\.(?:png|jpe?g|webp|gif)$/i,
  TEXT = /\.(?:txt|xml|csv|ini|html?|plist|tmx|tsx)$/i,
  /** What the stage of Wing gives out as it is. */
  SERVED = /\.(?:json|svg|png|jpe?g|gif|webp|avif|bin|mp3|wav|ogg|m4a|mp4|webm)$/i;
const readText = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

/** How long a sound is, in seconds: exactly for a WAV file, and by its size for others. */
function secondsOf(file) {
  const bytes = fs.readFileSync(file);
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.length > 44)
    return bytes.length / Math.max(1, bytes.readUInt32LE(28));
  return bytes.length / 16000;
}

/** Names that Wing takes for a slot, each once. Characters with bones put `slots` of their own among them. */
function createIds(slots) {
  const taken = new Set(),
    isTaken = id => taken.has(id) || slots.some(one => one.id === id);
  return name => {
    let base = name.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').replace(/^\.+|[. ]+$/g, '') || 'file';
    // Wing plays the first slot of such a name by itself, and no other.
    if (/-bgm$/i.test(base)) base += '-music';
    let made = base;
    for (let i = 2; isTaken(made); i++) made = `${base}-${i}`;
    taken.add(made);
    return made;
  };
}

/**
 * The beginnings of addresses that a text puts together with something else: `'resource/level/' + id`, a template, or
 * `resource/level/{0}.json`. A whole name of a file is none.
 */
const beginningsIn = text =>
  (text.match(/(?<![^\s"'`{}()$\\])(?:[^\s"'`{}()$\\/]*\/)+[^\s"'`{}()$\\/]*(?=["'`]|\$?\{)/g) ?? [])
    .map(one => one.replace(/^(?:\w+:\/\/[^/]*)?[./]*\//, ''))
    .filter(one => !/\.\w+$/.test(one));

/**
 * A bitmap font as Egret 5 reads it. Its text form becomes frames: whole numbers, no kerning, and lines as high as their
 * tallest character, whatever the file says of a line. A frame whose name is no single character stands for none.
 */
function fontData(text, file) {
  if (/^\s*\{/.test(text)) {
    const { frames, ...font } = JSON.parse(text);
    if (!frames) return font;
    return { ...font, frames: Object.fromEntries(Object.entries(frames).filter(([name]) => [...name].length === 1)) };
  }
  const frames = {};
  for (const [line] of text.matchAll(/^[ \t]*char\s.*$/gm)) {
    const number = name => Number(new RegExp(`\\s${name}="?(-?\\d+)`).exec(line)?.[1] ?? 0),
      [id, x, y, w, h] = ['id', 'x', 'y', 'width', 'height'].map(number),
      [offX, offY, advance] = ['xoffset', 'yoffset', 'xadvance'].map(number);
    if (id > 0)
      frames[String.fromCharCode(id)] = { x, y, w, h, offX, offY, sourceW: advance || offX + w, sourceH: offY + h };
  }
  return Object.keys(frames).length ? { file, frames } : text;
}

/** What the prompt of a slot says of a picture with borders. */
export const borderNote = (slice, say) =>
  say(
    ` Its borders keep their size when it is stretched: ${slice.join(', ')} from the left, top, right and bottom.`,
    ` 拉伸时四边不变形：左、上、右、下依次是 ${slice.join('、')}。`
  );

/** A picture of one clear dot. */
const EMPTY = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==',
  'base64'
);

/**
 * `mentions` is the text of all sources and skins, in which the names of files are looked for that no list holds.
 * `wanted` are the pictures that skins ask for, and `drawn` those that the running original gave, as `{ name, file,
 * size }`. Files go to `assets` below `out`.
 */
export async function takeAssets({
  owner,
  resources,
  out,
  projectId,
  browser,
  wanted = [],
  drawn = [],
  mentions = '',
  say
}) {
  const folder = path.join(out, 'assets'),
    names = createNames(),
    slots = [],
    idOf = createIds(slots),
    origins = {},
    problems = [],
    ids = new Map(),
    pictures = new Map(),
    fonts = {},
    clips = {},
    texts = {},
    particles = {},
    maps = {},
    data = [],
    skip = new Set(),
    carried = new Set();
  const inFolder = file => path.posix.join(path.posix.dirname(file.replaceAll('\\', '/')), '.');
  const byFile = new Map([...resources.items.values()].filter(one => one.file).map(one => [one.file, one]));
  const addSlot = ({ name, kind, file, prompt, from, made, sounds }) => {
    const id = idOf(name);
    ids.set(name, id);
    slots.push({
      id,
      label: name,
      kind,
      prompt,
      ...(sounds && { sounds: [id] }),
      url: `/games-live/${projectId}/assets/${file}`,
      file: `assets/${file}`
    });
    origins[id] = { from, made };
    return id;
  };
  const copy = (from, file) => {
    fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
    fs.copyFileSync(path.join(owner, from), path.join(folder, file));
    carried.add(from);
  };

  // The pictures of armatures go with their armatures.
  for (const one of resources.items.values()) {
    if (one.holds !== 'bones-atlas') continue;
    const atlas = JSON.parse(readText(path.join(owner, one.file))),
      picture = byFile.get(path.posix.join(inFolder(one.file), atlas.imagePath ?? ''));
    if (picture) skip.add(picture.name);
  }
  const isDrawn = new Set(drawn.map(one => one.name)),
    taken = await takePictures({
      owner,
      resources,
      folder,
      browser,
      names,
      skip,
      say,
      wanted: [...wanted].filter(name => !isDrawn.has(name))
    });
  problems.push(...taken.problems);
  const { homeOf } = taken,
    byPlace = new Map();
  for (const [name, one] of taken.pictures) {
    // `sheet.part` is another name for the same part.
    const twin = byPlace.get(one.file);
    if (twin) {
      pictures.set(name, twin);
      continue;
    }
    const { width, height, slice, from } = one,
      [file, part] = from.split('#');
    carried.add(file);
    const prompt =
      `${width}x${height}. ` +
      (part
        ? say(`The part ${part} of ${file} in the original.`, `原作 ${file} 里的 ${part}。`)
        : say(`${file} of the original.`, `原作的 ${file}。`)) +
      (slice ? borderNote(slice, say) : '');
    pictures.set(name, {
      ...one,
      id: addSlot({ name, kind: 'sprite2d', file: one.file, prompt, from, made: part ? 'cut' : 'copied' })
    });
    byPlace.set(one.file, pictures.get(name));
  }
  for (const { name, file, size } of drawn) {
    if (pictures.has(name)) continue;
    const at = names('drawn', name, '.png'),
      [width, height] = size,
      prompt =
        `${width}x${height}. ` +
        say('The original cut or drew this picture by itself while it ran.', '原作在运行时自己切出来或画出来的小图。');
    fs.mkdirSync(path.join(folder, 'drawn'), { recursive: true });
    fs.copyFileSync(file, path.join(folder, at));
    pictures.set(name, {
      id: addSlot({ name, kind: 'sprite2d', file: at, prompt, from: `drawn/${name}`, made: 'drawn' }),
      file: at,
      width,
      height,
      from: `drawn/${name}`
    });
  }
  /** What a file is called that no list holds: as the file, or by its whole address where something else has that name. */
  const nameOf = file => {
    const name = file.replace(/\./g, '_'),
      short = path.posix.basename(name);
    return ids.has(short) || resources.items.has(short) ? name : short;
  };
  /** The slot of a picture beside a data file, which may be in a list under a name of its own. */
  const besides = (from, picture) => {
    const file = path.posix.join(inFolder(from), picture),
      listed = byFile.get(file);
    if (listed && pictures.has(listed.name)) return pictures.get(listed.name).id;
    const known = [...pictures.values()].find(one => one.from === file);
    if (known) return known.id;
    if (!isFile(path.join(owner, file))) {
      problems.push(
        say(`${from} asks for ${file}, which the project does not have.`, `${from} 要用的 ${file} 不在工程里。`)
      );
      return undefined;
    }
    const at = names(
        homeOf(file),
        path.posix.basename(file).replace(/\.\w+$/, ''),
        pictureKind(fs.readFileSync(path.join(owner, file))) ?? path.extname(file).toLowerCase()
      ),
      name = listed?.name ?? nameOf(file),
      [width, height] = pictureSize(path.join(owner, file)) ?? [0, 0];
    copy(file, at);
    const id = addSlot({
      name,
      kind: 'sprite2d',
      file: at,
      prompt: `${width}x${height}. ` + say(`${file} of the original.`, `原作的 ${file}。`),
      from: file,
      made: 'copied'
    });
    pictures.set(name, { id, file: at, width, height, from: file });
    return id;
  };

  // Skins may ask for a picture by its address. One that nobody has leaves an empty place, for a person to fill.
  const lost = [];
  for (const name of wanted) {
    if (pictures.has(name)) continue;
    const file = withoutQuery(name),
      known = isFile(path.join(owner, file)) && besides('index.html', file);
    if (known) {
      pictures.set(
        name,
        [...pictures.values()].find(one => one.id === known)
      );
      continue;
    }
    const at = names('missing', name, '.png');
    fs.mkdirSync(path.join(folder, 'missing'), { recursive: true });
    fs.writeFileSync(path.join(folder, at), EMPTY);
    const prompt = say(
      'The original asks for this picture and does not have it. This one is empty: put the right one in its place.',
      '原作要用这张图，但工程里没有。这里是一张空图，找到或画好后换上。'
    );
    pictures.set(name, {
      id: addSlot({ name, kind: 'sprite2d', file: at, prompt, from: '', made: 'missing' }),
      file: at,
      from: ''
    });
    lost.push(name);
  }
  if (lost.length)
    problems.push(
      say(
        `Interfaces ask for ${lost.length} pictures that the project does not have. Each is an empty slot to be filled: ${lost.join(', ')}`,
        `界面要用、但工程里没有的图片有 ${lost.length} 张，都留了空的槽位，找到后换上：${lost.join('、')}`
      )
    );

  const sound = (name, from, soundType) => {
    const seconds = secondsOf(path.join(owner, from)),
      isMusic = soundType === 'music' || /(?:^|[_-])(?:bgm?|music|theme)(?:[_-]|\d|$)/i.test(name) || seconds >= 25,
      file = names(homeOf(from), name.replace(/_(?:mp3|wav|ogg|m4a)$/i, ''), path.extname(from).toLowerCase());
    copy(from, file);
    addSlot({
      ...{ name, file, from, made: 'copied', kind: isMusic ? 'audio_bgm' : 'audio_sfx', sounds: !isMusic },
      prompt: say(
        `${from} of the original, ${seconds.toFixed(1)} seconds.`,
        `原作的 ${from}，${seconds.toFixed(1)} 秒。`
      )
    });
  };
  const plainFile = (name, from) => {
    const extension = path.extname(from).toLowerCase(),
      file = names(homeOf(from), name.replace(/_\w{1,4}$/, ''), SERVED.test(from) ? extension : '.bin');
    copy(from, file);
    addSlot({
      name,
      kind: 'sprite2d',
      file,
      prompt: say(`${from} of the original, a file that the game reads.`, `原作的 ${from}，游戏运行时读取。`),
      from,
      made: 'copied'
    });
  };
  /** What is in a JSON file that no list holds. */
  const holds = file => {
    try {
      return /\.json$/i.test(file) && jsonKind(JSON.parse(readText(path.join(owner, file))));
    } catch {
      return undefined;
    }
  };
  /**
   * A particle system. Its picture is the one that it names, or that goes by its name: `fire.png` beside `fire.json`, or
   * `fire_png` in the list for `fire_json`.
   */
  const particle = (name, from) => {
    const value = JSON.parse(readText(path.join(owner, from))),
      base = path.posix.basename(from).replace(/\.\w+$/, ''),
      stem = name.replace(/_json$/, ''),
      file = [value.texture, ...['png', 'webp', 'jpg', 'jpeg'].map(kind => `${base}.${kind}`)].find(
        one => typeof one === 'string' && isFile(path.join(owner, inFolder(from), one))
      ),
      listed = [`${stem}_png`, `${stem}_jpg`, `${stem}_webp`, stem, base].find(one => pictures.has(one)),
      { id: picture, kept } = (file ? { id: besides(from, file) } : pictures.get(listed)) ?? {};
    if (!picture)
      problems.push(
        say(
          `${from} is a particle system, and no picture goes by its name. Give \`particles\` the one that the game shows with it.`,
          `${from} 是粒子配置，但没有找到和它同名的图。请把游戏里和它一起用的那张图传给 \`particles\`。`
        )
      );
    // Egret 5 put a particle at the middle of what the sheet had kept, and drew that as far off as its borders were wide.
    particles[name] = {
      ...(picture && { picture }),
      ...(kept && { middle: { x: kept[0] / 2, y: kept[1] / 2 } }),
      ...value
    };
    carried.add(from);
  };
  /** A map of Tiled, which becomes a slot in Tiled's own JSON form. One that cannot stays a text. */
  const told = [];
  const map = (name, from) => {
    const text = readText(path.join(owner, from));
    carried.add(from);
    told.push(text);
    try {
      const file = names(homeOf(from), name.replace(/_\w{1,4}$/, ''), '.json'),
        { map, notes } = readMap(text, {
          file: from,
          say,
          read(file) {
            if (!isFile(path.join(owner, file))) return undefined;
            carried.add(file);
            return readText(path.join(owner, file));
          },
          picture(picture, beside) {
            const slot = besides(beside, path.posix.relative(inFolder(beside), picture));
            if (!slot) return undefined;
            const there = slots.find(one => one.id === slot).file;
            return { slot, address: path.posix.relative(path.posix.dirname(`assets/${file}`), there) };
          }
        });
      fs.mkdirSync(path.dirname(path.join(folder, file)), { recursive: true });
      fs.writeFileSync(path.join(folder, file), mapText(map));
      maps[name] = addSlot({
        ...{ name, kind: 'sprite2d', file, from, made: 'converted' },
        prompt: say(
          `${map.width}x${map.height} cells. ${from} of the original, as Tiled exports it to JSON.`,
          `${map.width}x${map.height} 格。原作的 ${from}，转成了 Tiled 导出的 JSON 格式。`
        )
      });
      problems.push(...notes.map(note => `${from}: ${note}`));
    } catch (error) {
      texts[name] = text;
      problems.push(
        say(
          `${from} was not turned into a map: ${error.message} Its text is in \`TEXTS\`.`,
          `${from} 没有转成地图：${error.message}原文放在 \`TEXTS\` 里。`
        )
      );
    }
  };
  const armatures = [],
    atlases = [];
  for (const one of resources.items.values()) {
    if (one.missing || one.outside) continue;
    const { name, file } = one,
      at = path.join(owner, file);
    if (one.size || (one.holds === 'sheet' && !taken.whole.has(name))) continue;
    if (one.holds === 'sheet') {
      const picture = one.picture && besides(file, path.posix.relative(inFolder(file), one.picture));
      plainFile(name, file);
      problems.push(
        say(
          `${file} holds ${taken.whole.get(name)} pictures, too many for a slot each. Its picture stays whole as \`${picture}\`, and \`${name}\` says where each part lies on it, for the \`sourceRect\` of a \`Bitmap\`. Only what the interfaces show was cut from it.`,
          `${file} 里有 ${taken.whole.get(name)} 张小图，一张一个槽位太多了。整张图保留为 \`${picture}\`，每张小图的位置写在 \`${name}\` 里，用 \`Bitmap\` 的 \`sourceRect\` 显示。只有界面用到的才单独切了出来。`
        )
      );
    } else if (one.type === 'sound' || SOUND.test(file)) sound(name, file, one.soundType);
    else if (one.holds === 'font') {
      const text = readText(at),
        page = /^\s*\{/.test(text)
          ? JSON.parse(text).file
          : /\bfile="([^"]*)"|\bfile=(\S+)/.exec(text)?.slice(1).find(Boolean),
        picture = page && besides(file, withoutQuery(page));
      carried.add(file);
      if (picture) fonts[name] = { picture, data: fontData(text, page) };
      else
        problems.push(
          say(`${file} names no picture that could be found.`, `${file} 没有写明用哪张图，或者那张图不在工程里。`)
        );
    } else if (one.holds === 'frames') {
      const value = JSON.parse(readText(at)),
        picture = one.picture
          ? besides(file, path.posix.relative(inFolder(file), one.picture))
          : besides(file, path.posix.basename(file).replace(/\.json$/i, '.png'));
      carried.add(file);
      clips[name] = { picture, mc: value.mc, res: value.res };
    } else if (one.holds === 'bones') armatures.push(one);
    else if (one.holds === 'bones-atlas') atlases.push(one);
    else if (one.holds === 'particle') particle(name, file);
    else if (/\.tmx$/i.test(file)) map(name, file);
    else if (one.holds === 'data') {
      // What Cocos reads as data may be looser than JSON, and comes with its value.
      data.push({ name, value: 'value' in one ? one.value : JSON.parse(readText(at)), from: file });
      carried.add(file);
    } else if (one.type === 'text' || one.type === 'xml' || TEXT.test(file)) {
      texts[name] = readText(at);
      carried.add(file);
    } else plainFile(name, file);
  }
  // Files that the game asks for by their address, without a list. Data may name them as well, and one of them another.
  const shared = ['', 'resource/', ...resources.lists.map(one => `${one.base}/`)];
  let left = (isFolder(path.join(owner, 'resource')) ? keysUnder(path.join(owner, 'resource')) : [])
    .map(key => `resource/${key}`)
    .filter(
      file =>
        !carried.has(file) &&
        !byFile.has(file) &&
        !litter.test(path.posix.basename(file)) &&
        !/\.(?:exml|thm\.json|res\.json)$/.test(file) &&
        !resources.lists.some(one => one.file === file)
    );
  let text = [mentions, ...data.map(one => JSON.stringify(one.value)), ...Object.values(texts), ...told].join('\n');
  while (text) {
    const beginnings = [...new Set(beginningsIn(text))].filter(one => !shared.includes(one)),
      asked = new Set(
        left.filter(
          file => text.includes(path.posix.basename(file)) || beginnings.some(one => `/${file}`.includes(`/${one}`))
        )
      );
    left = left.filter(file => !asked.has(file));
    for (const file of asked)
      if (SOUND.test(file)) sound(nameOf(file), file);
      else if (PICTURE.test(file)) besides(file, path.posix.basename(file));
      else if (/\.tmx$/i.test(file)) map(nameOf(file), file);
      else if (holds(file) === 'particle') particle(nameOf(file), file);
      else plainFile(nameOf(file), file);
    text = [...asked]
      .filter(file => /\.(?:json|fnt|atlas)$/i.test(file) || TEXT.test(file))
      .map(file => readText(path.join(owner, file)))
      .join('\n');
  }
  for (const { name, missing, url, file, list } of resources.items.values())
    if (missing)
      problems.push(
        url
          ? say(`${name}: ${file} is not in the project.`, `${name}：${file} 不在工程里。`)
          : say(`${list} gives no address for ${name}.`, `${list} 没有写 ${name} 的地址。`)
      );
  const outside = [...resources.items.values()].filter(one => one.outside).map(one => one.name);
  if (outside.length)
    problems.push(
      say(
        `Resources that stand on another server, and are not brought along: ${outside.join(', ')}`,
        `这些资源放在别的服务器上，没有带来：${outside.join('、')}`
      )
    );
  // Include pictures brought along by address and sheets kept whole. Aliases share their slot.
  for (const image of new Set(pictures.values()))
    if (image.from && !image.cut) checkPicture(image.from, image.width, image.height, problems, say);
  return {
    slots,
    origins,
    pictures,
    fonts,
    clips,
    texts,
    particles,
    maps,
    data,
    armatures,
    ids,
    left,
    problems,
    names,
    homeOf,
    addSlot,
    folder,
    carried
  };
}
export { jsonKind, readPicture };
