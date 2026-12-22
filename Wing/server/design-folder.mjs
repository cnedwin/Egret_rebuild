// SPDX-License-Identifier: Apache-2.0
/**
 * What a game was agreed to be before it was built, in its `design/` folder: the page the creator read and settled
 * (`brief.md`), the screen they chose it to look like, and the pictures they gave. It lies in the game's folder from
 * the first turn of its making, so that a build Wing was closed during still has it, and every later milestone, the
 * reviewer and a game made anew are shown the same pictures.
 *
 * None of it is the game's art. The pictures a creator attached had been written into `assets/`, the first of them put
 * into the main character's slot, and they shipped with the game; nothing exports this folder.
 *
 * What a picture is for is the name of its file: whoever takes the folder up later needs nothing else to tell.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { writeFileDurable } from './durable-file.mjs';
import { projectBytes } from './project/commit.mjs';

/** The folder of a game that holds what was settled before it was built. */
export const DESIGN_DIR = 'design';

/** The page the creator read before the game was built, as a file of `design/`. */
export const BRIEF_FILE = 'brief.md';

/** The design document a guided creation settled, as a file of `design/`. */
export const DESIGN_DOC_FILE = 'design-doc.md';

/** The pictures of the folder, by their extension. A guided creation without an image service has its AI draw SVGs. */
const PICTURE_FILE = /\.(?:png|jpe?g|webp|svg)$/i;

/**
 * What a creator may say a picture they gave is for: the art style to draw in, someone or something to draw, how the
 * screen is laid out and played, or the picture itself in the game. Without a word of it the picture is a `reference`.
 */
export const PICTURE_USES = ['style', 'subject', 'layout', 'asset'];

/** What the picture of the frame a creator marked is for, among those they attached (`canvas-marks.mjs`). */
export const MARKED_FRAME = 'marked';

/**
 * What each picture is to whoever builds the game, in the order they are shown: what the creator chose for this game
 * first, what they only gave last. `judged` marks those a reviewer holds the game to. A screen the creator never chose
 * is none of them, nor is a photo of their cat, which the game is not to look like. `short` says the same in a few
 * words, for each milestone's request and for a writer that is shown the pictures alone.
 */
const PICTURES = [
  {
    name: /^look$/,
    judged: true,
    what: 'the screen the creator chose for this game. In play the game looks like it: its framing, the size of things, its colours, light and finish. It is a target, not a layout to copy to the pixel, and the interface comes from design.md',
    short: 'the screen the creator chose: in play the game looks like it'
  },
  {
    name: /^style(?:-\d+)?$/,
    judged: true,
    what: 'the art style the creator chose: every picture of the game is drawn in it, and what this one shows stays out of the game',
    short: 'the art style the creator chose: draw in it, and leave out what it shows'
  },
  {
    name: /^hero$/,
    judged: true,
    what: 'the main character as the creator settled it: its build, face, outfit and colours',
    short: 'the main character as the creator settled it'
  },
  {
    name: /^cast$/,
    judged: true,
    what: 'the other main characters as the creator settled them',
    short: 'the other main characters as the creator settled them'
  },
  {
    name: /^subject-\d+$/,
    what: "a picture the creator gave of someone or something in the game. Draw it in the game's own style, so that whoever knows it recognises it by its build, its colours and its marks",
    short: "someone or something in the game: draw it in the game's own style, so that it is recognised"
  },
  {
    name: /^asset-\d+$/,
    what: "a picture the creator wants in the game as it is. Copy it into `assets/` and give it a slot, the main character's unless their words say what it is",
    short: 'a picture the creator wants in the game as it is'
  },
  {
    name: /^layout-\d+$/,
    what: 'a picture the creator gave for how a game plays and is laid out. Take where things stand and how the screen is divided, and leave its art, characters, names and words',
    short: 'how the screen is divided and where things stand: take that, and none of its art, characters or words'
  },
  {
    name: /^mood$/,
    what: 'a screen of another game the creator picked for its mood. Take its colours, light and atmosphere only, and none of its content, characters, layout or rules',
    short: 'a mood: take its colours, light and atmosphere, and nothing it shows'
  },
  {
    name: /^reference-\d+$/,
    what: "a picture the creator gave. Take from it what the creator's words point at; where they say nothing of it, take its look",
    short: 'a picture the creator gave: take from it what their words point at, or else its look'
  },
  {
    name: /^look-draft$/,
    what: "a screen drawn for this game that the creator has not chosen. Take it as a direction for the framing, the colours and the light; the creator's words and design.md count over it",
    short:
      'a screen drawn for this game that the creator has not chosen: a direction, over which their words and design.md count'
  }
];

/**
 * The names of the files in the design folder of the game in `dir`. Where a link to a folder elsewhere on the computer
 * stands in its place, what lies there is none of the game's.
 */
function designNames(dir) {
  const folder = path.join(dir, DESIGN_DIR);
  try {
    if (!fs.lstatSync(folder).isDirectory()) return [];
    const entries = fs.readdirSync(folder, { withFileTypes: true });
    return entries.filter(entry => entry.isFile() && !entry.name.startsWith('.')).map(entry => entry.name);
  } catch {
    return [];
  }
}

/**
 * The pictures of a game's design folder, each as `{ name, file, path, what, short, judged, number }`: its name without
 * the extension, its path from the game's folder, where it is, what it is to the agent, whole and in a few words,
 * whether a reviewer holds the game to it, and which it is of several of one kind, 0 for the only one. In the order of
 * `PICTURES`, those of one kind by their number; empty without any.
 */
export function designPictures(dir) {
  const pictures = designNames(dir)
    .filter(name => PICTURE_FILE.test(name))
    .map(file => {
      const name = path.basename(file, path.extname(file)).toLowerCase();
      const at = PICTURES.findIndex(picture => picture.name.test(name));
      return { name, at, file: `${DESIGN_DIR}/${file}`, path: path.join(dir, DESIGN_DIR, file) };
    })
    .filter(picture => picture.at >= 0)
    .sort((a, b) => a.at - b.at || a.name.localeCompare(b.name, 'en', { numeric: true }));
  return pictures.map(({ at, ...picture }) => ({
    ...picture,
    what: PICTURES[at].what,
    short: PICTURES[at].short,
    judged: Boolean(PICTURES[at].judged),
    number: pictures.filter(other => other.at === at).length > 1 ? Number(/-(\d+)$/.exec(picture.name)?.[1] ?? 0) : 0
  }));
}

/**
 * The pictures of `designPictures` that are shown again at each milestone and to the reviewer: the first `most`, and
 * the SVGs a guided creation settled beside them. No agent is handed an SVG as a picture, so it takes no other's place;
 * one that can open files reads it.
 */
export function picturesShown(dir, most) {
  const pictures = designPictures(dir);
  const drawn = ({ file }) => /\.svg$/i.test(file);
  const first = pictures.filter(picture => !drawn(picture)).slice(0, most);
  return pictures.filter(picture => first.includes(picture) || (drawn(picture) && picture.judged));
}

/**
 * The pictures of `designPictures` as an agent is told of them, one a line, with how they are used: what the creator
 * settled the game to look like, and what it only goes by. A draft nobody had chosen and a photo given for its layout
 * had been told as what the creator settled. '' without any.
 */
export function designPicturesText(pictures) {
  if (!pictures.length) return '';
  const lines = some => some.map(picture => `- \`${picture.file}\`: ${picture.what}.`);
  const settled = pictures.filter(picture => picture.judged);
  const given = pictures.filter(picture => !picture.judged);
  return [
    ...(settled.length
      ? ['What the creator settled this game to look like. Look at each picture:', ...lines(settled)]
      : []),
    ...(given.length
      ? ['Pictures to go by, which settle nothing by themselves. Look at each one:', ...lines(given)]
      : []),
    "They are for reference, not the game's art. Draw the game's own pictures into `assets/`, and copy a picture into `assets/` only if its line explicitly calls for it. Never copy a reference, even under a different name."
  ].join('\n');
}

/** The pictures of `designPictures` in a few words each, one a line, for the request of a milestone. */
export const pictureLines = pictures => pictures.map(picture => `- \`${picture.file}\`: ${picture.short}.`).join('\n');

/**
 * What a writer that is shown pictures and cannot open the game's folder is told of them, in the order it gets them:
 * each as `{ file, use }`, the name it is handed under and what it is for, one of `PICTURE_USES` or `MARKED_FRAME`; a
 * picture of a design folder says that by its name. It had been told only how many there were, not which to draw and
 * which to go by. '' without any.
 */
export function attachedPicturesText(pictures) {
  if (!pictures.length) return '';
  const said = ({ file, use }) => {
    if (use === MARKED_FRAME) return 'the frame of the game the creator marked: the marks show what they mean';
    const bare = use ?? path.basename(file, path.extname(file)).toLowerCase();
    return PICTURES.find(picture => picture.name.test(bare) || picture.name.test(`${bare}-1`))?.short;
  };
  const other = PICTURES.find(picture => picture.name.test('reference-1')).short;
  const lines = pictures.map((picture, at) => `${at + 1}. \`${picture.file}\`: ${said(picture) ?? other}.`);
  return `Pictures with this request, in this order:\n${lines.join('\n')}`;
}

/**
 * Writes `files` into the design folder of the game in `dir`, each `{ name, text }` or `{ name, file }`, a file to
 * copy. A name is a file name alone. A file that is not there is passed over.
 */
export function writeDesignFiles(dir, files = []) {
  const folder = path.join(dir, DESIGN_DIR);
  for (const { name, text, file } of files) {
    if (typeof name !== 'string' || !name || name !== path.basename(name) || name.startsWith('.')) continue;
    if (typeof text !== 'string' && !(file && fs.existsSync(file))) continue;
    fs.mkdirSync(folder, { recursive: true });
    // Nothing is written through a link into a folder elsewhere on the computer.
    if (!fs.lstatSync(folder).isDirectory()) return;
    if (typeof text === 'string') writeFileDurable(path.join(folder, name), text, { keepPrevious: false });
    else if (path.resolve(file) !== path.resolve(folder, name)) fs.copyFileSync(file, path.join(folder, name));
  }
  // Only an incoming selection can approve a duplicate. An agent naming a copy asset-1
  // in the design folder is not sufficient permission to release a reference.
  const originals = files.filter(({ name, file }) => file && /^asset-\d+\.(?:png|jpe?g|webp)$/i.test(name));
  if (originals.length) {
    const guard = referenceGuard(dir);
    for (const { file } of originals) {
      const size = fs.statSync(file, { throwIfNoEntry: false })?.size;
      if (guard.sizes.has(size)) guard.approve(fs.readFileSync(file));
    }
  }
}

/**
 * The pictures a creator attached, as files of the design folder, each named by what the creator said it is for
 * (`uses`, one of `PICTURE_USES` for each picture, or nothing): `subject-1.png`, `reference-1.jpg`.
 */
export function referenceFiles(images = [], uses = []) {
  const count = {};
  return images.map((file, index) => {
    const use = PICTURE_USES.includes(uses[index]) ? uses[index] : 'reference';
    count[use] = (count[use] ?? 0) + 1;
    return { name: `${use}-${count[use]}${path.extname(file).toLowerCase()}`, file };
  });
}

/** A picture the creator gave, or one of another game: the game's art is drawn after it, and never is it. */
const NOT_ITS_ART = /^(?:style-\d+|subject-\d+|layout-\d+|reference-\d+|mood)$/;

/** Whether `file`, a path in a game's folder, is such a picture. It may be a photograph of the creator's own. */
export const onlyToGoBy = file =>
  path.posix.dirname(file).toLowerCase() === DESIGN_DIR &&
  NOT_ITS_ART.test(path.posix.basename(file, path.posix.extname(file)).toLowerCase());

const pictureId = bytes => createHash('sha256').update(bytes).digest('hex');
const approval = id => `.wing/art-${id}.json`;

/**
 * Compare the bytes actually being packed, before baking or transcoding. Names, extensions and the
 * slot chosen by the agent do not decide whether a creator's photo is safe to share. Only byte-for-byte
 * copies are recognised. A creator can explicitly give the same picture as art at creation or later.
 */
export function referenceGuard(dir, pictures = designPictures(dir)) {
  const sizes = new Set();
  const privateIds = new Set();
  for (const picture of pictures.filter(({ name }) => NOT_ITS_ART.test(name))) {
    const bytes = fs.readFileSync(picture.path);
    const id = pictureId(bytes);
    if (projectBytes(dir, approval(id))?.toString('utf8').trim() === 'true') continue;
    sizes.add(bytes.length);
    privateIds.add(id);
  }
  const matches = bytes => sizes.has(bytes.length) && privateIds.has(pictureId(bytes));
  return {
    sizes,
    matches,
    check(file, bytes) {
      if (!matches(bytes)) return;
      throw Object.assign(
        new Error(
          `「${file}」是参考图的原样副本。请先替换或移除副本。要使用原图，请在「美术与音效」里手动上传这张图。`
        ),
        { code: 'REFERENCE_COPY', status: 409 }
      );
    },
    // Local only. Loading an agent's edits or restoring a slot must never grant permission.
    approve(bytes) {
      if (!matches(bytes)) return;
      fs.mkdirSync(path.join(dir, '.wing'), { recursive: true });
      writeFileDurable(path.join(dir, approval(pictureId(bytes))), 'true\n', { keepPrevious: false });
    }
  };
}

/**
 * Which pictures of the design folder lie in the game's art byte for byte: `placed`, those the creator wanted in the
 * game as they are, `missing`, those of them that do not, and `copied`, each picture that is only to be gone by and
 * lies there all the same, where it would ship with the game. Each is as `designPictures` gives it, with `art`, its path
 * in the game, '' for one that is not there.
 */
export function picturesInArt(dir) {
  const wanted = designPictures(dir).filter(({ name }) => /^asset-/.test(name) || NOT_ITS_ART.test(name));
  if (!wanted.length) return { placed: [], missing: [], copied: [] };
  const guard = referenceGuard(dir, wanted);
  const art = path.join(dir, 'assets');
  const files = fs.existsSync(art) ? fs.readdirSync(art, { recursive: true, withFileTypes: true }) : [];
  const sizes = new Map();
  for (const entry of files.filter(entry => entry.isFile())) {
    const file = path.join(entry.parentPath, entry.name);
    const { size } = fs.statSync(file);
    sizes.set(size, [...(sizes.get(size) ?? []), file]);
  }
  const found = wanted.map(picture => {
    const bytes = fs.readFileSync(picture.path);
    if (!picture.name.startsWith('asset-') && !guard.matches(bytes)) return { ...picture, art: '' };
    const same = (sizes.get(bytes.length) ?? []).find(file => fs.readFileSync(file).equals(bytes));
    return { ...picture, art: same ? path.relative(dir, same).split(path.sep).join('/') : '' };
  });
  const asset = ({ name }) => name.startsWith('asset-');
  return {
    placed: found.filter(picture => asset(picture) && picture.art),
    missing: found.filter(picture => asset(picture) && !picture.art),
    copied: found.filter(picture => !asset(picture) && picture.art)
  };
}

/** A line of a page that names a picture of the design folder, and a section that holds nothing else. */
const PICTURE_LINE = /^- `design\/[^\n]*(?:\n|$(?![\s\S]))/gm;
const PICTURE_SECTION = /^#+ [^\n]*\n\s*(?:- `design\/[^\n]*(?:\n|$(?![\s\S])))+\s*(?=^#|(?![\s\S]))/gm;

/**
 * A document of `settledDesign` without its pictures. The living bible is shipped with a game's source, which holds
 * nothing of the design folder, and the page names each picture by its file on the creator's computer.
 */
export const withoutPictures = text => text.replace(PICTURE_SECTION, '').replace(PICTURE_LINE, '').trim();

/** A text of the design folder, '' without it. A link to a file elsewhere on the computer is no file of the game's. */
function readText(dir, name) {
  try {
    return projectBytes(dir, `${DESIGN_DIR}/${name}`)?.toString('utf8').trim() ?? '';
  } catch {
    return '';
  }
}

/**
 * The page the creator settled before the game was built, as it lies in the game's folder; '' without one. A picture
 * that is not there, as in a game restored from a version, which holds none that was only to be gone by, is not named:
 * an agent had been sent to look at it.
 */
export function readBrief(dir) {
  const text = readText(dir, BRIEF_FILE);
  const there = new Set(designNames(dir));
  const isThere = line => there.has(/`design\/([^`]*)`/.exec(line)?.[1]);
  return (text.match(PICTURE_LINE) ?? []).some(isThere)
    ? text.replace(PICTURE_LINE, line => (isThere(line) ? line : ''))
    : withoutPictures(text);
}

/**
 * What the creator settled the game in `dir` with, read back from its design folder as a guided creation hands it to a
 * build (`createProjectFromSpark`): `prompt`, the words of it; `doc`, what its living bible opens with, the document a
 * guided creation settled or else the page the creator nodded at; `music`, the music it chose; and `designFiles`, every
 * file of the folder. For a game made anew, and one whose build was interrupted. Null without any.
 */
export function settledDesign(dir) {
  const folder = path.join(dir, DESIGN_DIR);
  const names = designNames(dir);
  if (!names.length) return null;
  const page = readBrief(dir);
  // The document lies under the game's name as its heading.
  const doc = readText(dir, DESIGN_DOC_FILE).replace(/^# 《[^\n]*》\s*/, '');
  const told = doc || page.replace(/^# [^\n]*\s*/, '');
  const music = names.find(name => /^music\.(?:wav|mp3|ogg|m4a)$/i.test(name));
  return {
    prompt:
      page || doc
        ? [
            '这款游戏开工前定下的是下面这些，按它来做；其中那一页各处算多重，看它开头几句。创作者后来提出的修改和它不同时，以后来说的为准。',
            page,
            doc ? `设定文档：\n${doc}` : ''
          ]
            .filter(Boolean)
            .join('\n\n')
        : '',
    ...(told ? { doc: told } : {}),
    ...(music ? { music: path.join(folder, music) } : {}),
    designFiles: names.map(name => ({ name, file: path.join(folder, name) }))
  };
}
