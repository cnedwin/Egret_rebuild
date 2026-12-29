// SPDX-License-Identifier: Apache-2.0
/**
 * Reads a project of Egret 5: its sources, skins, themes and resources, and compiles it into an original that runs. What
 * lacks something to run with is read all the same.
 */
import fs from 'node:fs';
import path from 'node:path';
import { isInside, readClassicProject } from '../../classic-project.mjs';
import { refuse } from '../../inspect.mjs';
import { compilerFor, findCompiler, portProject } from '../../port.mjs';
import { checkRuns, readMappings } from '../../rewrite/coverage.mjs';
import { namesToAsk } from '../../rewrite/drawn.mjs';
import { keysUnder, readResources } from '../../rewrite/resources.mjs';
import { readSkin } from '../../rewrite/skins.mjs';
import { readSources } from '../../rewrite/sources.mjs';
import { EGRET5_WORDS } from './vocabulary.mjs';

const NOT_SKINS = /^(?:bin-debug|bin-release|libs|node_modules|template|scripts)\//;

function readSkins(owner) {
  const skins = [],
    problems = [];
  for (const key of keysUnder(owner)
    .filter(one => one.endsWith('.exml') && !NOT_SKINS.test(one))
    .sort())
    try {
      skins.push(readSkin(fs.readFileSync(path.join(owner, key), 'utf8'), key));
    } catch (error) {
      problems.push(`${key}: ${error.message}`);
    }
  return { skins, problems };
}

/** The skins that `*.thm.json` files give to classes. */
function readThemes(owner) {
  const themes = new Map(),
    problems = [];
  for (const key of keysUnder(owner).filter(one => /\.thm\.json$/.test(one) && !NOT_SKINS.test(one)))
    try {
      const { skins = {} } = JSON.parse(fs.readFileSync(path.join(owner, key), 'utf8').replace(/^\uFEFF/, ''));
      for (const [name, skin] of Object.entries(skins)) themes.set(name, skin);
    } catch (error) {
      problems.push(`${key}: ${error.message}`);
    }
  return { themes, problems };
}

/** Notes in every unit which skins it wears, and in every skin who wears it. */
function linkSkins(units, skins, themes) {
  const byName = new Map();
  for (const skin of skins)
    for (const name of [skin.class, `skins.${skin.class}`, skin.file])
      if (name && !byName.has(name)) byName.set(name, skin);
  for (const unit of units) {
    const named = [...unit.skins, themes.get(unit.class)]
      .map(name => byName.get(name?.replace(/^\.\//, '')))
      .filter(Boolean);
    unit.skins = [...new Set(named.map(skin => skin.file))];
    for (const skin of named) (skin.worn ??= new Set()).add(unit.id);
  }
}

const textsOf = owner =>
  keysUnder(owner).filter(key => /\.(?:ts|exml|json|xml|txt)$/.test(key) && !NOT_SKINS.test(key));

/** Tells whether the project itself holds some words, and neither chance nor a player has put them together. */
function holdsWords(owner) {
  const all = textsOf(owner)
      .map(key => fs.readFileSync(path.join(owner, key), 'utf8'))
      .join('\n')
      .replace(/\\n|\s+/g, ' '),
    known = new Map();
  return text => {
    if (!known.has(text)) known.set(text, all.includes(text));
    return known.get(text);
  };
}

/** Words of the project that may name a picture that no list holds. Those of the sources and skins come first. */
function wordsOf(owner, known) {
  const files = textsOf(owner),
    isData = key => Number(!/\.(?:ts|exml)$/.test(key));
  return namesToAsk(
    files.sort((one, other) => isData(one) - isData(other)).map(key => fs.readFileSync(path.join(owner, key), 'utf8')),
    known
  );
}

/** Compiles the project into an original that runs without the classic tools, and whose scripts lead to the sources. */
async function buildOriginal(options, out) {
  let scripts = [];
  try {
    const { migrate, source, notes } = await portProject({
      ...options,
      out,
      maps: true,
      onScripts: found => (scripts = found)
    });
    return { migrate, source, notes, scripts, stops: [] };
  } catch (error) {
    // What keeps a game from running does not keep it from being read.
    if (error.code !== 'PORT_REFUSED' || error.details.problems.some(one => one.code === 'PORT_OUTPUT')) throw error;
    return {
      ...{ scripts, notes: error.details.notes },
      stops: error.details.problems.map(({ code, path: at, message }) => ({ code, path: at, message }))
    };
  }
}

/**
 * What `study` goes on with: everything that the files tell, and where the original lies that runs. `options.old` is a
 * build that somebody else compiled, and stands in for it.
 */
export async function readEgret5(options, out) {
  const project = readClassicProject(options.source, options),
    { owner, properties } = project;
  if (!project.kind) refuse('STUDY_SOURCE', project.problems[0].message, { problems: project.problems });
  if (isInside(owner, out)) refuse('STUDY_OUTPUT', 'Write the output outside the project.');
  // A game that was only published has no sources to read, and can be studied on a computer without a compiler.
  const compiler =
    project.kind === 'project'
      ? compilerFor(options.typescript, owner, 'STUDY_TYPESCRIPT')
      : findCompiler(options.typescript, owner).compiler;
  const built = await buildOriginal(options, path.join(out, 'original'));
  fs.mkdirSync(out, { recursive: true });

  const page = project.page?.settings ?? {},
    { items, parts = new Map(), lists, problems } = readResources(owner),
    { skins, problems: broken } = readSkins(owner);
  const found =
    project.kind === 'project'
      ? readSources({
          ...{ words: EGRET5_WORDS, compiler, project, entry: page['entry-class'] },
          ...{ resources: items, parts, skins }
        })
      : { units: [], outside: [], uses: new Map(), problems: [], shaders: [] };
  const { themes, problems: unread } = readThemes(owner);
  linkSkins(found.units, skins, themes);
  const all = [...items.values()],
    pictures = all.filter(one => one.type === 'image').map(one => one.name),
    fonts = all.filter(one => one.type === 'font' || one.holds === 'font').map(one => one.name),
    isListed = name => items.has(name) || parts.has(name),
    inSkins = new Map();
  for (const skin of skins)
    for (const name of skin.sources) inSkins.set(name, [...(inSkins.get(name) ?? []), skin.file]);

  const compiled = built.scripts.map(({ source, text, map }) => ({
      ...{ file: source, text, mappingsOf: () => map && readMappings(map) }
    })),
    checksOf = counted => checkRuns({ ts: compiler?.ts, owner, scripts: compiled }, counted);

  return {
    ...{ owner, page, checksOf, web: options.old ?? path.join(out, 'original', 'web') },
    ...{ stops: built.stops, notes: built.notes, migrate: built.migrate, source: built.source },
    ...{ version: project.version, saidVersion: properties?.engineVersion ?? properties?.egret_version },
    modules: (properties?.modules ?? project.modules ?? []).map(one => one.name ?? one.module ?? one.key),
    scripts: project.page?.scripts?.map(one => one.src),
    // What the running game is asked for by name, what only its own files say, and what they may still ask for.
    keys: [...pictures, ...fonts, ...parts.keys()].filter(name => !name.includes('.')),
    ...{ holds: holdsWords(owner), words: wordsOf(owner, isListed) },
    ...{ units: found.units, outside: found.outside, shaders: found.shaders },
    skins: skins.map(({ children, slots, changes, props, worn, ...one }) => ({
      ...{ ...one, size: [props.width ?? null, props.height ?? null], worn: [...(worn ?? [])] }
    })),
    interfaces: skins.map(({ worn, ...one }) => one),
    resources: all.map(({ list, ...one }) => {
      const uses = [...(found.uses.get(one.name) ?? []), ...(inSkins.get(one.name) ?? [])];
      return { ...one, uses: [...new Set(uses)].slice(0, 12) };
    }),
    groups: lists,
    missing: [...inSkins]
      .filter(([name]) => !isListed(name) && !/[\/{.]/.test(name))
      .map(([name, where]) => ({ name, where })),
    problems: [...problems, ...broken, ...unread, ...found.problems]
  };
}
