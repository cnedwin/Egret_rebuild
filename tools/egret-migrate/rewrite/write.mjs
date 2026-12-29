// SPDX-License-Identifier: Apache-2.0
/**
 * What a new project is made of, whichever engine the original was written for: the template and the kit, its stage and
 * its data, what Wing reads of it, and in `design` the ledger, the plan and the pictures of the original. What an original
 * holds is taken over by its own side, in `origins`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { filesUnder, isFile } from '../classic-project.mjs';
import { json, refuse } from '../inspect.mjs';
import { shaderFile } from '../shaders/convert.mjs';
import { shaderNotes } from '../shaders/verdict.mjs';
import { briefText } from './brief.mjs';
import { blankLedger } from './ledger.mjs';
import { valueText } from './tables.mjs';

const BESIDE = path.dirname(fileURLToPath(import.meta.url)),
  // What a new project begins with lies beside this file. The published commands are one file, with it in `rewrite`.
  HERE = [BESIDE, path.join(BESIDE, 'rewrite')].find(folder => fs.existsSync(path.join(folder, 'template'))),
  posix = file => file.split(path.sep).join('/'),
  readText = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

/** Two games have a few file names in common. What was edited since the study is still the same game. */
export function checkStudy(ledger, known, source) {
  const studied = [...new Set(ledger.units.map(unit => unit.file))],
    met = studied.filter(file => known.has(file)).length;
  if (met * 2 < studied.length)
    refuse(
      'REWRITE_INPUT',
      `--study is of another game: --source holds ${met} of the ${studied.length} files that it tells of. Run \`egret-migrate study --source ${source} --out <new-folder>\`, and pass that folder.`
    );
}

/**
 * Opens the new project: what it is called, the language of its notes, and what writes into it. `from` names the original
 * in both languages, `title` is what it calls itself, `words` are those that it shows, and `sources` where its files stand
 * here, without an ending.
 */
export function openProject({ out, options, from, title: own, words, sources }) {
  const isChineseGame = options.language ? /^zh/.test(options.language) : /[\u4e00-\u9fff]/.test(words),
    // Whoever goes on with the game reads the notes, and need not speak its language.
    isChinese = options.notes ? /^zh/.test(options.notes) : isChineseGame,
    title = options.title ?? own,
    projectId =
      options.id ??
      (path
        .basename(out)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
        'game');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(projectId)) refuse('REWRITE_INPUT', '--id takes small letters, digits and hyphens.');

  // What stands in the new project already, and what the original has there. On some systems a file name is the same in
  // large and small letters.
  const places = new Set(['src/skins/all.ts', 'src/skins/theme.ts']),
    originals = new Set(sources.map(name => `${name}.ts`.toLowerCase()));
  return {
    ...{ out, options, from, title, projectId, isChineseGame, isChinese, places, problems: [] },
    say: (en, zh) => (isChinese ? zh : en),
    /** A free place for a file. One that stands `for` a source of the original has the place of that. */
    freePlace(file, isFor = false) {
      const own = inWing(file);
      let made = own;
      const isTaken = name => places.has(name) || (originals.has(name) && !(isFor && made === own));
      for (let i = 2; isTaken(`${made}.ts`.toLowerCase()); i++) made = own + i;
      places.add(`${made}.ts`.toLowerCase());
      return made;
    },
    write(file, text) {
      places.add(file.toLowerCase());
      fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
      fs.writeFileSync(path.join(out, file), text.endsWith('\n') ? text : text + '\n');
    }
  };
}

/** Folders in which Wing looks for no code: what lies in one of them is missing from the game. */
const NO_CODE = /^(?:private|secrets?|assets|backups?|node_modules)$/i;
/** Where a module may lie for Wing to find it. Such a folder has a mark at the end of its name there. */
export const inWing = file => file.replace(/[^/]+(?=\/)/g, part => (NO_CODE.test(part) ? `${part}_` : part));

/**
 * Puts in what every project begins with. `templates` and `kits` are folders beside this file, `unused` the files in the
 * kits that this game does without, such as `kit/actor.ts`, and `fit(name, text)` changes one of them all for it.
 */
export function writeTemplate({ write }, { templates, kits, unused, fit = (_, text) => text }) {
  for (const folder of templates)
    for (const file of filesUnder(path.join(HERE, folder))) {
      const name = posix(path.relative(path.join(HERE, folder), file));
      write(name, fit(name, fs.readFileSync(file, 'utf8')));
    }
  // Wing writes these anew whenever it opens and checks the project.
  write('.gitignore', '/types/\n/.wing/health.json\n/node_modules/');
  for (const file of kits.flatMap(folder => filesUnder(path.join(HERE, folder)))) {
    const name = `src/kit/${path.basename(file)}`;
    if (!unused.includes(posix(path.relative(HERE, file)))) write(name, fit(name, fs.readFileSync(file, 'utf8')));
  }
}

/** What code asks the characters with bones for by name, from what `takeSkeletons` gives. */
export function writeActors({ write }, actors) {
  // The editor calls the first armature of every file the same.
  const namesakes = Map.groupBy(actors, one => one.armature),
    used = new Set(),
    nameOf = ({ armature, id }) => {
      const slot = id.replace(/^actor-/, ''),
        isTaken = name => used.has(name.toLowerCase());
      let name = namesakes.get(armature).length > 1 ? slot : armature;
      // An armature may be called as the slot of another one is.
      if (isTaken(name)) name = slot;
      for (let i = 2; isTaken(name); i++) name = `${slot}-${i}`;
      used.add(name.toLowerCase());
      return name;
    };
  if (actors.length)
    write(
      'src/data/actors.ts',
      [
        '/**',
        ' * The characters with bones, each by the name of its armature, or of its slot where several have one name: its slot,',
        ' * its clips with how often each plays, 0 for ever, what a part of it can show instead of what it shows at first, and',
        ...(actors.some(one => one.sums.sounds)
          ? [
              ' * the marks that stand in its clips. `sounds` are the sounds that stand there: a scene plays them when they are due',
              ' * with `cast.onSound(({ name }) => playSound(name))`, where the name becomes that of the slot.'
            ]
          : [' * the marks that stand in its clips.']),
        ' */',
        `export const ACTORS = ${valueText(Object.fromEntries(actors.map(one => [nameOf(one), one.sums])))} as const;`
      ].join('\n')
    );
}

/** The shaders of the original that the study found, each in a file of its own. */
export function writeShaders({ write, say }, study, frameRate) {
  const file = path.join(study, 'shaders.json');
  if (!isFile(file)) return [];
  const kept = JSON.parse(readText(file)),
    shaders = kept.shaders.map(one => {
      const made = shaderFile(one, { frameRate: frameRate || kept.frameRate, say });
      if (made) write(made.file, made.text);
      return {
        ...{ name: one.name, status: one.status, at: one.places.map(place => `${place.file}:${place.line}`) },
        ...(made && { file: made.file, create: made.create, advance: made.advance }),
        notes: one.notes,
        lines: shaderNotes(one, say)
      };
    });
  if (shaders.length)
    write('design/shaders.json', json({ schemaVersion: 1, shaders: shaders.map(({ lines, ...one }) => one) }));
  return shaders;
}

/** The stage in the units of the original, and the page around it. Colours are six digits. */
export function writeStage(
  { write },
  { width, height, fit, orientation, background, fontFamily, frameRate, viewport = '' }
) {
  write(
    'src/stage.ts',
    [
      '/** The stage of the original, in its own units, and how it fills a window. */',
      'export const STAGE = {',
      `  width: ${width},`,
      `  height: ${height},`,
      `  fit: '${fit}',`,
      ...(orientation ? [`  orientation: '${orientation}',`] : []),
      `  background: 0x${background.toLowerCase()},`,
      `  fontFamily: ${valueText(fontFamily)},`,
      ...(frameRate >= 10 && frameRate < 60
        ? [
            '  // So many pictures a second at most, as the original. Without it the game moves as smoothly as the screen can show.',
            `  frameRate: ${frameRate},`
          ]
        : []),
      '  // In WeChat and Douyin the game has the whole window, as the original has there.',
      '  wholeWindow: true',
      '} as const;',
      '',
      '/** The page around the stage: its colour, and the viewport that it asked for. */',
      `export const PAGE = { color: '#${background.toLowerCase()}', viewport: '${viewport}' } as const;`
    ].join('\n')
  );
}

/** Names in quotes, a few to a line. */
function listText(names, indent) {
  const lines = [];
  let line = indent;
  for (const name of names) {
    const word = `'${name.replace(/'/g, "\\'")}', `;
    if (line.length + word.length > 118 && line.trim()) lines.push(line.trimEnd()), (line = indent);
    line += word;
  }
  if (line.trim()) lines.push(line.trimEnd());
  return lines.length ? `[\n${lines.join('\n').replace(/,$/, '')}\n${indent.slice(2)}]` : '[]';
}
const key = name => (/^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name.replace(/'/g, "\\'")}'`);

/**
 * The pictures: the borders of those that are stretched, those that the first screen shows, and what the original loads
 * together. Each of `groups` is `{ name, pictures, fonts, actors, sounds }`, some with `faces` and `maps` as well, the first
 * being what it has before anything is seen. The dots of some may be `hard`.
 */
export function writePictures({ write }, { slices, hard = [], opening, groups }) {
  const groupText = one =>
      `{\n${['pictures', 'fonts', 'faces', 'actors', 'maps', 'sounds']
        .filter(kind => one[kind])
        .map(kind => `    ${kind}: ${listText(one[kind], '      ')}`)
        .join(',\n')}\n  }`,
    [first, ...others] = groups;
  write(
    'src/data/pictures.ts',
    [
      '/**',
      ' * The borders of pictures that keep their size when they are stretched, as the original gives them: from the left, top,',
      ' * right and bottom. They hold wherever a picture is shown: a place that stretches one whole says `slice: [0, 0, 0, 0]`.',
      ' */',
      `export const SLICES: Readonly<Record<string, readonly [number, number, number, number]>> = {\n${slices.map(([name, slice]) => `  ${key(name)}: [${slice.join(', ')}]`).join(',\n')}\n};`,
      ...(hard.length
        ? [
            '',
            '/** Those whose dots stay hard however large they are shown, as in pixel art. */',
            `export const HARD: readonly string[] = ${listText(hard, '  ')};`
          ]
        : []),
      '',
      '/** Already loaded images to prepare for the first gallery view. Change these names when changing the first screen. */',
      `export const FIRST_PICTURES: readonly string[] = ${listText(opening, '  ')};`,
      '',
      '/** What the original loaded together, music left out. `first` is what it had before anything was seen. */',
      'export const GROUPS = {',
      `  first: ${groupText(first)}${others
        .map(one => `,\n  ${key(one.name === 'first' ? 'first-2' : one.name)}: ${groupText(one)}`)
        .join('')}`,
      '};'
    ].join('\n')
  );
}

/** The bitmap fonts by their names. */
export const writeFonts = ({ write }, fonts) =>
  write(
    'src/data/fonts.ts',
    [
      '/** The bitmap fonts by name: the slot of the picture, and where each character lies on it. */',
      `export const FONTS: Readonly<Record<string, { readonly picture: string; readonly data: string | object }>> = ${valueText(fonts)};`
    ].join('\n')
  );

/** The files of words that no table holds. */
export const writeTexts = ({ write }, texts) =>
  Object.keys(texts).length &&
  write(
    'src/data/texts.ts',
    `/** The text files of the original by name. */\nexport const TEXTS: Readonly<Record<string, string>> = ${valueText(texts)};\n`
  );

/** The interfaces as code, and all of them by their names for the gallery. */
export function writeSkins({ write, say, problems }, files, slots) {
  const all = files.toSorted((a, b) => (a.path < b.path ? -1 : 1)),
    ids = new Set(slots.map(one => one.id)),
    crowded = all
      .map(({ path, text }) => [path, new Set(text.match(/(?<=')[^'\n]+(?=')/g)?.filter(id => ids.has(id))).size])
      .filter(([, count]) => count > 64);
  for (const one of files) write(one.path, one.text);
  if (crowded.length)
    problems.push(
      say(
        `These show more than 64 pictures. They are drawn faster when small ones share a page: load those of each with one call of \`ui.load\` before it opens: ${crowded.map(([path, count]) => `\`${path}\` (${count})`).join(', ')}`,
        `这些界面用到的图片超过 64 张。小图拼在一页上画得更快：打开前把它的图片用一次 \`ui.load\` 装好：${crowded.map(([path, count]) => `\`${path}\`（${count} 张）`).join('、')}`
      )
    );
  write(
    'src/skins/all.ts',
    [
      ...all.map(one => `import { ${one.name} } from './${path.posix.relative('src/skins', one.path)}';`),
      '',
      '/** Every skin by its name, for the gallery. */',
      `export const ALL_SKINS = {\n${all.map(one => `  ${one.name}`).join(',\n')}\n};`
    ].join('\n')
  );
}

/** What TypeScript asks about in files of the new project, by file. */
function troubleIn(ts, out, files) {
  const { options, fileNames } = ts.parseJsonConfigFileContent(
      ts.readConfigFile(path.join(out, 'tsconfig.json'), ts.sys.readFile).config,
      ts.sys,
      out
    ),
    program = ts.createProgram(
      [...files.map(file => path.join(out, file)), ...fileNames.filter(file => file.endsWith('.d.ts'))],
      options
    ),
    trouble = new Map();
  for (const file of files) {
    const source = program.getSourceFile(path.join(out, file)),
      said = [...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source)];
    if (said.length)
      trouble.set(
        file,
        said.map(one => ({
          line: source.getLineAndCharacterOfPosition(one.start).line + 1,
          text: ts.flattenDiagnosticMessageText(one.messageText, ' ')
        }))
      );
  }
  return trouble;
}

/**
 * TypeScript has grown stricter since. What it asks about in a file that came over is let pass there, and named in the
 * notes.
 */
export function letPass({ out, write, say, problems }, ts, files) {
  for (const [file, said] of troubleIn(ts, out, files)) {
    write(
      file,
      `// @ts-nocheck design.md says what TypeScript asks about here. Mend that, and take this line away.\n${readText(path.join(out, file))}`
    );
    const list =
      said
        .slice(0, 5)
        .map(one => `${one.line + 1}: ${one.text}`)
        .join(' ') + (said.length > 5 ? ' …' : '');
    problems.push(
      say(
        `\`${file}\` came over as it was, and TypeScript asks about ${said.length} places in it. Mend them, and take its first line away. ${list}`,
        `\`${file}\` 原样保留，TypeScript 对其中 ${said.length} 处有疑问，先放行了。改好后删掉它的第一行。${list}`
      )
    );
  }
}

/** What Wing reads of a project. `summary` is what the page of the original says of it. */
export function writeWing(project, { width, height, summary = '', slots }) {
  const { write, say, options, title, from, projectId, isChineseGame } = project,
    now = new Date().toISOString();
  // Players see this when somebody shares or searches for the page, the subtitle before the summary. It is what the
  // original said of itself, or nothing.
  write(
    'wing.project.json',
    json({
      ...{
        id: projectId,
        title,
        subtitle: summary,
        mode: '2d',
        aspect: height >= width ? '9:16' : '16:9',
        width,
        height,
        genre: 'casual'
      },
      ...{ brief: say(`${title}, rewritten from ${from[0]}.`, `《${title}》，从${from[1]} 重写而来。`), controls: '' },
      ...{
        engineVersion: options.engineVersion,
        engine: options.engine ?? options.engineVersion,
        revision: 1,
        createdAt: now,
        updatedAt: now
      }
    })
  );
  write('slots.json', json({ slots }));
  write(
    'wing.game.json',
    json({
      title,
      subtitle: summary,
      controls: '',
      genre: 'casual',
      summary,
      language: isChineseGame ? 'zh' : 'en',
      slots
    })
  );
  write('tuning.json', json({ schemaVersion: 1, parameters: [] }));
  write('layout.json', json({ overrides: {}, props: [] }));
  // Above 1.0.0: the game has been out before, so what reads its old saves is no leftover.
  write(
    'release.json',
    json({
      version: '2.0.0',
      name: { zh: title, en: title },
      summary: { zh: '', en: '' },
      description: { zh: '', en: '' },
      // On a PC too it looks as the original does. True, or left out, adds a glow and deeper colours.
      pc: { post: false }
    })
  );
}

/**
 * The ledger to be filled in. Files that came over as they are have settled what was in them; `homes` tells where each
 * of them stands now.
 */
function ledgerOf(study, units, homes) {
  const file = path.join(study, 'design', 'ledger.json'),
    ledger = isFile(file) ? JSON.parse(readText(file)) : blankLedger(units);
  for (const { id, file: from } of units) {
    const at = homes.get(from),
      entry = ledger.units[id];
    if (at && entry)
      for (const one of [entry, ...Object.values(entry.does)]) Object.assign(one, { at, status: 'done', note: '' });
  }
  return ledger;
}

/**
 * What the original showed, for whoever writes it anew: each picture no larger than the stage, and beside it the names,
 * places and words of everything on it.
 */
async function takeScreens(study, ledger, browser, folder) {
  const scenes = (ledger.play?.scenes ?? []).filter(one => isFile(path.join(study, one.picture))),
    width = Number(ledger.page?.['content-width'] ?? 0) || 1280;
  if (!scenes.length) return 0;
  fs.mkdirSync(folder, { recursive: true });
  const page = await (await browser()).newPage();
  try {
    for (const { picture, outline } of scenes) {
      const base = path.basename(picture, '.png'),
        address = await page.evaluate(
          async ([png, most]) => {
            const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${png}`)).blob()),
              share = Math.min(1, most / image.width),
              canvas = Object.assign(document.createElement('canvas'), {
                width: Math.round(image.width * share),
                height: Math.round(image.height * share)
              });
            canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/jpeg', 0.86);
          },
          [fs.readFileSync(path.join(study, picture)).toString('base64'), width]
        );
      fs.writeFileSync(
        path.join(folder, `${base}.jpg`),
        Buffer.from(address.slice(address.indexOf(',') + 1), 'base64')
      );
      if (outline && isFile(path.join(study, outline)))
        fs.copyFileSync(path.join(study, outline), path.join(folder, `${base}.txt`));
    }
  } finally {
    await page.close();
  }
  return scenes.length;
}

/**
 * What tells whoever goes on with the project where all of it comes from, and what is left to do.
 *
 * `anew` are the files that have to be written, as `{ file, source, place, uses }`: what they are called among the
 * originals, which file of the original that is, where the new one goes, and the sources that it uses. `homes` tells where
 * each source stands that came over as it was, and `kept` lists those places. `skinOf(name)` is the file of an interface.
 * `change` says what has to be changed in some of the kept, in a line for each kind. What is left over goes into the brief.
 */
export async function writeDesign(
  project,
  { study, ledger, version, origins, anew, homes, kept, change = [], skinOf, textOf, ...brief }
) {
  const { out, options, write, say, title, from, isChinese, problems } = project;
  write('design/assets.json', json(origins));
  write('design/ledger.json', json(ledgerOf(study, ledger.units, homes)));
  const screens = await takeScreens(study, ledger, options.browser, path.join(out, 'design/original/screens')),
    unitOf = new Map(ledger.units.map(unit => [unit.class, unit.file]));
  // The same plan for a program, which sorts the files into pieces of work (`auto/plan.mjs`).
  write(
    'design/plan.json',
    json({
      schemaVersion: 1,
      ...{ version: version ?? null, engine: options.engineVersion, kept },
      ...(change.length && { change }),
      files: anew.map(({ file, source, place, uses }) => {
        const units = ledger.units.filter(unit => unit.file === source);
        return {
          ...{ source, original: `design/original/${file}.ts` },
          place: `${place}.ts`,
          kinds: [...new Set(units.map(unit => unit.kind))],
          classes: units.map(unit => unit.class).filter(Boolean),
          units: units.map(unit => unit.id),
          lines: units.reduce((sum, unit) => sum + (unit.lines ?? 0), 0),
          things: units.reduce((sum, unit) => sum + unit.does.length, 0),
          uses: uses.filter(one => one !== source),
          extends: [...new Set(units.flatMap(unit => unit.extends).map(name => unitOf.get(name)))].filter(
            one => one && one !== source
          ),
          skins: [...new Set(units.flatMap(unit => unit.skins).map(skinOf))].filter(Boolean),
          steps: [...new Set(units.flatMap(unit => unit.does.flatMap(one => one.by ?? [])))]
        };
      })
    })
  );
  write(
    'design.md',
    briefText({
      ...{ title, from, say, ledger, kept, screens, problems, textOf, skinFile: skinOf },
      ...{ modules: anew, guide: Boolean(options.guide) },
      ...brief
    })
  );
  if (options.guide) write('design/how.md', readText(`${options.guide}${isChinese ? '.zh-CN' : ''}.md`));
}
