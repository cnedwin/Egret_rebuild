// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import { PNG } from 'pngjs';

/**
 * How `compare` judges what its two sides saw: pictures, values, sounds and errors, and what they come to together.
 * Nothing here needs a browser.
 */

/** Differences of this size come from rounding and cannot be seen. */
export const ROUNDING = 4;
/** A difference that can be seen when two pictures are laid over each other. */
const VISIBLE = 16;
/** Pictures are looked at in squares of 16 pixels, one beginning at every eighth. */
const CELL = 8;
/** What `close` allows: shares of all pixels, and visible ones in one square. A small icon that is missing takes more. */
const CLOSE = { beyondRounding: 0.01, visible: 0.0005, crowded: 48 };
/** How far two pictures are apart that cannot be laid over each other. */
const FAR = { largest: 255, beyondRounding: 1, visible: 1, crowded: (2 * CELL) ** 2 };
/** So many equal pictures in a row are worth a note. */
const STILL = 8;

const readPicture = file => PNG.sync.read(fs.readFileSync(file));
const sameSize = (one, other) => one.width === other.width && one.height === other.height;

/** Calls `visit` with the largest difference of a colour value at each pixel. */
function eachGap(one, other, visit) {
  for (let y = 0, i = 0; y < one.height; y++)
    for (let x = 0; x < one.width; x++, i += 4) {
      let gap = 0;
      for (let c = 0; c < 3; c++) gap = Math.max(gap, Math.abs(one.data[i + c] - other.data[i + c]));
      visit(gap, x, y, i);
    }
}

/** Whether a picture has one colour all over, as before a game has drawn anything. */
function isFlat({ data }) {
  for (let i = 4; i < data.length; i += 4)
    if (data[i] !== data[0] || data[i + 1] !== data[1] || data[i + 2] !== data[2]) return false;
  return true;
}

/**
 * What two pictures differ by: `largest` of all colour values, the shares of pixels that differ by more than rounding
 * and that can be seen, and how many of those are `crowded` in one square. `out` names a picture that shows where.
 * What lies in `moving` is left out.
 */
export function comparePictures(oldFile, newFile, out, moving) {
  const one = readPicture(oldFile),
    other = readPicture(newFile),
    { width, height } = one;
  if (!sameSize(one, other)) return { ...FAR, sizes: true };
  const across = Math.ceil(width / CELL),
    down = Math.ceil(height / CELL),
    counts = new Uint16Array((across + 1) * (down + 1)),
    marked = out && new PNG({ width, height }),
    box = { left: width, top: height, right: 0, bottom: 0 };
  let largest = 0,
    beyondRounding = 0,
    visible = 0,
    crowded = 0;
  eachGap(one, other, (found, x, y, i) => {
    const column = Math.floor(x / CELL),
      row = Math.floor(y / CELL),
      gap = moving?.[row * across + column] ? 0 : found;
    if (gap > largest) largest = gap;
    if (gap > ROUNDING) {
      beyondRounding++;
      box.left = Math.min(box.left, x);
      box.right = Math.max(box.right, x + 1);
      box.top = Math.min(box.top, y);
      box.bottom = Math.max(box.bottom, y + 1);
    }
    if (gap > VISIBLE) {
      visible++;
      counts[row * (across + 1) + column]++;
    }
    if (!marked) return;
    const colours = gap > ROUNDING ? [255, Math.max(0, 220 - gap), 0] : [0, 1, 2].map(c => one.data[i + c] >> 2);
    marked.data.set(colours, i);
    marked.data[i + 3] = 255;
  });
  if (visible > 0)
    for (let row = 0; row < down; row++)
      for (let column = 0; column < across; column++) {
        const at = row * (across + 1) + column,
          below = at + across + 1;
        crowded = Math.max(crowded, counts[at] + counts[at + 1] + counts[below] + counts[below + 1]);
      }
  if (marked && beyondRounding > 0) fs.writeFileSync(out, PNG.sync.write(marked));
  const share = count => Number((count / (width * height)).toFixed(6)),
    flat = [isFlat(one) && 'old', isFlat(other) && 'new'].filter(Boolean);
  return {
    ...{ largest, beyondRounding: share(beyondRounding), visible: share(visible), crowded },
    ...(beyondRounding > 0 ? { box } : {}),
    ...(flat.length > 0 ? { flat: flat.length === 2 ? 'both' : flat[0] } : {})
  };
}

/** The squares where two runs of one build differ, and those around them. What is there changes by itself. */
export function movingCells(file, againFile) {
  const one = readPicture(file),
    other = readPicture(againFile),
    across = Math.ceil(one.width / CELL),
    down = Math.ceil(one.height / CELL),
    found = new Uint8Array(across * down),
    cells = new Uint8Array(across * down);
  if (!sameSize(one, other)) return cells.fill(1);
  eachGap(one, other, (gap, x, y) => {
    if (gap > ROUNDING) found[Math.floor(y / CELL) * across + Math.floor(x / CELL)] = 1;
  });
  for (let row = 0; row < down; row++)
    for (let column = 0; column < across; column++)
      if (found[row * across + column])
        for (let y = Math.max(0, row - 2); y <= Math.min(down - 1, row + 2); y++)
          cells.fill(1, y * across + Math.max(0, column - 2), y * across + Math.min(across, column + 3));
  return cells;
}

/**
 * `same`: no more than rounding. `close`: single pixels at edges that take a magnifying glass. Otherwise `different`.
 * While Egret 7 cannot draw, the project's own renderer shows the stage. A right picture then says nothing about
 * Egret 7, so it is `covered`. A wrong one is wrong for the player all the same.
 */
export function verdict({ largest, beyondRounding, visible, crowded, sizes }, covered = false) {
  if (sizes || beyondRounding > CLOSE.beyondRounding || visible > CLOSE.visible || crowded > CLOSE.crowded)
    return 'different';
  if (covered) return 'covered';
  return largest <= ROUNDING ? 'same' : 'close';
}

/** One entry for every picture that either side took. `diffOf` names the file that shows where two of them differ. */
export function judgePictures(classic, seven, diffOf) {
  return [...new Set([...classic.pictures.keys(), ...seven.pictures.keys()])].map(name => {
    const before = classic.pictures.get(name),
      after = seven.pictures.get(name);
    if (!before || !after) return { name, status: 'different', missing: before ? 'new' : 'old', ...FAR };
    const found = comparePictures(before, after, diffOf(name));
    return { name, status: verdict(found, seven.covered.has(name)), ...found };
  });
}

/**
 * A game may show the time of day or what a server says. A picture that also differs between two runs of the old side
 * says nothing. `elsewhere` tells where such a picture differs too although both of those runs agree there.
 */
export function markUnsteady(pictures, classic, seven, again) {
  for (const one of pictures) {
    const before = classic.pictures.get(one.name),
      repeated = again.pictures.get(one.name);
    if (one.missing) {
      if (Boolean(before) !== Boolean(repeated) && again.failures.length === 0) one.status = 'unsteady';
      continue;
    }
    if (!repeated || (one.status !== 'different' && one.status !== 'close')) continue;
    if (verdict(comparePictures(before, repeated)) !== 'different') continue;
    one.status = 'unsteady';
    const after = seven.pictures.get(one.name),
      rest = comparePictures(before, after, undefined, movingCells(before, repeated));
    if (verdict(rest) === 'different') one.elsewhere = rest.box;
  }
}

/** Where two logs part, with the next entries of both, or null. */
export const firstDifference = (one, other) => {
  let at = 0;
  while (at < one.length && JSON.stringify(one[at]) === JSON.stringify(other[at])) at++;
  return at === one.length && at === other.length
    ? null
    : { at, old: one.slice(at, at + 3), new: other.slice(at, at + 3) };
};

/** What a message in the console of a page says about its game: its kind and text, or null for nothing. */
export function consoleTrouble(type, text) {
  // Advice about speed depends on the computer, and it names a canvas by its address in memory.
  if (/GL Driver Message \(OpenGL, Performance|^Canvas2D: Multiple readback operations/.test(text)) return null;
  // The pictures and the reasons of the renderer tell that the classic one showed the stage.
  if (/^\[egret7\] The canvas of \d+ x \d+ pixels is larger/.test(text)) return null;
  // The browser also logs a file it did not get. That one is noted with its name.
  if (text.startsWith('Failed to load resource')) return null;
  if (type === 'error' || type === 'warning') return [type, text.replace(/^\[\.WebGL-0x[0-9a-f]+\]/i, '[WebGL]')];
  // The project template of Egret catches what its start throws and only logs it.
  return /^\w*Error\b.*\n\s+at /.test(text) ? ['logged exception', text] : null;
}

/** What tells one error from another: its kind and message. The lines it names differ between two builds of one source. */
export const errorKey = (kind, text) => `${kind}: ${text.split('\n')[0].replace(/:\d+:\d+/g, '')}`;

/** A value as JSON, with the numbers that JSON has no word for. */
const asText = value =>
  JSON.stringify(value, (_, one) =>
    one === undefined || (typeof one === 'number' && !Number.isFinite(one)) ? String(one) : one
  );

/** A value for a report. A long one is cut. */
function shown(value) {
  const text = asText(value);
  return text.length > 2000 ? text.slice(0, 2000) + '…' : JSON.parse(text);
}

function compareStates({ classic, seven, again, tour }) {
  const different = [],
    unsteady = [];
  for (const name of new Set([...classic.states.keys(), ...seven.states.keys()])) {
    const [before, after, repeated] = [classic, seven, again].map(side =>
      side?.states.has(name) ? asText(side.states.get(name)) : null
    );
    if (before === after) continue;
    // A second run that stopped early does not have every value.
    if (again && repeated !== before && (repeated !== null || again.failures.length === 0)) unsteady.push(name);
    else
      different.push({
        name,
        ...(before === null || after === null ? { missing: before === null ? 'old' : 'new' } : {}),
        old: before && shown(classic.states.get(name)),
        new: after && shown(seven.states.get(name))
      });
  }
  // The tour notes what could be pressed at each turn. That is for this comparison only.
  const values = tour
    ? {}
    : { values: Object.fromEntries([...classic.states].map(([name, one]) => [name, shown(one)])) };
  return { compared: classic.states.size, different, unsteady, ...values };
}

function compareSounds(classic, seven, again) {
  const difference = firstDifference(classic.sounds, seven.sounds),
    own = difference && again?.failures.length === 0 && firstDifference(classic.sounds, again.sounds);
  // From where two runs of the old side part, the log says nothing.
  return own && own.at <= difference.at ? { difference: null, unsteady: true } : { difference };
}

/** The longest row of pictures of the old side that are all the same, as [first, last, count]. */
function longestStill(pictures, classic) {
  let best = [],
    row = [],
    last;
  for (const { name } of pictures) {
    const file = classic.pictures.get(name);
    if (!file) continue;
    const now = fs.readFileSync(file);
    row = last?.equals(now) ? [...row, name] : [name];
    if (row.length > best.length) best = row;
    last = now;
  }
  return best.length >= STILL ? [best[0], best.at(-1), best.length] : null;
}

const list = (names, most = 5) =>
  names.slice(0, most).join(', ') + (names.length > most ? ` and ${names.length - most} more` : '');

/**
 * What a comparison comes to. `classic` and `seven` are what the two sides saw, and `again` what a second run of the
 * classic side saw, if there was one. `tour` has the turns of a comparison without a steps file.
 */
export function conclude(found) {
  const { classic, seven, again, pictures, tour, against, changed } = found;
  const named = status => pictures.filter(one => one.status === status).map(one => one.name),
    both = pictures.filter(one => !one.missing),
    states = compareStates(found),
    sounds = compareSounds(classic, seven, again),
    fresh = [...seven.errors].filter(([key]) => !classic.errors.has(key) && !again?.errors.has(key)),
    errors = { new: fresh.map(([, line]) => line), old: [...classic.errors.values()] },
    [different, unsteady, covered, close] = ['different', 'unsteady', 'covered', 'close'].map(named),
    notes = [];
  const showsNothing = side => both.every(one => one.flat === 'both' || side.blank.has(one.name)),
    oldIsEmpty = both.length > 0 && showsNothing(classic),
    newIsEmpty = both.length > 0 && showsNothing(seven),
    drew = seven.renderer?.frames > 0,
    pressed = tour?.done.filter(({ kind }) => kind !== 'wait').length;
  // The comparison says nothing at all, or it left something open.
  let failed = classic.failures.length > 0 || seven.failures.length > 0,
    open = false;

  if (pictures.length === 0) {
    failed = true;
    notes.push('No picture was taken, so nothing that a player sees was compared.');
  } else if (oldIsEmpty) {
    failed = true;
    notes.push(
      newIsEmpty
        ? 'No picture shows anything of the game on either side, so nothing was compared. The game may need a platform ' +
            'such as a mini game, a server (--online) or arguments in its address (--query). errors.old lists what it reported.'
        : 'The old side shows nothing of the game in any picture, and the new side does. ' +
            (against === 'build'
              ? 'Check that the folder of --old runs by itself in a browser. errors.old lists what it reported.'
              : 'errors.old lists what it reported.')
    );
  } else if (!drew) {
    failed = true;
    notes.push('Egret 7 drew no frame, so its pictures come from the classic renderer.');
  }
  if (drew && seven.renderer.covered > 0) {
    const why = Object.entries(seven.renderer.reasons ?? {}).map(([reason, frames]) => `${reason}: ${frames}`);
    notes.push(
      `The project's own renderer showed ${seven.renderer.covered} frames that Egret 7 did not draw` +
        (why.length > 0 ? ` (${why.join(', ')}).` : '.') +
        (covered.length > 0 ? ` ${covered.length} pictures were taken then and say nothing about Egret 7.` : '')
    );
  }
  if (covered.length > 0) open = true;
  const diagnostics = seven.renderer?.diagnostics;
  if (diagnostics) {
    const { peakMissing, peakHalved, warnings, returns } = diagnostics;
    // A screenshot later in the run cannot vouch for a degraded or refused frame, even if the picture matches.
    if (peakMissing || peakHalved) {
      open = true;
      notes.push(
        `Egret 7 left out up to ${peakMissing} images in a frame and drew up to ${peakHalved} at half size. ` +
          'Try smaller images or fewer at a time.'
      );
    }
    for (const [code, advice] of [
      ['TEXTURE_MEMORY_SHORT', 'The device ran short of texture memory. Check the images drawn together.'],
      ['FRAME_SHADER_BUDGET', 'Check shader and texture combinations and how often shaders copy the screen.'],
      ['SHADER2D_COMPILE_FAILED', 'A shader failed to compile. Check the shader on the target backend.']
    ]) {
      if (!warnings[code]) continue;
      open = true;
      notes.push(`${code} (${warnings[code]}). ${advice}`);
    }
    if (warnings.BACKEND_FALLBACK)
      notes.push(
        `BACKEND_FALLBACK (${warnings.BACKEND_FALLBACK}). The browser selected a fallback. Compare the recorded backend before relying on these results.`
      );
    if (returns)
      notes.push(`Texture uploads within 300 frames of eviction: ${returns}. Check images shared by adjoining scenes.`);
  }
  if (changed.project.length > 0) {
    failed = true;
    notes.push(
      `The project changed after this port (${changed.project.join(', ')}), so this says nothing about it as it is now. Run port again.`
    );
  }
  if (tour && pictures.length > 0) {
    if (tour.done.length < tour.turns) {
      open = true;
      notes.push(
        `The time ran out after ${tour.done.length} of ${tour.turns} turns. Pass --seconds for more, and run fewer programs beside it.`
      );
    }
    if (pressed === 0) {
      open = true;
      notes.push(
        'Nothing on the stage could be pressed, so only what the game shows by itself was compared. Pass --steps with a script that plays it.'
      );
    }
  }
  if (unsteady.length > 0 || states.unsteady.length > 0 || sounds.unsteady) {
    open = true;
    const what = [
      ...(unsteady.length > 0 ? [`pictures (${list(unsteady)})`] : []),
      ...(states.unsteady.length > 0 ? [`states (${list(states.unsteady)})`] : []),
      ...(sounds.unsteady ? ['sounds'] : [])
    ];
    notes.push(
      `Two runs of the old side already differ in ${what.join(', ')}, so these say nothing. Something there does not follow the clock, such as a video or what a server sends.`
    );
    const elsewhere = pictures.filter(one => one.elsewhere).map(one => one.name);
    if (elsewhere.length > 0)
      notes.push(`Look at ${list(elsewhere)} first: the new side also differs where both runs of the old side agree.`);
  }
  if (again?.failures.length > 0)
    notes.push(
      `The second run of the old side stopped, so a difference may come from the game itself: ${again.failures[0]}`
    );
  for (const [side, other] of [
    ['old', 'new'],
    ['new', 'old']
  ]) {
    const only = pictures.filter(one => one.missing === other && one.status === 'different').map(one => one.name);
    if (only.length > 0) notes.push(`Only the ${side} side took these pictures: ${list(only)}.`);
  }
  if (!oldIsEmpty) {
    const empty = both.filter(one => classic.blank.has(one.name)).length;
    if (empty > 0) notes.push(`The stage of the old side was empty in ${empty} of ${both.length} pictures.`);
    const still = longestStill(pictures, classic);
    if (still)
      notes.push(
        `${still[2]} pictures in a row are the same, from ${still[0]} to ${still[1]}. The game may have stopped or waited there.`
      );
  }
  const thrown = errors.old.filter(line => /^(?:logged )?exception: /.test(line));
  if (thrown.length > 0)
    notes.push(
      `The old side threw exceptions as well, so less of the game than usual may have been seen. The first: ${thrown[0]}`
    );
  if (changed.port.length > 0)
    notes.push(
      `Edited after the port, so the next port writes them anew: ${list(changed.port)}. Edit the project instead.`
    );
  if (classic.egret && seven.egret && classic.egret !== seven.egret)
    notes.push(
      `The old side runs on Egret ${classic.egret}, and the port on the modules of ${seven.egret}. What differs between these two releases differs here too.`
    );
  if (against === 'port')
    notes.push(
      "The old side is this port on the project's own renderer. What the port itself changed looks the same on both sides, so compare with a build of the original as well (--old)."
    );

  const differs = different.length > 0 || states.different.length > 0 || sounds.difference || errors.new.length > 0;
  return {
    status: failed ? 'incomplete' : differs ? 'different' : open ? 'incomplete' : close.length > 0 ? 'close' : 'same',
    ...{ notes, states, sounds, errors }
  };
}
