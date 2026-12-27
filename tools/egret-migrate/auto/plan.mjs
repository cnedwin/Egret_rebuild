// SPDX-License-Identifier: Apache-2.0
/**
 * Sorts the files that a rewrite has to write into pieces of work. What several screens share is the common layer and
 * comes first. A screen or a window follows with the controls, rows and rules that only it uses. Pieces have about the
 * size that an agent finishes in one sitting, and those that do not need each other can be written at the same time.
 */
import path from 'node:path';

/** How much of the old game one piece holds at most. A single file that is larger is a piece of its own. */
const MOST_LINES = 900,
  MOST_THINGS = 80,
  SMALL = 80;

const posix = path.posix,
  byName = (one, other) => (one < other ? -1 : one > other ? 1 : 0);

/** A name for branches, folders and modules: `src/panel/QuestPanel.ts` gives `quest-panel`. */
function slugOf(file) {
  const slug = posix
    .basename(file)
    .replace(/\.\w+$/, '')
    .replace(/([a-z\d])([A-Z])/g, '$1-$2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z\d]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'part';
}

/**
 * The files in an order in which each comes after what it uses. Files that use each other in a circle stay together.
 * `usesOf` gives the files that a file uses.
 */
export function inLayers(files, usesOf) {
  const layers = [],
    index = new Map(),
    low = new Map(),
    stack = [],
    onStack = new Set(),
    known = new Set(files);
  // Tarjan's algorithm, without recursion: the sources of a large game nest deeper than the stack of a process.
  for (const root of files) {
    if (index.has(root)) continue;
    const calls = [{ file: root, rest: undefined }];
    while (calls.length) {
      const call = calls.at(-1),
        { file } = call;
      if (!call.rest) {
        index.set(file, index.size);
        low.set(file, index.get(file));
        stack.push(file);
        onStack.add(file);
        call.rest = usesOf(file).filter(one => known.has(one));
      }
      const next = call.rest.shift();
      if (next !== undefined) {
        if (!index.has(next)) calls.push({ file: next, rest: undefined });
        else if (onStack.has(next)) low.set(file, Math.min(low.get(file), index.get(next)));
        continue;
      }
      calls.pop();
      const above = calls.at(-1)?.file;
      if (above !== undefined) low.set(above, Math.min(low.get(above), low.get(file)));
      if (low.get(file) !== index.get(file)) continue;
      const circle = [];
      let one;
      do {
        one = stack.pop();
        onStack.delete(one);
        circle.push(one);
      } while (one !== file);
      layers.push(circle.sort(byName));
    }
  }
  return layers;
}

/**
 * The pieces of work for what `design/plan.json` lists. Each has an `id`, the `files` that it writes, the pieces that it
 * `needs` first, and those that it only `opens`, which may come later as windows and screens go by name.
 */
export function planWork(plan, { lines = MOST_LINES, things = MOST_THINGS } = {}) {
  const files = plan.files.filter(one => !one.kinds.length || one.kinds.some(kind => kind !== 'adapter')),
    fileOf = new Map(files.map(one => [one.source, one])),
    all = files.map(one => one.source),
    usesOf = source => fileOf.get(source).uses.filter(one => fileOf.has(one)),
    is = (source, kind) => fileOf.get(source).kinds.includes(kind);
  const entries = all.filter(one => is(one, 'entry')),
    bases = new Set(files.flatMap(one => one.extends ?? []).filter(one => fileOf.has(one)));
  // A screen or a window: it has an interface of its own, and nothing is built upon it.
  const looksLikeOne = one =>
    is(one, 'view') && fileOf.get(one).skins.length > 0 && !bases.has(one) && !entries.includes(one);
  // A small one that shows up everywhere, such as a line that floats by, belongs to those that show it.
  const users = one => all.filter(other => other !== one && usesOf(other).includes(one)),
    isHelper = one =>
      fileOf.get(one).lines <= SMALL &&
      !usesOf(one).some(looksLikeOne) &&
      users(one).length > 0 &&
      users(one).every(other => !looksLikeOne(other) && !entries.includes(other) && !is(other, 'row'));
  const leads = all.filter(one => looksLikeOne(one) && !isHelper(one)),
    isLead = new Set(leads);

  // Whose is each other file? What one screen alone reaches goes with it, and all else is common.
  const reachedBy = new Map(all.map(one => [one, new Set()]));
  for (const lead of leads) {
    const open = [...usesOf(lead)],
      seen = new Set([lead]);
    while (open.length) {
      const one = open.pop();
      if (seen.has(one) || isLead.has(one) || entries.includes(one)) continue;
      seen.add(one);
      reachedBy.get(one).add(lead);
      open.push(...usesOf(one));
    }
  }
  const ownerOf = new Map(leads.map(one => [one, one])),
    common = new Set(entries);
  for (const one of all) {
    if (isLead.has(one) || common.has(one)) continue;
    const reached = reachedBy.get(one);
    if (reached.size === 1 && !bases.has(one)) ownerOf.set(one, [...reached][0]);
    else common.add(one);
  }
  // A common file may use one that a single screen reaches. Then that one is common too.
  for (let grew = true; grew; ) {
    grew = false;
    for (const one of common)
      if (!entries.includes(one))
        for (const used of usesOf(one))
          if (!isLead.has(used) && !common.has(used)) {
            common.add(used);
            ownerOf.delete(used);
            grew = true;
          }
  }

  const sizeOf = list => ({
      lines: list.reduce((sum, one) => sum + fileOf.get(one).lines, 0),
      things: list.reduce((sum, one) => sum + fileOf.get(one).things, 0)
    }),
    fits = list => {
      const size = sizeOf(list);
      return size.lines <= lines && size.things <= things;
    };

  // The common layer begins with what every other piece stands on: the entry, the bases of the views, and what they use.
  const layers = inLayers(
      [...common].filter(one => !entries.includes(one)),
      usesOf
    ),
    chunks = [[...entries]];
  if (fits([...common])) chunks[0].push(...layers.flat());
  else {
    const place = new Map(),
      weight = circle =>
        Math.max(...circle.map(one => users(one).length)) + (circle.some(one => bases.has(one)) ? all.length : 0),
      first = new Set();
    // The circles that most files use, each with everything below it, as long as they fit.
    const below = new Map();
    for (const circle of layers) {
      below.set(circle, new Set([circle]));
      for (const one of circle) place.set(one, circle);
      for (const used of circle.flatMap(usesOf))
        for (const one of below.get(place.get(used)) ?? []) below.get(circle).add(one);
    }
    for (const circle of [...layers].sort((one, other) => weight(other) - weight(one))) {
      const more = [...below.get(circle)].filter(one => !first.has(one));
      if (fits([...chunks[0], ...more.flat()]) || !first.size)
        for (const one of more) {
          first.add(one);
          chunks[0].push(...one);
        }
    }
    let chunk = [];
    for (const circle of layers.filter(one => !first.has(one))) {
      if (chunk.length && !fits([...chunk, ...circle])) {
        chunks.push(chunk);
        chunk = [];
      }
      chunk.push(...circle);
    }
    if (chunk.length) chunks.push(chunk);
  }

  // Screens and windows, each with what is its own. Small ones that lie in one folder go together.
  const groups = leads
    .map(lead => [lead, ...all.filter(one => one !== lead && ownerOf.get(one) === lead)])
    .sort((one, other) => byName(posix.dirname(one[0]), posix.dirname(other[0])) || byName(one[0], other[0]));
  const features = [];
  for (const group of groups) {
    const last = features.at(-1);
    if (
      last &&
      posix.dirname(last[0]) === posix.dirname(group[0]) &&
      sizeOf(last).lines + sizeOf(group).lines <= lines / 2 &&
      sizeOf(last).things + sizeOf(group).things <= things / 2
    )
      last.push(...group);
    else features.push([...group]);
  }

  const taken = new Set(),
    named = source => {
      const slug = slugOf(source);
      let id = slug;
      for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
      taken.add(id);
      return id;
    };
  const pieces = [
    ...chunks
      .filter(chunk => chunk.length)
      .map((chunk, n) => ({ id: n ? named(`common-${n + 1}.ts`) : named('common.ts'), kind: 'common', chunk })),
    ...features.map(chunk => ({ id: named(chunk[0]), kind: 'feature', chunk }))
  ];
  const pieceOf = new Map(pieces.flatMap(({ id, chunk }) => chunk.map(one => [one, id])));
  const skinOwner = new Map();
  for (const { id, chunk } of pieces)
    for (const skin of chunk.flatMap(one => fileOf.get(one).skins)) if (!skinOwner.has(skin)) skinOwner.set(skin, id);

  const work = pieces.map(({ id, kind, chunk }, n) => {
    const uses = new Set(chunk.flatMap(usesOf).map(one => pieceOf.get(one)));
    uses.delete(id);
    const isCommon = one => pieces.find(piece => piece.id === one).kind === 'common',
      leading = chunk.filter(one => isLead.has(one)),
      // Files in a circle can lead back to a later piece of the common layer. It is then written against its old form.
      needs = [...uses].filter(one => isCommon(one) && pieces.findIndex(piece => piece.id === one) < n);
    if (n && !needs.includes(pieces[0].id) && pieces[0].kind === 'common') needs.unshift(pieces[0].id);
    return {
      ...{ id, kind },
      names: (kind === 'feature' ? leading : chunk).flatMap(one =>
        fileOf.get(one).classes.length ? fileOf.get(one).classes.slice(0, 1) : [posix.basename(one, '.ts')]
      ),
      files: chunk.map(one => fileOf.get(one).source),
      places: chunk.map(one => fileOf.get(one).place),
      originals: chunk.map(one => fileOf.get(one).original),
      units: chunk.flatMap(one => fileOf.get(one).units),
      skins: [...new Set(chunk.flatMap(one => fileOf.get(one).skins))].filter(one => skinOwner.get(one) === id),
      ...sizeOf(chunk),
      needs,
      opens: [...uses].filter(one => !needs.includes(one)),
      steps: [...new Set(chunk.flatMap(one => fileOf.get(one).steps))]
    };
  });
  return order(work);
}

/** The pieces in the order in which they are best begun: after what they need, then those that open the fewest others. */
function order(work) {
  const done = new Set(),
    rest = [...work],
    sorted = [];
  while (rest.length) {
    const ready = rest.filter(one => one.needs.every(id => done.has(id)));
    // A circle among pieces cannot be, as each needs only earlier ones.
    const lacks = one => one.opens.filter(id => !done.has(id)).length;
    ready.sort((one, other) => lacks(one) - lacks(other) || work.indexOf(one) - work.indexOf(other));
    const [next] = ready;
    rest.splice(rest.indexOf(next), 1);
    done.add(next.id);
    sorted.push(next);
  }
  return sorted;
}
