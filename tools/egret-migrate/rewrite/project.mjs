// SPDX-License-Identifier: Apache-2.0
/**
 * Begins the rewrite of a classic game: a project of Egret 7 that opens in Wing and runs at once, with all of the
 * original in it that a rule can carry over. Pictures, sounds and fonts are slots, data stands in tables, skins are code
 * of Egret 7, armatures are its skeletons, rules that never touched the engine are modules, and script libraries come
 * along. What is left is what a person or an agent writes anew, named in design/ledger.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deliveredFiles,
  filesUnder,
  isFile,
  isFolder,
  isInside,
  readClassicProject,
  summaryIn,
  titleIn
} from '../classic-project.mjs';
import { rm } from '../files.mjs';
import { json, refuse } from '../inspect.mjs';
import { findCompiler } from '../port.mjs';
import { borderNote, takeAssets } from './assets.mjs';
import { takeBorders } from './borders.mjs';
import { briefText } from './brief.mjs';
import { controlsOf, controlText } from './controls.mjs';
import { findPrograms, PROGRAM, takeProgram } from './friends.mjs';
import { declaredNames, exportedTypes, libraryModule, needsClassicEngine } from './libraries.mjs';
import { quietFields, toModules } from './modules.mjs';
import { keysUnder, readResources } from './resources.mjs';
import { takeSkeletons } from './skeletons.mjs';
import { readSkin } from './skins.mjs';
import { blankLedger, settingsOf } from './study.mjs';
import { toTables, valueText } from './tables.mjs';
import { shaderFile } from '../shaders/convert.mjs';
import { shaderNotes } from '../shaders/verdict.mjs';
import { createViews } from './views.mjs';
import { wireSkins } from './wiring.mjs';

const BESIDE = path.dirname(fileURLToPath(import.meta.url)),
  // What a new project begins with lies beside this file. The published commands are one file, with it in `rewrite`.
  HERE = [BESIDE, path.join(BESIDE, 'rewrite')].find(folder => fs.existsSync(path.join(folder, 'template'))),
  NOT_SKINS = /^(?:bin-debug|bin-release|libs|node_modules|template|scripts)\//,
  OFFICIAL = /^(?:egret|eui|res|assetsmanager|tween|game|socket|dragonBones|particle|tiled|gui|promise)$/i,
  posix = file => file.split(path.sep).join('/'),
  readText = file => fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');

/** The controls that can wear a skin of the theme, and the classes of EUI that they stand for, the usual one first. */
const WEARS = {
  button: ['Button'],
  toggle: ['CheckBox', 'ToggleSwitch', 'ToggleButton'],
  radio: ['RadioButton'],
  bar: ['ProgressBar'],
  slider: ['HSlider', 'VSlider'],
  input: ['TextInput'],
  scroll: ['Scroller'],
  scrollBar: ['HScrollBar', 'VScrollBar'],
  row: ['ItemRenderer'],
  tab: ['ItemRenderer']
};
/** How a stage of Egret 5 filled its window, in the words of Egret 7. */
const FITS = {
  showAll: 'contain',
  fixedWidth: 'fixedWidth',
  fixedHeight: 'fixedHeight',
  fixedNarrow: 'fixedNarrow',
  fixedWide: 'fixedWide'
};

/** Every skin by its class. One that has none, or whose class another has, goes by its file, as it did in Egret 5. */
function readSkins(owner, problems) {
  const read = new Map(),
    themes = new Map(),
    listed = [];
  for (const key of keysUnder(owner)
    .filter(one => !NOT_SKINS.test(one))
    .sort())
    try {
      if (key.endsWith('.exml')) read.set(key, readSkin(readText(path.join(owner, key)), key));
      if (!key.endsWith('.thm.json')) continue;
      const theme = JSON.parse(readText(path.join(owner, key)));
      for (const [name, skin] of Object.entries(theme.skins ?? {})) if (!themes.has(name)) themes.set(name, skin);
      listed.push(...(theme.exmls ?? []).map(one => one.path ?? one));
    } catch (error) {
      problems.push(`${key}: ${error.message}`);
    }
  // Of several with one class, the first in the theme has it.
  const holders = new Map();
  for (const key of [...listed, ...read.keys()])
    if (read.get(key)?.class && !holders.has(read.get(key).class)) holders.set(read.get(key).class, key);
  const skins = new Map(
      [...read].map(([key, skin]) => {
        const name = holders.get(skin.class) === key ? skin.class : key;
        return [name, { ...skin, class: name }];
      })
    ),
    byFile = new Map([...skins].map(([name, skin]) => [skin.file, name])),
    nameOf = name =>
      name === undefined ? undefined : skins.has(name) ? name : byFile.get(String(name).replace(/^\.\//, ''));
  return { skins, nameOf, themeOf: name => nameOf(themes.get(name)) };
}

/** The sources of the game with everything they are written against. */
function openProgram(ts, project) {
  const { owner } = project,
    file = path.join(owner, 'tsconfig.json');
  const config = isFile(file) ? ts.readConfigFile(file, ts.sys.readFile).config : { include: ['src', 'libs'] },
    parsed = ts.parseJsonConfigFileContent(config ?? {}, ts.sys, owner);
  const declarations = project.modules
    .filter(one => one.from)
    .map(one => one.from.replace(/(?:\.web)?(?:\.min)?\.js$/, '.d.ts'))
    .filter(isFile);
  const program = ts.createProgram([...new Set([...parsed.fileNames, ...declarations])], {
    ...parsed.options,
    ...{ noEmit: true, skipLibCheck: true, allowJs: false, types: [], outDir: undefined, outFile: undefined }
  });
  const sources = program
      .getSourceFiles()
      .filter(one => !one.isDeclarationFile)
      .map(one => path.resolve(one.fileName)),
    isInside = one => one.startsWith(owner + path.sep);
  return {
    program,
    own: sources.filter(
      one =>
        isInside(one) &&
        !/^(?:libs|node_modules|bin-debug|bin-release|scripts|template)\//.test(posix(path.relative(owner, one)))
    ),
    outside: sources.filter(one => !isInside(one))
  };
}

/** Each script library of the project as a module of its own in `src/sdk`. */
function takeLibraries({ ts, program, project, write, say, problems }) {
  /** Whether an interface is one of the browser's. */
  const isPage = name =>
    program
      .getTypeChecker()
      .resolveName(name, undefined, ts.SymbolFlags.Interface, false)
      ?.declarations.some(one => program.isSourceFileDefaultLibrary(one.getSourceFile()));
  const byDeclaration = new Map(),
    libraries = [],
    groups = new Map();
  for (const one of project.modules)
    if (one.from && !OFFICIAL.test(one.module ?? path.basename(one.from).replace(/(?:\.web)?(?:\.min)?\.js$/, ''))) {
      const name = one.module ?? path.basename(one.from).replace(/(?:\.min)?\.js$/, '');
      groups.set(name, [...(groups.get(name) ?? []), one]);
    }
  const texts = new Map([...groups].map(([name, list]) => [name, list.map(one => readText(one.from))])),
    whole = [...texts.values()].flat().join('\n');
  const before = [];
  for (const [name, list] of groups) {
    const scripts = texts.get(name),
      folders = [...new Set(list.map(one => path.dirname(one.from)))],
      beside = folders.flatMap(folder =>
        fs
          .readdirSync(folder)
          .filter(file => file.endsWith('.d.ts'))
          .map(file => path.join(folder, file))
      );
    if (scripts.some(needsClassicEngine)) {
      for (const file of beside) byDeclaration.set(path.resolve(file), {});
      problems.push(
        say(
          `The library ${name} adds to the classic engine. What the game uses of it has to be written anew.`,
          `扩展库 ${name} 是接在旧引擎上的，游戏用到它的地方要重新写。`
        )
      );
      libraries.push({ name, from: posix(path.relative(project.owner, list[0].from)), anew: true });
      continue;
    }
    const types = beside.map(file => exportedTypes(ts, readText(file), { isPage })),
      loose = new Set(),
      declared = declaredNames(ts, scripts.join('\n;\n'), loose),
      names = [...new Set(types.some(one => one.names.length) ? types.flatMap(one => one.names) : declared)];
    const id = name.replace(/[^\w.-]+/g, '-'),
      { text, trouble } = libraryModule({
        title: name,
        scripts,
        names,
        say,
        loose: [...loose],
        before: before.map(one => `./${one}.js`),
        shared: new Set(names.filter(one => new RegExp(`\\b${one.replace(/\$/g, '\\$')}\\b`).test(whole)))
      });
    if (trouble) problems.push(trouble);
    write(`src/sdk/${id}.js`, text);
    const said = types.map(({ text, names, gives }, i) => {
      if (!gives) return text.trimEnd();
      // Declarations that are a module stand beside, and are handed on by the name that the page had for them.
      const file = `${id}-types${i || ''}`;
      write(`src/sdk/${file}.d.ts`, text);
      return names
        .map(one => `export ${gives === '*' ? `* as ${one}` : `{ default as ${one} }`} from './${file}.js';`)
        .join('\n');
    });
    if (said.length) write(`src/sdk/${id}.d.ts`, said.join('\n'));
    before.push(id);
    const home = { file: `src/sdk/${id}.js`, names: new Set(names) };
    // One without declarations beside it is known by its script.
    for (const file of beside.length ? beside : list.map(one => one.from)) byDeclaration.set(path.resolve(file), home);
    libraries.push({ name, from: posix(path.relative(project.owner, list[0].from)), file: home.file, names });
  }
  return { libraries, byDeclaration };
}

/**
 * Sorts the declarations that are left: those of the engine, whose uses are written anew, and those of the game that hold
 * types alone, which are a module like any other. What the rest tells of stands on the page and stays known to all of it.
 */
function sortDeclarations(ts, program, owner, byDeclaration) {
  const checker = program.getTypeChecker();
  for (const source of program.getSourceFiles()) {
    const at = path.resolve(source.fileName),
      name = path.basename(at).replace(/(?:\.web)?\.d\.ts$/, ''),
      key = posix(path.relative(owner, at));
    if (!source.isDeclarationFile || byDeclaration.has(at) || program.isSourceFileDefaultLibrary(source)) continue;
    const isType = one =>
      (ts.isInterfaceDeclaration(one) || ts.isTypeAliasDeclaration(one)) &&
      checker.getSymbolAtLocation(one.name).declarations.every(other => other.getSourceFile() === source);
    // Promises are the browser's now. All else that the engine declares is the engine.
    if (OFFICIAL.test(name) && OFFICIAL.test(path.basename(path.dirname(at))))
      name !== 'promise' && byDeclaration.set(at, {});
    else if (source.statements.length && source.statements.every(isType))
      byDeclaration.set(at, {
        file: key.startsWith('src/') ? key.replace(/\.d\.ts$/, '.ts') : `src/sdk/${name}.ts`,
        types: source.text
      });
  }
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

/** What the original says about its classes, in the notes above them. */
function notesOf(ts, program, own) {
  const notes = new Map();
  for (const file of own) {
    const source = program.getSourceFile(file);
    (function look(node) {
      if (ts.isClassDeclaration(node) && node.name) {
        const [range] = (ts.getLeadingCommentRanges(source.text, node.getFullStart()) ?? []).slice(-1);
        if (range && source.text.startsWith('/**', range.pos))
          notes.set(
            `${file}#${node.name.text}`,
            source.text
              .slice(range.pos, range.end)
              .replace(/\r\n?/g, '\n')
              .replace(/\n[ \t]+\*/g, '\n *')
          );
      } else if (ts.isSourceFile(node) || ts.isModuleDeclaration(node) || ts.isModuleBlock(node))
        ts.forEachChild(node, look);
    })(source);
  }
  return notes;
}

/** The borders in the code that a person has to write: those of pictures that the code does not name, and several of one. */
function bordersLeft(rest, say) {
  const unknown = rest.filter(one => one.open),
    several = rest.filter(one => !one.open),
    lines = [];
  if (unknown.length) {
    const places = unknown.map(
      ({ place, says, known }) =>
        `\`${place}\` \`${says}\`` +
        (known.length
          ? say(
              ` (beside ${known.map(id => `\`${id}\``).join(', ')})`,
              `（${known.map(id => `\`${id}\``).join('、')}以外的图）`
            )
          : '')
    );
    lines.push(
      say(
        `The code gives borders to pictures with \`scale9Grid\` in ${unknown.length} places where it does not say which pictures, or how wide: ${places.join(', ')}. They are not in \`src/data/pictures.ts\`. Where you write such a place anew, say \`slice: [left, top, right, bottom]\` of its \`ui.picture\`: the first two numbers, the width of the picture − x − width, and its height − y − height.`,
        `代码里有 ${unknown.length} 处用 \`scale9Grid\` 给图片定了拉伸时不变形的边，但看不出是哪张图或是多宽：${places.join('、')}。它们没有写进 \`src/data/pictures.ts\`。重写到那里时，给 \`ui.picture\` 写上 \`slice: [左, 上, 右, 下]\`：左、上就是前两个数，右是图宽 − x − 宽，下是图高 − y − 高。`
      )
    );
  }
  if (several.length) {
    const places = several.map(({ place, pictures }) =>
      pictures.map(({ id, slice }) => `\`${place}\` \`${id}\` \`slice: [${slice.join(', ')}]\``)
    );
    lines.push(
      say(
        `The original stretches these pictures with other borders in other places, or whole. They are not in \`src/data/pictures.ts\`. Say the borders where you write such a place anew: ${places.flat().join(', ')}`,
        `这些图片在原作的别处用了不同的边，或者整张拉伸，所以没有写进 \`src/data/pictures.ts\`。重写到那里时写上那一处的边：${places.flat().join('、')}`
      )
    );
  }
  return lines;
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

/** The gallery opens the first generated skin. Only fixed pictures of its initial state are known before it opens.
 * Leave bindings, list items and custom controls to their own code. Never add a load for this hint. */
function openingPictures(skin, picture) {
  if (!skin) return [];
  const state = skin.states?.[0],
    names = new Set();
  function walk(node) {
    if (node.custom || (node.only && !node.only.includes(state)) || node.except?.includes(state)) return;
    const props = { ...node.props, ...(node.changes ?? node.states)?.[state] };
    if (props.visible === false || props.alpha === 0) return;
    if (node.kind === 'Image' && !node.binds?.source && !node.binds?.[`source.${state}`]) {
      const name = picture(props.source);
      if (name) names.add(name);
    }
    for (const child of node.children ?? []) walk(child);
  }
  walk(skin);
  return [...names];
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

export async function beginRewrite(options) {
  const out = path.resolve(options.out),
    // Somebody may have made it beforehand, or stand in it.
    isMade = isFolder(out);
  if (isMade ? fs.readdirSync(out).length : fs.existsSync(out))
    refuse('REWRITE_OUTPUT', 'The output folder holds something. Name a new one.');
  try {
    return await begin(options, out);
  } catch (error) {
    if (isMade) for (const name of fs.readdirSync(out)) rm(path.join(out, name));
    else rm(out);
    throw error;
  }
}

async function begin(options, out) {
  const study = path.resolve(options.study),
    problems = [];
  if (!isFile(path.join(study, 'ledger.json')))
    refuse('REWRITE_INPUT', '--study is the folder that `egret-migrate study` wrote.');
  const ledger = JSON.parse(readText(path.join(study, 'ledger.json'))),
    project = readClassicProject(options.source, options),
    { owner } = project;
  if (project.kind !== 'project')
    refuse('REWRITE_INPUT', 'A rewrite begins from the sources of a game. This folder holds a published build.');
  if (isInside(owner, out)) refuse('REWRITE_OUTPUT', 'Write the output outside the project.');
  const { compiler } = findCompiler(options.typescript, owner);
  if (!compiler)
    refuse(
      'REWRITE_TYPESCRIPT',
      'The sources are read with TypeScript 5. Run `npm install --save-dev typescript@5.9.3`, or pass --typescript with an installed package.'
    );
  const { ts } = compiler,
    { program, own, outside } = openProgram(ts, project),
    sources = new Map(own.map(file => [file, posix(path.relative(owner, file))])),
    // What a page leaves out, the engine says. What a script puts together is known only from the page that ran.
    written = project.page?.settings ?? {},
    settings = {
      ...Object.fromEntries(Object.keys(written).map(name => [name, undefined])),
      ...settingsOf(written, ledger.page)
    },
    page = Object.keys(settings).length
      ? { 'content-width': 480, 'content-height': 800, 'scale-mode': 'noScale', ...settings }
      : undefined,
    html = project.page?.html ?? '';
  // Two games have a few file names in common. What was edited since the study is still the same game.
  const studied = [...new Set(ledger.units.map(unit => unit.file))],
    known = new Set(sources.values()),
    met = studied.filter(file => known.has(file)).length;
  if (met * 2 < studied.length)
    refuse(
      'REWRITE_INPUT',
      `--study is of another game: --source holds ${met} of the ${studied.length} files that it tells of. Run \`egret-migrate study --source ${options.source} --out <new-folder>\`, and pass that folder.`
    );
  const words = ledger.units
    .flatMap(unit => unit.words)
    .concat(ledger.skins.flatMap(skin => skin.words ?? []))
    .join('');
  const isChineseGame = options.language ? /^zh/.test(options.language) : /[\u4e00-\u9fff]/.test(words),
    // Whoever goes on with the game reads the notes, and need not speak its language.
    chinese = options.notes ? /^zh/.test(options.notes) : isChineseGame,
    say = (en, zh) => (chinese ? zh : en);
  const title = options.title ?? titleIn(html, owner),
    projectId =
      options.id ??
      (path
        .basename(out)
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '') ||
        'game');
  if (!/^[a-z0-9][a-z0-9-]*$/.test(projectId)) refuse('REWRITE_INPUT', '--id takes small letters, digits and hyphens.');

  /** Where a source of the original stands now: below `src`, wherever that was. */
  const inSource = file => (file.startsWith('src/') ? file : `src/${file}`).replace(/\.tsx?$/, ''),
    /** What stands in the new project already, and what the original has there. On some systems a file name is the same in large and small letters. */
    places = new Set(['src/skins/all.ts', 'src/skins/theme.ts']),
    originals = new Set([...sources.values()].map(name => `${inSource(name)}.ts`.toLowerCase())),
    /** A free place for a file. One that stands `for` a source of the original has the place of that. */
    freePlace = (file, isFor = false) => {
      let made = file;
      const isTaken = name => places.has(name) || (originals.has(name) && !(isFor && made === file));
      for (let i = 2; isTaken(`${made}.ts`.toLowerCase()); i++) made = file + i;
      places.add(`${made}.ts`.toLowerCase());
      return made;
    },
    write = (file, text) => {
      places.add(file.toLowerCase());
      fs.mkdirSync(path.dirname(path.join(out, file)), { recursive: true });
      fs.writeFileSync(path.join(out, file), text.endsWith('\n') ? text : text + '\n');
    };

  const resources = readResources(owner),
    { skins, nameOf, themeOf } = readSkins(owner, problems);
  problems.push(...resources.problems);
  /** The first of many names, for a line that tells of them. */
  const firstOf = names => names.slice(0, 5).join(', ') + (names.length > 5 ? ' …' : '');
  if (outside.length) {
    const names = firstOf(outside.map(file => posix(path.relative(owner, file))));
    problems.push(
      say(
        `\`tsconfig.json\` takes in ${outside.length} sources from outside the project, which were not read: ${names}. Put them into \`src\` of the original and begin anew, or write them anew by hand.`,
        `\`tsconfig.json\` 还引入了工程外面的 ${outside.length} 份源码，这里没有读：${names}。请把它们放进原工程的 \`src\` 再重新开始，或者照着手写。`
      )
    );
  }
  const mentions = [...own.map(readText), ...[...skins.values()].map(skin => JSON.stringify(skin)), html].join('\n');
  /** What the original says once of all its words. Said of `eui.Label`, as in some games, it changes nothing: the engine asks `TextField`. */
  const said = name => {
      const [, , text, number] =
        new RegExp(
          `^(?!\\s*//).*\\bTextField\\.default_${name}\\s*=\\s*(?:(["'])(.*?)\\1|(0x[\\da-f]+|\\d+))`,
          'im'
        ).exec(mentions) ?? [];
      return text ?? (number && Number(number));
    },
    usual = Object.fromEntries(
      ['textColor', 'size'].map(name => [name, said(name)]).filter(([, value]) => value !== undefined)
    ),
    usualText = Object.entries(usual)
      .map(([name, value]) =>
        name === 'size' ? `size: ${value}, ` : `color: 0x${value.toString(16).padStart(6, '0')}, `
      )
      .join('');
  if (usualText)
    problems.push(
      say(
        `Words are \`${usualText.slice(0, -2)}\` in the original where nothing else is said. The skins say so already: say it of the words that your code makes, too.`,
        `原作的文字没有另外说明时是 \`${usualText.slice(0, -2)}\`。界面里已经写明，代码里做出来的文字也要写上。`
      )
    );
  const drawn = (ledger.drawn ?? [])
      .map(one => ({ ...one, file: path.join(study, one.file) }))
      .filter(one => isFile(one.file)),
    wanted = new Set([...skins.values()].flatMap(skin => skin.sources));
  const assets = await takeAssets({
    ...{ owner, resources, out, projectId, say, mentions, drawn, wanted },
    browser: options.browser
  });
  problems.push(...assets.problems);
  const idOf = name => assets.ids.get(name) ?? name;
  /** Whether the code of a source names what the open data domain of WeChat draws on. What only a note says is no code. */
  const isFriendly = node =>
      ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) &&
        /^(?:openDataContext|getOpenDataContext|sharedCanvas)$/.test(node.text)) ||
      ts.forEachChild(node, isFriendly),
    /** The files that show it. The template of Egret 5 for WeChat speaks of that domain in every project; the sources decide. */
    friends = own.filter(file => isFriendly(program.getSourceFile(file))).map(file => `\`${sources.get(file)}\``),
    given = options['open-data-context'],
    hasFriends = friends.length > 0 || given !== undefined,
    programs = findPrograms(owner, given),
    /** Those that may draw it. The first one comes along. */
    rankings = hasFriends ? programs : [],
    whereIs = one => posix(path.relative(path.dirname(owner), one.folder));
  // A browser asks for the icon by itself. A name without an ending, as `OK`, is a word more often than a file.
  const beside = (project.page ? deliveredFiles(project, own.map(readText)).copies : [])
    .map(({ from, key }) => (isFolder(from) ? `${key}/` : key))
    .filter(
      (key, _, all) =>
        /[./]/.test(key) &&
        !/^(?:resource\/$|libs\/modules\/|favicon\.ico$)/.test(key) &&
        !rankings.some(one => key === `${posix(path.relative(owner, one.folder))}/`) &&
        !all.some(one => one !== key && one.endsWith('/') && key.startsWith(one))
    );
  if (beside.length)
    problems.push(
      say(
        `The page or the sources of the original name files beside \`resource\`, which did not come along: ${beside.join(', ')}. Put what the game needs into \`assets\`, with an entry in \`slots.json\` and the same in \`wing.game.json\`, and scripts into \`src/sdk\`.`,
        `原作的页面或源码还提到 \`resource\` 以外的文件，没有带来：${beside.join('、')}。游戏要用的放进 \`assets\`，在 \`slots.json\` 里登记，并在 \`wing.game.json\` 里写同样的一项；脚本放进 \`src/sdk\`。`
      )
    );

  const actors = takeSkeletons({ owner, resources, assets, projectId, say, problems, engine: ledger.engine });

  // The project itself, whose own files come before any other.
  const width = Number(page?.['content-width']) || 640,
    height = Number(page?.['content-height']) || 1136,
    mode = page?.['scale-mode'] ?? 'showAll',
    fit = FITS[mode] ?? 'contain',
    // The page is shown turned in a window that is held the other way.
    orientation = /^(?:portrait|landscape)/.exec(page?.orientation?.trim() ?? '')?.[0],
    frameRate = Number(page?.['frame-rate']);
  // A script may write the page of the game, with numbers of its own.
  if (!Number(page?.['content-width']) || !Number(page['content-height']))
    problems.push(
      say(
        `The page of the original does not say how large its stage is. It is ${width} by ${height} here for now: say the right size in \`src/stage.ts\`.`,
        `原作的页面里读不出舞台大小，这里先写成 ${width}×${height}：请在 \`src/stage.ts\` 里改成真实的大小。`
      )
    );
  if (!FITS[mode])
    problems.push(
      say(
        `The scale mode \`${mode}\` has no equal in Egret 7. The stage is shown whole for now.`,
        `缩放模式 \`${mode}\` 在白鹭 7 里没有对应的，先按完整显示处理。请在 \`src/stage.ts\` 里选一个。`
      )
    );
  const colour =
      /<body[^>]*?background(?:-color)?\s*:\s*#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(html)?.[1] ??
      /\bbody\b[^{}]*\{[^}]*?background(?:-color)?\s*:\s*#([0-9a-f]{6}|[0-9a-f]{3})\b/i.exec(html)?.[1] ??
      '000000',
    background = colour.length === 3 ? [...colour].map(one => one + one).join('') : colour,
    fontFamily = said('fontFamily') ?? 'Arial',
    // What the page asked for around the stage: words and numbers alone, as they go into the code.
    viewport = (
      /\bcontent\s*=\s*(["'])([^"']*)\1/i.exec(
        /<meta\b[^>]*\bname\s*=\s*["']?viewport\b[^>]*>/i.exec(html)?.[0]
      )?.[2] ?? ''
    )
      .split(/[,;]/)
      .map(one => one.replaceAll(/\s/g, ''))
      .filter(one => /^[\w-]+=[\w.-]+$/.test(one))
      .join(',');
  /** Up to 5.3 the engine let a number begin a line, and 5.4 no longer did. */
  const older = /^(?:[1-4]\.|5\.[0-3](?:\.|$))/.test(project.version ?? '5.3'),
    rule =
      '    // As in the original: a number may begin a line of words, and these signs never do.\n    neverFirst: /[!),.:?\\]}…”、。，！）》】]/,\n',
    ofItsTime = (name, text) =>
      older && name === 'src/app/ui.ts' ? text.replace('    fonts: FONTS,\n', line => line + rule) : text;
  const [ranking, ...others] = rankings,
    taken = ranking && takeProgram(ranking, owner, out);
  /** The canvas of the open data domain is drawn over every frame, and only the entry hears of those from the engine. */
  const withFriends = (name, text) => {
    if (!hasFriends || name !== 'src/main.ts') return text;
    const names = taken?.isAskedToLoad ? 'drawSharedCanvas, postToSharedCanvas' : 'drawSharedCanvas',
      main = text
        .replace('import { registerGallery }', `import { ${names} } from './kit/shared-canvas.ts';\n$&`)
        .replace(
          '  pauseButton: false,\n',
          '$&  // The ranking of friends is drawn over each frame of the engine.\n  onFrameTiming: drawSharedCanvas,\n'
        );
    // The first screen may show the ranking, so this comes before any.
    return taken?.isAskedToLoad
      ? main.replace(
          'await wingPlay({',
          "// The program that draws the ranking loads its pictures at this message, and draws nothing without them.\npostToSharedCanvas({ command: 'loadRes' });\n$&"
        )
      : main;
  };
  if (hasFriends) {
    const files = friends.length ? say(` (${friends.join(', ')})`, `（${friends.join('、')}）`) : '',
      named = one => `\`${whereIs(one)}\``,
      listed = names => firstOf(names.map(name => `\`${name}\``)),
      en = [
        `The ranking of friends, which the open data domain of WeChat draws on a canvas of its own${files}: \`showSharedCanvas\` of \`src/kit/shared-canvas.ts\` shows it, in the place of \`openDataContext.createDisplayObject\`.`
      ],
      zh = [
        `好友排行由微信的开放数据域画在单独一张画布上${files}：用 \`src/kit/shared-canvas.ts\` 的 \`showSharedCanvas\` 显示，代替 \`openDataContext.createDisplayObject\`。`
      ];
    if (ranking) {
      en.push(
        `The program that draws it came along as it is, from ${named(ranking)} to \`${PROGRAM}\`, and Wing packs it with the mini game.`
      );
      zh.push(`画排行的程序已经从 ${named(ranking)} 原样带到 \`${PROGRAM}\`，Wing 导出小游戏时会带上它。`);
      if (ranking.isOwn === false) {
        en.push(
          'The project that it comes from goes by another name than this one, so see that it is the one of this game.'
        );
        zh.push('它所在的工程和原作的名字对不上，请核对它是不是这款游戏的。');
      }
    } else {
      en.push(
        `No program that draws it was found in the project or beside it, so \`${PROGRAM}\` holds a simple one: it lists the scores that players keep under \`score\`. When the original has one, begin anew with \`--open-data-context <folder>\`.`
      );
      zh.push(
        `工程里和旁边都没有找到画排行的程序，\`${PROGRAM}\` 里先放了一份能用的：列出玩家存在 \`score\` 下的成绩。原作另有这段程序时，请用 \`--open-data-context <目录>\` 指明并重新开始。`
      );
    }
    if (taken?.isAskedToLoad) {
      en.push("It loads its pictures at `{ command: 'loadRes' }`, which `src/main.ts` sends at its start.");
      zh.push("它收到 `{ command: 'loadRes' }` 才加载图片，`src/main.ts` 一开始就发这条消息。");
    }
    if (others.length) {
      en.push(
        `Others were left where they are: ${others.map(named).join(', ')}. To take one of them, begin anew with \`--open-data-context <folder>\`.`
      );
      zh.push(
        `另外还有 ${others.map(named).join('、')}，没有带来。要换成其中一份，请用 \`--open-data-context <目录>\` 指明并重新开始。`
      );
    }
    if (taken?.outside.length) {
      en.push(`Pictures that it names beside its folder came along in it: ${listed(taken.outside)}.`);
      zh.push(`它用到的、放在目录外面的图片也一起放了进去：${listed(taken.outside)}。`);
    }
    if (taken?.lost.length) {
      en.push(`It names pictures that the original does not have: ${listed(taken.lost)}.`);
      zh.push(`它还写了原作里没有的图片：${listed(taken.lost)}。`);
    }
    problems.push(say(en.join(' '), zh.join('')));
  } else if (programs[0]?.isOwn) {
    // Egret 5 put one into every project for WeChat. A game may still ask for it from a script beside its sources.
    problems.push(
      say(
        `The original has a program that draws a ranking of friends, \`${whereIs(programs[0])}\`, and no source of the game shows one, so it did not come along. If the game does show it, begin anew with \`--open-data-context <folder>\`.`,
        `原作有一份画好友排行的程序 \`${whereIs(programs[0])}\`，但游戏源码里没有显示排行，所以没有带来。游戏确实要显示排行时，请用 \`--open-data-context <目录>\` 指明并重新开始。`
      )
    );
  }
  const templates = [
    'template',
    actors.length && 'template-actors',
    hasFriends && !rankings.length && 'template-friends'
  ];
  for (const folder of templates.filter(Boolean))
    for (const file of filesUnder(path.join(HERE, folder))) {
      const name = posix(path.relative(path.join(HERE, folder), file));
      write(name, withFriends(name, ofItsTime(name, fs.readFileSync(file, 'utf8'))));
    }
  // Wing writes these anew whenever it opens and checks the project.
  write('.gitignore', '/types/\n/.wing/health.json\n/node_modules/');
  // These parts of the kit are for games that have such things, or whose code asks for them.
  const asksFor = name => own.some(file => new RegExp(`\\b${name}\\.[A-Z]`).test(readText(file))),
    unused = [
      ...(actors.length ? [] : ['actor.ts']),
      ...(hasFriends ? [] : ['shared-canvas.ts']),
      ...(Object.keys(assets.particles).length || asksFor('particle') ? [] : ['particles.ts']),
      ...(Object.keys(assets.maps).length || asksFor('tiled') ? [] : ['tilemap.ts'])
    ];
  for (const file of filesUnder(path.join(HERE, 'kit')))
    if (!unused.includes(path.basename(file))) write(`src/kit/${path.basename(file)}`, fs.readFileSync(file, 'utf8'));
  // The shaders of the original, each in a file of its own.
  const shaders = [];
  if (isFile(path.join(study, 'shaders.json'))) {
    const kept = JSON.parse(readText(path.join(study, 'shaders.json')));
    for (const one of kept.shaders) {
      const made = shaderFile(one, { frameRate: frameRate || kept.frameRate, say });
      if (made) write(made.file, made.text);
      shaders.push({
        ...{ name: one.name, status: one.status, at: one.places.map(place => `${place.file}:${place.line}`) },
        ...(made && { file: made.file, create: made.create, advance: made.advance }),
        notes: one.notes,
        lines: shaderNotes(one, say)
      });
    }
  }
  if (shaders.length)
    write('design/shaders.json', json({ schemaVersion: 1, shaders: shaders.map(({ lines, ...one }) => one) }));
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
      '  // In WeChat and Douyin the game has the whole window, as it had with Egret 5.',
      '  wholeWindow: true',
      '} as const;',
      '',
      '/** The page around the stage: its colour, and the viewport that it asked for. */',
      `export const PAGE = { color: '#${background.toLowerCase()}', viewport: '${viewport}' } as const;`
    ].join('\n')
  );

  // What only the code says of the interfaces and of the pictures.
  const wired = wireSkins({ ts, program, own, units: ledger.units, skins, nameOf }),
    borders = takeBorders({
      ...{ ts, program, own, skins, pictures: assets.pictures },
      nameOf: file => sources.get(path.resolve(file)),
      wornBy: name => wired.wornBy(name).filter(Boolean)
    });
  for (const { id, slice } of borders.taken) assets.slots.find(one => one.id === id).prompt += borderNote(slice, say);
  problems.push(...bordersLeft(borders.rest, say));

  // Data. What the project asks for by name is called so, and a file of the original that is called the same makes way.
  const slices = [...new Map([...assets.pictures.values()].filter(one => one.slice).map(one => [one.id, one.slice]))],
    isPicture = name => assets.pictures.get(name)?.id,
    // Several lists may each hold a part of one group.
    groups = [
      ...Map.groupBy(
        resources.lists.flatMap(list => list.groups),
        one => one.name
      )
    ].map(([name, all]) => ({ name, keys: all.flatMap(one => one.keys) }));
  const partsOf = name =>
    resources.items
      .get(name)
      ?.parts?.map(part => isPicture(part))
      .filter(Boolean) ?? [];
  const armaturesOf = name => actors.filter(one => one.resource === name).map(one => one.id),
    effects = new Set(assets.slots.filter(one => one.kind === 'audio_sfx').map(one => one.id));
  const groupText = ({ keys }) => {
    const pictures = [
        ...new Set(
          keys.flatMap(name =>
            resources.items.get(name)?.holds === 'sheet'
              ? partsOf(name)
              : [isPicture(name) ?? assets.particles[name]?.picture].filter(Boolean)
          )
        )
      ],
      lists = {
        pictures,
        fonts: keys.filter(name => assets.fonts[name]).map(idOf),
        actors: keys.flatMap(armaturesOf),
        sounds: keys.map(idOf).filter(id => effects.has(id))
      };
    return `{\n${Object.entries(lists)
      .map(([kind, ids]) => `    ${kind}: ${listText(ids, '      ')}`)
      .join(',\n')}\n  }`;
  };
  const first = groups.find(one => /^(?:preload|first|main)$/i.test(one.name)) ?? groups[0];
  places.add('src/data/pictures.ts');
  const writePictures = opening =>
    write(
      'src/data/pictures.ts',
      [
        '/**',
        ' * The borders of pictures that keep their size when they are stretched: from the left, top, right and bottom. The',
        ' * resource lists of the original give these, and its code does. They hold wherever a picture is shown: a place that',
        ' * stretches one whole says `slice: [0, 0, 0, 0]`.',
        ' */',
        `export const SLICES: Readonly<Record<string, readonly [number, number, number, number]>> = {\n${slices.map(([name, slice]) => `  ${key(name)}: [${slice.join(', ')}]`).join(',\n')}\n};`,
        '',
        '/** Already loaded images to prepare for the first gallery view. Change these names when changing the first screen. */',
        `export const FIRST_PICTURES: readonly string[] = ${listText(opening, '  ')};`,
        '',
        '/** What the original loaded together, music left out. `first` is what it had before anything was seen. */',
        'export const GROUPS = {',
        `  first: ${groupText(first ?? { keys: [...resources.items.keys()] })}${groups
          .filter(one => one !== first)
          .map(one => `,\n  ${key(one.name === 'first' ? 'first-2' : one.name)}: ${groupText(one)}`)
          .join('')}`,
        '};'
      ].join('\n')
    );
  write(
    'src/data/fonts.ts',
    [
      '/** The bitmap fonts by name: the slot of the picture, and where each character lies on it. */',
      `export const FONTS: Readonly<Record<string, { readonly picture: string; readonly data: string | object }>> = ${valueText(Object.fromEntries(Object.entries(assets.fonts).map(([name, one]) => [idOf(name), one])))};`
    ].join('\n')
  );
  // The editor calls the first armature of every file the same.
  const namesakes = Map.groupBy(actors, one => one.armature),
    actorName = ({ armature, id }) => (namesakes.get(armature).length > 1 ? id.replace(/^actor-/, '') : armature);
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
        `export const ACTORS = ${valueText(Object.fromEntries(actors.map(one => [actorName(one), one.sums])))} as const;`
      ].join('\n')
    );
  if (Object.keys(assets.clips).length)
    write(
      'src/data/clips.ts',
      `/** Pictures shown one after another: the slot of the sheet, the clips on it, and where each picture lies. */\nexport const CLIPS = ${valueText(assets.clips)};\n`
    );
  if (Object.keys(assets.particles).length)
    write(
      'src/data/particles.ts',
      `/** The particle systems by name, as the editor of Egret 5 wrote them: \`particles\` in \`src/kit/particles.ts\` shows one. */\nexport const PARTICLES = ${valueText(assets.particles)};\n`
    );
  if (Object.keys(assets.texts).length)
    write(
      'src/data/texts.ts',
      `/** The text files of the original by name. */\nexport const TEXTS: Readonly<Record<string, string>> = ${valueText(assets.texts)};\n`
    );
  const { tables, files: dataFiles } = toTables(assets.data, { freePlace });
  for (const one of dataFiles) write(one.path, one.text);
  write('tables.json', json(tables));

  // Skins become code. The classes of the game that they name become functions beside them.
  const controls = controlsOf(ledger.units, file => freePlace(inSource(file), true)),
    wornBy = new Map(),
    /** What a class wears by itself. One that does not say so may still name one skin alone. */
    wearsOf = unit => {
      const worn = wired.wornBy(unit.class);
      return (worn.length ? worn : unit.skins.length === 1 ? unit.skins.map(nameOf) : []).filter(Boolean);
    };
  for (const unit of ledger.units) {
    const kind = unit.kind === 'row' ? 'ItemRenderer' : controls.get(unit.class)?.base;
    for (const name of wearsOf(unit)) if (kind || !wornBy.has(name)) wornBy.set(name, kind ?? 'Component');
  }
  for (const [name, kind] of wired.dressed) if (!wornBy.has(name)) wornBy.set(name, kind);
  const views = createViews({
    ...{ skins, themeOf, controls, wornBy, freePlace, usual, say },
    nameOf: name => nameOf(name) ?? name,
    font: idOf,
    picture: name => assets.pictures.get(name)
  });
  for (const one of views.problems) problems.push(`${skins.get(one.skin)?.file ?? one.skin}: ${one.text}`);
  for (const one of views.files) write(one.path, one.text);
  const about = notesOf(ts, program, own);
  for (const [name, control] of views.used.controls) {
    const skin = control.unit && wearsOf(control.unit)[0];
    write(
      control.file + '.ts',
      controlText({
        ...{
          control,
          asked: control.props,
          changed: control.changed,
          skinned: control.skinned,
          skin: skin && views.names.get(skin),
          usual: usualText
        },
        about: control.unit && about.get(`${path.join(owner, control.unit.file)}#${name.replace(/^.*\./, '')}`),
        original: control.unit ? `${control.unit.file}:${control.unit.line}` : name
      })
    );
  }
  const all = [...views.files].sort((a, b) => (a.path < b.path ? -1 : 1)),
    ids = new Set(assets.slots.map(one => one.id)),
    crowded = all
      .map(({ path, text }) => [path, new Set(text.match(/(?<=')[^'\n]+(?=')/g)?.filter(id => ids.has(id))).size])
      .filter(([, count]) => count > 64);
  writePictures(openingPictures(skins.get(all[0]?.skin), isPicture));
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

  const theme = Object.entries(WEARS).flatMap(([control, kinds]) => {
    const [first, ...others] = kinds.flatMap(kind => {
      const skin = views.names.get(themeOf(`eui.${kind}`));
      return skin ? [{ kind, ...skin }] : [];
    });
    const more = others.filter(one => one.name !== first.name);
    return first
      ? [
          {
            control,
            ...first,
            note: more.length
              ? `  /** That of \`${first.kind}\`. Give the skin of ${more.map(one => `\`${one.kind}\`, \`${one.name}\``).join(', and of ')}, by itself. */\n`
              : ''
          }
        ]
      : [];
  });
  write(
    'src/skins/theme.ts',
    [
      ...new Set(theme.map(one => `import { ${one.name} } from './${path.posix.relative('src/skins', one.file)}.ts';`)),
      ...(theme.length ? [''] : []),
      '/** What controls wear that the code makes without a skin, as the theme of the original says. */',
      `export const THEME = {${theme.length ? `\n${theme.map(one => `${one.note}  ${one.control}: ${one.name}`).join(',\n')}\n` : ''}};`
    ].join('\n')
  );
  const radios = [...skins.values()].filter(({ children = [], slots = {} }) => {
    let alone = 0;
    (function visit(node) {
      if (node.kind === 'RadioButton' && node.props?.groupName === undefined) alone++;
      for (const one of [...(node.children ?? []), ...Object.values(node.slots ?? {}).flat()])
        if (one && typeof one === 'object') visit(one);
    })({ children, slots });
    return alone > 1;
  });
  if (radios.length && own.some(file => /\bRadioButtonGroup\b|\.groupName\s*=/.test(readText(file))))
    problems.push(
      say(
        `Radio buttons without a \`groupName\` are one group, \`'radioGroup'\`. The code of the original puts some into groups of their own: give those another \`group\` in ${radios.map(one => `\`${views.names.get(one.class)?.file}.ts\``).join(', ')}.`,
        `没有写 \`groupName\` 的单选按钮都算同一组 \`'radioGroup'\`。原作的代码又给其中一些另外分了组：请在 ${radios.map(one => `\`${views.names.get(one.class)?.file}.ts\``).join('、')} 里给它们写上不同的 \`group\`。`
      )
    );

  // Sources: what never touched the engine goes on as it is, and the rest is there to be read.
  const { libraries, byDeclaration } = takeLibraries({ ts, program, project, write, say, problems });
  sortDeclarations(ts, program, owner, byDeclaration);
  const files = new Map([...sources].map(([file, name]) => [file, inSource(name)]));
  /** The sources as modules, and those of them that need nothing but one another. */
  const readSources = () => {
    const modules = toModules({ ts, program, files, libraries: byDeclaration }),
      pure = new Set(modules.filter(one => !one.engine.length && !one.decorated && !one.already).map(one => one.file));
    for (let before = -1; before !== pure.size; ) {
      before = pure.size;
      for (const one of modules)
        if (pure.has(one.file) && one.uses.some(other => !pure.has(other))) pure.delete(one.file);
    }
    return { modules, pure };
  };
  let { modules, pure } = readSources();
  // One that is called like a file of the new project gets a name of its own, and those that use it know it by that.
  const hidden = modules.filter(one => pure.has(one.file) && places.has(`${one.file}.ts`.toLowerCase()));
  if (hidden.length) {
    for (const one of hidden) files.set(path.resolve(one.from), freePlace(one.file));
    ({ modules, pure } = readSources());
  }
  const hung = [...new Set(modules.flatMap(one => one.hung))];
  if (hung.length)
    problems.push(
      say(
        `The original hangs ${hung.map(one => `\`${one}\``).join(', ')} on \`window\` and calls it by its bare name. A mini game does not find that: write \`window.${hung[0]}\`, as the sources in \`design/original\` do now.`,
        `原作把 ${hung.map(one => `\`${one}\``).join('、')} 挂在 \`window\` 上，用的时候直接写名字。小游戏里这样写找不到，要写 \`window.${hung[0]}\`；\`design/original\` 里的源码已经改成这样。`
      )
    );
  const already = modules.filter(one => one.already).map(one => `\`${one.file}.ts\``);
  if (already.length)
    problems.push(
      say(
        `${already.length} sources are modules with imports of their own. They stand in \`design/original\` as they were, and those that never touch the engine can go to \`src\` from there: ${firstOf(already)}`,
        `有 ${already.length} 份源码本来就是自己写 import 的模块，都原样放在 \`design/original\`，其中与引擎无关的可以直接搬进 \`src\`：${firstOf(already)}`
      )
    );
  // A namespace is modules now, and what used it as an object has none.
  const objects = new Map();
  for (const one of modules)
    for (const { name, line, files } of one.objects) {
      const used = objects.get(name) ?? objects.set(name, { files, places: new Set() }).get(name);
      used.places.add(`${posix(path.relative(owner, one.from))}:${line}`);
    }
  for (const [name, { files, places }] of objects)
    problems.push(
      say(
        `The original uses the namespace \`${name}\` as an object, at ${firstOf([...places])}. It is modules now, and there is no such object: write one with the members that are needed there. They stand in ${files.length} files: ${firstOf(files.map(file => `\`${file}.ts\``))}`,
        `原作把命名空间 \`${name}\` 当成一个对象来用：${firstOf([...places])}。它已经拆成模块，没有这个对象了，那里要用到的成员请自己列成一个对象。它们分在 ${files.length} 个文件里：${firstOf(files.map(file => `\`${file}.ts\``))}`
      )
    );
  const borrowed = new Set(modules.flatMap(one => one.libraries));
  for (const { file, types } of byDeclaration.values())
    if (types && borrowed.has(file)) write(file, exportedTypes(ts, types).text);
  const kept = [],
    told = new Set(),
    homes = new Map();
  for (const one of modules) {
    if (!pure.has(one.file)) {
      write(`design/original/${one.file}.ts`, one.text);
      continue;
    }
    write(one.file + '.ts', quietFields(ts, one.text));
    kept.push(one.file + '.ts');
    for (const from of one.told) told.add(from);
    homes.set(posix(path.relative(owner, one.from)), one.file + '.ts');
  }
  const acting = modules
    .filter(one => pure.has(one.file) && one.acts && !modules.some(other => other.uses.includes(one.file)))
    .map(one => `\`${one.file}.ts\``);
  if (acting.length)
    problems.push(
      say(
        `These files do something as soon as they are loaded, and no other file asks for them. Import them in \`src/main.ts\` if the game needs that: ${acting.join(', ')}`,
        `这些文件一载入就会做事，但没有别的文件导入它们。游戏需要的话，在 \`src/main.ts\` 开头导入：${acting.join('、')}`
      )
    );

  // One that stands on another has to come after it, which fails where that one is still being loaded.
  const byFile = new Map(modules.map(one => [one.file, one])),
    reaches = (from, to, seen = new Set()) =>
      from === to ||
      (!seen.has(from) && Boolean(seen.add(from) && byFile.get(from)?.needs.some(one => reaches(one, to, seen))));
  for (const one of modules.filter(({ file }) => pure.has(file)))
    for (const other of one.early.filter(file => reaches(file, one.file)))
      problems.push(
        say(
          `\`${one.file}.ts\` needs \`${other}.ts\` as soon as it is loaded, and that one uses it in turn. Put both into one file, or import \`${one.file}.ts\` first in \`src/main.ts\`.`,
          `\`${one.file}.ts\` 一载入就要用 \`${other}.ts\`，后者又反过来用到它。请把两个文件并成一个，或在 \`src/main.ts\` 最前面先导入 \`${one.file}.ts\`。`
        )
      );

  for (const file of told) {
    const name = posix(path.relative(owner, file))
      .replace(/^(?:src|libs)\//, '')
      .replace(/\//g, '-');
    if (name !== 'promise.d.ts') write(`src/sdk/${name}`, readText(file));
  }
  // TypeScript has grown stricter since. What it asks about in a file that came over is let pass there, and named here.
  for (const [file, said] of troubleIn(ts, out, kept)) {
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
  const portrait = height >= width,
    now = new Date().toISOString();
  const subtitle = say('A game of Egret 5, rewritten for Egret 7.', '由白鹭 5 重写为白鹭 7 的游戏。'),
    // Players see this when somebody shares or searches for the page. It is what the original said of itself, or nothing.
    summary = summaryIn(html);
  write(
    'wing.project.json',
    json({
      ...{
        id: projectId,
        title,
        subtitle,
        mode: '2d',
        aspect: portrait ? '9:16' : '16:9',
        width,
        height,
        genre: 'casual'
      },
      ...{
        brief: say(
          `${title}, rewritten from Egret ${project.version ?? 5}.`,
          `《${title}》，从白鹭 ${project.version ?? 5} 重写而来。`
        ),
        controls: ''
      },
      ...{
        engineVersion: options.engineVersion,
        engine: options.engine ?? options.engineVersion,
        revision: 1,
        createdAt: now,
        updatedAt: now
      }
    })
  );
  write('slots.json', json({ slots: assets.slots }));
  write(
    'wing.game.json',
    json({
      title,
      subtitle,
      controls: '',
      genre: 'casual',
      summary,
      language: isChineseGame ? 'zh' : 'en',
      slots: assets.slots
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
  write('design/assets.json', json(assets.origins));
  write('design/ledger.json', json(ledgerOf(study, ledger.units, homes)));
  const screens = await takeScreens(study, ledger, options.browser, path.join(out, 'design/original/screens'));
  // The older engine plays such a motion otherwise than it is written.
  const different = [...skins].flatMap(([name, skin]) =>
    (skin.motions ?? [])
      .filter(motion => motion.items.some(item => item.jumps))
      .map(motion =>
        say(
          `\`${views.names.get(name)?.file}.ts\`, \`${motion.id}\`: Egret 5 keeps the numbers of this motion as text, so from the second step on its parts stand still and jump at the end of each step. Here they move as the motion was written.`,
          `\`${views.names.get(name)?.file}.ts\` 的 \`${motion.id}\`：白鹭 5 把这段动画里的数字当成文字，从第二步起部件会停住不动，到每一步结束时突然跳过去。这里按动画原本写的样子平滑播放。`
        )
      )
  );
  /** Where what a file of the original does is written: with the control that is there of it, or beside what has its place now. */
  const placeOf = (file, source) => {
    const own = [...controls.values()].filter(one => one.unit.file === source).map(one => one.file),
      units = ledger.units.filter(unit => unit.file === source),
      isEntry = units.some(unit => unit.kind === 'entry');
    // The template of Egret 5 calls its loading screen so. The new project has one that runs already.
    if (units.length > 0 && units.every(unit => unit.class === 'LoadingUI')) return 'src/scenes/loading';
    return isEntry || own.includes(file) || !places.has(`${file}.ts`.toLowerCase())
      ? file
      : (own[0] ?? freePlace(file));
  };
  const sourceOf = new Map(modules.map(one => [one.file, posix(path.relative(owner, one.from))])),
    unitOf = new Map(ledger.units.map(unit => [unit.class, unit.file])),
    anew = modules
      .filter(one => !pure.has(one.file))
      .map(({ file, uses }) => ({ file, uses, source: sourceOf.get(file) }));
  // The same plan for a program, which sorts the files into pieces of work (`auto/plan.mjs`).
  write(
    'design/plan.json',
    json({
      schemaVersion: 1,
      ...{ version: project.version ?? null, engine: options.engineVersion, kept },
      files: anew.map(({ file, uses, source }) => {
        const units = ledger.units.filter(unit => unit.file === source);
        return {
          ...{ source, original: `design/original/${file}.ts` },
          // On many disks `Main.ts` and the `main.ts` of the template are one file.
          place: units.some(unit => unit.kind === 'entry') ? 'src/main.ts' : `${placeOf(file, source)}.ts`,
          kinds: [...new Set(units.map(unit => unit.kind))],
          classes: units.map(unit => unit.class).filter(Boolean),
          units: units.map(unit => unit.id),
          lines: units.reduce((sum, unit) => sum + (unit.lines ?? 0), 0),
          things: units.reduce((sum, unit) => sum + unit.does.length, 0),
          uses: uses.filter(one => one !== file).map(one => sourceOf.get(one)),
          extends: [...new Set(units.flatMap(unit => unit.extends).map(name => unitOf.get(name)))].filter(
            one => one && one !== source
          ),
          skins: [...new Set(units.flatMap(unit => unit.skins).map(name => views.names.get(nameOf(name))?.file))]
            .filter(Boolean)
            .map(one => `${one}.ts`),
          steps: [...new Set(units.flatMap(unit => unit.does.flatMap(one => one.by ?? [])))]
        };
      })
    })
  );
  write(
    'design.md',
    briefText({
      ...{
        title,
        version: project.version ?? 5,
        say,
        ledger,
        kept,
        assets,
        tables,
        config: dataFiles.at(-1).path,
        actors,
        libraries,
        shaders,
        screens,
        left: assets.left,
        problems,
        different
      },
      textOf: source => readText(path.join(owner, source)),
      guide: Boolean(options.guide),
      modules: anew.map(one => ({ ...one, place: placeOf(one.file, one.source) })),
      skinFile: file => {
        const own = views.names.get(nameOf(file));
        return own && own.file + '.ts';
      }
    })
  );
  if (options.guide) write('design/how.md', readText(options.guide(chinese)));
  return {
    out,
    ...{ id: projectId, title, stage: [width, height, fit] },
    slots: assets.slots.length,
    skins: views.files.length,
    controls: views.used.controls.size,
    tables: Object.keys(tables).length,
    ...(shaders.length && { shaders: shaders.map(({ name, status, file }) => ({ name, status, file })) }),
    actors: actors.map(({ id, notes }) => ({ id, notes })),
    modules: { kept, anew: anew.map(one => one.file + '.ts') },
    libraries,
    left: assets.left,
    problems
  };
}
