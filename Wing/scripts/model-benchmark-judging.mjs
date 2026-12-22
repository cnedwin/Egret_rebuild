// SPDX-License-Identifier: Apache-2.0
/**
 * The judging side of `model-benchmark.mjs`: the order of a blind sheet, its page, the ballots that come back, and the
 * report that joins them with the numbers of the runs.
 */
import { createHash } from 'node:crypto';

/** What a judge rates from 0 to 10, with the words of the sheet for it. */
export const CRITERIA = [
  ['likeness', '像不像', '是不是要求里的东西，该有的都有'],
  ['shape', '造型', '轮廓、比例和姿态'],
  ['detail', '细节', '近看有没有内容，疏密是否得当'],
  ['material', '材质', '颜色和质感，各种材料分不分得清'],
  ['overall', '整体', '放进成品游戏够不够好']
];

/** What a run that made no model is given, or an arm would gain by failing. */
const NOTHING = Object.fromEntries(CRITERIA.map(([id]) => [id, 0]));

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const meanOf = (rows, criterion) => mean(rows.map(row => row[criterion]));

/** The runs of one brief in an order that only the seed tells. */
export function shuffled(runs, seed) {
  const place = ({ brief, arm, run }) =>
    createHash('sha256')
      .update(JSON.stringify([seed, brief, arm, run]))
      .digest('hex');
  return [...runs].sort((a, b) => (place(a) < place(b) ? -1 : 1));
}

/** Keep a timed-out attempt in the denominator. A file left mid-write is evidence, never a model to rate. */
const timedOutRecord = () => ({ ok: false, error: 'Timed out before completion' });
export function completedRun(row) {
  if (!row.timedOut) return row;
  // Older runs could have both timedOut and ok. Retain the cost, never geometry from the partial file.
  const { brief, arm, run, engine, worked, seconds, looks } = row;
  return { brief, arm, run, engine, worked, seconds, looks, timedOut: true, ...timedOutRecord() };
}
export async function measureCompletedRun(session, measure) {
  if (session.timedOut) return { record: timedOutRecord() };
  return measure();
}

/** A ballot to fill in: the request, and each picture by its number. A rating left at null does not count as given. */
export function blankBallot(ballot, request, pictures) {
  const rating = { ...Object.fromEntries(CRITERIA.map(([id]) => [id, null])), note: '' };
  return {
    version: 1,
    ballot,
    request,
    ratings: Object.fromEntries(Array.from({ length: pictures }, (_, i) => [i + 1, rating]))
  };
}

/**
 * The ratings in a filled ballot, each with the arm and run it was given to, as `key` tells. A run that made no model
 * had no picture to judge: it gets 0 on every ballot of its brief.
 */
export function readBallot(filled, key) {
  const sheet = Object.values(key.sheets).find(({ ballot }) => ballot === filled?.ballot);
  if (!sheet) throw new Error('it belongs to no sheet of this folder');
  const given = sheet.shown.map((who, i) => {
    const rating = filled.ratings?.[i + 1];
    for (const [id] of CRITERIA)
      if (!(typeof rating?.[id] === 'number' && rating[id] >= 0 && rating[id] <= 10))
        throw new Error(`picture ${i + 1} has no ${id} from 0 to 10`);
    return { ...rating, ...who };
  });
  return [...given, ...sheet.failed.map(who => ({ ...who, ...NOTHING }))];
}

/** The chance of a split at least as uneven as this one if either side were as likely to win: two-sided, exact. */
export function signTest(wins, losses) {
  const games = wins + losses;
  let ways = 1;
  let tail = 0;
  for (let k = 0; k <= Math.min(wins, losses); k++) {
    tail += ways;
    ways = (ways * (games - k)) / (k + 1);
  }
  return Math.min(1, (2 * tail) / 2 ** games);
}

/**
 * What the ballots say: each run with its ratings averaged over its judges, each arm over its briefs, and each two arms
 * brief by brief. Runs of one brief are no independent cases, so a brief counts once, by the mean of its runs. A brief
 * no run made a model of has no sheet, and so no ballot: its runs have 0 as soon as anything was judged.
 */
export function judge(records, ratings) {
  const runs = records.map(completedRun);
  const drawn = new Set(runs.filter(({ ok }) => ok).map(({ brief }) => brief));
  const judged = runs.map(run => {
    const given = ratings
      .filter(({ brief, arm, run: at }) => brief === run.brief && arm === run.arm && at === run.run)
      .map(rating => (run.ok ? rating : NOTHING));
    const rated = given.length || !ratings.length || drawn.has(run.brief) ? given : [NOTHING];
    return {
      ...run,
      judges: given.length,
      notes: given.map(({ note }) => String(note ?? '').trim()).filter(Boolean),
      ...(rated.length ? Object.fromEntries(CRITERIA.map(([id]) => [id, meanOf(rated, id)])) : {})
    };
  });
  const arms = [...new Set(runs.map(({ arm }) => arm))].sort().map(arm => {
    const own = judged.filter(run => run.arm === arm);
    const briefs = Object.groupBy(
      own.filter(({ overall }) => overall !== undefined),
      ({ brief }) => brief
    );
    const each = Object.values(briefs);
    // How far runs of the same brief lie apart: differences between briefs are not the arm's.
    const freedom = each.reduce((sum, rows) => sum + rows.length - 1, 0);
    const squares = each.flatMap(rows => rows.map(({ overall }) => (overall - meanOf(rows, 'overall')) ** 2));
    return {
      arm,
      runs: own,
      briefs: Object.fromEntries(Object.entries(briefs).map(([id, rows]) => [id, meanOf(rows, 'overall')])),
      mean: each.length
        ? Object.fromEntries(CRITERIA.map(([id]) => [id, mean(each.map(rows => meanOf(rows, id)))]))
        : null,
      spread: freedom ? Math.sqrt(squares.reduce((sum, value) => sum + value, 0) / freedom) : null
    };
  });
  const pairs = arms.flatMap((a, i) =>
    arms.slice(i + 1).flatMap(b => {
      const both = Object.keys(a.briefs).filter(id => id in b.briefs);
      if (!both.length) return [];
      const gaps = both.map(id => Math.round((a.briefs[id] - b.briefs[id]) * 1e6) / 1e6);
      const wins = gaps.filter(gap => gap > 0).length;
      const losses = gaps.filter(gap => gap < 0).length;
      return [{ a: a.arm, b: b.arm, briefs: both.length, wins, losses, gap: mean(gaps), p: signTest(wins, losses) }];
    })
  );
  return { runs: judged, arms, pairs };
}

const table = (head, rows) =>
  [head, head.map(() => '---'), ...rows]
    .map(cells => `| ${cells.map(cell => String(cell).replace(/[|\s]+/g, ' ')).join(' | ')} |`)
    .join('\n');
const score = value => (Number.isFinite(value) ? value.toFixed(1) : '-');
const chance = p => (p < 0.001 ? '< 0.001' : p.toFixed(3));
const minutes = seconds => (Number.isFinite(seconds) ? `${(seconds / 60).toFixed(1)} min` : '-');
const whole = value => (Number.isFinite(value) ? Math.round(value).toLocaleString('en-US') : '-');
const codes = findings =>
  Object.entries(findings)
    .map(([code, times]) => `${code} ${times}`)
    .join(', ');

/** The middle of the values that are there; undefined for none. */
function median(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const half = sorted.length / 2;
  return sorted.length ? (sorted[Math.floor(half)] + sorted[Math.ceil(half) - 1]) / 2 : undefined;
}

/** The report in Markdown: `runs` as `results.json` keeps them, `ratings` as `readBallot` gives them. */
export function reportText(runs, ratings) {
  const { runs: judged, arms, pairs } = judge(runs, ratings);
  const briefs = [...new Set(runs.map(({ brief }) => brief))];
  const most = Math.max(0, ...pairs.map(pair => pair.briefs));
  const limit = 0.05 / pairs.length;
  const numbers = arms.map(({ arm, runs: own }) => {
    const made = own.filter(({ ok }) => ok);
    const found = {};
    for (const { findings } of made)
      for (const [code, times] of Object.entries(findings)) found[code] = (found[code] ?? 0) + times;
    const unread = made.filter(({ unchecked }) => unchecked).length;
    const middle = key => median(own.map(run => run[key]));
    return [
      arm,
      [...new Set(own.map(({ worked, engine }) => [worked, `engine ${engine}`].filter(Boolean).join(', ')))].join('; '),
      `${made.length} of ${own.length}`,
      minutes(middle('seconds')),
      whole(middle('looks')),
      whole(middle('triangles')),
      whole(middle('draws')),
      whole(middle('buildMs')),
      [codes(found) || (made.length > unread ? 'none' : ''), unread ? `${unread} not checked` : '']
        .filter(Boolean)
        .join(', ') || '-'
    ];
  });
  const sections = [
    '# 3D models compared',
    `${briefs.length} brief(s), ${arms.length} arm(s), ${runs.length} run(s).`,
    '## What it took and what was made',
    'Times, looks, triangles, draws and build times are the middle one of the arm’s runs. Findings are those of Wing’s model check, summed.',
    table(['Arm', 'Made with', 'Models made', 'Time', 'Looks', 'Triangles', 'Draws', 'Build ms', 'Findings'], numbers)
  ];
  if (ratings.length)
    sections.push(
      '## Ratings',
      'From 0 to 10: the mean of the briefs, each the mean of its runs. A run that made no model has 0. Spread is the standard deviation of the overall rating between runs of one brief.',
      table(
        ['Arm', ...CRITERIA.map(([id]) => id), 'Spread', 'Worst run', 'Best run'],
        arms.map(({ arm, mean: means, spread, runs: own }) => {
          const overall = own.map(run => run.overall).filter(Number.isFinite);
          return [
            arm,
            ...CRITERIA.map(([id]) => score(means?.[id])),
            score(spread ?? undefined),
            ...(overall.length ? [Math.min(...overall), Math.max(...overall)] : [undefined, undefined]).map(score)
          ];
        })
      ),
      '## Brief by brief',
      'The overall rating, and that of each run.',
      table(
        ['Brief', ...arms.map(({ arm }) => arm)],
        briefs.map(brief => [
          brief,
          ...arms.map(({ briefs: means, runs: own }) =>
            brief in means
              ? `${score(means[brief])} (${own
                  .filter(run => run.brief === brief)
                  .map(run => score(run.overall))
                  .join(', ')})`
              : '-'
          )
        ])
      )
    );
  if (pairs.length)
    sections.push(
      '## Arm against arm',
      `The arm with the higher overall rating wins a brief. p is the chance of a split at least this uneven if neither arm were better (two-sided sign test, ties left out). With ${pairs.length} pair(s) compared, p has to be below ${chance(limit)} to tell a difference from luck: 0.05, shared among the pairs. ${most} brief(s) cannot give a p below ${chance(signTest(most, 0))}${signTest(most, 0) < limit ? '' : ': too few to tell any two arms apart, whatever the ratings'}.`,
      table(
        ['Arms', 'Briefs won', 'Ties', 'Mean gap', 'p'],
        pairs.map(({ a, b, briefs: both, wins, losses, gap, p }) => [
          `${a} : ${b}`,
          `${wins} : ${losses}`,
          both - wins - losses,
          `${gap > 0 ? '+' : ''}${gap.toFixed(1)}`,
          chance(p)
        ])
      )
    );
  sections.push(
    '## Every run',
    table(
      ['Brief', 'Arm', 'Run', 'Overall', 'Judges', 'Time', 'Looks', 'Triangles', 'Draws', 'Build ms', 'Findings'],
      judged.map(run => [
        run.brief,
        run.arm,
        run.run,
        score(run.overall),
        run.judges,
        minutes(run.seconds),
        whole(run.looks),
        whole(run.triangles),
        whole(run.draws),
        whole(run.buildMs),
        run.ok ? (run.unchecked ? `not checked: ${run.unchecked}` : codes(run.findings) || 'none') : run.error
      ])
    )
  );
  const notes = judged.flatMap(({ brief, arm, run, notes: said }) =>
    said.map(note => `- ${brief}, ${arm}, run ${run}: ${note.replace(/\s+/g, ' ')}`)
  );
  if (notes.length) sections.push('## What the judges wrote', notes.join('\n'));
  return `${sections.join('\n\n')}\n`;
}

const escaped = text => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** The blind sheet of one brief: a page that needs no other file and asks nothing of any address. */
export function sheetPage(blank, pictures) {
  const models = pictures.map((picture, i) => {
    const number = i + 1;
    const marks = CRITERIA.map(
      ([id, title]) =>
        `<label>${title}<input type="number" name="${number}-${id}" min="0" max="10" step="0.5" required></label>`
    );
    return `<section><h2>${number}</h2>
<button type="button" aria-label="放大或缩小第 ${number} 个"><img alt="第 ${number} 个模型的四个视角" src="data:image/jpeg;base64,${picture.toString('base64')}"></button>
<div>${marks.join('')}</div>
<input type="text" name="${number}-note" maxlength="600" placeholder="一句话：什么最影响你的评分" aria-label="第 ${number} 个的说明"></section>`;
  });
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<title>模型盲评</title>
<style>
*{box-sizing:border-box}body{margin:0 auto;max-width:1680px;padding:24px;font:16px/1.6 system-ui,sans-serif;color:#1c2026;background:#eef0f2}
h1{font-size:22px;margin:0}h2{font-size:18px;margin:0 0 8px}p{max-width:72em}small,dd{color:#4a525b}
dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0 0 20px;font-size:14px}dd{margin:0}
form{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,440px),1fr));gap:16px}
section{padding:14px;border-radius:12px;background:#fff}section.large{grid-column:1/-1}
section button{display:block;width:100%;padding:0;border:0;background:none;cursor:zoom-in}img{display:block;width:100%;max-width:960px;margin:auto;border-radius:6px}
section div{display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}label{flex:1;min-width:72px;font-size:14px}
input{display:block;width:100%;font:inherit;padding:7px 9px;border:1px solid #b9c0c8;border-radius:6px}
footer{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:16px}
footer button{font:inherit;padding:9px 20px;border:0;border-radius:8px;color:#fff;background:#23675c;cursor:pointer}
</style></head><body>
<h1>模型盲评</h1>
<p>${escaped(blank.request)}</p>
<p><small>下面 ${pictures.length} 个模型按上面这段要求制作，顺序是随机的。每张图有四个视角：正面、右前方、右侧和左后方，光照、背景和尺寸都相同。每项打 0 到 10 分，可以打半分：0 分是认不出或没有，5 分是能用但粗糙，10 分是可以直接放进成品游戏。点图片可以放大。</small></p>
<dl>${CRITERIA.map(([, title, hint]) => `<dt>${title}</dt><dd>${hint}</dd>`).join('')}</dl>
<form>${models.join('\n')}
<footer><output aria-live="polite"></output><small>评分只留在本页，关闭前请导出。</small><button>导出评分</button></footer></form>
<script>
const ballot=${JSON.stringify(blank).replaceAll('<', '\\u003c')};
const form=document.querySelector('form');
for(const button of form.querySelectorAll('section button'))button.onclick=()=>button.parentElement.classList.toggle('large');
const marks=[...form.querySelectorAll('input[type=number]')];
form.oninput=()=>{document.querySelector('output').textContent='已填 '+marks.filter(mark=>mark.value!=='').length+' / '+marks.length};
form.oninput();
form.onsubmit=event=>{
  event.preventDefault();
  for(const [name,value] of new FormData(form)){
    const [number,what]=name.split('-');
    ballot.ratings[number][what]=what==='note'?value:Number(value);
  }
  const link=document.createElement('a');
  link.download='ballot-'+ballot.ballot.slice(0,8)+'-'+Date.now()+'.json';
  link.href=URL.createObjectURL(new Blob([JSON.stringify(ballot,null,2)],{type:'application/json'}));
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),3000);
};
</script></body></html>
`;
}
