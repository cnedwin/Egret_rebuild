// SPDX-License-Identifier: Apache-2.0
/**
 * A preview bench: an agent looks at one model of the game it is building, at any stage of its work, in about a second.
 *
 * An agent that builds a model in code used to see it first in the playtest after its turn, small and among
 * everything else, when it had stopped working on it. Here it names a module and gets a picture of the model from the
 * sides it asks for, on a floor in a plain studio, with what a picture does not tell: its size, its triangles and draws,
 * its parts, its textures, what Wing's model check finds, loose pieces and thin places. A module that fails is told with
 * the file and the line of the first error.
 *
 * `lookAtModel` bundles the module (`model-look-bundle.mjs`), runs it in a page of a browser Wing starts outside the
 * agent's sandbox (`model-look-browser.mjs`), and has the page make, measure and draw the model (`model-look-page.mjs`).
 * `lendModelLook` lends that to the agent of one build over files in the game's folder, which work in every sandbox: a
 * request is a file the agent's side writes, an answer one Wing writes. Codex runs a script for it
 * (`model-look-client.mjs`, copied to `.wing/studio/look.mjs`), Claude Code, which has no shell, calls a tool
 * (`model-look-mcp.mjs`), and a model by API answers with an action (`model-studio.mjs`).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectEngineDir } from './engine-versions.mjs';
import { budgetOf, checkModels, modelDocument, slotBudgets } from './model-check.mjs';
import { assetsRead, openBench } from './model-look-browser.mjs';
import { MODULE_URL, bundleModel, mostlyIn, tellError } from './model-look-bundle.mjs';
import { LOOK_FOLDER, LOOK_ID, LOOK_SCRIPT } from './model-look-client.mjs';
import { publicModule, validSegment } from './project-modules.mjs';
import { AGENT_PICTURE_SIDE } from './studio-pictures.mjs';

export { LOOK_FOLDER, LOOK_SCRIPT };

/** The sides a look names, and those it shows unless asked for others. */
export const LOOK_VIEWS = ['front', 'back', 'left', 'right', 'top', 'three-quarter', 'back-left'];
const USUAL_VIEWS = ['front', 'three-quarter', 'right', 'back-left'];
export const LOOK_DRAWS = ['lit', 'clay', 'parts', 'silhouette'];
/** How many pictures an agent gets in one turn: past them a look still answers with its numbers. */
export const LOOKS_PER_TURN = 24;
/** How many pictures stay in the folder; an agent looks at one as soon as it has it. */
const PICTURES_KEPT = 12;
/** How long a model may take to make, in milliseconds, before a look says so: a player waits for it at every start. */
const SLOW_MS = 1000;
/**
 * The advice an agent needs once, by the number it is about, and whether that number has grown so much since it was told
 * that it is told again. Ten more hundredths of the surface that are thin are something new made thin. The time one
 * model takes differs by more than a third from look to look while other programs work: it has to be half as long again.
 */
const GROWN = { thin: (before, now) => now >= before + 10, buildMs: (before, now) => now >= before * 1.5 };
/** How often Wing looks for requests, how many wait, and the largest request read. */
const WATCH_MS = 100;
export const WAITING = 8;
const REQUEST_BYTES = 64 * 1024;
/** The largest picture and the largest .glb taken from the page. */
const PICTURE_BYTES = 4 * 1024 * 1024;
const GLB_BYTES = 48 * 1024 * 1024;
/** How many of the things a .glb does not hold are told one by one. */
const LOSSES = 30;
/** Who writes the .glb files a look exports, as the file says: a look replaces no other file. */
const GLB_WRITER = 'Egret Engine World3D';

/** A request the bench cannot do, told in the words the agent reads. */
class BadRequest extends Error {}

const refuse = text => {
  throw new BadRequest(text);
};
const oneOf = names => names.map(name => `"${name}"`).join(', ');

/** A path of a request as the bench knows it: relative to the game's folder, with forward slashes. */
function inGame(dir, value) {
  const file = value.replaceAll('\\', '/');
  // An agent often names a file by its whole path: one inside the game's folder is as good.
  if (!path.isAbsolute(value)) return file.replace(/^(?:\.\/)+/, '');
  const relative = path.relative(dir, value).replaceAll('\\', '/');
  return relative.startsWith('../') || path.isAbsolute(relative) ? file : relative;
}

/**
 * A request as the bench takes it, everything in it checked: it comes from an agent, by a file anyone who can write in
 * the game's folder could have written. Throws `BadRequest` with what is wrong with it.
 */
export function readRequest(dir, request) {
  if (!request || typeof request !== 'object' || Array.isArray(request)) refuse('A look is asked for with an object.');
  const known = ['model', 'name', 'args', 'views', 'part', 'zoom', 'at', 'draw', 'time', 'clip', 'size', 'export'];
  const strange = Object.keys(request).filter(key => !known.includes(key));
  if (strange.length)
    refuse(
      `A look does not know ${oneOf(strange.slice(0, 3).map(key => key.slice(0, 40)))}. It takes: ${known.join(', ')}.`
    );
  const text = (key, most = 120) => {
    const value = request[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'string' || !value.trim() || value.length > most)
      refuse(`\`${key}\` is a text of at most ${most} characters.`);
    return value;
  };
  const number = (key, least, most) => {
    const value = request[key];
    if (value === undefined || value === null) return undefined;
    if (typeof value !== 'number' || !(value >= least && value <= most))
      refuse(`\`${key}\` is a number from ${least} to ${most}.`);
    return value;
  };
  const model = inGame(
    dir,
    text('model', 1000) ?? refuse('`model` names the module that makes the model, such as "src/models/knight.ts".')
  );
  if (!publicModule(dir, model))
    refuse(
      `There is no module ${JSON.stringify(model.slice(0, 200))} in the game's folder. \`model\` is a .ts, .mjs or .js file of the game, such as "src/models/knight.ts".`
    );
  const args = request.args ?? undefined;
  if (args !== undefined && (!Array.isArray(args) || args.length > 16 || JSON.stringify(args).length > 16_384))
    refuse('`args` is a list of at most 16 values for the exported function.');
  let views = request.views ?? USUAL_VIEWS;
  if (!Array.isArray(views)) views = [views];
  if (!views.length || views.length > 6) refuse('`views` is a list of one to six views.');
  for (const view of views) {
    const angles =
      Array.isArray(view) &&
      view.length === 2 &&
      view.every(value => typeof value === 'number' && Math.abs(value) <= 360) &&
      Math.abs(view[1]) <= 90;
    if (!angles && !LOOK_VIEWS.includes(view))
      refuse(`A view is one of ${oneOf(LOOK_VIEWS)}, or [turn, rise] in degrees with the rise from -90 to 90.`);
  }
  const at = request.at ?? undefined;
  if (at !== undefined && !(Array.isArray(at) && at.length === 3 && at.every(Number.isFinite)))
    refuse("`at` is the point to look at, [x, y, z] in the model's own units.");
  const mode = request.draw ?? 'lit';
  if (!LOOK_DRAWS.includes(mode)) refuse(`\`draw\` is one of ${oneOf(LOOK_DRAWS)}.`);
  const size = Math.round(number('size', 160, 4096) ?? AGENT_PICTURE_SIDE);
  const into = text('export', 1000) && inGame(dir, text('export', 1000));
  const target = into ? exportFile(dir, into) : null;
  return {
    model,
    name: text('name'),
    args,
    views,
    part: text('part'),
    zoom: number('zoom', 0.25, 8) ?? 1,
    at,
    mode,
    time: number('time', 0, 60),
    clip: text('clip'),
    size: Math.min(size, AGENT_PICTURE_SIDE),
    wanted: size,
    export: into,
    target
  };
}

/**
 * Whether a folder of the game, there or yet to be made, is where its name says: through a link that leads out of the
 * game, Wing would write somewhere else.
 */
function ownPlace(dir, relative) {
  try {
    let folder = path.join(fs.realpathSync.native(dir), ...relative.split('/'));
    while (!fs.lstatSync(folder, { throwIfNoEntry: false })) folder = path.dirname(folder);
    return fs.realpathSync.native(folder) === folder && fs.statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/** The .glb a look may write: under the game's own `assets/`, through no link, over no file of another origin. */
function exportFile(dir, relative, expected) {
  const parts = relative.split('/');
  if (parts.length < 2 || parts[0] !== 'assets' || !parts.every(validSegment) || !/\.glb$/i.test(relative))
    refuse('`export` names a .glb file under assets/, such as "assets/knight.glb".');
  if (!ownPlace(dir, path.dirname(relative))) refuse(`${relative} does not lie in the game's own assets/ folder.`);
  const file = path.join(fs.realpathSync.native(dir), ...parts);
  const there = fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });
  const stamp = there && [there.dev, there.ino, there.size, there.mtimeNs, there.ctimeNs].join('/');
  if (expected) {
    if (expected.file !== file || expected.stamp !== stamp)
      refuse(`${relative} changed during the preview. Check it before exporting again.`);
  } else if (there && !(there.isFile() && writtenByLook(file)))
    refuse(`${relative} is there and was not written by the engine's exporter: give the model another name.`);
  return { file, stamp };
}

/** Only the asset's own generator identifies the writer; a source named elsewhere can belong to imported art. */
function writtenByLook(file) {
  try {
    const asset = modelDocument(file)?.asset;
    return asset?.version === '2.0' && asset.generator === GLB_WRITER;
  } catch {
    return false;
  }
}

/** Writes a file whole or not at all: beside its place first, then into it. */
function writeWhole(file, bytes, verify) {
  const beside = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  try {
    fs.writeFileSync(beside, bytes, { flag: 'wx' });
    verify?.(beside);
    fs.renameSync(beside, file);
  } catch (error) {
    if (error.code !== 'EEXIST') fs.rmSync(beside, { force: true });
    throw error;
  }
}

/** The width and height of a JPEG, from its frame header; null when it is not one. */
export function jpegSize(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return { height: bytes.readUInt16BE(at + 5), width: bytes.readUInt16BE(at + 7) };
    at += 2 + bytes.readUInt16BE(at + 2);
  }
  return null;
}

const words = (value, most) =>
  String(value ?? '')
    .replace(/[\x00-\x1f\x7f]+/g, ' ')
    .slice(0, most);
const count = value => (Number.isFinite(value) && value > 0 ? Math.round(value) : 0);
const extent = value => [0, 1, 2].map(k => (Number.isFinite(value?.[k]) ? Number(Number(value[k]).toPrecision(4)) : 0));
const texts = (value, most, characters = 600) =>
  (Array.isArray(value) ? value : []).slice(0, most).map(item => words(item, characters));

/** What the page says of one model, in the shape and the size a look promises, whatever the module did to the page. */
function modelTold(raw) {
  return {
    name: words(raw?.name, 80) || 'model',
    size: extent(raw?.size),
    triangles: count(raw?.triangles),
    draws: count(raw?.draws),
    materials: count(raw?.materials),
    buildMs: count(raw?.buildMs),
    parts: (Array.isArray(raw?.parts) ? raw.parts : []).slice(0, 200).map(part => ({
      name: words(part?.name, 80),
      triangles: count(part?.triangles),
      size: extent(part?.size),
      ...(count(part?.count) > 1 ? { count: count(part.count) } : {}),
      ...(count(part?.pieces) > count(part?.count) ? { pieces: count(part.pieces) } : {})
    })),
    clips: (Array.isArray(raw?.clips) ? raw.clips : [])
      .slice(0, 40)
      .map(clip => ({ name: words(clip?.name, 80), duration: Number(clip?.duration) || 0 })),
    textures: [],
    problems: [],
    unchecked: '',
    notes: texts(raw?.notes, 20),
    advice: { thin: { amount: count(raw?.thin?.amount), text: words(raw?.thin?.text, 600) } }
  };
}

/** The textures of one model, as the page says: `{ width, height, count, bytes }` for each size, the heaviest first. */
const texturesTold = raw =>
  (Array.isArray(raw) ? raw : []).slice(0, 40).map(size => ({
    width: count(size?.width),
    height: count(size?.height),
    count: count(size?.count),
    bytes: count(size?.bytes)
  }));

/** The advice on how long a model takes to make; `most` is where most of the time goes (`mostlyIn`), if that is known. */
function timeAdvice(ms, most) {
  if (ms <= SLOW_MS) return { amount: ms, text: '' };
  const where = most
    ? ` ${Math.round(most.share * 100)} % of that goes into the function at ${most.file}:${most.line}.`
    : '';
  return {
    amount: ms,
    text: `It takes ${ms.toLocaleString('en-US')} ms to make each time the game starts, and the player waits.${where} Up to ${SLOW_MS.toLocaleString('en-US')} ms nothing needs doing; past it do less, or have \`export\` bake it to a .glb, which tells what the file does not hold.`
  };
}

/** The slots of the game in `dir`, as Wing kept them and as its agent writes them now: none while a file is broken. */
const slotsOf = dir =>
  ['slots.json', 'wing.game.json'].flatMap(name => {
    try {
      const { slots } = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      return Array.isArray(slots) ? slots : [];
    } catch {
      return [];
    }
  });

/**
 * The triangles a model may have as its slot tells, 0 for none: the slot of the model's own name, then the one that names
 * the module as its `source`, then what a playtest gives a slot of the model's or the file's name (`budgetOf`: the slot
 * `city` speaks for `city-capital`). The source and the file's name tell of a model that is the only one looked at.
 */
function budgetIn(slots, file, name, alone) {
  const budgets = slotBudgets(slots);
  if (Object.hasOwn(budgets, name)) return budgets[name];
  const own = slots.filter(slot => typeof slot?.source === 'string' && slot.source.replace(/^\.\//, '') === file);
  const given = alone ? own.map(({ id }) => budgetOf(budgets, String(id))) : [];
  const called = alone ? path.basename(file).replace(/\.[^.]+$/, '') : '';
  return Math.max(0, ...given) || budgetOf(budgets, name) || budgetOf(budgets, called);
}

/**
 * What Wing's model check finds in the model at `index`, as after a playtest: `{ problems, notes }`. The model may have
 * the `budget` of its slot, where one was found for it. What is not checked by `until` is told as a
 * note, with the reason in `unchecked`.
 */
async function findingsOf(page, index, { name }, budget, until) {
  await page.evaluate(([at, id]) => window.__wingLook.standIn(at, id), [index, name]);
  const { models, reasons, error } = await checkModels(page, { budgets: budget ? { [name]: budget } : {}, until });
  // A model of lines and points has nothing to check.
  const [found = { problems: [], notes: [] }] = models;
  const why = error ?? Object.values(reasons ?? {})[0];
  return {
    problems: found.problems.map(({ code, parts, message }) => ({
      code,
      parts: texts(parts, 20, 80),
      message: words(message, 600)
    })),
    unchecked: why ? words(why, 200) : '',
    notes: [...texts(found.notes, 10), ...(why ? [`Wing's model check left it out: ${words(why, 200)}.`] : [])]
  };
}

/** The bytes of a text the page gave, no more than `most`; null for anything else. */
function bytesOf(base64, most) {
  if (typeof base64 !== 'string' || base64.length > (most * 4) / 3 + 4) return null;
  return Buffer.from(base64, 'base64');
}

/**
 * Looks at a model of the game in `dir`: bundles the module `request.model`, makes its models in the bench's browser,
 * measures and draws them. `request` is as `readRequest` takes it. Resolves with `{ ok, error, picture, models,
 * exported, notes, said, ms }` and never rejects: what is wrong with the module or the request is `error`, in the words
 * the agent reads. `bench` is a browser kept from look to look (`openBench`); without one, the look starts its own and
 * ends it. `pageMs` is the time the page has, `picture: false` leaves the picture out, and `budget` is the triangles the
 * model may have, when the caller knows. `exportBytes` can lower the size limit of a .glb. `missing` in the result
 * tells that there is no browser to look with.
 */
export async function lookAtModel(dir, request, options = {}) {
  const started = Date.now();
  const failed = error => ({ ok: false, error, models: [], notes: [], said: [], ms: Date.now() - started });
  let asked;
  try {
    asked = readRequest(dir, request);
  } catch (error) {
    return failed(error instanceof BadRequest ? error.message : `The request could not be read: ${error.message}`);
  }
  const own = options.bench ? null : openBench(options);
  const bench = options.bench ?? own;
  try {
    const engineFile = path.join(options.engineDir ?? projectEngineDir(dir), 'egret3d', 'egret3d.mjs');
    const bundle = await bundleModel({ dir, model: asked.model, engineFile });
    if (bundle.error) return failed(`The module does not compile.\n${bundle.error}`);
    const tell = failure =>
      failure?.refused ? words(failure.refused, 1200) : tellError(failure?.error ?? {}, bundle.where);
    const seen = await bench.run({ dir, engineFile, code: bundle.code, ms: options.pageMs }, (page, look) =>
      seeIt(page, look, {
        dir,
        asked,
        tell,
        where: bundle.where,
        picture: options.picture !== false,
        budget: options.budget
      })
    );
    if (seen.missing)
      return {
        ...failed(
          `The module compiles, but Wing cannot show or measure the model: ${seen.missing}. Read the code against the kit's own notes instead; the playtest cannot show it either.`
        ),
        missing: true
      };
    if (seen.crashed)
      return failed('The page ran out of memory making the model: it has too much geometry or too large a texture.');
    if (seen.left)
      return failed(
        'The module left the page it was running in, for another address. A module of models only makes them.'
      );
    const late = seen.late && lateText(seen, bundle.where);
    if (late && (late.running || !seen.sofar)) return failed(late.text);
    // A page may run out of time even after producing a file. Only a completed look may publish it.
    const { output, ...done } = seen.done ?? seen.sofar;
    if (output) {
      const limit = options.exportBytes ?? GLB_BYTES;
      if (output.length > limit)
        return failed(`The .glb has ${output.length} bytes, more than the ${limit} it may have.`);
      const { checkModelFile } = await import('./model-delivery.mjs');
      const { file } = exportFile(dir, asked.export, asked.target);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      writeWhole(file, output, staged => {
        try {
          checkModelFile(staged);
        } catch {
          refuse('The module gave a file that is no whole .glb with a mesh.');
        }
        exportFile(dir, asked.export, asked.target);
      });
    }
    return { ...done, ms: Date.now() - started };
  } catch (error) {
    return failed(
      error instanceof BadRequest ? error.message : `The look failed: ${words(error?.message ?? error, 400)}`
    );
  } finally {
    await own?.close();
  }
}

/** What a module was doing that no line of its own tells, by why its time was up (`timeIsUp`). */
const LATE = {
  still: ': it waits for something that never comes, such as a promise that does not settle',
  busy: ', still at work: a loop that does not end, or far too much work',
  slow: ', with the browser still at work on it: this computer is slow, as one without a graphics card is, or busy with other things. That is no fault of the module, unless it starts work that goes on by itself'
};

/**
 * What the agent reads of a module that was not done in time: `text`, with where it was running, when it was, and
 * otherwise what kept it. `running` tells that the module's own code was at work to the last.
 */
function lateText({ late, frames }, where) {
  const places = frames
    .filter(({ url }) => url.endsWith(MODULE_URL))
    .map(({ line, column }) => where(line, column))
    .filter(Boolean);
  if (!places.length)
    return { running: false, text: `The model was not done in time and was stopped${LATE[late] ?? ''}.` };
  const [first, ...callers] = places;
  const text = [
    `The model was not done in time and was stopped, still running at ${first.file}:${first.line}: a loop that does not end, or far too much work.`,
    ...(first.text ? [`    ${first.text.slice(0, 200)}`] : []),
    ...(callers.length
      ? [`    called from ${[...new Set(callers.map(place => `${place.file}:${place.line}`))].slice(0, 3).join(', ')}`]
      : [])
  ].join('\n');
  return { running: true, text };
}

/** Has the bench's page make, check, export and draw the models, in this order: each step may be the last that works. */
async function seeIt(page, look, { dir, asked, tell, where, picture, budget }) {
  const opened = Date.now();
  const { name, args, part, time, clip, views, zoom, at, size, mode } = asked;
  const made = await page.evaluate(request => window.__wingLook.make(request), {
    module: MODULE_URL,
    title: path.basename(asked.model).replace(/\.[^.]+$/, ''),
    name,
    args,
    part,
    time,
    clip
  });
  const said = () => look.said.map(line => words(line, 300));
  const around = () => [
    ...look.errors.map(error => `An error no one caught: ${tell({ error })}`),
    ...(look.refused.size
      ? [
          `The bench lets a model load only the game's own files; it refused ${texts([...look.refused], 3, 160).join(', ')}.`
        ]
      : []),
    ...(look.absent.size ? [`Not in the game's folder: ${texts([...look.absent], 5, 160).join(', ')}.`] : [])
  ];
  if (!Array.isArray(made?.models)) return { ok: false, error: tell(made), models: [], notes: around(), said: said() };
  await assetsRead(look, opened);
  const result = { ok: true, models: made.models.slice(0, 6).map(modelTold), notes: texts(made.notes, 10), said: [] };
  const alone = result.models.length === 1;
  // The samples are of all the page made: of several models, they do not tell which.
  const sampled = alone && result.models[0].buildMs > SLOW_MS && (await look.sampled?.());
  for (const model of result.models)
    model.advice.buildMs = timeAdvice(model.buildMs, sampled ? mostlyIn(sampled, where) : null);
  const textures = await page.evaluate(() => window.__wingLook.textures());
  result.models.forEach((model, index) => (model.textures = texturesTold(textures?.[index])));
  const slots = slotsOf(dir);
  // Several large models, or one without a graphics card, take the page's whole time to check. Half of what is left of
  // it stays for the file and the picture.
  const until = (Date.now() + look.until) / 2;
  for (const [index, model] of result.models.entries()) {
    const own = budget ?? budgetIn(slots, asked.model, model.name, alone);
    const found = await findingsOf(page, index, model, own, until);
    model.problems = found.problems;
    model.unchecked = found.unchecked;
    model.notes.push(...found.notes);
  }
  if (asked.export) {
    const written = await page.evaluate(() => window.__wingLook.exportGlb());
    const bytes = bytesOf(written?.base64, GLB_BYTES);
    if (bytes?.subarray(0, 4).toString('latin1') === 'glTF') {
      result.output = bytes;
      const lost = Array.isArray(written.lost) ? written.lost : [];
      result.exported = {
        file: asked.export,
        bytes: bytes.length,
        triangles: count(written.triangles),
        lost: [...texts(lost, LOSSES, 300), ...(lost.length > LOSSES ? [`and ${lost.length - LOSSES} more`] : [])]
      };
    } else
      result.notes.push(
        `Nothing was exported: ${written?.base64 === undefined ? tell(written) : 'the file is too large'}`
      );
  }
  if (picture) {
    // The numbers are whole by now. A computer that does not get the picture drawn in time keeps them.
    if (!asked.export)
      look.sofar = {
        ...result,
        notes: [...result.notes, ...around(), 'No picture: this computer did not get it drawn in time.'],
        said: said()
      };
    const drawn = await page.evaluate(request => window.__wingLook.draw(request), {
      views,
      size,
      mode,
      part,
      zoom,
      at
    });
    const bytes = bytesOf(drawn?.base64, PICTURE_BYTES);
    const shape = bytes && jpegSize(bytes);
    if (shape && Math.max(shape.width, shape.height) <= AGENT_PICTURE_SIDE) {
      result.picture = { bytes, ...shape, mimeType: 'image/jpeg' };
      result.notes.push(...texts(drawn.notes, 6));
      if (asked.wanted > size)
        result.notes.push(
          `The picture is ${size} pixels, the most there is, and not ${asked.wanted}: fewer views, a part or a zoom show more.`
        );
    } else result.notes.push(`No picture could be drawn: ${tell(drawn)}`);
  }
  result.notes.push(...around());
  result.said = said();
  return result;
}

const plural = (value, one) => `${value.toLocaleString('en-US')} ${one}${value === 1 ? '' : 's'}`;

/** A part in the list of parts: `leg ×2 288`, or `skin 5,972 in 317 pieces` for a mesh whose triangles come apart. */
const partText = part =>
  `${part.name}${part.count ? ` ×${part.count}` : ''} ${part.triangles.toLocaleString('en-US')}${part.pieces ? ` in ${part.pieces} pieces` : ''}`;

/** An amount of memory: `48 MB`, or kilobytes below one of those. */
const memory = bytes =>
  bytes < 1024 ** 2 ? `${Math.ceil(bytes / 1024)} KB` : `${Number((bytes / 1024 ** 2).toPrecision(2))} MB`;

/** The textures of a model in one line: how many, what they take where they are drawn from, and their sizes. */
function textureLine(textures) {
  const sum = key => textures.reduce((all, size) => all + size[key], 0);
  const sizes = textures.slice(0, 6).map(({ width, height, count }) => `${count} of ${width} × ${height}`);
  const rest = textures.length > 6 ? ' and smaller ones' : '';
  return `  ${plural(sum('count'), 'texture')}, ${memory(sum('bytes'))} on the graphics card with mip levels: ${sizes.join(', ')}${rest}.`;
}

/** What the model check found, each thing said once with how often it was found, and no more than an agent reads. */
function problemLines(problems) {
  const times = new Map();
  for (const { code, message } of problems) {
    const line = `  - ${code}: ${message}`;
    times.set(line, (times.get(line) ?? 0) + 1);
  }
  const lines = [...times].map(([line, found]) => (found > 1 ? `${line} (${found} times)` : line));
  return lines.length > 24 ? [...lines.slice(0, 24), `  - and ${lines.length - 24} more`] : lines;
}

/** A look as the agent reads it: plain lines, the model's numbers first, then what was found. */
export function describeLook(result) {
  const lines = [];
  if (result.error) lines.push(result.error);
  for (const model of result.models ?? []) {
    const [w, h, d] = model.size;
    lines.push(
      `${model.name}: ${w} wide, ${h} high, ${d} deep; ${plural(model.triangles, 'triangle')}, ${plural(model.draws, 'draw')}, ${plural(model.materials, 'material')}; made in ${model.buildMs} ms.`
    );
    if (model.parts.length > 1) {
      const parts = [...model.parts].sort((a, b) => b.triangles - a.triangles);
      const shown = parts.slice(0, 40);
      const rest = parts.slice(40);
      lines.push(
        `  Parts, with their triangles: ${shown.map(partText).join(', ')}${
          rest.length
            ? ` and ${plural(rest.length, 'more part')} with ${rest.reduce((sum, part) => sum + part.triangles, 0).toLocaleString('en-US')}`
            : ''
        }.`
      );
    }
    if (model.textures?.length) lines.push(textureLine(model.textures));
    if (model.clips?.length)
      lines.push(
        `  Clips: ${model.clips.map(clip => `${clip.name} ${Number(clip.duration.toPrecision(3))} s`).join(', ')}.`
      );
    const advice = Object.values(model.advice ?? {}).flatMap(({ text }) => text || []);
    for (const note of [...model.notes, ...advice]) lines.push(`  - ${note}`);
    if (model.problems.length) lines.push("  Wing's model check found:", ...problemLines(model.problems));
  }
  if (result.exported) {
    const { file, bytes, triangles, lost } = result.exported;
    lines.push(
      `Exported ${file}: ${plural(triangles, 'triangle')}, ${(bytes / 1024).toLocaleString('en-US', { maximumFractionDigits: 0 })} KB. ${
        lost.length ? `The file does not hold everything the model has. Lost: ${lost.join('; ')}.` : 'Nothing was lost.'
      }`
    );
  }
  for (const note of result.notes ?? []) lines.push(note);
  if (result.said?.length) lines.push('The module printed:', ...result.said.map(line => `  ${line}`));
  return lines.join('\n');
}

/**
 * Lends the agent working in `dir` the bench for one build. Writes the script an agent with a shell runs
 * (`LOOK_SCRIPT`) and answers the requests that come into `LOOK_FOLDER`, one at a time and in their order. Resolves with
 * `{ look, turn, close }`: `look(request)` is a look for an agent that Wing itself speaks for, on the same allowance,
 * and resolves with `{ result, text }`; `turn()` begins a new allowance of `LOOKS_PER_TURN` pictures; `close` ends the
 * browser and removes the script and the folder, and may be called more than once. What a look advises of a model
 * (`GROWN`) is told once in the build, and again when it has grown. `look` in the options stands in for `lookAtModel`
 * in tests.
 */
export async function lendModelLook(
  dir,
  { look = lookAtModel, bench = openBench(), looks = LOOKS_PER_TURN, watchMs = WATCH_MS } = {}
) {
  const folder = path.join(dir, ...LOOK_FOLDER.split('/'));
  const script = path.join(dir, ...LOOK_SCRIPT.split('/'));
  let left = looks;
  let closed = null;
  let waiting = 0;
  // Looks go one after another: they share the browser, and an agent that sends many at once waits its turn.
  let line = Promise.resolve();
  const inLine = work => {
    waiting++;
    const mine = line.then(work).finally(() => waiting--);
    line = mine.catch(() => {});
    return mine;
  };
  const told = new Map();
  /** Takes out of a look the advice the agent has read, and says of the rest that it is not told each time. */
  const onlyNew = (request, models) => {
    for (const { name, advice = {} } of models) {
      const key = `${inGame(dir, String(request.model))} ${name}`;
      const known = told.get(key) ?? {};
      told.set(key, known);
      for (const [about, item] of Object.entries(advice)) {
        const { amount, text } = item;
        const before = known[about];
        if (text && (before === undefined || GROWN[about](before, amount))) {
          known[about] = amount;
          item.text = `${text} (Told again only when it has grown.)`;
        } else {
          item.text = '';
          // What was mended and comes back has grown from where it was mended to.
          if (before !== undefined) known[about] = Math.min(before, amount);
        }
      }
    }
  };
  const lookNow = async request => {
    const picture = left > 0;
    const result = await look(dir, request, { bench, picture });
    if (result.picture) left--;
    onlyNew(request, result.models ?? []);
    const text = [
      describeLook(result),
      ...(result.ok && !picture
        ? [
            `No picture: this turn's ${looks} pictures are used up. The numbers go on; the next turn has pictures again.`
          ]
        : [])
    ].join('\n');
    return { result, text };
  };

  const pictures = [];
  const answer = async (id, request) => {
    const { result, text } = await lookNow(request);
    if (closed || !ownPlace(dir, LOOK_FOLDER)) return;
    let picture = null;
    if (result.picture) {
      picture = `${LOOK_FOLDER}/${id}.jpg`;
      writeWhole(path.join(folder, `${id}.jpg`), result.picture.bytes);
      pictures.push(path.join(folder, `${id}.jpg`));
      while (pictures.length > PICTURES_KEPT) fs.rmSync(pictures.shift(), { force: true });
    }
    respond(id, { ok: result.ok, text, picture, width: result.picture?.width, height: result.picture?.height });
  };
  const respond = (id, said) =>
    writeWhole(path.join(folder, `${id}.answer.json`), `${JSON.stringify({ id, ...said })}\n`);

  /** Takes the requests that have come: a request taken is removed, which tells its writer that Wing is there. */
  const take = () => {
    if (closed || !ownPlace(dir, LOOK_FOLDER) || !fs.existsSync(folder)) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const id = /^(.*)\.request\.json$/.exec(entry.name)?.[1];
      if (!id || !LOOK_ID.test(id)) continue;
      const file = path.join(folder, entry.name);
      let request;
      let wrong = null;
      try {
        const { size, nlink } = fs.lstatSync(file);
        // A name that is a link, or one of two of a file, may show Wing a file of the machine's owner.
        if (!entry.isFile() || nlink > 1) wrong = 'A request is a plain file.';
        else if (size > REQUEST_BYTES) wrong = 'The request is too long.';
        else request = JSON.parse(fs.readFileSync(file, 'utf8'));
      } catch (error) {
        if (!(error instanceof SyntaxError)) continue;
        wrong = 'The request is not JSON.';
      }
      try {
        fs.rmSync(file, { force: true, recursive: entry.isDirectory() });
      } catch {
        continue;
      }
      if (!wrong && waiting >= WAITING) wrong = `${WAITING} looks are waiting already: wait for their answers first.`;
      if (wrong) respond(id, { ok: false, text: wrong, picture: null });
      else
        inLine(() => answer(id, request)).catch(error => {
          // The agent waits for an answer: a picture that could not be written is one too.
          if (!closed && ownPlace(dir, LOOK_FOLDER))
            respond(id, { ok: false, text: `The look failed: ${words(error?.message ?? error, 400)}`, picture: null });
        });
    }
  };

  let timer = null;
  try {
    if (ownPlace(dir, LOOK_FOLDER)) {
      fs.mkdirSync(folder, { recursive: true });
      // What an earlier build left answers nothing.
      for (const name of fs.readdirSync(folder)) fs.rmSync(path.join(folder, name), { recursive: true, force: true });
      const source = fileURLToPath(new URL('./model-look-client.mjs', import.meta.url));
      writeWhole(script, fs.readFileSync(source));
      timer = setInterval(() => {
        try {
          take();
        } catch {
          // The folder is being cleared, or a file is still held: the next round sees it again.
        }
      }, watchMs);
      timer.unref?.();
    }
  } catch {
    // A folder Wing cannot write in lends nothing over files; an agent Wing speaks for can still look.
  }

  return {
    look: request => inLine(() => lookNow(request)),
    turn() {
      left = looks;
    },
    close() {
      closed ??= (async () => {
        clearInterval(timer);
        await bench.close();
        await line;
        if (!ownPlace(dir, LOOK_FOLDER)) return;
        fs.rmSync(script, { force: true });
        fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      })().catch(() => {});
      return closed;
    }
  };
}
