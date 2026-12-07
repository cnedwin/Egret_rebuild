// SPDX-License-Identifier: Apache-2.0
/**
 * What a game ready for players has, whatever its kind, read from its folder: its words in two languages, a front
 * with settings and credits, controls for a phone, saves that continue, a way in for a new player, music and sounds,
 * rule tests, a design and its art. Games Wing made had every system working and none of these: a creator could not
 * ship one without rebuilding its shell. Each item says how it is known and what to do when it is missing; the items
 * marked `foundation` belong to the first milestone, the others to the whole game.
 */
import fs from 'node:fs';
import path from 'node:path';
import { designProblems } from './game-design.mjs';
import { adviceItems } from './game-quality.mjs';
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
  { id: 'release', label: '上架信息（商店介绍与图标）' },
  { id: 'data', label: '上线数据（记下关键时刻）' }
];

/**
 * How ready the game in `dir` is, item by item: `{ items: [{ id, label, ok, foundation, saw, fix }], passed, total }`.
 * `known` gives what Wing found elsewhere: `tests` (a run of the rule tests), `designProblems` and `undrawn` (pictures
 * the design lists without a slot), and `shell` (what a playtest's stage reported of the foundation).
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
  const sfxNames = new Set([...code.matchAll(/sfx\.play\(\s*['"`]([\w-]+)['"`]/g)].map(match => match[1]));
  const items = [];
  const add = (id, ok, saw, fix) => {
    const item = READINESS_ITEMS.find(entry => entry.id === id);
    items.push({ id, label: item.label, foundation: Boolean(item.foundation), ok: Boolean(ok), saw, fix });
  };

  const shown = known.shell;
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
  add(
    'front',
    /\bfront\s*:\s*(?:true\b|\{)/.test(code) || (/\.settings\.open\(/.test(code) && /\.credits\(/.test(code)),
    /\bfront\s*:\s*(?:true\b|\{)/.test(code)
      ? 'a screen is registered as the front'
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
  add(
    'onboarding',
    /\.hints\(/.test(code) || /register\(\s*['"`](?:tutorial|guide|howto|intro|lesson)/i.test(code),
    /\.hints\(/.test(code) ? 'shows hints' : 'no hints and no tutorial screen',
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
    `${sfxNames.size} distinct sounds played, ${kinds('audio_sfx')} sound slots`,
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
    Boolean(tests && tests.files?.length && !tests.failed?.length && !tests.error),
    tests ? `${tests.files?.length ?? 0} test files, ${tests.failed?.length ?? 0} failing` : 'not run',
    'Write `tests/<system>.test.ts` for the rules of each system and keep them passing (see Tests).'
  );
  add(
    'balance',
    Boolean(tests?.balance?.length),
    tests?.balance?.length ? `${tests.balance.length} balance measurements` : 'no test prints a balance measurement',
    "Write a balance test that plays whole runs with the game's own AI over a dozen seeds and asserts design.md's targets, printing what it measured with `t.diagnostic('balance ' + JSON.stringify({ ... }))` (see Tests)."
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
  // What the game notes for its maker once players play it: where they begin, win, lose and stop.
  const noted = new Set([...code.matchAll(/commercial\.track\(\s*['"`]([\w.:-]+)['"`]/g)].map(match => match[1]));
  add(
    'data',
    noted.size >= 3,
    `${noted.size} moments noted with wing.commercial.track${noted.size ? ` (${[...noted].slice(0, 6).join(', ')})` : ''}`,
    'Note the moments a publisher reads with `wing.commercial.track(name, { ... })`: a level, run or battle begun, won and lost (`level_start`, `level_win`, `level_lose` with its number, seconds and score), a tutorial step finished, an upgrade or a purchase.'
  );
  // Advice of Wing's quality checks (`game-quality.mjs`): originality and development leftovers, listed after the
  // items and counted in neither `passed` nor `total`.
  const advice = adviceItems(dir).map(item => ({ ...item, foundation: false, advice: true }));
  return { items: [...items, ...advice], passed: items.filter(item => item.ok).length, total: items.length };
}

/**
 * The items a run asks for: all of them for a whole game, those of the foundation for a game built in part. Advice is
 * left to the consistency review.
 */
export function readinessWanted(result, { complete = true } = {}) {
  return result.items.filter(item => !item.ok && !item.advice && (complete || item.foundation));
}

/** What the agent is asked for the items its game lacks. */
export function readinessPrompt(missing) {
  return [
    'Wing checked the game against what a game ready for players has (see The foundation in AGENTS.md). Missing:',
    ...missing.map(item => `- ${item.label}: ${item.saw}. ${item.fix}`),
    'Add them, keep the game working and its tests passing, and reply with one line in Chinese.'
  ].join('\n');
}

/** The creator's line: how many items the game meets, those it misses, and the advice it has. */
export function readinessLine(result) {
  if (!result) return '';
  const missing = result.items.filter(item => !item.ok && !item.advice).map(item => item.label);
  const advice = result.items.filter(item => !item.ok && item.advice).map(item => item.label);
  return `- **上线准备**：${result.passed}/${result.total} 项${missing.length ? `（还差：${missing.join('、')}）` : '，全部具备'}${
    advice.length ? `；建议检查：${advice.join('、')}` : ''
  }`;
}
