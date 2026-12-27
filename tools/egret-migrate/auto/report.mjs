// SPDX-License-Identifier: Apache-2.0
/**
 * What is told at the end of a run. `report.html` is for the owner of the game: how the new game stands, what is
 * otherwise than in the old one, and how to go on. It opens by itself and runs no script. `report.md` beside it holds
 * every detail, for programmers and agents.
 */
import fs from 'node:fs';
import { ledgerNote } from '../rewrite/review-report.mjs';
import { calledAs, megabytes, ONLINE, overwrittenWords, pageOf, quoted, quotedPlace, startsWing } from './say.mjs';
import {
  broughtOver,
  exceptions,
  isOnWayOf,
  isPiece,
  isRight,
  nameOfJob,
  nameOfScreen,
  outcomeOf,
  whyAside,
  withoutStop
} from './words.mjs';

const /** How much two texts about the same thing have in common: two that a player reads, and any others. */
  TWICE = 0.75,
  ALIKE = 0.7,
  /** What `guard --keep` writes before every reason. Two reasons have nothing in common by that. */
  KEPT = /按主人的意思改的：|Changed by the owner of the game: /g,
  /** So many of a kind are named one by one. */
  MOST = 60;

/** The words of a text, with each pair of letters for the Chinese ones. What two texts have in common shows there. */
function wordsIn(text) {
  const words = text.toLowerCase().match(/[\u4e00-\u9fff]+|[^\s\p{P}\p{S}\u4e00-\u9fff]+/gu) ?? [];
  return new Set(
    words.flatMap(word =>
      /[\u4e00-\u9fff]/.test(word)
        ? Array.from({ length: word.length - 1 }, (_, n) => word.slice(n, n + 2))
        : word.length > 3
          ? [word]
          : []
    )
  );
}
const shared = (one, other) =>
  [...one].filter(word => other.has(word)).length / Math.max(1, Math.min(one.size, other.size));

/**
 * What is otherwise than in the original, each thing once. The agents tell of it for every screen and every old file in
 * which it shows, so a text joins the one that it has most in common with. `said` keeps all of them, and `screens` names
 * those that differ by it. Nobody but a programmer notices what `isCode`.
 */
export function gather({ screens = {}, decisions = [] }, { ledger, differences }) {
  const things = [],
    shown = Object.keys(screens).filter(key => screens[key].status === 'explained');
  const add = (text, alike, more) => {
    const words = wordsIn(text.replace(KEPT, '')),
      best = things
        .map(thing => ({ thing, share: Math.max(...thing.words.map(one => shared(one, words))) }))
        .reduce((one, other) => (other.share > one.share ? other : one), { share: 0 });
    let { thing } = best;
    if (!(best.share >= alike)) things.push((thing = { text, others: [], words: [], said: [], screens: [], ...more }));
    else if (text !== thing.text && !thing.others.includes(text)) thing.others.push(text);
    thing.words.push(words);
    return thing;
  };
  for (const { text, undone } of decisions) if (!undone) add(text, TWICE);
  for (const { name, why } of differences) {
    const thing = add(String(why?.note ?? why), ALIKE);
    thing.said.push(`${name}: ${why?.note ?? why}`);
    thing.screens = [
      ...new Set([...thing.screens, ...shown.filter(key => key === name || key === `${screens[key].way}: ${name}`)])
    ];
  }
  for (const one of ledger.reasons) add(one.note, ALIKE, { isCode: true }).said.push(ledgerNote(one));
  return things;
}

/** What nearly all of the screens differ by that differ on purpose, in a few words. Nothing when there is no such thing. */
export function mainReason(things, explained) {
  const [most] = things.toSorted((a, b) => b.screens.length - a.screens.length);
  if (!explained || !most || most.screens.length < explained * 0.8) return undefined;
  const [first] = most.text.split(/[。；;]|\.(?: |$)/);
  return first.length > 80 ? `${first.slice(0, 80)}…` : first;
}

/* For programmers and agents */

export function reportText({ run }, account, things, chinese) {
  const say = (en, zh) => (chinese ? zh : en),
    { ledger, unseen, unchecked, walks, aside } = account,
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
| ${say('Turns of agents', 'Agent 轮数')} | ${run.usage.turns} |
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
  unchecked.map(one => one[chinese ? 1 : 0])
)}${list(
  say('Written, but never seen at work in either game', '写好了，但两边都没有实际走到过'),
  unseen.map(one => `\`${one.file}:${one.id}\` ${cell(one.what).slice(0, 160)}`)
)}${list(say('Cannot be reached, says the agent that looked', '找过的 Agent 说走不到的'), run.unreachable)}`;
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
 * and the name of the screen. Each opens in its full size.
 */
export const pairOf = (places, titles, name) =>
  html`<figure class="pair${places.length > 1 ? '' : ' alone'}">${places.map(
    (one, n) => html`<a href="${addressOf(one)}"><img loading="lazy" src="${addressOf(one)}" alt="${titles[n]}"></a>`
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
    comma = list => list.join(say(', ', '、')),
    number = new Intl.NumberFormat(say('en', 'zh-CN'), { notation: 'compact', maximumSignificantDigits: 3 }),
    time = new Intl.DateTimeFormat(say('en', 'zh-CN'), {
      ...{ month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
    });

  /** The old and the new picture of a screen, side by side: those that differ, when it does so only in another window. */
  const seenOf = key => screens[key].elsewhere ?? screens[key],
    pair = key =>
      pairOf(
        [seenOf(key).old, seenOf(key).new],
        [say('Original', '原作'), say('New', '新作')],
        nameOfScreen(screens, key, chinese)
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
    works = run.agents?.filter(one => one.turns) ?? [],
    { input = 0, cached = 0, output = 0, dollars } = run.usage,
    turned = works.map(one =>
      say(`${one.name} took ${one.turns} ${one.turns === 1 ? 'turn' : 'turns'}`, `${one.name} 干了 ${one.turns} 次活`)
    );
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
            `${walked.length === 1 ? 'One way through the game, a row of clicks from its start' : `${walked.length} ways through the game, each a row of clicks from its start`}${windows.map(one => `. In a window of ${sizeOf(one)}, ${one.steps.length} of them ${one.steps.length === 1 ? 'was' : 'were'} taken again`).join('')}.${ways.length > walked.length ? ` ${ways.length - walked.length} more could not be played yet.` : ''}`,
            `走了 ${walked.length} 条走法，每一条都是从打开游戏开始的一串点击${windows.map(one => `；换成 ${sizeOf(one)} 的屏幕，又走了其中 ${one.steps.length} 条`).join('')}。${ways.length > walked.length ? `还有 ${ways.length - walked.length} 条没能走。` : ''}`
          )
        )
      : '',
    account.things
      ? row(
          say('Features', '功能'),
          say(
            `The old code does ${account.things} things. ${left ? `${left} entries are not settled yet` : 'All of them have their place in the new one'}, and ${account.seen === account.things ? 'all' : account.seen} were seen at work.`,
            `原作的代码里数出 ${account.things} 个功能点，${left ? `还有 ${left} 条没有着落` : '新作里都有了着落'}；试玩时${account.seen === account.things ? '都见过它们运行' : `见过其中 ${account.seen} 个运行`}。`
          )
        )
      : '',
    run.began
      ? row(
          say('Time', '时间'),
          say(
            `Begun ${time.format(new Date(run.began))}, done ${time.format(new Date())}.`,
            `${time.format(new Date(run.began))} 开始，${time.format(new Date())} 做完。`
          )
        )
      : '',
    works.length
      ? row('AI', [
          say(`${comma(turned)}.`, `${turned.join('，')}。`),
          output
            ? say(
                ` Together they read ${number.format(input)} tokens, ${number.format(cached)} more from the cache, and wrote ${number.format(output)}.`,
                `一共新读了 ${number.format(input)} token，重复读 ${number.format(cached)}，写出 ${number.format(output)}。`
              )
            : '',
          dollars
            ? say(
                ` By the price list of the API, the part of Claude Code is about $${Math.ceil(dollars)}. With a subscription it counts against its allowance, and costs nothing more.`,
                `照 API 的价目，Claude Code 那部分约合 ${Math.ceil(dollars)} 美元；用包月账号的话只占额度，不另外收钱。`
              )
            : ''
        ])
      : ''
  ]}</dl></section>\n`;

  /** One thing that is otherwise on purpose, the reasons that read alike, and the screens that show it. */
  const thingOf = ({ text, others, screens: keys }) => {
    const seen = ofThem(keys);
    return html`<li><p>${text}</p>${
      others.length
        ? html`<details><summary>${say(`${others.length} more reasons that read alike`, `另有 ${others.length} 条说法相近的理由`)}</summary><ul class="plain">${others.map(one => html`<li>${one}</li>`)}</ul></details>`
        : ''
    }${pairs(seen.slice(0, 3))}${
      seen.length > 3
        ? html`<details><summary>${say(`All ${seen.length} screens that show it`, `看得到这一处的画面共 ${seen.length} 幅，都列出来`)}</summary>${pairs(seen.slice(3))}</details>`
        : ''
    }</li>`;
  };
  const different = sectionOf(say('Different from the original', '和原作不同的地方'), [
    shown.length ? html`<ol class="things">${shown.map(thingOf)}</ol>` : '',
    rest.wrong
      ? html`<p>${say(
          `${rest.wrong} ${rest.wrong === 1 ? 'screen does' : 'screens do'} not look like the original yet. See “For you to look at”.`,
          `还有 ${rest.wrong} 幅画面没有改好，和原作不一样，见上面的「想请你看一眼」。`
        )}</p>`
      : shown.length
        ? ''
        : html`<p>${
            rest.close
              ? say(
                  'Nothing large. The small differences are among the pictures above, one by one.',
                  '没有大的不同。很小的不同可以在上面逐幅对照的画面里看到。'
                )
              : same
                ? say('Nothing. Whatever was compared is like the original.', '没有。对照过的地方都和原作一致。')
                : of(broughtOver(rest))
          }</p>`
  ]);

  const asked = run.jobs.filter(one => one.asked && !one.back),
    states = one =>
      one.status === 'aside'
        ? say('could not be done', '没能改成')
        : one.met
          ? say('done', '改好了')
          : one.status === 'done'
            ? say('needed no change', '看过，不用改')
            : say('not begun', '还没做'),
    told = [
      ...run.notes.filter(({ text }) => !asked.some(one => one.asked === text)).map(one => one.text),
      ...asked.filter(one => !one.question).map(one => `${withoutStop(one.asked)}${say(' — ', '——')}${states(one)}`)
    ],
    said = told.length
      ? sectionOf(
          say('What you asked for', '你说过的'),
          html`<ul class="plain">${told.map(one => html`<li>${one}</li>`)}</ul>`
        )
      : '';

  const next = sectionOf(
    say('How to go on', '接下来'),
    html`<ol class="steps"><li>${say(
      'Go on with the game in Egret Wing. Open the folder of the new project there:',
      '在 Egret Wing 里接着做这款游戏。运行下面的命令，在「打开电脑上已有的游戏文件夹」里选新工程：'
    )} <code>${project}</code><pre><code>${startsWing()}</code></pre></li><li>${say(
      'Have the AI change something more, or answer what it asked:',
      '还想让 AI 改什么，或者回答它的问题：'
    )}<pre><code>${calledAs()} auto --run ${quotedPlace(folder)} --note ${quoted(say('What you want', '想改什么，写在这里'))}</code></pre></li><li>${say(
      'After you changed something yourself, see what a player would notice. Both versions are played with the same steps:',
      '自己改过以后，看看玩家会注意到什么。它把改动前后的游戏照同样的步骤各玩一遍：'
    )}<pre><code>${calledAs()} guard --project ${quotedPlace(project)}</code></pre></li></ol><p>${say(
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
              `This folder holds the game as players need it, in ${web.files} files of ${megabytes(web.bytes)} MB:`,
              `这个文件夹里就是能放到网上的游戏，一共 ${web.files} 个文件，${megabytes(web.bytes)} MB：`
            )}</p><pre><code>${web.folder}</code></pre>${web.overwritten ? html`<p>${of(overwrittenWords(web.overwritten))}</p>` : ''}<ul class="plain">${ONLINE.map(one => html`<li>${of(one)}</li>`)}</ul><p>${say('After a change, make it anew:', '以后改了游戏，重新做一份：')}</p>`
          : html`<p id="web">${say('This makes a folder for your web site:', '运行下面的命令，会做出一个能放到网上的文件夹：')}</p>`
      }<pre><code>${calledAs()} web --project ${quotedPlace(project)}</code></pre><p>${say(
        'Mini games for WeChat and Douyin and apps for phones and computers come from Egret Wing, under 发布与测试 (publish and test).',
        '要做成微信、抖音小游戏，或者手机和电脑上的安装包，就在 Egret Wing 的「发布与测试」里导出。'
      )}</p>`
    );

  const details = [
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
    main: [waiting, stand, album, different, said, online, next, programmers]
  });
}
