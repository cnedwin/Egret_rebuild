// SPDX-License-Identifier: Apache-2.0
/**
 * What a change to the game changes for its players, as the owner of the game reads it: each thing once, with the
 * screens that show it, where the game stops now, and what nobody has seen. `review.json` beside the page holds what the
 * comparison itself found.
 */
import fs from 'node:fs';
import { troublesOf } from '../rewrite/review.mjs';
import { asChange, plainFindings, sizeOf, soundNote, whereOf } from '../rewrite/review-report.mjs';
import { addressOf, html, listOf, pageWith, pairOf, sectionOf } from './report.mjs';
import { calledAs, quoted, quotedPlace, startsWing } from './say.mjs';
import { plainName, pressedIn, waysBy } from './ways.mjs';
import { nameOfScreen, nameOfWay, namesOf, notShown, whyStopped } from './words.mjs';

/** So many changes have pictures. The others are named. */
const MOST = 12,
  /** The part of a screen around a change that is shown in its natural size: at least, at most, and beyond the change. */
  AROUND = { width: [260, 420, 140], height: [130, 300, 90] };

/** How much of two places on the screen is the same place. */
function shareOf([x, y, width, height], [left, top, wide, high]) {
  const across = Math.max(0, Math.min(x + width, left + wide) - Math.max(x, left)),
    down = Math.max(0, Math.min(y + height, top + high) - Math.max(y, top));
  return (across * down) / Math.max(1, width * height, wide * high);
}

/** Whether two screens show the same change of a text. What is known of its place may differ, and so may what is said. */
const isSameWord = (one, other) =>
  one !== undefined &&
  other !== undefined &&
  ['kind', 'words', 'now'].every(name => one[name] === other[name]) &&
  one.corner.every((at, n) => Math.abs(at - other.corner[n]) <= 24);

/** So many values of one count are told. */
const COUNTS = 3;
/** What stands around the numbers of a text that says the same with others now. */
function countOf(was, is) {
  const [one, other] = [was, is].map(text => String(text).replace(/\d[\d.,:]*/g, '#'));
  return one === other && one.includes('#') ? one : undefined;
}
/**
 * One number that is another one from some moment on, such as the coins, reads otherwise on every screen after it. That
 * is one change, whatever it says on each of them.
 */
function joinCounts(found) {
  const isNear = (one, other) => one.every((at, n) => Math.abs(at - other[n]) <= 24),
    groups = [];
  for (const one of found) {
    const { was, is, corner } = one.count ?? {},
      count = one.count && countOf(was, is);
    if (count === undefined) continue;
    // Of what the steps alone looked for no place is known. The words around the number tell what it is.
    const known = groups.find(
      group =>
        group.count === count &&
        (corner && group.corner ? isNear(corner, group.corner) : !corner && /[^#\s]/.test(count))
    );
    if (known) known.all.push(one);
    else groups.push({ count, corner, all: [one] });
  }
  for (const { all } of groups) {
    if (all.length < 2) continue;
    const [first, ...others] = all.toSorted((one, other) => other.keys.length - one.keys.length),
      some = others.slice(0, COUNTS - 1),
      more = others.length - some.length;
    first.said = [
      [first.said[0], ...some.map(({ count: { was, is } }) => `“${was}” says “${is}”`)].join(', ') +
        (more ? `, and ${more} more` : ''),
      [first.said[1], ...some.map(({ count: { was, is } }) => `“${was}”变成了“${is}”`)].join('，') +
        (more ? `，另外还有 ${more} 个` : '')
    ];
    for (const { keys, at, isSure } of others) {
      first.keys.push(...keys.filter(key => !first.keys.includes(key)));
      first.at = { ...at, ...first.at };
      first.isSure ||= isSure;
    }
    for (const one of others) found.splice(found.indexOf(one), 1);
  }
}

/** The place around some others. */
function around(places) {
  const [left, top] = [0, 1].map(n => Math.min(...places.map(one => one[n]))),
    [right, bottom] = [0, 1].map(n => Math.max(...places.map(one => one[n] + (one[n + 2] ?? 0))));
  return [left, top, right - left, bottom - top];
}

/** Whether a place on the screen lies in another one, or as good as in it. */
function isIn([x, y, width = 0, height = 0], [left, top, wide = 0, high = 0]) {
  const across = Math.min(x + width, left + wide) - Math.max(x, left),
    down = Math.min(y + height, top + high) - Math.max(y, top);
  return across > 0 && down > 0 && across * down >= 0.8 * width * height;
}

/**
 * Parts what differs a little from what differs a little right where something has changed, on that screen or on the same
 * one of another way. The latter is mostly the change once more, such as a button that was moved while it still comes in.
 */
function partSmall(small, found) {
  const labelOf = key => key.slice(key.indexOf(': ') + 2),
    isThere = (key, [x, y, width = 0, height = 0]) =>
      found.some(({ at }) =>
        Object.entries(at).some(
          ([other, [left, top, wide = 0, high = 0]]) =>
            labelOf(other) === labelOf(key) &&
            isIn([x, y, Math.max(1, width), Math.max(1, height)], [left - 16, top - 16, wide + 32, high + 32])
        )
      ),
    only = (one, test) => ({ ...one, keys: one.keys.filter(test) }),
    isBeside = one => key => one.at[key] !== undefined && isThere(key, one.at[key]);
  return {
    small: small.map(one => only(one, key => !isBeside(one)(key))).filter(one => one.keys.length || one.names.length),
    beside: small.map(one => only(one, isBeside(one))).filter(one => one.keys.length)
  };
}

/**
 * What got other words and another place as well: the comparison misses it where it was, and finds something new where it
 * is. The steps know both by `names`, so it is one change, with all that is seen in either place.
 */
function joinMoved(found, names, size) {
  for (const [was, is] of names) {
    const by = (kind, words) => found.filter(({ word }) => word?.kind === kind && word.words === words),
      [gone, came] = [by('missing', was), by('extra', is)],
      both = gone.flatMap(one => one.keys).find(key => came.some(one => one.keys.includes(key)));
    if (!both) continue;
    const parts = [...gone, ...came],
      places = parts.flatMap(one => Object.values(one.at)),
      seen = new Map(),
      see = (key, at) => seen.set(key, [...(seen.get(key) ?? []), at]);
    let isSure = parts.some(one => one.isSure);
    for (const { at } of parts) for (const key in at) see(key, at[key]);
    // Where a window hides the words, the rest of the thing is seen there all the same.
    for (const one of found.filter(({ looks }) => looks))
      for (const key of [...one.keys])
        if (places.some(place => isIn(one.at[key], place))) {
          see(key, one.at[key]);
          isSure ||= one.isSure;
          one.keys.splice(one.keys.indexOf(key), 1);
          delete one.at[key];
        }
    const [en, zh] = whereOf(gone.find(one => one.at[both]).at[both], size),
      thing = {
        said: [
          `“${was}” ${en} says “${is}” now, and stands in another place`,
          `${zh}的“${was}”变成了“${is}”，位置也挪了`
        ],
        keys: [both, ...[...seen.keys()].filter(key => key !== both)],
        at: Object.fromEntries([...seen].map(([key, list]) => [key, around(list)])),
        names: [],
        isSure
      };
    found.splice(
      0,
      found.length,
      thing,
      ...found.filter(one => !parts.includes(one) && !(one.looks && !one.keys.length))
    );
  }
}

/** Ways by the reason that ended them: one mistake may stop many of them, and needs to be told once. */
function byReason(stops, side) {
  const reasons = new Map();
  for (const one of stops) {
    // What goes wrong later on the same way mostly comes from this.
    const [first] = one[side];
    if (!first) continue;
    const why = whyStopped(first),
      known = reasons.get(why[0]) ?? { why, ways: [] };
    reasons.set(why[0], known);
    known.ways.push(one.name);
  }
  return [...reasons.values()].sort((a, b) => b.ways.length - a.ways.length);
}

/**
 * What a player would notice. `review` is what `reviewChange` found, and `files` are the steps that were played.
 *
 * `things` are the changes, each with what is `said` of it in both languages and the `keys` of the screens that show it,
 * and `after` are those that were seen on ways that end early now, and nowhere else. `stopped` names the reasons why the
 * game no longer gets to the end of some ways, and `unseen` those that ended ways before the change as well.
 */
export function changesIn(review, files) {
  const texts = new Map(files.map(file => [plainName(file).replace(/\.mjs$/, ''), fs.readFileSync(file, 'utf8')])),
    ways = waysBy(files),
    screens = {},
    found = [],
    stops = review.stops ?? [],
    small = [],
    halted = new Set(stops.filter(one => one.new.length).map(one => one.name));
  const add = (said, { key, at, looks, word, way, name, count } = {}) => {
    // Its words tell one change from another. Where nothing but the place is known, the place does.
    let thing = found.find(one =>
      looks
        ? one.looks === looks && shareOf(at, one.at[one.keys[0]]) > 0.6
        : one.said[0] === said[0] || isSameWord(one.word, word)
    );
    if (!thing)
      found.push(
        (thing = {
          ...{ said, looks, word, keys: [], at: {}, names: [], isSure: false },
          count: word?.kind === 'replaced' ? { was: word.words, is: word.now, corner: word.corner } : count
        })
      );
    // Where the whole of its place is known, so is the right name for it.
    if (word && at.length > 2 && Object.values(thing.at).every(one => one.length < 3)) thing.said = said;
    if (name) thing.names.push(name);
    if (key && !thing.keys.includes(key)) thing.keys.push(key);
    if (at) thing.at[key] = at;
    // What is seen on a way that ends early may come from that. Nobody knows on which way a sound was missing.
    if (way ? !halted.has(way) : !halted.size) thing.isSure = true;
  };
  for (const one of review.screens.list) {
    const label = one.name.startsWith(`${one.steps}: `) ? one.name.slice(one.steps.length + 2) : one.name,
      key = `${one.steps}: ${label}`,
      place = { key, way: one.steps };
    screens[key] = {
      ...{ way: one.steps, name: one.name, after: pressedIn(texts.get(one.steps) ?? '')[label], status: one.status },
      ...(one.on !== 'new' && { old: `old-${one.file}.png` }),
      ...(one.on !== 'old' && { new: `new-${one.file}.png` })
    };
    // What takes a second look is no reason to stop, and is told all the same.
    if (one.status !== 'missing')
      for (const { said, at } of plainFindings({ ...one, errors: [], sizes: undefined }, review.view, 'close')) {
        let known = small.find(other => other.said[0] === asChange(said)[0]);
        if (!known) small.push((known = { said: asChange(said), keys: [], at: {}, names: [] }));
        known.keys.push(key);
        known.at[key] = at;
      }
    if (one.status !== 'missing') {
      const notes = plainFindings(one, review.view).filter(({ minor }) => !minor);
      for (const { said, at, looks, word } of notes) add(asChange(said), { ...place, at, looks, word });
      if (one.status === 'different' && !notes.length)
        add(['This screen looks different', '这幅画面看起来不一样'], place);
      continue;
    }
    // Where the steps ended early, one sentence says so for all the screens that never came.
    const way = stops.find(({ name }) => name === one.steps);
    if (!way?.[one.on === 'old' ? 'new' : 'old'].length)
      add(
        one.on === 'old'
          ? ['The game no longer shows this screen', '有的画面现在没有了']
          : ['There is a screen that was not there before', '多了改动前没有的画面'],
        place
      );
  }
  joinMoved(
    found,
    (review.renamed ?? []).flatMap(one => one.names),
    sizeOf(review.view)
  );
  for (const note of review.sounds.notes)
    if (note.status === 'different')
      add(asChange(soundNote(note)), { name: note.sound ?? [...note.new, ...note.old][0] });
    else if (note.status === 'close')
      small.push({ said: asChange(soundNote(note)), keys: [], at: {}, names: [note.sound] });
  for (const one of review.states)
    if (one.status === 'different')
      add(
        [
          `The value ${one.name} is ${JSON.stringify(one.new)} now, and was ${JSON.stringify(one.old)}`,
          `数值 ${one.name} 现在是 ${JSON.stringify(one.new)}，改动前是 ${JSON.stringify(one.old)}`
        ],
        { way: one.steps, name: one.name }
      );
  // The steps found it under another name, and no picture was taken where it stands.
  for (const { steps, names } of review.renamed ?? [])
    for (const [was, is] of names)
      if (!found.some(({ said }) => said[1].includes(`“${was}”`) && said[1].includes(`“${is}”`)))
        add([`“${was}” is “${is}” now`, `“${was}”现在是“${is}”`], { way: steps, count: { was, is } });
  joinCounts(found);
  for (const { name, old, new: now } of stops)
    if (old.length && !now.length) {
      const way = ways[name] ?? { name },
        [en, zh] = whyStopped(old[0]);
      add(
        [
          `The game gets through “${nameOfWay(way, false)}” now. Before the change it did not: ${en}`,
          `“${nameOfWay(way, true)}”现在走得完了，改动前走不完：${zh}`
        ],
        { way: name }
      );
    }
  // What most screens show comes first.
  const all = found.toSorted((a, b) => b.keys.length - a.keys.length),
    known = troublesOf(review.errors.old);
  return {
    ...{ ways, screens },
    ...partSmall(
      small.filter(one => !found.some(({ said }) => said[0] === one.said[0])),
      found
    ),
    // Nobody sees another name in the code, and the steps need it all the same.
    inner: [
      ...new Map(
        (review.renamed ?? [])
          .filter(one => !one.names.length)
          .map(({ what, now }) => [JSON.stringify([what, now]), [what, now].map(calledOf)])
      ).values()
    ],
    things: all.filter(one => one.isSure),
    after: all.filter(one => !one.isSure),
    stopped: byReason(stops, 'new').map(one => ({
      ...one,
      // The first screen that a player no longer gets to see.
      lost: Object.keys(screens).find(key => one.ways.includes(screens[key].way) && !screens[key].new)
    })),
    unseen: byReason(stops, 'both'),
    errors: troublesOf(review.errors.new).filter(one => !known.includes(one))
  };
}

/** What the steps ask for a thing by, in one word. */
const calledOf = what => (typeof what === 'string' ? what : String(Object.values(what)[0]));

/** The changes in a form that a program reads, too: each as a sentence, with the names of its screens. */
export function toldOf(
  { ways, screens, things, small = [], beside = [], inner = [], after, stopped, unseen, errors, files = [] },
  chinese
) {
  const n = chinese ? 1 : 0,
    listed = list =>
      list.map(({ said, keys, names }) => ({
        ...{ text: said[n], screens: keys.map(key => screens[key].name) },
        ...(names.length && { values: names })
      })),
    ended = list =>
      list.map(one => ({
        ...{ why: one.why[n], ways: one.ways.map(way => nameOfWay(ways[way] ?? { name: way }, chinese)) },
        steps: one.ways
      }));
  return {
    changes: listed(things),
    ...(small.length && { small: listed(small) }),
    ...(beside.length && { beside: listed(beside) }),
    ...(inner.length && { inner }),
    ...(after.length && { after: listed(after) }),
    ...{ stopped: ended(stopped), unseen: ended(unseen), errors },
    ...(files.length && { files })
  };
}

/** How many ways a list of reasons has ended. */
const endedBy = list => list.reduce((sum, one) => sum + one.ways.length, 0);

/** In a few words how the game stands after the change. */
export function headOf(
  { status, screens, steps },
  { things, small = [], stopped, unseen, errors, files = [] },
  chinese
) {
  const say = (en, zh) => (chinese ? zh : en),
    all = steps.length,
    halted = endedBy(stopped);
  if (halted)
    return say(
      `On ${halted} of ${all} ways the game now stops before the end.`,
      `一共 ${all} 条走法，现在的游戏有 ${halted} 条走到一半就停下了。`
    );
  if (errors.length)
    return say('The game reports errors that it did not report before.', '现在的游戏会报错，改动前不会。');
  if (things.length)
    return say(
      `A player would notice ${things.length} ${things.length === 1 ? 'change' : 'changes'}.`,
      `玩家会注意到 ${things.length} 处变化。`
    );
  if (small.length && status !== 'incomplete')
    return say(
      `No large change. ${small.length} small ${small.length === 1 ? 'difference' : 'differences'} to look at.`,
      `没有大的变化。有 ${small.length} 处小的不同，请看一眼。`
    );
  return status === 'incomplete'
    ? say(
        `${small.length ? 'No large change' : 'What was seen is as before'}. Not all of it was seen: ${endedBy(unseen)} of ${all} ways end early, before the change and after it.`,
        `${small.length ? `没有大的变化，有 ${small.length} 处小的不同` : '看到的地方都和改动前一样'}，不过没有全部查完：${all} 条走法里有 ${endedBy(unseen)} 条，改动前后都走不到底。`
      )
    : files.length
      ? say(
          `All that was seen is as before: ${screens.list.length} screens. What has changed did not show.`,
          `走到的地方都和改动前一样，一共 ${screens.list.length} 幅画面。改过的东西没有看到。`
        )
      : say(
          `A player would notice no change. ${screens.list.length} screens were compared.`,
          `玩家不会注意到任何变化。一共比了 ${screens.list.length} 幅画面。`
        );
}

const within = (value, least, most) => Math.max(least, Math.min(most, value));

/** The part of both pictures around a change, in its natural size: on a whole screen a small one cannot be seen. */
function closeUp(places, [x, y, width = 0, height = 0], [wide, high], titles, name) {
  const [w, h] = [
      [width, wide, AROUND.width],
      [height, high, AROUND.height]
    ].map(([size, all, [least, most, beyond]]) => Math.round(Math.min(all, within(size + beyond, least, most)))),
    [left, top] = [
      [x + width / 2, w, wide],
      [y + height / 2, h, high]
    ].map(([middle, size, all]) => Math.round(within(middle - size / 2, 0, all - size))),
    box = `left:${x - left - 5}px;top:${y - top - 5}px;width:${width + 10}px;height:${height + 10}px`;
  return html`<figure class="near">${places.map(
    (one, n) =>
      html`<div><a href="${addressOf(one)}" target="_blank" rel="noopener" style="width:${w}px;height:${h}px"><img loading="lazy" src="${addressOf(one)}" alt="${titles[n]}" style="width:${wide}px;left:${-left}px;top:${-top}px">${
        width && height ? html`<i style="${box}"></i>` : ''
      }</a><span>${titles[n]}</span></div>`
  )}<figcaption>${name}</figcaption></figure>`;
}

/** The page for the owner of the game. `canAsk` says whether the migration is there still, so that `auto` can go on. */
export function changePage(review, changes, { title, project, migration, canAsk, isKept, chinese }) {
  const say = (en, zh) => (chinese ? zh : en),
    of = pair => pair[chinese ? 1 : 0],
    { ways, screens, things, small, beside, inner, after, stopped, unseen, errors, files = [] } = changes,
    size = sizeOf(review.view),
    titles = [say('Before', '改动前'), say('Now', '现在')],
    wayName = way => nameOfWay(ways[way] ?? { name: way }, chinese),
    wayNames = list => list.map(way => say(`“${wayName(way)}”`, `“${wayName(way)}”`)).join(say(', ', '、')),
    screenName = key => `${wayName(screens[key].way)}${say(': ', '：')}${nameOfScreen(screens, key, chinese)}`,
    pair = key => {
      const shown = [screens[key].old, screens[key].new].map((one, n) => [one, titles[n]]).filter(([one]) => one);
      return pairOf(
        shown.map(([one]) => one),
        shown.map(([, words]) => words),
        screenName(key)
      );
    },
    pairs = keys => (keys.length ? html`<div class="pairs">${keys.map(pair)}</div>` : ''),
    row = (name, words) => html`<dt>${name}</dt><dd>${words}</dd>`,
    halted = endedBy(stopped) + endedBy(unseen),
    shown = Object.values(screens),
    count = test => shown.filter(test).length,
    [changed, gone, fresh] = [count(one => one.status === 'different'), count(one => !one.new), count(one => !one.old)],
    // Where too much moves by itself, nobody finds anything, and nobody can say that the two are the same.
    told = new Set(small.flatMap(one => one.keys)),
    [little, moving] = [true, false].map(
      isTold =>
        Object.entries(screens).filter(([key, one]) => one.status === 'close' && told.has(key) === isTold).length
    );

  const calls =
    stopped.length || errors.length
      ? sectionOf(
          say('Look at this first', '先看这里'),
          html`<ol class="things">${
            errors.length
              ? html`<li><h3>${say('The game reports errors that it did not report before', '现在的游戏会报错，改动前不会')}</h3>${errors.slice(0, 5).map(one => html`<blockquote>${one.slice(0, 300)}</blockquote>`)}</li>`
              : ''
          }${stopped.map(
            one =>
              html`<li><h3>${say(
                `The game stops halfway now: ${of(one.why)}`,
                `现在走到一半就停下了：${of(one.why)}`
              )}</h3><p>${say(
                `On ${one.ways.length === 1 ? 'this way' : `these ${one.ways.length} ways`}: `,
                `${one.ways.length === 1 ? '停在这条走法上' : `停在这 ${one.ways.length} 条走法上`}：`
              )}${wayNames(one.ways)}</p>${
                one.lost
                  ? html`<p>${say('A player no longer gets to this screen:', '改动前能走到这一幅，现在走不到了：')}</p>${pairs([one.lost])}`
                  : ''
              }</li>`
          )}</ol>`,
          'calls'
        )
      : '';

  /** The change as one screen shows it, and all the screens on which it is seen. */
  const shownOf = ({ keys, at }) => {
    // Another screen may show it under a shade, or hidden in part. It is seen best where the whole of its place is known.
    const first = keys.find(key => at[key]?.length > 2) ?? keys[0],
      place = at[first];
    if (!first) return '';
    // What covers much of a screen is seen on the whole of it.
    const isSmall = place && (place[2] ?? 0) * (place[3] ?? 0) < 0.35 * size[0] * size[1];
    return [
      isSmall
        ? closeUp([screens[first].old, screens[first].new], place, size, titles, screenName(first))
        : pairs([first]),
      keys.length > 1 || isSmall
        ? html`<details><summary>${say(
            keys.length === 1 ? 'The whole screen' : `All ${keys.length} screens that show it`,
            keys.length === 1 ? '看整幅画面' : `看得到这一处的画面共 ${keys.length} 幅，都列出来`
          )}</summary>${pairs(keys)}</details>`
        : ''
    ];
  };
  const run = rest => html`<pre><code>${calledAs()} ${rest}</code></pre>`,
    /** Nothing at all shows what was changed. */
    isDark = files.length > 0 && ![things, small, unseen, stopped, errors].some(one => one.length),
    ask = wish => run(`auto --run ${quotedPlace(migration)} --note ${quoted(wish.replace(/\s+/g, ' '))}`),
    isBroken = stopped.length || errors.length,
    /** One of them may be a slip where all the others are meant. */
    undoOf = ({ said }) =>
      canAsk && !isBroken
        ? html`<details class="undo"><summary>${say(
            'Not what you wanted? Have the AI change it back',
            '这处不是你想要的？让 AI 改回去'
          )}</summary>${ask(say(`${said[0]}. Change that back`, `${said[1]}，把这处改回原来的样子`))}</details>`
        : '';
  const noticed = sectionOf(
    say('What has changed', '变了什么'),
    things.length
      ? [
          html`<ol class="things">${things.slice(0, MOST).map(one => html`<li><p>${of(one.said)}</p>${shownOf(one)}${undoOf(one)}</li>`)}</ol>`,
          listOf(
            say('And these', '另外还有'),
            things.slice(MOST).map(one => of(one.said))
          )
        ]
      : html`<p>${
          after.length || stopped.length
            ? say(
                'Nothing on the ways that the game still gets through.',
                '还走得完的那些走法上，没有玩家会注意到的变化。'
              )
            : say('Nothing that a player would notice.', '没有玩家会注意到的变化。')
        }</p>${
          isDark
            ? html`<p>${notShown(files, chinese, 8)}</p><p>${say(
                'To have it seen every time from now on, let your AI write steps into design/steps that lead there.',
                '想让以后每次都查到那里，就让你的 AI 在 design/steps 里加一条走到那里的步骤。'
              )}</p>`
            : ''
        }`
  );
  const lesser = [
    small.length
      ? sectionOf(
          say('Small differences: please have a look', '小的不同，请看一眼'),
          html`<ol class="things">${small.slice(0, MOST).map(one => html`<li><p>${of(one.said)}</p>${shownOf(one)}</li>`)}</ol>${listOf(
            say('And these', '另外还有'),
            small.slice(MOST).map(one => of(one.said))
          )}`
        )
      : '',
    beside.length
      ? html`<section><details><summary>${say(
          `${beside.length} small ${beside.length === 1 ? 'difference' : 'differences'} right where something has changed`,
          `另有 ${beside.length} 处小的不同，就在上面改动的地方`
        )}</summary><p>${say(
          'They mostly come from the same change.',
          '多半就是同一处改动带来的，不用另外管。'
        )}</p><ul class="plain">${beside.map(
          one =>
            html`<li>${of(one.said)}${say(
              ` (${one.keys.length} ${one.keys.length === 1 ? 'screen' : 'screens'})`,
              `（${one.keys.length} 幅画面）`
            )}</li>`
        )}</ul></details></section>`
      : '',
    inner.length
      ? html`<section><p>${say(
          'The steps found these under another name. The screen is as it was:',
          '步骤里要找的东西换了内部名字，画面没有变：'
        )}</p><ul class="plain">${inner.map(one => html`<li>${one.join(' → ')}</li>`)}</ul></section>`
      : ''
  ];
  const later = after.length
    ? html`<section><details><summary>${say(
        `Seen only on the ways that end early now: ${after.length} more`,
        `只在停下的走法上看到的，另有 ${after.length} 处`
      )}</summary><p>${say(
        'They mostly come from the same mistake. Mend that first, then look again.',
        '它们多半是同一个毛病引起的。先把停下的地方修好，再查一遍。'
      )}</p><ul class="plain">${after.map(one => html`<li>${of(one.said)}</li>`)}</ul></details></section>`
    : '';

  const stand = html`<section><dl>${[
    row(
      say('Compared', '比的是'),
      say(`The game as it is now, and ${review.change.from[0]}`, `现在的游戏，和${review.change.from[1]}`)
    ),
    row(
      say('Screens', '画面'),
      say(
        `Both versions played the same steps, with ${shown.length} screens on the way: ${[
          `${shown.length - changed - gone - fresh - little - moving} look the same`,
          ...(little ? [`${little} have small differences`] : []),
          ...(moving ? [`${moving} are never still, and look the same as far as anybody can tell`] : []),
          ...(changed ? [`${changed} have changed`] : []),
          ...(gone ? [`${gone} are no longer reached`] : []),
          ...(fresh ? [`${fresh} were not there before`] : [])
        ].join(', ')}.`,
        `两个版本照同样的步骤各玩一遍，一共 ${shown.length} 幅画面：${[
          `${shown.length - changed - gone - fresh - little - moving} 幅一样`,
          ...(little ? [`${little} 幅有小的不同`] : []),
          ...(moving ? [`${moving} 幅里一直有东西在动，只能比个大概，没有发现不同`] : []),
          ...(changed ? [`${changed} 幅有变化`] : []),
          ...(gone ? [`${gone} 幅现在走不到`] : []),
          ...(fresh ? [`${fresh} 幅是改动前没有的`] : [])
        ].join('，')}。`
      )
    ),
    row(
      say('Ways', '走法'),
      say(
        `${review.steps.length} ways through the game${halted ? `, and ${halted} of them end early` : ', each to its end'}.`,
        `走了 ${review.steps.length} 条走法，${halted ? `其中 ${halted} 条没有走到底` : '都走到了底'}。`
      )
    ),
    ...(files.length && !isDark
      ? [
          row(
            say('Changed files', '改过的文件'),
            say(
              `${namesOf(files, 8, false)}. A change that is not told below cannot be seen by a player, or none of the ways leads there.`,
              `${namesOf(files, 8, true)}。下面没有提到的改动，要么玩家看不出来，要么没有一条走法走到那里。`
            )
          )
        ]
      : []),
    ...(review.sounds.old.length
      ? [
          row(
            say('Sounds', '声音'),
            review.sounds.status === 'different'
              ? say('Some are different. See below.', '有不一样的，见下面。')
              : review.sounds.status === 'close'
                ? say('Small differences. See below.', '有小的不同，见下面。')
                : say('No difference where both could be heard.', '两边都放到的地方，没有不同。')
          )
        ]
      : [])
  ]}</dl></section>\n`;

  const dark = unseen.length
    ? sectionOf(
        say('What nobody has seen', '没有查到的'),
        html`<p>${say(
          'These ways end at the same place before the change and after it, so the change is not to blame. Nobody knows about what comes later on them.',
          '下面这些走法，改动前后都停在同一处，所以不是这次改动弄坏的。但是它们后面的内容，这次没有查到。'
        )}</p><ul class="plain">${unseen.map(
          one => html`<li>${of(one.why)}${say(': ', '：')}${wayNames(one.ways)}</li>`
        )}</ul>`
      )
    : '';

  const wish = errors.length
      ? say(`The game reports “${errors[0].slice(0, 80)}”. Mend it`, `游戏会报错“${errors[0].slice(0, 80)}”，把它修好`)
      : stopped.length
        ? say(
            `${of(stopped[0].why)}, and the game does not go on. Mend it`,
            `${of(stopped[0].why)}，玩不下去了，把它修好`
          )
        : '',
    mend = !canAsk
      ? ''
      : isBroken
        ? html`<li>${say(
            'Have the AI mend it, or do it yourself. Then look again:',
            '让 AI 修好，或者自己修，然后再查一遍：'
          )}${ask(wish)}</li>`
        : things.length
          ? html`<li>${say(
              'If something of it should not be so, open “Not what you wanted?” below it. The command there has the AI change it back.',
              '有哪里不是你想要的，点开那一处下面的“这处不是你想要的？”，照那条命令运行，AI 就会改回去。'
            )}</li>`
          : '',
    // The steps are the other place where a mistake may be.
    steps =
      stopped.length || unseen.length
        ? html`<li>${say(
            'A way also ends early when its steps look for something that is elsewhere or has another name by now. Where the game itself is right, have your AI bring the steps in design/steps up to date.',
            '步骤要找的东西挪了地方、换了样子，走法也会停下。如果游戏本身没有错，就让你的 AI 把 design/steps 里的步骤照现在的游戏改一改。'
          )}</li>`
        : '',
    hasMore = things.length || small.length || inner.length || isBroken || unseen.length,
    keep = !hasMore
      ? ''
      : isKept
        ? html`<li>${say(
            'All of it is kept already, so there is nothing to write down. The next look counts from the game as it is now.',
            '这些都已经记下了，不用再记。下一次就和现在的样子比。'
          )}</li>`
        : html`<li>${say(
            'When all of it is as you want it, keep the game as it is now. The next look counts from there:',
            '都是你想要的样子了，就把现在的游戏记下来，下一次从这里比起：'
          )}${run(`guard --project ${quotedPlace(project)} --keep`)}</li>`,
    next = sectionOf(
      say('How to go on', '接下来'),
      html`<ol class="steps">${isBroken ? [mend, steps, keep] : [keep, mend, steps]}${
        isBroken || unseen.length
          ? ''
          : html`<li>${say(
              'To go on with the game, start Egret Wing, in which games for Egret 7 are made, and open the folder of the project there. Look again after the next change:',
              '接着做这款游戏：打开 Egret Wing（做白鹭 7 游戏的工具），在里面选这个工程的文件夹。下次改完再查一遍：'
            )}<pre><code>${startsWing()}</code></pre></li>`
      }</ol>`
    );

  const raw = [
      ...(review.failures.new ?? []).map(one => `${titles[1]}: ${one}`),
      ...(review.failures.old ?? []).map(one => `${titles[0]}: ${one}`)
    ],
    names = new Map((review.renamed ?? []).flatMap(one => one.names).map(one => [JSON.stringify(one), one])),
    programmers = html`<section class="code"><details><summary>${say('For programmers', '给懂代码的人')}</summary><p>${say(
      html`Screen by screen, with the places marked: <a href="index.html">index.html</a>. For an AI: <a href="review.txt">review.txt</a>. For programs: review.json.`,
      html`逐幅对照，标出了不同的位置：<a href="index.html">index.html</a>。给 AI 读的文字版，是英文的：<a href="review.txt">review.txt</a>。给程序读的：review.json。`
    )}</p>${listOf(
      say('The steps went on under other names', '步骤里换了名字接着走的'),
      [...names.values()].map(one => one.join(' → '))
    )}${listOf(say('Where steps ended', '步骤停下时的原话'), raw)}</details></section>`;

  return pageWith({
    ...{ chinese, lead: headOf(review, changes, chinese) },
    title: say(`${title}: what the change does`, `${title}：改动检查`),
    main: [calls, stand, noticed, lesser, later, dark, next, programmers]
  });
}
