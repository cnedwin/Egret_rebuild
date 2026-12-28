// SPDX-License-Identifier: Apache-2.0
/**
 * Brings the assets of a game of Cocos along, as far as something in it asks for them: a scene or a prefab, a clip, or a
 * script that says where they lie. Cocos leaves out the blank sides of a picture unless a sprite says that it wants them,
 * so a picture becomes a slot in the form in which the game shows it, or two where it is shown in both.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile } from '../../classic-project.mjs';
import { borderNote, readPicture, takeAssets } from '../../rewrite/assets.mjs';
import { mapText, readMap, sizesIn } from '../../rewrite/maps.mjs';
import { checkPicture } from '../../rewrite/pictures.mjs';
import { cutPicture, encodePng } from '../../rewrite/png.mjs';
import { pictureKind, pictureSize } from '../../rewrite/resources.mjs';
import { takeSkeletons } from '../../rewrite/skeletons.mjs';
import { readClip } from './clips.mjs';
import { withoutComments } from './metas.mjs';
import { readJson } from './project.mjs';

const isPicture = one => /^(?:picture|frame)$/.test(one.kind),
  isBuiltIn = one => one.file.startsWith('db://'),
  /** Characters that are pictures. Where those of the editor lie on theirs, no file of a project tells. */
  isLetters = one => /^(?:bitmapFont|labelAtlas)$/.test(one.kind) && !isBuiltIn(one),
  /** A list of small pictures: those of one large picture, or those that a build puts together from a folder. */
  isSheet = one => one.kind === 'other' && /\.(?:plist|pac)$/.test(one.file),
  /** A map of Tiled that the project has. */
  isMap = one => one.kind === 'map' && !isBuiltIn(one),
  isSprite = one => 'isTrimmedMode' in one.props,
  isArmature = one => one.type === 'dragonBones.ArmatureDisplay';

/**
 * How a sprite shows its picture: with its blank sides, or without them. One that is stretched or repeated between its
 * borders has none either, and the borders keep their size.
 */
const wayOf = ({ type, isTrimmedMode }) =>
    type === 1 || type === 2 ? 'sliced' : type === 0 && !isTrimmedMode ? 'whole' : 'cut',
  /** What tells the same of the sprites that a script makes. */
  MADE = {
    cut: /\baddComponent\(\s*(?:cc\.)?Sprite\b/,
    whole: /\.trim\s*=\s*false\b/,
    sliced: /\bType\.(?:SLICED|TILED)\b/
  };

/** What is filled in for a part, without what it has no use for: the sheet of a picture, and pictures for no button. */
function given(part) {
  const { atlas, ...sprite } = part.props,
    { normalSprite, hoverSprite, pressedSprite, disabledSprite, ...button } = part.props;
  if (isSprite(part)) return sprite;
  return (part.props.transition ?? 2) === 2 ? part.props : button;
}

/** A node and all below it. */
const nodesOf = node => [node, ...node.children.flatMap(nodesOf)];

/** All that is filled in somewhere: words, numbers, `{ asset }` and `{ node }`. */
const leavesOf = value =>
  value === null || typeof value !== 'object' || typeof value.asset === 'string' || typeof value.node === 'string'
    ? [value]
    : Object.values(value).flatMap(leavesOf);

/**
 * Finds what a text asks for in quotes: an asset by its address, all in a folder, and all whose address begins like that
 * where the game puts the rest to it as it runs, as in `'icons/' + name`. Each comes with whether it may be there by
 * chance: pictures that lie among prefabs or fonts are parts of these, and hardly what is asked for.
 */
function createFinder(all) {
  const loaded = all.filter(one => one.load),
    heads = Map.groupBy(loaded, one => one.load.split('/')[0]);
  return text => {
    const found = new Map(),
      add = list => {
        const isAmong = list.some(one => one.kind === 'prefab' || isLetters(one));
        for (const one of list) found.set(one, isAmong && found.get(one) !== false);
      };
    // `loadDir('')` is all of a bundle.
    if (/Dir\(\s*(["'`])[./]*\1/.test(text)) add(loaded);
    for (const [, said, more] of text.matchAll(/(?<=["'`])[./]*([^"'`$\n]+)(\$\{|["'`]\s*\+)?/g)) {
      const [head, ...rest] = said.split('/'),
        there = heads.get(head) ?? [],
        whole = said.replace(/(?:\/texture)?\/*$/, '/'),
        here = there.filter(one => `${one.load}/`.startsWith(whole));
      add(here);
      if (rest.length && (more || !here.length)) add(there.filter(one => one.load.startsWith(said)));
      // `'level' + n` is a file that lies in no folder of the bundle.
      if (!rest.length && more)
        add(loaded.filter(one => one.load.startsWith(said) && path.parse(one.file).name === one.load.split('/')[0]));
    }
    return found;
  };
}

/** Where each character of a font lies that is a picture, as the editor has written it down. */
function lettersOf(owner, assets, one) {
  const { _fntConfig: font, textureUuid, spriteFrameUuid } = readJson(path.join(owner, `${one.file}.meta`)).userData;
  return { ...font, picture: assets.at(textureUuid ?? spriteFrameUuid ?? '') };
}

/**
 * Makes a map of Tiled out of the file that an asset is, as Cocos Creator of that version reads it. `slotOf` gives the slot of
 * a picture that it is made of, its address and its size. `files` are the files that it is in.
 */
function mapIn({ owner, assets, version, say }, one, slotOf) {
  const files = new Set([one.file]),
    lost = new Set(),
    textOf = file => fs.readFileSync(path.join(owner, file), 'utf8').replace(/^\uFEFF/, ''),
    { map, notes } = readMap(textOf(one.file), {
      ...{ file: one.file, say, ofCocos: true, inset: Number.parseInt(version.split('.')[2], 10) < 6 ? 0.5 : 0 },
      read(file) {
        if (!isFile(path.join(owner, file))) return undefined;
        files.add(file);
        return textOf(file);
      },
      picture(file) {
        const found = assets.all.find(other => other.kind === 'picture' && other.file === file);
        if (!found) lost.add(file);
        return found && slotOf(found);
      }
    });
  for (const file of lost)
    notes.push(
      say(
        `it asks for the picture ${file}, which the project does not have, so nothing is seen of what goes by that`,
        `它要用的图 ${file} 不在工程里，用这张图的都看不见`
      )
    );
  return { map, notes, files };
}

/**
 * The assets that something asks for, and in which ways each picture is shown. A script may put its pictures on every
 * sprite that it has at hand, its own and those that were filled in for it, so they are shown in all ways of these.
 * `picturesIn` gives the pictures of a map.
 */
function usesOf({ owner, assets, trees, picturesIn }) {
  const { all } = assets,
    find = createFinder(all),
    read = one => fs.readFileSync(path.join(owner, one.file), 'utf8'),
    used = new Set(),
    shown = new Map(),
    hands = new Map(),
    handOf = file => hands.get(file) ?? hands.set(file, new Set()).get(file),
    /** The pictures that an asset is. Its frame stands for each of them, unless it is no more than a texture. */
    framesOf = one => {
      if (isPicture(one)) return [assets.at(`${one.id}@f9941`) ?? one];
      const inIt = one.file.endsWith('.pac') ? `${path.posix.dirname(one.file)}/` : one.file;
      return isSheet(one) ? all.filter(part => part.kind === 'frame' && part.file.startsWith(inIt)) : [];
    },
    /** The files of particle systems, by their ids: each with the picture that it names. */
    grains = new Map(),
    // What scripts and data ask for.
    asked = [],
    ask = (text, file) => {
      for (const [one, isByChance] of find(text)) asked.push({ one, file, isByChance });
    };

  function use(one, ways) {
    for (const frame of framesOf(one)) shown.set(frame, new Set([...(shown.get(frame) ?? []), ...ways]));
    if (isPicture(one) || used.has(one)) return;
    used.add(one);
    // Characters are measured on the whole picture.
    if (isLetters(one)) use(lettersOf(owner, assets, one).picture ?? one, ['whole']);
    // The tiles of a map are cut by the whole picture.
    if (isMap(one)) for (const picture of picturesIn(one)) use(picture, ['whole']);
    // Data may name other files.
    if (one.kind === 'json') ask(read(one));
    if (one.kind === 'text') ask(`"${read(one).replace(/[,;\t\r\n]+/g, '""')}"`);
    // The file of a particle system names its picture by the id, and an older one by the file beside it.
    if (one.kind === 'particles' && !isBuiltIn(one)) {
      const valueOf = name =>
          read(one)
            .match(new RegExp(`<key>${name}</key>\\s*<string>([^<]+)</string>`))?.[1]
            .trim(),
        beside = path.posix.join(path.posix.dirname(one.file), valueOf('textureFileName') ?? ''),
        picture =
          assets.at(valueOf('spriteFrameUuid') ?? '') ?? all.find(it => it.kind === 'picture' && it.file === beside);
      grains.set(one.id, { file: one, picture });
      if (picture) use(picture, ['cut']);
    }
  }

  const byName = new Map(all.filter(one => one.kind === 'frame').map(one => [one.name, one])),
    /** The pictures of each clip, with the nodes that show them. */
    clips = new Map(
      all
        .filter(one => one.kind === 'clip')
        .map(one => [
          one.id,
          Object.entries(readClip(path.join(owner, one.file), assets).tracks).flatMap(([node, { picture = [] }]) =>
            picture.filter(([, name]) => byName.has(name)).map(([, name]) => [node, byName.get(name)])
          )
        ])
    ),
    played = new Set();
  for (const { root } of trees) {
    const nodes = new Map(nodesOf(root).map(node => [node.path, node])),
      waysAt = at => (nodes.get(at)?.parts ?? []).filter(isSprite).map(one => wayOf(one.props));
    for (const { path: at, parts } of nodes.values())
      for (const part of parts) {
        const { script } = part,
          leaves = leavesOf(given(part)),
          near = [at, ...leaves.filter(one => one && !('method' in Object(one))).map(one => one.node)],
          ways = isSprite(part) ? [wayOf(part.props)] : near.flatMap(waysAt),
          things = leaves.map(one => assets.at(one?.asset ?? '')).filter(Boolean);
        for (const { id } of things)
          for (const [node, one] of clips.get(id) ?? []) {
            const there = waysAt([at, node].filter(Boolean).join('/'));
            use(one, there.length ? there : ['cut']);
            played.add(id);
          }
        if (script) {
          for (const way of ways) handOf(script.file).add(way);
          ask(JSON.stringify(leaves.filter(one => typeof one === 'string')), script.file);
        }
        for (const one of things)
          if (script && !ways.length) asked.push({ one, file: script.file });
          else use(one, ways.length ? ways : [one.kind === 'picture' ? 'whole' : 'cut']);
      }
  }
  for (const [id, list] of clips) if (!played.has(id)) asked.push(...list.map(([, one]) => ({ one })));
  for (const one of all.filter(one => one.kind === 'script')) {
    const text = withoutComments(read(one));
    for (const [way, sign] of Object.entries(MADE)) if (sign.test(text)) handOf(one.file).add(way);
    ask(text, one.file);
  }
  // One that only passes pictures on has no sprite itself: they may go to those of any other.
  const every = new Set([...hands.values()].flatMap(hand => [...hand])),
    late = [];
  for (const { one, file, isByChance } of asked) {
    const ways = [hands.get(file), every].find(hand => hand?.size) ?? ['cut'],
      frames = isByChance ? framesOf(one) : [];
    if (frames.length) late.push(...frames.map(frame => [frame, ways]));
    else use(one, ways);
  }
  for (const [frame, ways] of late) if (!shown.has(frame)) shown.set(frame, new Set(ways));
  return { used, shown, grains };
}

/** What the last words of a name tell of a value: that it is a server, that it is some address, or that it is a key. */
const SERVER = /(?:^|[ _-])(?:ip|hosts?|hostname|domains?|servers?|gateways?|sockets?)[ _-]?(?:addr|address|ip|\d+)?$/,
  ADDRESS = /(?:^|[ _-])(?:urls?|api|endpoints?|addr|address)[ _-]?\d*$|^fetch\(\)$/,
  KEY =
    /(?:^|[ _-])(?:secret|password|passwd|pwd|token|(?:api|app|access|private|secret|sign)[ _-]?(?:key|secret|id))$/,
  /** The address of a file, as that of a picture, tells nothing of a server. What a server makes itself ends otherwise. */
  FILE = /^https?:\/\/[^/?#]+\/[^?#]*\.(?!(?:php|jsp|aspx?|cgi|do)\b)[a-z]\w{1,4}(?:[?#]|$)/i,
  wordsOf = name => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase();

/** The names under which data has the address of a server, or a key to one. */
export function secretsIn(value, name = '') {
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, one]) => secretsIn(one, Array.isArray(value) ? name : key));
  if (typeof value !== 'string') return [];
  const words = wordsOf(name),
    isServer =
      // A socket, and four numbers with a port, lead to a server whatever they are called. 127.0.0.1 is the player's own.
      /^wss?:\/\/./.test(value) ||
      /^(?:\w+:\/\/)?\d{1,3}(?:\.\d{1,3}){3}:\d{2,5}(?!\d)/.test(value) ||
      (SERVER.test(words) && /^(?!127\.)[\w-]+(?:\.[\w-]+)+(?::\d+)?(?:\/|$)/.test(value)) ||
      ((SERVER.test(words) || ADDRESS.test(words)) && /^https?:\/\/./.test(value) && !FILE.test(value)),
    isKey = KEY.test(words) && /^(?=\D*\d)\S{8,}$/.test(value);
  return isServer || isKey ? [name] : [];
}

/**
 * The same in a text, which may be data as well. What a table has goes by the head of its column or by what stands before it,
 * and what a list has by the word ahead of the sign, as in `server = …`. Only such a word is told as says so itself, since
 * any other may be secret.
 */
function secretsInText(text) {
  try {
    return secretsIn(JSON.parse(text.trim()));
  } catch {
    const rows = text.split(/\r?\n/).map(row => row.split(/[,;\t]/).map(cell => cell.trim().replace(/^"(.*)"$/, '$1'))),
      isKnown = name => [SERVER, ADDRESS, KEY].some(one => one.test(wordsOf(name))),
      // From the beginning of a word on, since data that is packed into one long word takes for ever otherwise.
      pairs = /(?<![\w.-])([\w.-]+)["']?\s*[=:]\s*["']?([^\s"'<>]+)/g;
    return rows.flatMap(row =>
      row.flatMap((cell, at) =>
        [
          [rows[0][at], cell],
          [row[at - 1], cell],
          ...Array.from(cell.matchAll(pairs), ([, name, value]) => [name, value]),
          ...cell.split(/[\s"'()<>=]+/).map(word => ['', word])
        ].flatMap(([name = '', value]) => secretsIn(value, isKnown(name) ? name : ''))
      )
    );
  }
}

/** Whether a file of data or words has the address of a server, or a key to one. One that cannot be read has none. */
export function holdsSecrets(file) {
  try {
    return secretsInText(fs.readFileSync(file, 'utf8')).length > 0;
  } catch {
    return false;
  }
}

/**
 * What a file of data says. The editor reads JSON5 as well, unless that was turned off: comments, names without quotes, and
 * a comma behind the last of a list. All of that is a value of JavaScript too.
 */
function dataIn(ts, file) {
  try {
    return readJson(file);
  } catch (error) {
    if (readJson(`${file}.meta`).userData.json5 === false) throw error;
    const source = ts.createSourceFile('data.ts', `(${fs.readFileSync(file, 'utf8')}\n)`, ts.ScriptTarget.Latest, true),
      words = new Map(Object.entries({ true: true, false: false, null: null, Infinity, NaN })),
      valueOf = node => {
        if (ts.isObjectLiteralExpression(node))
          return Object.fromEntries(node.properties.map(one => [one.name.text, valueOf(one.initializer)]));
        if (ts.isArrayLiteralExpression(node)) return node.elements.map(valueOf);
        if (ts.isStringLiteral(node)) return node.text;
        if (ts.isNumericLiteral(node)) return Number(node.text);
        if (ts.isPrefixUnaryExpression(node) && /^[-+]/.test(node.getText()))
          return valueOf(node.operand) * (node.operator === ts.SyntaxKind.MinusToken ? -1 : 1);
        if (!words.has(node.getText())) throw error;
        return words.get(node.getText());
      };
    if (source.parseDiagnostics.length || source.statements.length > 1) throw error;
    return valueOf(source.statements[0].expression.expression);
  }
}

/** A picture that lies turned by a quarter to the right, set upright. */
function upright({ width, height, data, colour }) {
  const made = Buffer.alloc(data.length);
  for (let y = 0; y < width; y++)
    for (let x = 0; x < height; x++) {
      const from = (x * width + width - 1 - y) * 4;
      data.copy(made, (y * height + x) * 4, from, from + 4);
    }
  return { width: height, height: width, data: made, colour };
}

/** Tells of an asset whether the file of another names it: by its id, or by the way to it from there. */
function namedIn(owner, { file }) {
  const text = [file, `${file}.meta`].map(one => fs.readFileSync(path.join(owner, one), 'utf8')).join('\n'),
    words = new Set(text.split(/["'<>\r\n]+/).flatMap(word => [word.trim().replace(/^\.\//, ''), word.split('@')[0]]));
  return one => words.has(one.id) || words.has(path.posix.relative(path.posix.dirname(file), one.file));
}

/** Where an asset is filled in, scene by scene. What a scene has from a prefab is told with that. */
const placesOf = (trees, id) =>
  trees.flatMap(({ file, root }) => {
    const isThere = ({ props }) => leavesOf(props).some(one => one?.asset === id),
      nodes = nodesOf(root).filter(node => !node.prefab && node.parts.some(isThere));
    return nodes.length ? [`${file} (${nodes.map(node => node.path).join(', ')})`] : [];
  });

/**
 * `web` is a build of the game for the web, if there is one: only that has the pictures and fonts that the editor brings
 * itself. `browser` opens one when a picture is met that is no PNG and has to be cut. `hard` are the slots of the pictures
 * that keep their hard edges where they are shown larger, and `version` is that of Cocos Creator.
 */
export async function takeCocosAssets({ ts, owner, web, assets, trees, out, projectId, say, browser, version }) {
  const readsMap = { owner, assets, version, say },
    /** Of a map that cannot be read, which is told of later, no picture is of use. */
    picturesIn = one => {
      const found = new Set();
      try {
        mapIn(readsMap, one, picture => {
          found.add(picture);
          return {};
        });
      } catch {
        return [];
      }
      return found;
    },
    { used, shown, grains } = usesOf({ owner, assets, trees, picturesIn }),
    problems = [],
    values = new Map(),
    refused = new Set();
  /** What keeps a file of data or words from coming along. What an error quotes may be secret, so it is not repeated. */
  const troubleOf = one => {
    const { file, kind } = one,
      at = path.join(owner, file);
    let names;
    try {
      if (kind === 'json') values.set(one, dataIn(ts, at));
      names = new Set(kind === 'json' ? secretsIn(values.get(one)) : secretsInText(fs.readFileSync(at, 'utf8')));
    } catch {
      return say(`${file} is no sound JSON, and was left behind.`, `${file} 不是完好的 JSON，没有带来。`);
    }
    const known = [...names].filter(Boolean);
    return (
      names.size &&
      say(
        `${file} keeps the address of a server or a key to one${known.length ? `, under ${known.join(', ')},` : ''} and was left behind. If the new game needs it, give it one of its own.`,
        `${file} 里写着服务器的地址或密钥${known.length ? `（${known.join('、')}）` : ''}，没有带来。新游戏要用时，请换成自己的。`
      )
    );
  };
  for (const one of used) {
    const trouble = /^(?:json|text)$/.test(one.kind) && troubleOf(one);
    if (!trouble) continue;
    used.delete(one);
    refused.add(one);
    problems.push(trouble);
  }

  const given = trees.flatMap(({ file, root }) => {
    const filled = nodesOf(root).flatMap(node => node.parts.filter(one => one.script)),
      names = new Set(filled.flatMap(one => secretsIn(one.props)));
    return names.size ? [`${file} (${[...names].join(', ')})`] : [];
  });
  if (given.length)
    problems.push(
      say(
        `In these scenes and prefabs the address of a server or a key to one is filled in for a script, and came along as it is: ${given.join('; ')}. Put your own there, and take out what has to stay secret.`,
        `这些场景和预制体里，给脚本填的值有服务器的地址或密钥，照原样带来了：${given.join('；')}。请换成自己的，要保密的先删掉。`
      )
    );

  const inShown = new Set([...shown.keys()].map(one => one.name)),
    plain = [...used].filter(one => /^(?:sound|font|json|text|particles)$/.test(one.kind) && !isBuiltIn(one)),
    /** The name of a slot of letters is that of their family as well, so it has to be a word of CSS. */
    wordOf = name =>
      name
        .replace(/[^\p{L}\p{N}_]+/gu, '-')
        .replace(/^-|-$/g, '')
        .replace(/^(?!\p{L})/u, 'font-'),
    /** A picture keeps its name, and what lies beside it under the same one gets another. */
    nameOf = ({ kind, name: own }) => {
      const name = kind === 'font' ? wordOf(own) : own;
      return /^(?:sound|font)$/.test(kind) && inShown.has(name) ? `${name}-${kind}` : name;
    },
    { slots, origins, data, texts, folder, names, homeOf, addSlot, ...made } = await takeAssets({
      ...{ owner, out, projectId, say },
      resources: {
        items: new Map(
          plain.map(one => [
            one.id,
            {
              ...{ name: nameOf(one), file: one.file, type: one.kind === 'particles' ? 'text' : one.kind },
              ...(one.kind === 'json' && { holds: 'data', value: values.get(one) })
            }
          ])
        ),
        lists: [{ base: 'assets/resources' }]
      }
    }),
    slotOf = new Map(Object.entries(origins).map(([id, { from }]) => [from, id])),
    slotsOf = kind => plain.filter(one => one.kind === kind).map(one => [one, slotOf.get(one.file)]);
  problems.push(...made.problems);

  const addresses = new Map(),
    addAddress = ({ load, bundle }, name) => {
      if (!load) return;
      const whole = (bundle === 'resources' ? '' : `${bundle}/`) + load,
        address = whole.replace(/\/spriteFrame$/, '');
      // A sound may lie beside a picture under the same name.
      addresses.set(addresses.has(address) ? whole : address, name);
    };
  for (const one of plain) addAddress(one, slotOf.get(one.file) ?? one.name);

  /**
   * The skeletons: each with the atlas that a node shows it with, and the armatures of it that are shown so. For one that
   * only code asks for, the atlas is found by the names.
   */
  const bones = [...used].filter(one => one.kind === 'bones' && !isBuiltIn(one)),
    fileOf = one => assets.at(one?.asset ?? '')?.file,
    worn = Map.groupBy(
      trees.flatMap(({ root }) => nodesOf(root).flatMap(node => node.parts.filter(isArmature))),
      ({ props }) => [fileOf(props.dragonAsset), fileOf(props.dragonAtlasAsset)].join('\n')
    ),
    carried = new Set(),
    actors = takeSkeletons({
      ...{ owner, projectId, say, problems, ofCocos: true },
      resources: {
        items: new Map(
          assets.all
            .filter(one => one.kind === 'bonesAtlas' && !isBuiltIn(one))
            .map(one => [one.id, { file: one.file, holds: 'bones-atlas' }])
        )
      },
      assets: {
        ...{ slots, origins, folder, names, homeOf, carried },
        armatures: bones.flatMap(({ file, name }) => {
          const all = [...worn]
            .map(([key, parts]) => ({ files: key.split('\n'), shown: parts.map(one => one.props.armatureName) }))
            .filter(({ files }) => files[0] === file && files[1]);
          return all.length
            ? all.map(({ files, shown }) => ({ file, name, atlases: [files[1]], shown }))
            : [{ file, name }];
        })
      }
    });
  for (const one of bones) {
    const actor = actors.find(({ from }) => from === one.file);
    if (actor) addAddress(one, actor.id);
  }

  /** Where the build for the web keeps what the editor brings. A font lies in a folder of its own there. */
  const builtIn = id => {
    const at = `assets/*/native/${id.slice(0, 2)}/${id}*`,
      place = web && fs.globSync([at, `${at}/*`], { cwd: web }).find(one => isFile(path.join(web, one)));
    return place && path.join(web, place);
  };
  const pictures = new Map(),
    /** Pictures get their addresses after the maps: the short one is that of the map where both have the same name. */
    late = [];
  let open = {};
  /** The dots of a picture. The parts of a large one come one after the other. */
  const dotsOf = async file => {
    if (open.file !== file) open = { file, dots: await readPicture(file, browser) };
    return open.dots;
  };
  for (const [one, ways] of [...shown].sort(([a], [b]) => (`${a.file} ${a.name}` < `${b.file} ${b.name}` ? -1 : 1))) {
    const source = (one.frame && assets.at(one.frame.picture)) ?? one,
      file = isBuiltIn(source) ? builtIn(source.id) : path.join(owner, source.file),
      isAlone = one.file === source.file,
      // One that nothing can measure gets a single clear dot.
      full = (!one.frame && file && pictureSize(file)) || [1, 1],
      { raw, size, trim, offset, border, rotated } = one.frame ?? { raw: full, size: full, offset: [0, 0], border: [] },
      isTrimmed = raw.join() !== size.join(),
      isCut = ways.has('cut') || ways.has('sliced'),
      slice = ways.has('sliced') && border.some(Boolean) && border;

    /** The file of a slot: with the blank sides, or without them. */
    const fileOf = async (isWhole, [width, height]) => {
      const drawn = value => encodePng({ width, height, data: Buffer.alloc(width * height * 4, value) });
      // White, to be coloured by whoever shows it.
      if (source.file.endsWith('/default_sprite_splash.png')) return ['drawn', '.png', drawn(255)];
      try {
        if (!file) throw new Error(say('Only a build for the web has this picture.', '只有网页版里才有这张图。'));
        const bytes = fs.readFileSync(file);
        if (isAlone && pictureKind(bytes) && (isWhole || !isTrimmed)) return ['copied', pictureKind(bytes), bytes];
        const dots = await dotsOf(file),
          [x, y] = trim ?? [0, 0],
          [wide, high] = size,
          part = rotated
            ? upright(cutPicture(dots, { x, y, width: high, height: wide }))
            : cutPicture(dots, { x, y, width: wide, height: high }),
          toX = Math.round((raw[0] - wide) / 2 + offset[0]),
          toY = Math.round((raw[1] - high) / 2 - offset[1]),
          back = { x: 0, y: 0, width: wide, height: high, toX, toY, fullWidth: raw[0], fullHeight: raw[1] };
        return ['cut', '.png', encodePng(isWhole ? cutPicture(part, back) : part)];
      } catch (error) {
        problems.push(
          `${source.file}: ${error.message}${say(' Its slot is empty. Put the right picture there.', '这里留了一张空图，请换上对的。')}`
        );
        return ['missing', '.png', drawn(0)];
      }
    };
    const register = async (name, isWhole) => {
      const measures = isWhole ? raw : size,
        [how, extension, bytes] = await fileOf(isWhole, measures),
        place = names(homeOf(one.file.replace(/^db:\/\//, '')), name, extension),
        notes = [
          `${measures.join('x')}. `,
          isAlone
            ? say(`${one.file} of the original.`, `原作的 ${one.file}。`)
            : say(`${one.name} on ${one.file} of the original.`, `原作 ${one.file} 里的 ${one.name}。`),
          isTrimmed &&
            (isWhole
              ? say(' It has blank sides, with which it is shown.', ' 四周留着空白，显示时算在内。')
              : say(' Its blank sides are cut off.', ' 已经去掉四周的空白。')),
          slice && !isWhole && borderNote(slice, say),
          one.isHard && say(' Its edges stay hard where it is shown larger.', ' 放大时边缘保持硬边，不做平滑。')
        ];
      fs.mkdirSync(path.dirname(path.join(folder, place)), { recursive: true });
      fs.writeFileSync(path.join(folder, place), bytes);
      checkPicture(one.file, ...measures, problems, say);
      const id = addSlot({
        ...{ name, kind: 'sprite2d', file: place, prompt: notes.filter(Boolean).join('') },
        ...{ from: isAlone ? one.file : `${source.file}#${one.name}`, made: how }
      });
      return { id, width: measures[0], height: measures[1] };
    };

    // One that is only ever shown with its blank sides needs no second form.
    const picture = {
      ...(await register(one.name, !isCut)),
      ...(isCut && isTrimmed && ways.has('whole') && { whole: await register(`${one.name}-whole`, true) }),
      offset: isCut ? [offset[0], 0 - offset[1]] : [0, 0],
      ...(slice && { slice }),
      ...(one.isHard && { isHard: true })
    };
    pictures.set(one.id, picture);
    if (isAlone) pictures.set(source.id, picture);
    late.push([one, picture.id]);
  }

  /** The maps by the ids of their assets: each with its slot, its size and the names, kinds and sizes of its layers. */
  const maps = new Map();
  for (const one of [...used].filter(isMap)) {
    const place = names(homeOf(one.file), one.name, '.json');
    try {
      const { map, notes, files } = mapIn(readsMap, one, picture => {
          const { whole, ...own } = pictures.get(picture.id),
            { id, width, height } = whole ?? own,
            { file } = slots.find(slot => slot.id === id);
          return { slot: id, address: path.posix.relative(path.posix.dirname(`assets/${place}`), file), width, height };
        }),
        layers = map.layers.filter(({ type }) => type !== 'group'),
        sizes = sizesIn(map),
        listed = layers.map(({ name }) => `\`${name}\``).join(say(', ', '、'));
      fs.mkdirSync(path.dirname(path.join(folder, place)), { recursive: true });
      fs.writeFileSync(path.join(folder, place), mapText(map));
      const id = addSlot({
        ...{ name: inShown.has(one.name) ? `${one.name}-map` : one.name, kind: 'sprite2d', file: place },
        ...{ from: one.file, made: 'converted' },
        prompt: say(
          `${map.width}x${map.height} cells. ${one.file} of the original, as Tiled exports it to JSON. Its layers from the lowest to the highest: ${listed}.`,
          `${map.width}x${map.height} 格。原作的 ${one.file}，转成了 Tiled 导出的 JSON 格式。图层从下到上：${listed}。`
        )
      });
      maps.set(one.id, {
        ...{ id, from: one.file, size: sizes.map },
        layers: layers.map(({ name, type, visible }, i) => ({ name, type, visible, size: sizes.layers[i] }))
      });
      for (const file of files) carried.add(file);
      problems.push(...notes.map(note => `${one.file}: ${note}`));
      addAddress(one, id);
    } catch (error) {
      problems.push(
        say(`${one.file} was not turned into a map: ${error.message}`, `${one.file} 没有转成地图：${error.message}`)
      );
    }
  }
  for (const [one, id] of late) addAddress(one, id);

  const fonts = {};
  for (const one of [...used].filter(isLetters)) {
    const { picture, atlasName, fontSize, fontDefDictionary = {} } = lettersOf(owner, assets, one),
      sheet = pictures.get(picture?.id);
    if (!sheet || !fontSize) {
      problems.push(
        say(
          `${one.file} was left behind: the editor has no picture for it, or no characters.`,
          `${one.file} 没有带来：它在编辑器里就没有配好图，或者没有字。`
        )
      );
      continue;
    }
    const frames = Object.entries(fontDefDictionary).map(([code, { rect, xOffset, yOffset, xAdvance }]) => [
      String.fromCodePoint(code),
      {
        ...{ x: rect.x, y: rect.y, w: rect.width, h: rect.height, offX: xOffset, offY: yOffset },
        ...{ sourceW: xAdvance, sourceH: yOffset + rect.height }
      }
    ]);
    fonts[one.name] = {
      picture: (sheet.whole ?? sheet).id,
      data:
        one.kind === 'bitmapFont'
          ? fs.readFileSync(path.join(owner, one.file), 'utf8')
          : { file: atlasName, frames: Object.fromEntries(frames) },
      size: fontSize
    };
    addAddress(one, one.name);
  }

  const faces = Object.fromEntries(slotsOf('font').map(([one, id]) => [one.name, id]));
  for (const one of [...used].filter(one => isBuiltIn(one) && /^(?:font|bitmapFont)$/.test(one.kind))) {
    const file = one.kind === 'font' && builtIn(one.id),
      name = path.basename(one.file);
    if (file) {
      // The stage of Wing gives out no `.ttf` as it is.
      const place = names(homeOf(one.file.replace(/^db:\/\//, '')), one.name, '.bin');
      fs.mkdirSync(path.dirname(path.join(folder, place)), { recursive: true });
      fs.copyFileSync(file, path.join(folder, place));
      faces[one.name] = addSlot({
        ...{ name: one.name, kind: 'sprite2d', file: place, from: one.file, made: 'copied' },
        prompt: say(`${name}, a font that the editor of Cocos brings.`, `Cocos 编辑器自带的字体 ${name}。`)
      });
      continue;
    }
    const places = placesOf(trees, one.id).join('; ');
    problems.push(
      (one.kind === 'font'
        ? say(
            `${name} is a font that the editor of Cocos brings. Only a build for the web has its file, and none was found, so its words are in Arial for now. Make a build for the web in Cocos Creator and bring the game over again to have it.`,
            `${name} 是 Cocos 编辑器自带的字体，只有网页版里才有它的文件，这次没有找到，用它的文字先显示成 Arial。用 Cocos Creator 构建一份网页版，再导入一次，它就会带来。`
          )
        : say(
            `${name} is a font of pictures that the editor of Cocos brings, and it cannot be brought along yet, so its words are in Arial for now.`,
            `${name} 是 Cocos 编辑器自带的图片字，还不能自动带来，用它的文字先显示成 Arial。`
          )) + (places && say(` They stand here: ${places}`, `这些文字在：${places}`))
    );
  }

  const isGameFile = one => !/^(?:script|scene|prefab|clip)$/.test(one.kind) && !one.file.endsWith('.pac'),
    taken = new Set([
      ...carried,
      ...[...used, ...shown.keys()].flatMap(one => [one.file, assets.at(one.frame?.picture ?? '')?.file])
    ]),
    strange = [...used].filter(
      one =>
        /^(?:map|spine|bones|bonesAtlas|material|effect|model|other)$/.test(one.kind) &&
        !carried.has(one.file) &&
        !isBuiltIn(one) &&
        !isSheet(one)
    ),
    // What a map or a material is made of, and what that is made of in turn.
    behind = new Set(strange);
  for (const one of behind) {
    const said = namedIn(owner, one);
    for (const other of assets.all.filter(isGameFile)) if (said(other)) behind.add(other);
  }
  const filesOf = list => [...new Set(list.map(one => one.file))],
    needed = filesOf([...behind]).filter(file => !taken.has(file));
  if (strange.length)
    problems.push(
      say(
        `The game uses these, and nothing here takes them over. They have to be made anew: ${filesOf(strange).join(', ')}${needed.length ? `. They are made of these, which stayed behind as well: ${needed.join(', ')}` : ''}`,
        `这些文件游戏里用到了，但还不能自动带来，要重新做：${filesOf(strange).join('、')}${needed.length ? `。重做时会用到这些文件，也没有带来：${needed.join('、')}` : ''}`
      )
    );
  // No reason was given yet why the others stay behind.
  const told = new Set([...taken, ...needed, ...filesOf([...refused])]),
    left = filesOf(assets.all.filter(isGameFile)).filter(file => !told.has(file)),
    hard = [...pictures.values()].filter(one => one.isHard).flatMap(one => [one.id, one.whole?.id ?? one.id]);
  return {
    ...{
      slots,
      origins,
      pictures,
      hard: [...new Set(hard)].sort(),
      fonts,
      faces,
      actors,
      maps
    },
    sounds: new Map(slotsOf('sound').map(([one, id]) => [one.id, id])),
    // What the file of a particle system is called in `texts`, and the id of its picture.
    particles: new Map(
      [...grains].map(([id, { file, picture }]) => [
        id,
        { text: file.name, picture: picture && (assets.at(`${picture.id}@f9941`) ?? picture).id }
      ])
    ),
    data: data.map(({ name, value, from }) => ({ name, value, file: from })),
    ...{ texts, addresses: Object.fromEntries([...addresses].sort(([a], [b]) => (a < b ? -1 : 1))) },
    ...{ left, problems }
  };
}
