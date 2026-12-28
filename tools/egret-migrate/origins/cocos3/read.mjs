// SPDX-License-Identifier: Apache-2.0
/**
 * Reads a project of Cocos Creator 3.8: its scripts, its scenes and prefabs, its motions and its assets. Much of such a
 * game stands in no script. The editor ties a button to a method and fills in the numbers of a class, and all of that is
 * told here with the class that it belongs to. The original that runs is a build for the web that lies ready.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../../classic-project.mjs';
import { refuse } from '../../inspect.mjs';
import { compilerFor } from '../../port.mjs';
import { checkRuns } from '../../rewrite/coverage.mjs';
import { readSources } from '../../rewrite/sources.mjs';
import { readAssets } from './metas.mjs';
import { readTree } from './nodes.mjs';
import { findCocos, findWebBuilds, readCocosProject, readJson } from './project.mjs';
import { cutBundles, mapScript, staleOf } from './scripts.mjs';
import { COCOS3_WORDS } from './vocabulary.mjs';

/** What `study` and the new project call the kinds of assets. */
const TYPES = { picture: 'image', sound: 'sound', font: 'font', bitmapFont: 'font', json: 'json', text: 'txt' };

/** The lists in which the parts of the engine keep what they call, and what a player did by then. */
const CALLS = {
  ...{
    clickEvents: 'press',
    checkEvents: 'change',
    slideEvents: 'change',
    scrollEvents: 'scroll',
    pageEvents: 'scroll'
  },
  ...{ editingDidBegan: 'input', textChanged: 'input', editingDidEnded: 'input', editingReturn: 'input' }
};

/** Every node of a tree with the parts of it. */
function* partsIn(node) {
  for (const part of node.parts) yield { node, part };
  for (const child of node.children) yield* partsIn(child);
}

/**
 * What steps can find by its name, for somebody who has not the scenes and prefabs themselves: the nodes that say something,
 * hear a finger, are hidden at first or have a script, with what lies around them. A prefab in another one is told once.
 */
export function outlineOf(trees) {
  const wordsOf = text => JSON.stringify(text.length > 60 ? `${text.slice(0, 60)}…` : text),
    toldOf = ({ active, parts }) => [
      ...(active ? [] : ['hidden at first']),
      ...parts.filter(one => one.script).map(one => one.script.class),
      ...parts.filter(one => one.props.string).map(one => wordsOf(one.props.string)),
      ...parts.flatMap(({ props }) =>
        Object.entries(CALLS).flatMap(([name, how]) =>
          (props[name] ?? []).filter(Boolean).map(({ part, method }) => `${how} calls ${part}.${method}`)
        )
      )
    ],
    rowsOf = (node, deep, from) => {
      const isOther = node.prefab !== undefined && node.prefab !== from,
        told = [...toldOf(node), ...(isOther ? [`the prefab ${node.prefab}`] : [])],
        rows = isOther ? [] : node.children.flatMap(child => rowsOf(child, deep + 1, from));
      return told.length || rows.length ? [`${'  '.repeat(deep)}${[node.name, ...told].join(' · ')}`, ...rows] : [];
    };
  return trees
    .map(({ file, kind, root }) => {
      // A scene is no node that anybody finds.
      const rows = (kind === 'scene' ? root.children : [root]).flatMap(node => rowsOf(node, 1));
      return `${[file, ...rows].join('\n')}\n`;
    })
    .join('\n');
}

/** What was filled in, with the names of assets for their ids. Nothing is left of what points to a node or a part. */
function plain(value, assets) {
  if (value === null || typeof value !== 'object') return value ?? undefined;
  // Data of a script may have such names as well, but not those alone. An event has the method of a part.
  const names = Object.keys(value).join();
  if (/^node(?:,part(?:,method(?:,data)?)?)?$/.test(names)) return undefined;
  if (names === 'asset') return assets.at(value.asset)?.name;
  const kept = Object.entries(value)
    .map(([name, one]) => [name, plain(one, assets)])
    .filter(([, one]) => one !== undefined);
  if (!kept.length) return undefined;
  return Array.isArray(value) ? kept.map(([, one]) => one) : Object.fromEntries(kept);
}

/**
 * The sounds that begin by themselves as soon as their node is there. Each belongs to the script that stands nearest, on that
 * node or around it, and else to one that leads the tree. Where there is no script at all, nobody has it. What a scene has
 * from a prefab is told with the prefab, unless only the scene has a script for it, and then once.
 */
export function soundsIn(trees, assets) {
  const leaders = leadersOf(trees),
    all = trees.flatMap(({ file, root }) => {
      const found = [];
      (function look(node, around, isHidden, from) {
        const script = node.parts.find(one => one.script)?.script ?? around,
          hides = isHidden || node.active === false,
          brought = node.prefab ? [...from, node.prefab] : from;
        for (const { type, props, enabled } of node.parts) {
          const { clip, loop = false, playOnAwake = true, volume = 1 } = props,
            sound = type === 'cc.AudioSource' && enabled !== false && playOnAwake && clip && assets.at(clip.asset);
          if (sound)
            found.push({
              ...{ file, node, clip: sound.id, name: sound.name, loops: loop, volume, isHidden: hides, brought },
              script: script ?? leaders.get(file)[0]
            });
        }
        for (const child of node.children) look(child, script, hides, brought);
      })(root, undefined, false, []);
      return found;
    }),
    has = new Set(all.filter(one => one.script).map(one => `${one.file} ${one.clip}`)),
    told = new Set();
  return all.filter(({ file, node, clip, script, brought }) => {
    const key = `${file} ${clip} ${script?.file} ${script?.class}`;
    if (node.prefab && (brought.some(one => has.has(`${one} ${clip}`)) || told.has(key))) return false;
    told.add(key);
    return true;
  });
}

/** What scenes and prefabs tie to the classes of the game: the methods that their controls call, and what is filled in. */
function wiredIn(trees, assets) {
  const wired = [],
    filled = new Map();
  for (const { file, root } of trees) {
    const all = [...partsIn(root)],
      place = node => `${file}:${node.line} ${node.path}`;
    for (const { node, part } of all) {
      for (const [list, kind] of Object.entries(CALLS))
        for (const { node: at, part: name, method, data } of part.props[list] ?? []) {
          const to = all.find(one => one.node.path === at && one.part.type === name)?.part.script,
            given = data === undefined ? '' : JSON.stringify(data);
          if (to && method)
            wired.push({ ...to, method, kind, what: `${node.name} ${list} → ${method}(${given}) · ${place(node)}` });
        }
      const values = part.script && plain(part.props, assets);
      if (!values) continue;
      // Many copies of a row are filled in alike.
      const key = JSON.stringify([part.script.file, part.script.class, values]);
      if (!filled.has(key)) filled.set(key, { script: part.script, values, places: [] });
      filled.get(key).places.push(place(node));
    }
  }
  for (const { script, values, places } of filled.values()) {
    const more = places.length > 1 ? ` and ${places.length - 1} more` : '';
    wired.push({ ...script, kind: 'numbers', values, what: `filled in at ${places[0]}${more}` });
  }
  for (const { script, name, loops, file, node } of soundsIn(trees, assets)) {
    const what = `${name} begins by itself${loops ? ', again and again' : ''}`;
    if (script) wired.push({ ...script, kind: 'sound', what: `${what} · ${file}:${node.line} ${node.path}` });
  }
  return wired;
}

/**
 * The class that leads each scene and prefab: the one that lies nearest to its first node. What lies deeper belongs to a
 * row, a button or the like. Of two that lie there side by side, the one that is found in more places only helps.
 */
function leadersOf(trees) {
  const keyOf = ({ part: { script } }) => `${script.file} ${script.class}`,
    lying = trees.map(({ file, root }) => {
      const all = [...partsIn(root)].filter(({ node, part }) => part.script && !node.prefab),
        depth = ({ node }) => node.path.split('/').length,
        least = Math.min(...all.map(depth));
      return { file, all, near: all.filter(one => depth(one) === least) };
    }),
    spread = new Map();
  for (const { all } of lying) for (const one of new Set(all.map(keyOf))) spread.set(one, (spread.get(one) ?? 0) + 1);
  const leastOf = near => Math.min(...near.map(one => spread.get(keyOf(one)))),
    helpers = new Set(lying.flatMap(({ near }) => near.map(keyOf).filter(one => spread.get(one) > leastOf(near))));
  return new Map(
    lying.map(({ file, near }) => [file, near.filter(one => !helpers.has(keyOf(one))).map(({ part }) => part.script)])
  );
}

/** Every address that a script may ask an asset for. Many games keep the first folders of it in one place. */
function namesOf(assets) {
  const found = new Map(),
    short = new Map();
  for (const one of assets.all) {
    if (!one.load || one.kind === 'frame') continue;
    const { name, file, kind } = one,
      told = { name, file, type: TYPES[kind] ?? kind, ...(kind === 'json' && { holds: 'data' }) };
    // A picture is mostly asked for by what the editor makes of it.
    for (const part of kind === 'picture' ? ['', '/spriteFrame', '/texture'] : ['']) {
      const steps = `${one.load}${part}`.split('/');
      found.set(steps.join('/'), told);
      for (let n = 1; n < steps.length - 1; n++) {
        const less = steps.slice(n).join('/');
        short.set(less, short.has(less) ? undefined : told);
      }
    }
  }
  for (const [less, told] of short) if (told && !found.has(less)) found.set(less, told);
  return found;
}

/** Tells whether the project itself holds some words, and neither chance nor a player has put them together. */
function holdsWords(owner, assets) {
  const files = assets.all.filter(one => /^(?:script|scene|prefab|clip|json|text|map)$/.test(one.kind)),
    all = files
      .map(one => fs.readFileSync(path.join(owner, one.file), 'utf8'))
      .join('\n')
      .replace(/\\n|\s+/g, ' ');
  return text => all.includes(text);
}

/**
 * Where a build was not made from these sources, script by script. A compiler leaves out a word or two by itself, and in
 * a build for players, which is not for debugging, also what nothing calls.
 */
function differencesIn({ missing, scripts }, isForDebugging) {
  const nameAll = all => {
    const names = all.slice(0, 4).map(one => (one.name ? `${one.name}, line ${one.line}` : `line ${one.line}`));
    return `${names.join('; ')}${all.length > names.length ? '; …' : ''}`;
  };
  const told = scripts.flatMap(({ file, functions, texts, numbers }) => {
    const words = { all: texts.all + numbers.all, missing: [...texts.missing, ...numbers.missing] },
      isOther =
        (isForDebugging && functions.missing.length > 0) ||
        words.missing.length > Math.max(2, words.all * (isForDebugging ? 0.05 : 0.2));
    if (!isOther) return [];
    const lacks = Object.entries({ functions, 'texts and numbers': words })
      .filter(([, one]) => one.missing.length)
      .map(([what, one]) => `${one.missing.length} of its ${one.all} ${what} (${nameAll(one.missing)})`);
    return [{ path: file, message: `The build lacks ${lacks.join(', and ')}.` }];
  });
  return [...missing.map(file => ({ path: file, message: 'The build does not have this script.' })), ...told];
}

/**
 * Opens the project in a folder, with all that its files tell before a script is read. `web` is the build for the web that
 * it is played with, one of its own unless given, and `code` the error for a folder without such a project.
 */
export function openCocos(folder, web, code) {
  const found = findCocos(folder);
  if (!found || found.problem) refuse(code, found?.problem.en ?? 'This folder holds no project of Cocos.');
  const { root: owner } = found,
    builds = web ? [{ folder: web }] : findWebBuilds(owner),
    chosen = builds[0]?.folder,
    /** Where that lies in the project, for whoever is told of it. */
    build = chosen && isInside(owner, chosen) ? path.relative(owner, chosen).split(path.sep).join('/') : undefined,
    project = readCocosProject(owner, chosen),
    assets = readAssets(project),
    problems = [...project.problems, ...assets.problems],
    trees = assets.all
      .filter(one => one.kind === 'scene' || one.kind === 'prefab')
      .flatMap(one => {
        try {
          return [{ name: one.name, ...readTree(one.file, project, assets) }];
        } catch (error) {
          problems.push(`${one.file}: ${error.message}`);
          return [];
        }
      }),
    isPlugin = file => readJson(path.join(owner, `${file}.meta`)).userData?.isPlugin === true,
    [plugins, scripts] = [true, false].map(is =>
      assets.all.filter(one => one.kind === 'script' && isPlugin(one.file) === is).map(one => one.file)
    );
  problems.push(...trees.flatMap(one => one.problems));
  if (builds.length > 1)
    problems.push([
      `The project has ${builds.length} builds for the web, and the one in ${build} is used: one for phones goes first, then one for debugging, then the newest. To have another, name its folder with --old.`,
      `工程里有 ${builds.length} 份网页版，用的是 ${build}：先挑手机端的，再挑调试版，再挑最新的。想用另外一份，就用 --old 指出它的文件夹。`
    ]);
  return { owner, web: chosen, build, project, assets, trees, plugins, scripts, problems };
}

/**
 * What `study` goes on with: everything that the files tell, and where the original lies that runs. `options.old` is a
 * build for the web that lies elsewhere.
 */
export async function readCocos3(options, out) {
  const { owner, web, build, project, assets, trees, plugins, scripts, problems } = openCocos(
    options.source,
    options.old,
    'STUDY_SOURCE'
  );
  if (isInside(owner, out)) refuse('STUDY_OUTPUT', 'Write the output outside the project.');
  const compiler = compilerFor(options.typescript, owner, 'STUDY_TYPESCRIPT'),
    names = namesOf(assets),
    stops = [];
  if (!web)
    stops.push({
      ...{ code: 'STUDY_NO_BUILD', path: 'build/web-mobile' },
      message: 'The project has no build for the web. Build it for Web Mobile in Cocos Creator, or pass --old with one.'
    });
  fs.mkdirSync(out, { recursive: true });
  // The build stays as it was read, whatever becomes of the project.
  const at = path.join(out, 'original', 'web');
  if (web && !options.old) fs.cpSync(web, at, { recursive: true });

  // What a browser counts in the build tells what ran in the sources, once each script there is laid beside its own.
  const { ts } = compiler,
    built = web ? cutBundles(web, assets) : { scripts: [], scrambled: [] },
    isScrambled = built.scrambled.length > 0,
    compiled = built.scripts.map(({ file, text, mappings }) => ({
      ...{ file, text, mappingsOf: source => mappings ?? mapScript(source, text, ts) }
    })),
    stale = web ? staleOf(built, { root: owner, roots: project.roots }, ts) : { missing: [], scripts: [] },
    // Which scripts are not in what nobody can read is not known.
    notes = differencesIn({ ...stale, ...(isScrambled && { missing: [] }) }, web && findWebBuilds(web)[0]?.isDebug);
  if (isScrambled)
    problems.push([
      `The code of the build was scrambled after it was made, as by an obfuscator (${built.scrambled.join(', ')}). The game can be played all the same, but nothing tells which parts of its code ran.`,
      `这个网页版的代码混淆过（${built.scrambled.join('、')}），和源码对不上号。游戏照样能玩，只是看不出哪些代码运行过。`
    ]);

  const code = readSources({
    ...{ words: COCOS3_WORDS, compiler, project: { owner, roots: project.roots, scripts } },
    ...{ resources: names, skins: trees, wired: wiredIn(trees, assets) }
  });

  const worn = new Map();
  for (const [tree, scripts] of leadersOf(trees))
    for (const { file, class: name } of scripts) {
      const unit = code.units.find(one => one.file === file && one.class === name);
      if (!unit || unit.skins.includes(tree)) continue;
      unit.skins.push(tree);
      worn.set(tree, [...(worn.get(tree) ?? []), unit.id]);
    }

  // Where each asset is spoken of: in the code by its address, and in scenes and prefabs by its id.
  const uses = new Map(),
    use = (file, place) => uses.set(file, [...(uses.get(file) ?? []), place]);
  for (const [name, places] of code.uses) for (const place of places) use(names.get(name).file, place);
  for (const tree of trees)
    for (const id of [...tree.assets, ...tree.clips]) if (assets.at(id)) use(assets.at(id).file, tree.file);

  return {
    ...{ owner, web: options.old ?? at, build, stops, notes, isScrambled },
    checksOf: counted => checkRuns({ ts, owner, scripts: compiled }, counted),
    page: {
      'content-width': String(project.stage.width),
      'content-height': String(project.stage.height),
      ...{ 'scale-mode': project.stage.fit, 'frame-rate': String(project.frameRate) }
    },
    ...{ version: project.version, modules: [], scripts: plugins },
    // What the running game calls by its id has a name here.
    keys: Object.fromEntries(assets.all.filter(one => one.kind !== 'script').map(one => [one.id, one.name])),
    ...{ holds: holdsWords(owner, assets), words: [] },
    ...{ units: code.units, outside: code.outside, shaders: code.shaders },
    skins: trees.map(tree => ({
      ...{ class: tree.name, file: tree.file, kind: tree.kind, words: tree.words },
      size: tree.kind === 'scene' ? [project.stage.width, project.stage.height] : tree.root.size,
      sources: [...new Set(tree.assets.map(id => assets.at(id)?.name).filter(Boolean))],
      worn: worn.get(tree.file) ?? []
    })),
    interfaces: trees,
    resources: assets.all
      .filter(one => !/^(?:frame|script|scene)$/.test(one.kind))
      .map(({ name, file, kind, load, bundle }) => ({
        ...{ name, file, type: TYPES[kind] ?? kind, ...(kind === 'json' && { holds: 'data' }) },
        ...(load && { load: bundle === 'resources' ? load : `${bundle}: ${load}` }),
        uses: [...new Set(uses.get(file) ?? [])].slice(0, 12)
      })),
    ...{ groups: project.bundles, missing: [] },
    problems: [...problems, ...code.problems]
  };
}
