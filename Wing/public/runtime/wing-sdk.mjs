// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Causal Stage SDK (for Egret Engine 7)
 *
 * Wraps authentic Egret 7 `play` (2D WebGL2/WebGPU) and `play3d` (World3D)
 * with zero-friction AI-Native superpowers:
 *  1. Zero-reload live `wing.tune(key, fallback)` reactive parameters + `@pinned` awareness
 *  2. Live Entity Graph & `StageSourceMap` for direct canvas click-to-inspect (2D & 3D)
 *  3. Timeline snapshots and input samples, with optional checkpointed rule replay in the studio
 *  4. Progressive Multimodal Asset Slots (`wing.slot2d` / `wing.slot3d` / sounds) with live hot-swap
 *  5. Built-in 3-Persona Automated Playtest Harness for the Proactive Co-Director
 */

const RING_FRAMES = 900; // 15s @ 60fps
const SNAPSHOT_STRIDE = 30; // visual frame every 0.5s (max 30 snapshots)

/** Whether Wing opened the stage to play the game by itself and check it (`autoplay=1` in the page's address). */
const AUTOPLAY = typeof location !== 'undefined' && new URLSearchParams(location.search).get('autoplay') === '1';

function parseCallerLine() {
  const stack = new Error().stack || '';
  const lines = stack.split('\n');
  for (const line of lines) {
    if (line.includes('wing-sdk.mjs')) continue;
    const m = line.match(/\/([^/?#:]+):(\d+):(\d+)/);
    if (m && m[1] !== 'stage.html') return `${m[1]}:${m[2]}`;
  }
  return 'game.mjs';
}

function hexString(num) {
  if (typeof num !== 'number' || !Number.isFinite(num)) return null;
  return (
    '#' +
    Math.max(0, Math.min(0xffffff, Math.floor(num)))
      .toString(16)
      .padStart(6, '0')
  );
}

function createInputInterceptor(realKeys, realPointer, runtime) {
  const virtualDown = new Set();
  const virtualPressed = new Set();
  const virtualReleased = new Set();
  let virtualAxis = null;
  let virtualPointer = null;
  let virtualLook = null;

  const keysProxy = {
    claim: (...args) => realKeys.claim(...args),
    gamepad: () => (runtime.replaying ? undefined : realKeys.gamepad?.()),
    look: () => virtualLook || (runtime.replaying ? { x: 0, y: 0 } : (realKeys.look?.() ?? { x: 0, y: 0 })),
    down(...names) {
      if (runtime.replaying) return names.some(k => virtualDown.has(String(k).toLowerCase()));
      return names.some(k => virtualDown.has(String(k).toLowerCase())) || realKeys.down(...names);
    },
    pressed(...names) {
      if (runtime.replaying) return names.some(k => virtualPressed.has(String(k).toLowerCase()));
      return names.some(k => virtualPressed.has(String(k).toLowerCase())) || realKeys.pressed(...names);
    },
    released(...names) {
      if (runtime.replaying) return names.some(k => virtualReleased.has(String(k).toLowerCase()));
      return names.some(k => virtualReleased.has(String(k).toLowerCase())) || realKeys.released(...names);
    },
    axis() {
      if (virtualAxis) return virtualAxis;
      const a = realKeys.axis();
      let vx = 0,
        vy = 0;
      if (virtualDown.has('left') || virtualDown.has('a')) vx -= 1;
      if (virtualDown.has('right') || virtualDown.has('d')) vx += 1;
      if (virtualDown.has('up') || virtualDown.has('w')) vy -= 1;
      if (virtualDown.has('down') || virtualDown.has('s')) vy += 1;
      if (vx !== 0 || vy !== 0) {
        const len = Math.hypot(vx, vy) || 1;
        return { x: vx / len, y: vy / len };
      }
      return a;
    }
  };

  const pointerProxy = new Proxy(realPointer, {
    get(target, prop) {
      if (virtualPointer && Object.prototype.hasOwnProperty.call(virtualPointer, prop)) {
        return virtualPointer[prop];
      }
      if (
        (prop === 'pressed' || prop === 'down' || prop === 'justPressed' || prop === 'released') &&
        typeof runtime.isPointerConsumedByUi === 'function' &&
        runtime.isPointerConsumedByUi(target)
      ) {
        return false;
      }
      const val = target[prop];
      return typeof val === 'function' ? val.bind(target) : val;
    }
  });

  const TRACKED_KEYS = [
    'left',
    'right',
    'up',
    'down',
    'space',
    'enter',
    'a',
    'd',
    'w',
    's',
    'j',
    'k',
    'l',
    'u',
    'e',
    'shift'
  ];
  const PAD_KEYS = TRACKED_KEYS.concat(
    [
      'a',
      'b',
      'x',
      'y',
      'l1',
      'r1',
      'l2',
      'r2',
      'select',
      'start',
      'l3',
      'r3',
      'up',
      'down',
      'left',
      'right',
      'home'
    ].map(k => 'pad:' + k)
  );
  let hadPad = false;

  return {
    keysProxy,
    pointerProxy,
    sampleLive() {
      // Capture routed commands and aim, never a hardware identifier.
      const pad = !!realKeys.gamepad?.();
      const keys = pad || hadPad ? PAD_KEYS : TRACKED_KEYS;
      hadPad = pad;
      const held = keys.filter(k => realKeys.down(k));
      const pressed = keys.filter(k => realKeys.pressed(k));
      const released = keys.filter(k => realKeys.released(k));
      const axis = realKeys.axis();
      const look = realKeys.look?.();
      return {
        held,
        pressed,
        released,
        ax: Math.round(axis.x * 100) / 100,
        ay: Math.round(axis.y * 100) / 100,
        lx: look?.x ?? 0,
        ly: look?.y ?? 0,
        px: Math.round((realPointer.x || 0) * 10) / 10,
        py: Math.round((realPointer.y || 0) * 10) / 10,
        pDown: !!realPointer.down,
        pPressed: !!realPointer.pressed,
        pReleased: !!realPointer.released
      };
    },
    applySample(sample) {
      virtualDown.clear();
      virtualPressed.clear();
      virtualReleased.clear();
      if (!sample) {
        virtualAxis = null;
        virtualLook = null;
        virtualPointer = null;
        return;
      }
      (sample.held || []).forEach(k => virtualDown.add(k));
      (sample.pressed || []).forEach(k => virtualPressed.add(k));
      (sample.released || []).forEach(k => virtualReleased.add(k));
      virtualAxis = { x: sample.ax || 0, y: sample.ay || 0 };
      virtualLook = { x: sample.lx || 0, y: sample.ly || 0 };
      virtualPointer = {
        x: sample.px ?? 0,
        y: sample.py ?? 0,
        down: !!sample.pDown,
        pressed: !!sample.pPressed,
        released: !!sample.pReleased
      };
    },
    injectSynthetic(frameSpec) {
      this.applySample(frameSpec);
    },
    clearSynthetic() {
      virtualDown.clear();
      virtualPressed.clear();
      virtualReleased.clear();
      virtualAxis = null;
      virtualLook = null;
      virtualPointer = null;
    }
  };
}

// =============================================================================
// THE FOUNDATION: what every commercial game has and no game should write again.
// Settings saved and applied, the game's words in its two languages, saves kept
// by version in slots, a pause menu and the credits. Built from the engine's own
// pieces (`createSaveStore`, `game.show`, `game.pause`), so it works wherever the
// engine does, a mini-game included.
// =============================================================================

/** The words of Wing's own screens, in the two languages a game is played in. */
const SHELL_WORDS = {
  zh: {
    paused: '暂停',
    resume: '继续游戏',
    settings: '设置',
    title: '回到标题',
    leave: '回到标题？没有保存的进度会丢失。',
    yes: '确定',
    no: '取消',
    credits: '制作人员',
    close: '关闭',
    music: '音乐',
    sfx: '音效',
    voice: '语音',
    language: '语言',
    calm: '减少晃动和闪光',
    madeWith: '使用 Egret Engine 7 与 Egret Wing 制作',
    continue: '继续',
    art: '美术'
  },
  en: {
    paused: 'Paused',
    resume: 'Resume',
    settings: 'Settings',
    title: 'Title screen',
    leave: 'Back to the title? Progress not saved will be lost.',
    yes: 'Leave',
    no: 'Stay',
    credits: 'Credits',
    close: 'Close',
    music: 'Music',
    sfx: 'Sound effects',
    voice: 'Voice',
    language: 'Language',
    calm: 'Reduce shaking and flashes',
    madeWith: 'Made with Egret Engine 7 and Egret Wing',
    continue: 'Continue',
    art: 'Art'
  }
};

/** The languages a game is played in, by the column a `strings` row gives each. */
const SHELL_LANGUAGES = ['zh', 'en'];

/** A character drawn as wide as it is high, as those of Chinese, Japanese and Korean are. */
const WIDE_CHARACTER = /[⺀-鿿가-힯豈-﫿＀-￯]/;
/** The pieces a line of words breaks between: a wide character, a run of spaces, a word. */
const WORD_PIECES = /[⺀-鿿가-힯豈-﫿＀-￯]|\s+|[^\s⺀-鿿가-힯豈-﫿＀-￯]+/g;
/** A mark that closes what comes before it, which no line begins with. */
const CLOSING_MARK = /^[、。，．：；！？）」』》,.:;!?)\]]$/;
/** The padding of the card of Wing's panels, and the least room it leaves at each side of the screen. */
const CARD_PADDING = 18;
const CARD_MARGIN = 12;
/**
 * The engine's sizes in a view that gives its parts none: words at 24, a switch's and a button's at 22 (0.9 of it),
 * and a switch, at the right end of its part, 50 wide in a row 40 high.
 */
const VIEW_WORDS = 24;
const CONTROL_WORDS = 22;
const SWITCH_WIDTH = 51;
/** The words of the credits: a line, and a role set over its name. */
const LINE_WORDS = 17;
const ROLE_WORDS = 14;

/** A colour `share` of the way from `from` to `to`. */
function blend(from, to, share) {
  const part = shift => {
    const a = (from >> shift) & 0xff;
    const b = (to >> shift) & 0xff;
    return Math.round(a + (b - a) * share) & 0xff;
  };
  return (part(16) << 16) | (part(8) << 8) | part(0);
}

/**
 * The font of a game's words unless it sets its own: a sans face for Latin letters, then the Chinese faces of each
 * system, then the browser's sans. Wing's own buttons, pause menu, settings, credits and hints draw in it, and so does
 * every text the game makes without a `fontFamily`.
 */
const WING_FONT_FAMILY = '"Segoe UI", system-ui, "PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

/** A font family a game gives Wing: a CSS family list of at most 256 characters, as the engine takes one. */
const fontFamilyOf = value =>
  typeof value === 'string' && value.trim() && value.length <= 256 && !/[\x00-\x1f\x7f]/.test(value)
    ? value
    : undefined;

/** Storage for saves: the browser's, or one in memory where the page has none. */
function shellStorage(kit) {
  try {
    if (typeof kit?.browserSaveStorage === 'function') return kit.browserSaveStorage();
  } catch {}
  try {
    if (typeof kit?.createMemorySaveStorage === 'function') return kit.createMemorySaveStorage();
  } catch {}
  const memory = new Map();
  return {
    getItem: key => (memory.has(key) ? memory.get(key) : null),
    setItem: (key, value) => void memory.set(key, String(value)),
    removeItem: key => void memory.delete(key)
  };
}

/**
 * A versioned save, as the engine's `createSaveStore` keeps it: older saves brought forward by `migrations`, one it
 * cannot read kept aside rather than lost, a refused write answered with false. A bundle without the kit keeps the
 * same shape without migrations.
 */
function openShellStore(kit, storage, options, problems) {
  const onProblem = problem => {
    problems.push(`${problem.kind} ${problem.key}`);
    if (problems.length > 20) problems.shift();
  };
  if (typeof kit?.createSaveStore === 'function') {
    try {
      return kit.createSaveStore({ ...options, storage, onProblem });
    } catch (error) {
      onProblem({ kind: 'unreadable', key: options.key, cause: error });
    }
  }
  let data = options.defaults();
  try {
    const raw = storage.getItem(options.key);
    if (raw) data = JSON.parse(raw).data ?? data;
  } catch {}
  const write = () => {
    try {
      storage.setItem(options.key, JSON.stringify({ version: options.version, savedAt: Date.now(), data }));
      return true;
    } catch {
      onProblem({ kind: 'write-failed', key: options.key });
      return false;
    }
  };
  return {
    get data() {
      return data;
    },
    loadedVersion: undefined,
    save(next = data) {
      data = next;
      return write();
    },
    update(change) {
      const copy = JSON.parse(JSON.stringify(data));
      const result = change(copy);
      data = result === undefined ? copy : result;
      return write();
    },
    reset() {
      data = options.defaults();
      return write();
    },
    remove() {
      try {
        storage.removeItem(options.key);
      } catch {}
    }
  };
}

/**
 * The foundation of a game: its settings, its words, its saves, its pause menu and its credits. `deps` gives what it
 * stands on: the engine's kit, the project, the game once it plays, the game's tables and screens, whether Wing is
 * playing it by itself, and how Wing's own sounds take the volumes.
 */
function createWingShell(deps) {
  const { kit, projectId, runtime, tables, boot } = deps;
  const storage = shellStorage(kit);
  const problems = [];
  // The language the game is written in first: the one it starts in, and the one a word without a translation shows.
  const primary = SHELL_LANGUAGES.includes(boot.language) ? boot.language : 'zh';
  // A page may ask for a language (`?lang=en`), as a playtest does. A mini-game has a window but no URLSearchParams.
  let asked = null;
  try {
    if (typeof window !== 'undefined' && typeof URLSearchParams !== 'undefined') {
      asked = new URLSearchParams(window.location?.search || '').get('lang');
    }
  } catch {}
  const defaults = () => ({ music: 0.8, sfx: 0.9, voice: 1, language: primary, calm: false });
  const settingsStore = openShellStore(
    kit,
    storage,
    { key: `wing-settings:${projectId}`, version: 1, defaults },
    problems
  );
  const values = { ...defaults(), ...(settingsStore.data || {}) };
  if (SHELL_LANGUAGES.includes(asked)) values.language = asked;
  if (!SHELL_LANGUAGES.includes(values.language)) values.language = primary;
  const listeners = new Set();
  // What a playtest is told of the foundation: what was opened, which words were asked for and not found.
  const report = {
    settingsOpened: 0,
    pauseOpened: 0,
    creditsOpened: 0,
    languageChanges: 0,
    textCalls: 0,
    missingText: new Set(),
    untranslated: new Set(),
    saves: 0,
    loads: 0,
    frontItems: [],
    creditsTitle: '',
    creditsRows: []
  };
  // The colours of Wing's own screens, and of the words on them, which `wing.ui.theme` sets from the game's tokens.
  let theme = { panel: 0x172033, accent: 0x2f7dd1, onAccent: 0xffffff, onPanel: 0xffffff };
  let systemCalm = null;
  let pauseView = null;
  let settingsView = null;
  let creditsView = null;
  let pauseItems = [];
  // What the screen shown now asks of Escape and a pad's Start before Wing's pause menu: each closes something of the
  // game's own, such as a sheet or a map, and says so. The newest is asked first.
  const backs = [];
  // Escape and Start in the frames the game's update does not run in. The engine forgets a frame's presses as the frame
  // ends, and calls no update during a hit stop or while `timeScale` is 0, where `watch` reads them: a press there was
  // lost. The key events of Escape are kept until the frame ends, and read then, after every listener of the page has
  // had them; one a view took (the pause menu closing on it, or a modal view of the game's own) is marked so. What is
  // held of Escape and Start is read at the end of every frame, as a pad is read once a frame.
  const escapes = [];
  let listening = false;
  const heldAtFrameEnd = { escape: false, start: false };

  const game = () => runtime.rawGame;
  const words = key => SHELL_WORDS[values.language]?.[key] ?? SHELL_WORDS.zh[key] ?? key;

  /** The volumes and the calm on the game: its effects, its music, and Wing's own sounds. */
  function apply() {
    const g = game();
    if (g) {
      try {
        g.sfx.volume = values.sfx;
      } catch {}
      try {
        if (g.music) g.music.volume = 0.6 * values.music;
      } catch {}
      try {
        if (systemCalm === null) systemCalm = Boolean(g.reducedMotion);
        g.reducedMotion = values.calm ? true : systemCalm;
      } catch {}
    }
    deps.onVolumes?.(values);
  }

  function setSettings(patch = {}) {
    const before = values.language;
    for (const key of ['music', 'sfx', 'voice']) {
      if (patch[key] !== undefined) {
        values[key] = Math.max(0, Math.min(1, Math.round(Number(patch[key]) * 10) / 10 || 0));
      }
    }
    if (SHELL_LANGUAGES.includes(patch.language)) values.language = patch.language;
    if (patch.calm !== undefined) values.calm = Boolean(patch.calm);
    settingsStore.save({ ...values });
    apply();
    const languageChanged = values.language !== before;
    if (languageChanged) report.languageChanges += 1;
    for (const listener of [...listeners]) {
      try {
        listener({ ...values }, { languageChanged });
      } catch (error) {
        runtime.errors?.push(String(error?.message || error));
      }
    }
    return { ...values };
  }

  // The game's words: a `strings` table of rows `{ id, zh, en }`, read again whenever the table is replaced.
  let indexed = null;
  let index = new Map();
  function stringsIndex() {
    const table = tables.strings;
    if (table !== indexed) {
      indexed = table;
      index = new Map();
      const rows = Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : [];
      for (const row of rows) if (row && row.id !== undefined) index.set(String(row.id), row);
    }
    return index;
  }

  function text(key, params) {
    report.textCalls += 1;
    const id = String(key);
    const row = stringsIndex().get(id);
    let word;
    if (!row) {
      report.missingText.add(id);
      word = id;
    } else {
      word = row[values.language];
      if (word === undefined || word === null || word === '') {
        report.untranslated.add(id);
        word = row[primary] ?? SHELL_LANGUAGES.map(language => row[language]).find(Boolean) ?? id;
      }
    }
    return String(word).replace(/\{(\w+)\}/g, (whole, name) =>
      params && params[name] !== undefined ? String(params[name]) : whole
    );
  }

  // Saves in slots, each its own versioned store; an index says which slots hold a save and when it was made.
  let progressOptions = { version: 1, defaults: () => ({}), migrations: undefined };
  const stores = new Map();
  const indexStore = openShellStore(
    kit,
    storage,
    { key: `wing-progress:${projectId}`, version: 1, defaults: () => ({ slots: {} }) },
    problems
  );
  const slotName = slot => String(slot ?? 'auto');
  function storeFor(slot) {
    const name = slotName(slot);
    if (!stores.has(name)) {
      stores.set(
        name,
        openShellStore(kit, storage, { key: `wing-progress:${projectId}:${name}`, ...progressOptions }, problems)
      );
    }
    return stores.get(name);
  }
  const progress = {
    configure(options = {}) {
      progressOptions = {
        version: Number.isInteger(options.version) && options.version > 0 ? options.version : 1,
        defaults: typeof options.defaults === 'function' ? options.defaults : () => ({}),
        migrations: options.migrations
      };
      stores.clear();
    },
    save(slot, data) {
      if (data === null || typeof data !== 'object') return false;
      const saved = storeFor(slot).save(JSON.parse(JSON.stringify(data)));
      if (saved) {
        indexStore.update(index => {
          index.slots = index.slots || {};
          index.slots[slotName(slot)] = { savedAt: Date.now(), version: progressOptions.version };
        });
        report.saves += 1;
      }
      return saved;
    },
    load(slot) {
      if (!progress.has(slot)) return null;
      report.loads += 1;
      return JSON.parse(JSON.stringify(storeFor(slot).data));
    },
    has(slot) {
      return Boolean(indexStore.data?.slots?.[slotName(slot)]);
    },
    list() {
      return Object.entries(indexStore.data?.slots || {})
        .map(([slot, meta]) => ({ slot, savedAt: Number(meta?.savedAt) || 0 }))
        .sort((a, b) => b.savedAt - a.savedAt);
    },
    latest() {
      return progress.list()[0] ?? null;
    },
    erase(slot) {
      storeFor(slot).remove();
      stores.delete(slotName(slot));
      indexStore.update(index => {
        if (index.slots) delete index.slots[slotName(slot)];
      });
    }
  };

  function firstScene() {
    const listed = deps.scenes?.()?.list?.() || [];
    return listed[0]?.id ?? null;
  }

  function closeView(view) {
    try {
      view?.close();
    } catch {}
  }

  /** Holds the game while one of Wing's screens is open; says whether it was paused already. */
  function holdGame() {
    const g = game();
    if (!g) return false;
    const already = Boolean(g.paused);
    try {
      if (!already) g.pause();
    } catch {}
    runtime.shellPaused = true;
    return already;
  }

  function releaseGame(wasPaused) {
    runtime.shellPaused = Boolean(pauseView || settingsView || creditsView);
    const g = game();
    if (!runtime.shellPaused && g && !wasPaused) {
      try {
        g.resume();
      } catch {}
    }
  }

  // A card in the middle of a veil over the whole screen, so that the game behind it recedes.
  const panel = (width, height, children, gap = 10) => ({
    type: 'panel',
    name: 'veil',
    width: '100%',
    height: '100%',
    color: 0x05080f,
    alpha: 0.62,
    layout: 'free',
    children: [
      {
        type: 'panel',
        name: 'card',
        card: true,
        color: theme.panel,
        anchor: 'center',
        width,
        height,
        padding: CARD_PADDING,
        layout: 'column',
        gap,
        children
      }
    ]
  });

  // Wing's panels fit their words, whatever the language and the game's font: "Sound effects" had run under the
  // volume's minus button, and an English credits line past the card. A view draws its words on one line at their
  // size and does not fit them to their part, so Wing measures them as it lays a panel out.
  const measured = new Map();
  /**
   * How wide words are drawn at `size` in the game's font, in the units Wing's panels are laid out in: as the engine
   * measures a text when it is made, or reckoned from the characters where nothing measures one (a page without a
   * canvas). The reckoning is generous, so that words it fits are not cut.
   */
  function wordsWidth(words, size, bold = false) {
    const text = String(words ?? '');
    const reckoned = [...text].reduce((sum, character) => sum + (WIDE_CHARACTER.test(character) ? 1 : 0.6), 0) * size;
    const g = game();
    if (!text.trim() || typeof g?.text !== 'function') return reckoned;
    const key = `${g.fontFamily}|${size}|${bold}|${text}`;
    if (measured.has(key)) return measured.get(key);
    let probe = null;
    let width = reckoned;
    try {
      probe = g.text(text, { size, bold });
      const drawn = Number(probe?.width);
      if (drawn > 0) width = drawn;
    } catch {}
    try {
      if (probe && typeof g.remove === 'function') g.remove(probe);
      else probe?.parent?.removeChild(probe);
    } catch {}
    if (measured.size >= 400) measured.clear();
    measured.set(key, width);
    return width;
  }
  /** The size at which words fit `room`: `size`, or less, down to 12, for words that would run past it. */
  function sizeToFit(words, size, room, bold = false) {
    const width = wordsWidth(words, size, bold);
    if (width <= room) return size;
    // Words do not narrow in step with their size, as a face's hinting rounds each size its own way: on Linux a pause
    // item scaled to its room was still 4% too wide. The size is measured again, a step smaller each time, until it fits.
    let fitted = Math.max(12, Math.floor((size * room) / width));
    while (fitted > 12 && wordsWidth(words, fitted, bold) > room) fitted -= 1;
    return fitted;
  }
  /**
   * Words broken into lines that fit `room` at `size`: at a space, or between two wide characters, and not before a
   * closing mark. A word wider than the room stays whole on a line of its own, for its size to be fitted.
   */
  function linesToFit(words, size, room, bold = false) {
    const text = String(words ?? '').trim();
    if (wordsWidth(text, size, bold) <= room) return [text];
    const lines = [];
    let line = '';
    for (const piece of text.match(WORD_PIECES) ?? []) {
      const next = line + piece;
      if (
        line.trim() &&
        !/^\s+$/.test(piece) &&
        !CLOSING_MARK.test(piece) &&
        wordsWidth(next.trimEnd(), size, bold) > room
      ) {
        lines.push(line.trimEnd());
        line = piece;
      } else line = next;
    }
    if (line.trim()) lines.push(line.trim());
    return lines;
  }
  /** All the screen shows, in the units Wing's panels are laid out in: they take the screen, drawn `uiScale` larger. */
  function panelRoom() {
    const g = game();
    const by = Number(g?.uiScale) > 0 ? Number(g.uiScale) : 1;
    const width = Number(g?.screen?.width) > 0 ? Number(g.screen.width) : runtime.designWidth || 960;
    const height = Number(g?.screen?.height) > 0 ? Number(g.screen.height) : runtime.designHeight || 540;
    return { width: width / by, height: height / by };
  }
  /** A card as wide as `wanted`, and no wider than the screen less a margin on each side. */
  const cardWidth = wanted => Math.max(240, Math.min(wanted, Math.floor(panelRoom().width - 2 * CARD_MARGIN)));
  /** Words of a colour set back against the card: two thirds of the way from the card's colour to it. */
  const dim = color => blend(theme.panel, color, 0.68);

  const pause = {
    enabled: true,
    get paused() {
      return Boolean(pauseView);
    },
    /**
     * The game's own items, up to four. One marked `leave: true` is the game's own way back to its title, saving as
     * it goes: Wing then leaves out its own Title screen, which leaves without saving.
     */
    items(list = []) {
      pauseItems = (Array.isArray(list) ? list : [])
        .filter(item => item && typeof item.tap === 'function' && item.text)
        .slice(0, 4)
        .map((item, at) => ({ id: `item${at}`, text: String(item.text), tap: item.tap, leave: item.leave === true }));
    },
    /**
     * What Escape and a pad's Start do first on the screen shown now: `handler` closes something of the game's own (a
     * sheet, a map, a card held up) and returns true, and Wing's pause menu opens only when every handler returns
     * false. The screen's handlers end with it; the function returned ends this one sooner.
     */
    back(handler) {
      if (typeof handler !== 'function') return () => {};
      const entry = { handler };
      backs.push(entry);
      return () => {
        const at = backs.indexOf(entry);
        if (at >= 0) backs.splice(at, 1);
      };
    },
    open() {
      const g = game();
      if (!g || pauseView || settingsView || deps.autoplay || typeof g.show !== 'function') return false;
      holdGame();
      report.pauseOpened += 1;
      const close = () => pause.close();
      const leave = firstScene();
      const current = deps.scenes?.()?.current;
      const showLeave = Boolean(leave && current && current !== leave) && !pauseItems.some(item => item.leave);
      const width = cardWidth(320);
      // A button's words on one line within it, as long as a game's item is: "Save and return to dock".
      // Words too long for one line at the smallest size go on two, at the largest size at which each line fits, and
      // the button grows to hold them: on Linux, whose sans face is wide, "Save the voyage and return to the harbour"
      // ran past its button at 12 pixels.
      const room = width - 2 * CARD_PADDING - 16;
      const button = (name, text, extra = {}) => {
        const size = sizeToFit(text, CONTROL_WORDS, room, true);
        if (wordsWidth(text, size, true) <= room)
          return { type: 'button', name, text, height: 44, ...(size < CONTROL_WORDS ? { size } : {}), ...extra };
        let lineSize = CONTROL_WORDS;
        let lines = linesToFit(text, lineSize, room, true);
        while (lineSize > 12 && (lines.length > 2 || lines.some(line => wordsWidth(line, lineSize, true) > room))) {
          lineSize -= 1;
          lines = linesToFit(text, lineSize, room, true);
        }
        const height = Math.max(44, Math.ceil(lines.length * lineSize * 1.3) + 14);
        return { type: 'button', name, text: lines.join('\n'), height, size: lineSize, ...extra };
      };
      const buttons = [
        button('resume', words('resume'), { color: theme.accent, textColor: theme.onAccent, height: 48 }),
        button('settings', words('settings')),
        ...pauseItems.map(item => button(item.id, item.text)),
        ...(showLeave ? [button('title', words('title'))] : [])
      ];
      const bind = {
        resume: { tap: close },
        settings: {
          tap: () => {
            closeView(pauseView);
            pauseView = null;
            openSettings({ back: () => pause.open() });
          }
        }
      };
      for (const item of pauseItems) {
        bind[item.id] = {
          tap: () => {
            pause.close();
            item.tap();
          }
        };
      }
      if (showLeave) {
        bind.title = {
          tap: async () => {
            const sure =
              typeof g.confirm === 'function'
                ? await g.confirm(words('leave'), { yes: words('yes'), no: words('no') })
                : true;
            if (!sure) return;
            pause.close();
            void deps.scenes?.()?.goto(leave);
          }
        };
      }
      pauseView = g.show(
        {
          label: words('paused'),
          modal: true,
          area: 'screen',
          root: panel(width, 70 + buttons.length * 54, [
            { type: 'text', name: 'heading', text: words('paused'), size: 26, bold: true, align: 'center', height: 36 },
            ...buttons
          ])
        },
        { initialFocus: 'resume', dismiss: close, resume: close, bind }
      );
      return true;
    },
    close() {
      if (!pauseView) return;
      closeView(pauseView);
      pauseView = null;
      releaseGame(false);
    }
  };

  /** The settings over the game, which waits until they close. `back` is shown again after, as the pause menu is. */
  function openSettings({ back = null } = {}) {
    const g = game();
    if (!g || settingsView || typeof g.show !== 'function') return false;
    const wasPaused = back ? false : holdGame();
    runtime.shellPaused = true;
    report.settingsOpened += 1;
    const before = values.language;
    const view = { ...values };
    const finish = () => {
      closeView(settingsView);
      settingsView = null;
      const languageChanged = values.language !== before;
      if (back) back();
      else releaseGame(wasPaused);
      // The game's words are drawn again in the language chosen: its screen is set up anew from its state.
      if (languageChanged && !back) {
        const scenes = deps.scenes?.();
        if (scenes?.current) void scenes.goto(scenes.current);
      }
    };
    const change = patch => Object.assign(view, setSettings(patch));
    const width = cardWidth(440);
    const inner = width - 2 * CARD_PADDING;
    // The labels' column is as wide as its longest word, from 110, and leaves the bar 80 between its two buttons. A
    // label is given a size only where its words, at the size a view gives words, would still run past it: a game
    // that lays the panel out in smaller words keeps them.
    const volumes = ['music', 'sfx', 'voice'];
    const widthOf = key => Math.ceil(wordsWidth(words(key), VIEW_WORDS));
    const most = inner - 2 * 44 - 3 * 8 - 80;
    const labelWidth = Math.min(most, Math.max(110, ...[...volumes, 'language'].map(key => widthOf(key) + 4)));
    const label = (key, room) => {
      const size = sizeToFit(words(key), VIEW_WORDS, room);
      return {
        type: 'text',
        name: `${key}Label`,
        text: words(key),
        width: room,
        align: 'left',
        ...(size < VIEW_WORDS ? { size } : {})
      };
    };
    // A switch's words stand at the left of its part and the switch at its right end. Each language's switch keeps
    // room for its words, the label beside them narrowing to its own words first, then the words drawn smaller.
    const languageWords = ['中文', 'English'];
    const languageNeed = Math.ceil(Math.max(...languageWords.map(word => wordsWidth(word, CONTROL_WORDS)))) + 6;
    const languageWidth = Math.min(
      labelWidth,
      Math.max(widthOf('language') + 4, inner - 2 * 8 - 2 * (languageNeed + SWITCH_WIDTH))
    );
    const toggleRoom = (inner - languageWidth - 2 * 8) / 2 - SWITCH_WIDTH - 6;
    const languageSize = Math.min(...languageWords.map(word => sizeToFit(word, CONTROL_WORDS, toggleRoom)));
    const toggle = (name, text, size, extra) => ({
      type: 'toggle',
      name,
      text,
      ...(size < CONTROL_WORDS ? { size } : {}),
      ...extra
    });
    const calmSize = sizeToFit(words('calm'), CONTROL_WORDS, inner - SWITCH_WIDTH - 6);
    const volumeRow = key => ({
      type: 'panel',
      layout: 'row',
      gap: 8,
      height: 40,
      children: [
        label(key, labelWidth),
        { type: 'button', name: `${key}Down`, text: '−', width: 44 },
        { type: 'bar', name: key, value: values[key], color: theme.accent, width: 'fill' },
        { type: 'button', name: `${key}Up`, text: '+', width: 44 }
      ]
    });
    const bind = { close: { tap: finish } };
    for (const key of ['music', 'sfx', 'voice']) {
      bind[key] = { value: state => state[key] };
      bind[`${key}Down`] = { tap: state => change({ [key]: state[key] - 0.1 }) };
      bind[`${key}Up`] = { tap: state => change({ [key]: state[key] + 0.1 }) };
    }
    for (const language of SHELL_LANGUAGES) {
      bind[`lang_${language}`] = { checked: state => state.language === language, tap: () => change({ language }) };
    }
    bind.calm = { checked: state => state.calm, tap: state => change({ calm: !state.calm }) };
    settingsView = g.show(
      {
        label: words('settings'),
        modal: true,
        area: 'screen',
        root: panel(width, 440, [
          { type: 'text', name: 'heading', text: words('settings'), size: 26, bold: true, align: 'center', height: 36 },
          ...volumes.map(volumeRow),
          {
            type: 'panel',
            layout: 'row',
            gap: 8,
            height: 40,
            children: [
              label('language', languageWidth),
              toggle('lang_zh', languageWords[0], languageSize, { width: 'fill' }),
              toggle('lang_en', languageWords[1], languageSize, { width: 'fill' })
            ]
          },
          toggle('calm', words('calm'), calmSize, { height: 40 }),
          { type: 'space', height: 'fill' },
          {
            type: 'button',
            name: 'close',
            text: words('close'),
            color: theme.accent,
            textColor: theme.onAccent,
            height: 46
          }
        ])
      },
      { state: view, initialFocus: 'close', dismiss: finish, bind }
    );
    return true;
  }

  /**
   * The game's name in the language shown now: its name in that language from `release.json` (or the `title` row of
   * its strings), else the title it was made under. An English credits screen had shown the Chinese title.
   */
  function gameTitle() {
    const named = boot.names && typeof boot.names === 'object' ? boot.names[values.language] : null;
    if (typeof named === 'string' && named.trim()) return named.trim();
    return boot.title ? String(boot.title) : '';
  }

  /** The people and tools that made the game: the `credits` table's rows, the art's makers, the engine. */
  function openCredits() {
    const g = game();
    if (!g || creditsView || typeof g.show !== 'function') return false;
    const wasPaused = holdGame();
    report.creditsOpened += 1;
    report.creditsTitle = gameTitle();
    const table = tables.credits;
    const credited = (Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : [])
      .filter(row => row && (row.name || row.role))
      .slice(0, 10)
      // A row may carry each language's words beside its own (`roleEn`, `nameEn`, `roleZh`, `nameZh`): the credits
      // speak the language the player chose, and a row without them shows `role` and `name`.
      .map(row => {
        const suffix = values.language.charAt(0).toUpperCase() + values.language.slice(1);
        const said = key => String(row[key + suffix] ?? row[key] ?? '');
        return { role: said('role'), name: said('name') };
      });
    if (Array.isArray(boot.artBy) && boot.artBy.length)
      credited.push({ role: words('art'), name: boot.artBy.join('、') });
    report.creditsRows = credited.map(row => [row.role, row.name]);
    const width = cardWidth(460);
    const inner = width - 2 * CARD_PADDING;
    const room = panelRoom().height - 2 * CARD_MARGIN;
    const title = gameTitle() || words('credits');
    const joined = row => (row.role && row.name ? `${row.role}　${row.name}` : row.role || row.name);
    // Each row on a line of its own while every row fits so; else each role, smaller and dimmer, over its name.
    const apart = credited.some(row => row.role && row.name && wordsWidth(joined(row), LINE_WORDS) > inner);
    const line = (text, size, height, color) => {
      const fitted = sizeToFit(text, size, inner);
      return { text, size: fitted, height, ...(color === undefined ? {} : { color }) };
    };
    const lay = spaced => {
      const groups = credited.map(row =>
        apart && row.role && row.name
          ? [
              ...linesToFit(row.role, ROLE_WORDS, inner).map(text => line(text, ROLE_WORDS, 20, dim(theme.onPanel))),
              ...linesToFit(row.name, LINE_WORDS, inner).map(text => line(text, LINE_WORDS, 26))
            ]
          : linesToFit(joined(row), LINE_WORDS, inner).map(text => line(text, LINE_WORDS, 28))
      );
      groups.push(linesToFit(words('madeWith'), LINE_WORDS, inner).map(text => line(text, LINE_WORDS, 28)));
      const parts = [];
      let at = 0;
      groups.forEach((group, index) => {
        if (spaced && index > 0) parts.push({ type: 'space', height: 8 });
        for (const each of group) parts.push({ type: 'text', name: `line${at++}`, align: 'center', ...each });
      });
      return parts;
    };
    // The card holds its lines: a role over its name is spaced from the next row, where the screen has the room.
    const gap = apart ? 6 : 10;
    const tall = parts =>
      2 * CARD_PADDING + 38 + 44 + 12 + parts.reduce((sum, part) => sum + part.height, 0) + (parts.length + 2) * gap;
    let lines = lay(apart);
    if (apart && tall(lines) > room) lines = lay(false);
    const finish = () => {
      closeView(creditsView);
      creditsView = null;
      releaseGame(wasPaused);
    };
    creditsView = g.show(
      {
        label: words('credits'),
        modal: true,
        area: 'screen',
        root: panel(
          width,
          Math.min(Math.max(room, 200), tall(lines)),
          [
            {
              type: 'text',
              name: 'heading',
              text: title,
              size: sizeToFit(title, 26, inner, true),
              bold: true,
              align: 'center',
              height: 38
            },
            ...lines,
            { type: 'space', height: 'fill' },
            {
              type: 'button',
              name: 'close',
              text: words('close'),
              color: theme.accent,
              textColor: theme.onAccent,
              height: 44
            }
          ],
          gap
        )
      },
      { initialFocus: 'close', dismiss: finish, bind: { close: { tap: finish } } }
    );
    return true;
  }

  /**
   * On the game's front (a screen registered with `front`), a row of Wing's buttons along its foot: Continue when a
   * save exists and the screen says how to resume it, then Settings and Credits.
   */
  function front(g) {
    const current = deps.scenes?.()?.current;
    const declared = current ? deps.sceneFront?.(current) : null;
    if (!declared || typeof g?.button !== 'function') return;
    const resume = typeof declared === 'object' && typeof declared.resume === 'function' ? declared.resume : null;
    const items = [
      ...(resume && progress.latest() ? [{ text: words('continue'), tap: () => resume(g, deps.wing?.()) }] : []),
      { text: words('settings'), tap: () => openSettings() },
      { text: words('credits'), tap: () => openCredits() }
    ];
    report.frontItems = items.map(item => item.text);
    // A game with its own front controls must not get a second row while
    // paused before the first update. Use the same policy in exported games.
    if (declared.customControls === true) return;
    const width = runtime.designWidth || 960;
    const height = runtime.designHeight || 540;
    const y = typeof declared === 'object' && Number.isFinite(declared.y) ? declared.y : height - 40;
    const each = Math.min(150, (width - 40) / items.length - 12);
    items.forEach((item, at) => {
      const x = width / 2 + (at - (items.length - 1) / 2) * (each + 12);
      const tap = () => {
        try {
          g.sfx?.play?.('click');
        } catch {}
        item.tap();
      };
      const button = g.button(
        item.text,
        {
          x,
          y,
          width: each,
          height: 44,
          color: at === 0 && resume ? theme.accent : theme.panel,
          textColor: at === 0 && resume ? theme.onAccent : theme.onPanel
        },
        tap
      );
      deps.describeButton?.(button, item.text, tap);
    });
  }

  /** Whether the screen shown now may be paused: one registered with `pause: false`, such as a title, may not. */
  function pausable() {
    const current = deps.scenes?.()?.current;
    if (current && deps.sceneAllows && !deps.sceneAllows(current)) return false;
    return pause.enabled !== false;
  }

  /** Whether Escape or Start is the key of something else now: Wing's own screens, a question or a box of words. */
  function keyTaken(g) {
    return Boolean(deps.autoplay || !g?.keys || pauseView || settingsView || creditsView || g.asking);
  }

  /**
   * A press of Escape or a pad's Start: first to what the screen gave `pause.back`, then the pause menu, unless a modal
   * view of the game's own is open, whose key it is.
   */
  function pressBack() {
    for (const entry of [...backs].reverse()) {
      try {
        if (entry.handler() === true) return;
      } catch (error) {
        runtime.errors?.push(String(error?.message || error));
        return;
      }
    }
    if (deps.modalOpen?.()) return;
    if (pausable()) pause.open();
  }

  /** Whether a key goes to a field the player types in, as the engine leaves such a key to the page. */
  function typingIn(target) {
    return Boolean(
      target?.isContentEditable === true || ['INPUT', 'TEXTAREA', 'SELECT'].includes(String(target?.tagName || ''))
    );
  }

  /** Keeps the key events of Escape until the frame ends, from the first frame on, in a page. */
  function listenForEscape() {
    if (listening) return;
    listening = true;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('keydown', event => {
      if (event?.code === 'Escape' && !event.repeat && escapes.length < 8) escapes.push(event);
    });
  }

  // An exported game pauses itself when the page is hidden or loses focus; the stage inside Wing does not, as the
  // creator clicks the workbench around it all the time.
  if (typeof window !== 'undefined' && window.parent === window && typeof document !== 'undefined') {
    const away = () => {
      if (!deps.autoplay && runtime.rawGame && !pauseView && !settingsView && !creditsView && pausable()) pause.open();
    };
    document.addEventListener?.('visibilitychange', () => {
      if (document.visibilityState === 'hidden') away();
    });
    window.addEventListener?.('blur', away);
  }

  return {
    settings: {
      get values() {
        return { ...values };
      },
      set: setSettings,
      open: () => openSettings(),
      /**
       * Told after each change. Each call is a listener of its own, ended by the function returned or by `signal`,
       * such as the signal of the screen's scope (`wing.scenes.scope.signal`) for a listener of one screen.
       */
      onChange(listener, { signal } = {}) {
        if (typeof listener !== 'function' || signal?.aborted) return () => {};
        const entry = (next, change) => listener(next, change);
        listeners.add(entry);
        const stop = () => {
          listeners.delete(entry);
          signal?.removeEventListener?.('abort', stop);
        };
        signal?.addEventListener?.('abort', stop, { once: true });
        return stop;
      }
    },
    text,
    invalidateStrings() {
      indexed = null;
    },
    get language() {
      return values.language;
    },
    progress,
    pause,
    credits: openCredits,
    theme(next = {}) {
      for (const key of ['panel', 'accent', 'onAccent', 'onPanel'])
        if (Number.isFinite(next[key])) theme[key] = next[key];
      return { ...theme };
    },
    /** After each setup of the game: the settings on it again, and the pause button where the game asked for one. */
    afterSetup(g, options = {}) {
      apply();
      if (options.pauseButton && typeof g?.button === 'function' && !deps.autoplay && pausable()) {
        const at = typeof options.pauseButton === 'object' ? options.pauseButton : {};
        const width = runtime.designWidth || 960;
        const paused = () => pause.open();
        const button = g.button(
          'II',
          { x: at.x ?? width - 36, y: at.y ?? 36, width: 48, height: 48, color: theme.panel, textColor: theme.onPanel },
          paused
        );
        // The corner of a mini-game that fills the whole window is under the platform's own button.
        if (runtime.wholeWindow)
          g.pin?.(button, {
            ...(at.x === undefined ? { right: 12 } : {}),
            ...(at.y === undefined ? { top: 12 } : {})
          });
        deps.describeButton?.(button, words('paused'), paused);
      }
      front(g);
    },
    /**
     * Each frame, before the game's update: Escape or a pad's Start goes first to what the screen gave `pause.back`,
     * then opens the pause menu, unless a question, a box of words or a modal view of the game's own is open, whose
     * key it is.
     */
    watch(g) {
      if (keyTaken(g)) return;
      let pressed = false;
      try {
        pressed = g.keys.pressed('escape', 'pad:start');
      } catch {}
      if (pressed) pressBack();
    },
    /**
     * At the end of each frame. Where the game's update ran (`updated`), `watch` had the frame's presses. Where it did
     * not, as during a hit stop or while `timeScale` is 0, a press of Escape or Start goes where `watch` sends one: an
     * Escape no view took, or a key first held this frame. It does not while the game is paused, by the game or by the
     * stage, or while a screen is being set up (`ready` false), as the game's update would not run then either.
     */
    frameEnded(g, { updated = false, ready = true } = {}) {
      listenForEscape();
      const latched = escapes.splice(0).some(event => !event.defaultPrevented && !typingIn(event.target));
      const held = { escape: false, start: false };
      try {
        held.escape = Boolean(g?.keys?.down('escape'));
        held.start = Boolean(g?.keys?.down('pad:start'));
      } catch {}
      const pressed = latched || (held.escape && !heldAtFrameEnd.escape) || (held.start && !heldAtFrameEnd.start);
      Object.assign(heldAtFrameEnd, held);
      if (!pressed || updated || !ready || g?.paused || keyTaken(g)) return;
      if (
        runtime.pausedByStudio ||
        runtime.hubVisible ||
        runtime.modalPaused ||
        runtime.shellPaused ||
        runtime.replaying
      )
        return;
      pressBack();
    },
    /**
     * A screen begins: what the screen before it gave the pause menu ends with it (its items, its handlers of Escape,
     * a pause turned off while an overlay was open), and Wing's own screens, which the restart took away, are closed.
     */
    beginScreen() {
      pauseItems = [];
      backs.length = 0;
      pause.enabled = true;
      pauseView = null;
      settingsView = null;
      creditsView = null;
      runtime.shellPaused = false;
    },
    get blocking() {
      return Boolean(pauseView || settingsView || creditsView);
    },
    report() {
      return {
        settings: { ...values },
        settingsOpened: report.settingsOpened,
        pauseOpened: report.pauseOpened,
        creditsOpened: report.creditsOpened,
        languageChanges: report.languageChanges,
        textCalls: report.textCalls,
        missingText: [...report.missingText].slice(0, 40),
        untranslated: [...report.untranslated].slice(0, 40),
        saves: report.saves,
        loads: report.loads,
        slots: progress.list().map(entry => entry.slot),
        frontItems: [...report.frontItems],
        pauseItems: pauseItems.map(item => (item.leave ? `${item.text} (leave)` : item.text)),
        backHandlers: backs.length,
        creditsTitle: report.creditsTitle,
        creditsRows: report.creditsRows.map(row => [...row]),
        language: values.language,
        problems: [...problems]
      };
    }
  };
}

/** A semantic tree from the engine, or null where the bundle has none. */
function wingSemanticsTree(kit) {
  try {
    return typeof kit?.createUiSemantics === 'function' ? kit.createUiSemantics({ maxNodes: 1024 }) : null;
  } catch {
    return null;
  }
}

/**
 * Lays the tree over the canvas as elements assistive technology reads, in a browser page; null in a mini-game, which
 * has no page, or where the canvas cannot be projected. It follows the stage as the screen changes.
 */
function projectSemantics(kit, game, semantics, label, runtime) {
  // Keep the game semantics tree, but never project browser controls onto a mini-game's DOM shim.
  if (typeof globalThis !== 'undefined' && globalThis.__WING_WEAPP_MAIN_CANVAS__) return null;
  if (!semantics || typeof kit?.createBrowserSemantics !== 'function' || typeof document === 'undefined') return null;
  try {
    const frame = game.browser?.frame;
    const projection = kit.createBrowserSemantics({
      semantics,
      canvas: game.canvas,
      width: frame?.width || runtime.designWidth || 960,
      height: frame?.height || runtime.designHeight || 540,
      ...(label ? { label: String(label) } : {}),
      onError: error => runtime.warnings?.push(`semantics: ${error?.message || error}`)
    });
    game.browser?.onScreenChange?.(() => {
      try {
        projection.sync(game.browser.frame);
      } catch {}
    });
    return projection;
  } catch (error) {
    runtime.warnings?.push(`semantics: ${error?.message || error}`);
    return null;
  }
}

/** The host of a mini-game, WeChat's or Douyin's, or null in a page. */
function miniGameHost() {
  if (typeof wx !== 'undefined' && wx) return wx;
  if (typeof tt !== 'undefined' && tt) return tt;
  return null;
}

/** Whether the game runs as exported, with its boot in its page or package, rather than on Wing's stage. */
function exportedGame() {
  const scopes = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    // A mini-game's own global, where its game.js puts the boot.
    typeof GameGlobal !== 'undefined' ? GameGlobal : null
  ];
  return scopes.some(scope => Boolean(scope?.__WING_INLINE_BOOT__));
}

/**
 * What the page begins to play, told to `pageSounds.listener` for the music a playtest counts: a game may play its music
 * through the engine's `game.music`, a mixer of its own (`createBrowserAudio`), Web Audio of its own or an element of the
 * page, and Wing had seen only the first. Each Web Audio buffer source that starts and each media element told to play
 * is told after the call, which is made with its own receiver and arguments and keeps its result or its error. Only on
 * Wing's stage, where playtests run, and once a page: an exported game's page is left as it is.
 */
const pageSounds = { listener: null, observed: null };

/** Tells `listener` what the page begins to play from now on; whether that is heard on this page. */
function observePageSounds(listener) {
  pageSounds.listener = listener;
  if (pageSounds.observed !== null) return pageSounds.observed;
  pageSounds.observed = false;
  if (typeof window === 'undefined' || exportedGame()) return false;
  const after = (prototype, name, tell) => {
    // The prototype that holds the method: a buffer source's `start` may be its own or its scheduled source's.
    let owner = prototype;
    while (owner && !Object.prototype.hasOwnProperty.call(owner, name)) owner = Object.getPrototypeOf(owner);
    const property = owner ? Object.getOwnPropertyDescriptor(owner, name) : null;
    if (!property || typeof property.value !== 'function' || !property.configurable) return false;
    const original = property.value;
    const observed = {
      [name](...args) {
        const result = original.apply(this, args);
        try {
          tell(this);
        } catch {}
        return result;
      }
    }[name];
    Object.defineProperty(owner, name, { ...property, value: observed });
    return true;
  };
  const Source = globalThis.AudioBufferSourceNode;
  const sources = after(Source?.prototype, 'start', node => {
    if (node instanceof Source) pageSounds.listener?.source(node);
  });
  const elements = after(globalThis.HTMLMediaElement?.prototype, 'play', element =>
    pageSounds.listener?.element(element)
  );
  pageSounds.observed = sources || elements;
  return pageSounds.observed;
}

/** A tracked moment's details as a report carries them: a few plain values, strings cut short. */
function plainProps(props) {
  const out = {};
  if (!props || typeof props !== 'object') return out;
  for (const [key, value] of Object.entries(props).slice(0, 20)) {
    if (typeof value === 'number' && Number.isFinite(value)) out[key.slice(0, 40)] = value;
    else if (typeof value === 'boolean') out[key.slice(0, 40)] = value;
    else if (typeof value === 'string') out[key.slice(0, 40)] = value.slice(0, 200);
  }
  return out;
}

const LIVE_BATCH = 20;
const LIVE_EVERY_MS = 15000;
const LIVE_KEPT = 200;

/**
 * What an exported game tells its maker once players play it, when its release gives an address (`boot.analytics`):
 * the moments the game tracks with `wing.commercial.track`, the screens players reach and the errors that stop the
 * game, each with an anonymous id of the session and the game's version. Sent in batches as text, by `sendBeacon` in a
 * page and by `request` in a mini-game. Wing's own stage has no address and sends nothing.
 */
function createLiveReport(boot) {
  const url =
    typeof boot?.analytics?.url === 'string' && /^https?:\/\//.test(boot.analytics.url) ? boot.analytics.url : '';
  const sent = [];
  if (!url) return { on: false, url: '', track() {}, flush() {}, sent };
  const host = miniGameHost();
  const session = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const queue = [];
  let timer = null;
  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (!queue.length) return;
    const body = JSON.stringify({
      game: String(boot.projectId || ''),
      version: String(boot.version || ''),
      session,
      events: queue.splice(0, queue.length)
    });
    sent.push(body.length);
    try {
      if (host && typeof host.request === 'function') {
        host.request({ url, method: 'POST', data: body, header: { 'content-type': 'text/plain' } });
      } else if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(url, body);
      } else if (typeof fetch === 'function') {
        fetch(url, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {});
      }
    } catch {}
  };
  const track = (event, props) => {
    queue.push({ event: String(event || '').slice(0, 64), props: plainProps(props), at: Date.now() });
    if (queue.length > LIVE_KEPT) queue.splice(0, queue.length - LIVE_KEPT);
    if (queue.length >= LIVE_BATCH) flush();
    else if (!timer) timer = setTimeout(flush, LIVE_EVERY_MS);
  };
  const leave = () => {
    track('session_end', {});
    flush();
  };
  try {
    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', leave);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') flush();
        });
      }
    }
    if (host && typeof host.onHide === 'function') host.onHide(leave);
  } catch {}
  return { on: true, url, track, flush, sent };
}

const CRASH_WORDS = {
  zh: { title: '游戏出了点问题', body: '你的存档和设置都还在。重新开始就能接着玩。', retry: '重新开始' },
  en: {
    title: 'Something went wrong',
    body: 'Your saves and settings are safe. Start again to play on.',
    retry: 'Start again'
  }
};

/**
 * What a player of an exported game sees when an error stops it, instead of a picture that no longer moves: that
 * their saves are safe, and a way to start again. A page reloads; a mini-game shows its host's dialog and asks the
 * host to restart it. A mini-game's adapter only imitates a page, so a mini-game never draws one. Shown once, and
 * nothing it does throws: a screen that throws would be a second error.
 */
function showCrashScreen(language) {
  const words = CRASH_WORDS[language === 'en' ? 'en' : 'zh'];
  const host = miniGameHost();
  if (host) {
    if (typeof host.showModal !== 'function') return null;
    try {
      host.showModal({
        title: words.title,
        content: words.body,
        showCancel: false,
        confirmText: words.retry,
        success() {
          try {
            if (typeof host.restartMiniProgram === 'function') host.restartMiniProgram({});
          } catch {}
        }
      });
    } catch {}
    return 'modal';
  }
  try {
    return crashPage(words);
  } catch {
    return null;
  }
}

/** The crash screen of a page, laid over the game. */
function crashPage(words) {
  if (typeof document === 'undefined' || !document.body) return null;
  if (document.getElementById('wing-crash-screen')) return 'page';
  const veil = document.createElement('div');
  veil.id = 'wing-crash-screen';
  veil.setAttribute('role', 'alertdialog');
  veil.setAttribute('aria-labelledby', 'wing-crash-title');
  veil.style.cssText = [
    'position:fixed;inset:0;z-index:60;display:flex;align-items:center;justify-content:center;padding:24px',
    'background:rgba(5,8,15,0.86);font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'
  ].join(';');
  const card = document.createElement('div');
  card.style.cssText = [
    'max-width:420px;width:100%;padding:22px 24px;border-radius:16px;text-align:center;color:#f8fafc',
    'background:#111827;border:1px solid rgba(148,163,184,0.35);display:flex;flex-direction:column;gap:12px'
  ].join(';');
  const title = document.createElement('div');
  title.id = 'wing-crash-title';
  title.textContent = words.title;
  title.style.cssText = 'font-size:18px;font-weight:700';
  const body = document.createElement('div');
  body.textContent = words.body;
  body.style.cssText = 'font-size:14px;line-height:1.5;color:#cbd5e1';
  const retry = document.createElement('button');
  retry.type = 'button';
  retry.textContent = words.retry;
  retry.style.cssText =
    'margin-top:4px;padding:12px 16px;border-radius:12px;border:0;background:#f59e0b;color:#111827;font-size:16px;font-weight:700;cursor:pointer';
  retry.onclick = () => {
    try {
      window.location.reload();
    } catch {}
  };
  card.appendChild(title);
  card.appendChild(body);
  card.appendChild(retry);
  veil.appendChild(card);
  document.body.appendChild(veil);
  try {
    retry.focus();
  } catch {}
  return 'page';
}

/**
 * What an exported game does when an error stops it: the report is told and sent at once, and the player sees the
 * crash screen. On Wing's stage the error goes to the workbench alone.
 */
function gameStopped(ctrl, error) {
  if (!exportedGame()) return;
  const message = String(error?.message || error).slice(0, 300);
  const stack = String(error?.stack || '')
    .split('\n')
    .slice(0, 6)
    .join('\n')
    .slice(0, 800);
  try {
    ctrl.live.track('error', { message, stack, screen: ctrl.wing.scenes?.current || '' });
    ctrl.live.flush();
    ctrl.runtime.crashShown = showCrashScreen(ctrl.wing.language);
  } catch {}
}

function tableRows(sheet) {
  return Array.isArray(sheet) ? sheet : sheet?.rows;
}

/**
 * Games keep the array, individual rows and even nested values from setup. Retain those references on a live
 * patch. Unique ids follow a row through a reorder. A list without unique ids uses positions.
 */
function updateTableValue(previous, next) {
  if (
    !next ||
    typeof next !== 'object' ||
    !Object.isExtensible(previous) ||
    Array.isArray(previous) !== Array.isArray(next)
  )
    return next;
  if (Array.isArray(next)) {
    const byId = new Map();
    for (const row of previous) {
      if (row?.id != null) byId.set(row.id, byId.has(row.id) ? null : row);
    }
    for (let i = 0; i < next.length; i++) {
      const id = next[i]?.id;
      const prior = id == null || byId.get(id) === null ? previous[i] : byId.get(id);
      if (byId.get(id)) byId.delete(id);
      previous[i] = updateTableValue(prior, next[i]);
    }
    previous.length = next.length;
  } else {
    if (previous.id !== next.id) return next;
    for (const key of Object.keys(previous)) {
      if (Object.hasOwn(next, key)) next[key] = updateTableValue(previous[key], next[key]);
      else delete previous[key];
    }
    Object.defineProperties(previous, Object.getOwnPropertyDescriptors(next));
  }
  return previous;
}

/**
 * The studio records game actions at the rules' own fixed step. The game supplies the
 * serializable state before an action, and restores it into a private simulation. A
 * keyboard sample alone can neither recover that state nor express every game action.
 */
function stageReplay(runtime, currentScene, report) {
  const maxBytes = 512 * 1024;
  let binding = null,
    playing = null;
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const validName = value => typeof value === 'string' && value.length > 0 && value.length <= 256;
  const validStep = value => Number.isFinite(value) && value >= 1 / 240 && value <= 1;

  // Each string is detached from the game's mutable board. Never let a circular,
  // invalid or unexpectedly large record interfere with a live update.
  function encode(value, limit) {
    if (!object(value)) throw Error('记录缺失');
    const json = JSON.stringify(value, (key, v) => {
      if (
        key === '__proto__' ||
        key === 'constructor' ||
        key === 'prototype' ||
        typeof v === 'function' ||
        typeof v === 'symbol' ||
        (typeof v === 'number' && !Number.isFinite(v))
      )
        throw Error('记录无效');
      return v;
    });
    if (json.length > limit || (json.length * 3 > limit && new TextEncoder().encode(json).length > limit))
      throw Error('记录太大');
    return json;
  }

  // Object key order can differ after a save schema reconstructs a board.
  // Keep numeric and array order comparisons exact.
  function sameState(a, b) {
    if (a === b) return true;
    if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b))
      return false;
    const keys = Object.keys(a);
    return (
      keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && sameState(a[key], b[key]))
    );
  }

  function bind(adapter) {
    if (!adapter || !validName(adapter.id) || !validStep(adapter.stepSeconds))
      throw Error('回放需要场景版本和固定步长');
    forget();
    const entry = { adapter, scene: currentScene(), batches: [], count: 0, size: 0 };
    binding = entry;
    // One checkpoint per second at most 60 steps apart. Evict whole batches
    // so the first remaining action always has a valid starting point.
    const stride = Math.min(60, Math.max(1, Math.round(1 / adapter.stepSeconds)));
    return intent => {
      if (binding !== entry || runtime.replaying) return;
      try {
        let batch = entry.batches.at(-1);
        if (!batch || batch.actions.length >= stride) {
          const checkpoint = encode(adapter.capture(), 150 * 1024);
          batch = { checkpoint, actions: [], size: checkpoint.length };
          entry.batches.push(batch);
          entry.size += batch.size;
        }
        const action = encode(intent, 4096);
        batch.actions.push(action);
        batch.size += action.length;
        entry.size += action.length;
        entry.count++;
        while (entry.count > RING_FRAMES || entry.size > 1024 * 1024) {
          const first = entry.batches.shift();
          entry.count -= first.actions.length;
          entry.size -= first.size;
        }
      } catch {
        // A gap invalidates the preceding actions. The next step can start again.
        entry.batches.length = 0;
        entry.count = entry.size = 0;
      }
    };
  }

  function capture(seconds = 5) {
    const entry = binding;
    if (
      !entry?.count ||
      !validName(entry.scene) ||
      runtime.replaying ||
      entry.scene !== currentScene() ||
      !Number.isFinite(seconds) ||
      seconds <= 0
    )
      return null;
    try {
      const { adapter, scene, batches } = entry;
      const count = Math.max(1, Math.round(Math.min(15, seconds) / adapter.stepSeconds));
      let skip = Math.max(0, entry.count - count),
        start = 0;
      while (skip >= batches[start].actions.length) skip -= batches[start++].actions.length;
      const clip = {
        version: 1,
        projectId: runtime.projectId,
        id: adapter.id,
        scene,
        stepSeconds: adapter.stepSeconds,
        checkpoint: JSON.parse(batches[start].checkpoint),
        actions: batches.slice(start).flatMap(batch => batch.actions.map(text => JSON.parse(text))),
        skip,
        expected: JSON.parse(encode(adapter.capture(), 150 * 1024))
      };
      return JSON.parse(encode(clip, maxBytes));
    } catch {
      return null;
    }
  }

  function reject(reason) {
    report('replay-unavailable', { reason, paused: runtime.pausedByStudio });
    return null;
  }

  function start(seconds, submitted) {
    if (runtime.replaying || runtime.shellPaused || runtime.modalPaused || runtime.rawGame?.paused)
      return reject('请先结束当前回放或关闭游戏内的暂停菜单。');
    if (submitted?.scene && submitted.scene !== currentScene()) return reject('请先进入录制时的关卡，再复看这段操作。');
    if (!binding || binding.scene !== currentScene())
      return reject('当前场景没有可恢复的规则记录，可以查看时间线截图。');
    const { adapter, scene } = binding;
    const clip = submitted === undefined ? capture(seconds) : submitted;
    if (!clip) return reject('尚未录到可恢复的动作，请在场景内试玩后再试。');
    if (
      clip.version !== 1 ||
      clip.projectId !== runtime.projectId ||
      clip.id !== adapter.id ||
      clip.scene !== scene ||
      clip.stepSeconds !== adapter.stepSeconds
    )
      return reject('游戏、场景或回放版本不匹配，请先进入录制时的关卡。');
    if (
      !Array.isArray(clip.actions) ||
      clip.actions.length > RING_FRAMES ||
      !clip.actions.every(object) ||
      !Number.isInteger(clip.skip) ||
      clip.skip < 0 ||
      clip.skip >= clip.actions.length ||
      clip.skip >= 60 ||
      clip.actions.length - clip.skip > Math.round(15 / adapter.stepSeconds) ||
      !object(clip.checkpoint) ||
      !object(clip.expected)
    )
      return reject('回放记录不完整。');
    let restored = false;
    try {
      const packet = JSON.parse(encode(clip, maxBytes));
      const expected = JSON.parse(encode(packet.expected, 150 * 1024));
      // Only the prefix back to the nearest checkpoint needs to run offscreen.
      // Copy the actions too, so a game cannot change the packet sent to a comparison.
      const actions = packet.actions.map(action => JSON.parse(encode(action, 4096)));
      const copy = adapter.restore(JSON.parse(encode(packet.checkpoint, 150 * 1024)));
      if (copy == null) throw Error('无法还原起点');
      restored = true;
      for (let i = 0; i < packet.skip; i++) adapter.advance(copy, actions[i]);
      playing = {
        adapter,
        copy,
        actions,
        expected,
        cursor: packet.skip,
        frames: actions.length - packet.skip,
        time: 0
      };
      runtime.replaying = true;
      if (runtime.retainPausedFrame) runtime.rawGame?.invalidate?.();
      report('replay-started', { frames: playing.frames });
      return packet;
    } catch {
      if (restored)
        try {
          adapter.finish?.();
        } catch {}
      return reject('无法读取这个关卡的回放起点或动作。');
    }
  }

  function finish(cancelled = false, error = false) {
    const p = playing;
    if (!p) return;
    playing = null;
    let matched = null;
    try {
      if (!cancelled && !error)
        matched = sameState(JSON.parse(encode(p.adapter.capture(p.copy), 150 * 1024)), p.expected);
    } catch {
      error = true;
    }
    try {
      p.adapter.finish?.();
    } catch {
      error = true;
    }
    runtime.replaying = false;
    if (runtime.retainPausedFrame) runtime.rawGame?.invalidate?.();
    if (error) reject('回放中断，已停止模拟。');
    else report('replay-finished', { frames: p.frames, cancelled, matched, paused: runtime.pausedByStudio });
  }

  function advance(dt) {
    const p = playing;
    if (!p) return false;
    // Leave the final pose visible for a frame before restoring the live view.
    if (p.cursor === p.actions.length) {
      finish();
      return true;
    }
    const step = p.adapter.stepSeconds;
    const scale = runtime.rawGame?.timeScale;
    p.time += Math.min(0.1, Math.max(0, dt) / (scale > 0 ? scale : 1));
    try {
      while (p.time + 1e-9 >= step && p.cursor < p.actions.length && playing === p) {
        p.time -= step;
        const events = p.adapter.advance(p.copy, p.actions[p.cursor++]);
        p.adapter.draw(p.copy, step, events);
      }
    } catch {
      finish(false, true);
    }
    return true;
  }
  function forget() {
    finish(true);
    binding = null;
  }
  return { game: { bind }, capture, start, advance, forget, cancel: () => finish(true) };
}

// The optional display entry must belong to the very same bundle as play(). Never import a second Engine.
function createRetroDisplay(game, kit) {
  const records = new Map();
  const groups = new Map();
  const sortable = ['setSortableChildren', 'setZIndex', 'getZIndex', 'getDrawOrder', 'getDrawOrderStatus'].every(
    key => typeof kit?.[key] === 'function'
  );
  let queue = Promise.resolve();
  let previews = 0,
    pixels = 0,
    masks = 0,
    maskPixels = 0;
  let depthParents;
  const unsupported = reason => ({ available: false, state: 'unsupported', reason });
  const capability = (widget, present, reason) =>
    !widget
      ? unsupported('widget-only')
      : !present
        ? unsupported('display-module')
        : reason
          ? unsupported(reason)
          : { available: true, state: 'off' };
  const failed = error => {
    const reason = typeof error?.code === 'string' ? error.code : 'render-target';
    return reason === 'RENDER_TARGET_UNSUPPORTED' ? unsupported(reason) : { available: true, state: 'error', reason };
  };

  function capabilities(spec) {
    const g = game();
    const host = !g?.engine || !g.scope ? 'host' : undefined;
    const draw = typeof kit?.createRenderTexture2D === 'function';
    const button = ['scale9-btn', 'currency-bar', 'hp-bar'].includes(spec?.kind) && !spec.dataKey;
    return {
      observeDisplay: capability(spec, typeof kit?.observeDisplay === 'function'),
      zIndex: capability(spec, sortable),
      cacheAsBitmap: capability(spec, typeof kit?.cacheAsBitmap === 'function', host),
      renderTexture: capability(spec, draw, host || (typeof document === 'undefined' ? 'canvas' : undefined)),
      pixelHit: capability(
        spec,
        draw && typeof kit?.createPixelHitMask === 'function' && typeof kit?.enablePixelHit === 'function',
        !button ? 'button-only' : host || (!g?.onTap || !g.browser?.pointer ? 'pointer' : undefined)
      )
    };
  }

  function spawn(spec, widgets, layer = game().ui) {
    const g = game();
    const display = capabilities(spec);
    const record = { display };
    // Sorting the game's entire ui layer would also reorder the game's own controls. Only our siblings share a group.
    let parent = layer;
    if (sortable && !depthParents) {
      depthParents = new Set(widgets.filter(item => Number.isFinite(item.zIndex)).map(item => item.parentId ?? null));
    }
    if (layer && depthParents?.has(spec.parentId ?? null)) {
      try {
        if (!groups.has(layer)) {
          const group = g.sprite(undefined, layer);
          try {
            kit.setSortableChildren(group, true);
          } catch (error) {
            g.remove(group);
            throw error;
          }
          groups.set(layer, group);
        }
        parent = record.group = groups.get(layer);
      } catch (error) {
        display.zIndex = failed(error);
      }
    }
    let node;
    if (spec.observeDisplay && display.observeDisplay.available) {
      // Subscribe before the first addChild, otherwise the initial notifications would be lost.
      const detached = typeof kit.Sprite === 'function' && g.scope?.use && parent?.addChild;
      node = detached ? g.scope.use(new kit.Sprite()) : g.sprite(undefined, parent);
      const log = { available: true, state: 'active', count: 0, events: [] };
      const note = ({ kind }) => {
        log.last = kind;
        log.count++;
        if (log.events.length === 8) log.events.shift();
        log.events.push(kind);
        if (kind === 'disposed') log.state = 'disposed';
      };
      try {
        record.stop = kit.observeDisplay(node, {
          attached: note,
          detached: note,
          addedToStage: note,
          removedFromStage: note,
          disposed: note
        });
        display.observeDisplay = log;
      } catch (error) {
        display.observeDisplay = failed(error);
      }
      if (detached) parent.addChild(node);
    } else node = g.sprite(undefined, parent);
    records.set(node, record);
    if (record.group) {
      try {
        kit.setZIndex(node, spec.zIndex ?? 0);
        display.zIndex = { available: true, state: 'active' };
      } catch (error) {
        display.zIndex = failed(error);
      }
    } else if (Number.isFinite(spec.zIndex) && !sortable) {
      // On earlier bundles Wing mounted the siblings in stable depth order.
      display.zIndex = { available: false, state: 'fallback', reason: 'authored-order', value: spec.zIndex };
    }
    return node;
  }

  // A button uses centered coordinates, whereas a local Engine mask starts at (0,0). Pick the shifted child
  // and let its tap bubble to the original button. A rectangle on the parent must not eat transparent corners.
  function bindMask(node, record, rect, width, height, rgba) {
    const bits = new Uint8Array(Math.ceil((width * height) / 8));
    for (let i = 0; i < width * height; i++) if (rgba[4 * i + 3]) bits[i >> 3] |= 1 << (i & 7);
    const mask = kit.createPixelHitMask({ width, height, bits });
    const child = game().sprite(undefined, node);
    try {
      child.x = rect.x;
      child.y = rect.y;
      const binding = kit.enablePixelHit(child, { mask });
      if (binding.state !== 'ready') throw { code: binding.reason || 'HIT_TEST_PIXEL_UNAVAILABLE' };
      child.touchEnabled = true;
      record.binding = binding;
      record.hitLayer = child;
      record.touch = node.touchEnabled;
      node.touchEnabled = false;
      record.display.pixelHit = { available: true, state: binding.state, bytes: mask.byteLength };
    } catch (error) {
      child.dispose();
      throw error;
    }
  }

  function picture(width, height, rgba) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw { code: 'canvas' };
    const image = ctx.createImageData(width, height);
    image.data.set(rgba);
    ctx.putImageData(image, 0, 0);
    return canvas.toDataURL('image/png');
  }

  // An offscreen cross-origin preview can stop receiving animation frames. Never hold
  // the inspector's render queue indefinitely while editing beneath a narrow stage.
  function presentationTick() {
    return new Promise(resolve => {
      const frame = requestAnimationFrame(() => {
        clearTimeout(timer);
        resolve();
      });
      const timer = setTimeout(() => {
        cancelAnimationFrame(frame);
        resolve();
      }, 150);
    });
  }

  // Animation frames can keep arriving while the GPU is still working through the same full queue.
  // Wait for the submitted frames, with the same bound as a presentation tick if the canvas goes offscreen.
  async function waitForCapacity(host) {
    if (!host?.whenIdle || !host.getStatus?.().pendingFrames) return presentationTick();
    let timer;
    try {
      await Promise.race([
        host.whenIdle(),
        new Promise(resolve => {
          timer = setTimeout(resolve, 150);
        })
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  // Read back at most once per requested feature and mount. Serialize targets and release each after export.
  function capture(node, record, source, rect, key, scale) {
    const live = () => records.get(node) === record && !node.isDisposed;
    record.display[key] = { available: true, state: 'pending' };
    queue = queue
      .then(async () => {
        if (!live()) return;
        const g = game();
        const target = (record.target = kit.createRenderTexture2D(g.engine, g.scope));
        try {
          // Retry only an explicit busy response, with a hard limit. Any other error belongs in the inspector.
          for (let attempt = 0; ; attempt++) {
            try {
              await target.draw(source, { rect, scale });
              break;
            } catch (error) {
              if (
                attempt >= 5 ||
                !['WEBGL2_BACKPRESSURE', 'WEBGPU_BACKPRESSURE'].includes(error?.code) ||
                typeof requestAnimationFrame !== 'function'
              )
                throw error;
              await waitForCapacity(g.browser?.host);
              if (!live()) return;
            }
          }
          if (!live()) return;
          const rgba = await target.readPixels();
          if (!live()) return;
          const { width, height, revision } = target;
          if (key === 'pixelHit') bindMask(node, record, rect, width, height, rgba);
          else
            record.display.renderTexture = {
              available: true,
              state: 'ready',
              width,
              height,
              revision,
              picture: picture(width, height, rgba)
            };
        } finally {
          record.target = null;
          target.dispose();
        }
      })
      .catch(error => {
        if (live()) record.display[key] = failed(error);
      });
  }

  function apply(node, spec) {
    const record = records.get(node);
    const { display } = record;
    const g = game();
    if (spec.cacheAsBitmap && display.cacheAsBitmap.available) {
      try {
        record.cache = kit.cacheAsBitmap(g.engine, g.scope, node);
      } catch (error) {
        display.cacheAsBitmap = failed(error);
      }
    }
    const { width, height } = spec;
    const rect = { x: -width / 2, y: -height / 2, width, height };
    if (spec.pixelHit && display.pixelHit.available) {
      const area = Math.ceil(width) * Math.ceil(height);
      if (!node.touchEnabled || !node.numChildren) display.pixelHit = unsupported('pointer');
      else if (width > 2048 || height > 2048 || masks >= 32 || maskPixels + area > 1048576)
        display.pixelHit = unsupported('budget');
      else {
        masks++;
        maskPixels += area;
        // Only the static backing art determines the hit silhouette. Text, badges and child controls can change.
        capture(node, record, node.getChildAt(0), rect, 'pixelHit', 1);
      }
    }
    if (spec.renderTexture && display.renderTexture.available) {
      const scale = Math.min(1, 384 / Math.max(width, height));
      const area = Math.ceil(width * scale) * Math.ceil(height * scale);
      if (previews >= 16 || pixels + area > 1048576) display.renderTexture = unsupported('budget');
      else {
        previews++;
        pixels += area;
        record.preview = { rect, scale };
        display.renderTexture = { available: true, state: 'pending' };
      }
    }
  }

  function finish() {
    // Preview snapshots belong to the inspector. Normal play only needs the hit masks.
    let presenting = false;
    for (const [node, record] of records) {
      if (!record.preview) continue;
      if (!presenting && typeof requestAnimationFrame === 'function') {
        // Give text its first presentation before taking the local picture, including in a paused draft.
        presenting = true;
        queue = queue.then(() => {
          if (!records.has(node)) return;
          game().invalidate?.();
          return presentationTick().then(presentationTick);
        });
      }
      const { rect, scale } = record.preview;
      record.preview = null;
      capture(node, record, node, rect, 'renderTexture', scale);
    }
    return queue;
  }

  function index(node) {
    const group = records.get(node)?.group;
    if (group && group === node.parent) {
      try {
        return kit.getDrawOrder(group).indexOf(node);
      } catch {}
    }
    return node.parent.getChildIndex(node);
  }

  function frame(node) {
    const record = records.get(node);
    if (!record) return { display: capabilities() };
    const display = { ...record.display };
    const { cache, binding, group } = record;
    if (cache) {
      const { state, reason, hits, rebuilds } = cache;
      display.cacheAsBitmap = { available: reason !== 'unsupported', state, reason, hits, rebuilds };
    }
    if (binding) display.pixelHit = { ...display.pixelHit, state: binding.state, reason: binding.reason };
    if (record.stop) display.observeDisplay = { ...display.observeDisplay, events: [...display.observeDisplay.events] };
    if (group && display.zIndex.state === 'active') {
      try {
        const value = kit.getZIndex(node);
        const position = index(node);
        const { enabled, sorts, sortedChildren } = kit.getDrawOrderStatus(group);
        display.zIndex = {
          available: enabled,
          state: enabled ? 'active' : 'off',
          value,
          index: position,
          sorts,
          sortedChildren
        };
      } catch (error) {
        display.zIndex = failed(error);
      }
    } else if (display.zIndex.state === 'fallback' && node.parent)
      display.zIndex = { ...display.zIndex, index: index(node) };
    return { display };
  }

  function hit(node, x, y) {
    const layer = records.get(node)?.hitLayer;
    if (!layer) return undefined;
    try {
      const g = game();
      const point = g.ui?.localToGlobal?.(x, y) ?? g.toStage(x, y);
      return g.browser.stage.hitTest(point.x, point.y) === layer;
    } catch {
      return false;
    }
  }

  function remove(node) {
    const record = records.get(node);
    if (!record) return;
    records.delete(node);
    record.stop?.();
    record.target?.dispose();
    record.cache?.dispose();
    record.binding?.dispose();
    if (record.hitLayer) {
      if (!record.hitLayer.isDisposed) record.hitLayer.dispose();
      if (!node.isDisposed) node.touchEnabled = record.touch;
    }
  }

  function dispose() {
    for (const node of records.keys()) remove(node);
    for (const group of groups.values()) if (!group.isDisposed && group.parent) game().remove(group);
    groups.clear();
    queue = Promise.resolve();
    depthParents = undefined;
    previews = pixels = masks = maskPixels = 0;
  }

  // Bring a live modal above the authored range [-99999, 99999]. Reordering children
  // alone cannot win against a higher zIndex in a sortable display group.
  function modal(node, spec, raised) {
    if (records.get(node)?.group) kit.setZIndex(node, raised ? 100000 : (spec.zIndex ?? 0));
    if (raised) game().toFront?.(node);
  }
  return { spawn, apply, finish, frame, index, hit, remove, dispose, modal };
}

function createWingController(mode, initialConfig, kit = null) {
  const projectId =
    initialConfig.projectId ||
    (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('project') : '') ||
    'default';
  const assetBase = initialConfig.assetBase === './' ? './' : `/games-live/${encodeURIComponent(projectId)}/`;
  // A game may still use a pinned engine predating support for PNG manifests.
  // Only route image reads of this project's own assets, never other origins or raw fetches.
  const textureFiles = initialConfig.textureFiles;
  const previewTextures = initialConfig.previewTextures === true;
  function textureAddress(url) {
    if (typeof url !== 'string' || (!previewTextures && !textureFiles) || !url.includes('assets/')) return url;
    const prefix = '/games-live/' + encodeURIComponent(projectId) + '/';
    let rel = url.startsWith(prefix) ? url.slice(prefix.length) : url.replace(/^\.\//, '');
    if (/^https?:\/\//i.test(url)) {
      try {
        const target = new URL(url),
          page = new URL(location.href);
        const root = previewTextures ? prefix : new URL('./', page).pathname;
        if (target.origin !== page.origin || target.username || target.password || !target.pathname.startsWith(root))
          return url;
        rel = target.pathname.slice(root.length) + target.search + target.hash;
      } catch {
        return url;
      }
    }
    const name = rel.split(/[?#]/, 1)[0];
    if (!/^assets\/.+\.png$/i.test(name)) return url;
    let file;
    try {
      file = decodeURIComponent(name);
    } catch {
      return url;
    }
    if (file.includes('\\') || file.split('/').some(s => !s || s === '.' || s === '..')) return url;
    if (textureFiles && Object.hasOwn(textureFiles, file)) return textureFiles[file];
    if (!previewTextures) return url;
    // Give the display route precedence over a conflicting query value without
    // normalizing unrelated query bytes or the fragment.
    const suffix = rel.slice(name.length);
    return prefix + name + '?wingTexture=1' + (suffix.startsWith('?') ? '&' + suffix.slice(1) : suffix);
  }
  const tuning = { ...(initialConfig.tuning || {}) };
  const slots = { ...(initialConfig.slots || {}) };
  const tables = Object.assign(Object.create(null), JSON.parse(JSON.stringify(initialConfig.tables || {})));
  const layout = {
    overrides: { ...(initialConfig.layout?.overrides || {}) },
    props: Array.isArray(initialConfig.layout?.props) ? initialConfig.layout.props.map(p => ({ ...p })) : [],
    uiWidgets: Array.isArray(initialConfig.layout?.uiWidgets) ? initialConfig.layout.uiWidgets.map(w => ({ ...w })) : []
  };
  // Only stage.html's isolated editor frame owns a draft and pauses the simulation at setup.
  const retro = typeof window !== 'undefined' && window.__WING_RETRO_STAGE__ === true && window.parent !== window;
  const identifyUi = retro || Object.values(layout.overrides).some(patch => patch?.signature);
  let nextControl = 0;
  let awaitingControls = false;
  let awaitingPresentation = false;
  const uiListeners = new Map();
  const tuneListeners = new Map();
  const tableListeners = new Map();
  const animationListeners = new WeakMap();
  const slotHolders = new Map();
  const actorHolders = new WeakMap();
  function retireActor(holder) {
    holder.ticket = (holder.ticket ?? 0) + 1;
    actorHolders.delete(holder.container);
    animationListeners.delete(holder.container);
    const group = slotHolders.get(holder.slotId);
    group?.delete(holder);
    if (!group?.size) slotHolders.delete(holder.slotId);
    holder.spineRig?.player?.dispose();
    holder.spineRig = null;
    holder.wantedAttachments?.clear();
    holder.wantedExpression = undefined;
    holder.controls = holder.animationState = undefined;
  }
  function* eachSlotHolder() {
    for (const group of slotHolders.values()) {
      for (const h of group) yield h;
    }
  }
  function countSlotHolders() {
    let total = 0;
    for (const group of slotHolders.values()) total += group.size;
    return total;
  }
  function layoutOverrideFor(id) {
    if (activeSceneId && layout.overrides[`${activeSceneId}:${id}`]) {
      return layout.overrides[`${activeSceneId}:${id}`];
    }
    return layout.overrides[id];
  }
  /** An edit is for the screen it was made on, but for a part of a panel, which more than one screen may open. */
  function setLayoutOverride(id, patch) {
    const here = activeSceneId ? `${activeSceneId}:${id}` : id;
    const key = entities.get(id)?.shared && !layout.overrides[here] ? id : here;
    layout.overrides[key] = { ...(layout.overrides[key] || layout.overrides[id] || {}), ...patch };
  }
  const audioSlotUrls = new Map();
  /**
   * The line a character is saying (`wing.say`): one at a time, the next cuts it off. It belongs to the screen that said
   * it, and ends, still loading or playing, when Wing sets the game up again or the game is torn down (`endLine`).
   */
  let voiceLine = null;
  /** The games whose scope ends the line being said when the game is torn down. */
  const linesEndWith = new WeakSet();
  /** For each game, the addresses of the pictures it has shown, of which Wing keeps a lease until the game ends. */
  const picturesKeptFor = new WeakMap();
  /** The elements Wing plays its slots' files in: music Wing counts where it starts one, and no music of the game's. */
  const ownClips = new WeakSet();
  /** An element of Wing's own for a slot's file. */
  function ownClip(url) {
    const clip = new Audio(url);
    try {
      ownClips.add(clip);
    } catch {}
    return clip;
  }
  /** The sounds an audio slot replaces, when its definition names them; `sfx-<name>` replaces `<name>` otherwise. */
  const slotSounds = { ...(initialConfig.sounds || {}) };
  const audioKinds = new Map(Object.entries(initialConfig.audioKinds || {}));
  const gameMusicSlots = new Set(initialConfig.gameMusicSlots || []);
  // Scene recordings and individual stems are read through wing.asset. Only a global theme may displace
  // game.music. Older workbenches also assigned sfx- IDs to music, effects and voice alike.
  function isMusicSlot(id) {
    if (gameMusicSlots.has(id)) return false;
    if (!audioKinds.has(id)) return id.endsWith('-bgm');
    return audioKinds.get(id) === 'audio_bgm' && (id.endsWith('-bgm') || id.startsWith('sfx-'));
  }
  /**
   * 3D slots, by slot id: every stand-in the game placed with `wing.slot3d`, which the game moves and tests, and the
   * model that follows it once the slot holds one. An id may have many, as every soldier of a kind does.
   */
  const modelHolders = new Map();
  /** The slot id and holder of each stand-in, to let its model go when the game removes it. */
  const standInHolders = new WeakMap();
  /**
   * What the game asked to happen when each thing is tapped (`game.onTap`). A stand-in that is not a thing of the
   * engine hides once its model is placed, and the engine passes over a hidden thing: its model answers the taps in its
   * place.
   */
  const tapCallbacks = new WeakMap();
  /** What the workbench was last told of each 3D slot on the stage, so that a kind's many things tell it once. */
  const announced = new Map();
  /**
   * The kinds whose things the game's code names by joining a thing's own name to them, as `'city-' + c.id`: `city`.
   * Only such a kind gives its file to a thing with none of its own, so that `player-bullet` beside `player` never
   * shows the player. Wing reads them from the code; a stage booted without them shares nothing.
   */
  const slotKindNames = new Set(Array.isArray(initialConfig.kinds) ? initialConfig.kinds.map(String) : []);
  /** Models loaded once for all the stand-ins that show them, by address, with how many hold each. */
  const loadedModels = new Map();
  // Before a hot edit, aliases can share the boot asset. Afterwards each edited source owns its current revision.
  // Keep the original URL intact for glTF buffers and textures resolved relative to the model.
  const modelVersions = new Map();
  const modelLevels = new Map();
  if (mode === '3d' && Array.isArray(initialConfig.modelLevels)) {
    for (const row of initialConfig.modelLevels) {
      if (Array.isArray(row) && Object.hasOwn(slots, row[0])) modelLevels.set(slots[row[0]], row[1]);
    }
  }

  /** Whether a slot id names one of the things of the slot `name`: `city-luoyang` of `city`, or of `city-`. */
  function belongsTo(slotId, name) {
    if (!name || slotId === name) return false;
    return /[-_]$/.test(name)
      ? slotId.startsWith(name)
      : slotId.startsWith(name + '-') || slotId.startsWith(name + '_');
  }

  /**
   * The slot whose file a slot id shows: its own, when it holds one. Things that look alike share the slot of their
   * kind: `city-luoyang`, whose name the code builds as `'city-' + c.id`, shows the file of `city` (or `city-`), the
   * longest such kind holding a file of the sort asked for, a model (`model`) or a picture. Null without one.
   */
  function slotSource(slotId, model) {
    if (slots[slotId]) return slotId;
    let kind = null;
    for (const [name, url] of Object.entries(slots)) {
      if (
        url &&
        isModelUrl(url) === model &&
        slotKindNames.has(name.replace(/[-_]+$/, '')) &&
        belongsTo(slotId, name) &&
        (!kind || name.length > kind.length)
      ) {
        kind = name;
      }
    }
    return kind;
  }

  /** The file a slot id shows, a model or a picture as `model` asks, its own or its kind's; null without one. */
  function slotFile(slotId, model) {
    const source = slotSource(slotId, model);
    return source ? slots[source] : null;
  }
  let bgmAudioEl = null;
  /**
   * What the game does to answer its player, counted since the page opened: tweens, bursts, shakes, flashes and hit
   * stops, sounds and music, Wing's juice, actions of its actors, and the pictures it drew as slot actors or as bare
   * images. A playtest reads them per minute of self-play (`getFeelReport`).
   */
  const feel = {
    tweens: 0,
    bursts: 0,
    shakes: 0,
    flashes: 0,
    hitStops: 0,
    sounds: 0,
    music: 0,
    juice: 0,
    acts: 0,
    slotActors: 0,
    images: 0
  };
  /**
   * The game's own seconds since the page opened, summed frame by frame: the counts above are read per minute of them.
   * The game's clock begins again when a scene restarts it, and a card game's twenty seconds of self-play had read as
   * two, at eighty thousand effects a minute.
   */
  let feelSeconds = 0;
  const FEEL_CALLS = { tween: 'tweens', burst: 'bursts', shake: 'shakes', flash: 'flashes', hitStop: 'hitStops' };
  /**
   * The music the game begins, however it plays it (`observePageSounds`): Wing had counted only `game.music.play`, and
   * A Stitch of Light, whose scores play through a mixer of its own, was reported to have no music. A sound is music
   * when it loops and lasts four seconds or more, or lasts half a minute or more: effects are shorter and lines do not
   * loop. Sounds begun together, in one task, are one piece, as the parts of `game.music` or the stems of a track are.
   * A piece whose sounds all belong to the music counted last goes on rather than begins: held by a pause and let go, or
   * asked for again while it plays. A sound the game plays or loops through `game.sfx` is an effect, however long.
   */
  const MUSIC_LOOP_SECONDS = 4;
  const MUSIC_TRACK_SECONDS = 30;
  let musicPiece = new Set();
  let musicBurst = null;
  let effectsStarting = 0;
  const effectBuffers = new WeakSet();
  function musicBegins(key) {
    if (!musicBurst) {
      const burst = new Set();
      musicBurst = burst;
      queueMicrotask(() => {
        if (musicBurst === burst) musicBurst = null;
        if (![...burst].some(each => !musicPiece.has(each))) return;
        feel.music += 1;
        musicPiece = burst;
      });
    }
    musicBurst.add(key);
  }
  /** Calls an effect of the game's, which no sound it starts makes music. */
  const asEffect =
    start =>
    (...args) => {
      effectsStarting += 1;
      try {
        return start(...args);
      } finally {
        effectsStarting -= 1;
      }
    };
  /** Whether the page's sounds are heard as they begin, on Wing's stage; otherwise `game.music.play` is counted. */
  const musicHeard = observePageSounds({
    source(node) {
      const buffer = node.buffer;
      if (!buffer) return;
      if (effectsStarting > 0) {
        effectBuffers.add(buffer);
        return;
      }
      if (effectBuffers.has(buffer)) return;
      const seconds = Number(buffer.duration) || 0;
      if ((node.loop && seconds >= MUSIC_LOOP_SECONDS) || seconds >= MUSIC_TRACK_SECONDS) musicBegins(buffer);
    },
    element(element) {
      const Video = globalThis.HTMLVideoElement;
      if (ownClips.has(element) || (typeof Video === 'function' && element instanceof Video)) return;
      const seconds = Number(element.duration);
      const known = Number.isFinite(seconds);
      const looped = element.loop && (!known || seconds >= MUSIC_LOOP_SECONDS);
      if (!looped && !(known && seconds >= MUSIC_TRACK_SECONDS)) return;
      // The file asked for: `currentSrc` still names the file before while an element given another loads it.
      const key = String(element.src || element.currentSrc || '');
      if (key) musicBegins(key);
    }
  });
  /** The volumes the player set (`wing.settings`), which Wing's own music, effects and voices follow. */
  const shellVolumes = { music: 0.8, sfx: 0.9, voice: 1 };
  /** The music slot whose file plays as `bgmAudioEl`, and the file. */
  let bgmSlotId = null;
  let bgmUrl = null;
  /** Music files that could not be played, not tried again as the game's scenes set it up anew. */
  const failedBgm = new Set();
  /**
   * Whether a music slot's file stands in for the music the game writes, and so plays where the game plays its music:
   * from `game.music.play` until `game.music.stop`, or until a screen is set up without music, as a restart ends the
   * game's music. Filled, Kitewake's theme had looped on every screen and over each course's own recorded tracks. A
   * game whose code writes no music (`gameMusic: false` in its boot) has none to follow, and hears the file throughout.
   */
  // A template that plays the theme itself must also own a new global override, even without game.music calls.
  const musicFollowsGame = initialConfig.gameMusic !== false || gameMusicSlots.has('theme-bgm');
  /** The piece the game asked for last and has not stopped since, `{ mood }`, or null. */
  let musicAsked = null;
  /** Whether the game asked for music while the screen now being set up was set up. */
  let musicAskedInSetup = false;
  /** The sounds the game loops (`game.sfx.loop`) and has not stopped, each from a slot's file or from the engine. */
  const soundLoops = new Set();

  /**
   * Ends the line a character is saying, or one still loading to be said: a line went on under the next screen, and
   * after the game had ended.
   */
  function endLine() {
    const line = voiceLine;
    voiceLine = null;
    if (!line) return;
    try {
      line.pause();
      // Without its file, a line still loading is not heard once it has loaded.
      line.removeAttribute?.('src');
      line.load?.();
    } catch {}
  }

  /** Whether the game's sound is held: the stage paused from the workbench, or the game paused, as by its pause menu. */
  function soundHeld() {
    return Boolean(runtime.previewPaused || runtime.rawGame?.paused);
  }

  /**
   * Plays a slot's file. A browser lets a page make sound only after the player has touched it, so a file refused at
   * first starts on the first click, touch or key, if it is still `wanted` then and the sound is not held.
   */
  function startClip(clip, wanted) {
    try {
      Promise.resolve(clip.play()).catch(() => {
        if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
        const start = () => {
          window.removeEventListener('pointerdown', start, true);
          window.removeEventListener('keydown', start, true);
          if (wanted() && !soundHeld()) Promise.resolve(clip.play()).catch(() => {});
        };
        window.addEventListener('pointerdown', start, true);
        window.addEventListener('keydown', start, true);
      });
    } catch {}
  }

  /**
   * A music slot's file and the loops played from files are held while the stage or the game is paused, as the engine
   * holds its own music and loops, and go on with it.
   */
  function followPause() {
    const held = soundHeld();
    const music = bgmAudioEl;
    if (music) {
      try {
        if (held) music.pause();
        else startClip(music, () => bgmAudioEl === music);
      } catch {}
    }
    for (const loop of soundLoops) loop.follow(held);
  }

  /**
   * The music slot whose file plays for the game's music: the first holding a file that can be played. A page without
   * `Audio`, as a mini-game is, plays no file, and the game keeps its own music.
   */
  function musicSlot() {
    if (typeof Audio === 'undefined') return null;
    return [...audioSlotUrls].find(([id, url]) => isMusicSlot(id) && url && !failedBgm.has(url)) ?? null;
  }

  /** Whether a music slot's file is to be heard now: where the game plays its music, or throughout. */
  function musicWanted() {
    return !musicFollowsGame || musicAsked !== null;
  }

  /** Stops a music slot's file, with nothing in its place: the game's music has stopped too. */
  function silenceBgm() {
    try {
      bgmAudioEl?.pause();
    } catch {}
    bgmAudioEl = null;
    bgmSlotId = null;
    bgmUrl = null;
  }

  /**
   * Stops a music slot's file that was emptied or cannot be played. Where music is to be heard, another music slot's
   * file plays, or the game's own music comes back.
   */
  function stopBgm() {
    silenceBgm();
    if (!musicWanted()) return;
    const other = musicSlot();
    if (other) playBgm(other[1], other[0]);
    else runtime.resumeGameMusic?.();
  }

  /** Plays a music slot's file for the music the game asked for: a file already playing goes on where it is. */
  function playMusicSlot([slotId, url]) {
    const music = bgmAudioEl;
    if (music && bgmSlotId === slotId && bgmUrl === url) {
      if (!soundHeld()) startClip(music, () => bgmAudioEl === music);
      return;
    }
    playBgm(url, slotId);
  }

  /**
   * Plays a music slot's file in a loop, in place of any music playing. It waits while the sound is held, and for the
   * player's first touch where the browser asks for one. A file that cannot be played gives the game its own music back.
   */
  function playBgm(url, slotId = null) {
    if (typeof Audio === 'undefined') return;
    // The file is the game's music now: the music the game writes stops.
    try {
      runtime.stopGameMusic?.(0.5);
    } catch {}
    try {
      if (bgmAudioEl) bgmAudioEl.pause();
      const music = ownClip(url);
      music.loop = true;
      music.volume = 0.42 * shellVolumes.music;
      bgmAudioEl = music;
      bgmSlotId = slotId;
      bgmUrl = url;
      // The file is music the game begins, where the page's sounds are heard; it goes on where it is played again.
      if (musicHeard) musicBegins(url);
      music.addEventListener?.('error', () => {
        if (bgmAudioEl !== music) return;
        failedBgm.add(url);
        audioSlotUrls.delete(slotId);
        stopBgm();
      });
      if (soundHeld()) return;
      startClip(music, () => bgmAudioEl === music);
    } catch {}
  }

  /** The volume of a slot's file for a sound the game plays at `volume`, at the effects' volume the player set. */
  function effectVolume(volume) {
    if (runtime.rawGame?.sfx?.muted) return 0;
    return Math.max(0, Math.min(1, 0.65 * volume * shellVolumes.sfx));
  }

  /** A slot's file played at a sound's pitch: 1 as recorded, 2 an octave up, its speed changing with it. */
  function pitchClip(clip, pitch) {
    try {
      clip.preservesPitch = false;
      clip.playbackRate = pitch;
    } catch {}
  }

  /**
   * A sound the game loops (`game.sfx.loop`), played from the file of the slot that replaces it, or by the engine while
   * none does; it changes from one to the other when the slot is given a file or emptied as it plays. Kitewake had to
   * drop the slots of its motor, drift and airflow loops, as only `game.sfx.play` was replaced. A file plays at the
   * loop's volume and pitch, which the game may change, at the effects' volume the player set, and without its pan. It
   * is held with the game, and ends when the game stops it or a restart ends the engine's loops.
   */
  function loopSound(name, options, engineLoop) {
    const given = options && typeof options === 'object' ? options : {};
    const finite = value => typeof value === 'number' && Number.isFinite(value);
    const range = (value, low, high) => Math.max(low, Math.min(high, value));
    let volume = finite(given.volume) ? range(given.volume, 0, 1) : 1;
    let pitch = finite(given.pitch) ? range(given.pitch, 0.25, 4) : 1;
    let pan = finite(given.pan) ? range(given.pan, -1, 1) : 0;
    let stopped = false;
    let engine = null;
    let clip = null;
    let file = null;
    const tune = () => {
      if (!clip) return;
      try {
        clip.volume = effectVolume(volume);
      } catch {}
      pitchClip(clip, pitch);
    };
    const entry = {
      /** Plays from the file that replaces the sound now, or from the engine without one; the first time as asked. */
      attach(first = false) {
        const url = typeof Audio !== 'undefined' ? replacementForSound(name) : null;
        if (!first && url === file) return;
        file = url;
        if (clip) {
          try {
            clip.pause();
          } catch {}
          clip = null;
        }
        if (engine) {
          try {
            engine.stop(0);
          } catch {}
          engine = null;
        }
        if (url) {
          const made = ownClip(url);
          clip = made;
          made.loop = true;
          tune();
          if (!soundHeld()) startClip(made, () => clip === made);
        } else if (first) {
          // The game's own call, as it asked: an unknown name throws as before.
          engine = engineLoop(name, options);
        } else {
          try {
            engine = engineLoop(name, { volume, pitch, pan });
          } catch {}
        }
      },
      follow(held) {
        const playing = clip;
        if (!playing) return;
        try {
          if (held) playing.pause();
          else startClip(playing, () => clip === playing);
        } catch {}
      },
      tune
    };
    const loop = {
      get volume() {
        return volume;
      },
      set volume(value) {
        if (!finite(value)) return;
        volume = range(value, 0, 1);
        if (engine) engine.volume = value;
        tune();
      },
      get pitch() {
        return pitch;
      },
      set pitch(value) {
        if (!finite(value)) return;
        pitch = range(value, 0.25, 4);
        if (engine) engine.pitch = value;
        tune();
      },
      get pan() {
        return pan;
      },
      set pan(value) {
        if (!finite(value)) return;
        pan = range(value, -1, 1);
        if (engine) engine.pan = value;
      },
      stop(seconds) {
        if (stopped) return;
        stopped = true;
        soundLoops.delete(entry);
        if (engine) engine.stop(seconds);
        if (clip) {
          try {
            clip.pause();
          } catch {}
          clip = null;
        }
      },
      get stopped() {
        return stopped || Boolean(engine?.stopped);
      }
    };
    entry.end = () => loop.stop(0);
    entry.attach(true);
    soundLoops.add(entry);
    return loop;
  }
  const entities = new Map();
  const spawnedPropActors = [];
  const spawnedUiWidgets = [];
  const widgetEntries = new WeakMap();
  const retroDisplay = createRetroDisplay(() => runtime.rawGame, kit);
  let widgetSkin;
  let widgetTap = null;
  let heroShieldTimer = 0;
  const sceneDefs = new Map();
  let activeSceneId = null;
  // The screen whose setup ran last (`wing.scenes.start`), how many setups have run, and whether a change of screen
  // is being set up a second time.
  let readySceneId = null;
  let sceneSetups = 0;
  let sceneRetried = false;
  const funnelEvents = [];
  /**
   * The names the game used while it ran, however it wrote them, in quotes or in a variable read from its tables: the
   * moments it noted (`wing.commercial.track`, with how many times each), the sounds it played and the lines it said.
   * A playtest reads them (`getUsedNames`): a firecracker game noted all ten of its moments through
   * `wing.commercial.track(event, …)`, and Wing, which read only names in quotes, had counted none. A few dozen of each
   * are kept.
   */
  const usedNames = { moments: new Map(), sounds: new Set(), voices: new Set() };
  const useName = (kind, name) => {
    const kept = usedNames[kind];
    const text = String(name ?? '').slice(0, 64);
    if (!text || (!kept.has(text) && kept.size >= 64)) return;
    if (kept instanceof Map) kept.set(text, (kept.get(text) || 0) + 1);
    else kept.add(text);
  };
  // What an exported game reports to its maker, when its release gives an address; nothing on Wing's stage.
  // The comparison stage may preview simulated rewards, but it must not contact
  // a live reporting endpoint or invoke a deployed game's ad provider.
  const comparison = typeof window !== 'undefined' && window.__WING_COMPARISON__ === true;
  const live = createLiveReport(comparison ? null : initialConfig);
  live.track('session_start', { mode, language: initialConfig.language || 'zh' });
  // A screen is reported when the player reaches it, once, however often a restart sets it up again.
  let reportedScreen = null;
  const noteScreen = id => {
    if (id === reportedScreen) return;
    reportedScreen = id;
    live.track('screen', { id });
  };
  const activeTelegraphs = [];
  let activeDraftOverlay = null;
  let activeDraftKeyHandler = null;
  let entitySeq = 1;
  let eventSeq = 1;

  const saveStorageKey = `wing_save_${projectId}`;
  let saveMem = {};
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(saveStorageKey);
      if (raw) saveMem = JSON.parse(raw) || {};
    }
  } catch {}
  function persistSaveMem() {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(saveStorageKey, JSON.stringify(saveMem));
      }
    } catch {}
    postToWorkbench('save-updated', { projectId, saveData: { ...saveMem } });
  }

  function cleanupJuiceOverlays() {
    activeTelegraphs.length = 0;
    runtime.modalPaused = false;
    if (activeDraftKeyHandler && typeof window !== 'undefined') {
      window.removeEventListener('keydown', activeDraftKeyHandler);
      activeDraftKeyHandler = null;
    }
    if (activeDraftOverlay) {
      try {
        activeDraftOverlay.remove();
      } catch {}
      activeDraftOverlay = null;
    }
  }

  const runtime = {
    mode,
    projectId,
    seed: initialConfig.seed || 'egret-wing-7',
    game: null,
    rawGame: null,
    wrappedGame: null,
    designWidth: 960,
    designHeight: 540,
    /** Whether this is a mini-game that fills the whole window by its own `fit`, up to the platform's own button. */
    wholeWindow: false,
    frameCount: 0,
    fps: 60,
    fpsAccum: 0,
    fpsFrames: 0,
    pausedByStudio: retro,
    hubVisible: false,
    get previewPaused() {
      return this.pausedByStudio || this.hubVisible;
    },
    retainPausedFrame: false,
    modalPaused: false,
    lowEndSim: false,
    inspectMode: false,
    // True while the engine runs a frame's update; the frame is drawn before the work queued meanwhile runs.
    inFrame: false,
    // Whether the engine has called the game's update since the last frame ended: not during a hit stop, while
    // `timeScale` is 0, or while the game is paused.
    updated: false,
    selectedEntityId: null,
    replaying: false,
    currentRunInputs: [],
    ring: [],
    snapshots: [], // { frame, time, dataUrl, state, event }
    events: [], // { id, frame, time, kind, label }
    latestState: {},
    errors: [],
    warnings: [],
    inputInterceptor: null,
    project3D: null,
    loadGltf: null,
    /** The engine's mixer and skeleton, to play the clips a slot's model carries on each copy of it. */
    AnimationMixer3D: null,
    Skeleton3D: null,
    /** How many times the game has been set up: each change of screen, change of language and restart is one. */
    round: 0
  };

  // =========================================================================
  // THE LIFE OF A SCREEN. Wing sets the whole game up again for every change of screen (`wing.scenes.goto`), every
  // change of language and every restart: the engine's restart takes away what the game made through `game`, and its
  // setup runs again on the same game. What the engine cannot see is ended here: what the game gave the screen's
  // scope, the pause menu's items and handlers of the screen before, pictures still loading for it, and the game's
  // wrappers of its own methods, which each setup would otherwise wrap again.
  // =========================================================================

  /** The scope of the screen shown now (`wing.scenes.scope`), ended when the player leaves it or it is set up again. */
  let screenScope = null;
  /** Whether the setup of the screen shown now has finished; until it has, a restart joins it rather than ending it. */
  let screenSetUp = false;
  /** Whether a frame of it has ended since: a part of a skin that comes later is of a panel opened over the screen. */
  let screenShown = false;
  /** The modal views the game has open of its own (`game.show` with `modal: true`): Escape is theirs. */
  const gameModals = new Set();
  /** The methods of each game as it is first handed to the game's setup, by name. */
  const madeMethods = new WeakMap();

  /**
   * The game's methods as its setup is first handed them, its own and those it inherits: the engine's, and those Wing
   * wraps once itself (its pause and resume, which hold Wing's sounds), read before the game's first setup.
   */
  function givenMethods(g) {
    let found = madeMethods.get(g);
    if (found) return found;
    found = new Map();
    for (let at = g; at && at !== Object.prototype; at = Object.getPrototypeOf(at)) {
      for (const key of Object.getOwnPropertyNames(at)) {
        if (found.has(key) || key === 'constructor') continue;
        const property = Object.getOwnPropertyDescriptor(at, key);
        if (property && typeof property.value === 'function') found.set(key, property.value);
      }
    }
    madeMethods.set(g, found);
    return found;
  }

  function endScreenScope() {
    const scope = screenScope;
    screenScope = null;
    if (!scope || scope.state !== 'open') return;
    try {
      scope.dispose();
    } catch (error) {
      runtime.errors.push(String(error?.message || error));
    }
  }

  /**
   * Ends the screen shown now, before a restart takes its things away, so that what the game gave its scope ends
   * while the screen's things are still there to take down. A restart that joins a setup still running ends nothing.
   */
  function endScreen() {
    replay.forget();
    if (screenSetUp) endScreenScope();
  }

  /** Sets the game up again for another screen, the screen shown now ended first. */
  function restartGame() {
    endScreen();
    return runtime.rawGame.restart();
  }

  /**
   * A setup begins, after the engine's restart has taken away what the game made through `game`: whatever of the
   * screen before is left ends now, the new screen gets its scope, and Wing's pause menu forgets the screen before.
   */
  function beginRound(g) {
    replay.forget();
    runtime.round += 1;
    screenSetUp = false;
    screenShown = false;
    nextControl = 0;
    awaitingControls = false;
    endScreenScope();
    // A line said on the screen before ends with it; the screen set up now says its own.
    endLine();
    // So do the clips of its stand-ins, before this screen builds its figures, of which some may be the same rigs: a
    // mixer takes the pose it finds as the one the figure was built in.
    standIns();
    try {
      screenScope = typeof g?.engine?.createScope === 'function' ? g.engine.createScope() : null;
    } catch {
      screenScope = null;
    }
    gameModals.clear();
    shell.beginScreen();
  }

  /** The setup of the screen has finished: its methods are the game's own again for whoever reads them. */
  function finishRound() {
    screenSetUp = true;
    if (retro || Object.keys(layout.overrides).length) applyScreenControls(true);
    // Some games schedule the entire first screen with game.after(0) to wait for the
    // semantics tree. Let this timer run once, still blocking the game's update.
    awaitingControls = identifyUi && !nextControl;
    // A deferred setup can register its text before its textures finish loading. Keep a separate
    // readiness flag so a request arriving after that frame still waits for visible layers.
    awaitingPresentation = retro && awaitingControls;
    if (retro && runtime.pausedByStudio) {
      const game = runtime.rawGame;
      if (awaitingControls)
        game.after(0, () => {
          if (runtime.pausedByStudio) game.pause();
        });
      else game.pause();
    }
  }

  /**
   * The end of each frame of the engine (`afterFrame` of `play`): a press of Escape or a pad's Start in a frame without
   * the game's update, as during a hit stop, reaches the pause menu (`shell.frameEnded`).
   */
  function frameEnded() {
    const updated = runtime.updated;
    runtime.updated = false;
    const g = runtime.rawGame;
    if (!g) return;
    // Editing and play share a loop. Keep the normal cadence throughout play and replay,
    // including static frames used for timeline pictures.
    if (runtime.retainPausedFrame && (!runtime.previewPaused || runtime.replaying)) g.invalidate?.();
    screenShown = screenSetUp;
    try {
      if (awaitingControls && nextControl) {
        awaitingControls = false;
        applyScreenControls(true);
      }
      shell.frameEnded(g, { updated, ready: screenSetUp });
    } catch (error) {
      runtime.errors.push(String(error?.message || error));
    }
  }

  /** Whether a modal view of the game's own is open now. */
  function gameModalOpen() {
    // A view hidden for a while is still the game's, and has Escape again when it shows.
    for (const view of gameModals) {
      try {
        if (view.visible !== false) return true;
      } catch {
        gameModals.delete(view);
      }
    }
    return false;
  }

  /** Notes a modal view the game opened, until it is closed. */
  function noteModal(view) {
    if (!view || typeof view !== 'object') return view;
    gameModals.add(view);
    for (const end of ['close', 'dispose']) {
      const original = view[end];
      if (typeof original !== 'function') continue;
      try {
        view[end] = function (...args) {
          gameModals.delete(view);
          return original.apply(this, args);
        };
      } catch {}
    }
    return view;
  }

  /**
   * A sprite on no layer, given for a picture whose screen ended while it loaded: the code of the screen that asked
   * for it goes on without error, and nothing of it lands on the screen shown now. Null where the bundle has none.
   */
  function offStage() {
    try {
      return typeof kit?.Sprite === 'function' ? new kit.Sprite() : null;
    } catch {
      return null;
    }
  }

  let thumbCanvas = null;
  let thumbCtx = null;

  let pixelProbe = null;

  /** Whether a canvas shows anything now, read from a small copy of it. An opaque one that was cleared reads as black. */
  function showsPixels(layer) {
    if (!pixelProbe) {
      pixelProbe = document.createElement('canvas');
      pixelProbe.width = 24;
      pixelProbe.height = 14;
    }
    const probe = pixelProbe.getContext('2d', { willReadFrequently: true });
    probe.clearRect(0, 0, 24, 14);
    probe.drawImage(layer, 0, 0, 24, 14);
    const data = probe.getImageData(0, 0, 24, 14).data;
    for (let at = 0; at < data.length; at += 4)
      if (data[at + 3] > 8 && data[at] + data[at + 1] + data[at + 2] > 0) return true;
    return false;
  }

  /** When the screen's frame began, and how long after the one before it that was noted, in milliseconds. */
  let [frameAt, frameGap] = [0, 0];

  /** Notes the frame the screen is in. Every callback of one frame reads the same time. */
  function noteFrame() {
    const at = typeof document === 'undefined' ? undefined : document.timeline?.currentTime;
    if (at === frameAt || !Number.isFinite(at)) return;
    frameGap = at - frameAt;
    frameAt = at;
  }

  /**
   * Draws the world of a 3D game into `layer`, its canvas, for a frame that went without it. The world has a loop of
   * its own, which draws nothing in a frame that comes more than a quarter of a second after the last, as on a busy
   * computer. In any other frame the game itself holds a world that is not there: it stays as its player sees it.
   */
  function drawWorld(layer) {
    const app = runtime.mode === '3d' ? runtime.rawGame.app : null;
    const view = app?.view;
    if (!view || view.isDisposed || view.paused || view.renderer.canvas !== layer) return false;
    if (frameGap <= app.engine.clock.maxDeltaSeconds * 1000) return false;
    try {
      return view.renderer.render(view.scene, view.camera);
    } catch {
      return false; // The game's own loop tells what is wrong with its world.
    }
  }

  /**
   * Draws the stage as the player sees it into `ctx`, `width` by `height`: every canvas on the page that is not marked
   * `data-wing-overlay`, in document order, where it shows over the game's canvas. A 3D game draws its world on a
   * canvas of its own under the game's canvas. Returns `'drawn'`, `'blank'` when no canvas showed anything, or false
   * when there is no stage to draw.
   *
   * The engine does not keep its drawing buffer, so a canvas reads as blank except once the engine has drawn a frame
   * into it. A WebGPU host may present a frame after the animation frame that asked for it: `captureStage` waits for a
   * frame that shows something.
   */
  function drawStage(ctx, width, height) {
    const canvas = runtime.rawGame?.canvas;
    if (!canvas || typeof document === 'undefined') return false;
    const frame = canvas.getBoundingClientRect();
    if (!frame.width || !frame.height) return false;
    const sx = width / frame.width;
    const sy = height / frame.height;
    ctx.fillStyle = '#0B141B';
    ctx.fillRect(0, 0, width, height);
    let showing = false;
    for (const layer of document.querySelectorAll('canvas')) {
      if (layer.dataset.wingOverlay !== undefined || !layer.width || !layer.height) continue;
      const box = layer.getBoundingClientRect();
      if (!box.width || !box.height) continue;
      if (!showing) showing = showsPixels(layer) || (drawWorld(layer) && showsPixels(layer));
      ctx.drawImage(layer, (box.left - frame.left) * sx, (box.top - frame.top) * sy, box.width * sx, box.height * sy);
    }
    return showing ? 'drawn' : 'blank';
  }

  /** Waits for the next animation frame, whose callbacks run after the engine has drawn it. */
  function afterNextFrame() {
    // The browser may have discarded the drawing buffer of a retained frame.
    if (runtime.retainPausedFrame) runtime.rawGame?.invalidate?.();
    return new Promise(resolve => {
      if (typeof requestAnimationFrame !== 'function') return resolve();
      requestAnimationFrame(() => {
        noteFrame();
        resolve();
      });
    });
  }

  /**
   * The stage as the player sees it, `width` by `height`, from the first of the next `frames` animation frames whose
   * canvases show something; the last one tried when none does. Null when there is no stage to draw.
   */
  async function captureStage(width, height, frames = 12) {
    const finish = runtime.editorPreview3D?.begin();
    try {
      return await readStage(width, height, frames);
    } finally {
      finish?.();
    }
  }

  async function readStage(width, height, frames) {
    const picture = document.createElement('canvas');
    picture.width = width;
    picture.height = height;
    const ctx = picture.getContext('2d');
    for (let tries = 0; tries < frames; tries++) {
      await afterNextFrame();
      const drawn = drawStage(ctx, width, height);
      if (!drawn) return null;
      if (drawn === 'drawn') return picture;
    }
    return picture;
  }

  /** The size of a timeline picture: 288 wide, as tall as the stage's shape makes it. */
  function thumbSize() {
    const canvas = runtime.rawGame.canvas;
    const width = 288;
    return [width, Math.max(54, Math.min(512, Math.round((width * canvas.height) / Math.max(1, canvas.width))))];
  }

  /**
   * Keeps a small picture of the stage on the timeline, with the frame, time and state it is called at. Called while
   * the engine updates a frame, it draws once that frame is drawn, before the browser shows it, and keeps nothing when
   * the frame reads as blank; called at any other time, it waits for a frame that shows something. Resolves to the
   * picture, or null when none could be drawn.
   */
  function captureThumb(eventLabel = null) {
    if (
      !runtime.rawGame?.canvas ||
      typeof document === 'undefined' ||
      globalThis.__EGRET7_WEAPP_ADAPTED__ ||
      globalThis.__WING_NATIVE__
    ) {
      return Promise.resolve(null);
    }
    const taken = {
      frame: runtime.frameCount,
      time: Number((runtime.rawGame?.time || 0).toFixed(2)),
      state: { ...runtime.latestState },
      event: eventLabel
    };
    // A retained world has no readable drawing buffer. Do not replace a
    // timeline picture with just the transparent HUD while the editor covers it.
    if (runtime.editorPreview3D?.retained && runtime.inFrame) return Promise.resolve(null);
    if (runtime.inFrame) return Promise.resolve().then(() => keepThumb(taken));
    const [width, height] = thumbSize();
    return captureStage(width, height).then(picture => (picture ? keepPicture(taken, picture) : null));
  }

  /** Draws the stage into a timeline picture now and keeps it; null when it cannot be drawn or shows nothing. */
  function keepThumb(taken) {
    try {
      const [width, height] = thumbSize();
      if (!thumbCanvas) {
        thumbCanvas = document.createElement('canvas');
        thumbCtx = thumbCanvas.getContext('2d');
      }
      thumbCanvas.width = width;
      thumbCanvas.height = height;
      if (drawStage(thumbCtx, width, height) !== 'drawn') return null;
      return keepPicture(taken, thumbCanvas);
    } catch {
      return null;
    }
  }

  /** Keeps a picture of the stage on the timeline, the latest 32 of them. */
  function keepPicture(taken, picture) {
    try {
      const dataUrl = picture.toDataURL('image/jpeg', 0.62);
      const snap = { ...taken, dataUrl };
      runtime.snapshots.push(snap);
      if (runtime.snapshots.length > 32) runtime.snapshots.shift();
      return snap;
    } catch {
      return null;
    }
  }

  function postToWorkbench(type, payload = {}) {
    try {
      if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
        const stage = new URLSearchParams(window.location?.search).get('wingStage');
        window.parent.postMessage({ source: 'egret-wing-stage', type, ...(stage ? { stage } : {}), ...payload }, '*');
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('wing-stage-event', { detail: { type, ...payload } }));
      }
    } catch {
      // ignore cross-frame errors
    }
  }

  /**
   * Adds a listener under a key, as the engine's subscriptions do: each call is a subscription of its own, the returned
   * function ends it once, and `options.signal` ends it when it aborts. A signal already aborted adds nothing.
   */
  function subscribe(listeners, key, listener, { signal } = {}) {
    if (signal?.aborted) return () => {};
    if (!listeners.has(key)) listeners.set(key, new Set());
    const entry = value => listener(value);
    listeners.get(key).add(entry);
    const unsubscribe = () => {
      listeners.get(key)?.delete(entry);
      signal?.removeEventListener('abort', unsubscribe);
    };
    signal?.addEventListener('abort', unsubscribe, { once: true });
    return unsubscribe;
  }

  /** A colour number, 0xRRGGBB, as CSS. */
  function cssColor(color) {
    return '#' + (Math.trunc(color) & 0xffffff).toString(16).padStart(6, '0');
  }

  function uiEntity(rec) {
    if (rec.node.z !== undefined || rec.node.isDisposed || rec.node.removed) return false;
    for (let n = rec.node; n; n = n.parent) {
      if (n === runtime.rawGame?.ui) return true;
      // A menu can also sit inside a scrolling world, for example the market's title screen.
      if (runtime.mode === '2d' && n === runtime.rawGame?.world && uiText(rec)) return true;
    }
    return false;
  }

  function inkValue(value) {
    return typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? Number.parseInt(value.slice(1), 16) : undefined;
  }

  function uiText(rec) {
    return rec.kind === 'button' ? rec.node.label : rec.kind === 'text' ? rec.node : null;
  }

  // Generated entity numbers are not durable. Only text and buttons made during setup are candidates.
  // Bind each edit to the original words, kind and position too, so a later scene revision cannot silently
  // move the edit to a different control occupying that ordinal. Dynamic objects need a game-supplied id.
  function identifyControl(rec) {
    const label = uiText(rec);
    if (!label?.text || !rec.layoutId || rec.signature || !rec.node.parent?.localToGlobal) return;
    const n = rec.node;
    const position = n.parent.localToGlobal(n.x, n.y);
    // In the game's units, which are the same in a window of any shape.
    const { x, y } = shownRect();
    const at = [Math.round(position.x + x), Math.round(position.y + y)];
    const signature = JSON.stringify([rec.kind, label.text, n.x, n.y, ...at]);
    if (signature.length <= 300) rec.signature = signature;
  }

  /** What says where a part of a skin stands in its box. */
  const SPOT = ['x', 'y', 'left', 'right', 'top', 'bottom', 'centerX', 'centerY'];

  /** Whether it is what a scrolling area scrolls, which stands where the area has come to. */
  const isScrolled = node => node.parent?.content === node;

  /**
   * What the box of a skin has left beside a part of it, or undefined for any other object. A part that its skin keeps
   * in the middle is measured as it is shown, since it grows to both sides.
   */
  function roomBeside(node) {
    const { spot, area, parent } = node;
    if (!spot || !parent?.area || isScrolled(node)) return undefined;
    const frame = node.frame();
    return {
      width: parent.area.width - (spot.centerX === undefined ? area.width : 2 * frame.x + frame.width),
      height: parent.area.height - (spot.centerY === undefined ? area.height : 2 * frame.y + frame.height)
    };
  }

  /**
   * Puts an object where a hand put it. The box of a skin places its parts anew whenever something in it changes or
   * the screen takes another shape, so a part is held: it goes back each time, and stays as far from the side or the
   * middle that its skin ties it to as it was when the box had `room` beside it.
   */
  function putByHand(node, { x, y, room }) {
    const now = roomBeside(node);
    if (!now) {
      if (Number.isFinite(x)) node.x = x;
      if (Number.isFinite(y)) node.y = y;
      return;
    }
    const at = { x: Number.isFinite(x) ? x : node.x, y: Number.isFinite(y) ? y : node.y };
    const then = Number.isFinite(room?.width) && Number.isFinite(room.height) ? room : now;
    const { spot: skin, parent } = node;
    const { moveTo } = Object.getPrototypeOf(node);
    /** The share of what the box gains that comes before the part. */
    const share = (near, far, middle) =>
      skin[middle] !== undefined ? 0.5 : skin[near] === undefined && skin[far] !== undefined ? 1 : 0;
    const across = share('left', 'right', 'centerX');
    const down = share('top', 'bottom', 'centerY');
    node.moveTo = (left, top) => {
      // The game has put it elsewhere since, and has it back.
      if (node.parent !== parent || SPOT.some(key => node.spot[key] !== skin[key])) {
        delete node.moveTo;
        return node.moveTo(left, top);
      }
      const { width, height } = roomBeside(node);
      const frame = node.frame();
      moveTo.call(
        node,
        frame.x + at.x + Math.round(across * (width - then.width)),
        frame.y + at.y + Math.round(down * (height - then.height))
      );
    };
    node.moveTo();
  }

  /** What each object wears of the shaders put on it by hand: its key, and the material or filter made for it. */
  const wornShaders = new WeakMap();
  /** One soft noise for the extra pictures a shader declares and nobody chose. */
  let shaderNoise = null;
  async function shaderPictures(textures, chosen) {
    if (textures.length === 0) return {};
    shaderNoise ??= (() => {
      const size = 64,
        bytes = new Uint8Array(4 * size * size),
        at = (x, y, n) => {
          const v = Math.sin((x % n) * 127.1 + (y % n) * 311.7 + n) * 43758.5453;
          return v - Math.floor(v);
        };
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          let sum = 0;
          for (const [n, part] of [
            [4, 0.5],
            [8, 0.3],
            [16, 0.2]
          ]) {
            const u = (x * n) / size,
              v = (y * n) / size,
              i = Math.floor(u),
              j = Math.floor(v),
              s = (u - i) ** 2 * (3 - 2 * (u - i)),
              t = (v - j) ** 2 * (3 - 2 * (v - j));
            const top = at(i, j, n) * (1 - s) + at(i + 1, j, n) * s,
              bottom = at(i, j + 1, n) * (1 - s) + at(i + 1, j + 1, n) * s;
            sum += part * (top * (1 - t) + bottom * t);
          }
          bytes.set([sum * 255, sum * 255, sum * 255, 255], 4 * (y * size + x));
        }
      return runtime.rawGame.browser.textureFromPixels(size, size, bytes);
    })();
    const noise = await shaderNoise;
    // `chosen` names picture slots. A slot that is gone, or whose picture does not load, leaves the noise.
    const pictures = textures.map(async ({ name }) => {
      const url = slots[chosen?.[name]];
      const picture = url && (await Promise.resolve(runtime.rawGame.browser.loadTexture(url)).catch(() => null));
      return [name, picture || noise];
    });
    return Object.fromEntries(await Promise.all(pictures));
  }
  /** What tells an object without a name from another that has its number in another run. */
  function looksOf(node) {
    const { width, height } = node;
    const size = [width, height].map(one => (Number.isFinite(one) ? Math.round(one) : 0));
    return JSON.stringify([typeof node.text === 'string' ? node.text.slice(0, 80) : '', ...size]);
  }
  /** Where the layout keeps the shader of an object, and what tells the object from another one there. */
  function shaderPlace(id) {
    const rec = entities.get(id);
    return rec && { at: rec.layoutId || id, looks: rec.looks ?? null };
  }
  function setShaderValue(node, owner, name, value) {
    // A filter that Wing put on is this object's alone.
    if (typeof owner?.padding === 'number') owner.uniforms[name] = value;
    else node.setShaderParameter(name, value);
  }
  /**
   * Puts the shader on an object that `layout.json` names for it, or takes off the one put there before. A stage asks
   * the workbench for the shader; an exported game carries it (`playable-bundle.mjs`). An engine from before custom
   * shaders, or a shader with a mistake, leaves the object as it is.
   */
  async function wearShader(node, patch, tell = null) {
    const key = typeof patch?.shader === 'string' ? patch.shader : null,
      values = patch?.shaderValues ?? {},
      pictures = JSON.stringify(patch?.shaderTextures ?? {}),
      worn = wornShaders.get(node);
    if (key === null && worn === undefined) return;
    try {
      let owner = worn?.key === key && worn.pictures === pictures ? worn.owner : undefined;
      if (owner === undefined) {
        const mark = { key, pictures, owner: undefined };
        wornShaders.set(node, mark);
        if (key !== null) {
          if (typeof kit?.createShaderMaterial2D !== 'function') throw Error('This engine has no custom 2D shaders');
          const found = globalThis.__WING_SHADER_FILES__?.[key] ?? (await globalThis.__WING_SHADERS__?.shaderOf(key));
          if (!found) throw Error('This shader is not in the game: ' + key);
          const textures = await shaderPictures(found.textures, patch.shaderTextures);
          if (wornShaders.get(node) !== mark || node.isDisposed || node.removed) return;
          const make = found.kind === 'filter' ? kit.createShaderFilter2D : kit.createShaderMaterial2D;
          owner = mark.owner = make(runtime.rawGame.scope, {
            shader: found.shader,
            textures,
            // Room around the object for flames, glows and outlines.
            ...(found.kind === 'filter' ? { padding: 32 } : {})
          });
          globalThis.__WING_SHADERS__?.made(owner, key, 'createShaderMaterial2D');
        } else wornShaders.delete(node);
        const old = worn?.owner;
        if (old) {
          if (node.material === old) node.material = null;
          if (node.filters?.includes(old)) node.filters = node.filters.filter(one => one !== old);
        }
        if (owner) {
          if (typeof owner.padding === 'number') node.filters = [...(node.filters ?? []), owner];
          else node.material = owner;
        }
        old?.dispose();
      }
      if (owner) for (const [name, value] of Object.entries(values)) setShaderValue(node, owner, name, value);
    } catch (error) {
      if (tell) throw error;
      console.warn('[Egret Wing] A shader could not be put on an object:', error?.message ?? error);
    }
  }

  function applyControl(rec) {
    const n = rec.node;
    const patch = layoutOverrideFor(rec.layoutId || rec.id);
    const original = rec.original;
    if (!patch && !original && !Object.hasOwn(n, 'moveTo')) return;
    const guarded = rec.layoutId ? rec.signature && patch?.signature === rec.signature : !patch?.signature;
    const values = guarded ? patch : null;
    const field = (node, name, next) => {
      if (next !== undefined) {
        if (retro) {
          rec.original ??= {};
          rec.original[name] ??= node[name];
        }
        if (node[name] !== next) node[name] = next;
      } else if (original && Object.hasOwn(original, name)) {
        node[name] = original[name];
        delete original[name];
      }
    };
    const number = key => (Number.isFinite(values?.[key]) ? values[key] : undefined);
    if (!roomBeside(n)) for (const key of ['x', 'y']) field(n, key, number(key));
    else if (number('x') !== undefined || number('y') !== undefined) putByHand(n, values);
    else if (Object.hasOwn(n, 'moveTo')) {
      // Its box has it back.
      delete n.moveTo;
      n.place({});
    }
    for (const key of ['scaleX', 'scaleY']) field(n, key, number(key));
    wearShader(n, values);
    const text = uiText(rec);
    if (text) {
      field(text, 'text', typeof values?.text === 'string' ? values.text : undefined);
      field(text, 'color', inkValue(values?.color));
      field(text, 'size', values?.fontSize > 0 && values.fontSize <= 256 ? values.fontSize : undefined);
    }
  }

  function applyScreenControls(capture = false) {
    // Capture before a saved transform moves any parent of another control.
    if (capture && identifyUi) {
      for (const rec of entities.values()) if (rec.layoutId && uiEntity(rec)) identifyControl(rec);
    }
    for (const rec of entities.values()) {
      if (rec.dynamic && uiEntity(rec)) {
        // The game owns this text now. A reset may still need to release the other saved fields.
        if (rec.original && !layoutOverrideFor(rec.layoutId)) applyControl(rec);
        continue;
      }
      if (rec.layoutId ? !rec.signature : /^ent_\d+$/.test(rec.id)) continue;
      if (rec.isSpawnedProp || !uiEntity(rec)) continue;
      const text = uiText(rec);
      if (rec.signature && rec.lastWords !== undefined && rec.lastWords !== text.text) {
        // The game rewrote this value while playing. An automatic id can no longer edit it.
        rec.dynamic = true;
        if (rec.original) delete rec.original.text;
        if (!layoutOverrideFor(rec.layoutId)) applyControl(rec);
        continue;
      }
      applyControl(rec);
      if (retro && rec.signature) rec.lastWords = text.text;
    }
  }

  // The browser transpiler preserves line numbers. Keep the full project-relative path
  // to disambiguate two scenes both containing a controls.ts, and never copy a URL or query.
  function controlSite() {
    const source = new Error().stack?.match(/\/games-live\/[^/]+\/(src\/[^\s?:#()]+\.ts)(?:\?[^:\s)]*)?:(\d+):\d+/);
    if (!source) return;
    try {
      return decodeURIComponent(source[1]) + ':' + source[2];
    } catch {
      return;
    }
  }

  function registerEntity(node, meta = {}) {
    if (!node || typeof node !== 'object') return node;
    const existingId = node.__wingEntityId;
    const layoutId =
      identifyUi &&
      (!screenSetUp || awaitingControls) &&
      !meta.id &&
      !existingId &&
      (meta.kind === 'text' || meta.kind === 'button')
        ? `wing_ui_${++nextControl}`
        : undefined;
    const id = meta.id || existingId || (meta.kit && layoutId) || `ent_${entitySeq++}`;
    const prev = existingId ? entities.get(existingId) : null;
    if (existingId && existingId !== id) {
      entities.delete(existingId);
    }
    const record = {
      id,
      node,
      layoutId: meta.id ? undefined : layoutId || prev?.layoutId,
      label: meta.label || prev?.label || meta.id || `对象 #${entitySeq - 1}`,
      role: meta.role || prev?.role || 'prop',
      kind: meta.kind || prev?.kind || 'sprite',
      hint: meta.hint || prev?.hint || '',
      slotId: meta.slotId || prev?.slotId || null,
      tunableKeys: meta.tunableKeys || prev?.tunableKeys || [],
      color: meta.color ?? prev?.color ?? null,
      approxW: meta.width ?? prev?.approxW ?? 48,
      approxH: meta.height ?? prev?.approxH ?? 48,
      layerKind: meta.layerKind || prev?.layerKind || 'world',
      isSpawnedProp: Boolean(meta.isSpawnedProp ?? prev?.isSpawnedProp),
      isUiWidget: Boolean(meta.isUiWidget ?? prev?.isUiWidget),
      shared: prev?.shared ?? Boolean(meta.id && node.area && screenShown),
      uiSpec: meta.uiSpec ?? prev?.uiSpec ?? null,
      looks: prev?.looks,
      source:
        meta.site ||
        (retro && !meta.isUiWidget && (layoutId || meta.id) && (prev?.source || controlSite())) ||
        meta.source ||
        prev?.source ||
        parseCallerLine()
    };
    const existingOv = layoutOverrideFor(id);
    if (existingOv && !existingOv.signature && !record.isSpawnedProp && !/^ent_\d+$/.test(id) && uiEntity(record)) {
      // Apply after setup, once the game has positioned its controls. Late named controls apply on creation.
      if (screenSetUp) applyControl(record);
    } else if (existingOv && !existingOv.signature && runtime.mode === '2d') {
      putByHand(node, existingOv);
      if (typeof existingOv.scaleX === 'number') node.scaleX = existingOv.scaleX;
      if (typeof existingOv.scaleY === 'number') node.scaleY = existingOv.scaleY;
      if (existingOv.shaderFor === undefined || existingOv.shaderFor === looksOf(node)) wearShader(node, existingOv);
    }
    // Only the workbench puts shaders on; it notes what a numbered object is as it is made.
    if (globalThis.__WING_SHADERS__ && record.looks === undefined && /^ent_\d+$/.test(id)) record.looks = looksOf(node);
    node.__wingEntityId = id;
    entities.set(id, record);
    return node;
  }

  /**
   * What the canvas shows, in the game's units: the design, and more or less of it where the game fits its width or
   * its height (`fit`) to a screen of another shape.
   */
  function shownRect() {
    const { x, y, width, height } = runtime.rawGame?.screen ?? {};
    if (width > 0 && height > 0) return { x, y, width, height };
    return { x: 0, y: 0, width: runtime.designWidth, height: runtime.designHeight };
  }

  /**
   * The canvas in the page, what it shows, and the CSS pixels a unit takes there. A place on the stage, such as
   * `localToGlobal` gives, counts from the canvas's corner. Null while the canvas has no size.
   */
  function stageOnPage() {
    const rect = runtime.rawGame?.canvas?.getBoundingClientRect?.();
    if (!rect?.width || !rect.height) return null;
    const screen = shownRect();
    return { rect, screen, scaleX: rect.width / screen.width, scaleY: rect.height / screen.height };
  }

  /** What an object covers in its own units: a widget its card, a part of a skin its room, any other what it draws. */
  function ownBounds({ node, uiSpec, approxW, approxH }) {
    if (uiSpec) return { x: -approxW / 2, y: -approxH / 2, width: approxW, height: approxH };
    const { area } = node;
    if (area?.width > 0 && area.height > 0) return { x: 0, y: 0, width: area.width, height: area.height };
    return node.getBounds?.();
  }

  /** The box on the stage around bounds given in a node's own units, through every transform it sits in. */
  function boxOnStage(node, { x, y, width, height }) {
    const corners = [
      node.localToGlobal(x, y),
      node.localToGlobal(x + width, y),
      node.localToGlobal(x, y + height),
      node.localToGlobal(x + width, y + height)
    ];
    const xs = corners.map(point => point.x);
    const ys = corners.map(point => point.y);
    const left = Math.min(...xs);
    const top = Math.min(...ys);
    return { left, top, width: Math.max(...xs) - left, height: Math.max(...ys) - top };
  }

  /** Where an object is on the stage: the box it covers, the point its own `x` and `y` place, and its middle. */
  function placeOnStage(rec) {
    const { node, approxW, approxH } = rec;
    const own = ownBounds(rec);
    const drawn = own?.width > 0 && own.height > 0;
    const box = boxOnStage(node, drawn ? own : { x: -approxW / 2, y: -approxH / 2, width: approxW, height: approxH });
    const origin = node.parent.localToGlobal(node.x, node.y);
    // A text and a part of a skin begin at their corner. Anything else is drawn around its origin.
    const corner = rec.kind === 'text' || node.area;
    return { box, origin, middle: corner ? { x: box.left + box.width / 2, y: box.top + box.height / 2 } : origin };
  }

  /** The words of a text or a button as one line of plain text: a label of a skin takes a number or runs as well. */
  function plainWords(node) {
    const words = node?.text ?? '';
    return (Array.isArray(words) ? words.map(run => run?.text ?? run).join('') : String(words)).trim();
  }

  /**
   * The buttons that a player can press now, for a playtest to press them: each with its words and its middle in the
   * page. A button is pressable when it and every container it sits in are shown, and its middle lies on the canvas.
   */
  function getButtonTargets() {
    const stage = stageOnPage();
    if (!stage) return [];
    const { rect, scaleX, scaleY } = stage;
    const out = [];
    for (const rec of entities.values()) {
      if (rec.kind !== 'button' || !rec.node || !shownOnStage(rec.node)) continue;
      const { middle } = placeOnStage(rec);
      const x = rect.left + middle.x * scaleX;
      const y = rect.top + middle.y * scaleY;
      if (x < rect.left || y < rect.top || x > rect.right || y > rect.bottom) continue;
      out.push({ words: plainWords(rec.node.label) || String(rec.label || '').replace(/^按钮: /, ''), x, y });
    }
    return out;
  }

  /** The outermost container a display object sits in. */
  function rootOf(node) {
    let at = node;
    while (at?.parent) at = at.parent;
    return at;
  }

  /** Whether a display object and every container it sits in are shown, on the stage the game's interface is on. */
  function shownOnStage(node) {
    for (let at = node; at; at = at.parent) {
      if (at.isDisposed || at.removed || at.visible === false || (typeof at.alpha === 'number' && at.alpha <= 0.05)) {
        return false;
      }
    }
    const ui = runtime.rawGame?.ui;
    return !ui || rootOf(node) === rootOf(ui);
  }

  /** The words the game shows on the stage now, its texts and its buttons' labels, each once, for a playtest to read. */
  function getShownWords() {
    const out = [];
    for (const rec of entities.values()) {
      const n = rec.kind === 'text' ? rec.node : rec.kind === 'button' ? rec.node?.label : null;
      if (!n || !shownOnStage(n)) continue;
      const words = plainWords(n);
      if (words && !out.includes(words)) out.push(words);
      if (out.length === 120) break;
    }
    return out;
  }

  /**
   * The words the game shows over other words now, for a playtest to tell: each pair of shown texts whose boxes on the
   * stage cross by at least a third of the smaller box. The same words twice, as a shadow or an outline is drawn, are
   * no pair. At most eight.
   */
  function getTextOverlaps() {
    const boxes = [];
    for (const rec of entities.values()) {
      const n = rec.node;
      if (rec.kind !== 'text' || !n || !shownOnStage(n)) continue;
      const words = plainWords(n);
      if (!words) continue;
      try {
        const bounds = n.getBounds();
        if (!(bounds?.width > 0) || !(bounds?.height > 0)) continue;
        const from = n.localToGlobal(bounds.x, bounds.y);
        const to = n.localToGlobal(bounds.x + bounds.width, bounds.y + bounds.height);
        boxes.push({
          words,
          left: Math.min(from.x, to.x),
          top: Math.min(from.y, to.y),
          right: Math.max(from.x, to.x),
          bottom: Math.max(from.y, to.y)
        });
      } catch {
        // A text not drawn yet has no box.
      }
    }
    const area = box => (box.right - box.left) * (box.bottom - box.top);
    const out = [];
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i], boxes[j]];
        if (a.words === b.words) continue;
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (width <= 0 || height <= 0 || width * height < Math.min(area(a), area(b)) / 3) continue;
        out.push({ a: a.words.slice(0, 24), b: b.words.slice(0, 24) });
        if (out.length === 8) return out;
      }
    }
    return out;
  }

  /**
   * The slots the game shows now, and those of them still showing their stand-in: no picture, sheet, rig or model of
   * their own or of their kind. A game of plain boxes passed every other check; a playtest tells the agent of them.
   * Each id once, at most 200 of each.
   */
  function getSlotArt() {
    const shown = new Set();
    const pictured = new Set();
    for (const [slotId, holders] of slotHolders) {
      for (const holder of holders) {
        if (!holder.container || !shownOnStage(holder.container)) continue;
        shown.add(slotId);
        if (holder.imageSprite || holder.animSprites?.length || holder.spineRig) pictured.add(slotId);
      }
    }
    for (const [slotId, holders] of modelHolders) {
      for (const holder of holders) {
        const ph = holder.placeholder;
        if (!ph || ph.removed || ph.isDisposed || holder.shown === false) continue;
        shown.add(slotId);
        // A model the game builds itself is its art, as one made elsewhere is; only Wing's plain box stands in. The
        // agent of a tower defence, told its built models were stand-ins, had exported each into a .glb for its slot.
        if (holder.built || (holder.model && !holder.model.removed)) pictured.add(slotId);
      }
    }
    return {
      shown: [...shown].slice(0, 200),
      standIns: [...shown].filter(id => !pictured.has(id)).slice(0, 200)
    };
  }

  /**
   * The stand-in of each 3D slot whose model the game still builds itself: the first of each slot id, and how many
   * the slot has. Wing reads their shapes to check the models and to draw them in a sheet (`server/model-check.mjs`).
   */
  function getStandIns() {
    const out = [];
    for (const [slotId, holders] of modelHolders) {
      let thing = null;
      let count = 0;
      for (const holder of holders) {
        const ph = holder.placeholder;
        if (!ph || ph.removed || ph.isDisposed || (holder.model && !holder.model.removed)) continue;
        count++;
        thing ??= ph;
      }
      if (thing) out.push({ slotId, thing, count });
    }
    return out;
  }

  /**
   * The loaded model of each 3D slot on the stage now, as `getStandIns` gives the ones built in code: the first of each
   * slot id by its node in the world, the slot whose file it shows (its own, or that of its kind) with the address, how
   * many the slot has, and the names of the clips the file carries.
   */
  function getSlotModels() {
    const out = [];
    for (const [slotId, holders] of modelHolders) {
      const shown = [...holders].filter(({ model, placeholder: ph }) => {
        return model && !model.removed && ph && !ph.removed && !ph.isDisposed;
      });
      if (!shown.length) continue;
      const [{ asset, model }] = shown;
      const clips = asset?.resolved?.animations;
      out.push({
        slotId,
        source: slotSource(slotId, true) || slotId,
        url: asset?.url ?? null,
        object: model.node ?? model,
        count: shown.length,
        clips: Array.isArray(clips) ? clips.filter(Boolean).map(clip => String(clip.name ?? '')) : []
      });
    }
    return out;
  }

  /** Where an object is drawn among all others: its place in each container it sits in, from the stage down. */
  function drawOrder(node) {
    const order = [];
    for (let at = node; at?.parent?.getChildIndex; at = at.parent) order.unshift(retroDisplay.index(at));
    return order;
  }

  /** Below 0 where the first is drawn before the second, and so under it. */
  function compareOrder(a, b) {
    const at = a.findIndex((place, i) => place !== b[i]);
    return at < 0 ? a.length - b.length : a[at] - (b[at] ?? -1);
  }

  /** What takes the touches of the whole stage, from corner to corner, or null: an open panel's shade does. */
  function stageCover() {
    const { width, height } = shownRect();
    try {
      const { stage } = runtime.rawGame.browser;
      const top = stage.hitTest(1, 1);
      return top === stage.hitTest(width - 1, height - 1) ? top : null;
    } catch {
      // A scene of too many objects is not searched.
      return null;
    }
  }

  // The inspector needs the entire authored box even for a row outside a scroll window.
  // The overlay and image capture also need the intersection of all enclosing windows.
  function widgetClip(node, sx, sy) {
    let clip;
    for (let at = node.parent; at; at = at.parent) {
      const bounds = at.clipRect;
      if (!bounds) continue;
      const box = boxOnStage(at, bounds);
      const left = Math.max(clip?.left ?? -Infinity, box.left * sx);
      const top = Math.max(clip?.top ?? -Infinity, box.top * sy);
      const right = Math.min(clip ? clip.left + clip.width : Infinity, (box.left + box.width) * sx);
      const bottom = Math.min(clip ? clip.top + clip.height : Infinity, (box.top + box.height) * sy);
      clip = { left, top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
    }
    return clip;
  }

  function widgetState(node) {
    const entry = widgetEntries.get(node);
    if (!entry?.scroll) return {};
    return {
      scrollY: entry.scroll.scrollY,
      maxScrollY: entry.scroll.maxY,
      ...(entry.list && { selectedIndex: entry.list.selected })
    };
  }

  // The layout editor works in the game's units. Report the actual local bounds (including
  // text alignment) through every ancestor transform, then convert them to canvas-relative CSS pixels.
  function retroBoxes(rect) {
    const screen = shownRect();
    const sx = rect.width / screen.width;
    const sy = rect.height / screen.height;
    const found = [];
    for (const rec of entities.values()) {
      const n = rec.node;
      if (!uiEntity(rec) || !shownOnStage(n)) continue;
      // A popup's full-screen dimmer is not the card the user is trying to drag.
      let bounds = ownBounds(rec);
      if (rec.kind === 'text') {
        // Select-all then Backspace must not remove the inspector before the new words are typed.
        if (bounds?.width && bounds.height) rec.lastBounds = bounds;
        else if (rec.original?.text !== undefined || rec.dynamic)
          bounds = rec.lastBounds || { x: 0, y: 0, width: n.size, height: n.size };
      }
      if (!bounds || !(bounds.width > 0 && bounds.height > 0)) continue;
      const box = boxOnStage(n, bounds);
      const left = box.left * sx,
        top = box.top * sy,
        right = left + box.width * sx,
        bottom = top + box.height * sy;
      if (!(right > left && bottom > top)) continue;
      // Numeric position edits may put a control outside the canvas. Keep its layer available for reset.
      const onCanvas = right > 0 && bottom > 0 && left < rect.width && top < rect.height;
      if (!onCanvas && !rec.uiSpec?.parentId && !layoutOverrideFor(rec.layoutId || rec.id)) continue;
      const origin = n.parent.localToGlobal(0, 0);
      const px = n.parent.localToGlobal(1, 0);
      const py = n.parent.localToGlobal(0, 1);
      // An axis-aligned drag cannot be inverted through a rotated or skewed parent.
      const aligned = Math.abs(px.y - origin.y) < 1e-6 && Math.abs(py.x - origin.x) < 1e-6;
      const text = uiText(rec);
      const spec = rec.uiSpec;
      const words = text?.text ?? spec?.text;
      const editable = Boolean(rec.isUiWidget || (rec.layoutId ? rec.signature : !/^ent_\d+$/.test(rec.id)));
      const entry = {
        id: rec.layoutId || rec.id,
        signature: rec.signature,
        shared: rec.shared || undefined,
        editable: aligned && editable && !rec.dynamic && !isScrolled(n),
        dynamic: rec.dynamic,
        label: rec.original?.text !== undefined ? text.text || rec.label : rec.label,
        role: rec.role,
        kind: rec.kind,
        slotId: rec.slotId,
        tunableKeys: rec.tunableKeys,
        isSpawnedProp: rec.isSpawnedProp,
        isUiWidget: rec.isUiWidget,
        uiSpec: spec,
        ...(spec && { clip: widgetClip(n, sx, sy) }),
        ...retroDisplay.frame(n),
        source: rec.source,
        color: hexString(rec.color),
        cx: (left + right) / 2,
        cy: (top + bottom) / 2,
        left,
        top,
        width: right - left,
        height: bottom - top,
        props: {
          x: n.x,
          y: n.y,
          rotation: n.rotation,
          scaleX: n.scaleX,
          scaleY: n.scaleY,
          alpha: n.alpha,
          parentScaleX: px.x - origin.x,
          parentScaleY: py.y - origin.y,
          ...widgetState(n),
          room: roomBeside(n),
          // Words in runs of several looks are not one line to type over.
          text: words === undefined || Array.isArray(words) ? undefined : String(words),
          color: hexString(text?.color) ?? spec?.color,
          fontSize: text?.size ?? spec?.fontSize
        }
      };
      // A large read-only background must not intercept a drag on an editable control.
      found.push({ entry, order: [entry.isUiWidget ? 2 : entry.editable ? 1 : 0, ...drawOrder(n)] });
    }
    // The editor lays its boxes over each other in this order, as the game draws what they stand for.
    return found.sort((a, b) => compareOrder(a.order, b.order)).map(({ entry }) => entry);
  }

  // A drag can send dozens of snapshots. Reuse the art and its text rasters while only
  // the coordinates and scale change. Other edits remount the widgets in authored order.
  function mountDraftWidgets(widgets) {
    const art = (key, value) => (key === 'x' || key === 'y' || key === 'scale' ? undefined : value);
    const move = JSON.stringify(layout.uiWidgets, art) === JSON.stringify(widgets, art);
    layout.uiWidgets = widgets;
    if (move) {
      const byId = new Map(widgets.map(item => [item.id, item]));
      for (const { container, spec } of spawnedUiWidgets) {
        const next = byId.get(spec.id);
        Object.assign(spec, { x: next.x, y: next.y, scale: next.scale });
        container.scaleX = container.scaleY = next.scale ?? 1;
      }
      placeUiWidgets();
      return;
    }
    replaceUiWidgets();
  }

  // Only an explicit image request reads pixels. Draw into the clipped canvas directly so neither
  // the rest of the stage nor a timeline snapshot is returned to the editor.
  async function captureControl(id) {
    if (!runtime.pausedByStudio) return {};
    const rect = runtime.rawGame.canvas.getBoundingClientRect();
    const box = retroBoxes(rect).find(b => b.id === id && b.editable);
    if (!box) return {};
    const clip = box.clip ?? box;
    const left = Math.max(0, box.left, clip.left),
      top = Math.max(0, box.top, clip.top);
    const width = Math.min(rect.width, box.left + box.width, clip.left + clip.width) - left;
    const height = Math.min(rect.height, box.top + box.height, clip.top + clip.height) - top;
    if (!(width > 0 && height > 0)) return {};
    const scale = Math.min(2, 384 / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.translate(-left * scale, -top * scale);
    for (let i = 0; i < 12; i++) {
      await afterNextFrame();
      if (drawStage(ctx, rect.width * scale, rect.height * scale) === 'drawn')
        return { picture: canvas.toDataURL('image/png') };
    }
    return {};
  }

  // The layer list is still available when an artist hides a control. These masks never enter
  // layout.json and are removed before gameplay or a scene change.
  const maskedControls = new Set();
  async function applyRetroLayout({
    layout: next,
    playing,
    sceneId,
    hidden,
    hiddenScene,
    captureId,
    inspectOnly,
    allowPendingDisplay
  }) {
    if (inspectOnly) return retroFrame();
    if (captureId) return captureControl(captureId);
    for (const node of maskedControls) {
      if (!node.isDisposed && !node.removed) node.visible = true;
    }
    maskedControls.clear();
    if (sceneId && !sceneDefs.has(sceneId)) throw Error('找不到指定的场景。');
    const game = runtime.rawGame;
    const widgets = next?.uiWidgets || [];
    const switching = sceneId && sceneId !== activeSceneId;
    const refresh = JSON.stringify(layout.uiWidgets) !== JSON.stringify(widgets);
    layout.overrides = { ...next?.overrides };
    if (switching) {
      layout.uiWidgets = widgets;
      await wing.scenes.goto(sceneId);
    } else {
      if (refresh) mountDraftWidgets(widgets);
      applyScreenControls();
    }
    if (awaitingPresentation && !playing) {
      // Give a deferred mount one bounded opportunity to finish loading its first texts.
      for (let retry = 0; retry < 30; retry++) {
        if (!awaitingControls && [...entities.values()].some(rec => rec.signature && shownOnStage(rec.node))) break;
        await new Promise(resolve => setTimeout(resolve, 16));
      }
      awaitingPresentation = false;
      game.pause();
    }
    if (runtime.pausedByStudio !== !playing) {
      runtime.pausedByStudio = !playing;
      // While editing, an initially hidden popup must be available for selection.
      for (const { spec, container, scroll, list } of spawnedUiWidgets) {
        if (spec.kind === 'popup-panel') {
          container.visible = !playing || !spec.initialHidden;
          retroDisplay.modal(container, spec, playing && container.visible);
        }
        if (scroll) {
          scroll.enabled = !!playing;
          scroll.touchChildren = !!playing;
          if (!playing) {
            if (list) list.selected = -1;
            scroll.scrollY = spec.scrollY ?? 0;
          }
        }
      }
      if (playing) {
        // Ignore later controls created by gameplay after an empty first screen.
        awaitingControls = false;
        if (runtime.retainPausedFrame) game.invalidate?.();
        game.resume();
      } else {
        game.pause();
        // A popup brought forward during play should not change the editor's layer order.
        for (const { spec, container } of spawnedUiWidgets) if (!spec.parentId) game.toFront?.(container);
      }
      followPause();
    }
    const ready = retroDisplay.finish();
    // Only an editor that polls pending previews can request an immediate geometry response.
    // Play mode and callers requesting a completed render still wait for pixel picking.
    if (playing || !allowPendingDisplay) await ready;
    const frame = retroFrame();
    if (!playing && Array.isArray(hidden) && (!hiddenScene || hiddenScene === activeSceneId)) {
      const mask = new Set(hidden);
      for (const rec of entities.values()) {
        if (!mask.has(rec.layoutId || rec.id) || !uiEntity(rec) || !shownOnStage(rec.node)) continue;
        maskedControls.add(rec.node);
        rec.node.visible = false;
      }
    }
    return frame;
  }

  function retroFrame() {
    const { left, top, width, height } = runtime.rawGame.canvas.getBoundingClientRect();
    const rect = { left, top, width, height };
    return {
      designWidth: runtime.designWidth,
      designHeight: runtime.designHeight,
      screen: shownRect(),
      rect,
      currentScene: activeSceneId,
      scenes: wing.scenes.list(),
      boxes: retroBoxes(rect),
      dataKeys: { state: Object.keys(runtime.latestState), save: Object.keys(saveMem), tuning: Object.keys(tuning) }
    };
  }

  function getEntityScreenBoxes() {
    const g = runtime.rawGame;
    const stage = stageOnPage();
    if (!stage) return [];
    const { rect, scaleX, scaleY } = stage;
    const out = [];

    for (const [id, rec] of entities.entries()) {
      const n = rec.node;
      if (!n || n.isDisposed || n.removed || n.visible === false) continue;

      if (runtime.mode === '3d' && n.x !== undefined && n.z !== undefined && runtime.project3D && g.camera?.node) {
        try {
          const vp = runtime.project3D(
            g.camera.node,
            [n.x, (n.y || 0) + (n.middleY || 0), n.z],
            rect.width,
            rect.height
          );
          if (!vp?.inFront || !Number.isFinite(vp.x) || !Number.isFinite(vp.y)) continue;
          const source = rec.kind === 'slot3d' && rec.slotId ? slotSource(rec.slotId, true) : null;
          const radiusPx = Math.max(24, (n.halfX || 0.6) * 90 * (n.scale || 1));
          out.push({
            id,
            label: rec.label,
            role: rec.role,
            kind: rec.kind,
            slotId: rec.slotId,
            replacementSlotId: source && isModelUrl(slots[source]) ? source : undefined,
            tunableKeys: rec.tunableKeys,
            source: rec.source,
            color: hexString(n.color ?? rec.color),
            cx: vp.x,
            cy: vp.y,
            left: vp.x - radiusPx,
            top: vp.y - radiusPx,
            width: radiusPx * 2,
            height: radiusPx * 2,
            props: {
              x: Number((n.x || 0).toFixed(2)),
              y: Number((n.y || 0).toFixed(2)),
              z: Number((n.z || 0).toFixed(2)),
              glow: Number((n.glow || 0).toFixed(2)),
              scale: Number((n.scale || 1).toFixed(2))
            }
          });
        } catch {
          // ignore projection edge case
        }
        continue;
      }

      // 2D DisplayObject
      if (!shownOnStage(n)) continue;
      const { box, origin, middle } = placeOnStage(rec);
      out.push({
        id,
        label: rec.label,
        role: rec.role,
        kind: rec.kind,
        slotId: rec.slotId,
        tunableKeys: rec.tunableKeys,
        isSpawnedProp: Boolean(rec.isSpawnedProp),
        isUiWidget: Boolean(rec.isUiWidget),
        uiSpec: rec.uiSpec ? { ...rec.uiSpec } : null,
        ...(rec.uiSpec && { clip: widgetClip(n, scaleX, scaleY) }),
        source: rec.source,
        color: hexString(rec.color),
        cx: middle.x * scaleX,
        cy: middle.y * scaleY,
        left: box.left * scaleX,
        top: box.top * scaleY,
        width: box.width * scaleX,
        height: box.height * scaleY,
        // Where its own x and y put it on the stage: `moveEntity` takes such a place.
        stageX: origin.x,
        stageY: origin.y,
        props: {
          x: Math.round(Number(n.x) || 0),
          y: Math.round(Number(n.y) || 0),
          rotation: Math.round(Number(n.rotation) || 0),
          scaleX: Number((n.scaleX ?? 1).toFixed(2)),
          scaleY: Number((n.scaleY ?? 1).toFixed(2)),
          ...widgetState(n),
          alpha: Number((n.alpha ?? 1).toFixed(2))
        }
      });
    }
    return out;
  }

  const svgRasterCache = new Map();
  async function ensureWebglCompatibleImageUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string' || typeof document === 'undefined') return rawUrl;
    const isSvg = /\.svg(\?|$)/i.test(rawUrl) || rawUrl.startsWith('data:image/svg+xml');
    if (!isSvg) return rawUrl;
    if (svgRasterCache.has(rawUrl)) return svgRasterCache.get(rawUrl);
    const pngBlobUrl = await new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        try {
          const w = Math.max(64, img.naturalWidth || 256);
          const h = Math.max(64, img.naturalHeight || 256);
          const c = document.createElement('canvas');
          c.width = w;
          c.height = h;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0, w, h);
          c.toBlob(blob => {
            if (!blob) {
              reject(new Error('SVG 转纹理失败'));
              return;
            }
            resolve(URL.createObjectURL(blob));
          }, 'image/png');
        } catch (e) {
          reject(e);
        }
      };
      img.onerror = () => reject(new Error(`加载 SVG 失败: ${rawUrl}`));
      img.src = rawUrl;
    });
    svgRasterCache.set(rawUrl, pngBlobUrl);
    return pngBlobUrl;
  }

  /** A sound file, by its name or, inside an exported page, by its data type. */
  function isAudioUrl(url) {
    return typeof url === 'string' && (/\.(mp3|wav|ogg|m4a)(\?|$)/i.test(url) || url.startsWith('data:audio/'));
  }

  /** Gives a picture, skeleton or sound slot a file, from the workbench. */
  async function applySlot2D(slotId, url) {
    const before = new Map([...slotHolders.keys()].map(id => [id, slotFile(id, false)]));
    slots[slotId] = url;
    if (
      audioKinds.has(slotId) ||
      isAudioUrl(url) ||
      Array.isArray(slotSounds[slotId]) ||
      /^(?:sfx|voice)-|-sfx$|-bgm$/.test(slotId)
    ) {
      if (!url) {
        audioSlotUrls.delete(slotId);
        // Emptied, the music slot that plays gives way to another's file, or to the game's own music.
        if (bgmAudioEl && bgmSlotId === slotId) stopBgm();
      } else {
        audioSlotUrls.set(slotId, url);
        // A file the workbench gives again is tried again. It is heard at once where the game plays its music.
        if (isMusicSlot(slotId)) {
          failedBgm.delete(url);
          if (musicWanted()) playBgm(url, slotId);
        }
      }
      // A sound the game loops now plays from the slot's new file, or from the engine when the slot is emptied.
      for (const loop of soundLoops) loop.attach();
      postToWorkbench('slot-applied', { slotId, url });
      return { state: 'registered' };
    }

    const g = runtime.rawGame;
    if (!g) return;
    // A picture the game draws through `wing.asset`, and the things of the slot's kind, read the file when they were
    // made: the stage loads again to show the new one.
    const ofKind = [...slotHolders.keys()].some(id => id !== slotId && slotFile(id, false) !== before.get(id));
    if (!slotHolders.has(slotId) || ofKind) {
      postToWorkbench('slot-reload', { slotId });
      return { state: 'reload' };
    }
    // Emptied, a thing of a kind shows its kind's picture again.
    const source = slotSource(slotId, false);
    await showSlot2D(slotId, source ? slots[source] : null, source || slotId);
  }

  /**
   * Shows a file in the stand-in of a `wing.slot2d` call, or its own drawing again without one. `source` is the slot
   * whose file it is, its own or its kind's, which the workbench hears of.
   */
  async function showSlot2D(slotId, url, source = slotId) {
    const holders = slotHolders.get(slotId);
    if (!holders || !holders.size || !runtime.rawGame) return;
    // A hot replacement of the same slot must never join its previous read.
    if (bonesBatch.get(url)?.slots.has(slotId)) bonesBatch.delete(url);
    await Promise.all([...holders].map(holder => showHolder2D(holder, slotId, url, source)));
  }

  const isBonesUrl = url => typeof url === 'string' && /\.bones\.json(?:[?#]|$)/i.test(url);

  // Only the last request per type survives loading. Bound and copy nested
  // masks and points so later game mutations cannot edit a pending request.
  function setRigControls(thing, method, list, max) {
    const h = actorHolders.get(thing);
    if (!h || thing.isDisposed || thing.removed || (list !== null && (!Array.isArray(list) || list.length > max)))
      return false;
    const player = h.spineRig?.player;
    if (player?.[method]) return player[method](list);
    if (h.spineRig || !isBonesUrl(slotFile(h.slotId, false))) return false;
    if (!list?.length) {
      if (h.controls) delete h.controls[method];
      return false;
    }
    let remaining = 16384;
    function copy(value, depth) {
      if (--remaining < 0 || depth > 4) throw Error();
      if (Number.isFinite(value) || typeof value === 'boolean') return value;
      if (typeof value === 'string' && value.length <= 256) return value;
      if (Array.isArray(value) && value.length <= 128) return value.map(item => copy(item, depth + 1));
      if (!value || typeof value !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(value)))
        throw Error();
      const keys = Object.keys(value);
      if (keys.length > 16 || keys.some(key => key.length > 32 || Object.hasOwn(Object.prototype, key))) throw Error();
      return Object.fromEntries(keys.map(key => [key, copy(value[key], depth + 1)]));
    }
    try {
      const snapshot = copy(list, 0);
      (h.controls ??= {})[method] = snapshot;
    } catch {
      return false;
    }
    return false;
  }

  // Resolve early requests once the actual atlas is known, before the first mesh is drawn.
  function applyWardrobe(holder, actor) {
    if (holder.wantedSkin && actor.setSkin) {
      try {
        actor.setSkin(holder.wantedSkin);
      } catch {
        holder.wantedSkin = null;
      }
    }
    if (actor.setLayers) {
      for (const [method, list] of Object.entries(holder.controls ?? {})) actor[method](list);
      holder.controls = undefined;
      const state = holder.animationState;
      if (state) {
        if (actor.clips.includes(state.name)) actor.play(state.name, state.options);
        else holder.animationState = undefined;
      }
    }
    if (holder.wantedExpression && actor.setExpression) {
      const { name, seconds } = holder.wantedExpression;
      if (!actor.setExpression(name, seconds) || seconds !== undefined) holder.wantedExpression = undefined;
    }
    if (holder.wantedAttachments && actor.setAttachment) {
      for (const [slot, key] of holder.wantedAttachments) {
        if (!actor.setAttachment(slot, key)) holder.wantedAttachments.delete(slot);
      }
    }
  }

  // Share work only within the current synchronous group of slot creations.
  // Clear before awaiting any I/O so later retries and hot edits see fresh bytes.
  const bonesBatch = new Map();
  function loadBonesBatch(slotId, url, game) {
    let batch = bonesBatch.get(url);
    if (!batch || batch.round !== runtime.round || batch.game !== game) {
      if (!bonesBatch.size) Promise.resolve().then(() => bonesBatch.clear());
      batch = { slots: new Set(), round: runtime.round, game, read: readBonesAsset(url, game) };
      bonesBatch.set(url, batch);
    }
    batch.slots.add(slotId);
    return batch.read;
  }

  async function readSkeleton(url) {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) throw Error('Skeleton HTTP ' + res.status);
    return res.json();
  }

  async function readAtlas(url) {
    const reply = await fetch(url, { cache: 'no-store' });
    if (!reply.ok) throw Error('Atlas HTTP ' + reply.status);
    return reply.text();
  }

  async function readBonesAsset(url, game) {
    const spineDoc = await readSkeleton(url);
    const meta = spineDoc._wingBonesMeta;
    if (!meta?.atlasUrl || typeof kit?.Mesh2D?.createBinding !== 'function' || !game.engine)
      throw Error('白鹭龙骨需要图集和支持 Mesh2D 的引擎。');
    const [module, atlasText] = await Promise.all([import('./bones-player.mjs'), readAtlas(meta.atlasUrl)]);
    const { _wingSpineMeta, ...skeleton } = spineDoc;
    return { spineDoc, mount: module.prepareBones(skeleton, atlasText) };
  }

  async function prepareSpine(spineDoc, atlasUrl) {
    const [module, atlasText] = await Promise.all([import('./spine-player.mjs'), readAtlas(atlasUrl)]);
    const { _wingSpineMeta, ...skeleton } = spineDoc;
    return options => module.mountSpine({ ...options, skeleton, atlasText });
  }

  async function showHolder2D(holder, slotId, url, source = slotId) {
    const g = runtime.rawGame;
    if (!holder || !g || holder.container?.isDisposed || holder.container?.removed) return;
    const asked = runtime.round;
    const ticket = (holder.ticket = (holder.ticket ?? 0) + 1);
    const stale = () =>
      runtime.round !== asked || ticket !== holder.ticket || holder.container?.removed || holder.container?.isDisposed;

    const loading = [];
    const clearMountedVisuals = () => {
      if (holder.imageSprite) {
        try {
          g.remove(holder.imageSprite);
        } catch {}
        holder.imageSprite = null;
      }
      if (Array.isArray(holder.animSprites) && holder.animSprites.length) {
        for (const sp of holder.animSprites) {
          try {
            g.remove(sp);
          } catch {}
        }
        holder.animSprites = [];
      }
      if (holder.spineRig?.rootNode) {
        try {
          holder.spineRig.player?.dispose();
        } catch {}
        try {
          g.remove(holder.spineRig.rootNode);
        } catch {}
        holder.spineRig = null;
      }
    };

    if (!url) {
      clearMountedVisuals();
      if (holder.fallbackSprite) holder.fallbackSprite.visible = true;
      return;
    }
    try {
      // Standalone HTML marks an inlined descriptor with a URL fragment.
      const bones = isBonesUrl(url);
      if (bones || (typeof url === 'string' && /\.spine\.json(?:[?#]|$)/i.test(url))) {
        const batch = bones ? await loadBonesBatch(slotId, url, g) : undefined;
        const spineDoc = batch ? batch.spineDoc : await readSkeleton(url);
        const meta = (bones ? spineDoc._wingBonesMeta : spineDoc._wingSpineMeta) || {};
        if (
          (bones || /^4\.3\./.test(String(spineDoc.skeleton?.spine ?? ''))) &&
          meta.atlasUrl &&
          typeof kit?.Mesh2D?.createBinding === 'function' &&
          g.engine
        ) {
          const mount = batch ? batch.mount : await prepareSpine(spineDoc, meta.atlasUrl);
          if (stale()) return;
          const skelH = Number(spineDoc.skeleton?.height) || 144;
          const contain = bones && holder.fitRig === 'contain';
          const box = (contain ? mount.idleBounds?.() : null) ?? spineDoc.skeleton;
          const fit =
            contain &&
            box?.width > 0 &&
            box?.height > 0 &&
            [box.width, box.height, box.x ?? 0, box.y ?? 0, holder.width, holder.height].every(Number.isFinite) &&
            holder.width > 0 &&
            holder.height > 0;
          const rigScale = fit
            ? Math.min(holder.width / box.width, holder.height / box.height)
            : Math.max(0.35, Math.min(2.2, (holder.height * 1.15) / skelH));
          const rootNode = g.sprite(undefined, holder.container);
          rootNode.scaleX = rootNode.scaleY = rigScale;
          // The player turns bone Y up into screen Y down. Center the visible
          // idle rectangle, keeping the same anchor through animation and flips.
          const centeredX = fit ? -((box.x ?? 0) + box.width / 2) * rigScale : 0;
          if (fit) {
            rootNode.x = centeredX;
            rootNode.y = ((box.y ?? 0) + box.height / 2) * rigScale;
          }
          let player;
          try {
            player = await mount({
              egret: kit,
              engine: g.engine,
              nativeTextures: typeof window !== 'undefined' && window.__WING_NATIVE__ ? g.browser : undefined,
              parent: rootNode,
              initialize: bones ? actor => !stale() && applyWardrobe(holder, actor) : undefined,
              pageUrl: name =>
                meta.pageUrls?.[name] ??
                meta.textureUrl ??
                (bones
                  ? undefined
                  : new URL(
                      name,
                      new URL(meta.atlasUrl, typeof location !== 'undefined' ? location.href : 'http://localhost/')
                    ).href)
            });
            if (stale()) {
              player.dispose();
              if (!rootNode.isDisposed) g.remove(rootNode);
              return;
            }
            const idleClip = player.clips.find(c => /^(idle|stand|wait|rest)/i.test(c)) ?? player.clips[0];
            if (idleClip && !(bones && holder.animationState)) player.play(idleClip, { mix: 0 });
            if (!bones) applyWardrobe(holder, player);
          } catch (error) {
            player?.dispose();
            if (!rootNode.isDisposed) g.remove(rootNode);
            throw error;
          }
          clearMountedVisuals();
          holder.spineRig = { spineDoc, rootNode, rigScale, centeredX, player, animTime: 0 };
          if (holder.fallbackSprite) holder.fallbackSprite.visible = false;
          postToWorkbench('slot-applied', { slotId: source, url, spine: !bones, bones, animations: player.clips });
          return;
        }
        if (bones) throw Error('白鹭龙骨需要图集和支持 Mesh2D 的引擎。');
        const texUrl = meta.textureUrl;
        if (texUrl && typeof Image !== 'undefined' && typeof document !== 'undefined') {
          const atlasImg = await new Promise((resolve, reject) => {
            const im = new Image();
            im.crossOrigin = 'anonymous';
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = texUrl;
          });

          if (stale()) return;
          const skelH = Number(spineDoc.skeleton?.height) || 144;
          const rigScale = Math.max(0.35, Math.min(2.2, (holder.height * 1.15) / skelH));
          const rootNode = g.sprite(undefined, holder.container);
          rootNode.scaleX = rigScale;
          rootNode.scaleY = rigScale;

          loading.push(rootNode);
          const boneNodes = new Map();
          const baseTransforms = new Map();
          for (const b of spineDoc.bones || []) {
            const parentNode = b.parent && boneNodes.has(b.parent) ? boneNodes.get(b.parent) : rootNode;
            const bn = g.sprite(undefined, parentNode);
            bn.x = Number(b.x) || 0;
            bn.y = Number(b.y) || 0;
            bn.rotation = Number(b.rotation) || 0;
            bn.scaleX = b.scaleX ?? 1;
            bn.scaleY = b.scaleY ?? 1;
            boneNodes.set(b.name, bn);
            baseTransforms.set(b.name, {
              x: bn.x,
              y: bn.y,
              rotation: bn.rotation,
              scaleX: bn.scaleX,
              scaleY: bn.scaleY
            });
          }

          const skinEntry = Array.isArray(spineDoc.skins)
            ? (spineDoc.skins.find(s => s.name === 'default') || spineDoc.skins[0])?.attachments || {}
            : spineDoc.skins?.default || {};

          const regions = meta.regions || {};
          for (const slotDef of spineDoc.slots || []) {
            const boneNode = boneNodes.get(slotDef.bone) || rootNode;
            const attName = slotDef.attachment;
            if (!attName) continue;
            const attMeta = skinEntry[slotDef.name]?.[attName] || {};
            const reg = regions[attName] || regions[slotDef.name];
            if (!reg) continue;

            const cw = Math.max(1, Number(reg.width) || 32);
            const ch = Math.max(1, Number(reg.height) || 32);
            const cnv = document.createElement('canvas');
            cnv.width = cw;
            cnv.height = ch;
            const ctx2d = cnv.getContext('2d');
            ctx2d.drawImage(atlasImg, Number(reg.x) || 0, Number(reg.y) || 0, cw, ch, 0, 0, cw, ch);
            const partBlobUrl = await new Promise(resolve => {
              cnv.toBlob(b => resolve(b ? URL.createObjectURL(b) : cnv.toDataURL('image/png')), 'image/png');
            });

            await g.image(partBlobUrl, {
              x: Number(attMeta.x) || 0,
              y: Number(attMeta.y) || 0,
              width: Number(attMeta.width) || cw,
              height: Number(attMeta.height) || ch,
              layer: boneNode
            });
          }

          if (stale()) return;
          loading.length = 0;
          clearMountedVisuals();
          holder.spineRig = {
            spineDoc,
            rootNode,
            rigScale,
            boneNodes,
            baseTransforms,
            animTime: 0
          };
          if (holder.fallbackSprite) holder.fallbackSprite.visible = false;
          postToWorkbench('slot-applied', {
            slotId: source,
            url,
            spine: true,
            animations: Object.keys(spineDoc.animations || {})
          });
          return;
        }
      }

      if (typeof url === 'string' && /\.sheet\.json(?:[?#]|$)/i.test(url)) {
        const res = await fetch(url, { cache: 'no-store' });
        const sheet = await res.json();
        const frameUrls = Array.isArray(sheet.frames) ? sheet.frames : [];
        if (frameUrls.length > 0) {
          const loaded = loading;
          for (let i = 0; i < frameUrls.length; i++) {
            const texUrl = await ensureWebglCompatibleImageUrl(frameUrls[i]);
            const sp = await g.image(texUrl, {
              x: 0,
              y: 0,
              width: holder.width,
              height: holder.height,
              layer: holder.container
            });
            loaded.push(sp);
            if (stale()) return;
            sp.visible = false;
          }
          clearMountedVisuals();
          holder.animSprites = loaded.splice(0);
          holder.fourState = sheet.type === 'wing-anim-4state' && holder.animSprites.length === 4;
          holder.frameRate = Number.isFinite(sheet.fps) && sheet.fps > 0 ? sheet.fps : 10;
          holder.framePosition = 0;
          holder.animSprites[0].visible = true;
          if (holder.fallbackSprite) holder.fallbackSprite.visible = false;
          postToWorkbench('slot-applied', {
            slotId: source,
            url,
            animated: true,
            frameCount: holder.animSprites.length
          });
          return;
        }
      }

      const texUrl = await ensureWebglCompatibleImageUrl(url);
      const img = await g.image(texUrl, {
        x: 0,
        y: 0,
        width: holder.width,
        height: holder.height,
        layer: holder.container
      });
      if (stale()) {
        if (!img.isDisposed) g.remove(img);
        return;
      }
      clearMountedVisuals();
      holder.imageSprite = img;
      if (holder.fallbackSprite) holder.fallbackSprite.visible = false;
      postToWorkbench('slot-applied', { slotId: source, url });
    } catch (err) {
      // A slot whose screen ended while its file loaded is not shown, and that is no fault of its file.
      if (stale()) return;
      runtime.warnings.push(`资产槽 ${slotId} 加载失败: ${err?.message || err}`);
    } finally {
      for (const part of loading) if (!part.isDisposed && !part.removed) g.remove(part);
    }
  }

  /** The sounds an audio slot replaces. */
  function soundsOfSlot(slotId) {
    if (audioKinds.get(slotId) === 'audio_bgm' || isMusicSlot(slotId)) return [];
    const named = slotSounds[slotId];
    if (Array.isArray(named) && named.length) return named;
    return slotId.startsWith('sfx-') ? [slotId.slice(4)] : [];
  }

  /** The file that stands in for a sound the game plays, when an audio slot replaces it. */
  function replacementForSound(name) {
    for (const [slotId, url] of audioSlotUrls) {
      if (url && soundsOfSlot(slotId).includes(name)) return url;
    }
    return null;
  }

  function isModelUrl(url) {
    return typeof url === 'string' && (/\.(glb|gltf)(\?|#|$)/i.test(url) || url.startsWith('data:model/gltf'));
  }

  /** The parts of a 3D look the engine reads. */
  const LOOK_PARTS_3D = ['background', 'sky', 'ground', 'light', 'sun', 'sunIntensity', 'sunFrom', 'fog'];

  /**
   * A 3D look as the engine reads it. `fog` is how thick the air is, 0 to about 0.06; a model that writes fog the way
   * three.js does gives it a colour, near and far, and a thickness of millions hides the whole world in the background
   * colour. What the engine cannot read is left out and reported.
   */
  function readableLook3D(look) {
    if (!look || typeof look !== 'object') return look;
    const kept = {};
    const left = [];
    for (const [part, value] of Object.entries(look)) {
      if (!LOOK_PARTS_3D.includes(part)) left.push(part);
      else if (part === 'fog' && !(Number(value) >= 0 && Number(value) <= 1)) {
        left.push(`fog: ${Number.isInteger(value) ? '0x' + value.toString(16).padStart(6, '0') : String(value)}`);
      } else kept[part] = value;
    }
    if (left.length) {
      const warning =
        `game.look 没有采用 ${left.join('、')}：fog 是空气的浓度（0 清澈、0.02 薄雾、0.06 浓雾），雾的颜色就是 background；` +
        `look 只认 ${LOOK_PARTS_3D.join('、')}`;
      runtime.warnings.push(warning);
      try {
        console.warn('[Wing] ' + warning);
      } catch {}
    }
    return kept;
  }

  /**
   * Whether a stand-in is a thing of the engine, drawn by its `node`. Wing then hides only its drawing while its model
   * shows, and the game's hit tests, taps and `visible` keep working on it.
   */
  function isEngineThing(thing) {
    return Boolean(
      thing && typeof thing === 'object' && thing.node && typeof thing.node === 'object' && 'visible' in thing.node
    );
  }

  /**
   * Makes a stand-in's `visible` the game's own: what the game sets is kept, and shows or hides the model in its place,
   * while Wing hides the stand-in's drawing alone whenever a model shows. The engine's `near`, `overlaps`, `hits` and
   * `pushOut` pass over a hidden thing, so hiding the stand-in itself would stop the game's rules where a model stands.
   */
  function keepVisibility(holder) {
    const ph = holder.placeholder;
    holder.shown = ph?.visible !== false;
    if (!isEngineThing(ph) || Object.prototype.hasOwnProperty.call(ph, 'visible')) return;
    try {
      Object.defineProperty(ph, 'visible', {
        configurable: true,
        enumerable: false,
        get: () => holder.shown,
        set: value => {
          holder.shown = value === true;
          drawStandIn(holder);
        }
      });
      holder.ownsVisibility = true;
    } catch {}
  }

  /** Draws a stand-in, or the model in its place, as the game shows the stand-in. */
  function drawStandIn(holder) {
    const ph = holder.placeholder;
    if (!ph || ph.removed) return;
    const model = holder.model && !holder.model.removed ? holder.model : null;
    const hideStandIn = Boolean(model || holder.loadingModel);
    if (!holder.ownsVisibility) {
      ph.visible = !hideStandIn;
      return;
    }
    ph.node.visible = holder.shown && !hideStandIn;
    if (model) model.visible = holder.shown;
  }

  /** Takes a slot's model out of the world and releases what it loaded; the stand-in shows again. */
  function clearSlotModel(holder) {
    const g = runtime.rawGame;
    holder.loadingModel = false;
    if (holder.model) {
      try {
        g?.remove(holder.model);
      } catch {}
      holder.model = null;
    }
    holder.useOriginal = null;
    // What a loaded model played goes with it. The clips of a stand-in's own never stopped without one, or begin again.
    if (!holder.motion?.own) holder.motion = null;
    if (!holder.motion) startOwnMotion(holder);
    if (holder.asset) {
      releaseModel(holder.asset);
      holder.asset = null;
    }
    drawStandIn(holder);
  }

  /** A model at rest: raised by nothing, not rolled, at its own height. */
  const RESTING = Object.freeze({ lift: 0, roll: 0, stretch: 1 });

  /**
   * The moves `wing.act` knows, by the words in an action's or a clip's name. A model plays its clip of a move, or moves
   * by itself as the move goes.
   */
  const MOVES = {
    idle: /idle|stand|rest|revive|待机|站立|复活/i,
    walk: /walk|run|move|locomot|走|跑/i,
    attack: /attack|slash|strike|punch|shoot|fire|cast|swing|stab|bite|攻击|出击/i,
    hit: /hit|hurt|damage|impact|flinch|受击|受伤/i,
    die: /die|death|dead|defeat|阵亡|死/i,
    jump: /jump|leap|hop|跳/i,
    cheer: /cheer|victory|win|celebrat|dance|wave|欢呼|胜利/i
  };
  /** How long a model with no clip of a move takes to make it, in seconds. */
  const MOVE_SECONDS = { attack: 0.35, hit: 0.3, die: 0.6, jump: 0.45, cheer: 0.8, other: 0.35 };
  /**
   * The longest a clip of a move plays, in seconds: a longer one plays faster to end within it. A service's clips are
   * made for a showcase, not for a game's beat: a slash of 6.6 seconds read as standing still between the game's own
   * attacks.
   */
  const MOVE_LONGEST = { attack: 1.2, hit: 0.6, die: 2, jump: 1, cheer: 2, other: 1.5 };

  /** The move an action or a clip's name is: one of `MOVES`, or 'other'. */
  function moveKind(name) {
    const text = String(name || '');
    if (Object.prototype.hasOwnProperty.call(MOVES, text)) return text;
    for (const [kind, words] of Object.entries(MOVES)) if (words.test(text)) return kind;
    return 'other';
  }

  /** The clip of a model's for an action: the one of its name, else the first of its move. */
  function clipFor(clips, action, kind = moveKind(action)) {
    const wanted = String(action || '').toLowerCase();
    const named = clip => String(clip?.name || '').toLowerCase();
    // A clip of a rig is named after its armature too, as `Armature|Walk`.
    const own = clip => /[^|:/.]*$/.exec(named(clip))[0];
    return (
      clips.find(clip => named(clip) === wanted || own(clip) === wanted) ||
      (MOVES[kind] ? clips.find(clip => MOVES[kind].test(String(clip?.name || ''))) : undefined) ||
      null
    );
  }

  /**
   * A copy of a model shares the original's geometries and materials, and its skinned meshes still name the
   * original's bones. Each is bound again to the bones of its own copy, so that each copy's clips move its own body.
   */
  function rebindSkins(source, copy) {
    const pairs = new Map();
    const walk = (from, to) => {
      if (!from || !to || typeof from !== 'object' || typeof to !== 'object') return;
      pairs.set(from, to);
      const children = Array.isArray(from.children) ? from.children : [];
      const copies = Array.isArray(to.children) ? to.children : [];
      for (let index = 0; index < children.length; index++) walk(children[index], copies[index]);
    };
    walk(source, copy);
    for (const [original, copied] of pairs) {
      const skeleton = original.skeleton;
      if (!skeleton || copied === original || typeof copied.bind !== 'function') continue;
      const bones = skeleton.bones.map(bone => pairs.get(bone) || bone);
      copied.bind(new runtime.Skeleton3D(bones, skeleton.inverseBindMatrices), original.bindMatrix);
    }
  }

  /**
   * The clips a figure built in code carries, from the `clips` of `wing.slot3d`: a list of the engine's
   * `AnimationClip3D`, or a function of the stand-in that returns one. Null when it has none, and the game animates it.
   */
  function clipsOfStandIn(slotId, standIn, given) {
    const list = typeof given === 'function' ? given(standIn) : given;
    if (list === undefined || list === null) return null;
    // The engine gives each track its `size`. One written out by hand has none, and the mixer cannot read it.
    const isClip = clip =>
      typeof clip?.name === 'string' && Array.isArray(clip.tracks) && clip.tracks.every(track => track?.size > 0);
    const clips = Array.isArray(list) ? list.filter(isClip) : [];
    if (!Array.isArray(list) || clips.length < list.length) {
      warnOnce(`wing.slot3d('${slotId}') 的 clips 要引擎的 AnimationClip3D 数组，其余内容没有采用`);
    }
    if (!clips.length) return null;
    // A clip that finds nothing to move is as silent as a figure that stands still.
    if (!isEngineThing(standIn) || !restOf(standIn.node, clips).length) {
      warnOnce(`wing.slot3d('${slotId}') 的 clips 没有对上替身里任何一个节点的名字，它不会动`);
      return null;
    }
    return clips;
  }

  /**
   * The nodes under `root` that the clips move, each with the pose it was built in. The root itself, a stand-in's own
   * node, is not one of them: where a thing stands, how it is turned and how large it is stay the game's.
   */
  function restOf(root, clips) {
    const named = new Map();
    root.traverse?.(node => {
      if (node !== root && node.name && !named.has(node.name)) named.set(node.name, node);
    });
    const rest = new Map();
    for (const { targetName, path } of clips.flatMap(clip => clip.tracks ?? [])) {
      const node = named.get(targetName);
      const part = path === 'weights' ? 'morphWeights' : path;
      if (node?.[part]?.length) rest.set(`${targetName} ${part}`, { node, part, values: node[part].slice() });
    }
    return [...rest.values()];
  }

  /**
   * Puts what the clips move back as it was built. A clip written in code names only the bones it moves, and so does one
   * of a file whose exporter left out what stays still: the arm that an attack alone lifts, or the hips a fall alone
   * lays down, would stay where they were once the idle plays.
   */
  function takeRest(motion) {
    for (const { node, part, values } of motion.rest) {
      if (node[part].length !== values.length) continue;
      node[part].set(values);
      node.markTransformDirty();
    }
  }

  /** Plays the clips a stand-in carries on the stand-in itself, while no loaded model stands in its place. */
  function startOwnMotion(holder) {
    const ph = holder.placeholder;
    if (holder.clips && ph && !ph.removed) holder.motion = startMotion(holder, ph.node);
  }

  /** Ends the clips a stand-in plays by itself, and leaves it in the pose it was built in. */
  function endOwnMotion(holder) {
    if (!holder.motion?.own) return;
    holder.motion.mixer?.stopAll();
    takeRest(holder.motion);
    holder.motion = null;
  }

  /**
   * How a model placed in a stand-in's box moves beyond following it: the clips it carries, idle and walking as the
   * stand-in stands or goes, and the move `wing.act` last asked of it. Without a loaded `asset` the clips are the
   * stand-in's own, played by the same rules, and Wing adds no movement of its making to them.
   */
  function startMotion(holder, root, asset = null) {
    const ph = holder.placeholder;
    const own = !asset;
    const motion = {
      // A game puts what it has just built where it belongs, which is no step: its own figure is watched from there.
      x: own ? null : Number(ph.x) || 0,
      z: own ? null : Number(ph.z) || 0,
      walk: 0,
      walkHold: 0,
      phase: 0,
      move: holder.fallen && !own ? { kind: 'die', t: MOVE_SECONDS.die, seconds: MOVE_SECONDS.die } : null,
      fallen: holder.fallen,
      pose: RESTING,
      own,
      /** What the clips move, as it was built (`restOf`). */
      rest: [],
      /** Whether a stand-in with no clip of a fall has fallen: its clips stay as they are, and the game does the rest. */
      still: false,
      mixer: null,
      clips: [],
      idle: null,
      walking: null,
      base: null,
      acting: null
    };
    const given = own ? holder.clips : asset.animations;
    const clips = Array.isArray(given) ? given.filter(Boolean) : [];
    if (!clips.length || !runtime.AnimationMixer3D || !root || typeof root !== 'object') return motion;
    try {
      if (!own && root !== asset.scene && runtime.Skeleton3D) rebindSkins(asset.scene, root);
      motion.rest = restOf(root, clips);
      motion.mixer = new runtime.AnimationMixer3D(root);
      motion.clips = clips;
      // A clip of no move it names, such as `Take 001`, is how a loaded model stands. One written in code was named by
      // its game: the `open` of a chest is a move to ask for, and would go round as long as the chest stood shut.
      const idle = clipFor(clips, 'idle') || (!own && clips.find(clip => moveKind(clip.name) === 'other')) || null;
      const walking = clipFor(clips, 'walk');
      motion.idle = idle && actionOf(motion, idle);
      motion.walking = walking && actionOf(motion, walking);
      const fall = motion.fallen ? clipFor(clips, 'die') : null;
      if (fall) {
        // It fell before this model came, and lies as the model's own fall ends.
        motion.acting = actionOf(motion, fall, 'die');
        motion.acting.reset().play();
        motion.acting.time = fall.duration;
        motion.move = null;
      } else motion.still = own && motion.fallen;
    } catch (err) {
      motion.mixer = null;
      warnOnce(`模型的动画没有播放: ${err?.message || err}`);
    }
    return motion;
  }

  /**
   * The mixer's action of a clip, set to go round, or to play a `move` once, within the longest time of the move, and to
   * stay at the end of a fall. A mixer looks for what a clip moves by name, from its root down; a stand-in's own node
   * has no name while it looks, so that no clip takes the stand-in from where the game put it.
   */
  function actionOf(motion, clip, move = null) {
    const { mixer } = motion;
    const { name } = mixer.root;
    if (motion.own) mixer.root.name = '';
    let action;
    try {
      action = mixer.clipAction(clip);
    } finally {
      if (motion.own) mixer.root.name = name;
    }
    const longest = MOVE_LONGEST[move] ?? MOVE_LONGEST.other;
    const duration = Number(clip.duration);
    action.loop = move ? 'once' : 'repeat';
    action.clampWhenFinished = move === 'die';
    action.timeScale = move && Number.isFinite(duration) && duration > longest ? duration / longest : 1;
    return action;
  }

  /**
   * Fades from one clip to another. One that still shows a little, as a walk taken up again at once or a second blow in
   * the first, has its whole weight again at once: faded in from nothing, the two would be less than a whole pose for a
   * moment, and the pose the model was built in, its arms held out, would show through.
   */
  function fadeTo(motion, from, to, seconds, again = false) {
    const shows = to.isRunning && to.effectiveWeight > 0;
    if (again || !shows) to.reset();
    to.play();
    if (shows) {
      to.fadeIn(0);
      from?.fadeOut(seconds);
    } else if (from) from.crossFadeTo(to, seconds);
    // With no clip of standing, a move begins from the pose the model was built in.
    else if (!motion.idle) to.fadeIn(seconds);
  }

  /**
   * Holds a move at the frame it has come to, for it to fade out from there: a clip that has ended shows nothing, and
   * the pose the model was built in would flash between it and the next. A clip that goes to and fro stays where it is
   * with no speed, where one played once would end again and one that goes round would begin again.
   */
  function hold(action) {
    action.loop = 'pingpong';
    action.timeScale = 0;
    action.paused = false;
    action.play();
  }

  /** The pose of a move a model has no clip of, a fraction `u` of the way through it. */
  function movePose(kind, u, height) {
    const arc = Math.sin(Math.PI * u);
    if (kind === 'hit') return { lift: 0, roll: 12 * Math.sin(4 * Math.PI * u) * (1 - u), stretch: 1 - 0.1 * arc };
    if (kind === 'die') return { lift: 0, roll: 85 * (1 - (1 - u) ** 3), stretch: 1 };
    if (kind === 'jump') return { lift: 0.6 * height * arc, roll: 0, stretch: 1 + 0.06 * arc };
    if (kind === 'cheer') return { lift: 0.25 * height * Math.abs(Math.sin(2 * Math.PI * u)), roll: 0, stretch: 1 };
    return { lift: 0.08 * height * arc, roll: 0, stretch: 1 + 0.18 * arc };
  }

  /**
   * Moves a model on by a frame: its idle or its walk as the stand-in stands or goes, its clips, and the move it is
   * making. A model with no walk of its own bobs and sways as it goes.
   */
  function stepMotion(holder, dt) {
    const ph = holder.placeholder;
    const m = holder.motion;
    if (!m) return;
    const step = dt > 0 ? Math.min(dt, 0.1) : 1 / 60;
    const size = Math.max(
      1e-3,
      2 * Math.max(Number(ph.halfX) || 0, Number(ph.halfZ) || 0) * Math.abs(scaleAlong(ph, 'X'))
    );
    const height = 2 * (Number(ph.halfY) || 0) * Math.abs(scaleAlong(ph, 'Y'));
    const x = Number(ph.x) || 0;
    const z = Number(ph.z) || 0;
    // A stationary render sample between fixed updates is not a stop. Hold
    // only the animation choice, never the actor's position or the input.
    const moved = m.x !== null && Math.hypot(x - m.x, z - m.z) / step > 0.25 * size;
    m.walkHold = moved ? 0.04 : Math.max(0, m.walkHold - step);
    const moving = m.walkHold > 0;
    m.x = x;
    m.z = z;
    m.walk += ((moving && !m.fallen ? 1 : 0) - m.walk) * Math.min(1, step * 8);
    m.phase += step * 10;
    if (m.mixer && !m.still) {
      // A loaded model is put back only where nothing it stands or walks in plays yet, as when it gets up from a fall.
      const reset = m.own || !m.base;
      const base = moving && m.walking ? m.walking : m.idle;
      if (!m.acting && !m.fallen && base !== m.base) {
        if (base) {
          base.loop = 'repeat';
          base.timeScale = 1;
          fadeTo(m, m.base, base, 0.2);
          m.base = base;
        } else if (m.own) {
          // A figure with a walk and no clip of standing stands as it was built.
          m.base.fadeOut(0.2);
          m.base = null;
        }
      }
      try {
        if (reset) takeRest(m);
        m.mixer.update(step);
      } catch {}
    }
    if (m.own) return;
    let pose = RESTING;
    if (m.move) {
      m.move.t += step;
      const u = Math.min(1, m.move.t / m.move.seconds);
      pose = movePose(m.move.kind, u, height);
      if (u >= 1 && m.move.kind !== 'die') m.move = null;
    }
    if (!m.walking && !m.fallen && m.walk > 0.01) {
      pose = {
        lift: pose.lift + Math.abs(Math.sin(m.phase)) * 0.06 * height * m.walk,
        roll: pose.roll + Math.sin(m.phase) * 3 * m.walk,
        stretch: pose.stretch
      };
    }
    m.pose = pose;
  }

  /**
   * What `wing.act` asks of a stand-in: its model plays its clip of the action, or makes the move by itself. 'die'
   * leaves it fallen, and 'idle' stands it up again; a stand-in whose model has not come yet keeps whether it fell. A
   * stand-in with clips of its own plays the one of the action, and leaves a move it has no clip of to the game.
   */
  function actOn(holder, action) {
    const kind = moveKind(action);
    if (kind === 'die') holder.fallen = true;
    else if (kind === 'idle') holder.fallen = false;
    const m = holder.motion;
    if (!m || kind === 'walk') return;
    if (kind === 'idle') {
      // A game may say so in every frame: with no move or fall to end, what plays goes on and does not begin again.
      if (!m.move && !m.fallen && !m.acting) return;
      m.move = null;
      m.fallen = false;
      m.still = false;
      m.acting = null;
      m.base = null;
      try {
        m.mixer?.stopAll();
      } catch {}
      return;
    }
    const clip = m.mixer ? clipFor(m.clips, action, kind) : null;
    if (m.own && !clip) {
      if (kind === 'die') m.fallen = m.still = true;
      return;
    }
    m.fallen = kind === 'die';
    m.still = false;
    if (!clip) {
      m.move = { kind: kind in MOVE_SECONDS ? kind : 'other', t: 0, seconds: MOVE_SECONDS[kind] ?? MOVE_SECONDS.other };
      return;
    }
    try {
      const before = m.acting;
      const one = actionOf(m, clip, kind);
      if (before && before !== one) hold(before);
      const from = before || m.base;
      fadeTo(m, from === one ? null : from, one, 0.12, true);
      m.acting = one;
      m.move = null;
      one.onFinished = () => {
        if (m.acting !== one || kind === 'die') return;
        m.acting = null;
        if (m.base === one) {
          // The clip of the move is the one it stands in, which begins again with the next frame.
          m.base = null;
          return;
        }
        hold(one);
        if (m.base) {
          // It may have been a move itself, cut short and held (`hold`): it goes round again.
          m.base.loop = 'repeat';
          m.base.timeScale = 1;
          fadeTo(m, one, m.base, 0.2);
        } else one.fadeOut(0.2);
      };
    } catch (err) {
      warnOnce(`模型的动作 ${action} 没有播放: ${err?.message || err}`);
    }
  }

  // The first-party byte hash from packages/project/src/atlas/page.ts, adapted
  // for standalone and local-network previews without Web Crypto. This runs
  // only while admitting a derived mesh, never during a frame.
  function modelDigestFallback(bytes) {
    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98,
      0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
      0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8,
      0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
      0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819,
      0xd6990624, 0xf40e3585, 0x106aa070, 0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
      0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7,
      0xc67178f2
    ]);

    const state = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);
    const w = new Uint32Array(64);
    const block = (source, start) => {
      for (let i = 0; i < 16; i++) {
        const j = start + i * 4;
        w[i] = (source[j] << 24) | (source[j + 1] << 16) | (source[j + 2] << 8) | source[j + 3];
      }
      for (let i = 16; i < 64; i++) {
        const a = w[i - 15],
          b = w[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
      }
      let a = state[0],
        b = state[1],
        c = state[2],
        d = state[3],
        e = state[4],
        f = state[5],
        g = state[6],
        h = state[7];
      for (let i = 0; i < 64; i++) {
        const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const t1 = (h + s1 + ((e & f) ^ (~e & g)) + K[i] + w[i]) >>> 0;
        const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0;
        h = g;
        g = f;
        f = e;
        e = (d + t1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (t1 + t2) >>> 0;
      }
      state[0] = state[0] + a;
      state[1] = state[1] + b;
      state[2] = state[2] + c;
      state[3] = state[3] + d;
      state[4] = state[4] + e;
      state[5] = state[5] + f;
      state[6] = state[6] + g;
      state[7] = state[7] + h;
    };
    const whole = bytes.length - (bytes.length % 64);
    for (let start = 0; start < whole; start += 64) block(bytes, start);
    // The tail, the 0x80 marker and the length in bits fill one or two final blocks.
    const rest = bytes.length - whole,
      tail = new Uint8Array(rest < 56 ? 64 : 128);
    for (let i = 0; i < rest; i++) tail[i] = bytes[whole + i];
    tail[rest] = 0x80;
    const bits = bytes.length * 8;
    for (let i = 0; i < 8; i++) tail[tail.length - 1 - i] = Math.floor(bits / 2 ** (i * 8)) & 0xff;
    for (let start = 0; start < tail.length; start += 64) block(tail, start);
    return Array.from(state, word => word.toString(16).padStart(8, '0')).join('');
  }

  // A level contains only indices into the loaded mesh. Check the actual loaded
  // streams as the file may have been replaced since the stage received boot.json.
  async function withModelLevel(asset, level) {
    let far;
    try {
      const mesh = asset.scene.children[0],
        geometry = mesh.geometry,
        material = mesh.material;
      if (
        !kit?.Lod3D?.prototype?.addScreenLevel ||
        mesh.constructor !== kit.Mesh3D ||
        asset.animations.length ||
        asset.scene.children.length !== 1 ||
        mesh.children.length ||
        mesh.skeleton ||
        geometry.morphTargets.length ||
        geometry.groups.length ||
        geometry.topology !== 'triangles' ||
        geometry.vertexCount > 16384 ||
        material.alphaMode !== 'opaque' ||
        material.side !== 'front' ||
        material.shader ||
        material.wireframe ||
        material.transmission ||
        material.shading !== 'standard' ||
        material.normalMap ||
        material.metallicRoughnessMap ||
        material.emissiveMap ||
        material.occlusionMap ||
        material.map?.hasTransform ||
        Boolean(material.map) !== level.textured ||
        level.version !== 1 ||
        !Number.isInteger(level.before) ||
        level.before < 2048 ||
        !Number.isInteger(level.after) ||
        level.after < 1 ||
        level.before > 32768 ||
        level.after * 2 > level.before ||
        level.before * 3 !== geometry.index.count ||
        typeof level.indices !== 'string' ||
        level.indices.length !== level.after * 8
      )
        return asset;
      const indices = Uint8Array.from(atob(level.indices), char => char.charCodeAt(0));
      if (indices.length !== level.after * 6) return asset;
      const streams = [geometry.getAttribute('position'), geometry.getAttribute('normal'), geometry.getAttribute('uv')]
        .filter(Boolean)
        .map(a => a.data);
      if (geometry.attributes.size !== streams.length) return asset;
      streams.push(geometry.index.data, indices);
      const bytes = new Uint8Array(streams.reduce((total, stream) => total + stream.byteLength, 0));
      let at = 0;
      for (const stream of streams) {
        bytes.set(new Uint8Array(stream.buffer, stream.byteOffset, stream.byteLength), at);
        at += stream.byteLength;
      }
      const subtle = window.crypto?.subtle;
      const digest = subtle
        ? Array.from(new Uint8Array(await subtle.digest('SHA-256', bytes)), b => b.toString(16).padStart(2, '0')).join(
            ''
          )
        : modelDigestFallback(bytes);
      if (digest !== level.sha256) return asset;
      const data = new Uint16Array(indices.buffer);
      if (data.some(id => id >= geometry.vertexCount)) return asset;
      far = new kit.Geometry3D();
      for (const [name, attribute] of geometry.attributes) far.setAttribute(name, attribute);
      far.setIndex(data);
      const layout = geometry.layoutVersion,
        map = material.map;
      const versions = [geometry, geometry.index, ...geometry.attributes.values(), material, map]
        .filter(Boolean)
        .map(resource => [resource, resource.version]);
      return {
        ...asset,
        far,
        unchanged(near) {
          if (
            near.geometry !== geometry ||
            geometry.layoutVersion !== layout ||
            near.material !== material ||
            material.map !== map ||
            near.skeleton ||
            near.beforeRender ||
            geometry.groups.length ||
            geometry.morphTargets.length ||
            geometry.topology !== 'triangles' ||
            material.alphaMode !== 'opaque' ||
            material.wireframe ||
            material.map?.hasTransform
          )
            return false;
          for (const [resource, version] of versions)
            if (resource.version !== version || resource.dynamic) return false;
          return true;
        },
        dispose() {
          try {
            far.dispose();
          } finally {
            asset.dispose();
          }
        }
      };
    } catch {
      try {
        far?.dispose();
      } catch {}
      return asset;
    }
  }

  // Only the displayed copy receives a group. Keep the same business object, source
  // mesh and material when a later onTap registration needs its original triangles.
  function showModelLevel(holder, scene, asset) {
    if (!asset.far || scene === asset.scene || tapCallbacks.has(holder.placeholder)) return;
    const near = scene.children[0];
    let group;
    const restore = (force = true) => {
      if (!force && asset.unchanged(near)) return;
      near.visible = true;
      if (near.parent !== scene) scene.addChild(near);
      group?.removeFromParent();
      holder.useOriginal = null;
    };
    try {
      group = new kit.Lod3D();
      const far = near.clone(false);
      far.geometry = asset.far;
      far.visible = false;
      far.pickable = false;
      group.addScreenLevel(near).addScreenLevel(far, 0.05);
      scene.addChild(group);
      holder.useOriginal = restore;
    } catch {
      restore();
    }
  }

  /**
   * The model at `url`, loaded once however many stand-ins show it: a hold on it, which the stand-in lets go with
   * `releaseModel`. A load that fails is tried again by the next stand-in.
   */
  function holdModel(url, source) {
    const key = modelVersions.get(source) ?? url;
    let entry = loadedModels.get(key);
    if (!entry) {
      // A far mesh generated for the boot file may no longer match a replacement at that address.
      const level = key === url ? modelLevels.get(url) : undefined;
      const original = runtime.loadGltf(url);
      const loading = level ? original.then(asset => withModelLevel(asset, level)) : original;
      entry = { key, url, users: 0, resolved: null, loading };
      loadedModels.set(key, entry);
      const made = entry;
      loading.then(
        asset => {
          if (loadedModels.get(key) === made) made.resolved = asset;
        },
        () => {
          if (loadedModels.get(key) === made) loadedModels.delete(key);
        }
      );
    }
    entry.users++;
    return entry;
  }

  function modelStillReferenced(entry) {
    if (loadedModels.get(entry.key) !== entry) return false;
    if (entry.key !== entry.url) return modelVersions.get(entry.key.slotId) === entry.key;
    return Object.entries(slots).some(([id, url]) => url === entry.url && !modelVersions.has(id));
  }

  function disposeModelEntry(entry) {
    if (loadedModels.get(entry.key) !== entry) return;
    loadedModels.delete(entry.key);
    entry.resolved = null;
    entry.loading.then(
      asset => {
        try {
          asset.dispose();
        } catch {}
      },
      () => {}
    );
  }

  /** Lets go of a hold on a loaded model; active slot models stay warm across scene switches until replaced or torn down. */
  function releaseModel(entry, force = false) {
    if (--entry.users > 0 && !force) return;
    entry.users = Math.max(0, entry.users);
    if (!force && modelStillReferenced(entry)) return;
    disposeModelEntry(entry);
  }

  function pruneUnreferencedLoadedModels(forceAll = false) {
    for (const entry of [...loadedModels.values()]) {
      if (forceAll || (entry.users <= 0 && !modelStillReferenced(entry))) {
        disposeModelEntry(entry);
      }
    }
  }

  /** A thing's scale along one axis: its own, or the one it has along all three. */
  function scaleAlong(thing, axis) {
    const own = Number(thing['scale' + axis]);
    if (Number.isFinite(own)) return own;
    const whole = Number(thing.scale);
    return Number.isFinite(whole) && whole !== 0 ? whole : 1;
  }

  /**
   * Places a slot's model where its stand-in is: the same middle, standing on the same ground, turned and stretched
   * the same way, and raised, rolled or stretched further by the move it is making.
   */
  function followStandIn(holder) {
    const ph = holder.placeholder;
    const model = holder.model;
    if (!ph || !model || ph.removed || model.removed) return;
    const pose = holder.motion?.pose || RESTING;
    const [sx, sy, sz] = ['X', 'Y', 'Z'].map(axis => scaleAlong(ph, axis));
    const [kx, ky, kz] = [holder.fit * sx, holder.fit * sy * pose.stretch, holder.fit * sz];
    const mid = (thing, axis) => Number(thing['middle' + axis]) || 0;
    if (kx === ky && ky === kz) model.scale = kx;
    else {
      model.scaleX = kx;
      model.scaleY = ky;
      model.scaleZ = kz;
    }
    model.x = ph.x + mid(ph, 'X') * sx - mid(model, 'X') * kx;
    model.z = ph.z + mid(ph, 'Z') * sz - mid(model, 'Z') * kz;
    model.y = ph.y + (mid(ph, 'Y') - ph.halfY) * sy - (mid(model, 'Y') - model.halfY) * ky + pose.lift;
    model.rotationY = ph.rotationY;
    if (Number.isFinite(Number(ph.rotationX))) model.rotationX = Number(ph.rotationX);
    if (Number.isFinite(Number(ph.rotationZ)) || pose.roll) model.rotationZ = (Number(ph.rotationZ) || 0) + pose.roll;
  }

  /** Keeps a warning once, however many stand-ins showing the slot `source` give it. */
  function warnOnce(text) {
    if (!runtime.warnings.includes(text)) runtime.warnings.push(text);
  }

  /**
   * Puts the model at `url`, the file of the slot `source`, where a stand-in is, fitted into its box; without a model
   * the stand-in shows again. Resolves whether a model was placed.
   */
  async function placeModel(holder, url, source) {
    const g = runtime.rawGame;
    if (!g) return false;
    const ticket = ++holder.ticket;
    clearSlotModel(holder);
    if (!isModelUrl(url)) {
      // A picture, such as a model's preview, cannot stand in a 3D world; the game keeps its own shapes.
      if (url) warnOnce(`资产槽 ${source} 需要 .glb 或 .gltf 模型，收到的是 ${url}`);
      return false;
    }
    if (!runtime.loadGltf) {
      warnOnce(`资产槽 ${source}：当前引擎不能加载 glTF 模型`);
      return false;
    }
    try {
      // The stand-in holds the load from now on: a newer file or its leaving lets it go.
      holder.asset = holdModel(url, source);
      if (!holder.asset.resolved) {
        holder.loadingModel = true;
        drawStandIn(holder);
      }
      const asset = holder.asset.resolved || (await holder.asset.loading);
      if (ticket !== holder.ticket) return false;
      holder.loadingModel = false;
      if (holder.placeholder.removed) {
        clearSlotModel(holder);
        return false;
      }
      // Each stand-in shows a copy of the model, sharing its geometries and materials.
      const scene = typeof asset.scene?.clone === 'function' ? asset.scene.clone(true) : asset.scene;
      showModelLevel(holder, scene, asset);
      const model = g.add(scene, { x: holder.placeholder.x, y: holder.placeholder.y, z: holder.placeholder.z });
      const ph = holder.placeholder;
      const ratios = [ph.halfX / model.halfX, ph.halfY / model.halfY, ph.halfZ / model.halfZ].filter(
        ratio => Number.isFinite(ratio) && ratio > 0
      );
      // A figure, a model with clips of its own, is as tall as its stand-in: the stand-in's box may hold the sword or
      // the paddle it carries, which the model of the figure alone lacks, and fitted into that box it stood short.
      const tall = ph.halfY / model.halfY;
      const figure =
        Array.isArray(asset?.animations) && asset.animations.length > 0 && Number.isFinite(tall) && tall > 0;
      holder.fit = figure ? tall : ratios.length ? Math.min(...ratios) : 1;
      holder.model = model;
      endOwnMotion(holder);
      holder.motion = startMotion(holder, scene, asset);
      followStandIn(holder);
      drawStandIn(holder);
      // A stand-in whose drawing is hidden may be passed over by a tap: its model answers what the game asked of its
      // taps.
      for (const callback of tapCallbacks.get(ph) || []) {
        try {
          g.onTap(model, callback);
        } catch {}
      }
      return true;
    } catch (err) {
      if (ticket === holder.ticket) clearSlotModel(holder);
      warnOnce(`资产槽 ${source} 的模型加载失败: ${err?.message || err}`);
      return false;
    }
  }

  /** Forgets every thing of the game as it restarts for a new run: its entities, picture slots and stand-ins. */
  function forgetGameObjects() {
    entities.clear();
    for (const holder of eachSlotHolder()) retireActor(holder);
    slotHolders.clear();
    visibleRigs = 0;
    crowdActive = crowdBusy = false;
    for (const [slotId, holder] of standIns()) dropStandIn(slotId, holder);
    modelHolders.clear();
    announced.clear();
    entitySeq = 1;
  }

  /**
   * Forgets the entities and picture slots whose objects have ended, as a change of screen ends the screen before.
   * `wing.scenes.goto` restarts the game itself, and the frame had gone on moving the picture slots of the screen
   * before, whose sprites the restart had ended: a survivors-like's hero, and a mahjong game's portraits.
   */
  function forgetEnded() {
    for (const [id, rec] of entities) if (rec.node?.isDisposed) entities.delete(id);
    for (const [slotId, holders] of slotHolders) {
      for (const holder of holders) {
        if (holder.container?.isDisposed || holder.container?.removed) {
          retireActor(holder);
        }
      }
      if (!holders.size) slotHolders.delete(slotId);
    }
  }

  /** Lets a stand-in go, with its clips, its model and any model still loading for it. */
  function dropStandIn(slotId, holder) {
    holder.ticket++;
    endOwnMotion(holder);
    holder.clips = null;
    clearSlotModel(holder);
    const holders = modelHolders.get(slotId);
    if (!holders) return;
    holders.delete(holder);
    if (!holders.size) modelHolders.delete(slotId);
  }

  /** Every stand-in still in the world, as `[slot id, holder]`; one that has left it lets its model go. */
  function standIns() {
    const found = [];
    for (const [slotId, holders] of [...modelHolders]) {
      for (const holder of [...holders]) {
        if (holder.placeholder?.removed) dropStandIn(slotId, holder);
        else found.push([slotId, holder]);
      }
    }
    return found;
  }

  /**
   * Gives a 3D slot a file, from the workbench: each stand-in that shows the slot, its own or one of its kind, takes
   * the model, or shows its own shapes again when the slot is emptied. With no stand-in in the world, the file waits
   * for the next one the game places.
   */
  async function applySlot3D(slotId, url, revision) {
    const shown = standIns();
    const before = new Map(shown.map(([id]) => [id, slotSource(id, true)]));
    const previous = modelVersions.get(slotId);
    if (revision && isModelUrl(url)) {
      if (revision !== previous?.revision || slots[slotId] !== url) modelVersions.set(slotId, { slotId, revision });
    } else if (slots[slotId] !== url) modelVersions.delete(slotId);
    const version = modelVersions.get(slotId);
    slots[slotId] = url;
    pruneUnreferencedLoadedModels(false);
    const changed = shown.filter(([id]) => {
      const source = slotSource(id, true);
      return id === slotId || source === slotId || source !== before.get(id);
    });
    if (!changed.length || !runtime.rawGame) return { state: 'waiting' };
    const placed = await Promise.all(
      changed.map(([id, holder]) => placeModel(holder, slotFile(id, true), slotSource(id, true) || id))
    );
    if (slots[slotId] !== url || modelVersions.get(slotId) !== version) return { state: 'superseded' };
    const told = placed.some(Boolean) ? url : isModelUrl(url) ? undefined : null;
    if (told === undefined) return { state: 'failed' };
    announced.set(slotId, told);
    postToWorkbench('slot-applied', { slotId, url: told });
    const count = placed.filter(Boolean).length;
    return { state: url && count < placed.length ? 'partial' : 'applied', placed: count, total: placed.length };
  }

  /** Whether a slot is shown by 3D stand-ins: its own, or those of its kind. */
  function holdsModels(slotId) {
    return standIns().some(([id]) => id === slotId || belongsTo(id, slotId));
  }

  let readerSeq = 0;
  /**
   * A button the game drew with `game.button`, made a button of the semantic tree: named by its words, where it is
   * drawn, left out while it is not shown, activated as a tap, and taken out once the button is gone. `play` names only
   * the parts of its views and the taps given a name, so a game's own buttons had been silent to a screen reader.
   */
  function describeForReaders(button, words, onTap) {
    const tree = runtime.semantics;
    if (!tree || typeof tree.add !== 'function' || !button) return null;
    let node = null;
    const id = `wing-button-${++readerSeq}`;
    try {
      node = tree.add({
        id,
        role: 'button',
        describe: () => {
          if (button.isDisposed || button.removed) {
            queueMicrotask(() => {
              if (node?.attached) node.remove();
            });
            return { bounds: { x: 0, y: 0, width: 1, height: 1 }, hidden: true };
          }
          let bounds = { x: 0, y: 0, width: 1, height: 1 };
          try {
            const own = button.getBounds();
            const from = button.localToGlobal(own.x, own.y);
            const to = button.localToGlobal(own.x + own.width, own.y + own.height);
            bounds = {
              x: Math.min(from.x, to.x),
              y: Math.min(from.y, to.y),
              width: Math.max(1, Math.abs(to.x - from.x)),
              height: Math.max(1, Math.abs(to.y - from.y))
            };
          } catch {}
          return { bounds, name: String(button.label?.text ?? words ?? '').trim(), hidden: !shownOnStage(button) };
        },
        ...(typeof onTap === 'function' ? { onActivate: () => onTap() } : {})
      });
    } catch {}
    return node ? id : null;
  }

  /**
   * The interface kit, `wing.ui`: the game's design tokens, and controls that carry their place in a screen's
   * hierarchy. A screen of a game Wing made looked finished and still left the player to guess: the button to press
   * next no brighter than the one that goes back, words a phone showed at nine pixels. A `primary` button is the one
   * action to take next, the largest and brightest, its glow breathing; a `secondary` one is outlined; a `text` one is
   * words alone; a `danger` one warns. Each is a button of the semantic tree, presses with a squash and a click, and a
   * disabled one says why when pressed. The roles and the words shown are what a playtest measures (`getUiReport`).
   */
  const uiTokens = {
    palette: {
      primary: 0xf2a93b,
      onPrimary: 0x2a1600,
      secondary: 0x2a3550,
      onSecondary: 0xeef2f8,
      danger: 0xd8443c,
      onDanger: 0xffffff,
      surface: 0x172033,
      onSurface: 0xeef2f8,
      muted: 0x8a94a6
    },
    font: { display: 44, title: 30, body: 22, caption: 16 },
    /** The font of the game's words and of Wing's own: the game's `fontFamily` once it plays. */
    fontFamily: WING_FONT_FAMILY,
    radius: 14,
    height: { primary: 64, secondary: 52, text: 44 }
  };
  /** The font of the tokens on the game, so that its views, buttons, hints and texts that name none take it. */
  const applyFontFamily = () => {
    const g = runtime.rawGame;
    if (!g || !('fontFamily' in g) || g.fontFamily === uiTokens.fontFamily) return;
    try {
      g.fontFamily = uiTokens.fontFamily;
    } catch {}
  };
  const UI_ROLES = ['primary', 'secondary', 'text', 'danger'];
  /** The role of each control the kit made, by the id of its node in the semantic tree; and Wing's own controls. */
  const uiRoleOf = new Map();
  const uiOwnIds = new Set();
  /** The words the game shows, with their size, for a playtest to read on a phone's screen. */
  const uiTexts = new Set();
  const UI_TEXTS_KEPT = 600;
  const noteText = (sprite, words, size) => {
    if (!sprite) return;
    if (uiTexts.size >= UI_TEXTS_KEPT) {
      for (const entry of uiTexts) {
        if (entry.sprite.isDisposed || entry.sprite.removed || !entry.sprite.stage) uiTexts.delete(entry);
      }
      if (uiTexts.size >= UI_TEXTS_KEPT) uiTexts.delete(uiTexts.values().next().value);
    }
    uiTexts.add({ sprite, words: String(words ?? ''), size: Number(size) || 24 });
  };
  /**
   * The least a control and a word of the kit measure in the stage's units, to be 44 and 13 CSS pixels on a phone
   * (390 by 844) held the way the stage is: a stage 450 wide shows a unit at 0.87 pixels, one 960 wide held across at
   * 0.72, and a text button 44 units high had come out at 38 pixels.
   */
  const uiFloor = () => {
    const width = runtime.designWidth || 960;
    const height = runtime.designHeight || 540;
    const scale = height > width ? Math.min(390 / width, 844 / height) : Math.min(844 / width, 390 / height);
    return { touch: Math.ceil(44 / scale), text: Math.ceil(13 / scale) };
  };
  /** A colour made lighter (`by` > 0) or darker (`by` < 0) by that share. */
  const shade = (color, by) => {
    const part = shift => {
      const value = (color >> shift) & 0xff;
      return Math.round(by >= 0 ? value + (255 - value) * by : value * (1 + by)) & 0xff;
    };
    return (part(16) << 16) | (part(8) << 8) | part(0);
  };

  function uiToast(words, { seconds = 1.8 } = {}) {
    const g = runtime.rawGame;
    if (!g || typeof g.sprite !== 'function') return null;
    const size = uiTokens.font.body;
    const width = Math.min(runtime.designWidth - 40, String(words).length * size * 0.9 + 48);
    const height = size + 26;
    const pill = g.sprite(gr => {
      gr.beginFill(uiTokens.palette.surface, 0.94)
        .lineStyle(2, uiTokens.palette.primary, 0.6)
        .drawRoundRect(-width / 2, -height / 2, width, height, height)
        .endFill();
    });
    pill.x = runtime.designWidth / 2;
    pill.y = runtime.designHeight * 0.72;
    g.ui.addChild(pill);
    const label = g.text(String(words), {
      x: 0,
      y: 0,
      size,
      color: uiTokens.palette.onSurface,
      align: 'center',
      baseline: 'middle',
      layer: pill
    });
    noteText(label, words, size);
    pill.alpha = 0;
    g.tween(pill)
      .to({ alpha: 1 }, 0.14)
      .wait(seconds)
      .to({ alpha: 0 }, 0.24)
      .call(() => g.remove?.(pill));
    return pill;
  }

  function uiButton(words, opts = {}, onTap) {
    const g = runtime.rawGame;
    if (!g) throw new Error('wing.ui.button is called once the game is set up: in setup, a scene or later');
    const role = UI_ROLES.includes(opts.role) ? opts.role : 'secondary';
    const p = uiTokens.palette;
    const floor = uiFloor();
    const size =
      Number(opts.size) ||
      Math.max(floor.text, role === 'primary' ? Math.round(uiTokens.font.title * 0.9) : uiTokens.font.body);
    const height =
      Number(opts.height) ||
      Math.max(
        role === 'primary' ? Math.ceil(floor.touch * 1.2) : floor.touch,
        uiTokens.height[role === 'danger' ? 'secondary' : role] || 52
      );
    const chars = [...String(words)].reduce((sum, char) => sum + (char.charCodeAt(0) > 0x2e7f ? 1 : 0.58), 0);
    const width = Number(opts.width) || Math.max(height * 2.4, chars * size + height);
    const [face, ink] =
      role === 'primary'
        ? [p.primary, p.onPrimary]
        : role === 'danger'
          ? [p.danger, p.onDanger]
          : role === 'secondary'
            ? [p.secondary, p.onSecondary]
            : [null, p.onSurface];
    const corner = Math.min(uiTokens.radius, height / 2) * 2;
    const layer = opts.layer ?? g.ui;
    let holder;
    let glow = null;
    if (typeof g.sprite !== 'function') {
      // A stage without drawn sprites gets the engine's own button, in the colours of its role.
      holder = g.button(
        String(words),
        { x: opts.x, y: opts.y, width, height, color: face ?? p.surface, textColor: ink, size, layer },
        () => press()
      );
    } else {
      holder = g.sprite(gr => {
        if (!face) {
          gr.beginFill(p.surface, 0.001)
            .drawRect(-width / 2, -height / 2, width, height)
            .endFill();
          gr.lineStyle(2, ink, 0.55)
            .moveTo(-width / 2 + 16, height / 2 - 8)
            .lineTo(width / 2 - 16, height / 2 - 8);
          return;
        }
        gr.beginFill(shade(face, -0.42))
          .drawRoundRect(-width / 2, -height / 2 + 4, width, height, corner)
          .endFill();
        gr.beginLinearGradientFill(0, -height / 2, 0, height / 2, [
          { offset: 0, color: shade(face, 0.22) },
          { offset: 1, color: face }
        ])
          .drawRoundRect(-width / 2, -height / 2, width, height - 2, corner)
          .endFill();
        if (role === 'secondary') {
          gr.lineStyle(2, p.primary, 0.85).drawRoundRect(
            -width / 2 + 1,
            -height / 2 + 1,
            width - 2,
            height - 4,
            corner
          );
        }
        gr.lineStyle(2, 0xffffff, 0.28)
          .moveTo(-width / 2 + corner / 2, -height / 2 + 3)
          .lineTo(width / 2 - corner / 2, -height / 2 + 3);
      });
      holder.x = opts.x;
      holder.y = opts.y;
      if (role === 'primary') {
        glow = g.sprite(gr => {
          gr.beginFill(face, 0.35)
            .drawRoundRect(-width / 2 - 8, -height / 2 - 8, width + 16, height + 20, corner + 16)
            .endFill();
        });
        holder.addChildAt?.(glow, 0);
        glow.alpha = 0.35;
        if (!g.reducedMotion) {
          g.tween(glow).to({ alpha: 0.85 }, 0.9, 'quadInOut').to({ alpha: 0.3 }, 0.9, 'quadInOut').loop(100000);
        }
      }
      layer.addChild(holder);
      holder.label = g.text(String(words), {
        x: 0,
        y: face ? -1 : -4,
        size,
        color: ink,
        align: 'center',
        baseline: 'middle',
        bold: role !== 'text',
        layer: holder
      });
      g.onTap(holder, () => press());
    }
    noteText(holder.label ?? holder, words, size);
    if (identifyUi && (!screenSetUp || awaitingControls)) {
      registerEntity(holder, {
        kind: 'button',
        kit: true,
        role: 'ui',
        layerKind: 'ui',
        label: `按钮: ${words}`,
        width,
        height
      });
    }
    const control = {
      role,
      sprite: holder,
      disabled: Boolean(opts.disabled),
      why: String(opts.why || ''),
      get text() {
        return String(holder.label?.text ?? words);
      },
      set text(next) {
        if (holder.label) holder.label.text = String(next);
      },
      disable(why = '') {
        control.disabled = true;
        control.why = String(why);
        holder.alpha = 0.5;
      },
      enable() {
        control.disabled = false;
        holder.alpha = 1;
      },
      remove() {
        g.remove?.(holder);
      }
    };
    if (control.disabled) control.disable(control.why);
    function press() {
      if (control.disabled) {
        try {
          g.sfx.play('click', { pitch: 0.7, volume: 0.6 });
        } catch {}
        if (control.why) uiToast(control.why);
        return;
      }
      if (!g.reducedMotion && typeof g.sprite === 'function') {
        g.tween(holder).to({ scaleX: 0.93, scaleY: 0.93 }, 0.06).to({ scaleX: 1, scaleY: 1 }, 0.16, 'backOut');
      }
      try {
        g.sfx.play('click', role === 'primary' ? { pitch: 1.15 } : {});
      } catch {}
      if (typeof onTap === 'function') onTap();
    }
    const nodeId = typeof g.sprite === 'function' ? describeForReaders(holder, words, () => press()) : null;
    if (nodeId) uiRoleOf.set(nodeId, role);
    return control;
  }

  function uiPanel({ x, y, width = 320, height = 200, tone = 'surface', layer } = {}) {
    const g = runtime.rawGame;
    if (!g || typeof g.sprite !== 'function') return null;
    const p = uiTokens.palette;
    const face = tone === 'raised' ? shade(p.surface, 0.12) : p.surface;
    const corner = uiTokens.radius * 2;
    const panel = g.sprite(gr => {
      gr.beginFill(0x000000, 0.28)
        .drawRoundRect(-width / 2 + 4, -height / 2 + 8, width, height, corner)
        .endFill();
      gr.beginFill(face, 0.96)
        .lineStyle(2, shade(face, 0.25), 0.9)
        .drawRoundRect(-width / 2, -height / 2, width, height, corner)
        .endFill();
    });
    panel.x = x ?? runtime.designWidth / 2;
    panel.y = y ?? runtime.designHeight / 2;
    (layer ?? g.ui).addChild(panel);
    return panel;
  }

  /** What the screen offers now, as a playtest measures it: its controls with their roles, and its words. */
  function uiReport() {
    const nodes = runtime.semantics?.snapshot?.nodes;
    const controls = Array.isArray(nodes)
      ? nodes
          .filter(node => node?.actions?.includes?.('activate') && !node.inert && node.bounds)
          .map(node => ({
            name: String(node.name ?? ''),
            role: uiRoleOf.get(node.id) ?? null,
            own: uiOwnIds.has(node.id),
            x: node.bounds.x,
            y: node.bounds.y,
            width: node.bounds.width,
            height: node.bounds.height
          }))
      : [];
    const texts = [];
    for (const entry of uiTexts) {
      const sprite = entry.sprite;
      if (sprite.isDisposed || sprite.removed) {
        uiTexts.delete(entry);
        continue;
      }
      if (!shownOnStage(sprite)) continue;
      const words = String(sprite.text ?? entry.words).trim();
      if (words) texts.push({ text: words.slice(0, 40), size: entry.size });
      if (texts.length >= 200) break;
    }
    return { stage: { width: runtime.designWidth, height: runtime.designHeight }, controls, texts };
  }

  const shell = createWingShell({
    describeButton: (button, words, onTap) => {
      const id = describeForReaders(button, words, onTap);
      if (id) uiOwnIds.add(id);
      return id;
    },
    kit,
    projectId,
    runtime,
    tables,
    boot: initialConfig,
    autoplay: AUTOPLAY,
    scenes: () => wing.scenes,
    sceneAllows: id => sceneDefs.get(id)?.pause !== false,
    sceneFront: id => sceneDefs.get(id)?.front || null,
    modalOpen: gameModalOpen,
    wing: () => wing,
    onVolumes(values) {
      shellVolumes.music = values.music;
      shellVolumes.sfx = values.sfx;
      shellVolumes.voice = values.voice;
      try {
        if (bgmAudioEl) bgmAudioEl.volume = 0.42 * values.music;
      } catch {}
      for (const loop of soundLoops) loop.tune();
    }
  });

  const replay = stageReplay(runtime, () => activeSceneId ?? '', postToWorkbench);
  const wing = {
    // Only the validated public endpoints, never local room invitations or server secrets.
    ...(initialConfig.egs ? { egs: Object.freeze({ ...initialConfig.egs }) } : {}),
    replay: exportedGame() || AUTOPLAY ? undefined : replay.game,
    get mode() {
      return runtime.mode;
    },
    /** The player's settings: volumes, language and calm, saved and applied; `open()` shows them over the game. */
    settings: shell.settings,
    /** A word of the game in the language chosen, from its `strings` table: `wing.text('start')`. */
    text: shell.text,
    /** The language the game is shown in now: 'zh' or 'en'. */
    get language() {
      return shell.language;
    },
    /** Saves in slots, by version, with migrations: `wing.progress.save('auto', state)`, `load`, `latest`. */
    progress: shell.progress,
    /** The pause menu: Escape or a pad's Start opens it, `items` adds the game's own choices. */
    pause: shell.pause,
    /** Shows the credits: the `credits` table, the makers of the art and the engine. */
    credits: shell.credits,
    /** The colours of Wing's own screens: `{ panel, accent }`. */
    theme: shell.theme,
    /**
     * The interface kit: the game's design tokens (`theme`), and controls that carry their place in a screen's
     * hierarchy: `button(words, { x, y, role: 'primary' | 'secondary' | 'text' | 'danger', disabled, why }, onTap)`,
     * `panel({ x, y, width, height, tone })` and `toast(words)`. Wing's own screens take the palette. `fontFamily`, a
     * CSS family list, is the font of the game's words and of Wing's own; Wing's sans list unless the game sets it.
     */
    ui: {
      theme(next = {}) {
        for (const group of ['palette', 'font', 'height']) {
          if (!next[group] || typeof next[group] !== 'object') continue;
          for (const [key, value] of Object.entries(next[group])) {
            if (Number.isFinite(value)) uiTokens[group][key] = value;
          }
        }
        if (Number.isFinite(next.radius)) uiTokens.radius = next.radius;
        const family = fontFamilyOf(next.fontFamily);
        if (family) {
          uiTokens.fontFamily = family;
          applyFontFamily();
        }
        shell.theme({
          panel: uiTokens.palette.surface,
          accent: uiTokens.palette.primary,
          onAccent: uiTokens.palette.onPrimary,
          onPanel: uiTokens.palette.onSurface
        });
        return JSON.parse(JSON.stringify(uiTokens));
      },
      get tokens() {
        return JSON.parse(JSON.stringify(uiTokens));
      },
      button: uiButton,
      panel: uiPanel,
      toast: uiToast
    },
    /** Whether Wing is playing the game by itself to check it: the stage was opened with `autoplay=1`. */
    get autoplay() {
      return AUTOPLAY;
    },
    get slots() {
      return { ...slots };
    },
    /**
     * The file a slot holds, to draw it as often as the game needs with `game.image`: the slot's own, or that of its
     * kind (`portrait` for `portrait-caocao`, when the code builds the name as `'portrait-' + id`); null without one.
     */
    asset(slotId) {
      const file = slotFile(slotId, false);
      // A game with an editable master theme either plays it itself or yields to Wing while it is filled.
      // When the creator adds a separate global slot, the same player must own it.
      if (!file && slotId === 'theme-bgm' && audioKinds.get(slotId) === 'audio_bgm') return musicSlot()?.[1] ?? null;
      return file;
    },
    tune(key, fallback) {
      if (Object.prototype.hasOwnProperty.call(tuning, key)) {
        return tuning[key];
      }
      return fallback;
    },
    onTune(key, listener, options) {
      return subscribe(tuneListeners, key, listener, options);
    },
    tag(node, meta = {}) {
      // A helper that tags what others made says where that is, as `src/home/HomeScene.ts:50`.
      const site =
        typeof meta.source === 'string' && /^src\/[^\s:]+\.ts:\d+$/.test(meta.source) ? meta.source : undefined;
      return registerEntity(node, { ...meta, site, source: parseCallerLine() });
    },
    slot2d(slotId, opts = {}) {
      feel.slotActors += 1;
      const g = runtime.rawGame;
      const x = opts.x ?? 0;
      const y = opts.y ?? 0;
      const width = opts.width ?? 64;
      const height = opts.height ?? 64;
      const container = g.sprite(undefined, opts.layer);
      container.x = x;
      container.y = y;
      const fallbackSprite = g.sprite(
        opts.fallbackDraw ||
          (gr => {
            gr.beginFill(0x38bdf8, 0.85)
              .drawRoundRect(-width / 2, -height / 2, width, height, 12)
              .endFill();
          }),
        container
      );
      registerEntity(container, {
        id: opts.id || slotId,
        label: opts.label || slotId,
        role: opts.role || 'actor',
        kind: 'slot2d',
        slotId,
        width,
        height,
        tunableKeys: opts.tunableKeys || [],
        source: parseCallerLine()
      });
      const holder = {
        container,
        fallbackSprite,
        imageSprite: null,
        animSprites: [],
        fitRig: opts.fitRig,
        width,
        height,
        role: opts.role || 'actor',
        prevX: x,
        prevY: y,
        facing: 1,
        actionTimer: 0,
        hurtTimer: 0
      };
      if (!slotHolders.has(slotId)) slotHolders.set(slotId, new Set());
      holder.slotId = slotId;
      actorHolders.set(container, holder);
      slotHolders.get(slotId).add(holder);
      // One of the things of a kind, with no file of its own, shows the picture of its kind.
      const source = slotSource(slotId, false);
      if (source) void showHolder2D(holder, slotId, slots[source], source);
      return container;
    },
    /**
     * A replaceable 3D model. The game moves and tests the stand-in it returns, made by `fallback` or a box of the
     * given size; once the slot holds a .glb or .gltf model, the model is fitted into the stand-in's box and follows it.
     * An id may have many stand-ins, each with its model, and a stand-in the game removes takes its model with it.
     * Things of one kind, whose names the code builds as `'city-' + c.id`, take the model of the slot of their kind
     * (`city`) until their own slot holds one.
     *
     * A figure built in code may carry its own skeleton and `clips`, as a loaded model does: until a model takes its
     * place, its idle and walk come from how the stand-in moves, and `wing.act` plays its clip of the move.
     */
    slot3d(slotId, opts = {}) {
      feel.slotActors += 1;
      const g = runtime.rawGame;
      const x = opts.x ?? 0;
      const y = opts.y ?? 0;
      const z = opts.z ?? 0;
      const placeholder = opts.fallback
        ? opts.fallback()
        : g.box(opts.width ?? 1, opts.height ?? 1, opts.depth ?? 1, opts.color ?? 0x38bdf8, { x, y, z });
      registerEntity(placeholder, {
        id: opts.id || slotId,
        label: opts.label || slotId,
        role: opts.role || 'actor',
        kind: 'slot3d',
        slotId,
        tunableKeys: opts.tunableKeys || [],
        source: parseCallerLine()
      });
      const holder = {
        placeholder,
        // The game's own model, built in code, rather than Wing's plain box of the slot's size.
        built: Boolean(opts.fallback),
        loadingModel: false,
        model: null,
        asset: null,
        fit: 1,
        ticket: 0,
        shown: true,
        ownsVisibility: false,
        clips: clipsOfStandIn(slotId, placeholder, opts.clips),
        motion: null,
        fallen: false
      };
      keepVisibility(holder);
      startOwnMotion(holder);
      if (!modelHolders.has(slotId)) modelHolders.set(slotId, new Set());
      modelHolders.get(slotId).add(holder);
      if (placeholder && typeof placeholder === 'object') standInHolders.set(placeholder, [slotId, holder]);
      // The workbench hears once which slot's file is on the stage: the slot of the kind, for one of its things.
      const source = slotSource(slotId, true);
      if (source) {
        const url = slots[source];
        void placeModel(holder, url, source).then(placed => {
          const told = placed ? url : isModelUrl(url) ? undefined : null;
          if (told === undefined || announced.get(source) === told) return;
          announced.set(source, told);
          postToWorkbench('slot-applied', { slotId: source, url: told });
        });
      }
      return placeholder;
    },
    /**
     * Says a character's line: plays the file of the voice slot `slotId`, cutting off the line said before it, at the
     * volume asked (1 unless given; 0 says nothing). Returns whether a file played: a slot not voiced yet is silent,
     * so the game shows the line as text too. The line ends with the screen that said it (`endLine`).
     */
    say(slotId, options = {}) {
      useName('voices', slotId);
      const url = audioSlotUrls.get(String(slotId));
      const volume = Math.max(0, Math.min(1, Number(options?.volume ?? 1)));
      if (!url || !volume || typeof Audio === 'undefined') return false;
      try {
        endLine();
        voiceLine = ownClip(url);
        voiceLine.volume = 0.9 * volume * shellVolumes.voice;
        voiceLine.play().catch(() => {});
        return true;
      } catch {
        return false;
      }
    },
    /**
     * What a thing does now: 'attack', 'hit', 'die', 'jump', 'cheer', or a move of the game's own. A stand-in with
     * `clips` plays its clip of that name; the game still animates one without. A model in its place plays its clip of
     * that name when it has one, and otherwise makes the move by itself: a lunge, a flinch, a fall, a hop. 'die' leaves
     * a figure fallen until 'idle'. Walking and standing come from how the stand-in moves. A 2D slot's picture or
     * skeleton plays its action, or its hurt.
     */
    act(thing, action) {
      feel.acts += 1;
      const name = String(action || '');
      const standIn = thing && typeof thing === 'object' ? standInHolders.get(thing) : null;
      if (standIn) {
        actOn(standIn[1], name);
        return;
      }
      for (const h of eachSlotHolder()) {
        if (h.container !== thing) continue;
        h.animationState = undefined;
        h.pendingClip = name;
        if (moveKind(name) === 'hit') h.hurtTimer = 0.3;
        else h.actionTimer = 0.28;
        return;
      }
    },
    onAnimationEvent(thing, listener, options) {
      return subscribe(animationListeners, thing, listener, options);
    },
    setSkin(thing, name) {
      for (const h of eachSlotHolder()) {
        if (h.container !== thing) continue;
        if (h.spineRig?.player?.setSkin) {
          try {
            h.spineRig.player.setSkin(name);
          } catch {
            return false;
          }
          h.wantedSkin = name;
          return true;
        }
        if (!h.spineRig) h.wantedSkin = name;
        return false;
      }
      return false;
    },
    setBoneConstraints(thing, list) {
      return setRigControls(thing, 'setConstraints', list, 32);
    },
    setAnimationLayers(thing, list) {
      return setRigControls(thing, 'setLayers', list, 8);
    },
    setAnimationState(thing, name, options = {}) {
      const h = actorHolders.get(thing);
      if (
        !h ||
        thing.isDisposed ||
        thing.removed ||
        (name !== null && (typeof name !== 'string' || !name || name.length > 256))
      )
        return false;
      const player = h.spineRig?.player;
      if (h.spineRig ? !player?.setLayers : !isBonesUrl(slotFile(h.slotId, false))) return false;
      if (
        !options ||
        typeof options !== 'object' ||
        Array.isArray(options) ||
        Object.keys(options).some(k => !['mix', 'restart', 'loop'].includes(k))
      )
        return false;
      const { loop = true, restart = false, mix = 0.12 } = options;
      if (typeof loop !== 'boolean' || typeof restart !== 'boolean' || !Number.isFinite(mix) || mix < 0) return false;
      if (name !== null) {
        const settings = { loop, restart, mix };
        if (player) {
          if (!player.clips.includes(name)) return false;
          player.play(name, settings);
        }
        h.animationState = { name, options: settings };
      } else h.animationState = undefined;
      h.pendingClip = null;
      if (h.spineRig) h.spineRig.playing = false;
      return Boolean(player);
    },
    setExpression(thing, name, seconds) {
      const h = actorHolders.get(thing);
      if (
        !h ||
        thing.isDisposed ||
        thing.removed ||
        (name != null && (typeof name !== 'string' || !name)) ||
        (seconds !== undefined && (!Number.isFinite(seconds) || seconds <= 0))
      )
        return false;
      const player = h.spineRig?.player;
      if (player?.setExpression) {
        if (!player.setExpression(name, seconds)) return false;
      } else if (!isBonesUrl(slotFile(h.slotId, false))) return false;
      // A queued blink starts when the rig becomes visible. Never replay a completed blink on reload.
      h.wantedExpression = name && (!player?.setExpression || seconds === undefined) ? { name, seconds } : undefined;
      return Boolean(player?.setExpression);
    },
    setAttachment(thing, slotName, attachmentName) {
      const h = actorHolders.get(thing);
      if (!h || thing.isDisposed || thing.removed || typeof slotName !== 'string' || !slotName) return false;
      if (attachmentName != null && (typeof attachmentName !== 'string' || !attachmentName)) return false;
      const player = h.spineRig?.player;
      if (player?.setAttachment) {
        if (!player.setAttachment(slotName, attachmentName)) return false;
      } else if (!isBonesUrl(slotFile(h.slotId, false))) return false;
      if (attachmentName === undefined) h.wantedAttachments?.delete(slotName);
      else (h.wantedAttachments ??= new Map()).set(slotName, attachmentName);
      return Boolean(player?.setAttachment);
    },
    onUiEvent(name, listener, options) {
      return subscribe(uiListeners, name, listener, options);
    },
    emitEvent(kind, label, extra = {}) {
      if (['hit', 'bell', 'dash', 'win'].includes(kind)) {
        for (const h of eachSlotHolder()) {
          if (h.role === 'hero' || h.role === 'actor') {
            if (!h.spineRig?.playing) h.pendingClip ??= 'attack';
            h.actionTimer = 0.28;
          }
        }
      } else if (['miss', 'fail'].includes(kind)) {
        for (const h of eachSlotHolder()) {
          if (h.role === 'hero' || h.role === 'actor') {
            if (!h.spineRig?.playing) h.pendingClip ??= 'hit';
            h.hurtTimer = 0.28;
          }
        }
      }
      const ev = {
        id: `ev_${eventSeq++}`,
        frame: runtime.frameCount,
        time: Number((runtime.rawGame?.time || 0).toFixed(2)),
        kind,
        label,
        ...extra
      };
      if (runtime.events.length < 240) {
        runtime.events.push(ev);
      }
      runtime.latestEvent = ev;
      if (runtime.rawGame?.canvas && ['milestone', 'hit', 'miss', 'bell', 'win', 'fail'].includes(kind)) {
        captureThumb(label);
      }
      postToWorkbench('timeline-event', { event: ev });
    },
    state(patch) {
      Object.assign(runtime.latestState, patch);
    },
    juice: {
      popup(x, y, text, opts = {}) {
        feel.juice += 1;
        const g = runtime.rawGame;
        if (!g || runtime.replaying) return;
        try {
          const sx = runtime.mode === '3d' ? (opts.screenX ?? runtime.designWidth / 2) : x;
          const sy = runtime.mode === '3d' ? (opts.screenY ?? runtime.designHeight * 0.36) : y;
          const label = g.text(String(text), {
            x: sx,
            y: sy,
            size: opts.size || 19,
            color: opts.color ?? 0xfef08a,
            bold: true,
            align: 'center'
          });
          if (label && g.tween) {
            label.scaleX = 0.55;
            label.scaleY = 0.55;
            g.tween(label)
              .to(
                { y: sy - (opts.rise || 42), scaleX: opts.scale || 1.12, scaleY: opts.scale || 1.12 },
                0.22,
                'backOut'
              )
              .to({ y: sy - (opts.rise || 42) - 16, alpha: 0 }, 0.42, 'quadIn')
              .call(() => {
                try {
                  g.remove(label);
                } catch {}
              });
          }
        } catch {}
      },
      squash(node, sx = 1.28, sy = 0.74, seconds = 0.16) {
        feel.juice += 1;
        const g = runtime.rawGame;
        if (!g || !node) return;
        try {
          if (runtime.mode === '3d') {
            node.scale = sx;
            if (g.tween) g.tween(node).to({ scale: 1 }, seconds, 'backOut');
          } else {
            node.scaleX = sx;
            node.scaleY = sy;
            if (g.tween) g.tween(node).to({ scaleX: 1, scaleY: 1 }, seconds, 'backOut');
          }
        } catch {}
      },
      trail(x, y, opts = {}) {
        feel.juice += 1;
        const g = runtime.rawGame;
        if (!g || runtime.mode !== '2d' || runtime.replaying) return;
        try {
          const ghost = g.circle(x, y, opts.radius || 14, opts.color ?? 0x38bdf8);
          ghost.alpha = opts.alpha ?? 0.38;
          g.tween(ghost)
            .to({ alpha: 0, scaleX: 0.2, scaleY: 0.2 }, opts.life || 0.22, 'quadOut')
            .call(() => {
              try {
                g.remove(ghost);
              } catch {}
            });
        } catch {}
      },
      telegraphRing(x, y, radius = 48, durationSeconds = 0.65, onFire = null) {
        const g = runtime.rawGame;
        if (!g || runtime.mode !== '2d') {
          activeTelegraphs.push({
            elapsed: 0,
            duration: Math.max(0.1, durationSeconds),
            ring: null,
            inner: null,
            onFire
          });
          return;
        }
        const outer = g.sprite(gr => {
          gr.beginFill(0xf43f5e, 0.14).drawCircle(0, 0, radius).endFill();
          gr.lineStyle(2.5, 0xf43f5e, 0.85).drawCircle(0, 0, radius);
        });
        outer.x = x;
        outer.y = y;
        const inner = g.sprite(gr => {
          gr.lineStyle(2, 0xfde047, 0.9).drawCircle(0, 0, radius);
        });
        inner.x = x;
        inner.y = y;
        activeTelegraphs.push({
          elapsed: 0,
          duration: Math.max(0.12, durationSeconds),
          outer,
          inner,
          onFire
        });
      },
      telegraphBeam(x1, y1, x2, y2, durationSeconds = 0.55, onFire = null) {
        const g = runtime.rawGame;
        if (!g || runtime.mode !== '2d') {
          activeTelegraphs.push({ elapsed: 0, duration: Math.max(0.1, durationSeconds), onFire });
          return;
        }
        const beam = g.sprite(gr => {
          gr.lineStyle(6, 0xf43f5e, 0.25).moveTo(x1, y1).lineTo(x2, y2);
          gr.lineStyle(2, 0xfde047, 0.92).moveTo(x1, y1).lineTo(x2, y2);
        });
        activeTelegraphs.push({
          elapsed: 0,
          duration: Math.max(0.12, durationSeconds),
          outer: beam,
          inner: null,
          onFire
        });
      },
      banner(title, subtitle = '', accentColor = 0xfde047, holdSeconds = 1.6) {
        feel.juice += 1;
        // A colour is a number, 0xRRGGBB, as everywhere in the engine; a CSS colour string is still read.
        const accentCss = typeof accentColor === 'number' ? cssColor(accentColor) : String(accentColor);
        if (typeof document === 'undefined' || runtime.replaying) return;
        try {
          const el = document.createElement('div');
          el.style.cssText = [
            'position:fixed;left:50%;top:15%;transform:translate(-50%,-10px);z-index:38;pointer-events:none',
            'padding:10px 26px;border-radius:999px;text-align:center;opacity:0;transition:all 0.26s ease',
            'background:linear-gradient(90deg,rgba(9,13,26,0),rgba(9,13,26,0.92) 18%,rgba(9,13,26,0.92) 82%,rgba(9,13,26,0))',
            `border-top:1px solid ${accentCss};border-bottom:1px solid ${accentCss}`
          ].join(';');
          el.innerHTML =
            `<div style="font-size:18px;font-weight:800;color:${accentCss};letter-spacing:0.06em">${title}</div>` +
            (subtitle ? `<div style="font-size:12px;color:#cbd5e1;margin-top:2px">${subtitle}</div>` : '');
          document.body.appendChild(el);
          requestAnimationFrame(() => {
            el.style.opacity = '1';
            el.style.transform = 'translate(-50%,0)';
          });
          setTimeout(
            () => {
              el.style.opacity = '0';
              setTimeout(() => {
                try {
                  el.remove();
                } catch {}
              }, 280);
            },
            Math.max(600, holdSeconds * 1000)
          );
        } catch {}
      },
      draftCards(title, cards = [], onSelect = null) {
        if (!Array.isArray(cards) || !cards.length) return;
        // During automated headless probes / input replay, pick option 0 deterministically without blocking!
        if (runtime.replaying || typeof document === 'undefined') {
          if (onSelect) onSelect(cards[0], 0);
          return;
        }
        cleanupJuiceOverlays();
        runtime.modalPaused = true;

        const overlay = document.createElement('div');
        overlay.style.cssText = [
          'position:fixed;inset:0;z-index:42;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px',
          'background:rgba(4,8,19,0.82);backdrop-filter:blur(7px);padding:18px;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'
        ].join(';');

        // Games name a card by `title` (the declared field), `name` or `label` and describe it by `desc` or
        // `description`: models write all of these, so the card shows whichever it has.
        const escape = value =>
          String(value ?? '').replace(
            /[&<>"']/g,
            ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
          );
        const cardName = card => String(card?.title ?? card?.name ?? card?.label ?? card?.id ?? '');
        const cardText = card => String(card?.desc ?? card?.description ?? card?.detail ?? '');

        const header = document.createElement('div');
        header.style.cssText = 'text-align:center';
        header.innerHTML =
          `<div style="font-size:20px;font-weight:800;color:#fde047;letter-spacing:0.04em">${escape(title || '🎴 战技觉醒 · 三选一构筑')}</div>` +
          `<div style="font-size:12px;color:#94a3b8;margin-top:4px">点击卡片或按键盘【1 / 2 / 3】立即进化流派并继续激战</div>`;
        overlay.appendChild(header);

        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:12px;max-width:780px;width:100%;justify-content:center;flex-wrap:wrap';

        const choose = (card, idx) => {
          cleanupJuiceOverlays();
          try {
            runtime.rawGame?.sfx?.play('powerup', { pitch: 1.08 });
          } catch {}
          wing.emitEvent('milestone', `构筑觉醒：${cardName(card)}`);
          if (onSelect) onSelect(card, idx);
        };

        cards.slice(0, 3).forEach((card, idx) => {
          const btn = document.createElement('button');
          btn.type = 'button';
          btn.style.cssText = [
            'flex:1 1 200px;max-width:240px;padding:15px 14px;border-radius:14px;cursor:pointer;text-align:left',
            'background:linear-gradient(160deg,rgba(19,28,51,0.96),rgba(11,17,32,0.96))',
            'border:1px solid rgba(56,189,248,0.42);color:#f8fafc;box-shadow:0 14px 32px rgba(0,0,0,0.55);transition:transform 0.14s ease,border-color 0.14s ease'
          ].join(';');
          btn.onmouseenter = () => {
            btn.style.transform = 'translateY(-4px)';
            btn.style.borderColor = '#fde047';
          };
          btn.onmouseleave = () => {
            btn.style.transform = 'translateY(0)';
            btn.style.borderColor = 'rgba(56,189,248,0.42)';
          };
          btn.innerHTML = `
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <span style="font-size:22px">${escape(card.icon || '⚡')}</span>
              <span style="font-size:10.5px;padding:2px 7px;border-radius:999px;background:rgba(34,211,238,0.16);color:#67e8f9;border:1px solid rgba(34,211,238,0.35)">键 [${idx + 1}] · ${escape(card.tag || '战技强化')}</span>
            </div>
            <div style="font-size:14.5px;font-weight:700;color:#fef08a;margin-bottom:5px">${escape(cardName(card))}</div>
            <div style="font-size:12px;color:#cbd5e1;line-height:1.45">${escape(cardText(card))}</div>
          `;
          btn.onclick = ev => {
            ev.stopPropagation();
            choose(card, idx);
          };
          row.appendChild(btn);
        });

        overlay.appendChild(row);
        document.body.appendChild(overlay);
        activeDraftOverlay = overlay;

        activeDraftKeyHandler = ev => {
          if (ev.key === '1' && cards[0]) choose(cards[0], 0);
          else if (ev.key === '2' && cards[1]) choose(cards[1], 1);
          else if (ev.key === '3' && cards[2]) choose(cards[2], 2);
        };
        window.addEventListener('keydown', activeDraftKeyHandler);
      },
      rankFromScore(score, parScore = 1000, healthPercent = 100) {
        const ratio = (Number(score) || 0) / Math.max(1, parScore) + (healthPercent >= 80 ? 0.2 : 0);
        if (ratio >= 1.45) return { rank: 'SSS', label: 'SSS · 神乎其技', color: 0xfde047 };
        if (ratio >= 1.1) return { rank: 'S', label: 'S · 王牌大师', color: 0xfacc15 };
        if (ratio >= 0.8) return { rank: 'A', label: 'A · 游刃有余', color: 0x38bdf8 };
        if (ratio >= 0.5) return { rank: 'B', label: 'B · 渐入佳境', color: 0x4ade80 };
        return { rank: 'C', label: 'C · 初露锋芒', color: 0xcbd5e1 };
      }
    },

    // =========================================================================
    // COMMERCIAL SUBSYSTEM 1: Data-Driven Spreadsheet Tables (`tables.json`)
    // =========================================================================
    table(tableId, fallbackRows = []) {
      const rows = tableRows(tables[tableId]);
      if (Array.isArray(rows)) return rows;
      // A patch must never rewrite the game's own defaults. Report just the sheet that was missing alongside
      // the full snapshot older workbenches read.
      const defaults = JSON.parse(JSON.stringify(fallbackRows));
      tables[tableId] = { label: tableId, rows: defaults };
      const snapshot = JSON.parse(JSON.stringify(tables));
      postToWorkbench('tables-discovered', { projectId, tableId, rows: snapshot[tableId].rows, tables: snapshot });
      return defaults;
    },
    onTable(tableId, listener, options) {
      return subscribe(tableListeners, tableId, listener, options);
    },

    // =========================================================================
    // COMMERCIAL SUBSYSTEM 2: Multi-Scene Flow Router (`wing.scenes`)
    // =========================================================================
    scenes: {
      register(id, def) {
        sceneDefs.set(id, {
          id,
          label: def.label || id,
          icon: def.icon || '🎬',
          setup: def.setup,
          update: def.update,
          pause: def.pause !== false,
          // The game's front: Wing adds Settings and Credits to it, and Continue when the game saved and says how.
          front: def.front || null
        });
        postToWorkbench('scenes-updated', {
          scenes: Array.from(sceneDefs.values()).map(s => ({ id: s.id, label: s.label, icon: s.icon })),
          currentScene: activeSceneId
        });
      },
      async start(defaultSceneId, wrappedGame) {
        if (!activeSceneId || !sceneDefs.has(activeSceneId)) {
          activeSceneId = defaultSceneId;
        }
        const cur = sceneDefs.get(activeSceneId);
        postToWorkbench('scenes-updated', {
          scenes: Array.from(sceneDefs.values()).map(s => ({ id: s.id, label: s.label, icon: s.icon })),
          currentScene: activeSceneId
        });
        const id = activeSceneId;
        noteScreen(id);
        if (cur?.setup) {
          await cur.setup(wrappedGame || runtime.wrappedGame, wing);
        }
        sceneSetups += 1;
        readySceneId = id;
      },
      async goto(nextSceneId) {
        if (!sceneDefs.has(nextSceneId)) return;
        replay.forget();
        activeSceneId = nextSceneId;
        noteScreen(nextSceneId);
        cleanupJuiceOverlays();
        postToWorkbench('scenes-updated', {
          scenes: Array.from(sceneDefs.values()).map(s => ({ id: s.id, label: s.label, icon: s.icon })),
          currentScene: activeSceneId
        });
        if (runtime.rawGame && !runtime.replaying) {
          const setups = sceneSetups;
          await restartGame();
          forgetEnded();
          if (activeSceneId !== nextSceneId) return;
          // A game that sets its screens up without `start` shows this one now.
          if (sceneSetups === setups) readySceneId = nextSceneId;
          // A second change in the frame of the first joins its restart, which set up the first screen: a table's
          // update went to the result and its self-play on to the next hand, and the table's update then ran on
          // texts its setup had not made. This screen is set up by a restart of its own.
          else if (readySceneId !== nextSceneId && !sceneRetried) {
            sceneRetried = true;
            try {
              await restartGame();
            } finally {
              sceneRetried = false;
            }
          }
        } else {
          // A replay changes the screen without a restart, as before.
          readySceneId = nextSceneId;
        }
      },
      step(dt, wrappedGame) {
        const cur = activeSceneId ? sceneDefs.get(activeSceneId) : null;
        // A screen is updated once its setup has run: not on what the screen before it left, nor before it is made.
        // A game that never calls `start` is updated as before.
        if (cur?.update && (sceneSetups === 0 || activeSceneId === readySceneId)) {
          cur.update(dt, wrappedGame || runtime.wrappedGame, wing);
        }
      },
      get current() {
        return activeSceneId;
      },
      /**
       * The scope of the screen shown now, an engine scope: what is given to it with `use` is disposed, and its
       * `signal` aborts, when the player leaves the screen or Wing sets it up again (a change of language, a restart),
       * before the screen's things are taken away. Music, timers and listeners a screen starts outside the engine end
       * with it so; `game.scope` lasts as long as the whole game.
       */
      get scope() {
        if (!screenScope && runtime.rawGame) {
          try {
            screenScope = runtime.rawGame.engine?.createScope?.() ?? null;
          } catch {}
        }
        return screenScope;
      },
      list() {
        return Array.from(sceneDefs.values()).map(s => ({ id: s.id, label: s.label, icon: s.icon }));
      }
    },

    // =========================================================================
    // COMMERCIAL SUBSYSTEM 3: Cross-Session Save & Meta-Progression (`wing.save`)
    // =========================================================================
    save: {
      get(key, fallback = 0) {
        return Object.prototype.hasOwnProperty.call(saveMem, key) ? saveMem[key] : fallback;
      },
      set(key, val) {
        saveMem[key] = val;
        persistSaveMem();
        return val;
      },
      add(key, delta = 1, fallback = 0) {
        const cur = Number(Object.prototype.hasOwnProperty.call(saveMem, key) ? saveMem[key] : fallback) || 0;
        const next = cur + Number(delta || 0);
        saveMem[key] = next;
        persistSaveMem();
        return next;
      },
      all() {
        return { ...saveMem };
      },
      reset() {
        saveMem = {};
        persistSaveMem();
      }
    },

    // =========================================================================
    // COMMERCIAL SUBSYSTEM 4: Monetization (IAA/IAP) & Funnel Sandbox
    // =========================================================================
    commercial: {
      track(eventName, props = {}) {
        useName('moments', eventName);
        const item = { event: eventName, props, at: Number((runtime.rawGame?.time || 0).toFixed(2)) };
        funnelEvents.push(item);
        live.track(eventName, props);
        if (funnelEvents.length > 60) funnelEvents.shift();
        postToWorkbench('funnel-event', item);
      },
      rewardedAd({ placement = '激励视频奖励', rewardText = '领取双倍奖励', onReward = null, onSkip = null } = {}) {
        if (runtime.replaying || typeof document === 'undefined') {
          return;
        }
        // Real WeChat / Douyin Mini-Game runtime bridge when deployed
        if (!comparison && typeof window !== 'undefined' && window.__WING_WEAPP_REWARDED_AD__) {
          window.__WING_WEAPP_REWARDED_AD__({ placement, onReward, onSkip });
          return;
        }
        // An exported page never shows the stage's sandbox: a page that defines `__WING_REWARDED_AD__` plays its
        // own network's ad by it, with the same arguments; a page without an ad network gives the reward.
        if (!comparison && typeof window !== 'undefined' && window.__WING_INLINE_BOOT__) {
          if (typeof window.__WING_REWARDED_AD__ === 'function') {
            window.__WING_REWARDED_AD__({ placement, onReward, onSkip });
            return;
          }
          wing.commercial.track('ad_unavailable', { placement });
          if (onReward) onReward();
          return;
        }
        cleanupJuiceOverlays();
        runtime.modalPaused = true;
        wing.commercial.track('ad_impression', { placement });

        const overlay = document.createElement('div');
        overlay.style.cssText = [
          'position:fixed;inset:0;z-index:46;display:flex;align-items:center;justify-content:center',
          'background:rgba(3,7,18,0.86);backdrop-filter:blur(8px);padding:20px;font-family:system-ui,-apple-system,"PingFang SC","Microsoft YaHei",sans-serif'
        ].join(';');

        const card = document.createElement('div');
        card.style.cssText = [
          'max-width:420px;width:100%;padding:20px 22px;border-radius:16px;text-align:center',
          'background:linear-gradient(160deg,#0f172a,#1e1b4b);border:1px solid rgba(250,204,21,0.48)',
          'color:#f8fafc;box-shadow:0 24px 64px rgba(0,0,0,0.72);display:flex;flex-direction:column;gap:12px'
        ].join(';');
        card.innerHTML = `
          <div style="font-size:11px;font-weight:700;color:#fde047;letter-spacing:0.08em">📺 商业变现沙盒 · 微信/抖音激励视频模拟桩</div>
          <div style="font-size:18px;font-weight:800;color:#ffffff">${placement}</div>
          <div style="font-size:12.5px;color:#cbd5e1;line-height:1.5">
            导出微信/抖音小游戏时分别映射为 <code>wx.createRewardedVideoAd</code> 和 <code>tt.createRewardedVideoAd</code>。<br/>当前剧场沙盒可直接一键验证发奖与中途退出防作弊逻辑：
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;margin-top:4px">
            <button type="button" data-testid="btn-sim-ad-reward" style="padding:10px 14px;border-radius:10px;border:1px solid #fde047;background:linear-gradient(135deg,#ca8a04,#eab308);color:#0f172a;font-weight:800;font-size:13px;cursor:pointer">
              ⚡ 模拟完整看完 · 立即发放 (${rewardText})
            </button>
            <button type="button" data-testid="btn-sim-ad-skip" style="padding:8px 14px;border-radius:10px;border:1px solid rgba(148,163,184,0.3);background:rgba(15,23,42,0.8);color:#94a3b8;font-size:12px;cursor:pointer">
              ✕ 模拟中途关闭广告（不发奖）
            </button>
          </div>
        `;
        overlay.appendChild(card);
        document.body.appendChild(overlay);
        activeDraftOverlay = overlay;

        card.querySelector('[data-testid="btn-sim-ad-reward"]').onclick = ev => {
          ev.stopPropagation();
          cleanupJuiceOverlays();
          try {
            runtime.rawGame?.sfx?.play('powerup', { pitch: 1.15 });
          } catch {}
          wing.commercial.track('ad_rewarded', { placement });
          wing.emitEvent('milestone', `📺 激励广告发奖：${placement}`);
          if (onReward) onReward();
        };
        card.querySelector('[data-testid="btn-sim-ad-skip"]').onclick = ev => {
          ev.stopPropagation();
          cleanupJuiceOverlays();
          wing.commercial.track('ad_skipped', { placement });
          if (onSkip) onSkip();
        };
      }
    }
  };

  function spawnLevelPropOnStage(propSpec) {
    const g = runtime.rawGame;
    if (!g || runtime.mode !== '2d') return null;
    if (propSpec.sceneId && activeSceneId && propSpec.sceneId !== activeSceneId) return null;

    const kindMeta = {
      bumper: { label: '弹簧跳板', color: 0x10b981 },
      coin: { label: '星芒金币', color: 0xfacc15 },
      shield: { label: '护盾晶球', color: 0x22d3ee },
      hazard: { label: '激光尖刺', color: 0xf43f5e },
      'custom-sprite': { label: propSpec.label || '导入贴图物件', color: 0x65dcd1 }
    }[propSpec.kind] || { label: propSpec.label || '关卡机关', color: 0x38bdf8 };

    const sp = g.sprite(gr => {
      if (propSpec.kind === 'custom-sprite') {
        gr.beginFill(0x65dcd1, 0.12).drawRoundRect(-28, -28, 56, 56, 10).endFill();
      } else if (propSpec.kind === 'bumper') {
        gr.beginFill(0x065f46, 0.9).drawRoundRect(-24, -10, 48, 20, 8).endFill();
        gr.beginFill(0x34d399).drawRoundRect(-20, -13, 40, 10, 5).endFill();
        gr.lineStyle(2.5, 0xa7f3d0).moveTo(-8, -6).lineTo(0, -12).lineTo(8, -6);
      } else if (propSpec.kind === 'coin') {
        gr.beginFill(0xfacc15).drawCircle(0, 0, 15).endFill();
        gr.lineStyle(2.5, 0xfef08a).drawCircle(0, 0, 11);
        gr.beginFill(0xca8a04).drawRect(-3, -6, 6, 12).endFill();
      } else if (propSpec.kind === 'shield') {
        gr.beginFill(0x0891b2, 0.35).drawCircle(0, 0, 19).endFill();
        gr.lineStyle(2.5, 0x67e8f9).drawCircle(0, 0, 17);
        gr.beginFill(0x22d3ee).drawCircle(0, 0, 8).endFill();
      } else {
        gr.beginFill(0xf43f5e).moveTo(0, -18).lineTo(17, 14).lineTo(-17, 14).lineTo(0, -18).endFill();
        gr.lineStyle(2, 0xfecdd3).moveTo(0, -14).lineTo(13, 12).lineTo(-13, 12).lineTo(0, -14);
      }
    });
    sp.x = Number.isFinite(propSpec.x) ? propSpec.x : runtime.designWidth / 2;
    sp.y = Number.isFinite(propSpec.y) ? propSpec.y : runtime.designHeight / 2;
    if (typeof propSpec.scale === 'number') {
      sp.scaleX = propSpec.scale;
      sp.scaleY = propSpec.scale;
    }
    if (typeof propSpec.scaleX === 'number') sp.scaleX = propSpec.scaleX;
    if (typeof propSpec.scaleY === 'number') sp.scaleY = propSpec.scaleY;

    if (propSpec.kind === 'custom-sprite' && propSpec.imageUrl) {
      ensureWebglCompatibleImageUrl(propSpec.imageUrl)
        .then(texUrl => {
          g.image(texUrl, { x: 0, y: 0, width: 64, height: 64, layer: sp }).catch(() => {});
        })
        .catch(() => {});
    }

    registerEntity(sp, {
      id: propSpec.id,
      label: kindMeta.label,
      role: 'level-prop',
      kind: `prop-${propSpec.kind}`,
      color: kindMeta.color,
      width: 44,
      height: 44,
      isSpawnedProp: true,
      source: '舞台直编机关'
    });
    const actor = { spec: propSpec, sp, cooldown: 0 };
    spawnedPropActors.push(actor);
    return actor;
  }

  // =========================================================================
  // COMMERCIAL SUBSYSTEM 5: Visual 2D UI / HUD Prefab Builder (Scale9 + Red-Dot + Safe-Area Anchor)
  // =========================================================================
  /**
   * How far in from the sides of `area` Wing's own widgets stay clear. In a mini-game that fills the whole window that
   * is where `game.safe` begins, clear of the platform's button. It can reach beyond `area`, a side then being below 0.
   */
  function widgetInsets({ x, y, width, height }) {
    const safe = runtime.wholeWindow && runtime.rawGame?.safe;
    if (safe)
      return {
        top: safe.y - y,
        right: x + width - safe.x - safe.width,
        bottom: y + height - safe.y - safe.height,
        left: safe.x - x
      };
    return (
      (typeof globalThis !== 'undefined' && globalThis.__WING_SAFE_INSETS__) || { top: 0, right: 0, bottom: 0, left: 0 }
    );
  }

  /** Where a widget of Wing's own stands: docked to a side of the screen, or where it was put, all of it in sight. */
  function resolveUiWidgetCoords(spec) {
    // Nested coordinates belong to the parent's centre, including positions beyond a scroll window.
    if (spec.parentId) return { x: spec.x ?? 0, y: spec.y ?? 0 };
    const scale = Math.abs(spec.scale || 1);
    const w = (Number(spec.width) || 140) * scale;
    const h = (Number(spec.height) || 44) * scale;
    const { x: left, y: top, width: dw, height: dh } = shownRect();
    const narrow = runtime.designWidth < 620;
    const at = (x, y) => ({ x: Math.round(left + x), y: Math.round(top + y) });
    const insets = widgetInsets({ x: left, y: top, width: dw, height: dh });
    // Where the safe part is clear of the platform's button, a control needs no more room than that at the top, and at
    // the side as much as the button takes there.
    const topInset = least => (runtime.wholeWindow ? insets.top : Math.max(insets.top, least));
    const besideCapsule = (usual, margin) => (runtime.wholeWindow ? Math.max(usual, margin + insets.right) : usual);
    const anchor = spec.anchor || 'free';
    if (anchor === 'top-left-safe') {
      const marginX = narrow ? 12 : 18;
      const marginY = narrow ? 14 : 16;
      return at(marginX + insets.left + w * 0.5, marginY + insets.top + h * 0.5);
    }
    if (anchor === 'top-center-safe') {
      // On narrow portrait screens (e.g. 450x800), stack top-center below the left currency pill & right capsule row so HUD bars never collide.
      const rowY = narrow ? 66 + topInset(4) : 16 + insets.top;
      return at(dw * 0.5, rowY + h * 0.5);
    }
    if (anchor === 'top-right-capsule-safe') {
      // Automatically avoids WeChat / Douyin Mini-Game top-right 87x32 capsule button while keeping clear of top-left HUD on portrait screens!
      if (narrow) {
        const rightEdge = dw - besideCapsule(102, 12);
        const minLeft = 166 + insets.left;
        if (rightEdge - w >= minLeft) {
          return at(rightEdge - w * 0.5, 14 + topInset(4) + h * 0.5);
        }
        return at(dw - 14 - insets.right - w * 0.5, 66 + topInset(4) + h * 0.5);
      }
      return at(dw - besideCapsule(116, 20) - w * 0.5, 16 + topInset(6) + h * 0.5);
    }
    if (anchor === 'bottom-left-safe') {
      const marginX = narrow ? 12 : 20;
      return at(marginX + insets.left + w * 0.5, dh - 18 - insets.bottom - h * 0.5);
    }
    if (anchor === 'bottom-right-safe') {
      const marginX = narrow ? 12 : 20;
      return at(dw - marginX - insets.right - w * 0.5, dh - 18 - insets.bottom - h * 0.5);
    }
    if (anchor === 'bottom-center-safe') {
      return at(dw * 0.5, dh - 18 - insets.bottom - h * 0.5);
    }
    if (anchor === 'left-center-safe' || anchor === 'right-center-safe') {
      const gap = (narrow ? 12 : 20) + w * 0.5;
      const x = anchor === 'left-center-safe' ? gap + insets.left : dw - gap - insets.right;
      return at(x, dh * 0.5);
    }
    if (anchor === 'center') {
      return at(dw * 0.5, dh * 0.5);
    }
    const clamp = (value, first, limit, span) => {
      const margin = Math.min(limit / 2, span / 2 + 6);
      const last = first + limit - margin;
      return Math.round(Math.max(first + margin, Math.min(last, Number(value ?? first + limit / 2))));
    };
    return { x: clamp(spec.x, left, dw, w), y: clamp(spec.y, top, dh, h) };
  }

  /** Puts Wing's own widgets in their places on the screen as it is now. */
  function placeUiWidgets() {
    for (const { container, spec } of spawnedUiWidgets)
      if (!container.isDisposed && !container.removed) Object.assign(container, resolveUiWidgetCoords(spec));
  }

  function hitTestUiWidget(uw, px, py) {
    // Plain text and panel art are decoration, even when drawn on top of a button.
    if (!uw || uw.decoration || !shownOnStage(uw.container)) return false;
    const { container, spec } = uw;
    const point = runtime.rawGame.ui?.localToGlobal?.(px, py) ?? { x: px, y: py };
    for (let at = container.parent; at; at = at.parent) {
      const clip = at.clipRect;
      if (!clip) continue;
      const { x, y } = at.globalToLocal(point.x, point.y);
      if (x < clip.x || x > clip.x + clip.width || y < clip.y || y > clip.y + clip.height) return false;
    }
    const pixel = retroDisplay.hit(container, px, py);
    if (pixel !== undefined) return pixel;
    const { x, y } = container.globalToLocal(point.x, point.y);
    return Math.abs(x) <= spec.width / 2 && Math.abs(y) <= spec.height / 2;
  }

  runtime.isPointerConsumedByUi = ptr => {
    if (!ptr || runtime.pausedByStudio || spawnedUiWidgets.length === 0) return false;
    // Any open modal popup blocks pointer clicks from leaking onto the underlying game board.
    if (
      spawnedUiWidgets.some(
        uw => uw.spec.kind === 'popup-panel' && uw.container && !uw.container.removed && uw.container.visible !== false
      )
    ) {
      return true;
    }
    const px = Number(ptr.x);
    const py = Number(ptr.y);
    if (!Number.isFinite(px) || !Number.isFinite(py)) return false;
    return spawnedUiWidgets.some(uw => hitTestUiWidget(uw, px, py));
  };

  // Bind one named scalar, never an expression, property path or command.
  function refreshWidgetValue(entry) {
    const { spec, labelNode } = entry;
    if (!labelNode || !spec.dataKey) return;
    const data =
      spec.dataSource === 'state'
        ? runtime.latestState
        : spec.dataSource === 'save'
          ? saveMem
          : spec.dataSource === 'tuning'
            ? tuning
            : null;
    if (!data) return;
    const value = Object.hasOwn(data, spec.dataKey) ? data[spec.dataKey] : null;
    if (entry.boundValue === value && entry.bound) return;
    entry.boundValue = value;
    entry.bound = true;
    const caption = String(spec.text ?? '');
    const words = ['string', 'number', 'boolean'].includes(typeof value) ? String(value).slice(0, 180) : '—';
    labelNode.text = caption.includes('{value}')
      ? caption.replaceAll('{value}', () => words)
      : caption
        ? caption + ': ' + words
        : words;
  }

  // Mount by ancestry, not file order. A missing parent, a cycle or a parent in a different
  // scene must not turn a child into a full-screen control. The same order drives picking.
  function mountUiWidgets() {
    const children = new Map();
    for (const spec of layout.uiWidgets) {
      const parent = spec.parentId || null;
      if (!children.has(parent)) children.set(parent, []);
      children.get(parent).push(spec);
    }
    const mounted = new Set();
    function mount(parent, depth = 1) {
      if (depth > 8) return;
      const group = children.get(parent?.spec.id ?? null);
      if (!group) return;
      group.sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0));
      for (const spec of group) {
        if (mounted.has(spec.id)) continue;
        if (parent && (spec.kind === 'popup-panel' || (parent.spec.sceneId ?? null) !== (spec.sceneId ?? null)))
          continue;
        const entry = spawnUiWidgetOnStage(spec, parent);
        if (!entry) continue;
        mounted.add(spec.id);
        if (['skin', 'scroll', 'panel'].includes(spec.kind)) mount(entry, depth + 1);
        retroDisplay.apply(entry.container, entry.spec);
      }
    }
    mount();
    if (!runtime.pausedByStudio) {
      for (const { spec, container } of spawnedUiWidgets)
        if (spec.kind === 'popup-panel' && container.visible) retroDisplay.modal(container, spec, true);
    }
  }

  function replaceUiWidgets() {
    widgetTap = null;
    for (const { container, spec } of spawnedUiWidgets) {
      if (!spec.parentId && !container.isDisposed) runtime.rawGame.remove(container);
      entities.delete(spec.id);
    }
    spawnedUiWidgets.length = 0;
    retroDisplay.dispose();
    mountUiWidgets();
  }

  // Play text supports the same outline and shadow on a fixed label and on a reused list row.
  function widgetTextStyle(spec) {
    const { strokeWidth, shadowBlur = 0, shadowX = 0, shadowY = 0 } = spec;
    const style = {};
    if (strokeWidth > 0) {
      style.stroke = strokeWidth;
      style.strokeColor = inkValue(spec.strokeColor) ?? 0;
    }
    if (shadowBlur || shadowX || shadowY) {
      style.shadow = { color: inkValue(spec.shadowColor) ?? 0, blur: shadowBlur, offsetX: shadowX, offsetY: shadowY };
    }
    return style;
  }

  function spawnUiWidgetOnStage(widgetSpec, parent) {
    const g = runtime.rawGame;
    if (!g || (runtime.mode !== '2d' && !g.ui)) return null;
    if (widgetSpec.sceneId && activeSceneId && widgetSpec.sceneId !== activeSceneId) return null;
    // Do not expand omitted defaults into the draft itself. Comparing a resize with the
    // previous draft must not remount every widget or lose the state of an open modal.
    if (retro) widgetSpec = { ...widgetSpec };

    const dw = runtime.designWidth || 960;
    const dh = runtime.designHeight || 540;
    const narrow = dw < 620;

    const defaults = {
      label: { width: 180, height: 36, label: '文本', text: '文本', anchor: 'free', action: 'none', badge: '' },
      panel: { width: 240, height: 120, label: '底板', text: '', anchor: 'free', action: 'none', badge: '' },
      skin: { width: 240, height: 120, label: '皮肤', text: '', anchor: 'free', action: 'none', badge: '' },
      scroll: { width: 240, height: 180, label: '滚动容器', text: '', anchor: 'free', action: 'none', badge: '' },
      list: { width: 240, height: 180, label: '列表', text: '', anchor: 'free', action: 'none', badge: '' },
      'currency-bar': {
        width: narrow ? 148 : 176,
        height: 38,
        label: '顶部资源胶囊',
        text: '星币',
        anchor: 'top-left-safe',
        action: 'rewarded-ad',
        badge: '+'
      },
      'hp-bar': {
        width: narrow ? Math.min(220, dw - 28) : 220,
        height: 28,
        label: '九宫格血条/进度条',
        text: '能量充能 100%',
        anchor: 'top-center-safe',
        action: 'none',
        badge: ''
      },
      'scale9-btn': {
        width: narrow ? 132 : 144,
        height: 44,
        label: '九宫格红点按钮',
        text: '🎁 每日抽奖',
        anchor: 'top-right-capsule-safe',
        action: 'open-popup',
        badge: '免费'
      },
      'popup-panel': {
        width: narrow ? Math.min(344, dw - 28) : 344,
        height: 228,
        label: '九宫格背包/福利弹窗',
        text: '🎒 勇者补给箱 · 每日福利',
        anchor: 'center',
        action: 'claim-popup',
        badge: ''
      }
    }[widgetSpec.kind] || {
      width: narrow ? 132 : 144,
      height: 44,
      label: 'UI 组件',
      text: 'UI 按钮',
      anchor: 'free',
      action: 'none',
      badge: ''
    };

    const rawW = Number(widgetSpec.width) || defaults.width;
    const w = parent ? rawW : Math.min(rawW, Math.max(96, dw - 20));
    const h = Number(widgetSpec.height) || defaults.height;
    widgetSpec.width = w;
    widgetSpec.height = h;
    if (parent) widgetSpec.anchor = 'free';
    else if (!widgetSpec.anchor) widgetSpec.anchor = defaults.anchor;
    if (widgetSpec.text === undefined) widgetSpec.text = defaults.text;
    if (widgetSpec.action === undefined) widgetSpec.action = defaults.action;
    if (widgetSpec.badge === undefined) widgetSpec.badge = defaults.badge;

    const skin = widgetSpec.kind === 'skin';
    const viewport = widgetSpec.kind === 'scroll' || widgetSpec.kind === 'list';
    if ((skin || viewport) && kit?.createSkinUi) widgetSkin ??= kit.createSkinUi(g);
    if (viewport && (!widgetSkin?.scroll || (widgetSpec.kind === 'list' && !widgetSkin.list) || !g.browser?.pointer)) {
      warnOnce('滚动容器和列表需要支持 Skin 和指针输入的引擎，已跳过该控件。');
      return null;
    }
    const container = retroDisplay.spawn(widgetSpec, layout.uiWidgets, parent?.children ?? g.ui);
    const pos = resolveUiWidgetCoords(widgetSpec);
    if (widgetSpec.kind === 'popup-panel' && widgetSpec.initialHidden && !runtime.pausedByStudio) {
      container.visible = false;
    }
    container.x = pos.x;
    container.y = pos.y;
    if (typeof widgetSpec.scale === 'number') {
      container.scaleX = widgetSpec.scale;
      container.scaleY = widgetSpec.scale;
    }

    let labelNode = null;
    let badgeNode = null;

    const panel = widgetSpec.kind === 'panel';
    const decoration = panel || skin || widgetSpec.kind === 'label';
    const background =
      inkValue(widgetSpec.backgroundColor) ??
      (panel ? (inkValue(widgetSpec.color) ?? 0x1e293b) : skin || viewport ? 0x1e293b : undefined);
    const color = panel && !widgetSpec.backgroundColor ? 0xffffff : (inkValue(widgetSpec.color) ?? 0xffffff);
    const accent = inkValue(widgetSpec.accentColor) ?? 0x65dcd1;
    const darkInk = (accent >>> 16) * 299 + ((accent >>> 8) & 255) * 587 + (accent & 255) * 114 > 145000;
    const radius = fallback =>
      Number.isFinite(widgetSpec.radius)
        ? Math.max(0, Math.min(widgetSpec.radius, w / 2, h / 2, widgetSpec.kind === 'popup-panel' ? 18 : 64))
        : fallback;
    const fontSize = Math.max(1, Math.min(256, Number(widgetSpec.fontSize) || 0));
    const size = fallback => (widgetSpec.fontSize ? fontSize : fallback);
    const style = widgetTextStyle(widgetSpec);
    const uiEntry = {
      spec: widgetSpec,
      container,
      decoration,
      children: container,
      inScroll: Boolean(parent?.inScroll || parent?.scroll),
      lastCoins: wing.save.get('coins', 100)
    };
    const tap = (extra = {}) => {
      if (runtime.pausedByStudio || runtime.modalPaused || runtime.shellPaused || !shownOnStage(container)) return;
      widgetTap = { entry: uiEntry, ...extra };
    };
    if (skin && widgetSkin) {
      const box = widgetSkin.box({ in: container, x: -w / 2, y: -h / 2, width: w, height: h });
      widgetSkin.shape({ in: box, width: w, height: h, color: background, radius: radius(12) });
      uiEntry.children = box;
    }
    // Draw the backing art for a panel, or the geometry of a commercial widget.
    g.sprite(gr => {
      if (widgetSpec.kind === 'label' || (skin && widgetSkin)) return;
      if (panel || skin || viewport) {
        const corner = radius(skin ? 12 : 0);
        gr.beginFill(background);
        if (corner > 0) gr.drawRoundRect(-w / 2, -h / 2, w, h, corner);
        else gr.drawRect(-w / 2, -h / 2, w, h);
        gr.endFill();
      } else if (widgetSpec.kind === 'currency-bar') {
        gr.beginFill(background ?? 0x101820, 0.92)
          .drawRoundRect(-w / 2, -h / 2, w, h, 10)
          .endFill();
        gr.lineStyle(1.6, 0x65dcd1, 0.9).drawRoundRect(-w / 2, -h / 2, w, h, 10);
        // Gold coin icon
        gr.beginFill(0xfbbf24)
          .drawCircle(-w / 2 + 20, 0, 10)
          .endFill();
        gr.lineStyle(1.5, 0xfef08a).drawCircle(-w / 2 + 20, 0, 7);
        // Right '+' button cap
        gr.beginFill(0x007f82)
          .drawRoundRect(w / 2 - 30, -h / 2 + 5, 25, h - 10, 6)
          .endFill();
      } else if (widgetSpec.kind === 'hp-bar') {
        gr.beginFill(background ?? 0x101820, 0.9)
          .drawRoundRect(-w / 2, -h / 2, w, h, 8)
          .endFill();
        gr.beginFill(background ?? 0x10b981, 0.95)
          .drawRoundRect(-w / 2 + 3, -h / 2 + 3, (w - 6) * 0.86, h - 6, 6)
          .endFill();
        gr.beginFill(0x6ee7b7, 0.35)
          .drawRoundRect(-w / 2 + 5, -h / 2 + 4, (w - 10) * 0.84, (h - 8) * 0.42, 4)
          .endFill();
        gr.lineStyle(1.5, 0x65dcd1, 0.8).drawRoundRect(-w / 2, -h / 2, w, h, 8);
      } else if (widgetSpec.kind === 'popup-panel') {
        // Full-stage modal dim backdrop preventing visual & pointer bleed-through on narrow screens
        gr.beginFill(0x050a0e, 0.56)
          .drawRect(-dw, -dh, dw * 2, dh * 2)
          .endFill();
        // Nine-slice modal backdrop & header ribbon
        gr.beginFill(background ?? 0x0b141b, 0.96)
          .drawRoundRect(-w / 2, -h / 2, w, h, radius(12))
          .endFill();
        gr.beginFill(background === undefined ? 0x007f82 : shade(background, 0.12), 0.95)
          .drawRoundRect(-w / 2, -h / 2, w, 38, radius(12))
          .endFill();
        gr.lineStyle(2, accent, 0.92).drawRoundRect(-w / 2, -h / 2, w, h, radius(12));
        if (!widgetSpec.bodyText && widgetSpec.action !== 'close-popup') {
          // 2x3 Backpack / Gacha Item Slots (responsive to narrow portrait modal width)
          const cols = 3;
          const gapX = w < 310 ? 8 : 12;
          const slotW = Math.min(86, Math.max(56, Math.floor((w - 32 - (cols - 1) * gapX) / cols)));
          const slotH = 54;
          const startX = -((cols * slotW + (cols - 1) * gapX) / 2);
          const itemColors = [0x65dcd1, 0xfbbf24, 0xfb7185, 0x34d399, 0xa78bfa, 0x38bdf8];
          for (let r = 0; r < 2; r++) {
            for (let c = 0; c < cols; c++) {
              const sx = startX + c * (slotW + gapX);
              const sy = -h / 2 + 50 + r * (slotH + 10);
              gr.beginFill(0x15212b, 0.95).drawRoundRect(sx, sy, slotW, slotH, 8).endFill();
              gr.lineStyle(1.2, 0x52636b, 0.7).drawRoundRect(sx, sy, slotW, slotH, 8);
              gr.beginFill(itemColors[r * 3 + c], 0.9)
                .drawCircle(sx + slotW / 2, sy + slotH / 2, 13)
                .endFill();
            }
          }
        }
        // Bottom claim CTA button inside modal
        gr.beginFill(accent)
          .drawRoundRect(-78, h / 2 - 40, 156, 30, Math.min(15, radius(8)))
          .endFill();
      } else {
        // Scale9 beveled button (bottom lip + main body + top highlight)
        gr.beginFill(background === undefined ? 0x005254 : shade(background, -0.35))
          .drawRoundRect(-w / 2, -h / 2 + 3, w, h, radius(10))
          .endFill();
        gr.beginFill(background ?? 0x007f82)
          .drawRoundRect(-w / 2, -h / 2, w, h - 3, radius(10))
          .endFill();
        gr.beginFill(accent, 0.25)
          .drawRoundRect(-w / 2 + 3, -h / 2 + 2, w - 6, (h - 6) * 0.45, Math.min(radius(7), (h - 6) * 0.22))
          .endFill();
        gr.lineStyle(1.5, accent, 0.95).drawRoundRect(-w / 2, -h / 2, w, h - 3, radius(10));
      }
    }, container);

    if (viewport) {
      const scroll = widgetSkin.scroll({
        in: container,
        x: -w / 2,
        y: -h / 2,
        width: w,
        height: h,
        horizontal: false,
        bounce: false,
        enabled: !runtime.pausedByStudio
      });
      uiEntry.scroll = scroll;
      scroll.touchChildren = !runtime.pausedByStudio;
      // Play also polls presses. Register the viewport with Play so the game cannot take a row's press.
      g.onTap?.(scroll, () => {});
      if (widgetSpec.kind === 'scroll') {
        const content = widgetSkin.box({ in: scroll, width: w, height: Math.max(h, widgetSpec.contentHeight ?? h) });
        // A scroll of zero places the origin at the centre of the window, not the centre of the entire content.
        uiEntry.children = Object.assign(g.sprite(undefined, content), { x: w / 2, y: h / 2 });
      } else {
        const rowHeight = widgetSpec.rowHeight ?? 36;
        uiEntry.list = widgetSkin.list({
          in: scroll,
          items: widgetSpec.items ?? [],
          item(ui, row) {
            row.natural({ width: w, height: rowHeight });
            const stripe = ui.shape({ in: row, width: w, height: rowHeight, color: accent, opacity: 0 });
            const label = g.text('', {
              ...style,
              x: 10,
              y: rowHeight / 2,
              size: size(16),
              color,
              baseline: 'middle',
              layer: row
            });
            return {
              update(item) {
                label.text = item;
              },
              show(state, selected) {
                stripe.set({ opacity: state === 'down' ? 0.55 : selected ? 0.35 : 0 });
              }
            };
          },
          onTap: (item, index) => tap({ item, index })
        });
      }
      scroll.scrollY = widgetSpec.scrollY ?? 0;
    } else if (decoration) {
      if (widgetSpec.text || widgetSpec.dataKey) {
        labelNode = g.text(String(widgetSpec.text), {
          ...style,
          ...(skin && widgetSkin && { x: w / 2, y: h / 2 }),
          size: size(24),
          color,
          align: 'center',
          baseline: 'middle',
          layer: uiEntry.children
        });
      }
      if (skin && widgetSkin)
        uiEntry.children = Object.assign(g.sprite(undefined, uiEntry.children), { x: w / 2, y: h / 2 });
    } else if (widgetSpec.kind === 'currency-bar') {
      const coinsVal = wing.save.get('coins', 100);
      labelNode = g.text(`${widgetSpec.text}: ${coinsVal}`, {
        ...style,
        x: -4,
        y: widgetSpec.fontSize ? -fontSize / 2 : -8,
        size: size(14),
        color,
        align: 'center',
        bold: true,
        layer: container
      });
      g.text('+', { x: w / 2 - 17, y: -9, size: 16, color: 0xffffff, align: 'center', bold: true, layer: container });
    } else if (widgetSpec.kind === 'popup-panel') {
      labelNode = g.text(widgetSpec.text, {
        ...style,
        x: 0,
        y: -h / 2 + (widgetSpec.fontSize ? 19 - fontSize / 2 : 10),
        size: size(15),
        color,
        align: 'center',
        bold: true,
        layer: container
      });
      if (widgetSpec.bodyText) {
        const bodySize = Math.min(20, size(15));
        const columns = Math.max(1, Math.floor((w - 32) / bodySize));
        const rows = Math.max(1, Math.floor((h - 96) / (bodySize * 1.4)));
        const lines = [];
        for (const line of String(widgetSpec.bodyText).split('\n')) {
          const chars = Array.from(line);
          for (let start = 0; start < chars.length && lines.length <= rows; start += columns) {
            lines.push(chars.slice(start, start + columns).join(''));
          }
          if (lines.length > rows) break;
        }
        if (lines.length > rows)
          lines[rows - 1] =
            Array.from(lines[rows - 1])
              .slice(0, -1)
              .join('') + '…';
        g.text(lines.slice(0, rows).join('\n'), {
          ...style,
          y: -6,
          size: bodySize,
          color,
          align: 'center',
          baseline: 'middle',
          layer: container
        });
      }
      const buttonText = widgetSpec.action === 'close-popup' ? '关闭' : '✨ 点击领取 +88 星币';
      g.text(widgetSpec.buttonText ?? buttonText, {
        ...style,
        x: 0,
        y: h / 2 - 33,
        size: 13,
        color: darkInk ? 0x0b141b : 0xffffff,
        align: 'center',
        bold: true,
        layer: container
      });
    } else {
      labelNode = g.text(widgetSpec.text, {
        ...style,
        x: 0,
        y: widgetSpec.fontSize ? -fontSize / 2 : -8,
        size: size(widgetSpec.kind === 'hp-bar' ? 12 : 14),
        color,
        align: 'center',
        bold: true,
        layer: container
      });
    }

    // Classic Mini-Game Red-Dot Notification Badge (`🔴 免费` / `3`)
    if (widgetSpec.badge && widgetSpec.kind !== 'currency-bar') {
      badgeNode = g.sprite(gr => {
        const bw = Math.max(20, String(widgetSpec.badge).length * 11 + 10);
        gr.beginFill(0xf43f5e)
          .drawRoundRect(-bw / 2, -10, bw, 20, 10)
          .endFill();
        gr.lineStyle(1.5, 0xffffff).drawRoundRect(-bw / 2, -10, bw, 20, 10);
      }, container);
      badgeNode.x = w / 2 - 6;
      badgeNode.y = -h / 2 + 2;
      g.text(String(widgetSpec.badge), {
        x: 0,
        y: -7,
        size: 11,
        color: 0xffffff,
        align: 'center',
        bold: true,
        layer: badgeNode
      });
    }

    registerEntity(container, {
      id: widgetSpec.id,
      label: `[UI] ${widgetSpec.text || defaults.label}`,
      role: 'ui-widget',
      kind: `ui-${widgetSpec.kind}`,
      layerKind: 'ui',
      color: background ?? (decoration ? color : 0x65dcd1),
      width: w,
      height: h,
      isSpawnedProp: true,
      isUiWidget: true,
      uiSpec: widgetSpec,
      source: `UI预制件 (${widgetSpec.anchor})`
    });

    Object.assign(uiEntry, { labelNode, badgeNode });
    widgetEntries.set(container, uiEntry);
    if (!decoration && !viewport && typeof g.onTap === 'function') {
      // A sprite registered with the engine wins picking over a game button below it. Polling
      // pointer.pressed alone misses that press because the button consumes it before update.
      if (widgetSpec.kind !== 'popup-panel') container.hitArea = { x: -w / 2, y: -h / 2, width: w, height: h };
      // Skin's listener releases a button as soon as an ancestor starts scrolling.
      if (uiEntry.inScroll) widgetSkin.onTap(container, () => tap());
      else
        g.onTap(container, activation =>
          tap({ outside: Math.abs(activation?.localX || 0) > w / 2 || Math.abs(activation?.localY || 0) > h / 2 })
        );
    }
    refreshWidgetValue(uiEntry);
    spawnedUiWidgets.push(uiEntry);
    return uiEntry;
  }

  function spawnSavedLevelProps() {
    spawnedPropActors.length = 0;
    widgetTap = null;
    retroDisplay.dispose();
    spawnedUiWidgets.length = 0;
    heroShieldTimer = 0;
    for (const p of layout.props) {
      spawnLevelPropOnStage(p);
    }
    mountUiWidgets();
  }

  /**
   * After the game set up a screen: one set up without music stops a music slot's file that stands in for the game's
   * music, as the restart before it ended the music the game writes.
   */
  function settleMusic() {
    if (!musicFollowsGame || musicAskedInSetup) return;
    musicAsked = null;
    silenceBgm();
  }

  function instrumentGame(rawGame) {
    runtime.rawGame = rawGame;
    const interceptor = createInputInterceptor(rawGame.keys, rawGame.pointer, runtime);
    runtime.inputInterceptor = interceptor;

    // A restart ended the engine's loops, and ends those played from files too. The screen set up now has asked for no
    // music yet.
    for (const loop of [...soundLoops]) loop.end();
    musicAskedInSetup = false;
    // The game torn down ends the line being said, as a restart does; its scope lasts as long as the whole game.
    if (!linesEndWith.has(rawGame) && typeof rawGame.scope?.use === 'function') {
      try {
        rawGame.scope.use({
          dispose: () => {
            retroDisplay.dispose();
            widgetTap = null;
            spawnedUiWidgets.length = 0;
            widgetSkin = undefined;
            replay.forget();
            endLine();
            for (const [slotId, holder] of standIns()) if (holder.motion?.own) dropStandIn(slotId, holder);
            pruneUnreferencedLoadedModels(true);
          }
        });
        linesEndWith.add(rawGame);
      } catch {}
    }
    // The game's effects, which no sound they start makes music (`asEffect`).
    const origSfxPlay = asEffect(rawGame.sfx.play.bind(rawGame.sfx));
    // A music slot's file stands in for the music the game writes, which stays silent while the file plays; emptied,
    // the slot gives back the piece the game last asked for, unless the game has stopped it since. The game's music is
    // wrapped once, however often a scene sets the game up again.
    const music = rawGame.music;
    if (music && typeof music.play === 'function' && !music.__wingMusicSlot) {
      const origMusicPlay = music.play.bind(music);
      const origMusicStop = typeof music.stop === 'function' ? music.stop.bind(music) : () => {};
      music.play = mood => {
        // Where the page's sounds are heard, the piece is counted as it begins to play (`musicBegins`).
        if (!musicHeard) feel.music += 1;
        musicAsked = { mood };
        musicAskedInSetup = true;
        const slot = musicSlot();
        if (!slot) return origMusicPlay(mood);
        playMusicSlot(slot);
        return Promise.resolve();
      };
      music.stop = seconds => {
        musicAsked = null;
        // Where the file stands in for the game's music, it stops with it.
        if (musicFollowsGame) silenceBgm();
        return origMusicStop(seconds);
      };
      music.__wingMusicSlot = true;
      runtime.stopGameMusic = seconds => origMusicStop(seconds);
      runtime.resumeGameMusic = () => {
        if (musicAsked) Promise.resolve(origMusicPlay(musicAsked.mood)).catch(() => {});
      };
    }
    for (const [initSlotId, initUrl] of Object.entries(slots)) {
      if (isAudioUrl(initUrl)) {
        audioSlotUrls.set(initSlotId, initUrl);
        // A game that writes no music of its own hears a music slot's file from the start, through all its scenes.
        if (!musicFollowsGame && isMusicSlot(initSlotId) && !bgmAudioEl && !failedBgm.has(initUrl)) {
          playBgm(initUrl, initSlotId);
        }
      }
    }
    // The file of a music slot and the loops played from files are held while the game is paused. The game is wrapped
    // once; a game that cannot be wrapped holds them with the stage alone.
    if (typeof rawGame.pause === 'function' && typeof rawGame.resume === 'function' && !rawGame.pause.__wingHeld) {
      try {
        const origPause = rawGame.pause.bind(rawGame);
        const origResume = rawGame.resume.bind(rawGame);
        rawGame.pause = (...args) => {
          const result = origPause(...args);
          followPause();
          return result;
        };
        rawGame.resume = (...args) => {
          const result = origResume(...args);
          followPause();
          return result;
        };
        rawGame.pause.__wingHeld = true;
      } catch {}
    }
    // The game's sounds are wrapped once, however often a scene sets the game up again: wrapped again, each sound went
    // through every wrapper.
    if (!rawGame.sfx.play.__wingSfx) {
      rawGame.sfx.play = (name, opts) => {
        feel.sounds += 1;
        useName('sounds', name);
        try {
          const replacement = typeof Audio !== 'undefined' ? replacementForSound(name) : null;
          if (replacement) {
            // The slot's file plays in place of the game's own sound, at the volume and pitch the game asked for.
            const clip = ownClip(replacement);
            const volume = Number(opts?.volume ?? 1);
            const pitch = Number(opts?.pitch ?? 1);
            clip.volume = effectVolume(Number.isFinite(volume) ? Math.max(0, Math.min(1, volume)) : 1);
            pitchClip(clip, Number.isFinite(pitch) ? Math.max(0.25, Math.min(4, pitch)) : 1);
            Promise.resolve(clip.play()).catch(() => {});
            return undefined;
          }
          return origSfxPlay(name, opts);
        } catch {
          return undefined;
        }
      };
      rawGame.sfx.play.__wingSfx = true;
    }
    // A sound the game loops is replaced by a slot's file as a sound it plays is.
    if (typeof rawGame.sfx.loop === 'function' && !rawGame.sfx.loop.__wingSfx) {
      const origSfxLoop = asEffect(rawGame.sfx.loop.bind(rawGame.sfx));
      rawGame.sfx.loop = (name, opts) => {
        feel.sounds += 1;
        useName('sounds', name);
        return loopSound(name, opts, origSfxLoop);
      };
      rawGame.sfx.loop.__wingSfx = true;
    }

    // The setup this game is handed to, and the methods it has set on the game since it began.
    const round = runtime.round;
    const written = new Set();
    givenMethods(rawGame);
    // BrowserGame is a frozen object. Keep its live getters and methods without
    // replacing the underlying provider or modifying the engine instance.
    const browser = rawGame.browser;
    // Since Engine 7.3 a picture of `game.image` ends with the sprite that holds it, and each screen of a Wing game
    // begins with a restart that removes them all: the screen after would fetch, decode and upload each of its pictures
    // again, which held a slow device's input for many seconds. The first time the game shows a picture, Wing takes one
    // more lease of it from the game's textures, whose scope holds it until the game ends, as the engine kept the
    // pictures of `game.image` before 7.3. A change of screen then finds them loaded.
    let keptPictures = picturesKeptFor.get(rawGame);
    if (!keptPictures) picturesKeptFor.set(rawGame, (keptPictures = new Set()));
    const keepPicture = address => {
      if (typeof address !== 'string' || typeof browser?.loadTexture !== 'function') return;
      if (keptPictures.has(address)) return;
      keptPictures.add(address);
      try {
        // The picture's own load reports a picture that cannot be read; this lease only forgets it.
        Promise.resolve(browser.loadTexture(address)).catch(() => keptPictures.delete(address));
      } catch {
        keptPictures.delete(address);
      }
    };
    const textureBrowser =
      (previewTextures || textureFiles) && typeof browser?.loadTexture === 'function'
        ? Object.freeze(
            Object.create(Object.getPrototypeOf(browser), {
              ...Object.getOwnPropertyDescriptors(browser),
              loadTexture: { value: url => browser.loadTexture(textureAddress(url)), enumerable: true }
            })
          )
        : browser;
    const wrapped = new Proxy(rawGame, {
      set(target, prop, value) {
        written.add(prop);
        return Reflect.set(target, prop, value);
      },
      get(target, prop) {
        if (Object.hasOwn(FEEL_CALLS, prop) && typeof target[prop] === 'function') {
          return (...args) => {
            feel[FEEL_CALLS[prop]] += 1;
            return target[prop](...args);
          };
        }
        if (prop === 'browser') return textureBrowser;
        if (prop === 'keys') return interceptor.keysProxy;
        if (prop === 'pointer') return interceptor.pointerProxy;
        if (prop === 'look' && runtime.mode === '3d' && typeof target.look === 'function') {
          return look => target.look(readableLook3D(look));
        }
        if (prop === 'image' && typeof target.image === 'function') {
          // A relative path points at the game's own file on the stage or at its copy next to an exported page. A picture
          // that cannot be read stands as a plain box and is reported, rather than stopping the whole game. A picture
          // whose screen ended while it loaded is no fault of the game's: the engine refuses to place it, and Wing
          // had put the plain box in its place on the next screen and reported it.
          return async (url, options = {}) => {
            feel.images += 1;
            const asked = runtime.round;
            const address =
              typeof url === 'string' && url && !/^(?:[a-z][a-z0-9+.-]*:|\/)/i.test(url)
                ? assetBase + url.replace(/^\.\//, '')
                : url;
            try {
              const shown = textureAddress(address);
              keepPicture(shown);
              const picture = await target.image(shown, options);
              if (runtime.round === asked) return picture;
              try {
                target.remove(picture);
              } catch {}
              return offStage() ?? picture;
            } catch (error) {
              if (runtime.round !== asked) {
                const none = offStage();
                if (none) return none;
                throw error;
              }
              const message = `图片读取失败：${url}（${String(error?.message || error).split('\n')[0]}）`;
              runtime.errors.push(message);
              console.error(message);
              const width = options.width || options.height || 48;
              const height = options.height || options.width || 48;
              return target.rect(options.x ?? 0, options.y ?? 0, width, height, 0x3a3f4b, options.layer);
            }
          };
        }
        if (prop === 'rect') {
          return (x, y, w, h, color, layer) => {
            const s = target.rect(x, y, w, h, color, layer);
            registerEntity(s, {
              kind: 'rect',
              width: w,
              height: h,
              color,
              layerKind: layer === target.ui ? 'ui' : 'world',
              source: parseCallerLine()
            });
            return s;
          };
        }
        if (prop === 'circle') {
          return (x, y, r, color, layer) => {
            const s = target.circle(x, y, r, color, layer);
            registerEntity(s, {
              kind: 'circle',
              width: r * 2,
              height: r * 2,
              color,
              layerKind: layer === target.ui ? 'ui' : 'world',
              source: parseCallerLine()
            });
            return s;
          };
        }
        if (prop === 'sprite') {
          return (draw, layer) => {
            const safeDraw =
              typeof draw === 'function'
                ? gr => {
                    if (gr && typeof gr.closePath !== 'function') gr.closePath = () => gr;
                    if (gr && typeof gr.beginRadialGradientFill === 'function' && !gr.__wingRadialShimmed) {
                      const origRadial = gr.beginRadialGradientFill.bind(gr);
                      gr.beginRadialGradientFill = (...args) => {
                        if (args.length >= 7 && Array.isArray(args[6])) {
                          return origRadial(args[3], args[4], args[5], args[6]);
                        }
                        return origRadial(...args);
                      };
                      gr.__wingRadialShimmed = true;
                    }
                    return draw(gr);
                  }
                : draw;
            const s = target.sprite(safeDraw, layer);
            registerEntity(s, {
              kind: 'sprite',
              width: 56,
              height: 56,
              layerKind: layer === target.ui ? 'ui' : 'world',
              source: parseCallerLine()
            });
            return s;
          };
        }
        if (prop === 'text') {
          return (words, opts) => {
            const t = target.text(words, opts);
            noteText(t, words, opts?.size ?? 24);
            registerEntity(t, {
              kind: 'text',
              label: String(words).slice(0, 18) || '文本',
              role: 'ui',
              width: 140,
              height: opts?.size ? opts.size * 1.3 : 28,
              layerKind: opts?.layer === 'world' ? 'world' : 'ui',
              source: parseCallerLine()
            });
            return t;
          };
        }
        if (prop === 'button') {
          return (words, opts, onTap) => {
            const b = target.button(words, opts, onTap);
            describeForReaders(b, words, onTap);
            registerEntity(b, {
              kind: 'button',
              label: `按钮: ${words}`,
              role: 'ui',
              width: opts?.width || 160,
              height: opts?.height || 44,
              layerKind: 'ui',
              source: parseCallerLine()
            });
            return b;
          };
        }
        if (prop === 'box' && typeof target.box === 'function') {
          return (w, h, d, color, at) => {
            const item = target.box(w, h, d, color, at);
            registerEntity(item, { kind: 'box3d', color, source: parseCallerLine() });
            return item;
          };
        }
        if (prop === 'sphere' && typeof target.sphere === 'function') {
          return (r, color, at) => {
            const item = target.sphere(r, color, at);
            registerEntity(item, { kind: 'sphere3d', color, source: parseCallerLine() });
            return item;
          };
        }
        if (prop === 'cylinder' && typeof target.cylinder === 'function') {
          return (r, h, color, at) => {
            const item = target.cylinder(r, h, color, at);
            registerEntity(item, { kind: 'cylinder3d', color, source: parseCallerLine() });
            return item;
          };
        }
        if (prop === 'cone' && typeof target.cone === 'function') {
          return (r, h, color, at) => {
            const item = target.cone(r, h, color, at);
            registerEntity(item, { kind: 'cone3d', color, source: parseCallerLine() });
            return item;
          };
        }
        if (prop === 'group' && typeof target.group === 'function') {
          return (parts, at) => {
            const item = target.group(parts, at);
            registerEntity(item, { kind: 'group3d', role: 'actor', source: parseCallerLine() });
            return item;
          };
        }
        if (prop === 'onTap' && typeof target.onTap === 'function') {
          return (thing, callback, ...rest) => {
            if (thing && typeof thing === 'object' && typeof callback === 'function') {
              tapCallbacks.set(thing, [...(tapCallbacks.get(thing) || []), callback]);
              // A stand-in whose model is already placed passes the tap on to it.
              const holder = standInHolders.get(thing)?.[1];
              holder?.useOriginal?.();
              const model = holder?.model;
              if (model) target.onTap(model, callback);
            }
            return target.onTap(thing, callback, ...rest);
          };
        }
        if (prop === 'remove') {
          return item => {
            if (item && item.__wingEntityId) entities.delete(item.__wingEntityId);
            const actor = actorHolders.get(item);
            if (actor) retireActor(actor);
            const result = target.remove(item);
            // A removed stand-in takes the model that followed it.
            const standIn = item && typeof item === 'object' ? standInHolders.get(item) : null;
            if (standIn) dropStandIn(...standIn);
            return result;
          };
        }
        if (prop === 'restart') {
          return async () => {
            forgetGameObjects();
            if (!runtime.replaying) {
              runtime.currentRunInputs = [];
            }
            endScreen();
            return target.restart();
          };
        }
        const v = target[prop];
        if (typeof v !== 'function') return v;
        // Each setup runs again on the same game, so a setup that wraps one of its methods, as a game that lays out
        // Wing's screens wraps `game.show`, had wrapped the wrapper of the setup before it, once more every screen:
        // The Last Fogbell's credits were laid out twice and lost their lines. While a setup runs, a method it has
        // not set yet is read as the game was first given it, for wrapping, and called as the game last set it.
        const made = givenMethods(target).get(prop);
        let method = v.bind(target);
        if (!screenSetUp && runtime.round === round && !written.has(prop) && made && made !== v) {
          const held = v;
          method = (...args) => (written.has(prop) ? made : held).apply(target, args);
        }
        if (prop !== 'show') return method;
        // A modal view of the game's own has Escape, rather than Wing's pause menu.
        return (view, options) => {
          const shown = method(view, options);
          return view?.modal === true ? noteModal(shown) : shown;
        };
      }
    });

    runtime.game = wrapped;
    return wrapped;
  }

  // Apply the game's final transform and action of this tick before rendering.
  // Input sampling must still run first so replay and live input use the same tick.
  function stepModels(dt) {
    for (const [, holder] of standIns()) {
      if (!holder.model) {
        // A figure built in code moves by its own clips, where the game has it.
        if (holder.motion) stepMotion(holder, dt);
        continue;
      }
      holder.useOriginal?.(false);
      stepMotion(holder, dt);
      followStandIn(holder);
    }
  }

  // Use the last completed tick's visible workload. Enter and leave at
  // different thresholds so actors crossing the boundary do not thrash.
  let visibleRigs = 0,
    crowdActive = false,
    crowdBusy = false;
  const featuredActor = /hero|player|boss|protagonist|主角|玩家|首领|^main$/i;
  function backgroundLoop(h) {
    const id = h.container.__wingEntityId;
    return (
      !h.actionTimer &&
      !h.hurtTimer &&
      !tapCallbacks.has(h.container) &&
      !h.container.hitArea &&
      !featuredActor.test(h.role) &&
      !featuredActor.test(h.slotId) &&
      !featuredActor.test(id) &&
      !featuredActor.test(entities.get(id)?.role)
    );
  }

  function stepInstrumentation(dt) {
    noteFrame();
    if (Number.isFinite(dt) && dt > 0) feelSeconds += dt;
    if (!runtime.inFrame) {
      runtime.inFrame = true;
      queueMicrotask(() => {
        runtime.inFrame = false;
      });
    }
    runtime.frameCount++;
    runtime.fpsAccum += dt > 0 ? dt : 1 / 60;
    runtime.fpsFrames++;
    if (runtime.fpsAccum >= 0.5) {
      runtime.fps = Math.min(120, Math.round(runtime.fpsFrames / runtime.fpsAccum));
      runtime.fpsAccum = 0;
      runtime.fpsFrames = 0;
    }

    if (!runtime.replaying && runtime.inputInterceptor) {
      const sample = runtime.inputInterceptor.sampleLive();
      runtime.currentRunInputs.push(sample);
      if (runtime.currentRunInputs.length > RING_FRAMES) runtime.currentRunInputs.shift();
      runtime.ring.push({
        frame: runtime.frameCount,
        time: Number((runtime.rawGame?.time || 0).toFixed(2)),
        input: sample,
        state: { ...runtime.latestState }
      });
      if (runtime.ring.length > RING_FRAMES) runtime.ring.shift();
    }

    // Only Wing's asset dock requests less automatic readback and reporting.
    // Keep every game tick, replay sample and requested capture at full fidelity.
    const studioStride = runtime.browsingAssets && !runtime.replaying && !runtime.pausedByStudio ? 3 : 1;
    if (runtime.frameCount % (SNAPSHOT_STRIDE * studioStride) === 0 && runtime.rawGame?.canvas) {
      captureThumb(null);
    }

    // Step Organic Multi-State Character Rig & 4-State Sprite Sheet Animator (Zero Stiff Cardboard Cutouts!)
    if (runtime.mode === '2d' && slotHolders.size > 0) {
      const stepDt = dt > 0 ? dt : 1 / 60;
      const nowT = runtime.rawGame?.time || runtime.frameCount / 60;
      crowdActive = visibleRigs >= (crowdActive ? 9 : 12);
      crowdBusy = runtime.fps < (crowdBusy ? 54 : 48);
      const screen = crowdActive && !runtime.replaying && runtime.rawGame?.screen;
      const crowd = screen
        ? { width: screen.width, height: screen.height, actors: visibleRigs, busy: crowdBusy }
        : undefined;
      visibleRigs = 0;
      for (const h of eachSlotHolder()) {
        // A slot whose sprite a change of screen ended is not moved: its parts can no longer be changed.
        if (!h.container || h.container.removed || h.container.isDisposed) {
          retireActor(h);
          continue;
        }
        const dx = (Number(h.container.x) || 0) - h.prevX;
        const dy = (Number(h.container.y) || 0) - h.prevY;
        h.prevX = Number(h.container.x) || 0;
        h.prevY = Number(h.container.y) || 0;
        const spd = Math.hypot(dx, dy) / Math.max(0.008, stepDt);

        if (dx < -1.4) h.facing = -1;
        else if (dx > 1.4) h.facing = 1;
        h.actionTimer = Math.max(0, h.actionTimer - stepDt);
        h.hurtTimer = Math.max(0, h.hurtTimer - stepDt);

        const isMoving = spd > 24;

        // === SPINE 4.x REAL-TIME BONE TIMELINE INTERPOLATOR (60 FPS) ===
        if (h.spineRig && h.spineRig.spineDoc) {
          const rig = h.spineRig;
          rig.animTime += stepDt;
          const anims = rig.spineDoc.animations || {};
          const animKeys = Object.keys(anims);
          const matchClipKey = (list, names) => {
            for (const want of names) {
              const lower = want.toLowerCase();
              const exact = list.find(k => k.toLowerCase() === lower);
              if (exact) return exact;
            }
            for (const want of names) {
              const re = new RegExp('^' + want + '(?:$|[_\\-0-9A-Z])', 'i');
              const pref = list.find(k => re.test(k));
              if (pref) return pref;
            }
            return undefined;
          };
          rig.rootNode.scaleX = rig.rigScale * h.facing;
          if (rig.centeredX) rig.rootNode.x = rig.centeredX * h.facing;
          rig.rootNode.scaleY = rig.rigScale;
          rig.rootNode.alpha = h.hurtTimer > 0 ? (Math.floor(nowT * 28) % 2 === 0 ? 0.45 : 1) : 1;
          // Only an explicit action restarts a clip. Finish applying its last key
          // before letting locomotion take over, even across a dropped frame.
          if (rig.player) {
            const player = rig.player;
            const pick = names => matchClipKey(player.clips, names);
            const manual = Boolean(player.setLayers && h.animationState);
            const action = manual ? null : h.pendingClip;
            h.pendingClip = null;
            if (action) {
              const exact =
                player.clips.find(c => c === action) ??
                player.clips.find(c => c.toLowerCase() === action.toLowerCase());
              const kind = moveKind(action);
              const name =
                exact ??
                (kind === 'hit'
                  ? pick(['hit', 'hurt', 'damage'])
                  : kind === 'idle'
                    ? pick(['idle', 'stand'])
                    : pick(['attack', 'action', 'skill', 'slash']));
              if (name) {
                player.play(name, { loop: kind === 'idle', restart: true });
                rig.playing = kind !== 'idle';
              }
            }
            if (!manual && !rig.playing) {
              const steady =
                (isMoving ? pick(['move', 'run', 'walk']) : null) ??
                pick(['idle', 'stand', 'wait', 'rest']) ??
                player.clips[0];
              if (steady) player.play(steady, { loop: true });
            }
            const view =
              crowd && player.setLayers && !manual && !action && !rig.playing && backgroundLoop(h) ? crowd : undefined;
            const events = player.update(Number.isFinite(dt) && dt >= 0 ? dt : 0, view);
            if (player.visibleRig) visibleRigs++;
            if (player.complete) rig.playing = false;
            for (const event of events) {
              for (const listener of [...(animationListeners.get(h.container) ?? [])]) listener({ ...event });
            }
            continue;
          }
          const pickAnim = names => {
            const key = matchClipKey(animKeys, names);
            return key ? anims[key] : null;
          };
          const activeAnim =
            h.hurtTimer > 0
              ? pickAnim(['hit', 'hurt', 'damage']) || pickAnim(['idle'])
              : h.actionTimer > 0
                ? pickAnim(['attack', 'action', 'skill', 'slash']) || pickAnim(['move', 'run', 'idle'])
                : isMoving
                  ? pickAnim(['move', 'run', 'walk']) || pickAnim(['idle'])
                  : pickAnim(['idle', 'stand']) || Object.values(anims)[0];

          // Compute animation loop duration
          let duration = 0.8;
          if (activeAnim?.bones) {
            let maxT = 0;
            for (const bTrack of Object.values(activeAnim.bones)) {
              for (const kfList of Object.values(bTrack || {})) {
                if (Array.isArray(kfList) && kfList.length) {
                  const lastT = Number(kfList[kfList.length - 1].time) || 0;
                  if (lastT > maxT) maxT = lastT;
                }
              }
            }
            if (maxT > 0.05) duration = maxT;
          }
          const localT = rig.animTime % duration;

          const sampleKeyframes = (kfList, propName, defVal = 0) => {
            if (!Array.isArray(kfList) || !kfList.length) return defVal;
            if (kfList.length === 1 || localT <= (Number(kfList[0].time) || 0)) {
              return Number(kfList[0][propName] ?? kfList[0].angle ?? defVal);
            }
            for (let k = 0; k < kfList.length - 1; k++) {
              const k0 = kfList[k];
              const k1 = kfList[k + 1];
              const t0 = Number(k0.time) || 0;
              const t1 = Number(k1.time) || duration;
              if (localT >= t0 && localT <= t1) {
                const alpha = t1 > t0 ? (localT - t0) / (t1 - t0) : 0;
                const v0 = Number(k0[propName] ?? k0.angle ?? defVal);
                const v1 = Number(k1[propName] ?? k1.angle ?? defVal);
                return v0 + (v1 - v0) * alpha;
              }
            }
            const last = kfList[kfList.length - 1];
            return Number(last[propName] ?? last.angle ?? defVal);
          };

          for (const [bName, bNode] of rig.boneNodes.entries()) {
            const base = rig.baseTransforms.get(bName) || { x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1 };
            const track = activeAnim?.bones?.[bName];
            bNode.x = base.x + (track?.translate ? sampleKeyframes(track.translate, 'x', 0) : 0);
            bNode.y = base.y + (track?.translate ? sampleKeyframes(track.translate, 'y', 0) : 0);
            bNode.rotation = base.rotation + (track?.rotate ? sampleKeyframes(track.rotate, 'value', 0) : 0);
            bNode.scaleX = base.scaleX * (track?.scale ? sampleKeyframes(track.scale, 'x', 1) : 1);
            bNode.scaleY = base.scaleY * (track?.scale ? sampleKeyframes(track.scale, 'y', 1) : 1);
          }
          continue;
        }

        const hasSheet = h.animSprites.length > 0;
        let activeIdx = 0;
        if (hasSheet) {
          if (!h.fourState) {
            const elapsed = Number.isFinite(dt) && dt > 0 ? dt : 0;
            h.framePosition = (h.framePosition + elapsed * h.frameRate) % h.animSprites.length;
            activeIdx = Math.floor(h.framePosition);
          } else if (h.actionTimer > 0) activeIdx = 3;
          else if (isMoving) activeIdx = Math.floor(nowT * 9.5) % 2 === 0 ? 2 : 1;
          else activeIdx = Math.floor(nowT * 2.4) % 4 === 3 ? 1 : 0;
          h.animSprites.forEach((sp, idx) => {
            sp.visible = idx === activeIdx;
          });
        }

        const targets = hasSheet ? [h.animSprites[activeIdx]] : [h.imageSprite || h.fallbackSprite].filter(Boolean);
        for (const vis of targets) {
          if (!vis) continue;
          const breath = isMoving ? Math.sin(nowT * 15) * 0.065 : Math.sin(nowT * 3.8) * 0.042;
          const actionBoost = h.actionTimer > 0 ? 1.14 : 1.0;
          vis.scaleX = h.facing * (1 - breath * 0.75) * actionBoost;
          vis.scaleY = (1 + breath) * actionBoost;
          vis.rotation = isMoving ? Math.sin(nowT * 15) * 4.5 * h.facing : 0;
          vis.alpha = h.hurtTimer > 0 ? (Math.floor(nowT * 28) % 2 === 0 ? 0.38 : 1) : 1;
        }
      }
    }

    // Step active telegraph warnings (fair, readable enemy danger zones!)
    if (activeTelegraphs.length > 0) {
      const stepDt = dt > 0 ? dt : 1 / 60;
      for (let i = activeTelegraphs.length - 1; i >= 0; i--) {
        const tg = activeTelegraphs[i];
        tg.elapsed += stepDt;
        const p = Math.min(1, tg.elapsed / tg.duration);
        if (tg.inner) {
          tg.inner.scaleX = Math.max(0.12, 1 - p * 0.88);
          tg.inner.scaleY = Math.max(0.12, 1 - p * 0.88);
        }
        if (tg.outer) {
          tg.outer.alpha = 0.45 + 0.55 * Math.abs(Math.sin(p * Math.PI * 4));
        }
        if (tg.elapsed >= tg.duration) {
          if (tg.outer) {
            try {
              runtime.rawGame?.remove(tg.outer);
            } catch {}
          }
          if (tg.inner) {
            try {
              runtime.rawGame?.remove(tg.inner);
            } catch {}
          }
          activeTelegraphs.splice(i, 1);
          if (tg.onFire) {
            try {
              tg.onFire();
            } catch {}
          }
        }
      }
    }

    // Step Direct-Canvas Spawned Level Props (Bumpers, Coins, Shields, Hazards!)
    if (runtime.mode === '2d' && spawnedPropActors.length > 0) {
      const stepDt = dt > 0 ? dt : 1 / 60;
      heroShieldTimer = Math.max(0, heroShieldTimer - stepDt);
      let heroNode = null;
      for (const rec of entities.values()) {
        if (rec.node && !rec.node.removed && rec.role === 'hero') {
          heroNode = rec.node;
          break;
        }
      }
      if (!heroNode) {
        for (const rec of entities.values()) {
          if (rec.node && !rec.node.removed && rec.role === 'actor') {
            heroNode = rec.node;
            break;
          }
        }
      }

      for (const act of spawnedPropActors) {
        if (!act.sp || act.sp.removed) continue;
        if (act.cooldown > 0) {
          act.cooldown = Math.max(0, act.cooldown - stepDt);
          if (act.cooldown === 0) act.sp.alpha = 1;
        }
        if (act.spec.kind === 'coin' || act.spec.kind === 'shield') {
          act.sp.rotation = (Number(act.sp.rotation) || 0) + stepDt * 75;
        }
        if (heroNode && act.cooldown <= 0) {
          const dist = Math.hypot((Number(heroNode.x) || 0) - act.sp.x, (Number(heroNode.y) || 0) - act.sp.y);
          if (dist < 38) {
            if (act.spec.kind === 'bumper') {
              act.cooldown = 0.65;
              heroNode.y = Math.max(44, (Number(heroNode.y) || 0) - 68);
              wing.juice.squash(act.sp, 1.38, 0.65, 0.18);
              wing.juice.popup(act.sp.x, act.sp.y - 22, '🟢 弹射起飞!', { color: 0x6ee7b7, size: 16 });
              try {
                runtime.rawGame?.sfx?.play('jump');
              } catch {}
              wing.emitEvent('dash', '触发弹簧跳板');
            } else if (act.spec.kind === 'coin') {
              act.cooldown = 3.8;
              act.sp.alpha = 0.22;
              wing.save.add('coins', 10, 0);
              wing.juice.popup(act.sp.x, act.sp.y - 22, '+10 🪙 存入金库', { color: 0xfde047, size: 16 });
              try {
                runtime.rawGame?.sfx?.play('coin', { pitch: 1.15 });
              } catch {}
              wing.emitEvent('hit', '拾取关卡星币 +10');
            } else if (act.spec.kind === 'shield') {
              act.cooldown = 5.5;
              act.sp.alpha = 0.24;
              heroShieldTimer = 4.5;
              wing.juice.popup(act.sp.x, act.sp.y - 22, '🛡️ 4.5s 圣盾护体!', { color: 0x67e8f9, size: 16 });
              try {
                runtime.rawGame?.sfx?.play('powerup');
              } catch {}
              wing.emitEvent('bell', '激活护盾机关');
            } else if (act.spec.kind === 'hazard') {
              act.cooldown = 1.05;
              if (heroShieldTimer > 0) {
                wing.juice.popup(act.sp.x, act.sp.y - 22, '🛡️ 圣盾格挡尖刺!', { color: 0x67e8f9, size: 15 });
              } else {
                try {
                  runtime.rawGame?.shake?.(6, 0.18);
                  runtime.rawGame?.sfx?.play('hit');
                } catch {}
                wing.juice.popup(act.sp.x, act.sp.y - 22, '⚠️ 触碰尖刺!', { color: 0xfb7185, size: 16 });
                wing.emitEvent('miss', '触碰激光尖刺');
              }
            }
          }
        }
      }
    }

    // Step Interactive Commercial UI Widgets (Scale9 Buttons, Currency Bars, Popup Modals!)
    if ((runtime.mode === '2d' || runtime.rawGame?.ui) && spawnedUiWidgets.length > 0) {
      const curCoins = wing.save.get('coins', 100);
      const ptr = runtime.rawGame?.pointer;
      const tapped = widgetTap;
      widgetTap = null;
      const justClicked = Boolean((tapped || ptr?.pressed) && !runtime.pausedByStudio && !runtime.modalPaused);
      let openModal;
      for (const uw of spawnedUiWidgets) {
        if (!uw.container || uw.container.removed) continue;
        if (uw.spec.dataKey) refreshWidgetValue(uw);
        if (uw.spec.kind === 'popup-panel' && uw.container.visible !== false) openModal = uw;
      }
      if (justClicked && openModal && (tapped ? tapped.outside : !hitTestUiWidget(openModal, ptr.x, ptr.y))) {
        // Clicking outside the modal card on its dim backdrop dismisses the modal without clicking the game beneath.
        openModal.container.visible = false;
        retroDisplay.modal(openModal.container, openModal.spec, false);
      } else {
        // Last drawn wins, like the editor's layer stack.
        for (let i = spawnedUiWidgets.length - 1; i >= 0; i--) {
          const uw = spawnedUiWidgets[i];
          if (!uw.container || uw.container.removed) continue;
          if (uw.spec.kind === 'currency-bar' && !uw.spec.dataSource && uw.labelNode && curCoins !== uw.lastCoins) {
            uw.lastCoins = curCoins;
            uw.labelNode.text = `${uw.spec.text || '星币'}: ${curCoins}`;
          }
          if (openModal && uw !== openModal) continue;
          if (
            justClicked &&
            uw.container.visible !== false &&
            (tapped ? tapped.entry === uw : hitTestUiWidget(uw, ptr.x, ptr.y))
          ) {
            // Only the list's own release can select a row. A drag, an empty row area and a bare
            // scroll window consume the press without activating a button underneath.
            if (uw.scroll && tapped?.index === undefined) break;
            // The built-in squash returns to unit scale. Never overwrite a custom layout transform.
            if (!uw.scroll && runtime.mode === '2d' && (uw.spec.scale ?? 1) === 1 && !runtime.rawGame.reducedMotion)
              wing.juice.squash(uw.container, 1.12, 0.88, 0.16);
            try {
              runtime.rawGame?.sfx?.play('pop');
            } catch {}
            if (uw.badgeNode) uw.badgeNode.visible = false;

            const act = uw.spec.action || 'none';
            if (act === 'open-popup') {
              const modalEntry = spawnedUiWidgets.find(
                m => m.spec.kind === 'popup-panel' && (!uw.spec.popupId || m.spec.id === uw.spec.popupId)
              );
              if (modalEntry?.container) {
                modalEntry.container.visible = !modalEntry.container.visible;
                retroDisplay.modal(modalEntry.container, modalEntry.spec, modalEntry.container.visible);
              }
            } else if (act === 'goto-scene' && sceneDefs.has(uw.spec.sceneTarget)) {
              void wing.scenes.goto(uw.spec.sceneTarget).catch(error => {
                gameStopped(api, error);
                postToWorkbench('runtime-error', { message: String(error?.message || error) });
              });
            } else if (act === 'emit-event' && uw.spec.eventName) {
              const detail = {
                widgetId: uw.spec.id,
                sceneId: activeSceneId,
                ...(uw.list && { item: tapped.item, index: tapped.index })
              };
              wing.emitEvent('ui', uw.spec.eventName, detail);
              for (const listener of [...(uiListeners.get(uw.spec.eventName) || [])]) listener(detail);
            } else if (act === 'close-popup') {
              uw.container.visible = false;
              if (uw.spec.kind === 'popup-panel') retroDisplay.modal(uw.container, uw.spec, false);
            } else if (act === 'claim-popup') {
              wing.save.add('coins', 88, 100);
              try {
                runtime.rawGame?.particles?.burst(uw.container.x, uw.container.y, { count: 22, color: 0x65dcd1 });
              } catch {}
              wing.juice.popup(uw.container.x, uw.container.y - 40, '🎉 领取成功 +88 🪙!', {
                color: 0x65dcd1,
                size: 18
              });
              uw.container.visible = false;
              if (uw.spec.kind === 'popup-panel') retroDisplay.modal(uw.container, uw.spec, false);
            } else if (act === 'rewarded-ad') {
              wing.commercial.rewardedAd({
                placement: uw.spec.text || 'UI按钮激励奖励',
                rewardText: '领取 +150 星币',
                onReward: () => {
                  wing.save.add('coins', 150, 100);
                  wing.juice.popup(uw.container.x, uw.container.y + 28, '+150 🪙 激励到账!', {
                    color: 0xfde047,
                    size: 17
                  });
                }
              });
            } else if (act === 'buff-burst') {
              heroShieldTimer = 5.0;
              wing.juice.banner('⚡ 战术增益激活!', '5秒无敌圣盾已开启', '#65DCD1', 1.4);
            }
            break;
          }
        }
      }
    }

    if (runtime.frameCount % (12 * studioStride) === 0) {
      const holderCount = countSlotHolders();
      const drawCalls = Math.max(2, Math.ceil(entities.size * 0.62) + holderCount);
      const vramMb = Number((6.4 + svgRasterCache.size * 0.28 + holderCount * 0.35 + entities.size * 0.04).toFixed(1));
      // Read at the existing studio cadence. Do not export renderer objects or start another frame timer.
      const app =
        runtime.mode === '3d' && typeof window !== 'undefined' && window.parent !== window && runtime.rawGame?.app;
      postToWorkbench('telemetry', {
        ...(app ? { worldQuality: { tier: app.quality, scale: app.resolutionScale, stats: app.qualityStats } } : {}),
        frame: runtime.frameCount,
        fps: runtime.lowEndSim ? Math.min(30, runtime.fps) : runtime.fps,
        time: Number((runtime.rawGame?.time || 0).toFixed(2)),
        paused: runtime.pausedByStudio || !!runtime.rawGame?.paused,
        replaying: runtime.replaying,
        entityCount: entities.size,
        drawCalls,
        vramMb,
        lowEndSim: runtime.lowEndSim,
        scenes: wing.scenes.list(),
        currentScene: activeSceneId,
        saveData: wing.save.all(),
        hasLayoutEdits: Object.keys(layout.overrides).length > 0 || layout.props.length > 0,
        state: runtime.latestState,
        snapshotsCount: runtime.snapshots.length,
        latestEvent: runtime.latestEvent || runtime.events[runtime.events.length - 1] || null,
        events: runtime.events
      });
    }
  }

  // Expose live controller API to stage.html & Playwright/Headless harness
  const api = {
    shell,
    kit,
    live,
    /** The font of the game and of Wing's own screens: the one given, when it is a family list, or the tokens' own. */
    fontFamily(given) {
      const family = fontFamilyOf(given);
      if (family) {
        uiTokens.fontFamily = family;
        applyFontFamily();
      }
      return uiTokens.fontFamily;
    },
    /** Whether the game reports to its maker, where, and how many batches it has sent. */
    getLiveReport: () => ({ on: live.on, url: live.url, batches: live.sent.length }),
    getShellReport: () => shell.report(),
    /** What the screen offers now: its controls with the roles `wing.ui` gave them, and the words it shows. */
    getUiReport: () => uiReport(),
    /**
     * What assistive technology reaches of the screen now: the nodes of its semantic tree, by role, and the controls
     * without a name. Null without a tree.
     */
    getSemanticsReport() {
      const nodes = runtime.semantics?.snapshot?.nodes;
      if (!Array.isArray(nodes)) return null;
      const roles = {};
      for (const node of nodes) roles[node.role] = (roles[node.role] || 0) + 1;
      const controls = nodes.filter(node => node.actions?.includes('activate'));
      return {
        nodes: nodes.length,
        roles,
        controls: controls.length,
        unnamed: controls.filter(node => !String(node.name || '').trim()).length,
        projected: Boolean(runtime.semanticsProjection)
      };
    },
    /** What the game did to answer its player since the page opened, and over how many seconds of its own time. */
    getFeelReport: () => ({ seconds: feelSeconds || Number(runtime.rawGame?.time) || 0, ...feel }),
    /**
     * The names the game used since the page opened, however its code wrote them (`usedNames`): the moments it noted
     * with how many times each, the sounds it played, the lines it said, and the screens it registers, with those
     * registered as its front.
     */
    getUsedNames: () => ({
      moments: Object.fromEntries(usedNames.moments),
      sounds: [...usedNames.sounds],
      voices: [...usedNames.voices],
      scenes: Array.from(sceneDefs.keys(), String),
      fronts: Array.from(sceneDefs.values())
        .filter(scene => scene.front)
        .map(scene => String(scene.id))
    }),
    /** The screens the game registers, with whether each may be paused and is the front, for a playtest's journey. */
    sceneMeta: () =>
      Array.from(sceneDefs.values()).map(scene => ({
        id: scene.id,
        pause: scene.pause !== false,
        front: Boolean(scene.front)
      })),
    runtime,
    wing,
    cleanupJuiceOverlays,
    spawnSavedLevelProps,
    placeUiWidgets,
    beginRound,
    finishRound,
    frameEnded,
    instrumentGame,
    settleMusic,
    stepInstrumentation,
    advanceReplay: replay.advance,
    stepModels,
    getEntityScreenBoxes,
    stageOnPage,
    /**
     * The object that a click in the page means: the smallest of those under it, eight pixels around each included,
     * and of two as large, as a box and the one thing in it are, the upper one. A widget of Wing's own hides what is
     * under it. While something takes the touches of the whole stage, as the shade of an open panel does, what lies
     * over that comes first.
     */
    pickEntity(clientX, clientY) {
      const stage = stageOnPage();
      if (!stage) return null;
      const x = clientX - stage.rect.left;
      const y = clientY - stage.rect.top;
      const near = (b, by) =>
        x >= b.left - by && x <= b.left + b.width + by && y >= b.top - by && y <= b.top + b.height + by;
      const hits = getEntityScreenBoxes().filter(b => b.role !== 'backdrop' && near(b, 8));
      const hides = b => b.isUiWidget && near(b, 0);
      const order = b => drawOrder(entities.get(b.id).node);
      const size = b => Math.round(b.width * b.height);
      const shade = drawOrder(stageCover());
      const over = hits.filter(b => compareOrder(order(b), shade) >= 0);
      const [first = null] = (over.length ? over : hits).sort(
        (a, b) => hides(b) - hides(a) || size(a) - size(b) || compareOrder(order(b), order(a))
      );
      return first;
    },
    getButtonTargets,
    getTextOverlaps,
    getShownWords,
    getSlotArt,
    getStandIns,
    getSlotModels,
    // Inspect a shared slot once. A holder still loading or left on its code model cannot certify a replacement.
    getModelStatus() {
      const ready = new Set();
      const pending = new Set();
      for (const [id, holders] of modelHolders) {
        const source = slotSource(id, true);
        if (!source || !isModelUrl(slots[source])) continue;
        for (const { placeholder, model } of holders) {
          if (!placeholder || placeholder.removed || placeholder.isDisposed) continue;
          if (!model || model.removed || model.isDisposed) pending.add(source);
          else if (model.visible !== false && model.node?.visible !== false) ready.add(source);
        }
      }
      return { ready: [...ready].filter(id => !pending.has(id)), pending: [...pending] };
    },
    /** Values of the shader an object wears, while a slider moves: nothing is kept. */
    tuneEntityShader(id, values) {
      const node = entities.get(id)?.node;
      if (!node) return;
      for (const [name, value] of Object.entries(values))
        try {
          setShaderValue(node, wornShaders.get(node)?.owner, name, value);
        } catch {}
    },
    /**
     * Puts a shader on an object, or with null takes it off, and gives the layout that keeps it. An object without a
     * name is known by its number, which counts the objects made: `lasts` is false, and what it looked like when it was
     * made is kept too, so that no other object with this number ever wears the shader. `seen` is false for an object
     * that is hidden at the moment, which looks no different until it appears. `place` is what `shaderPlace` said of
     * the object on a stage before this one: another object that is there now is left as it is.
     */
    async setEntityShader(id, key, values = undefined, textures = undefined, place = undefined) {
      const rec = entities.get(id);
      if (!rec?.node) throw Error('The object is not on this screen: ' + id);
      const { at, looks } = shaderPlace(id);
      if (place && (place.at !== at || place.looks !== looks)) throw Error('Another object is there now: ' + id);
      await wearShader(rec.node, { shader: key, shaderValues: values, shaderTextures: textures }, true);
      const numbered = /^ent_\d+$/.test(at);
      setLayoutOverride(at, {
        ...(rec.layoutId ? { signature: rec.signature } : {}),
        shaderFor: numbered && key !== null ? rec.looks : undefined,
        shader: key ?? undefined,
        shaderValues: key === null ? undefined : values,
        shaderTextures: key === null ? undefined : textures
      });
      return { layout: JSON.parse(JSON.stringify(layout)), lasts: !numbered, seen: shownOnStage(rec.node) };
    },
    patchTuning(patch) {
      if (!patch || typeof patch !== 'object') return;
      for (const [k, v] of Object.entries(patch)) {
        tuning[k] = v;
        const set = tuneListeners.get(k);
        if (set)
          set.forEach(fn => {
            try {
              fn(v);
            } catch {}
          });
      }
      postToWorkbench('tuning-applied', { tuning: { ...tuning } });
    },
    patchTables(nextTables) {
      if (!nextTables || typeof nextTables !== 'object' || Array.isArray(nextTables)) return;
      const entries = Object.entries(JSON.parse(JSON.stringify(nextTables)));
      if (entries.some(([, sheet]) => !Array.isArray(tableRows(sheet)))) return;
      // Every listener can consult any other sheet from the same edit, including the language index.
      for (const [id, sheet] of entries) {
        const rows = updateTableValue(tableRows(tables[id]), tableRows(sheet));
        tables[id] = Array.isArray(sheet) ? rows : { ...sheet, rows };
        if (id === 'strings') shell.invalidateStrings();
      }
      for (const [id] of entries) {
        for (const notify of [...(tableListeners.get(id) || [])]) {
          try {
            notify(tableRows(tables[id]));
          } catch (error) {
            runtime.errors.push(String(error?.message || error));
          }
        }
      }
      postToWorkbench('tables-applied', { tables: JSON.parse(JSON.stringify(tables)) });
    },
    shaderPlace,
    async switchScene(sceneId) {
      await wing.scenes.goto(sceneId);
    },
    async grantTestSave(patch = { coins: 1000 }) {
      for (const [k, v] of Object.entries(patch)) {
        wing.save.add(k, Number(v) || 0, 0);
      }
      if (runtime.rawGame && activeSceneId === 'camp') {
        await restartGame();
      }
    },
    async resetSave() {
      wing.save.reset();
      try {
        if (typeof localStorage !== 'undefined' && projectId) {
          const prefix = `wing-progress:${projectId}`;
          const toRemove = [];
          for (let i = 0; i < localStorage.length; i++) {
            const k = localStorage.key(i);
            if (k && (k === prefix || k.startsWith(prefix + ':'))) toRemove.push(k);
          }
          for (const k of toRemove) localStorage.removeItem(k);
        }
      } catch {}
      if (typeof location !== 'undefined' && typeof location.reload === 'function' && !AUTOPLAY) {
        location.reload();
        return;
      }
      if (runtime.rawGame) await restartGame();
    },
    setLowEndSim(enabled) {
      runtime.lowEndSim = Boolean(enabled);
      postToWorkbench('lowend-changed', { lowEndSim: runtime.lowEndSim });
    },
    /**
     * Puts the point that an object's `x` and `y` place at a place on the stage: on the grid of 4 of the game's units,
     * or of 1 without `snap`. Its middle stays on the canvas.
     */
    moveEntity(entityId, stageX, stageY, snap = true) {
      const rec = entities.get(entityId);
      if (!rec?.node?.parent || runtime.mode !== '2d' || isScrolled(rec.node)) return null;
      const { box, origin } = placeOnStage(rec);
      const screen = shownRect();
      const step = snap ? 4 : 1;
      // `first` is the game's unit at the edge of the canvas, `half` how far the middle lies from the point.
      const within = (to, first, half, room) =>
        Math.max(12 - half, Math.min(room - 12 - half, Math.round((to + first) / step) * step - first));
      const at = rec.node.parent.globalToLocal(
        within(stageX, screen.x, box.left + box.width / 2 - origin.x, screen.width),
        within(stageY, screen.y, box.top + box.height / 2 - origin.y, screen.height)
      );
      const nx = Math.round(at.x * 100) / 100;
      const ny = Math.round(at.y * 100) / 100;
      putByHand(rec.node, { x: nx, y: ny });

      const uiEntry = layout.uiWidgets.find(w => w.id === entityId);
      const propEntry = layout.props.find(p => p.id === entityId);
      if (uiEntry) {
        uiEntry.anchor = 'free';
        uiEntry.x = nx;
        uiEntry.y = ny;
        if (rec.uiSpec) Object.assign(rec.uiSpec, { anchor: 'free', x: nx, y: ny });
      } else if (propEntry) {
        propEntry.x = nx;
        propEntry.y = ny;
      } else {
        setLayoutOverride(entityId, { x: nx, y: ny, room: roomBeside(rec.node) });
      }
      return { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    scaleEntity(entityId, scaleVal) {
      const rec = entities.get(entityId);
      if (!rec || !rec.node || runtime.mode !== '2d') return null;
      const clamped = Number(Math.max(0.45, Math.min(2.6, scaleVal)).toFixed(2));
      rec.node.scaleX = clamped;
      rec.node.scaleY = clamped;
      const uiEntry = layout.uiWidgets.find(w => w.id === entityId);
      const propEntry = layout.props.find(p => p.id === entityId);
      if (uiEntry) {
        uiEntry.scale = clamped;
        if (rec.uiSpec) rec.uiSpec.scale = clamped;
      } else if (propEntry) {
        propEntry.scaleX = clamped;
        propEntry.scaleY = clamped;
      } else {
        setLayoutOverride(entityId, { scaleX: clamped, scaleY: clamped });
      }
      return { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    addUiWidget(kind, extra = {}) {
      if (runtime.mode !== '2d' && !runtime.rawGame?.ui) return null;
      const spec = {
        id: `ui_${kind.replace(/[^a-z0-9]/gi, '_')}_${Date.now().toString(36)}`,
        kind,
        sceneId: activeSceneId || null,
        ...extra
      };
      layout.uiWidgets.push(spec);
      replaceUiWidgets();
      postToWorkbench('layout-changed', { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() });
      return { widget: spec, layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    updateUiWidget(widgetId, patch = {}) {
      const idx = layout.uiWidgets.findIndex(w => w.id === widgetId);
      if (idx === -1) return null;
      const updated = { ...layout.uiWidgets[idx], ...patch };
      layout.uiWidgets[idx] = updated;
      replaceUiWidgets();
      postToWorkbench('layout-changed', { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() });
      return { widget: updated, layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    /** Puts a prop in the game's world, which a camera may have moved, at a place on the stage, else in its middle. */
    addLevelProp(kind, stageX, stageY) {
      if (runtime.mode !== '2d') return null;
      const { width, height } = shownRect();
      const at = runtime.rawGame.world.globalToLocal(stageX ?? width / 2, stageY ?? height / 2);
      const spec = {
        id: `prop_${kind}_${Date.now().toString(36)}`,
        kind,
        x: Math.round(at.x / 8) * 8,
        y: Math.round(at.y / 8) * 8,
        sceneId: activeSceneId || null
      };
      layout.props.push(spec);
      spawnLevelPropOnStage(spec);
      postToWorkbench('layout-changed', { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() });
      return { prop: spec, layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    removeLevelProp(entityId) {
      const idx = layout.props.findIndex(p => p.id === entityId);
      if (idx >= 0) layout.props.splice(idx, 1);
      const uIdx = layout.uiWidgets.findIndex(w => w.id === entityId);
      if (uIdx >= 0) {
        const removed = new Set([entityId]);
        for (const id of removed) for (const spec of layout.uiWidgets) if (spec.parentId === id) removed.add(spec.id);
        layout.uiWidgets = layout.uiWidgets
          .filter(spec => !removed.has(spec.id))
          .map(spec =>
            spec.popupId && removed.has(spec.popupId) ? { ...spec, popupId: undefined, action: 'none' } : spec
          );
        for (const id of removed) delete layout.overrides[id];
        replaceUiWidgets();
      }
      delete layout.overrides[entityId];
      const rec = entities.get(entityId);
      if (rec?.node && rec.isSpawnedProp) {
        try {
          runtime.rawGame?.remove(rec.node);
        } catch {}
        entities.delete(entityId);
      }
      const actorIdx = spawnedPropActors.findIndex(a => a.spec.id === entityId);
      if (actorIdx >= 0) spawnedPropActors.splice(actorIdx, 1);
      postToWorkbench('layout-changed', { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() });
      return { layout: JSON.parse(JSON.stringify(layout)), boxes: getEntityScreenBoxes() };
    },
    async resetLayout() {
      layout.overrides = {};
      layout.props = [];
      layout.uiWidgets = [];
      postToWorkbench('layout-changed', { layout: { overrides: {}, props: [], uiWidgets: [] }, boxes: [] });
      if (runtime.rawGame) await restartGame();
    },
    getLayout() {
      return JSON.parse(JSON.stringify(layout));
    },
    setSlot(slotId, url, revision) {
      // A model, or a model slot emptied, goes the 3D way even before the game places a stand-in for it: it waits for
      // one, where a picture would load the stage again.
      const model = holdsModels(slotId) || isModelUrl(url) || (!url && isModelUrl(slots[slotId]));
      return model ? applySlot3D(slotId, url, revision) : applySlot2D(slotId, url);
    },
    // The hub covers the preview without changing edit mode, marks or the game's own pause.
    setHubVisible(visible) {
      if (visible === runtime.hubVisible) return;
      runtime.hubVisible = visible;
      if (runtime.retainPausedFrame && !runtime.previewPaused) runtime.rawGame?.invalidate?.();
      followPause();
    },
    setPaused(paused) {
      runtime.pausedByStudio = Boolean(paused);
      if (runtime.retainPausedFrame && !runtime.previewPaused) runtime.rawGame?.invalidate?.();
      replay.cancel();
      followPause();
      // Keep the presentation clock alive so dragging and editing can still redraw.
      if (runtime.rawGame?.paused && !runtime.pausedByStudio) {
        runtime.rawGame.resume();
      }
      postToWorkbench('pause-changed', {
        paused: runtime.pausedByStudio,
        boxes: getEntityScreenBoxes(),
        snapshots: runtime.snapshots
      });
    },
    getTimeline() {
      return {
        frame: runtime.frameCount,
        snapshots: runtime.snapshots,
        events: runtime.events,
        inputCount: runtime.currentRunInputs.length,
        boxes: getEntityScreenBoxes()
      };
    },
    drawStage,
    afterNextFrame,
    captureStage,
    /** Keeps a timeline picture of the next frame, and resolves to it with the inputs and state that led to it. */
    async captureNow(label = '手动快照') {
      const moment = {
        replay: replay.capture(5),
        recentInputs: runtime.currentRunInputs.slice(-300),
        state: { ...runtime.latestState },
        boxes: getEntityScreenBoxes()
      };
      return { ...moment, snapshot: await captureThumb(label) };
    },
    async replayRecentInputs(seconds = 5, clip) {
      return replay.start(seconds, clip);
    },
    async runAutomatedAudit(stepCallback, { notify = true } = {}) {
      // Runs a deterministic 4-persona rapid probe over ~150 frames
      if (!runtime.rawGame || !stepCallback || runtime.replaying) return null;
      const wasStudioPaused = runtime.pausedByStudio;
      const savedScene = activeSceneId;
      const savedInputs = [...runtime.currentRunInputs];
      let targetPlayScene = null;
      const preferredPlayScenes = [
        'battle',
        'arena',
        'field',
        'play',
        'run',
        'stage',
        'voyage',
        'game',
        'market',
        'combat'
      ];
      for (const candidate of preferredPlayScenes) {
        if (sceneDefs.has(candidate)) {
          targetPlayScene = candidate;
          break;
        }
      }
      const personas = [
        {
          id: 'novice',
          name: '新手直觉探针',
          makeInput: f => ({
            held: f % 50 < 12 ? (f % 100 < 50 ? ['left'] : ['right']) : [],
            pressed: f % 45 === 10 ? (f % 90 < 45 ? ['left', 'space'] : ['right', 'space']) : [],
            released: [],
            ax: f % 50 < 12 ? (f % 100 < 50 ? -1 : 1) : 0,
            ay: 0,
            px: runtime.designWidth * (f % 2 === 0 ? 0.3 : 0.7),
            py: runtime.designHeight * 0.55,
            pDown: f % 45 === 10,
            pPressed: f % 45 === 10,
            pReleased: f % 45 === 14
          })
        },
        {
          id: 'rusher',
          name: '高频连按压力探针',
          makeInput: f => ({
            held: f % 6 < 3 ? ['right', 'up'] : ['left', 'space'],
            pressed: f % 8 === 0 ? ['left', 'right', 'space'] : [],
            released: [],
            ax: f % 6 < 3 ? 1 : -1,
            ay: f % 10 < 5 ? -1 : 0.5,
            px: (f * 37) % runtime.designWidth,
            py: (f * 23) % runtime.designHeight,
            pDown: f % 8 < 4,
            pPressed: f % 8 === 0,
            pReleased: f % 8 === 4
          })
        },
        {
          id: 'skilled',
          name: '老手走位反制探针',
          makeInput: f => ({
            held: f % 36 < 18 ? ['right', 'up'] : ['left', 'down'],
            pressed: f % 22 === 6 ? ['space'] : [],
            released: [],
            ax: Math.sin(f * 0.14),
            ay: Math.cos(f * 0.11),
            px: runtime.designWidth * (0.5 + 0.35 * Math.sin(f * 0.12)),
            py: runtime.designHeight * (0.52 + 0.28 * Math.cos(f * 0.09)),
            pDown: true,
            pPressed: f % 20 === 4,
            pReleased: f % 20 === 18
          })
        },
        {
          id: 'idle',
          name: '挂机零输入探针',
          makeInput: () => ({
            held: [],
            pressed: [],
            released: [],
            ax: 0,
            ay: 0,
            px: runtime.designWidth / 2,
            py: runtime.designHeight / 2,
            pDown: false,
            pPressed: false,
            pReleased: false
          })
        }
      ];

      const results = [];
      runtime.replaying = true;
      runtime.pausedByStudio = false;
      followPause();
      try {
        for (const p of personas) {
          if (targetPlayScene) activeSceneId = targetPlayScene;
          try {
            await restartGame();
          } catch {
            targetPlayScene = null;
            activeSceneId = savedScene;
            await restartGame();
          }
          runtime.events = [];
          const initialSnap = JSON.stringify(runtime.latestState);
          let stateChanges = 0;
          let firstChangeFrame = null;
          let lastJson = initialSnap;
          for (let f = 0; f < 150; f++) {
            runtime.inputInterceptor.injectSynthetic(p.makeInput(f));
            try {
              stepCallback(1 / 60);
            } catch {
              if (targetPlayScene) {
                targetPlayScene = null;
                activeSceneId = savedScene;
                await restartGame();
              }
              break;
            }
            const cur = JSON.stringify(runtime.latestState);
            if (cur !== lastJson) {
              stateChanges++;
              if (firstChangeFrame === null) firstChangeFrame = f;
              lastJson = cur;
            }
          }
          results.push({
            id: p.id,
            name: p.name,
            stateChanges,
            firstFeedbackSeconds: firstChangeFrame !== null ? Number((firstChangeFrame / 60).toFixed(2)) : null,
            endState: { ...runtime.latestState },
            eventsTriggered: runtime.events.length
          });
        }
      } finally {
        runtime.replaying = false;
        activeSceneId = savedScene;
        runtime.inputInterceptor.clearSynthetic();
        runtime.currentRunInputs = savedInputs;
        await restartGame();
        runtime.pausedByStudio = wasStudioPaused;
        followPause();
      }

      const skilledRun = results.find(r => r.id === 'skilled');
      const idleRun = results.find(r => r.id === 'idle');
      const skilledScore = Number(
        skilledRun?.endState?.score ?? skilledRun?.endState?.collected ?? skilledRun?.eventsTriggered ?? 0
      );
      const idleScore = Number(idleRun?.endState?.score ?? idleRun?.endState?.collected ?? 0);

      const report = {
        ok: runtime.errors.length === 0,
        fps: runtime.fps,
        entityCount: entities.size,
        agencyDelta: Math.max(0, skilledScore - idleScore),
        errors: [...runtime.errors],
        warnings: [...runtime.warnings],
        personas: results,
        capturedAt: new Date().toISOString()
      };
      if (notify) postToWorkbench('audit-completed', { report });
      return report;
    }
  };

  if (retro) api.applyRetroLayout = applyRetroLayout;
  if (typeof window !== 'undefined') {
    window.__wingController = api;
  }
  return api;
}

/**
 * The `afterFrame` of `play`, which the engine calls at the end of every frame, the game's update or not: Wing's end of
 * the frame (`ctrl.frameEnded`), then the game's own `afterFrame` where it gives one.
 */
function frameEnd(ctrl, given) {
  return () => {
    ctrl.frameEnded();
    if (typeof given === 'function') given();
  };
}

async function fetchInitialProjectBoot() {
  if (typeof window === 'undefined') return { tuning: {}, slots: {}, tables: {}, layout: {} };
  if (window.__WING_INLINE_BOOT__) return window.__WING_INLINE_BOOT__;
  const params = new URLSearchParams(window.location.search);
  const projectId = params.get('project');
  if (!projectId) return { tuning: {}, slots: {}, tables: {}, layout: {} };
  const revision = params.get('rev');
  const query = revision ? `?rev=${encodeURIComponent(revision)}` : params.has('wingStage') ? '?sync=1' : '';
  const res = await fetch(`/games-live/${encodeURIComponent(projectId)}/boot.json${query}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`无法读取 boot.json (HTTP ${res.status})，请检查 tables.json 和项目配置。`);
  return res.json();
}

/** The codes of a frame the engine left out, for holding more than a frame may. */
const LEFT_OUT = new Set(['FRAME_IMAGE_BUDGET', 'FRAME_EFFECT_BUDGET', 'FRAME_BUDGET_EXCEEDED']);
/**
 * What a game does with a warning of the engine. A frame that was left out is an error to Wing as well: the game goes on
 * behind the last picture drawn, and the stage and a playtest look among the errors for why nothing moves.
 */
function warningOf(ctrl, options) {
  return warning => {
    ctrl.runtime.warnings.push(String(warning?.message || warning));
    if (LEFT_OUT.has(warning?.code)) ctrl.runtime.errors.push(String(warning.cause?.message || warning.message));
    if (options.onWarning) options.onWarning(warning);
  };
}

export async function wingPlay(options) {
  const boot = await fetchInitialProjectBoot();
  const egret2d =
    typeof globalThis !== 'undefined' && globalThis.__WING_STANDALONE_EGRET__ && globalThis.Egret?.play
      ? { play: globalThis.Egret.play }
      : await import('/vendor/egret/egret2d.mjs');
  const ctrl = createWingController(
    '2d',
    boot,
    typeof globalThis !== 'undefined' && globalThis.__WING_STANDALONE_EGRET__ && globalThis.Egret?.play
      ? globalThis.Egret
      : egret2d
  );
  // Wing's own options, which the engine does not take.
  const { pauseButton, wholeWindow, ...playOptions } = options;
  // Some games take a copy of every submitted frame in their timing callback.
  const defaultDrawing =
    playOptions.renderMode === undefined &&
    !playOptions.beforeRender &&
    !playOptions.afterFrame &&
    !playOptions.onFrameTiming;
  ctrl.runtime.canYieldPreview = defaultDrawing;
  // Pausing simulation alone still submits the entire scene on every refresh. On a software
  // renderer this can starve even file copies. Only opt in the main and layout editors.
  if (defaultDrawing && typeof window !== 'undefined' && window.parent !== window && window.location) {
    const params = new URLSearchParams(window.location.search);
    const main = params.has('wingStage') && !params.has('rev') && !params.has('draft');
    if (main || (ctrl.applyRetroLayout && params.get('resume') !== '1')) {
      ctrl.runtime.retainPausedFrame = true;
      playOptions.renderMode = 'on-demand';
    }
  }
  // Every game's views and named taps are a tree for assistive technology and UI testers, unless it brings its own.
  if (playOptions.semantics === undefined) {
    const tree = wingSemanticsTree(ctrl.kit);
    if (tree) playOptions.semantics = tree;
  }
  // The game's words are in Wing's font unless it names its own, which Wing's own screens then take as well.
  playOptions.fontFamily = ctrl.fontFamily(options.fontFamily);
  // The engine wants both named.
  playOptions.width ??= 960;
  playOptions.height ??= 540;
  ctrl.runtime.designWidth = playOptions.width;
  ctrl.runtime.designHeight = playOptions.height;
  // The end of every frame, Wing's before the game's own.
  playOptions.afterFrame = frameEnd(ctrl, options.afterFrame);

  let wrappedGame = null;
  const userSetup = options.setup;
  const userUpdate = options.update;

  const stepOne = dt => {
    if (!wrappedGame) return;
    ctrl.stepInstrumentation(dt);
    if (userUpdate) userUpdate(dt, wrappedGame, ctrl.wing);
  };

  let lowEndOdd = false;
  const weappCanvas =
    typeof globalThis !== 'undefined'
      ? (globalThis.__WING_WEAPP_PLAY_CANVAS__ ?? globalThis.__WING_WEAPP_MAIN_CANVAS__)
      : undefined;
  const weappInsets = typeof globalThis !== 'undefined' ? globalThis.__WING_SAFE_INSETS__ : undefined;
  // A mini-game that asks for the whole window makes its canvas in an element of that size and fits it there, as in a
  // page. Without that it is given the canvas which the package fits below the platform's button.
  const fillWindow =
    wholeWindow && !options.canvas && !options.parent && typeof globalThis !== 'undefined'
      ? globalThis.__WING_WEAPP_WHOLE_WINDOW__
      : undefined;
  // As many pixels as the screen shows is what such a window chooses by itself.
  const pixelRatio = options.pixelRatio === 'screen' ? undefined : options.pixelRatio;
  const weappWindow =
    fillWindow &&
    (await fillWindow({
      design: { width: options.width, height: options.height },
      portrait: options.portrait,
      fit: options.fit,
      wholeScale: options.wholeScale,
      pixelRatio
    }));
  ctrl.runtime.wholeWindow = Boolean(weappWindow);
  const rawGame = await egret2d.play({
    ...playOptions,
    ...(weappWindow
      ? {
          parent: weappWindow.parent,
          insets: options.insets ?? weappWindow.insets,
          pixelRatio: pixelRatio ?? weappWindow.pixelRatio
        }
      : {
          ...(weappCanvas && !options.canvas ? { canvas: weappCanvas } : {}),
          ...(weappInsets && !options.insets ? { insets: weappInsets } : {})
        }),
    seed: options.seed ?? boot.seed ?? 'egret-wing-7',
    onError(err) {
      const msg = err?.message || String(err);
      ctrl.runtime.errors.push(msg);
      gameStopped(ctrl, err);
      if (typeof window !== 'undefined' && window.parent !== window) {
        window.parent.postMessage({ source: 'egret-wing-stage', type: 'runtime-error', message: msg }, '*');
      }
      if (options.onError) options.onError(err);
    },
    onWarning: warningOf(ctrl, options),
    async setup(g) {
      ctrl.beginRound(g);
      ctrl.cleanupJuiceOverlays();
      ctrl.runtime.events = [];
      ctrl.runtime.latestEvent = null;
      wrappedGame = ctrl.instrumentGame(g);
      ctrl.runtime.wrappedGame = wrappedGame;
      try {
        if (userSetup) await userSetup(wrappedGame, ctrl.wing);
      } finally {
        ctrl.settleMusic();
      }
      ctrl.spawnSavedLevelProps();
      ctrl.shell.afterSetup(g, { pauseButton });
      ctrl.finishRound();
    },
    update(dt) {
      ctrl.runtime.updated = true;
      if (ctrl.advanceReplay(dt)) return;
      if ((ctrl.runtime.previewPaused || ctrl.runtime.modalPaused) && !ctrl.runtime.replaying) return;
      if (ctrl.runtime.shellPaused && !ctrl.runtime.replaying) return;
      ctrl.shell.watch(ctrl.runtime.rawGame);
      if (ctrl.runtime.lowEndSim && !ctrl.runtime.replaying) {
        lowEndOdd = !lowEndOdd;
        if (lowEndOdd) return;
        stepOne(Math.min(0.066, dt * 2));
        return;
      }
      stepOne(dt);
    }
  });

  rawGame.browser?.onScreenChange?.(ctrl.placeUiWidgets);
  ctrl.runtime.stepOne = stepOne;
  ctrl.runtime.semantics = playOptions.semantics ?? null;
  ctrl.runtime.semanticsProjection = projectSemantics(
    ctrl.kit,
    rawGame,
    playOptions.semantics,
    boot.title,
    ctrl.runtime
  );
  if (typeof window !== 'undefined' && window.parent !== window) {
    window.parent.postMessage(
      {
        source: 'egret-wing-stage',
        type: 'ready',
        stage: new URLSearchParams(window.location?.search).get('wingStage'),
        slotBoot: boot.slots,
        slotVersions: boot.slotVersions,
        mode: '2d',
        width: ctrl.runtime.designWidth,
        height: ctrl.runtime.designHeight,
        scenes: ctrl.wing.scenes.list(),
        currentScene: ctrl.wing.scenes.current
      },
      '*'
    );
  }
  return rawGame;
}

export async function wingPlay3d(options) {
  const boot = await fetchInitialProjectBoot();
  const egret3d =
    typeof window !== 'undefined' && window.__WING_STANDALONE_EGRET__ && window.Egret?.play3d
      ? {
          play3d: window.Egret.play3d,
          projectToViewport3D: window.Egret.projectToViewport3D,
          loadGltfFromUrl3D: window.Egret.loadGltfFromUrl3D,
          AnimationMixer3D: window.Egret.AnimationMixer3D,
          Skeleton3D: window.Egret.Skeleton3D
        }
      : await import('/vendor/egret/egret3d.mjs');
  const ctrl = createWingController(
    '3d',
    boot,
    typeof window !== 'undefined' && window.__WING_STANDALONE_EGRET__ && window.Egret?.play3d ? window.Egret : egret3d
  );
  // Wing's own options, which the engine does not take. Only a 2D game fills the whole window of a mini-game.
  const { pauseButton, ...playOptions } = options;
  delete playOptions.wholeWindow;
  ctrl.runtime.canRetainWorld =
    !options.beforeRender && !options.afterFrame && !options.onFrameTiming && options.renderMode === undefined;
  // Every game's views and named taps are a tree for assistive technology and UI testers, unless it brings its own.
  if (playOptions.semantics === undefined) {
    const tree = wingSemanticsTree(ctrl.kit);
    if (tree) playOptions.semantics = tree;
  }
  // The game's words are in Wing's font unless it names its own, which Wing's own screens then take as well.
  playOptions.fontFamily = ctrl.fontFamily(options.fontFamily);
  // The engine wants both named.
  playOptions.width ??= 960;
  playOptions.height ??= 540;
  ctrl.runtime.designWidth = playOptions.width;
  ctrl.runtime.designHeight = playOptions.height;
  // The end of every frame, Wing's before the game's own.
  playOptions.afterFrame = frameEnd(ctrl, options.afterFrame);
  ctrl.runtime.project3D = egret3d.projectToViewport3D;
  ctrl.runtime.loadGltf = egret3d.loadGltfFromUrl3D || null;
  ctrl.runtime.AnimationMixer3D = egret3d.AnimationMixer3D || null;
  ctrl.runtime.Skeleton3D = egret3d.Skeleton3D || null;

  let wrappedGame = null;
  const userSetup = options.setup;
  const userUpdate = options.update;

  const stepOne = dt => {
    if (!wrappedGame) return;
    ctrl.stepInstrumentation(dt);
    if (userUpdate) userUpdate(dt, wrappedGame, ctrl.wing);
    ctrl.stepModels(dt);
  };

  const rawGame = await egret3d.play3d({
    ...playOptions,
    seed: options.seed ?? boot.seed ?? 'egret-wing-7-3d',
    onWarning: warningOf(ctrl, options),
    onError(err) {
      const msg = err?.message || String(err);
      ctrl.runtime.errors.push(msg);
      gameStopped(ctrl, err);
      if (typeof window !== 'undefined' && window.parent !== window) {
        window.parent.postMessage({ source: 'egret-wing-stage', type: 'runtime-error', message: msg }, '*');
      }
      if (options.onError) options.onError(err);
    },
    async setup(g) {
      ctrl.beginRound(g);
      ctrl.cleanupJuiceOverlays();
      ctrl.runtime.events = [];
      ctrl.runtime.latestEvent = null;
      wrappedGame = ctrl.instrumentGame(g);
      ctrl.runtime.wrappedGame = wrappedGame;
      try {
        if (userSetup) await userSetup(wrappedGame, ctrl.wing);
      } finally {
        ctrl.settleMusic();
      }
      ctrl.spawnSavedLevelProps();
      ctrl.shell.afterSetup(g, { pauseButton });
      ctrl.finishRound();
    },
    update(dt) {
      ctrl.runtime.updated = true;
      if (ctrl.advanceReplay(dt)) return;
      if ((ctrl.runtime.previewPaused || ctrl.runtime.modalPaused) && !ctrl.runtime.replaying) return;
      if (ctrl.runtime.shellPaused && !ctrl.runtime.replaying) return;
      ctrl.shell.watch(ctrl.runtime.rawGame);
      stepOne(dt);
    }
  });

  rawGame.browser?.onScreenChange?.(ctrl.placeUiWidgets);
  ctrl.runtime.stepOne = stepOne;
  ctrl.runtime.semantics = playOptions.semantics ?? null;
  ctrl.runtime.semanticsProjection = projectSemantics(
    ctrl.kit,
    rawGame,
    playOptions.semantics,
    boot.title,
    ctrl.runtime
  );
  if (typeof window !== 'undefined' && window.parent !== window) {
    window.parent.postMessage(
      {
        source: 'egret-wing-stage',
        type: 'ready',
        stage: new URLSearchParams(window.location?.search).get('wingStage'),
        slotBoot: boot.slots,
        slotVersions: boot.slotVersions,
        mode: '3d',
        width: ctrl.runtime.designWidth,
        height: ctrl.runtime.designHeight
      },
      '*'
    );
  }
  return rawGame;
}
