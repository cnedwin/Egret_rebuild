// SPDX-License-Identifier: Apache-2.0
/**
 * What makes a finished migration a project that people go on with: a map from the old files to the new ones, how the
 * game is put together, how a change is checked, and an honest account of what was compared, what differs on purpose
 * and what nobody has seen yet.
 */
import fs from 'node:fs';
import path from 'node:path';
import { json } from '../inspect.mjs';
import { ledgerNote } from '../rewrite/review-report.mjs';
import { filesAt, readJson, textIn } from './gates.mjs';
import { isPiece, partsText } from './jobs.mjs';
import { checkLedger } from '../rewrite/review.mjs';
import { COMMON_GUIDE } from './prompts.mjs';

const MARK = ['<!-- written by egret-migrate auto -->', '<!-- /egret-migrate auto -->'],
  /** So many of a kind are named one by one. */
  MOST = 60;

/** Puts text between two marks in a file, in the place of what stood there. What people wrote around it stays. */
function putInto(file, text, head = '') {
  const known = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : head,
    own = `${MARK[0]}\n\n${text.trim()}\n\n${MARK[1]}`,
    from = known.indexOf(MARK[0]),
    to = known.indexOf(MARK[1]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(
    file,
    from >= 0 && to > from
      ? known.slice(0, from) + own + known.slice(to + MARK[1].length)
      : `${known.trimEnd()}${known.trim() ? '\n\n' : ''}${own}\n`
  );
}

const cell = text => String(text).replaceAll('|', '\\|').replace(/\s+/g, ' ');

/** Whether an entry of the ledger says that the new game does it. */
const isThere = entry => entry?.status === 'done' || entry?.status === 'changed';

/** Everything that the ledger, the comparisons and the agents say about how the new game stands. */
export function accountOf({ run }, { project, blank }) {
  const filled = readJson(path.join(project, 'design/ledger.json')),
    ledger = checkLedger(blank.units, filled, textIn(project)),
    things = blank.units.flatMap(unit => unit.does.map(one => ({ ...one, file: unit.file, unit: unit.id }))),
    isWritten = one => [filled.units[one.unit], filled.units[one.unit]?.does?.[one.id]].every(isThere),
    walks = run.jobs.filter(one => !isPiece(one)),
    // What was not held against the original as it should have been, and why.
    unchecked = [
      ...run.jobs
        .filter(one => one.unread)
        .map(one => [
          `${one.id}: no other agent compared its code with the original`,
          `${one.id}：没有别的 Agent 拿它的代码和原作核对过`
        ]),
      ...walks
        .filter(one => one.leftOut?.length)
        .map(one => [
          `${one.title}: in this window the original itself does not get to the end of ${one.leftOut.join(', ')}`,
          `${one.title}：在这个窗口里原作自己也走不完 ${one.leftOut.join('、')}`
        ]),
      ...(run.shaders ?? [])
        .filter(one => one.status === 'not compared')
        .map(one => [`${one.name}: this shader was not compared`, `${one.name}：这个着色器没有对照过`])
    ],
    // Nobody has seen these at work, in the old game or the new one.
    unseen = things.filter(one => one.ran === false);
  return {
    ...{ ledger, filled },
    differences: Object.entries(filled.differences ?? {}).map(([name, why]) => ({ name, why })),
    seen: things.length - unseen.length,
    things: things.length,
    unseen: unseen.filter(isWritten),
    unchecked,
    walks,
    agreed: walks.filter(one => one.status === 'done').length,
    aside: run.jobs.filter(one => one.status === 'aside')
  };
}

/** What does the work of an old file now: the modules that its entries name, or why there are none. */
function placeOf(file, planned, { project, blank, filled }, say) {
  const units = blank.units.filter(one => one.file === file).map(one => filled.units[one.id] ?? {}),
    isFile = one => one && fs.existsSync(path.join(project, one)),
    named = units
      .flatMap(one => [one, ...Object.values(one.does ?? {})])
      .filter(isThere)
      .flatMap(one => filesAt(one.at)),
    modules = [...new Set([...named, ...(units.some(isThere) ? [planned] : [])])].filter(isFile);
  if (modules.length)
    return modules
      .slice(0, 4)
      .map(one => `\`${one}\``)
      .join(', ');
  const dropped = units.length && units.every(one => one.status === 'dropped') && units[0].note;
  return dropped ? `${say('left out', '不要了')}: ${cell(dropped)}` : say('not written yet', '还没有写');
}

function mapText({ run }, known, say) {
  const rows = run.jobs.filter(isPiece).flatMap(piece =>
    piece.files.map((file, n) => {
      const steps = piece.steps.slice(0, 4).map(one => `\`${one}\``);
      return `| ${placeOf(file, piece.places[n], known, say)} | \`${file}\` | ${piece.id} | ${steps.join(', ')} |`;
    })
  );
  return `# ${say('Where everything is', '什么在哪里')}

${say(
  'Each file of the old game, the module that does its work now, the part of the game it belongs to, and the steps in `design/steps` that go through it.',
  '旧游戏的每个文件、现在做这些事的模块、它属于游戏的哪一部分，以及 `design/steps` 里走得到它的步骤脚本。'
)}

| ${say('Module', '模块')} | ${say('Old file', '旧文件')} | ${say('Part', '部分')} | ${say('Steps', '步骤脚本')} |
| --- | --- | --- | --- |
${rows.join('\n')}
`;
}

/** What the agents decided, but for what the owner had taken back. */
const decisionsOf = run => run.decisions.filter(one => !one.undone).map(one => one.text);

function guideText({ run, folder }, say, project) {
  const relative = path.relative(project, folder).split(path.sep).join('/'),
    study = `${relative}/${run.study.place}`,
    aside = run.jobs.filter(one => one.status === 'aside');
  return `${say('## Going on with this game', '## 怎样继续做这款游戏')}

${say(
  `${run.title} was an Egret 5 game. \`egret-migrate auto\` had it written anew for Egret ${run.engine}. No old engine and no imitation of it is in here: this is an ordinary project of Egret Wing.`,
  `${run.title} 原来是白鹭 5 的游戏，由 \`egret-migrate auto\` 用白鹭 ${run.engine} 重新写成。这里没有旧引擎，也没有模仿它的代码，就是一个普通的 Egret Wing 工程。`
)}

${[
  say(
    '`docs/map.md` says where the work of each old file is done now.',
    '`docs/map.md` 写着每个旧文件做的事现在在哪里。'
  ),
  ...(fs.existsSync(path.join(project, COMMON_GUIDE))
    ? [
        say(
          `\`${COMMON_GUIDE}\` says what the common layer offers: screens, windows, rows, saved values, sounds. Use it, and do not write any of it again.`,
          `\`${COMMON_GUIDE}\` 写着公共层提供什么：画面、窗口、列表行、存档、声音。直接用它，不要再写一份。`
        )
      ]
    : []),
  say(
    '`src/parts` lists the parts of the game. A new screen or window is a module of its own, and `register()` of its part tells the common layer of it by name.',
    '`src/parts` 列着游戏的各个部分。新的画面或窗口是单独的模块，由它那一部分的 `register()` 按名字登记到公共层。'
  ),
  say(
    '`src/skins` holds the interfaces, `tables.json` the tables and `slots.json` the pictures and sounds. All three can be edited in Wing.',
    '界面在 `src/skins`，数据表在 `tables.json`，图片和声音在 `slots.json`。三样都可以在 Wing 里改。'
  ),
  say(
    '`design` is the memory of the move: the old sources, their pictures, the ledger and the steps. The game does not need it to run.',
    '`design` 是搬家的记录：旧代码、旧画面、台账和步骤脚本。游戏运行时用不到它。'
  )
]
  .map(one => `- ${one}`)
  .join('\n')}

${say('### After a change', '### 改动以后')}

${say(
  'Check the types and run the tests. Then `guard` plays the game along the steps in `design/steps`, as it is now and as it was in the last commit, and shows what a player would notice. It says where its report is:',
  '先检查类型，再跑测试。然后 `guard` 照 `design/steps` 里的步骤，把现在的游戏和上次提交的游戏各玩一遍，列出玩家会注意到的变化，并说出报告在哪里：'
)}

\`\`\`sh
npx --yes --package typescript@5.9.3 tsc -p .
node --test "tests/*.test.ts"
npx --yes @egret/migrate@${run.tool} guard --project .
npx --yes @egret/migrate@${run.tool} guard --project . --from main   ${say('# against another version', '# 和别的版本对照')}
\`\`\`

${say(
  'A fresh clone has no `types/`, as Git does not keep it. Open the project once in Egret Wing first: that writes it, and without it every file has type errors.',
  '刚克隆下来的工程里没有 `types/`，Git 不保存它。先用 Egret Wing 打开一次工程，它会写出来；没有它，每个文件都会报类型错误。'
)}

${say(
  'What is meant to change shows up there too. Look at it, commit it, and the next `guard` starts from there. A new screen gets steps of its own.',
  '有意的改动也会列出来。看过没问题就提交，下一次 `guard` 从那里算起。新的画面要有自己的步骤脚本。'
)}

${say(
  `To hold it against the original once more: \`egret-migrate review --study ${study} --game <web pages> --project . --steps design/steps/<name>.mjs --out <new folder>\`. What the game does otherwise on purpose goes into \`differences\` of \`design/ledger.json\`.`,
  `要再和原作对照：\`egret-migrate review --study ${study} --game <网页目录> --project . --steps design/steps/<名字>.mjs --out <新目录>\`。有意和原作不同的地方写进 \`design/ledger.json\` 的 \`differences\`。`
)}
${
  aside.length
    ? `\n${say('### Not finished', '### 没有完成的')}\n\n${aside.map(one => `- ${one.id}: ${cell(one.why ?? '').slice(0, 300)}`).join('\n')}\n`
    : ''
}`;
}

function reportText(state, account, say) {
  const { run } = state,
    { ledger, differences, unseen, unchecked, walks, aside } = account,
    list = (title, lines) => (lines.length ? `\n## ${title}\n\n${lines.map(one => `- ${one}`).join('\n')}\n` : ''),
    some = lines =>
      lines.length > MOST
        ? [...lines.slice(0, MOST), say(`… and ${lines.length - MOST} more`, `……还有 ${lines.length - MOST} 条`)]
        : lines;
  const chinese = say(0, 1);
  return `# ${say(`${run.title}: how the migration went`, `${run.title}：迁移结果`)}

| | |
| --- | --- |
| ${say('Parts of the game that are written', '写好的部分')} | ${run.jobs.filter(one => isPiece(one) && one.status === 'done').length} / ${run.jobs.filter(isPiece).length} |
| ${say('Things of the original that have their place', '原作做的事，已有着落')} | ${ledger.done + ledger.changed + ledger.dropped} / ${ledger.units + ledger.does} |
| ${say('Ways through the game that look and sound the same', '新旧两边一致的走法')} | ${account.agreed} / ${walks.length} |
| ${say('Things of the original that were seen at work', '原作做的事，实际运行过')} | ${account.seen} / ${account.things} |
| ${say('Turns of agents', 'Agent 轮数')} | ${run.usage.turns} |
${list(
  say('Set aside: these need you', '先放下的，需要你来看'),
  aside.map(one => `**${one.id}** ${cell(one.why ?? '').slice(0, 600)}`)
)}${list(
  say('Questions for you', '要你决定的'),
  run.questions.map(one => `${one.text}${one.answer ? ` — ${one.answer}` : ''}`)
)}${list(
  say('Decided, and different from the original', '已经决定、和原作不同的'),
  some([
    ...decisionsOf(run),
    ...ledger.reasons.map(one => ledgerNote(one)[chinese]),
    ...differences.map(one => `${one.name}: ${one.why}`)
  ])
)}${list(
  say('Not compared', '没有对照过的'),
  unchecked.map(one => one[chinese])
)}${list(
  say('Written, but never seen at work in either game', '写好了，但两边都没有实际走到过'),
  some(unseen.map(one => `\`${one.file}:${one.id}\` ${cell(one.what).slice(0, 160)}`))
)}${list(say('Cannot be reached, says the agent that looked', '找过的 Agent 说走不到的'), run.unreachable)}`;
}

/** What the owner accepted on the page stands in the ledger from then on, so that no later comparison brings it up. */
function noteAccepted({ run }, project) {
  if (!Object.keys(run.accepted ?? {}).length) return;
  const file = path.join(project, 'design/ledger.json'),
    ledger = readJson(file);
  ledger.differences = { ...ledger.differences, ...run.accepted };
  fs.writeFileSync(file, json(ledger));
}

/** Writes all of it into the project and the folder of the run. */
export async function handOver(state, { project, blank, language }) {
  const chinese = !language || /^zh/i.test(language),
    say = (en, zh) => (chinese ? zh : en);
  noteAccepted(state, project);
  const account = accountOf(state, { project, blank }),
    { run } = state;
  fs.mkdirSync(path.join(project, 'docs'), { recursive: true });
  fs.writeFileSync(path.join(project, 'docs/map.md'), mapText(state, { project, blank, filled: account.filled }, say));
  putInto(path.join(project, 'AGENTS.md'), guideText(state, say, project), `# ${run.title}\n`);
  fs.writeFileSync(path.join(project, 'src/parts/index.ts'), partsText(run.jobs.filter(isPiece)));
  const design = path.join(project, 'design.md'),
    reasons = [
      ...account.ledger.reasons.map(one => ledgerNote(one)[say(0, 1)]),
      ...account.differences.map(one => `${one.name}: ${one.why}`),
      ...decisionsOf(run)
    ];
  if (reasons.length && fs.existsSync(design))
    putInto(
      design,
      `## ${say('Different from the original on purpose, as it stands now', '有意和原作不同的地方（现在）')}\n\n${reasons.map(one => `- ${one}`).join('\n')}`
    );
  const report = path.join(state.folder, 'report.md');
  fs.writeFileSync(report, reportText(state, account, say));
  state.change(() => {
    run.report = 'report.md';
    run.account = {
      ...{ settled: account.ledger.done + account.ledger.changed + account.ledger.dropped },
      ...{ entries: account.ledger.units + account.ledger.does, seen: account.seen, things: account.things }
    };
  });
  return report;
}
