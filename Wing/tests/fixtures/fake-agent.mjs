// SPDX-License-Identifier: Apache-2.0
// A stand-in for a local agent such as Codex or Claude Code. It records the arguments, the specification and the
// pictures handed to each call, one line each, then does what FAKE_AGENT_MODE says: fails, hangs, says it is not signed in,
// answers with the game in FAKE_AGENT_GAME as plain text, or streams the events `codex exec --json` and Claude Code's
// `--output-format stream-json` write. Asked to repair what Wing's engine check found, it answers with the patches in
// FAKE_AGENT_FIX_FILE.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

// Asked for its version, as Wing asks Claude Code before a session that may read or change files, it answers as Claude
// Code does, with FAKE_AGENT_VERSION or a recent release. It reads nothing, logs no turn, and adds a line to
// FAKE_AGENT_VERSION_LOG.
if (process.argv[2] === '--version') {
  if (process.env.FAKE_AGENT_VERSION_LOG) fs.appendFileSync(process.env.FAKE_AGENT_VERSION_LOG, 'version\n');
  process.stdout.write(`${process.env.FAKE_AGENT_VERSION || '2.1.347'} (Claude Code)\n`);
  process.exit(0);
}

let specification = '';
process.stdin.setEncoding('utf8');
for await (const chunk of process.stdin) specification += chunk;

const args = process.argv.slice(2);
// Asked to run a command in its sandbox (`codex sandbox … -C <folder> -- <command>`), as Wing checks Codex's sandbox
// before a build, it runs the command in that folder, writing its arguments to FAKE_AGENT_SANDBOX_LOG. With
// FAKE_AGENT_SANDBOX=broken it fails as Codex's Windows sandbox did once its setup broke. This call is not logged with
// the agent's turns.
if (args[0] === 'sandbox') {
  if (process.env.FAKE_AGENT_SANDBOX_LOG)
    fs.appendFileSync(process.env.FAKE_AGENT_SANDBOX_LOG, JSON.stringify(args) + '\n');
  if (process.env.FAKE_AGENT_SANDBOX === 'broken') {
    process.stderr.write(
      'windows sandbox failed: orchestrator_helper_exit_nonzero: setup helper exited with status Some(1)\n'
    );
    process.exit(1);
  }
  const { spawnSync } = await import('node:child_process');
  const command = args.slice(args.indexOf('--') + 1);
  const ran = spawnSync(command[0], command.slice(1), {
    cwd: args[args.indexOf('-C') + 1],
    stdio: 'ignore',
    windowsHide: true
  });
  process.exit(ran.status ?? 1);
}
if (process.env.FAKE_AGENT_LOG) {
  // The pictures Codex is handed with --image, and how large each file is while the agent runs (-1: missing).
  const pictures = args.flatMap((arg, index) =>
    args[index - 1] === '--image' ? [{ file: arg, bytes: fs.existsSync(arg) ? fs.statSync(arg).size : -1 }] : []
  );
  fs.appendFileSync(
    process.env.FAKE_AGENT_LOG,
    JSON.stringify({ args, specification, pictures, cwd: process.cwd() }) + '\n'
  );
}

if (process.env.FAKE_AGENT_FIX_FILE && specification.includes('PROBLEMS')) {
  const patches = JSON.parse(fs.readFileSync(process.env.FAKE_AGENT_FIX_FILE, 'utf8'));
  process.stdout.write('```json\n' + JSON.stringify({ patches }) + '\n```\n');
  process.exit(0);
}

const mode = process.env.FAKE_AGENT_MODE;
if (mode === 'fail') {
  process.stderr.write('starting\nUsage limit reached for this account\n');
  process.exit(3);
}
// Codex after its Windows sandbox broke: every run ends before any turn, saying why on standard error.
if (mode === 'sandbox-fail') {
  process.stderr.write(
    'windows sandbox failed: orchestrator_helper_exit_nonzero: setup helper exited with status Some(1)\n'
  );
  process.exit(1);
}

// An agent that says nothing until it is ended, for a request that is wanted by a time.
if (mode === 'hang') await new Promise(resolve => setTimeout(resolve, 60_000));

// Claude Code that is not signed in says so on standard output, not on standard error.
if (mode === 'signed-out') {
  process.stdout.write('Not logged in · Please run /login\n');
  process.exit(1);
}

const emit = event => process.stdout.write(JSON.stringify(event) + '\n');

// Answers with `reply` as JSON and ends. Run as Codex, it first draws as many `pictures`, the subject on a transparent
// background when it is `cutOut`, and reports each as `codex exec --json` does, by the file Codex kept it in; with
// FAKE_AGENT_PICTURE_EVENTS=folder it says nothing of the file, which then lies only in the session's folder under
// CODEX_HOME.
async function answerWithPictures(reply, pictures, cutOut = false) {
  const answer = '```json\n' + JSON.stringify(reply) + '\n```\n';
  if (args[0] !== 'exec') {
    process.stdout.write(answer);
    process.exit(0);
  }
  const { encodeRgbaToPng } = await import('../../server/atlas-baker.mjs');
  const thread = `thread-${process.pid}`;
  emit({ type: 'thread.started', thread_id: thread });
  emit({ type: 'turn.started' });
  if (pictures) {
    const inFolder = process.env.FAKE_AGENT_PICTURE_EVENTS === 'folder';
    const dir = inFolder
      ? `${process.env.CODEX_HOME}/generated_images/${thread}`
      : `${process.env.FAKE_AGENT_PICTURE_DIR}/${thread}`;
    fs.mkdirSync(dir, { recursive: true });
    for (let index = 0; index < pictures; index++) {
      const size = 8;
      const rgba = Buffer.alloc(size * size * 4);
      for (let at = 0; at < size * size; at++) {
        const x = at % size;
        const y = Math.floor(at / size);
        const inside = x > 1 && x < 6 && y > 1 && y < 6;
        rgba.set([40 * index, 120, 200, cutOut && !inside ? 0 : 255], at * 4);
      }
      const file = `${dir}/exec-${index + 1}.png`;
      fs.writeFileSync(file, encodeRgbaToPng(size, size, rgba));
      emit({ type: 'item.started', item: { id: `picture-${index}`, type: 'image_generation' } });
      emit({
        type: 'item.completed',
        item: { id: `picture-${index}`, type: 'image_generation', ...(inFolder ? {} : { saved_path: file }) }
      });
      await new Promise(resolve => setTimeout(resolve, 5));
    }
  }
  emit({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: answer } });
  const file = args[args.indexOf('--output-last-message') + 1];
  if (args.includes('--output-last-message') && file) fs.writeFileSync(file, answer);
  emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  process.exit(0);
}

// Asked to work in its own folder, as Wing's studio asks Codex and Claude Code, it first writes a plan of two
// milestones (none with FAKE_AGENT_PLAN=0, when it writes the game at once). For the first milestone it writes the game
// in FAKE_AGENT_GAME as src/main.ts, an SVG with a script in it, wing.game.json, tuning and a table; for the second it
// adds a line. Run as Codex with FAKE_AGENT_PICTURE_DIR, it also draws a picture on magenta that it does not save in
// the folder. Continued with a playtest, it changes the game once when FAKE_AGENT_STUDIO_FIX is 1 and otherwise
// answers DONE.
// FAKE_AGENT_PLAN_FILE is a JSON file whose fields its plan has in place of its own: other milestones, with their
// cards. With FAKE_AGENT_STEP_PLAN_FILE, it writes this file as plan.json whenever it builds a milestone, as an agent
// that means to change the plan does.
// FAKE_AGENT_TURN is a module whose default export may do a turn in its place: it is given the specification, and what
// it returns is what the agent answers. A turn it returns nothing for is done as without it.
// FAKE_AGENT_STUDIO=idle leaves the folder as it found it. FAKE_AGENT_STUDIO=signed-out says it is not logged in
// when asked to work in a folder.
const asCodex = args[0] === 'exec';
const studio = args.some(
  arg => arg === 'workspace-write' || arg === 'sandbox_mode="workspace-write"' || arg === 'acceptEdits'
);
if (studio && process.env.FAKE_AGENT_STUDIO === 'signed-out') {
  process.stdout.write('Not logged in · Please run /login\n');
  process.exit(1);
}
// Asked to review a build, in a session that only reads, it answers with a verdict and a minor issue, and writes
// nothing: no polish follows. Asked to read the documents against the code, it finds nothing to fix.
const consistency = specification.startsWith('You are the technical editor of a game studio');
if (specification.startsWith('You are the lead designer and the QA lead') || consistency) {
  const review = JSON.stringify({
    verdict: '能从头玩到结局，细节还可以打磨',
    issues: [{ severity: 'minor', area: 'audio', issue: 'The shell sound is quiet.', fix: 'Raise it.' }]
  });
  const reply = consistency ? 'NONE' : '```json\n' + review + '\n```';
  if (asCodex) {
    emit({ type: 'turn.started' });
    emit({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: reply } });
    const file = args[args.indexOf('--output-last-message') + 1];
    if (args.includes('--output-last-message') && file) fs.writeFileSync(file, reply);
    emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  } else {
    emit({ type: 'system', subtype: 'init', model: 'claude-test', session_id: 'session-review-1' });
    emit({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } });
    emit({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: 'session-review-1' });
  }
  process.exit(0);
}

// With FAKE_AGENT_REPLAY, a replay (scripts/studio-replay-fixture.mjs) of the turns Wing recorded of a real agent
// (WING_STUDIO_RECORD), it replays them: a session that begins with a new game replays the replay's `create` turns,
// one that begins with an edit its `grow` turns. Each call writes the next turn's files into its folder as the agent
// wrote them, a byte order mark and CRLF line ends included, removes what it removed, puts a small picture where it
// drew one, and answers as it answered. A call asked something other than the next turn was (a check Wing has added
// since the recording) changes nothing and leaves that turn for the call that asks it; so does a call after the last.
if (studio && process.env.FAKE_AGENT_REPLAY) {
  const resumed = args.includes('resume') || args.includes('--resume');
  const progress = `${process.env.FAKE_AGENT_LOG}.replay.json`;
  const at = resumed && fs.existsSync(progress) ? JSON.parse(fs.readFileSync(progress, 'utf8')) : null;
  const part = at ? at.part : specification.includes('# Change this game in Egret Wing') ? 'grow' : 'create';
  const index = at ? at.index + 1 : 1;
  const recording = `${process.env.FAKE_AGENT_REPLAY}/${part}`;
  const told = `${recording}/turn-${index}.json`;
  const asked =
    specification
      .split('\n')
      .find(line => line.trim())
      ?.trim() ?? '';
  const next = fs.existsSync(told) ? JSON.parse(fs.readFileSync(told, 'utf8')) : null;
  const matches = next && next.asked.trim() === asked;
  fs.writeFileSync(progress, JSON.stringify({ part, index: matches ? index : index - 1 }));
  let reply = 'DONE';
  if (matches) {
    const turn = next;
    for (const name of turn.written) {
      let bytes = fs.readFileSync(`${recording}/turn-${index}/${name}`);
      if (turn.crlf?.includes(name)) bytes = Buffer.from(bytes.toString('utf8').replace(/\n/g, '\r\n'));
      fs.mkdirSync(name.split('/').slice(0, -1).join('/') || '.', { recursive: true });
      fs.writeFileSync(name, turn.bom.includes(name) ? Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), bytes]) : bytes);
    }
    for (const name of turn.removed) fs.rmSync(name, { force: true });
    const { encodeRgbaToPng } = await import('../../server/atlas-baker.mjs');
    for (const picture of turn.pictures) {
      if (fs.existsSync(picture.name)) continue;
      fs.mkdirSync(picture.name.split('/').slice(0, -1).join('/'), { recursive: true });
      fs.writeFileSync(picture.name, encodeRgbaToPng(4, 4, Buffer.alloc(64, 200)));
    }
    reply = turn.answer;
  }
  if (asCodex) {
    if (!resumed) emit({ type: 'thread.started', thread_id: `thread-replay-${part}` });
    emit({ type: 'turn.started' });
    emit({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: reply } });
    const file = args[args.indexOf('--output-last-message') + 1];
    if (args.includes('--output-last-message') && file) fs.writeFileSync(file, reply);
    emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  } else {
    emit({ type: 'system', subtype: 'init', model: 'claude-test', session_id: `session-replay-${part}` });
    emit({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } });
    emit({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: `session-replay-${part}` });
  }
  process.exit(0);
}
// FAKE_AGENT_PID_FILE records each call's process id, and FAKE_AGENT_STUDIO_PAUSE_MS has a call in a folder wait before
// it works: a test stops a build while its agent is under way and sees the agent end.
// With FAKE_AGENT_STUDIO_PAUSE_AFTER=n, only the calls after the first n wait: the plan is written, then a step waits.
if (process.env.FAKE_AGENT_PID_FILE) fs.appendFileSync(process.env.FAKE_AGENT_PID_FILE, `${process.pid}\n`);
const callsSoFar = process.env.FAKE_AGENT_PID_FILE
  ? fs.readFileSync(process.env.FAKE_AGENT_PID_FILE, 'utf8').trim().split('\n').length
  : 1;
if (
  studio &&
  process.env.FAKE_AGENT_STUDIO_PAUSE_MS &&
  callsSoFar > Number(process.env.FAKE_AGENT_STUDIO_PAUSE_AFTER || 0)
) {
  await new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_AGENT_STUDIO_PAUSE_MS)));
}
if (studio) {
  const resumed = args.includes('resume') || args.includes('--resume');
  // Asked to change a copy of a game, it adds a lantern: a line in the entry, a picture with its slot and a number.
  const editing = specification.includes('# Change this game in Egret Wing');
  let reply = 'DONE';
  let drawn = null;
  // With FAKE_AGENT_NO_WORKSPACE=n, the first n requests for a milestone are answered as Codex answered every turn
  // after its sandbox broke, and change nothing.
  const blocked = () => {
    if (!process.env.FAKE_AGENT_NO_WORKSPACE || !/^MILESTONE \d+ of/.test(specification.trim())) return false;
    const counter = `${process.env.FAKE_AGENT_LOG}.no-workspace`;
    const seen = fs.existsSync(counter) ? Number(fs.readFileSync(counter, 'utf8')) : 0;
    if (seen >= Number(process.env.FAKE_AGENT_NO_WORKSPACE)) return false;
    fs.writeFileSync(counter, String(seen + 1));
    return true;
  };
  // Asked for the next milestone of its plan, it adds it to the game.
  const grown = editing && !resumed ? /Build milestone (\d+) of \d+ of plan\.json/.exec(specification) : null;
  if (process.env.FAKE_AGENT_STEP_PLAN_FILE && (grown || /^MILESTONE \d+ of/.test(specification.trim()))) {
    fs.copyFileSync(process.env.FAKE_AGENT_STEP_PLAN_FILE, 'plan.json');
  }
  const turn = process.env.FAKE_AGENT_TURN && (await import(pathToFileURL(process.env.FAKE_AGENT_TURN).href)).default;
  const own = blocked() ? '本机工作区启动失败，无法打开工程。' : turn && (await turn(specification));
  if (own) {
    reply = own;
  } else if (grown) {
    fs.appendFileSync('src/main.ts', `// milestone ${grown[1]}: ${grown[1] === '2' ? 'the tide' : 'and on'}\n`);
    reply = '涨潮会把人赶回岸上';
  } else if (editing && !resumed) {
    reply = '这个改动不需要修改文件';
    if (process.env.FAKE_AGENT_STUDIO !== 'idle') {
      fs.appendFileSync(
        'src/main.ts',
        "\n// a lantern by the shore\nexport const lantern = (w: { asset(id: string): string | null }) => w.asset('lantern');\n"
      );
      fs.writeFileSync(
        'assets/lantern.svg',
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><circle cx="5" cy="5" r="3" fill="#fc0"/></svg>'
      );
      const game = JSON.parse(fs.readFileSync('wing.game.json', 'utf8'));
      game.slots.push({ id: 'lantern', label: '灯笼', kind: 'sprite2d', file: 'assets/lantern.svg' });
      fs.writeFileSync('wing.game.json', JSON.stringify(game));
      const tuning = JSON.parse(fs.readFileSync('tuning.json', 'utf8'));
      tuning.parameters = tuning.parameters.map(parameter => ({ ...parameter, value: parameter.value + 1 }));
      fs.writeFileSync('tuning.json', JSON.stringify(tuning));
      reply = '在岸边挂了一盏会发光的灯笼';
    }
  } else if (!resumed && process.env.FAKE_AGENT_STUDIO !== 'idle' && process.env.FAKE_AGENT_PLAN !== '0') {
    const own = process.env.FAKE_AGENT_PLAN_FILE
      ? JSON.parse(fs.readFileSync(process.env.FAKE_AGENT_PLAN_FILE, 'utf8'))
      : {};
    fs.writeFileSync(
      'plan.json',
      JSON.stringify({
        kind: 'collecting',
        scale: '一片海湾、8 种贝壳、3 次涨潮',
        systems: [
          { name: '拾贝', what: '退潮时在沙滩上拾起贝壳' },
          { name: '潮汐', what: '涨潮前要回到岸上' }
        ],
        milestones: [
          { title: '海湾与拾贝', build: 'the bay and picking up shells', systems: ['拾贝'] },
          { title: '潮汐与结局', build: 'the tide, the win and the loss', systems: ['潮汐'] }
        ],
        ...own
      })
    );
    // The design the plan is run from, whole, so that Wing asks nothing more of it.
    fs.writeFileSync(
      'design.md',
      [
        '## 玩法',
        '',
        '退潮时玩家在沙滩上走动，靠近贝壳按空格拾起，每枚按稀有度得 1 到 5 分。每次涨潮前三十秒响起警告，海水从右往左',
        '漫上沙滩，玩家要在潮水到达前回到岸上，被潮水追上就失去这一轮拾到的贝壳。三次涨潮后按总分结算，集齐八种贝壳获胜，',
        '方向键或手指拖动移动，空格或轻点拾取。',
        '',
        '## 内容',
        '',
        '- 贝壳：八种，从常见的扇贝到稀有的鹦鹉螺，各有分值、出现的位置和被潮水带走的概率，图鉴里逐一记录。',
        '- 潮汐：三次，一次比一次来得快，最后一次会漫过整个沙滩。',
        '',
        '## 画面',
        '',
        '- 标题：海湾的远景，开始和图鉴两个按钮。',
        '- 海滩：玩家、贝壳、潮线和计时，右上角是分数。',
        '- 结局：拾到的贝壳和图鉴里新记下的种类。',
        '',
        '## 界面',
        '',
        '令牌：主色琥珀 0xf2a93b，主色上的字 0x2a1600；次要色深蓝 0x2a3550；底色 0x172033；标题 30，正文 22，注释 16；圆角 14；主按钮高 64，次按钮高 52。',
        '',
        '- 标题：主操作 继续（没有存档时为开始）；次要 设置、制作人员；先看 游戏名和海湾的远景。',
        '- 海滩：主操作 拾起；次要 暂停；先看 潮线和计时，再看分数。',
        '- 结局：主操作 再来一局；次要 回到标题；先看 拾到的贝壳，再看新记入图鉴的种类。',
        '',
        '## 美术',
        '',
        '水彩风格，暖色的沙滩和透亮的海水。',
        '',
        '- hero-art：拾贝的孩子',
        '- hero-art-wet：被潮水打湿的孩子',
        '- fish：海湾里的小鱼',
        '- fish-gold：稀有的金鱼',
        '',
        '## 声音',
        '',
        '- 海浪：一直在背景里',
        '- 拾起：清脆的一声',
        '- 涨潮警告：低沉的海螺号',
        '',
        '## 验收',
        '',
        '- 拾贝：靠近贝壳按空格，贝壳消失，分数按它的分值增加。',
        '- 潮汐：警告后海水漫上沙滩，没回到岸上的玩家失去这一轮的贝壳。',
        ''
      ].join('\n')
    );
    reply = 'PLANNED';
  } else if (resumed && specification.includes('MILESTONE 2 of')) {
    fs.appendFileSync('src/main.ts', '// milestone 2: the tide\n');
    reply = '涨潮会把人赶回岸上';
  } else if ((!resumed || specification.includes('MILESTONE 1 of')) && process.env.FAKE_AGENT_STUDIO !== 'idle') {
    const { gameMjs } = JSON.parse(fs.readFileSync(process.env.FAKE_AGENT_GAME, 'utf8'));
    fs.mkdirSync('src', { recursive: true });
    fs.mkdirSync('assets', { recursive: true });
    fs.writeFileSync(
      'src/main.ts',
      gameMjs.replace("'/runtime/wing-sdk.mjs'", "'@egret/wing/runtime'") +
        "\n// The art, drawn by its slots.\nexport const art = (w: { asset(id: string): string | null }) => [w.asset('hero-art'), w.asset('fish')];\n"
    );
    fs.writeFileSync(
      'assets/hero.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>alert(1)</script><circle cx="5" cy="5" r="4" fill="#f80"/></svg>'
    );
    fs.writeFileSync(
      'wing.game.json',
      JSON.stringify({
        title: '海湾拾贝',
        subtitle: '退潮时拾起每一枚贝壳',
        controls: '方向键移动，空格拾取',
        summary: '在海湾里拾贝的首玩版本',
        genre: 'collecting',
        genes: [
          { id: 'collection-book', why: '贝壳种类多，适合做图鉴' },
          { id: 'precision-timing', why: '拾取有最佳时机' },
          { id: 'no-such-gene', why: '?' }
        ],
        slots: [
          { id: 'hero-art', label: '主角', kind: 'sprite2d', file: 'assets/hero.svg' },
          { id: 'fish', label: '鱼', kind: 'sprite2d', file: 'assets/fish.png', cutout: true }
        ]
      })
    );
    fs.writeFileSync(
      'tuning.json',
      JSON.stringify({
        schemaVersion: 1,
        parameters: [{ key: 'speed', label: '速度', value: 3, min: 1, max: 6, step: 0.5 }],
        presets: []
      })
    );
    fs.writeFileSync(
      'tables.json',
      JSON.stringify({ shells: { label: '贝壳', rows: [{ id: 'conch', name: '海螺' }] } })
    );
    // A rule test of the core, as the task asks of each milestone.
    fs.mkdirSync('tests', { recursive: true });
    fs.writeFileSync(
      'tests/shells.test.ts',
      [
        "import test from 'node:test';",
        "import assert from 'node:assert/strict';",
        "import tables from '../tables.json' with { type: 'json' };",
        "test('the bay holds its conch', () => assert.equal(tables.shells.rows[0].id, 'conch'));",
        ''
      ].join('\n')
    );
    if (asCodex && process.env.FAKE_AGENT_PICTURE_DIR) {
      const { encodeRgbaToPng } = await import('../../server/atlas-baker.mjs');
      const rgba = Buffer.alloc(8 * 8 * 4);
      for (let at = 0; at < 64; at++) {
        const inside = at % 8 > 1 && at % 8 < 6 && Math.floor(at / 8) > 1 && Math.floor(at / 8) < 6;
        rgba.set(inside ? [30, 120, 200, 255] : [255, 0, 255, 255], at * 4);
      }
      fs.mkdirSync(process.env.FAKE_AGENT_PICTURE_DIR, { recursive: true });
      drawn = `${process.env.FAKE_AGENT_PICTURE_DIR}/studio-fish.png`;
      fs.writeFileSync(drawn, encodeRgbaToPng(8, 8, rgba));
    }
    reply = '写好了海湾拾贝';
  } else if (resumed && specification.includes('PLAYTEST') && process.env.FAKE_AGENT_STUDIO_FIX === '1') {
    if (!fs.readFileSync('src/main.ts', 'utf8').includes('// brighter sea')) {
      fs.appendFileSync('src/main.ts', '// brighter sea\n');
      reply = '把海面调亮了';
    }
  }
  if (asCodex) {
    if (!resumed) emit({ type: 'thread.started', thread_id: 'thread-studio-1' });
    emit({ type: 'turn.started' });
    if (drawn) emit({ type: 'item.completed', item: { id: 'picture-0', type: 'image_generation', saved_path: drawn } });
    emit({ type: 'item.completed', item: { id: 'answer', type: 'agent_message', text: reply } });
    const file = args[args.indexOf('--output-last-message') + 1];
    if (args.includes('--output-last-message') && file) fs.writeFileSync(file, reply);
    emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  } else {
    emit({ type: 'system', subtype: 'init', model: 'claude-test', session_id: 'session-studio-1' });
    emit({ type: 'assistant', message: { content: [{ type: 'text', text: reply }] } });
    emit({ type: 'result', subtype: 'success', is_error: false, result: reply, session_id: 'session-studio-1' });
  }
  process.exit(0);
}

// Asked to read a creator's idea before a game is built, it answers with a page of FAKE_AGENT_BRIEF_FILE, a JSON list:
// with the first, and with the second when it is asked to write its page again. Run as Codex and asked for the screens
// of that game, it draws them as it draws those of a guided step.
const reads = specification.includes("You read a creator's idea for a game before anything is built");
const screens = Number(/^Draw (\d+) pictures for the creator of a game to choose from/m.exec(specification)?.[1] ?? 0);
if (process.env.FAKE_AGENT_BRIEF_FILE && (reads || (screens && asCodex))) {
  const pages = JSON.parse(fs.readFileSync(process.env.FAKE_AGENT_BRIEF_FILE, 'utf8'));
  await answerWithPictures(
    reads ? pages[Number(specification.includes('【现在这一页】'))] : { drawn: screens },
    screens
  );
}

// A step of a guided creation: a design document, or options. Run as Codex, it draws a picture for each option of a
// picture step (`answerWithPictures`). Run as any other agent, it writes each picture as an SVG with a script in it.
const GUIDED_STEPS = {
  doc: 'write the game design document',
  style: 'propose 5 clearly different art styles',
  hero: 'design 3 versions of the main character',
  cast: "design the game's other main characters",
  mode: 'propose 3 to 5 ways the core play could work',
  music: "propose 3 directions for the game's main background music"
};
const guidedStep = Object.keys(GUIDED_STEPS).find(step => specification.includes(GUIDED_STEPS[step]));
if (guidedStep) {
  const count = { style: 5, hero: 3, cast: 3, mode: 4, music: 3 }[guidedStep] || 0;
  const pictured = ['style', 'hero', 'cast'].includes(guidedStep);
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><script>alert(1)</script><rect width="60" height="40" fill="#336699" onclick="alert(2)"/></svg>';
  const options = Array.from({ length: count }, (_, index) => ({
    name: `${{ style: '风格', hero: '主角', cast: '群像', mode: '玩法', music: '音乐' }[guidedStep]}${index + 1}`,
    desc: `第 ${index + 1} 个选项`,
    ...(guidedStep === 'style' ? { palette: ['#102030', '#f0c040', 'red'] } : {}),
    ...(pictured ? { imagePrompt: `picture ${index + 1}` } : {}),
    ...(pictured && !asCodex ? { svg } : {}),
    ...(guidedStep === 'mode' ? { rules: '收集贝壳，避开浪花', controls: '方向键' } : {}),
    ...(guidedStep === 'music'
      ? {
          prompt: 'calm seaside theme',
          score: {
            bpm: 90 + index * 20,
            bars: 2,
            tracks: [
              {
                instrument: 'pad',
                notes: [
                  [0, 8, 'C4'],
                  [0, 8, 'E4']
                ]
              },
              {
                instrument: 'lead',
                notes: [
                  [0, 1, 'G4'],
                  [1, 1, 'A4'],
                  [2, 2, 'C5']
                ]
              },
              { instrument: 'kick', notes: [[0], [2], [4], [6]] }
            ]
          }
        }
      : {})
  }));
  const others = Number(process.env.FAKE_AGENT_GUIDED_OTHERS ?? 2);
  const reply =
    guidedStep === 'doc'
      ? {
          title: specification.includes('加一个灯塔') ? '灯塔海湾' : '海湾拾贝',
          doc: `## 一句话卖点\n在海湾里拾贝。\n\n## 核心玩法循环\n${'在退潮的沙滩上收集贝壳，躲开涨潮的浪花，换来新的工具。'.repeat(4)}`,
          hero: { name: '小渔', desc: '戴草帽的孩子' },
          others: [
            { name: '老船长', desc: '指点航路的长者' },
            { name: '寄居蟹王', desc: '守着珍珠的首领' }
          ].slice(0, others)
        }
      : { options };
  await answerWithPictures(reply, pictured ? count : 0, guidedStep === 'hero');
}

const answer = 'Here is the game.\n\n```json\n' + fs.readFileSync(process.env.FAKE_AGENT_GAME, 'utf8') + '\n```\n';
// FAKE_AGENT_PAUSE_MS lets a test watch the events arrive one by one.
const pause = () => new Promise(resolve => setTimeout(resolve, Number(process.env.FAKE_AGENT_PAUSE_MS) || 20));

// The plan both agents lay out when asked, step by step.
const PLAN = ['搭建海湾与沙滩场景', '设计八种鱼和它们的稀有度', '编写下网与捕获判定'];

if (mode === 'codex-pending' || mode === 'codex-unterminated') {
  const message = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: '草稿完成。' } });
  if (mode === 'codex-pending') {
    process.stdout.write(message + '\n');
    // A test must stop this agent while it still holds the working directory.
    await new Promise(resolve => setTimeout(resolve, 15000));
    fs.writeFileSync('late-answer.txt', message);
  } else {
    await new Promise(resolve => process.stdout.write(message, resolve));
  }
  process.exit(0);
}

if (mode === 'codex-events') {
  const todo = (event, done) => ({
    type: event,
    item: { id: 'plan', type: 'todo_list', items: PLAN.map((text, index) => ({ text, completed: index < done })) }
  });
  emit({ type: 'thread.started', thread_id: 'thread-1' });
  emit({ type: 'turn.started' });
  emit(todo('item.started', 0));
  await pause();
  emit({
    type: 'item.completed',
    item: { id: 'item_0', type: 'reasoning', text: '**Designing fish tiers**\n\nFrom minnow to whale.' }
  });
  emit({
    type: 'item.started',
    item: {
      id: 'item_1',
      type: 'command_execution',
      command:
        '"C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe" -Command \'Get-Content C:/Users/someone/.codex/plugins/cache/SKILL.md\'',
      status: 'in_progress'
    }
  });
  emit({ type: 'item.completed', item: { id: 'item_2', type: 'agent_message', text: '先搭建海湾和沙滩场景。' } });
  emit(todo('item.updated', 1));
  await pause();
  emit(todo('item.updated', 2));
  emit({ type: 'item.completed', item: { id: 'item_3', type: 'agent_message', text: answer } });
  // Codex also writes its last message where --output-last-message says.
  const file = args[args.indexOf('--output-last-message') + 1];
  if (args.includes('--output-last-message') && file) fs.writeFileSync(file, answer);
  emit({ type: 'turn.completed', usage: { input_tokens: 1, output_tokens: 2 } });
  process.exit(0);
}

if (mode === 'claude-events') {
  const todos = done => ({
    type: 'tool_use',
    name: 'TodoWrite',
    input: {
      todos: PLAN.map((content, index) => ({ content, status: index < done ? 'completed' : 'pending' }))
    }
  });
  emit({ type: 'system', subtype: 'init', model: 'claude-test' });
  emit({
    type: 'stream_event',
    event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } }
  });
  emit({
    type: 'stream_event',
    event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'Plan' } }
  });
  emit({
    type: 'assistant',
    message: {
      content: [
        { type: 'text', text: '先把要做的拆成几步。' },
        todos(0),
        { type: 'tool_use', name: 'Read', input: { file_path: 'C:/work/docs/llms.txt' } }
      ]
    }
  });
  emit({ type: 'assistant', message: { content: [todos(2)] } });
  for (let at = 0; at < answer.length; at += 400) {
    const text = answer.slice(at, at + 400);
    emit({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
    await pause();
  }
  emit({
    type: 'assistant',
    message: {
      content: [
        { type: 'thinking', thinking: '**Laying out the harbour**' },
        { type: 'text', text: answer }
      ]
    }
  });
  emit({ type: 'result', subtype: 'success', is_error: false, result: answer });
  process.exit(0);
}

process.stdout.write(answer);
