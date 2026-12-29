// SPDX-License-Identifier: Apache-2.0
/**
 * Sorts the files that a rewrite has to write into pieces of work. What several screens share is the common layer and
 * comes first. A screen or a window follows with the controls, rows and rules that only it uses. Pieces have about the
 * size that an agent finishes in one sitting, and those that do not need each other can be written at the same time.
 */
import path from 'node:path';
import { bareText, LOADING } from './gates.mjs';

/** How much of the old game one piece holds at most. A single file that is larger is a piece of its own. */
const MOST_LINES = 900,
  MOST_THINGS = 80,
  SMALL = 80;

const posix = path.posix,
  byName = (one, other) => (one < other ? -1 : one > other ? 1 : 0);

/**
 * Who shows a new thing itself, or finds one that stands in it. Any other function that is given one, such as
 * `open(new Shop())`, opens a screen.
 */
const SHOWS = new Set([
  ...['addChild', 'addChildAt', 'push', 'unshift', 'if', 'return', 'switch'],
  ...['addComponent', 'getComponent', 'getComponentInChildren', 'getComponents', 'getComponentsInChildren', 'property']
]);

/**
 * Whether code makes or calls `name` itself, as with a control. A class that is only handed on, as in `open(Shop)` or
 * `{ shop: Shop }`, is a screen or a window that goes by name, though the code may keep what it gets in a field.
 */
function handles(code, name) {
  const own = `(?<![\\w$])(?:[\\w$]+\\.)*${name.split('.').at(-1).replaceAll('$', '\\$')}`;
  let opened = false;
  const rest = code.replace(
    new RegExp(`(?<![\\w$])([\\w$]+)\\s*\\(\\s*(?:new\\s+${own}(?![\\w$])|${own}(?:\\.[\\w$]+)?\\s*(?=[,)]))`, 'g'),
    (all, caller) => {
      if (SHOWS.has(caller)) return all;
      opened = true;
      return '';
    }
  );
  if (new RegExp(`(?:\\bnew\\s+|\\bitemRenderer\\s*=\\s*)${own}(?![\\w$])|${own}\\s*\\.`).test(rest)) return true;
  // The editor of Cocos Creator puts into such a field what stands in the same scene.
  const modifier = `\\b(?:private|protected|public|readonly|static|let|const|var)\\s+|@property\\b(?:\\([^)]*\\))?\\s*`,
    kept = `(?:${modifier})[\\w$]+\\s*[?!]?\\s*:\\s*|\\bas\\s+|<\\s*`;
  return !opened && new RegExp(`(?:${kept})${own}(?![\\w$])`).test(rest);
}

/**
 * What each file makes or calls itself, of the views among those that it uses. `textOf` gives the text of a file of the
 * new project: the code of the original lies there, and the interfaces say which controls stand in them.
 */
function handling(files, textOf) {
  const bySource = new Map(files.map(one => [one.source, one])),
    byPlace = new Map(files.map(one => [one.place, one.source]));
  return new Map(
    files.map(({ source, original, uses, skins }) => {
      const code = bareText(textOf(original) ?? ''),
        inCode = uses.filter(one => bySource.get(one)?.classes.some(name => handles(code, name))),
        inSkins = skins.flatMap(skin =>
          [...(textOf(skin) ?? '').matchAll(/\bfrom '(\.[^']+)'/g)].map(([, from]) =>
            byPlace.get(posix.join(posix.dirname(skin), from))
          )
        );
      return [source, new Set([...inCode, ...inSkins].filter(one => one && one !== source))];
    })
  );
}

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
 * Divides files that are more than one piece may hold. Each part comes after those that it uses, and goes where it adds
 * the shortest wait, so that as many parts as possible can be written at the same time. `first` opens the first part.
 */
function divide(files, { usesOf, usersOf, fits, weightOf, first = [] }) {
  const parts = first.length ? [[...first]] : [],
    partOf = new Map(first.map(one => [one, 0])),
    depth = [0],
    own = files.filter(one => !partOf.has(one));
  const put = (list, n) => {
    if (!parts[n]) parts[n] = [];
    parts[n].push(...list);
    for (const one of list) partOf.set(one, n);
  };
  // A circle that is too large for one part has to be cut, so its files come one by one. Where all lack something, the
  // one that most of them use comes first: then it alone waits for the others, and not they for it.
  const cut = circle => {
      const left = new Set(circle),
        sorted = [],
        lacksNone = one => usesOf(one).every(used => used === one || !left.has(used)),
        usersIn = one => usersOf(one).filter(user => left.has(user)).length;
      while (left.size) {
        const rest = [...left],
          next = rest.find(lacksNone) ?? rest.reduce((most, one) => (usersIn(one) > usersIn(most) ? one : most));
        left.delete(next);
        sorted.push([next]);
      }
      return sorted;
    },
    circles = inLayers(own, usesOf).flatMap(circle => (fits(circle) ? [circle] : cut(circle)));

  // The first part takes what most others stand on, each with everything below it, as long as it fits.
  const below = new Map(),
    circleOf = new Map(circles.flatMap(circle => circle.map(one => [one, circle])));
  for (const circle of circles) {
    below.set(circle, new Set([circle]));
    for (const used of circle.flatMap(usesOf))
      for (const one of below.get(circleOf.get(used)) ?? []) below.get(circle).add(one);
  }
  const heaviest = circle => Math.max(...circle.map(weightOf));
  for (const circle of circles.toSorted((one, other) => heaviest(other) - heaviest(one))) {
    const more = [...below.get(circle)].filter(one => !partOf.has(one[0])).flat();
    if (fits([...(parts[0] ?? []), ...more])) put(more, 0);
  }

  for (const circle of circles.filter(one => !partOf.has(one[0]))) {
    const partsOf = list => [...new Set(list.flatMap(one => partOf.get(one) ?? []))],
      used = partsOf(circle.flatMap(usesOf)),
      // One that lacked this file has to be there too, as this one ties both together.
      before = [...used, ...partsOf(circle.flatMap(usersOf))],
      // Whoever is not the first waits for it anyway.
      waitIn = n => Math.max(n && first.length ? 1 : 0, ...before.filter(one => one < n).map(one => depth[one] + 1)),
      soonest = waitIn(parts.length),
      place = parts
        .map((part, n) => ({ n, wait: Math.max(depth[n], waitIn(n)), near: before.includes(n), part }))
        .filter(({ n, wait, part }) => used.every(one => one <= n) && wait <= soonest && fits([...part, ...circle]))
        .sort((one, other) => other.near - one.near || one.wait - other.wait || one.n - other.n)[0],
      n = place?.n ?? parts.length;
    depth[n] = place?.wait ?? soonest;
    put(circle, n);
  }
  return parts;
}

/**
 * The pieces of work for what `design/plan.json` lists. Each has an `id`, the `files` that it writes, the pieces that it
 * `needs` first, and those that it only `opens`, which may come later as windows and screens go by name. `later` are
 * files that it uses and a later piece writes, and `earlier` those of earlier pieces that wait for one of its own.
 * `textOf` gives the text of a file of the project. With it a control that several pieces show is told from a window
 * that they open.
 */
export function planWork(plan, { lines = MOST_LINES, things = MOST_THINGS, textOf } = {}) {
  const files = plan.files.filter(one => !one.kinds.length || one.kinds.some(kind => kind !== 'adapter')),
    fileOf = new Map(files.map(one => [one.source, one])),
    all = files.map(one => one.source),
    handled = textOf ? handling(files, textOf) : new Map(),
    // An interface can hold a control that the code never speaks of.
    allUses = new Map(
      files.map(one => [
        one.source,
        [...new Set([...one.uses, ...(handled.get(one.source) ?? [])])].filter(used => fileOf.has(used))
      ])
    ),
    usesOf = source => allUses.get(source),
    is = (source, kind) => fileOf.get(source).kinds.includes(kind);
  const entries = all.filter(one => is(one, 'entry')),
    bases = new Set(files.flatMap(one => one.extends ?? []).filter(one => fileOf.has(one)));
  // The template opens the loading screen as soon as the game starts, so one piece writes both.
  const begin = all.filter(one => is(one, 'entry') || fileOf.get(one).place === LOADING);
  // A screen or a window: it has an interface of its own, and nothing is built upon it.
  const looksLikeOne = one =>
    is(one, 'view') && fileOf.get(one).skins.length > 0 && !bases.has(one) && !begin.includes(one);
  const users = new Map(all.map(one => [one, []]));
  for (const one of all) for (const used of usesOf(one)) if (used !== one) users.get(used).push(one);
  const usersOf = one => users.get(one),
    // Without any text: a small one that shows up everywhere, such as a line that floats by, belongs to those that show it.
    isHelper = one =>
      fileOf.get(one).lines <= SMALL &&
      !usesOf(one).some(looksLikeOne) &&
      usersOf(one).length > 0 &&
      usersOf(one).every(other => !looksLikeOne(other) && !entries.includes(other) && !is(other, 'row'));

  const handledBy = one => all.filter(other => handled.get(other)?.has(one)),
    viewsIn = one => [...(handled.get(one) ?? [])].filter(looksLikeOne),
    // One screen makes the next in a game without a manager, and in the end they lead back to the first.
    leadsBack = one => {
      const seen = new Set(),
        open = viewsIn(one);
      while (open.length) {
        const next = open.pop();
        if (next === one) return true;
        if (!seen.has(next)) open.push(...viewsIn(next));
        seen.add(next);
      }
      return false;
    },
    // Someone who makes several views and is none itself changes the screens, and so does the entry.
    changesScreens = one => entries.includes(one) || (!looksLikeOne(one) && !is(one, 'row') && viewsIn(one).length > 1),
    // What others make or call themselves, and do not only open: a button, a message, a loading picture.
    isControl = one => {
      const by = handledBy(one),
        size = fileOf.get(one).lines;
      if (!by.length || size > lines / 4 || leadsBack(one)) return false;
      return by.some(other => !changesScreens(other)) || (size <= SMALL && !viewsIn(one).length);
    };
  const leads = all.filter(one => looksLikeOne(one) && !(textOf ? isControl : isHelper)(one)),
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
    common = new Set(begin);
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
    },
    // The bases of the views come before what most files use.
    weightOf = one => usersOf(one).length + (bases.has(one) ? all.length : 0),
    // What a screen is made of may speak of the screen, and is still written before it.
    below = one => usesOf(one).filter(used => !isLead.has(used)),
    parted = (list, first) => (fits(list) ? [list] : divide(list, { usesOf: below, usersOf, fits, weightOf, first }));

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

  // `src/parts/index.ts` is the list of all parts, and the others are the last comparisons of the whole game.
  const taken = new Set(['index', 'window-long', 'window-phone', 'window-last']),
    named = source => {
      const slug = slugOf(source);
      let id = slug;
      for (let n = 2; taken.has(id); n++) id = `${slug}-${n}`;
      taken.add(id);
      return id;
    },
    /** What most others use says best what a part of the common layer is about. */
    mainOf = chunk => chunk.toSorted((one, other) => usersOf(other).length - usersOf(one).length)[0];
  const pieces = parted([...common], begin)
    .filter(chunk => chunk.length)
    .map((chunk, n) => ({ id: named(n ? `common-${slugOf(mainOf(chunk))}` : 'common'), kind: 'common', chunk }));
  // What only a large screen uses is written before it, like a common layer of its own.
  for (const group of features)
    for (const chunk of parted(group)) {
      const lead = chunk.find(one => isLead.has(one)),
        // Where nothing is common, as in a small game without an entry, all others stand on the first piece.
        isFeature = lead && pieces.length > 0;
      pieces.push({ id: named(lead ?? mainOf(chunk)), kind: isFeature ? 'feature' : 'common', chunk });
    }

  const pieceOf = new Map(pieces.flatMap((piece, n) => piece.chunk.map(one => [one, n])));
  const skinOwner = new Map();
  for (const { id, chunk } of pieces)
    for (const skin of chunk.flatMap(one => fileOf.get(one).skins)) if (!skinOwner.has(skin)) skinOwner.set(skin, id);

  const work = pieces.map(({ id, kind, chunk }, n) => {
    const used = chunk.flatMap(usesOf),
      isWritten = one => pieces[pieceOf.get(one)].kind === 'common',
      leading = chunk.filter(one => isLead.has(one)),
      // Files in a circle can lead back to a later piece. That one ties both together once it is there.
      later = used.filter(one => isWritten(one) && pieceOf.get(one) > n),
      isAwaited = one => pieceOf.get(one) < n && usesOf(one).some(own => pieceOf.get(own) === n),
      earlier = kind === 'common' ? all.filter(isAwaited) : [],
      before = [...used.filter(isWritten), ...earlier].map(one => pieceOf.get(one)),
      // The first piece says how everything is opened and written, so all others follow it.
      needs = [...new Set([...(n && pieces[0].kind === 'common' ? [0] : []), ...before])].filter(one => one < n),
      opens = [...new Set(used.map(one => pieceOf.get(one)))].filter(one => one !== n && !needs.includes(one));
    const placesOf = list => [...new Set(list)].map(one => fileOf.get(one).place);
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
      needs: needs.map(one => pieces[one].id),
      opens: opens.map(one => pieces[one].id),
      ...{ later: placesOf(later), earlier: placesOf(earlier) },
      steps: [...new Set(chunk.flatMap(one => fileOf.get(one).steps))]
    };
  });
  return order(work);
}

/**
 * The pieces in the order in which they are best begun: after what they need, the common ones first, as others wait for
 * them, then those that open the fewest others.
 */
function order(work) {
  const done = new Set(),
    rest = [...work],
    sorted = [];
  while (rest.length) {
    const ready = rest.filter(one => one.needs.every(id => done.has(id)));
    // A circle among pieces cannot be, as each needs only earlier ones.
    const lacks = one => one.opens.filter(id => !done.has(id)).length;
    const isLater = one => Number(one.kind !== 'common');
    ready.sort(
      (one, other) =>
        isLater(one) - isLater(other) || lacks(one) - lacks(other) || work.indexOf(one) - work.indexOf(other)
    );
    const [next] = ready;
    rest.splice(rest.indexOf(next), 1);
    done.add(next.id);
    sorted.push(next);
  }
  return sorted;
}
