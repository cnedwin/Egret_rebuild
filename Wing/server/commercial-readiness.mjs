// SPDX-License-Identifier: Apache-2.0
/**
 * What a game ready for players has, whatever its kind, read from its folder: its words in two languages, a front
 * with settings and credits, controls for a phone, saves that continue, a way in for a new player, music and sounds,
 * rule tests, a design, its art and a download a player can wait for. Games Wing made had every system working and none of these: a creator could not
 * ship one without rebuilding its shell. Each item says how it is known and what to do when it is missing; the items
 * marked `foundation` belong to the first milestone, the others to the whole game.
 */
import fs from 'node:fs';
import path from 'node:path';
import { artWeight } from './art-weight.mjs';
import { designProblems } from './game-design.mjs';
import { adviceItems } from './game-quality.mjs';
import { balanceAdvice, measured } from './game-tests.mjs';
import { feelIsThin, LOW_END_FPS } from './playtest.mjs';
import { ICON_SLOT, iconFile, readRelease } from './release-kit.mjs';

/** The source of a game's modules under `src/`, each with its path from the folder. */
function sources(dir) {
  const found = [];
  const walk = (folder, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory() && depth < 6) walk(full, depth + 1);
      else if (entry.isFile() && /\.(?:ts|mts|js|mjs)$/.test(entry.name)) {
        found.push({ file: path.relative(dir, full).split(path.sep).join('/'), text: fs.readFileSync(full, 'utf8') });
      }
    }
  };
  walk(path.join(dir, 'src'), 0);
  return found;
}

function readJson(file, fallback) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    // A file written by PowerShell may start with a byte order mark, which JSON.parse refuses.
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return fallback;
  }
}

/** The rows of a table of tables.json, whether written as `{ rows }` or as the rows alone. */
function rowsOf(table) {
  return Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : [];
}

/** A module whose words are data, not view: its words are the game's content, not words written into a screen. */
const DATA_MODULE =
  /(?:^|\/)(?:data|strings|words|text|tables|content|story|dialog(?:ue)?s?|script)[^/]*\.(?:ts|mts|js|mjs)$/i;

/**
 * Chinese written straight into what the game shows: the words of `text`, `button`, `toast`, `say`, `confirm`,
 * `banner`, `popup`, `menu` and `select`, and the `text` of a view's parts. Words a player reads that the strings table
 * does not hold; a board's layout or a table's names in code are not counted.
 */
function hardCodedWords(modules) {
  let count = 0;
  const seen = [];
  const shown =
    /(?:\.(?:text|button|toast|say|confirm|banner|popup|menu|select)\(\s*|\btext\s*:\s*)(['"`])((?:(?!\1)[^\\\n]|\\.)*\p{Script=Han}(?:(?!\1)[^\\\n]|\\.)*)\1/gu;
  for (const { file, text } of modules) {
    if (DATA_MODULE.test(file)) continue;
    const code = text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/.*$/gm, '$1');
    for (const match of code.matchAll(shown)) {
      count += 1;
      if (seen.length < 5) seen.push(`${file}: ${match[0].slice(0, 30)}`);
    }
  }
  return { count, seen };
}

/** A column of a table that names a sound: `sound`, `sfx`, `hitSound`, `hit_sfx`, `cue`, but not `rescue`. */
const SOUND_COLUMN = /^(?:sounds?|sfx|cues?)$|[-_](?:sounds?|sfx|cues?)$|(?:Sounds?|Sfx|SFX|Cues?)$/;

/**
 * The names of sounds the rows of a game's tables hold: a word in a column that names a sound (`SOUND_COLUMN`), or a
 * word anywhere that is one of `defined` (the sounds the game defines or its sound slots replace).
 */
function tableSounds(tables, defined) {
  const found = new Set();
  const visit = (value, column) => {
    if (typeof value === 'string') {
      if (SOUND_COLUMN.test(column) || defined.has(value)) found.add(value);
    } else if (Array.isArray(value)) value.forEach(inner => visit(inner, column));
    else if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) visit(inner, key);
    }
  };
  visit(tables, '');
  return found;
}

/**
 * The names the code gives a call (`call`, as `/commercial\.track\(/g`), read from each call's first argument: a name
 * in quotes, or the names in quotes a condition chooses between (`won ? 'level_win' : 'level_lose'`), are `written`;
 * a name in a variable, as one read from a table, or built in a template is one of `passed`, the calls whose name only
 * the tables or a playtest can tell.
 */
function calledNames(code, call) {
  const written = new Set();
  let passed = 0;
  for (const match of code.matchAll(call)) {
    // The first argument: up to its first comma or its end, outside brackets and quotes.
    let depth = 0;
    let end = match.index + match[0].length;
    for (; end < code.length && end < match.index + 400; end++) {
      const char = code[end];
      if (`'"\``.includes(char)) {
        const close = code.indexOf(char, end + 1);
        if (close < 0) break;
        end = close;
      } else if ('([{'.includes(char)) depth++;
      else if (')]}'.includes(char)) {
        if (!depth) break;
        depth--;
      } else if (char === ',' && !depth) break;
    }
    const argument = code.slice(match.index + match[0].length, end).trim();
    if (!argument) continue;
    const quoted = /^(['"`])([\w.:-]+)\1$/.exec(argument);
    const chosen = argument.includes('?')
      ? [...argument.slice(argument.indexOf('?')).matchAll(/(['"`])([\w.:-]+)\1/g)].map(found => found[2])
      : [];
    if (quoted) written.add(quoted[2]);
    else if (chosen.length) chosen.forEach(name => written.add(name));
    else passed++;
  }
  return { written, passed };
}

/** A screen that teaches a new player, by its id. */
const TUTORIAL_SCREEN = /^(?:tutorial|guide|howto|intro|lesson)/i;

/** The items, in the order the creator reads them. */
export const READINESS_ITEMS = [
  { id: 'languages', label: '中英双语', foundation: true },
  { id: 'front', label: '标题页的设置与制作人员', foundation: true },
  { id: 'phone', label: '手机上能玩能暂停', foundation: true },
  { id: 'saves', label: '存档与继续' },
  { id: 'credits', label: '制作人员表' },
  { id: 'onboarding', label: '新手引导' },
  { id: 'music', label: '音乐' },
  { id: 'sounds', label: '音效' },
  { id: 'feel', label: '手感（动效与音效）' },
  { id: 'lowEnd', label: '低端手机流畅' },
  { id: 'ui', label: '界面层次清楚' },
  { id: 'tests', label: '规则测试' },
  { id: 'balance', label: '数值平衡测试' },
  { id: 'design', label: '设计文档' },
  { id: 'art', label: '美术画齐' },
  { id: 'weight', label: '下载体积' },
  { id: 'release', label: '上架信息（商店介绍与图标）' },
  { id: 'data', label: '上线数据（记下关键时刻）' }
];

/**
 * How ready the game in `dir` is, item by item: `{ items: [{ id, label, ok, foundation, saw, fix, pending }], passed,
 * total }`. `known` gives what Wing found elsewhere: `tests` (a run of the rule tests), `designProblems` and `undrawn`
 * (pictures the design lists without a slot), `shell` (what a playtest's stage reported of the foundation),
 * `names` (the names the game used while a playtest played it, `getUsedNames` of the runtime; also read from `shell`)
 * and `complete`, false while milestones of its plan are still to come.
 * A game may write a name in quotes or read it from its tables into a variable, as Wing's template standard asks: a
 * name it used while Wing played it counts as one written in quotes. An item that waits for a playtest to see such
 * names is `pending`, and not asked for before it.
 */
export function readiness(dir, known = {}) {
  const modules = sources(dir);
  const code = modules.map(module => module.text).join('\n');
  const tables = readJson(path.join(dir, 'tables.json'), {});
  const strings = rowsOf(tables.strings);
  const both = strings.filter(row => String(row?.zh ?? '').trim() && String(row?.en ?? '').trim());
  const words = hardCodedWords(modules);
  const slots = [
    ...rowsOf(readJson(path.join(dir, 'wing.game.json'), {}).slots),
    ...rowsOf(readJson(path.join(dir, 'slots.json'), {}).slots)
  ];
  const kinds = kind => slots.filter(slot => slot?.kind === kind || slot?.type === kind).length;
  const shown = known.shell;
  const names = known.names ?? shown?.names ?? null;
  // The sounds played by a name in quotes; by a name from the tables when the code plays one from a variable (a
  // sound the game defines or a slot replaces, or one in a sound column); and those a playtest heard.
  const played = calledNames(code, /sfx\.play\(/g);
  const sfxNames = new Set(played.written);
  if (played.passed) {
    const defined = new Set([
      ...[...code.matchAll(/sfx\.define\(\s*['"`]([\w-]+)['"`]/g)].map(match => match[1]),
      ...slots.flatMap(slot => (Array.isArray(slot?.sounds) ? slot.sounds.map(String) : []))
    ]);
    for (const sound of tableSounds(tables, defined)) sfxNames.add(sound);
  }
  for (const sound of names?.sounds ?? []) sfxNames.add(String(sound));
  const items = [];
  const add = (id, ok, saw, fix, { pending = false } = {}) => {
    const item = READINESS_ITEMS.find(entry => entry.id === id);
    items.push({
      id,
      label: item.label,
      foundation: Boolean(item.foundation),
      ok: Boolean(ok),
      saw,
      fix,
      ...(pending && !ok ? { pending: true } : {})
    });
  };

  const missing = shown?.missingText?.length ?? 0;
  const left = shown?.hanLeft?.length ?? 0;
  add(
    'languages',
    strings.length >= 10 && both.length >= strings.length * 0.9 && words.count <= 10 && !missing && left <= 2,
    `strings has ${strings.length} rows, ${both.length} in both languages; ${words.count} Chinese words written in the view's code${
      words.seen.length ? ` (${words.seen.join('; ')})` : ''
    }${missing ? `; the stage asked for ${missing} keys strings lacks (${shown.missingText.slice(0, 5).join(', ')})` : ''}${
      left
        ? `; in English the screen still showed ${left} words of Chinese (${shown.hanLeft.slice(0, 3).join(' / ')})`
        : ''
    }`,
    "Put every word the player reads in tables.json's `strings` table, rows `{ id, zh, en }`, and show it with `wing.text('id', { n })`; keep words out of the view's code. Names and lines of content may stay in data tables, with a column per language."
  );
  // A front written as `front: { resume }`, or given in a variable (`{ front }`) and seen registered on the stage.
  const front = /\bfront\s*:\s*(?:true\b|\{)/.test(code) || Boolean(names?.fronts?.length);
  add(
    'front',
    front || (/\.settings\.open\(/.test(code) && /\.credits\(/.test(code)),
    front
      ? `a screen is registered as the front${names?.fronts?.length ? ` (${names.fronts.slice(0, 2).join(', ')})` : ''}`
      : 'no screen is registered with `front`',
    'Register the title with `{ pause: false, front: { resume } }`: Wing adds Settings and Credits along its foot, and Continue when there is a save. Or put buttons calling `wing.settings.open()` and `wing.credits()` on it.'
  );
  const touch = /\b(?:onTap|touchStick|touchButton|pointer\.|button\()/.test(code);
  add(
    'phone',
    touch && /pauseButton\s*:/.test(code),
    `${touch ? 'answers taps' : 'answers no tap'}; ${/pauseButton\s*:/.test(code) ? 'has' : 'no'} pause button`,
    'Make every action reachable by a finger (`game.button`, `onTap`, `game.touchStick`, `game.touchButton`), and give `wingPlay` `pauseButton: true` so a phone can pause.'
  );
  // A call may name its type, as `wing.progress.load<GameState>('auto')`: a card game's resume had read as none.
  const saving = /\.progress\.save\s*(?:<[^<>()]*>)?\s*\(/.test(code);
  const resuming = /\.progress\.(?:load|latest)\s*(?:<[^<>()]*>)?\s*\(/.test(code) && /\bresume\s*[:(,}]/.test(code);
  add(
    'saves',
    saving && resuming,
    `${saving ? 'saves' : 'never saves'} with wing.progress; ${resuming ? 'the front continues a save' : 'nothing continues a save'}`,
    "Save the game's state with `wing.progress.save('auto', state)` at the moments a player would expect (a turn, a level, a day), configure its version, and give the front `resume` to load it and go back in. A game played in one sitting saves its record and settings instead."
  );
  add(
    'credits',
    rowsOf(tables.credits).some(row => row?.name || row?.role),
    `credits has ${rowsOf(tables.credits).length} rows`,
    "Fill tables.json's `credits` table, rows `{ role, name }` (策划、程序、美术、音乐: the creator and the AI that made each), which `wing.credits()` shows."
  );
  // A tutorial screen registered by a name in quotes, or by a name from a variable that the stage then held.
  const tutorial =
    /register\(\s*['"`](?:tutorial|guide|howto|intro|lesson)/i.test(code) ||
    (names?.scenes ?? []).some(id => TUTORIAL_SCREEN.test(String(id)));
  add(
    'onboarding',
    /\.hints\(/.test(code) || tutorial,
    /\.hints\(/.test(code)
      ? 'shows hints'
      : tutorial
        ? 'registers a tutorial screen'
        : 'no hints and no tutorial screen',
    'Teach a new player the controls and the goal as they play: `game.hints([{ action, key, pad, touch }])` on the first screens of play, and a first level or turn that asks one thing at a time.'
  );
  add(
    'music',
    /music\.play\(/.test(code) || kinds('audio_bgm') > 0,
    /music\.play\(/.test(code) ? 'plays music' : 'no music',
    "Give each mood its music: `game.music.play('calm' | 'mystery' | 'tense' | 'battle' | 'triumph')` as the screens change, or an `audio_bgm` slot."
  );
  add(
    'sounds',
    sfxNames.size >= 5 || kinds('audio_sfx') >= 3,
    `${sfxNames.size} distinct sounds played${names?.sounds ? ` (${names.sounds.length} heard while Wing played it)` : ''}, ${kinds('audio_sfx')} sound slots`,
    'Give every action, hit, gain, loss and button its sound with `game.sfx.play(name)`, defining new ones with `game.sfx.define` where the built-in names do not fit.'
  );
  // How the game answered its player while it played itself, judged once a playtest has seen it.
  const feel = shown?.feel;
  if (feel) {
    add(
      'feel',
      !feelIsThin(feel),
      `${feel.perMinute.feedback} feedback effects and ${feel.perMinute.sounds} sounds a minute of self-play; ${
        typeof feel.moved === 'number'
          ? `${Math.round(feel.moved * 1000) / 10}% of the stage moved in half a second`
          : 'what moves was not measured, as the self-play had ended'
      }; ${feel.counts.slotActors} slot actors, ${feel.counts.images} bare pictures`,
      'Make every action, hit, gain and loss show and sound: `game.tween`, `game.burst`, `game.shake`, `game.flash`, `wing.juice`, `game.sfx.play`. Place characters and creatures as slot actors (`wing.slot2d`, `wing.act`) so that they breathe, turn, act and flinch.'
    );
  }
  // How it runs on a low-end phone, judged once a walk has measured it.
  const phone = shown?.phone;
  if (Number.isFinite(phone?.fps)) {
    add(
      'lowEnd',
      phone.fps >= LOW_END_FPS,
      `${phone.fps} frames a second on ${phone.on ?? 'the game'} with the processor ${phone.slowdown} times slower`,
      'Keep a low-end phone at 30 frames a second or more: draw less of what is far or hidden, reuse pictures and nodes rather than making new ones each frame, and keep work out of update that need not run every frame.'
    );
  }
  // How each screen leads its player, judged once a walk has measured them on a phone.
  const screens = Array.isArray(shown?.ui) ? shown.ui : null;
  if (screens?.length) {
    const told = screens.filter(screen => screen.findings?.length);
    add(
      'ui',
      !told.length,
      told.length
        ? `${told.length} of ${screens.length} screens leave the player to guess: ${told
            .slice(0, 3)
            .map(screen => `'${screen.scene}' (${screen.findings.map(finding => finding.kind).join(', ')})`)
            .join('; ')}`
        : `${screens.length} screens each lead with one action, readable and pressable on a phone`,
      "Lead each screen with one action to take next, a `wing.ui.button` of role 'primary' (the largest and brightest), and make the others 'secondary' or 'text'; on a phone keep words at 12 CSS pixels or more and controls at 44 or more, and, for a phone held upright, the primary action in the lower half. See Interface in AGENTS.md and `.wing/studio/engine/ui-patterns.md`."
    );
  }
  const tests = known.tests;
  add(
    'tests',
    Boolean(
      tests?.files?.length && tests.passed > 0 && !tests.failed?.length && !tests.error && !tests.skipped && !tests.todo
    ),
    tests
      ? tests.error ||
          `${tests.files?.length ?? 0} test files, ${tests.failed?.length ?? 0} failing, ${tests.skipped || 0} skipped, ${tests.todo || 0} pending`
      : 'not run',
    'Write `tests/<system>.test.ts` for the rules of each system and keep them passing (see Tests).'
  );
  // A measurement of the whole game (`balance`), or, while it is not whole yet, of part of it (`slice`). That a lazy way
  // to play was tried says nothing of the balance: every milestone asks for it, and one had stood for the whole game's.
  const { whole, slices } = measured(tests);
  const lazy = slices.filter(entry => entry?.policy === 'lazy').length;
  const parts = slices.length - lazy;
  const policies = [
    ...new Set(whole.map(entry => entry?.policy).filter(policy => typeof policy === 'string' && policy))
  ];
  const balanceTip = balanceAdvice(tests);
  add(
    'balance',
    Boolean(whole.length || (parts && known.complete === false)),
    whole.length || slices.length
      ? `${whole.length} balance measurement${whole.length === 1 ? '' : 's'} of the whole game${policies.length ? ` (policies: ${policies.slice(0, 4).join(', ')})` : ''}, ${parts} of slices${lazy ? `, ${lazy} of a lazy way to play` : ''}${balanceTip ? `; advice: ${balanceTip}` : ''}`
      : 'no test prints a balance measurement',
    "Write a balance test of the whole game (see Tests): it plays the full content, every stage, level or encounter rather than the first few, with two policies of the game's own AI, a strong one and a casual one, and asserts design.md's targets and that the strong policy does better: it wins more over a dozen seeds, or over a thousand runs or more where luck decides much of it. In a game without a loss it scores more or meets new things sooner, over as long as a visit to the game lasts; add no loss for the test's sake. It prints a line for each policy with `t.diagnostic('balance ' + JSON.stringify({ policy: 'strong', runs: 12, wins: 0.75, ... }))`, without `wins` where nothing is won; a test of part of the game prints `slice` in place of `balance`."
  );
  const unwritten = Array.isArray(known.designProblems)
    ? known.designProblems
    : designProblems(dir, known.plan ?? null);
  add(
    'design',
    !unwritten.length,
    unwritten.length ? unwritten.slice(0, 2).join(' ') : 'design.md is whole',
    'Complete design.md as AGENTS.md describes it.'
  );
  const undrawn = known.undrawn ?? [];
  const standIns = shown?.standIns ?? [];
  add(
    'art',
    !undrawn.length && !standIns.length,
    `${undrawn.length} designed pictures without a slot; ${standIns.length} stand-ins on the stage`,
    'Draw every picture design.md lists and every thing the game shows as a stand-in, in the style of assets/style.png.'
  );
  // What a player downloads of the game's pictures before and while they play: its size is part of what they meet.
  const project = readJson(path.join(dir, 'wing.project.json'), {});
  const stage = {
    width: Number(known.width ?? project.width) || 960,
    height: Number(known.height ?? project.height) || 540
  };
  const weight = artWeight(dir, stage);
  add(
    'weight',
    !weight.findings.length,
    [
      `${weight.pictures.length} pictures a player downloads, ${Math.round(weight.bytes / 1024)} KB in all`,
      ...weight.findings,
      ...weight.advice.map(line => `advice: ${line}`)
    ].join('; '),
    "Every picture a slot or the code names reaches a player over the network. Draw a picture about as large as the screen shows it, at most twice that or 2048 pixels on its long side; keep transparency for what needs it; Wing stores an opaque picture over 300 KB as a JPEG of the same size, so name pictures by their slot (`wing.asset('<id>')`), not by a file extension. `assets/style.png` is the project's picture to draw from: no screen loads it."
  );
  // What a store shows of the game: its page in both languages, its version and its icon. The ids a platform gives
  // the creator are the creator's to fill, in the publish panel.
  const release = readRelease(dir);
  // A drawn `assets/icon.png` counts as well as a slot: an agent had drawn one without declaring its slot.
  const icon = slots.some(slot => ICON_SLOT.test(String(slot?.id ?? ''))) || Boolean(iconFile(dir));
  const listed = ['name', 'summary', 'description'].filter(field => release.given[field]);
  add(
    'release',
    listed.length === 3 && release.given.version && icon,
    `release.json has ${listed.length ? listed.join(', ') : 'nothing'} in both languages${
      release.given.version ? `, version ${release.version}` : ', no version'
    }; ${icon ? 'an icon' : 'no `icon` slot and no drawn icon'}`,
    'Write release.json for the stores, true to the game as built: `{ "version": "1.0.0", "name": { "zh", "en" }, "summary": { "zh", "en" }, "description": { "zh", "en" }, "keywords": { "zh": [], "en": [] } }`. A summary is one line under 80 characters; a description is a store page of a few short paragraphs: what the player does, what makes the game its own, how much there is to play. Declare an image slot `icon`: the emblem of the game, square, without words, readable at the size of a thumb. Leave the ids of WeChat and Douyin and the link of the store to the creator.'
  );
  // What the game notes for its maker once players play it: where they begin, win, lose and stop. A name may be in
  // quotes, or in a variable, as one read from a table: a firecracker game noted all ten of its moments through
  // `wing.commercial.track(event, …)` and read as noting none, until its agent wrote every name out. The moments a
  // playtest saw the game send count as names in quotes do; before one, a call given its name in a variable waits.
  const { written, passed } = calledNames(code, /commercial\.track\(/g);
  const sent = names?.moments && typeof names.moments === 'object' ? Object.keys(names.moments) : null;
  const noted = new Set([...written, ...(sent ?? [])]);
  const list = values => values.slice(0, 6).join(', ');
  const calls =
    passed === 1 ? '1 call of `wing.commercial.track` gives' : `${passed} calls of \`wing.commercial.track\` give`;
  add(
    'data',
    noted.size >= 3,
    [
      `${written.size} moments named in quotes in wing.commercial.track${written.size ? ` (${list([...written])})` : ''}`,
      ...(passed ? [`${calls} the name in a variable`] : []),
      sent
        ? sent.length
          ? `${sent.length} moments sent while Wing played the game (${list(sent)})`
          : 'no moment sent while Wing played the game'
        : passed
          ? 'the moments they send are counted once Wing has played the game'
          : ''
    ]
      .filter(Boolean)
      .join('; '),
    passed && sent && sent.length < 3
      ? `${calls} the moment's name in a variable, and while Wing played the game and the game played itself, it saw ${sent.length ? `only ${list(sent)}` : 'none of them'} sent: Wing counts a name in a variable once it sees it sent. Make the self-play (wing.autoplay) reach the moments a publisher reads, a level, run or battle begun, won and lost, a tutorial step, an upgrade or a purchase, and make sure the calls run there; the names may stay in the tables.`
      : 'Note the moments a publisher reads with `wing.commercial.track(name, { ... })`: a level, run or battle begun, won and lost (`level_start`, `level_win`, `level_lose` with its number, seconds and score), a tutorial step finished, an upgrade or a purchase. The name may be in quotes or read from a table; Wing counts a name in a variable once it sees the moment sent while it plays the game.',
    { pending: passed > 0 && !sent }
  );
  // Advice of Wing's quality checks (`game-quality.mjs`): originality and development leftovers, listed after the
  // items and counted in neither `passed` nor `total`.
  const advice = adviceItems(dir).map(item => ({ ...item, foundation: false, advice: true }));
  return { items: [...items, ...advice], passed: items.filter(item => item.ok).length, total: items.length };
}

/**
 * The items a run asks for: all of them for a whole game, those of the foundation for a game built in part. Advice is
 * left to the consistency review, and an item that waits for a playtest (`pending`) is not asked for: the agent would
 * rewrite what Wing has not yet seen work.
 */
export function readinessWanted(result, { complete = true } = {}) {
  return result.items.filter(item => !item.ok && !item.advice && !item.pending && (complete || item.foundation));
}

/** What the agent is asked for the items its game lacks. */
export function readinessPrompt(missing) {
  return [
    'Wing checked the game against what a game ready for players has (see The foundation in AGENTS.md). Missing:',
    ...missing.map(item => `- ${item.label}: ${item.saw}. ${item.fix}`),
    'Add them, keep the game working and its tests passing, and reply with one line in Chinese.'
  ].join('\n');
}

/**
 * The creator's line: how many items the game meets, those it misses or that wait for a playtest, and its advice. While
 * milestones are still to come (`complete` false) only what the game should have by now is counted as missing: a list of
 * all the last milestone brings, under each of them, had read as work left undone.
 */
export function readinessLine(result, { complete = true } = {}) {
  if (!result) return '';
  const lacking = result.items.filter(item => !item.ok && !item.advice);
  const names = items => items.map(item => (item.pending ? `${item.label}（待试玩）` : item.label)).join('、');
  const advice = result.items.filter(item => !item.ok && item.advice).map(item => item.label);
  const checked = advice.length ? `；建议检查：${advice.join('、')}` : '';
  if (!complete) {
    const now = lacking.filter(item => item.foundation);
    const later = lacking.length - now.length;
    return `- **上线准备**：${now.length ? `现在还差${names(now)}` : '现在该有的都有了'}${
      later ? `，另外 ${later} 项留给后面几步` : ''
    }${checked}`;
  }
  return `- **上线准备**：${result.passed}/${result.total} 项${
    lacking.length ? `（还差：${names(lacking)}）` : '，全部具备'
  }${checked}`;
}
