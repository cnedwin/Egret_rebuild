// SPDX-License-Identifier: Apache-2.0
/**
 * The assets of a Cocos project by the ids that its scenes, prefabs and clips call them by. Beside every file lies a
 * `.meta` with its id, its kind and what the editor knows of it: how a picture is trimmed, where its borders are.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isFile } from '../../classic-project.mjs';
import { bundleOf, metasIn } from './project.mjs';

/** What the importer of a file makes of it. */
const KINDS = {
  ...{ image: 'picture', 'sprite-frame': 'frame', 'audio-clip': 'sound', 'ttf-font': 'font' },
  ...{ 'bitmap-font': 'bitmapFont', 'label-atlas': 'labelAtlas', prefab: 'prefab', scene: 'scene' },
  ...{ 'animation-clip': 'clip', json: 'json', text: 'text', 'tiled-map': 'map', 'spine-data': 'spine' },
  ...{ dragonbones: 'bones', 'dragonbones-atlas': 'bonesAtlas', particle: 'particles', material: 'material' },
  ...{ effect: 'effect', 'effect-header': 'effect', typescript: 'script', javascript: 'script' }
};
const kindOf = importer => (/^(?:gltf|fbx)/.test(importer) ? 'model' : (KINDS[importer] ?? 'other'));

/** Borders, from the left, the top, the right and the bottom. */
const NONE = [0, 0, 0, 0],
  ROUND = [12, 12, 12, 12],
  WIDE = [13, 13, 13, 13],
  FLAT = [10, 4, 10, 4],
  TALL = [4, 10, 4, 10];

/**
 * What the editor brings itself and puts on new buttons, lists and the like, and its own fonts. No project holds it, and it
 * has the same ids in every 3.8. A picture has its size, its borders and, where its sides are blank, what is left without
 * them.
 */
const BUILT_IN = [
  ['7d8f9b89-4fd1-4c9f-a3ab-38ec7cded7ca', 'default_ui/default_sprite_splash.png', [2, 2]],
  ['57520716-48c8-4a19-8acf-41c9f8777fb0', 'default_ui/default_sprite.png', [40, 40], NONE, [0, 2, 40, 36]],
  ['20835ba4-6145-4fbc-a58a-051ce700aa3e', 'default_ui/default_btn_normal.png', [40, 40], ROUND],
  ['544e49d6-3f05-4fa8-9a9e-091f98fc2ce8', 'default_ui/default_btn_pressed.png', [40, 40], ROUND],
  ['951249e0-9f16-456d-8b85-a6ca954da16b', 'default_ui/default_btn_disabled.png', [40, 40], ROUND],
  ['bd1bcaba-bd7d-4a71-b143-997c882383e4', 'default_ui/default_editbox_bg.png', [40, 40], ROUND],
  ['b730527c-3233-41c2-aaf7-7cdab58f9749', 'default_ui/default_panel.png', [20, 20], [8, 8, 8, 8]],
  ['24a704da-2867-446d-8d1a-5e920c75e09d', 'default_ui/default_progressbar.png', [30, 15], FLAT],
  ['9fd900dd-221b-4f89-8f2c-fba34243c835', 'default_ui/default_progressbar_bg.png', [60, 15], FLAT],
  ['0da256a2-21f6-481b-90b6-d3643a09179b', 'default_ui/default_scrollbar.png', [30, 15]],
  ['28765e2f-040a-4c65-8e8c-f9d0bb79d863', 'default_ui/default_scrollbar_bg.png', [30, 15], FLAT],
  ['afc47931-f066-46b0-90be-9fe61f213428', 'default_ui/default_scrollbar_vertical.png', [15, 30], TALL],
  ['ffb88a8f-af62-48f4-8f1d-3cb606443a43', 'default_ui/default_scrollbar_vertical_bg.png', [15, 30], TALL],
  ['f12a23c4-b924-4322-a260-3d982428f1e8', 'default_ui/default_radio_button_off.png', [32, 32], WIDE, [3, 3, 26, 26]],
  ['45828f25-b50d-4c52-a591-e19491a62b8c', 'default_ui/default_radio_button_on.png', [32, 32], NONE, [1, 1, 30, 30]],
  ['11bdc4b0-64a8-4eb7-a2a7-9fb9e233e977', 'default_ui/default_toggle_normal.png', [28, 28]],
  ['a04e994f-ee49-47b6-9d08-2f59e3773fcc', 'default_ui/default_toggle_pressed.png', [28, 28]],
  ['158e7e52-3220-4cd7-9694-713e0e6e8278', 'default_ui/default_toggle_checkmark.png', [28, 28], NONE, [4, 5, 20, 18]],
  ['24c419ea-63a8-4ea1-a9d0-7fc469489bbc', 'default_ui/atom.png', [31, 31]],
  ['86f25d5c-9de5-454f-a5f9-ee16603e6701', 'default_ui/atom.plist'],
  ['e17b4526-57a2-48d3-acc9-cf09f30aa138', 'default_ui/atom_new.plist'],
  ['0835f102-5471-47a3-9a76-01c07ac9cdb2', 'default_fonts/builtin-freetype/OpenSans-Regular.ttf'],
  ['0ed97c56-390e-4dd1-96b7-e7f2d93a98ed', 'default_fonts/builtin-freetype/OpenSans-Italic.ttf'],
  ['b5475517-23b9-4873-bc1a-968d96616081', 'default_fonts/builtin-freetype/OpenSans-Bold.ttf'],
  ['b23391b6-52eb-46a6-8da1-6244d9d315fb', 'default_fonts/builtin-freetype/OpenSans-BoldItalic.ttf'],
  ['5716f722-8eba-466c-980d-652f561353d8', 'default_fonts/builtin-bitmap/OpenSans-Regular.fnt'],
  ['92c25386-f55c-4016-b204-6ef59b156340', 'default_fonts/builtin-bitmap/OpenSans-Italic.fnt'],
  ['87c7bea4-faed-46d2-b01d-8d3f4dfb4666', 'default_fonts/builtin-bitmap/OpenSans-Bold.fnt'],
  ['0e4dafe1-3c4f-4c6c-a771-ee17c40bba6f', 'default_fonts/builtin-bitmap/OpenSans-BoldItalic.fnt'],
  ['e9aa9a3e-5b2b-4ac7-a2c7-073de2b2b24f', 'default_materials/ui-base-material.mtl'],
  ['fda095cb-831d-4601-ad94-846013963de8', 'default_materials/ui-sprite-material.mtl'],
  ['efe8e2a3-eace-427b-b4f1-cb8a937ec77d', 'default_materials/ui-sprite-gray-material.mtl'],
  ['f92806d7-1768-443f-afe8-12bcde84d0f0', 'default_materials/ui-sprite-alpha-sep-material.mtl'],
  ['dd3a144d-ab7f-41f0-82b8-2e43a090d496', 'default_materials/ui-sprite-gray-alpha-sep-material.mtl'],
  ['50f4348b-c883-4e2f-8f11-ce233b859fa1', 'default_materials/ui-alpha-test-material.mtl'],
  ['f0416e68-0200-4b77-a926-4f9d16e494da', 'default_materials/ui-graphics-material.mtl'],
  ['b5d6115f-0370-4d7c-aad3-c194cc71cf98', 'default_materials/default-spine-material.mtl'],
  ['8bbdbcdd-5cd4-4100-b6d5-b7c9625b6107', 'default_materials/default-clear-stencil.mtl'],
  ['ade8a15a-dcca-4b3c-84c6-f6476ac875bb', 'default_materials/default-sprite-renderer-material.mtl'],
  ['c0143906-9aed-447e-9436-2ae8512d1b6e', 'default_materials/default-particle-material.mtl'],
  ['ea7478b0-408d-4052-b703-f0d2355e095f', 'default_materials/particle-add.mtl'],
  ['60f7195c-ec2a-45eb-ba94-8955f60e81d0', 'effects/for2d/builtin-sprite.effect'],
  ['6ef1defe-7997-477a-9b35-c18859ff8066', 'effects/for2d/builtin-sprite-renderer.effect'],
  ['c27215d8-6835-4b68-bfbb-bdeac6100c04', 'effects/for2d/builtin-spine.effect'],
  ['1c02ae6f-4492-4915-b8f8-7492a3b1e4cd', 'effects/internal/builtin-graphics.effect'],
  ['a3cd009f-0ab0-420d-9278-b9fdab939bbc', 'effects/builtin-unlit.effect'],
  ['d1346436-ac96-4271-b863-1f4fdead95b0', 'effects/particles/builtin-particle.effect']
];
const ENDINGS = {
  ...{ png: 'picture', ttf: 'font', fnt: 'bitmapFont' },
  ...{ plist: 'particles', mtl: 'material', effect: 'effect' }
};

const builtIn = new Map();
for (const [id, file, raw = [], border = NONE, [x, y, ...size] = [0, 0, ...raw]] of BUILT_IN) {
  const [name, ending] = path.basename(file).split('.'),
    whole = { id, file: `db://internal/${file}`, kind: ENDINGS[ending], name, bundle: 'internal' },
    // What is blank of them is as wide on one side as on the other.
    frame = { picture: id, raw, size, trim: [x, y], offset: [0, 0], rotated: false, border };
  builtIn.set(id, whole);
  if (ending === 'png') builtIn.set(`${id}@f9941`, { ...whole, id: `${id}@f9941`, kind: 'frame', frame });
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * An id written out in full. The short forms keep the first two or five digits, and write every three of the others as
 * two letters.
 */
export function fullId(id) {
  const [short, ...part] = id.split('@');
  if (short.length !== 22 && short.length !== 23) return id;
  const kept = short.length === 22 ? 2 : 5;
  let digits = short.slice(0, kept);
  for (let at = kept; at < short.length; at += 2)
    digits += ((LETTERS.indexOf(short[at]) << 6) | LETTERS.indexOf(short[at + 1])).toString(16).padStart(3, '0');
  return [digits.replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-'), ...part].join('@');
}

const withoutEnding = file => file.replace(/\.[^./]+$/, '');

const QUOTED = /"(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'|`(?:\\[^]|[^`\\])*`/,
  /** A pattern stands where a value can. Behind a name, a number or a bracket that closes, the stroke divides. */
  PATTERN =
    /(?<=(?:^|[-([{,;:=?!&|+*%~^<>}]|\b(?:return|typeof|case))\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\[\n])+\//,
  COMMENT = new RegExp(`(${QUOTED.source}|${PATTERN.source})|/\\*[^]*?\\*/|//.*`, 'gm');
/** The text of a script without its comments. What only looks like one, as in `'image/*'`, stays. */
export const withoutComments = text => text.replace(COMMENT, (_, kept = '') => kept);

/** The class of a script that can be put on a node. A file has one of them, and may have what it needs ahead of it. */
function classIn(file) {
  const own = path.basename(withoutEnding(file)),
    text = withoutComments(fs.readFileSync(file, 'utf8')),
    made = [...text.matchAll(/@(?:\w+\.)?ccclass\b[^]*?\bclass\s+([\w$]+)([^{]*\bextends\b)?/g)]
      .filter(one => one[2])
      .map(one => one[1]);
  return made.includes(own) ? own : (made.at(-1) ?? own);
}

/**
 * A name for each place that none of the others has: its last part, with as many of the folders ahead as it takes to tell
 * it from them, and with the ending of the file where even that does not help.
 */
function namesOf(places) {
  const all = places.map(place => ({
      place,
      parts: [...withoutEnding(place).split('/'), path.extname(place).slice(1)],
      length: 1
    })),
    nameOf = ({ parts, length }) => (length < parts.length ? parts.slice(-1 - length, -1) : parts).join('-');
  for (;;) {
    const same = [...Map.groupBy(all, one => nameOf(one).toLowerCase()).values()]
      .filter(group => group.length > 1)
      .flat()
      .filter(one => one.length < one.parts.length);
    if (!same.length) return new Map(all.map(one => [one.place, nameOf(one)]));
    for (const one of same) one.length++;
  }
}

/**
 * How a small picture is cut out of the one that holds it. One that is `rotated` lies there turned by a quarter to the
 * right, so that its height goes from left to right, and `size` has it upright.
 */
const frameOf = one => ({
  picture: one.imageUuidOrDatabaseUri.replace(/@\w+$/, ''),
  raw: [one.rawWidth, one.rawHeight],
  size: [one.width, one.height],
  trim: [one.trimX, one.trimY],
  offset: [one.offsetX, one.offsetY],
  rotated: one.rotated === true,
  border: [one.borderLeft, one.borderTop, one.borderRight, one.borderBottom]
});

/** Whether a picture keeps its hard edges where it is shown larger, as one that was drawn dot by dot does. */
const staysHard = texture => texture?.magfilter === 'nearest';

/** Every asset of a project, and how to find one by what the game calls it. */
export function readAssets({ root, roots, bundles }) {
  const all = [],
    /** The pictures that stay hard, the folders that a build makes a sheet of, with whether that does, and what is on none. */
    hard = new Set(),
    sheets = new Map(),
    loose = new Set(),
    problems = [];
  for (const { file, meta } of metasIn(root, roots, problems)) {
    if (meta.importer === 'directory') continue;
    if (!isFile(path.join(root, file))) {
      problems.push([`${file} is missing, though its .meta is there.`, `${file} 不见了，只剩下它的 .meta 文件。`]);
      continue;
    }
    const bundle = bundleOf(bundles, file),
      add = ({ importer, load, ...one }) =>
        all.push({
          ...{ file, kind: kindOf(importer), ...one },
          ...(bundle && { load: withoutEnding(load).slice(bundle.folder.length + 1) }),
          bundle: bundle?.name ?? 'main'
        });
    // Until all of them are known, each has the place where it stands for a name.
    add({ id: meta.uuid, importer: meta.importer, name: file, load: file });
    if (file.endsWith('.pac')) sheets.set(path.posix.dirname(file), staysHard(meta.userData?.textureSetting));
    for (const [part, { importer, name, userData }] of Object.entries(meta.subMetas ?? {})) {
      const id = `${meta.uuid}@${part}`,
        load = `${withoutEnding(file)}/${name}`,
        inside = load + path.extname(file);
      if (importer === 'sprite-frame') {
        add({ id, importer, name: meta.importer === 'image' ? file : inside, load, frame: frameOf(userData) });
        if (!userData.packable) loose.add(id);
      }
      // The texture of a picture is the picture.
      else if (importer !== 'texture') add({ id, importer, name: inside, load });
      else if (staysHard(userData)) hard.add(meta.uuid);
    }
  }
  for (const one of all) {
    // What a build puts on a sheet is drawn as that says: the one in its folder, or else the next one around it.
    let at = one.kind === 'frame' && !loose.has(one.id) ? path.posix.dirname(one.file) : '.';
    while (at !== '.' && !sheets.has(at)) at = path.posix.dirname(at);
    if (sheets.get(at) ?? hard.has(one.frame?.picture ?? one.id)) one.isHard = true;
  }
  for (const group of Map.groupBy(all, one => (one.kind === 'frame' ? 'picture' : one.kind)).values()) {
    const names = namesOf([...new Set(group.map(one => one.name))]);
    for (const one of group) one.name = names.get(one.name);
  }

  const byId = new Map(all.map(one => [one.id, one])),
    byLoad = Map.groupBy(
      all.filter(one => one.load),
      one => `${one.bundle}:${one.load}`
    );
  const at = id => {
    const full = fullId(id).replace(/@6c48a$/, '');
    return byId.get(full) ?? builtIn.get(full);
  };
  return {
    at,
    script(type) {
      const found = at(type);
      return found?.kind === 'script'
        ? { file: found.file, class: classIn(path.join(root, found.file)), id: found.id }
        : undefined;
    },
    load(asked, bundle = 'resources') {
      const place = `${bundle}:${asked.replace(/^\.?\//, '')}`,
        picture = byLoad.get(place.replace(/\/texture$/, ''))?.filter(one => one.kind === 'picture');
      return byLoad.get(place) ?? picture ?? [];
    },
    all,
    problems
  };
}
