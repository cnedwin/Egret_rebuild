// SPDX-License-Identifier: Apache-2.0
/**
 * What is told at the end of a run. `report.html` is for the owner of the game: how the new game stands, what is
 * otherwise than in the old one, and how to go on. It opens by itself and runs no script. `report.md` beside it holds
 * every detail, for programmers and agents.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ledgerNote, plainNotes, screenNotes } from '../rewrite/review-report.mjs';
import { chainOf, likeness, wantedOf, wishIn } from './alike.mjs';
import { screenKey } from './jobs.mjs';
import {
  calledAs,
  megabytes,
  ONLINE,
  opensInWing,
  overwrittenWords,
  pageOf,
  quoted,
  quotedPlace,
  startsWing
} from './say.mjs';
import {
  broughtOver,
  exceptions,
  isOnWayOf,
  isPiece,
  isRight,
  nameOfJob,
  nameOfScreen,
  outcomeOf,
  outdatedIn,
  roughly,
  toOwner,
  whyAside,
  withoutStop
} from './words.mjs';

const /** How much two texts about the same thing have in common: two that a player reads, and any others. */
  TWICE = 0.75,
  ALIKE = 0.7,
  /** What `guard --keep` writes before every reason, now and in earlier versions. Two have nothing in common by that. */
  KEPT = /(?:按你的意思改的|你自己改的)：|(?:Changed by the owner of the game|You changed this yourself): /g,
  /** What somebody said is shown whole up to so many letters. */
  LONG = 160,
  /** So many of a kind are named one by one, and so many before somebody asks for the others. */
  MOST = 60,
  FEW = 8;

/**
 * What is otherwise than in the original, each thing once. The agents tell of it for every screen and every old file in
 * which it shows, so a text joins the one that it has most in common with. What the owner asked for is told in their own
 * words, however many agents tell of it. `said` keeps all of them, and `screens` names those that differ by it. Nobody but
 * a programmer notices what `isCode`. With `apart` each line stays by itself, for somebody who is to read them all.
 */
export function gather(run, { ledger, differences }, { apart = false } = {}) {
  const { screens = {}, decisions = [], told = {} } = run,
    wanted = wantedOf(run),
    things = [],
    shown = Object.keys(screens).filter(key => screens[key].status === 'explained'),
    isRead = text => told[text] !== undefined;
  const add = (text, alike, more) => {
    const own = text.replace(KEPT, '');
    let thing = things.find(one => one.texts.includes(text));
    if (!thing && !apart)
      ({ thing } = things
        // Whoever read both has said whether they are the same. Letters count only where nobody has.
        .filter(one => !(isRead(text) && one.texts.some(isRead)))
        .map(one => ({
          thing: one,
          share: Math.max(...one.texts.map(other => likeness(other.replace(KEPT, ''), own)))
        }))
        .filter(({ share }) => share >= alike)
        .reduce((one, other) => (other.share > one.share ? other : one), { share: 0 }));
    if (!thing) things.push((thing = { text, first: text, texts: [], others: [], said: [], screens: [], ...more }));
    else if (!thing.texts.includes(text)) thing.others.push(text);
    if (!thing.texts.includes(text)) thing.texts.push(text);
    return thing;
  };
  for (const { text, undone, job, yours = false } of decisions) {
    const line = toOwner(text);
    if (undone || told[line]?.gone) continue;
    const from = run.jobs?.find(one => one.id === job),
      own = wishIn(line, wanted, from?.back || from?.status === 'aside' ? undefined : from?.asked),
      thing = add(line, TWICE, { job });
    thing.yours ||= yours || own.yours;
    thing.wish ??= own.wish;
  }
  for (const { name, why } of differences) {
    const reason = toOwner(why?.note ?? why),
      seen = shown.filter(key => key === name || key === `${screens[key].way}: ${name}`);
    // What a picture shows is so, whatever anybody says.
    if (told[reason]?.gone && !seen.length) continue;
    const thing = add(reason, ALIKE),
      own = wishIn(reason, wanted);
    thing.yours ||= own.yours;
    thing.wish ??= own.wish;
    thing.said.push(`${name}: ${reason}`);
    thing.screens = [...new Set([...thing.screens, ...seen])];
  }
  for (const one of ledger.reasons) {
    // A change that holds no longer stands in the ledger as done by now. One that stands there is there again.
    if (one.status !== 'changed' && told[one.note]?.gone) continue;
    const thing = add(one.note, ALIKE, { isCode: true });
    thing.said.push(ledgerNote(one));
    (thing.entries ??= []).push(one);
  }
  if (apart) return things;

  // Then what somebody found who read them all: which of them say the same.
  const byText = new Map(things.flatMap(one => one.texts.map(text => [text, one]))),
    lastOf = one => byText.get(chainOf(told, one.first).findLast(text => byText.has(text)));
  const join = (one, other) => {
    one.others.push(other.text, ...other.others);
    one.texts.push(...other.texts);
    one.said.push(...other.said);
    one.screens = [...new Set([...one.screens, ...other.screens])];
    one.entries = [...(one.entries ?? []), ...(other.entries ?? [])];
    // What a player notices as well is not for programmers alone.
    one.isCode &&= other.isCode;
    one.yours ||= other.yours;
    one.wish ??= other.wish;
  };
  for (const one of things) if (lastOf(one) !== one) join(lastOf(one), one);

  const kept = [];
  for (const one of things) {
    if (lastOf(one) !== one) continue;
    one.text = told[one.first]?.words ?? one.text;
    const wish = one.yours && !one.isCode ? one.wish : undefined,
      known = wish && kept.find(other => other.wish === wish && other.yours);
    if (known) join(known, one);
    else {
      if (wish) Object.assign(one, { text: withoutStop(wish), others: [one.text, ...one.others] });
      kept.push(one);
    }
  }
  return kept;
}

/** What nearly all of the screens differ by that differ on purpose, in a few words. Nothing when there is no such thing. */
export function mainReason(things, explained, chinese) {
  const [most] = things.toSorted((a, b) => b.screens.length - a.screens.length),
    enough = explained * 0.8,
    asked = new Set(things.filter(one => one.yours).flatMap(one => one.screens));
  if (!explained || !most) return undefined;
  if (asked.size >= enough) return chinese ? '是你要的改动' : 'as you asked';
  if (most.screens.length < enough) return undefined;
  const [first] = most.text.split(/[。；;]|\.(?: |$)/);
  return first.length > 80 ? `${first.slice(0, 80)}…` : first;
}

/**
 * What a comparison says of one screen of the album, each in both languages: `plain` for everybody, `notes` for
 * programmers. `read` gives the report of a comparison.
 */
export function saidOf({ run, folder }, key, read = file => JSON.parse(fs.readFileSync(file, 'utf8'))) {
  const screen = run.screens?.[key],
    { report } = screen?.elsewhere ?? screen ?? {};
  if (!report) return { plain: [], notes: [] };
  const { screens, view } = read(path.join(folder, report, 'review.json')),
    one = screens.list.find(other => screenKey(other) === key);
  return one
    ? { plain: plainNotes(one, view).map(both => both.map(toOwner)), notes: screenNotes(one) }
    : { plain: [], notes: [] };
}

/* For programmers and agents */

/** The name of something that the old code does. `run.tries` tells by it how a player comes upon that. */
export const nameOfThing = ({ file, id }) => `${file}:${id}`;

export function reportText({ run }, account, things, chinese) {
  const say = (en, zh) => (chinese ? zh : en),
    { ledger, unseen, unchecked, doubtful = [], walks, aside } = account,
    cell = text => String(text).replaceAll('|', '\\|').replace(/\s+/g, ' '),
    list = (title, lines) => (lines.length ? `\n## ${title}\n\n${lines.map(one => `- ${one}`).join('\n')}\n` : ''),
    textOf = one => (Array.isArray(one) ? one[chinese ? 1 : 0] : one),
    count = (jobs, test) => `${jobs.filter(test).length} / ${jobs.length}`,
    isDone = one => one.status === 'done',
    [open, answered] = [run.questions.filter(one => !one.answer), run.questions.filter(one => one.answer)];
  return `# ${say(`${run.title}: how the migration went`, `${run.title}：迁移结果`)}

| | |
| --- | --- |
| ${say('Parts of the game that are written', '写好的部分')} | ${count(run.jobs.filter(isPiece), isDone)} |
| ${say('Entries of the ledger that are settled', '台账里已有着落的条目')} | ${ledger.done + ledger.changed + ledger.dropped} / ${ledger.units + ledger.does} |
| ${say('Comparisons that agree', '新旧一致的对照')} | ${count(walks, isDone)} |
| ${say('Things of the original that were seen at work', '原作的功能点，实际运行过的')} | ${account.seen} / ${account.things} |
| ${say('Turns of the AI', 'AI 干活的次数')} | ${run.usage.turns} |
${list(
  say('Set aside: these need you', '先放下的，需要你来看'),
  aside.map(one => `**${one.id}** ${cell(one.why ?? '').slice(0, 600)}`)
)}${list(
  say('Questions for you', '要你决定的'),
  open.map(one => one.text)
)}${list(
  say('What you answered', '你回答过的'),
  answered.map(one => `${one.text} — ${one.answer}`)
)}${list(
  say('Different from the original on purpose', '有意和原作不同的'),
  things.filter(one => !one.isCode).map(({ text, said }) => [text, ...said.map(textOf)].join('\n  - '))
)}${list(
  say('Different in the code only', '只有代码里不同的'),
  things.filter(one => one.isCode).flatMap(({ said }) => said.map(one => one[chinese ? 1 : 0]))
)}${list(
  say('Not compared', '没有对照过的'),
  [...doubtful, ...unchecked].map(one => one[chinese ? 1 : 0])
)}${list(
  say('Written, but never seen at work in either game', '写好了，但两边都没有实际走到过'),
  unseen.map(one => {
    const words = run.tries?.[nameOfThing(one)];
    return `\`${nameOfThing(one)}\` ${cell(one.what).slice(0, 160)}${words ? ` — ${cell(words)}` : ''}`;
  })
)}${list(say('Cannot be reached, says the AI that looked', '找过的 AI 说走不到的'), run.unreachable)}`;
}

/* For the owner of the game */

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' },
  markupOf = value =>
    Array.isArray(value)
      ? value.map(markupOf).join('')
      : (value?.markup ?? String(value ?? '').replace(/[&<>"']/g, one => ESCAPES[one]));
/** Markup. Whatever is put into it is text, unless it is markup itself. */
export const html = (parts, ...values) => ({
  markup: parts.reduce((all, part, n) => all + markupOf(values[n - 1]) + part)
});
/** The address of a file beside the report. */
export const addressOf = name => name.split('/').map(encodeURIComponent).join('/');

/**
 * The pictures of a screen side by side, or the only one that there is, and what is said below them: a title for each,
 * and the name of the screen. Each opens in its full size, in a tab of its own: whoever closes that is back here.
 */
export const pairOf = (places, titles, name) =>
  html`<figure class="pair${places.length > 1 ? '' : ' alone'}">${places.map(
    (one, n) =>
      html`<a href="${addressOf(one)}" target="_blank" rel="noopener"><img loading="lazy" src="${addressOf(one)}" alt="${titles[n]}"></a>`
  )}<figcaption>${titles.map(one => html`<span>${one}</span>`)}<b>${name}</b></figcaption></figure>`;

export const sectionOf = (title, body, kind = '') =>
  html`<section class="${kind}"><h2>${title}</h2>${body}</section>\n`;
export const listOf = (title, lines) =>
  lines.length ? html`<h3>${title}</h3><ul class="plain">${lines.map(one => html`<li>${one}</li>`)}</ul>` : '';

/** A report as a page: its title, the sentence below it, and the sections. */
export function pageWith({ chinese, title, lead, main }) {
  const parts = {
    lang: chinese ? 'zh-CN' : 'en',
    title: markupOf(title),
    lead: markupOf(lead),
    main: markupOf(main)
  };
  return fs
    .readFileSync(pageOf('page/report.html'), 'utf8')
    .replace(/\{(lang|title|lead|main)\}/g, (_, name) => parts[name]);
}

export function reportPage({ run, folder }, account, things, { project, chinese }) {
  const say = (en, zh) => (chinese ? zh : en),
    of = pair => pair[chinese ? 1 : 0],
    { screens = {} } = run,
    { same, ...rest } = outcomeOf(run),
    all = same + rest.close + rest.explained + rest.wrong + rest.unseen,
    shown = things.filter(one => !one.isCode),
    code = things.filter(one => one.isCode).flatMap(({ said }) => said.map(of)),
    asks = run.questions.filter(one => !one.answer),
    wasPlayed = one => one.status === 'done' || one.plays > 0,
    ways = account.walks.filter(one => !one.view && !one.whole && !one.asked),
    walked = ways.filter(wasPlayed),
    windows = account.walks.filter(one => one.view && one.steps?.length && wasPlayed(one)),
    sizeOf = one => one.view.replace('x', '×'),
    isTall = one => Number(one.view.split('x')[1]) > Number.parseInt(one.view, 10),
    drew = [...new Set(account.walks.flatMap(one => (wasPlayed(one) && one.drew?.split(', ')) || []))],
    comma = list => list.join(say(', ', '、')),
    number = new Intl.NumberFormat(say('en', 'zh-CN'), { notation: 'compact', maximumSignificantDigits: 3 }),
    time = new Intl.DateTimeFormat(say('en', 'zh-CN'), {
      ...{ month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
    });

  const read = new Map(),
    /** What a comparison said of a screen. Its report may be gone, as after a run of an earlier version. */
    plainOf = key => {
      try {
        return saidOf({ run, folder }, key, file => {
          if (!read.has(file)) read.set(file, JSON.parse(fs.readFileSync(file, 'utf8')));
          return read.get(file);
        }).plain.map(of);
      } catch {
        return [];
      }
    };
  /** The old and the new picture of a screen, side by side: those that differ, when it does so only in another window. */
  const seenOf = key => screens[key].elsewhere ?? screens[key],
    kindOf = ({ status, elsewhere }) =>
      (!elsewhere &&
        { close: say(' (a small difference)', '（有很小的不同）'), explained: say(' (on purpose)', '（有意不同）') }[
          status
        ]) ||
      '',
    pair = key =>
      pairOf(
        [seenOf(key).old, seenOf(key).new],
        [say('Original', '原作'), say('New', '新作')],
        `${nameOfScreen(screens, key, chinese, run.ways ?? {})}${kindOf(screens[key])}`
      );
  const pairs = keys => (keys.length ? html`<div class="pairs">${keys.map(pair)}</div>` : ''),
    paired = Object.keys(screens).filter(key => seenOf(key).old && seenOf(key).new),
    ofThem = keys => paired.filter(key => keys.includes(key)),
    row = (name, words) => html`<dt>${name}</dt><dd>${words}</dd>`;

  const waiting =
    asks.length || account.aside.length
      ? sectionOf(
          say('For you to look at', '想请你看一眼'),
          html`<ol class="things">${asks.map(one => html`<li><p>${one.text}</p></li>`)}${account.aside.map(job => {
            const wrong = ofThem(
              Object.keys(screens).filter(
                key => isOnWayOf(job, screens[key]) && !isRight(screens[key]) && screens[key].status !== 'old'
              )
            );
            return html`<li><h3>${nameOfJob(job, chinese)}</h3><p>${whyAside(job, run, chinese)}</p>${
              job.reasons?.length ? html`<blockquote>${job.reasons[0]}</blockquote>` : ''
            }${pairs(wrong.slice(0, 3))}</li>`;
          })}</ol>`,
          'calls'
        )
      : '';

  const { ledger } = account,
    left = ledger.unfinished.filter(one => one.thing).length,
    works = [...(run.agents ?? []), ...(run.earlier ?? [])].filter(one => one.turns),
    { input = 0, cached = 0, output = 0, dollars, milliseconds } = run.usage,
    turned = works.map(one =>
      say(`${one.name} took ${one.turns} ${one.turns === 1 ? 'turn' : 'turns'}`, `${one.name} 干了 ${one.turns} 次活`)
    ),
    outdated = outdatedIn(run),
    /** What the new game does and nobody has seen. Its owner may find it by trying. */
    rare = account.unseen.length,
    absent = account.absent ?? 0,
    tries = [...new Set(account.unseen.map(one => run.tries?.[nameOfThing(one)]).filter(Boolean))],
    /** There were so many that nobody was asked about these. */
    untold = tries.length ? account.unseen.filter(one => !(nameOfThing(one) in run.tries)).length : 0;
  const stand = html`<section class="stand">${paired.length ? pair(paired[0]) : html`<div></div>`}<dl>${[
    all
      ? row(
          say('Screens', '画面'),
          say(
            `Both games played the same steps, and ${all} screens were compared: ${comma([`${same} agree`, ...exceptions(rest)[0]])}.`,
            `新旧两个游戏照同样的步骤各玩一遍，比了 ${all} 幅画面：${[`${same} 幅一致`, ...exceptions(rest)[1]].join('，')}。`
          )
        )
      : '',
    ways.length
      ? row(
          say('Ways', '走法'),
          say(
            `${walked.length === 1 ? 'One way through the game, a row of clicks from its start' : `${walked.length} ways through the game, each a row of clicks from its start`}${windows.map(one => `. In a window of ${sizeOf(one)}${one.turned ? ', opened on its side and turned while the game ran' : ''}, ${one.steps.length} of them ${one.steps.length === 1 ? 'was' : 'were'} taken again`).join('')}.${ways.length > walked.length ? ` ${ways.length - walked.length} more could not be played yet.` : ''}`,
            `走了 ${walked.length} 条走法，每一条都是从打开游戏开始的一串点击${windows.map(one => `；${one.turned ? `${isTall(one) ? '先横着打开、玩到一半再竖过来' : '先竖着打开、玩到一半再横过来'}（${sizeOf(one)}）` : `换成 ${sizeOf(one)} 的屏幕`}，又走了其中 ${one.steps.length} 条`).join('')}。${ways.length > walked.length ? `还有 ${ways.length - walked.length} 条没能走。` : ''}`
          )
        )
      : '',
    drew.length
      ? row(
          say('Drawing', '画法'),
          drew.length > 1
            ? say(
                'New browsers draw with WebGPU, mini games and many phones with WebGL 2. Both were compared, WebGL 2 on the screen of the phone.',
                '新的浏览器用 WebGPU 画，小游戏和不少手机用 WebGL 2 画。两种都比过，WebGL 2 是在手机屏幕上比的。'
              )
            : say(
                `All of it was drawn with ${drew[0]}. How it looks with ${drew[0] === 'WebGPU' ? 'WebGL 2, as in mini games and on many phones' : 'WebGPU, as in new browsers'}, was not compared.`,
                `这些画面都是用 ${drew[0]} 画的。${drew[0] === 'WebGPU' ? '小游戏和不少手机用 WebGL 2 画' : '新的浏览器用 WebGPU 画'}，那一种没有比过。`
              )
        )
      : '',
    account.things
      ? row(
          say('Features', '功能'),
          say(
            `The old code does ${account.things} things. ${left ? `${left} of them ${left === 1 ? 'is' : 'are'} not settled yet` : 'All of them have their place in the new one'}, and ${rare || absent ? `${account.seen} ${account.seen === 1 ? 'was' : 'were'} seen at work` : 'all were seen at work'}${absent ? `. ${absent} more ${absent === 1 ? 'was' : 'were'} not brought over` : ''}${rare ? `. ${rare} more never came up: try ${rare === 1 ? 'it' : 'them'} yourself before you publish (${tries.length ? `what a player can notice is listed below${untold ? `, and ${untold} more ${untold === 1 ? 'stands' : 'stand'} in report.md alone` : ''}` : 'listed at the end, for programmers'})` : ''}.`,
            `照代码数，原作一共会做 ${account.things} 件事，${left ? `还有 ${left} 件没有着落` : '新作里都有了着落'}。试玩时${rare || absent ? `见到了其中 ${account.seen} 件` : '每一件都见到了'}${absent ? `，有 ${absent} 件没有搬过来` : ''}${rare ? `，另外 ${rare} 件没碰到，上线前最好自己试一试（${tries.length ? `玩家看得出来的列在下面「自己试一试」里${untold ? `，还有 ${untold} 件只写在 report.md 里` : ''}` : '列在最下面「给懂代码的人」里'}）` : ''}。`
          )
        )
      : '',
    outdated
      ? row(say('Since then', '后来'), [
          say(
            `You have changed the game yourself. The pictures and the numbers of the screens are those of ${time.format(new Date(outdated.last))}, when all of it was compared last.`,
            `你自己又改过游戏。这里的图和画面数，还是 ${time.format(new Date(outdated.last))} 全部对照时的样子。`
          ),
          outdated.version
            ? html`${say(' See what has changed since:', '想看改过以后变了什么：')}<pre><code>${calledAs()} guard --project ${quotedPlace(project)} --from ${outdated.version.slice(0, 7)}</code></pre>`
            : ''
        ])
      : '',
    run.began
      ? row(
          say('Time', '时间'),
          say(
            `Begun ${time.format(new Date(run.began))}, done ${time.format(new Date(run.firstDone ?? Date.now()))}.${run.changedAt ? ` It was changed after that, the last time ${time.format(new Date(run.changedAt))}.` : ''}`,
            `${time.format(new Date(run.began))} 开始，${time.format(new Date(run.firstDone ?? Date.now()))} 做完。${run.changedAt ? `后来又改过，最近一次是 ${time.format(new Date(run.changedAt))}。` : ''}`
          )
        )
      : '',
    works.length
      ? row('AI', [
          turned.join(say(', ', '，')),
          milliseconds
            ? say(
                `, as much as one that writes for ${roughly(milliseconds / 1000, false)} without a break`,
                `，加起来相当于让一个 AI 连续写了 ${roughly(milliseconds / 1000, true)}`
              )
            : '',
          say('.', '。'),
          dollars
            ? say(
                ` A subscription pays for that with its allowance, and costs nothing more. Whoever pays by use: by the price list of the API, the part of Claude Code is about $${Math.ceil(dollars)}.`,
                `包月的账号只占额度，不另外收钱；按量付费的话，照 API 的价目，Claude Code 那部分约合 ${Math.ceil(dollars)} 美元。`
              )
            : ''
        ])
      : ''
  ]}</dl></section>\n`;

  /** One thing that is otherwise on purpose, the reasons that read alike, and the screens that show it. */
  const thingOf = ({ text, others, screens: keys, yours, job: from }) => {
    const seen = ofThem(keys),
      job = !seen.length && run.jobs.find(one => one.id === from && isPiece(one) && one.kind !== 'common'),
      // What nobody can point at has to do with the interface that this part of the game draws.
      near = ofThem(job?.screens ?? []).slice(0, 1);
    return html`<li><p>${yours ? say('As you asked: ', '你要的：') : ''}${text}</p>${near.length ? html`<p>${say('It has to do with this screen:', '和这一幅画面有关：')}</p>${pairs(near)}` : ''}${
      others.length
        ? html`<details><summary>${
            yours
              ? say('What was changed for it', '具体改了什么')
              : say(`${others.length} more reasons that read alike`, `另有 ${others.length} 条说法相近的理由`)
          }</summary><ul class="plain">${others.map(one => html`<li>${one}</li>`)}</ul></details>`
        : ''
    }${pairs(seen.slice(0, 3))}${
      seen.length > 3
        ? html`<details><summary>${say(`All ${seen.length} screens that show it`, `看得到这一处的画面共 ${seen.length} 幅，都列出来`)}</summary>${pairs(seen.slice(3))}</details>`
        : ''
    }</li>`;
  };
  /** The screens that nearly agree, by what is otherwise on them. */
  const small = paired.filter(key => screens[key].status === 'close' && !screens[key].elsewhere),
    bySaying = Map.groupBy(
      small,
      key => plainOf(key).join(say('; ', '；')) || say('A few points look a little otherwise', '有几个点颜色稍有不同')
    );
  const smallOnes = small.length
    ? html`<h3 id="small">${say(`Small differences: ${small.length} ${small.length === 1 ? 'screen' : 'screens'}`, `很小的不同：${small.length} 幅`)}</h3><p>${say(
        'Hardly anybody notices them while playing. Have a look all the same.',
        '玩的时候几乎看不出来，扫一眼就行。'
      )}</p><ol class="things">${[...bySaying].map(
        ([words, keys]) =>
          html`<li><p>${words}${keys.length > 1 ? say(` (${keys.length} screens)`, `（${keys.length} 幅）`) : ''}</p>${pairs(keys.slice(0, 3))}${
            keys.length > 3
              ? html`<details><summary>${say(`The other ${keys.length - 3}`, `另外 ${keys.length - 3} 幅`)}</summary>${pairs(keys.slice(3))}</details>`
              : ''
          }</li>`
      )}</ol>`
    : '';
  const different = sectionOf(say('Different from the original', '和原作不同的地方'), [
    // What its owner asked for is known. What was decided for them comes first.
    shown.length
      ? html`<ol class="things">${shown.toSorted((one, other) => Boolean(one.yours) - Boolean(other.yours)).map(thingOf)}</ol>`
      : '',
    rest.wrong
      ? html`<p>${say(
          `${rest.wrong} ${rest.wrong === 1 ? 'screen does' : 'screens do'} not look like the original yet. See “For you to look at”.`,
          `还有 ${rest.wrong} 幅画面没有改好，和原作不一样，见上面的「想请你看一眼」。`
        )}</p>`
      : shown.length
        ? ''
        : html`<p>${
            rest.close
              ? say('Nothing large.', '没有大的不同。')
              : same
                ? say('Nothing. Whatever was compared is like the original.', '没有。对照过的地方都和原作一致。')
                : of(broughtOver(rest))
          }</p>`,
    smallOnes
  ]);

  /** What another agent had found and nobody has seen mended since. */
  const doubtful = [
    [
      run.jobs.filter(one => one.doubts?.length && one.confirms),
      say(
        'Another AI found these when it compared the code with the original. When it was looked at once more, they were still not right:',
        '另一个 AI 拿原代码核对时挑出了下面这些，后来回头再看，还没有改好：'
      )
    ],
    [
      run.jobs.filter(one => one.doubts?.length && !one.confirms),
      say(
        'Another AI found these when it compared the code with the original. They were worked on after that, but nobody looked whether they are right now:',
        '另一个 AI 拿原代码核对时挑出了下面这些。后来改过，但没有人再确认改没改好：'
      )
    ]
  ].filter(([jobs]) => jobs.length);
  const doubts = doubtful.length
    ? sectionOf(
        say('Try these yourself before you publish', '上线前，请自己试一试这几处'),
        doubtful.map(([jobs, words]) => {
          const lines = jobs.flatMap(one => one.doubts.map(toOwner)),
            items = list => html`<ul class="plain">${list.map(one => html`<li>${one}</li>`)}</ul>`;
          return html`<p>${words}</p>${items(lines.slice(0, FEW))}${
            lines.length > FEW
              ? html`<details><summary>${say(`${lines.length - FEW} more`, `还有 ${lines.length - FEW} 处`)}</summary>${items(lines.slice(FEW))}</details>`
              : ''
          }`;
        }),
        'calls'
      )
    : '';

  const /** Long words fold up to their beginning. */
    whole = words =>
      words.length > LONG ? html`<details><summary>${words.slice(0, 60)}……</summary>${words}</details>` : words,
    asked = run.jobs.filter(one => one.asked),
    /** A click took back what was decided. Its words are for the agent that did it. */
    wishOf = text => withoutStop(text.replace(/^这一处不要自己改，/, '').replace(/^Not so\. Do here as/, 'As')),
    states = one =>
      one.status === 'aside'
        ? say('could not be done', '没能改成')
        : one.met
          ? say('done', '改好了')
          : one.status === 'done'
            ? say('needed no change', '看过，不用改')
            : say('not begun', '还没做'),
    told = [
      ...run.notes
        .filter(({ text }) => !asked.some(one => one.asked === text))
        .map(one => html`<li>${whole(wishOf(one.text))}</li>`),
      ...asked
        .filter(one => !one.question)
        .map(
          one =>
            html`<li>${whole(wishOf(one.asked))}${say(' — ', '——')}${states(one)}${one.answer && one.status === 'done' ? html`<p>${one.answer}</p>` : ''}</li>`
        )
    ],
    said = told.length ? sectionOf(say('What you asked for', '你说过的'), html`<ul class="plain">${told}</ul>`) : '',
    toTry = tries.length
      ? sectionOf(
          say('Try these yourself', '自己试一试'),
          html`<p>${say(
            'All of this is written, but none of it came up while both games were played, so nobody has compared it:',
            '这些都写好了，但两边同玩时一次也没碰到，没有对照过。上线前照着点一遍：'
          )}</p><ul class="plain">${tries.map(one => html`<li>${one}</li>`)}</ul>${
            untold
              ? html`<p>${say(
                  `That is not all: ${untold} more ${untold === 1 ? 'stands' : 'stand'} in report.md, beside this report, by the names in the code.`,
                  `这还不是全部：另外 ${untold} 件没来得及说明怎么试，写在这份报告旁边的 report.md 里，用的是代码里的名字。`
                )}</p>`
              : ''
          }`
        )
      : '';

  const next = sectionOf(
    say('How to go on', '接下来'),
    html`<ol class="steps"><li>${say(
      'Go on with the game in Egret Wing, which runs in the browser. Start it with this command:',
      '在 Egret Wing 里接着做这款游戏。它在浏览器里用，先运行这条命令：'
    )}<pre><code>${startsWing()}</code></pre>${say(`There, ${opensInWing(false)}. `, `在打开的网页里，${opensInWing(true)}。`)}${say('The new project is here:', '新工程在这里：')}<pre><code>${project}</code></pre></li><li>${say(
      'Have the AI change something more, or answer what it asked:',
      '还想让 AI 改什么，或者回答它的问题：'
    )}<pre><code>${calledAs()} auto --run ${quotedPlace(folder)} --note ${quoted(say('What you want', '想改什么，写在这里'))}</code></pre></li><li>${say(
      'After you changed something yourself, see what a player would notice. Both versions are played with the same steps:',
      '自己改过以后，看看玩家会注意到什么。它把改动前后的游戏照同样的步骤各玩一遍：'
    )}<pre><code>${calledAs()} guard --project ${quotedPlace(project)}</code></pre></li><li>${say(
      'See the workbench once more, with every screen of both games:',
      '想再打开工作台，翻看新旧两边的每一幅画面：'
    )}<pre><code>${calledAs()} auto --run ${quotedPlace(folder)} --show</code></pre></li></ol><p>${say(
      'All of this is also in README.md of the new project.',
      '这些话在新工程的 README.md 里也有。'
    )}</p><p>${say(
      'This report, all pictures and the progress of the work lie in the folder below, which can be some hundreds of MB. Delete it once you want no more changes from the AI and need the report no longer. The game does without it.',
      '这份报告、全部截图和工作进度都在下面这个文件夹里，可能有几百 MB。不再让 AI 改、也不用再看报告时，就可以删掉它，不影响游戏。'
    )}</p><pre><code>${folder}</code></pre>`
  );

  const { web } = run,
    online = sectionOf(
      say('Put it on your web site', '放到网上'),
      html`${
        web
          ? html`<p id="web">${say(
              `This folder holds the game as players need it, with all that was changed so far, in ${web.files} files of ${megabytes(web.bytes)} MB:`,
              `这个文件夹里就是能放到网上的游戏，到现在为止的改动都在里面，一共 ${web.files} 个文件，${megabytes(web.bytes)} MB：`
            )}</p><pre><code>${web.folder}</code></pre>${web.overwritten ? html`<p>${of(overwrittenWords(web.overwritten))}</p>` : ''}<ul class="plain">${ONLINE.map(one => html`<li>${of(one)}</li>`)}</ul><p>${say('After a change, make it anew:', '以后改了游戏，重新做一份：')}</p>`
          : html`<p id="web">${say('This makes a folder for your web site:', '运行下面的命令，会做出一个能放到网上的文件夹：')}</p>`
      }<pre><code>${calledAs()} web --project ${quotedPlace(project)}</code></pre><p>${say(
        'Mini games for WeChat and Douyin and apps for phones and computers come from Egret Wing, under 发布与测试 (publish and test).',
        '要做成微信、抖音小游戏，或者手机和电脑上的安装包，就在 Egret Wing 的「发布与测试」里导出。'
      )}</p>`
    );

  const details = [
    ...(output
      ? [
          html`<p>${say(
            `The AI read ${number.format(input)} tokens, ${number.format(cached)} more from the cache, and wrote ${number.format(output)}.`,
            `AI 一共新读了 ${number.format(input)} token，重复读 ${number.format(cached)}，写出 ${number.format(output)}。`
          )}</p>`
        ]
      : []),
    listOf(say('Not compared', '没有对照过的'), account.unchecked.map(of)),
    listOf(say('Different in the code only', '只有代码里不同的'), code),
    listOf(say('Written, but never seen at work', '写好了，但试玩时没有走到过'), [
      ...account.unseen.slice(0, MOST).map(one => `${one.file}:${one.id} ${String(one.what).slice(0, 160)}`),
      ...(account.unseen.length > MOST
        ? [
            say(
              `… and ${account.unseen.length - MOST} more, in report.md`,
              `……还有 ${account.unseen.length - MOST} 条，在 report.md 里`
            )
          ]
        : [])
    ]),
    listOf(say('Nobody can get there while playing', '玩的时候走不到的'), run.unreachable)
  ].filter(Boolean);
  const album =
    paired.length > 1
      ? html`<details><summary>${say(`All ${paired.length} screens, one by one`, `逐幅看全部 ${paired.length} 幅画面`)}</summary>${pairs(paired)}</details>\n`
      : '';
  const programmers = html`<section class="code"><details><summary>${say('For programmers', '给懂代码的人')}</summary>${details}<p>${say(
    'Every detail is in report.md beside this page. Which new file does the work of which old one is in docs/map.md of the new project.',
    '每一条细节都在这个网页旁边的 report.md 里。旧文件做的事现在在哪个新文件里，看新工程的 docs/map.md。'
  )}</p></details></section>`;

  const lead =
    account.aside.length || rest.blind
      ? of(broughtOver(rest))
      : say(
          `This is a game of Egret ${run.engine} now, and you can go on with it.`,
          `已经是白鹭 ${run.engine} 的游戏了，可以接着往下做。`
        );
  return pageWith({
    ...{ chinese, title: run.title, lead },
    main: [waiting, doubts, stand, album, different, said, toTry, online, next, programmers]
  });
}
