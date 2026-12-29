// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { publicSlot, sendBounded } from './workbench/slot-stream.mjs';
import { serveRangedFile } from './workbench/http.mjs';
import { tokenizer } from 'acorn';
import {
  importedSpecifiers,
  inspectSpecifiers,
  moduleExtension,
  projectFile,
  publicModule,
  resolveModule,
  validSegment
} from './project-modules.mjs';
export { importedSpecifiers, publicModule, validSegment };
import { ICON_SLOT, readRelease } from './release-kit.mjs';
import { maxModelBytes } from './model-lod.mjs';
import { archivedWebEntry, snapshotDependency } from './project/source-files.mjs';
import { previewReader } from './preview-identity.mjs';
import { gameTextureBytes } from './studio-texture.mjs';
import { slotLevels } from './slot-lod.mjs';
import { motionforgePreviewPage } from './spine-character.mjs';
import { checkShaderDraft } from './shader-check.mjs';
import {
  legacyStageMode,
  runtimeImports,
  transpileModuleForLiveStage,
  transpileModuleTextForLiveStage
} from './ts-modular.mjs';

// Historical code may read local runtime and asset files, but cannot start workers, embed other pages or pay.
const historyPolicy = [
  "default-src 'self' data: blob:",
  "connect-src 'self' data: blob:",
  "script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'none'",
  "frame-src 'none'",
  "object-src 'none'",
  "form-action 'none'",
  "base-uri 'none'"
].join('; ');

const stageFiles = new Set([
  'stage.html',
  'runtime/editor-preview-3d.mjs',
  'runtime/wing-shaders.mjs',
  'runtime/wing-sdk.mjs',
  'runtime/spine-player.mjs',
  'runtime/bones-player.mjs',
  'runtime/egret-bones.mjs',
  'runtime/motionforge/pose.mjs',
  'runtime/motionforge/skin-gl.mjs',
  'runtime/motionforge/atlas.mjs',
  'vendor/spine/spine-core-4.3.13.min.mjs',
  'vendor/egret/egret2d.mjs',
  'vendor/egret/egret3d.mjs',
  'brand/svg/egret7-favicon.svg',
  'brand/svg/egret7-horizontal-zh-reverse.svg',
  'brand/svg/egret7-compact-mark-reverse.svg'
]);

export function acceptsAuthority(req, hosts, ports = [req.socket.localPort]) {
  if (req.headersDistinct.host?.length !== 1) return false;
  const authority = req.headers.host.toLowerCase();
  if (!hosts.some(host => ports.some(port => authority === (port === 80 ? host : host + ':' + port)))) return false;
  return (
    req.headers.origin === undefined ||
    (req.headersDistinct.origin.length === 1 && req.headers.origin === 'http://' + authority)
  );
}

// Other project directories expose only runtime modules reachable from the entry.
function importsModule(dir, requested, files, snapshot = false) {
  const pending = [snapshot || archivedWebEntry(dir) ? 'src/main.ts' : 'game.mjs'];
  const visited = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    // Follow the exact module graph of this player, including newly created draft modules.
    const virtual = files && Object.hasOwn(files, file);
    const target = virtual || snapshot ? null : publicModule(dir, file);
    if (virtual ? typeof files[file] !== 'string' : !target) continue;
    if (file === requested) return true;
    const source = virtual ? files[file] : fs.readFileSync(target, 'utf8');
    for (const name of runtimeImports(file, source)) {
      const match = resolveModule(dir, file, name, files, snapshot);
      if (match) pending.push(match.file);
    }
  }
  return false;
}

function readAssetJson(dir, projectId, target, draftOwner) {
  const meta = projectFile(dir, 'wing.project.json');
  const forked = meta && JSON.parse(fs.readFileSync(meta, 'utf8')).forkedFrom;
  const text = fs.readFileSync(target, 'utf8');
  const descriptor = /\.(?:sheet|spine|bones)\.json$/i.test(target);
  if (!forked && !draftOwner && !descriptor) return JSON.parse(text);
  const prefix = '/games-live/' + encodeURIComponent(projectId) + '/assets/';
  return JSON.parse(text, (_, value) => {
    if (typeof value !== 'string') return value;
    // A source ZIP makes nested atlas and frame URLs relative to index.html.
    // Reopen them under this preview's game, without modifying the exported files.
    if (descriptor && value.startsWith('./assets/')) return prefix + value.slice('./assets/'.length);
    if (
      forked ||
      (draftOwner &&
        (value.startsWith('/games-live/' + draftOwner + '/assets/') ||
          value.startsWith('/games-live/' + encodeURIComponent(draftOwner) + '/assets/')))
    )
      return value.replace(/^\/games-live\/[^/]+\/assets\//, () => prefix);
    return value;
  });
}

export function projectSlots(dir, projectId, draftOwner) {
  const file = projectFile(dir, 'slots.json');
  if (!file) return { slots: [] };
  const doc = readAssetJson(dir, projectId, file, draftOwner);
  const meta = projectFile(dir, 'wing.project.json');
  const mode = meta ? JSON.parse(fs.readFileSync(meta, 'utf8')).mode : undefined;
  const slots = normalizeSlots(doc.slots, mode);
  // Standalone exports and the live stage must hear the same file-backed audio.
  // Only resolve ordinary assets from this project, even when a copy changed its id.
  for (const slot of slots) {
    if (!slot?.kind?.startsWith('audio_') || slot.url || typeof slot.file !== 'string') continue;
    const parts = slot.file.split('/');
    if (parts[0] === 'assets' && parts.every(validSegment) && projectFile(dir, slot.file))
      slot.url = '/games-live/' + encodeURIComponent(projectId) + '/' + parts.map(encodeURIComponent).join('/');
  }
  return { ...doc, slots };
}

/** The kinds of slot Wing knows: a picture, a Spine skeleton, a 3D model, a sound and a piece of music. */
export const SLOT_KINDS = ['sprite2d', 'spine2d', 'model3d', 'audio_sfx', 'audio_bgm', 'audio_voice'];

const literal = text => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * A slot as Wing reads it, whatever an AI called its parts: the kind may come as `type` and the prompt as
 * `description`. A slot of no known kind is a sound when it names sounds or is called `sfx-…` or `…-bgm`, and
 * otherwise a model in a 3D game and a picture in a 2D one.
 */
export function normalizeSlot(slot, mode = '2d') {
  if (!slot || typeof slot !== 'object') return slot;
  const { type, description, ...rest } = slot;
  const id = String(slot.id ?? '');
  const rawAudio =
    slot.kind === 'audio' ||
    type === 'audio' ||
    (typeof slot.url === 'string' && /\.(?:mp3|wav|ogg|m4a)(?:[?#].*)?$/i.test(slot.url));
  const kind =
    [slot.kind, type].find(value => SLOT_KINDS.includes(value)) ??
    (/-bgm$/.test(id) || (rawAudio && /bgm|music|theme|loop|配乐|背景音/i.test(`${id} ${slot.label ?? ''}`))
      ? 'audio_bgm'
      : /^voice-/.test(id)
        ? 'audio_voice'
        : rawAudio || Array.isArray(slot.sounds) || /^sfx-|-sfx$/.test(id)
          ? 'audio_sfx'
          : mode === '3d'
            ? 'model3d'
            : 'sprite2d');
  return {
    ...rest,
    ...(type !== undefined && !SLOT_KINDS.includes(type) ? { type } : {}),
    kind,
    prompt: slot.prompt || description || slot.label || id
  };
}

/** Every slot of a list as Wing reads it. */
export function normalizeSlots(slots, mode) {
  return (Array.isArray(slots) ? slots : []).map(slot => normalizeSlot(slot, mode));
}

/** A slot's name without the joiner some code leaves at its end: `city-` is the slot `city`. */
const bareSlot = id => String(id).replace(/[-_]+$/, '');

/**
 * Whether the slot id `id` names one of the things of the slot `kind`: `city-luoyang` of `city`. Such a thing, when
 * the code builds its name as `'city-' + c.id`, shows the file of its kind until its own slot holds one.
 */
export function slotOfKind(id, kind) {
  const name = bareSlot(kind);
  return Boolean(name) && id !== name && (id.startsWith(name + '-') || id.startsWith(name + '_'));
}

/**
 * Code with its comments blanked out, at the same length, so that a call shown in a comment is not read as one. The
 * comments are those the JavaScript tokenizer finds, which tells a comment from a regular expression or a string;
 * where it cannot read on, as at syntax of TypeScript's own, the rest of the code is kept as it is.
 */
function withoutComments(text) {
  const spans = [];
  try {
    for (const _token of tokenizer(text, {
      ecmaVersion: 'latest',
      sourceType: 'module',
      allowHashBang: true,
      onComment: (_block, _body, start, end) => spans.push([start, end])
    })) {
      // Reading on finds the comments.
    }
  } catch {
    // The comments found before are comments.
  }
  if (!spans.length) return text;
  let blanked = '';
  let from = 0;
  for (const [start, end] of spans) {
    blanked += text.slice(from, start) + text.slice(start, end).replace(/[^\n]/g, ' ');
    from = end;
  }
  return blanked + text.slice(from);
}

/** The first argument of a call whose arguments begin at `start`: up to its first comma or its end, outside brackets. */
function firstArgument(text, start) {
  let depth = 0;
  for (let at = start; at < text.length && at < start + 400; at++) {
    const char = text[at];
    if (`'"\``.includes(char)) {
      const close = text.indexOf(char, at + 1);
      if (close < 0) return text.slice(start, at);
      at = close;
    } else if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) {
      if (depth === 0) return text.slice(start, at);
      depth--;
    } else if (char === ',' && depth === 0) return text.slice(start, at);
  }
  return '';
}

/**
 * The kinds a name is joined from, when every string in it ends in `-` or `_` and a thing's own name is joined to it:
 * `enemy` and `ally` for `(u.side ? 'enemy-' : 'ally-') + u.kind`. Empty otherwise.
 */
function joinedFromKinds(argument) {
  const strings = [...argument.matchAll(/(['"])((?:(?!\1)[^\\\n])*)\1/g)].map(found => found[2]);
  if (!strings.length || !/\+/.test(argument) || !strings.every(name => /^[\w-]*[\w][-_]$/.test(name))) return [];
  return [...new Set(strings.map(bareSlot))];
}

/**
 * The slots a game's code names in its calls of `wing.slot2d`, `wing.slot3d` and `wing.asset`, read from each call's
 * first argument; comments are left out. A name in quotes is that slot (`id`), a thing of its own. A name joined to
 * the thing's own with `-` or `_`, as `'city-' + city.id` or `` `city-${city.id}` ``, is the slot of the kind, `city`,
 * and the call is `shared`. A first argument not written there, such as a variable, is `unread`, as is a name joined
 * with nothing between, `'tree' + i`, whose ids the stage cannot tell from other slots' (`joined`, `tree`). A name
 * joined from one of several kinds, `(u.side ? 'enemy-' : 'ally-') + u.kind`, is read as a call of each kind. `call`
 * is the function, `at` where it is called, `label` the label its options give in quotes.
 */
export function slotCalls(code) {
  const text = withoutComments(String(code ?? ''));
  const calls = [];
  // A line a character says, `wing.say('voice-…')`, is a call of its slot as a picture or a model is. A call may be
  // optional, as `w.asset?.('old-qin')`: a detective game read its pictures so, and Wing kept 1 of its 23 picture slots.
  for (const match of text.matchAll(/\.(slot2d|slot3d|asset)(?:\?\.)?\(\s*|\b(?:wing|w)(\.say)(?:\?\.)?\(\s*/g)) {
    const start = match.index + match[0].length;
    const quote = text[start];
    const call = match[2]
      ? { call: 'say', at: match.index + match[0].indexOf('.say') }
      : { call: match[1], at: match.index };
    const end = quote && `'"\``.includes(quote) ? text.indexOf(quote, start + 1) : -1;
    if (end < 0) {
      const kinds = joinedFromKinds(firstArgument(text, start));
      if (kinds.length) for (const id of kinds) calls.push({ ...call, id, shared: true });
      else calls.push({ ...call, unread: true });
      continue;
    }
    const written = text.slice(start + 1, end);
    const template = quote === '`' && written.includes('${');
    const shared = template || /^\s*\+/.test(text.slice(end + 1));
    const name = template ? written.slice(0, written.indexOf('${')) : written;
    if (shared && name && !/[-_]$/.test(name)) {
      calls.push({ ...call, unread: true, joined: name });
      continue;
    }
    const id = shared ? bareSlot(name) : name;
    if (!id) {
      calls.push({ ...call, unread: true });
      continue;
    }
    const options = /^\s*(?:\+[^,)]*)?,\s*\{([^}]*)/.exec(text.slice(end + 1))?.[1] || '';
    const label = /label\s*:\s*['"`]([^'"`]+)['"`]/.exec(options)?.[1];
    calls.push({ ...call, id, shared, ...(label ? { label } : {}) });
  }
  return calls;
}

/**
 * The kinds whose things a game's code names by joining a thing's own name to them: `city` for `'city-' + c.id` in a
 * slot call, and, when a slot call takes its name from a variable, for such a name built anywhere in the code. On the
 * stage only a kind of these gives its file to a thing with none of its own, so that `player-bullet` beside `player`
 * never shows the player unless the code builds `'player-' + …` names.
 */
export function slotKinds(code) {
  const text = withoutComments(String(code ?? ''));
  const calls = slotCalls(text);
  const kinds = calls.some(call => call.unread && !call.joined) ? joinedKinds(text) : new Set();
  for (const call of calls) if (call.shared) kinds.add(call.id);
  return [...kinds];
}

/**
 * Whether the slot `slotId` gives its file to what a call shows: the slot the call names in quotes, or the slot of
 * the kind whose things the call shows.
 */
export function slotServes(slotId, call) {
  if (call.unread) return false;
  return call.shared ? bareSlot(slotId) === call.id : slotId === call.id;
}

/** Whether a call may show the slot `slotId`: one it is given, or, for a call of a kind, the slot of one thing. */
export function slotReached(slotId, call) {
  return slotServes(slotId, call) || (!call.unread && call.shared && slotOfKind(bareSlot(slotId), call.id));
}

/**
 * The kinds whose names the code builds by joining a thing's own name to them, `'army-' + unit.id`,
 * `(side ? 'enemy-' : 'ally-') + kind` or `` `army-${unit.id}` ``: a string that ends in `-` or `_` is the start of
 * such a name. A call given such a name in a variable shows a slot of one of them.
 */
function joinedKinds(text) {
  return new Set([...joinedPrefixes(text)].map(bareSlot).filter(Boolean));
}

/** The starts of the names the code builds, as written: `army-` for `'army-' + unit.id` or `` `army-${unit.id}` ``. */
function joinedPrefixes(text) {
  const prefixes = new Set();
  for (const match of text.matchAll(/(['"])([\w-]*\w[-_])\1|`([\w-]*\w[-_])\$\{/g)) prefixes.add(match[2] ?? match[3]);
  return prefixes;
}

/** Every word the cells of a game's tables hold, at any depth; empty without tables. */
export function tableWords(tables) {
  const words = new Set();
  const visit = value => {
    if (typeof value === 'string') words.add(value);
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(tables);
  return words;
}

/**
 * Whether a game's code plays a sound, by its name. A name the code writes out in quotes or a row of the `tables`
 * holds is played. So is a name the code builds: a start it joins names to (`'sfx-' + name`, `` `sfx-${name}` ``) and
 * a rest the code writes in quotes or as the key of an object, or a row of the tables holds. Lamplit Verse played
 * `'sfx-' + name` with `sfx(game, 'open')`, and Wing had dropped the slots of 19 of its 20 sounds. A sound whose
 * rest neither the code nor the tables name is not played, though the code builds names of its start.
 */
function soundNames(text, tabled) {
  const prefixes = [...joinedPrefixes(text)];
  const named = name => tabled.has(name) || new RegExp(`['"\`]${literal(name)}['"\`]`).test(text);
  const keyed = name => /^[A-Za-z_$][\w$]*$/.test(name) && new RegExp(`[{,]\\s*${literal(name)}\\s*:`).test(text);
  return sound =>
    named(sound) ||
    prefixes.some(prefix => {
      const rest = sound.slice(prefix.length);
      return sound.startsWith(prefix) && rest !== '' && (named(rest) || keyed(rest));
    });
}

/**
 * The slots of a game an AI wrote, made to agree with its code. A picture or model slot takes the kind the code uses
 * it as, `wing.slot3d` a model and `wing.slot2d` a picture or a Spine skeleton; a slot the code draws through
 * `wing.asset`, by its id or through a helper that names it, keeps its kind. A slot is used by its own name, as the
 * slot of a kind whose things the code names (`city` for `'city-' + city.id`), or as one of the things of a kind the
 * code names. One the code never uses is dropped, as is a sound slot none of whose sounds the code or the game's
 * `tables` name, written out or built (see `soundNames`), and a voice slot the code never says, by its name or by a
 * name from a variable that a row of the `tables` holds. A slot the code uses without declaring it is added, a kind's
 * under the kind's name.
 */
export function reconcileSlots(slots, code, mode, tables = null) {
  // A sound a row of the tables names is played by that row: a night market's three preparers each had their own
  // sound, played from the preparer's row, and the slot that replaced all three had been dropped.
  const tabled = tableWords(tables);
  // What a comment says is no use of a slot or a sound.
  const text = withoutComments(String(code ?? ''));
  const quoted = name => new RegExp(`['"\`]${literal(name)}['"\`]`).test(text);
  const soundNamed = soundNames(text, tabled);
  const read = slotCalls(text);
  // A line said is no picture or model: it does not make a slot one.
  const calls = read.filter(call => !call.unread && call.call !== 'say');
  const said = read.filter(call => !call.unread && call.call === 'say');
  // A slot call given its name in a variable shows a slot of a kind whose names the code builds, or one it quotes.
  const kinds = joinedKinds(text);
  const unread = name => read.some(call => call.unread && call.call === name);
  const named = id => quoted(id) || [...kinds].some(kind => slotOfKind(id, kind));
  const usedAs = (id, kind) => {
    const by = calls.filter(call => slotReached(id, call));
    if (by.some(call => call.call === 'slot3d')) return 'model3d';
    if (by.some(call => call.call === 'slot2d')) return 'sprite2d';
    if (by.length) return kind === 'model3d' ? 'model3d' : 'sprite2d';
    if (unread('slot3d') && kind === 'model3d' && named(id)) return 'model3d';
    if (unread('slot2d') && kind !== 'model3d' && named(id)) return kind === 'spine2d' ? 'spine2d' : 'sprite2d';
    // A picture or model a row of the tables names is drawn from that row, through a call given its name in a
    // variable: a platformer read each act's tile atlas (`tiles-alley`) from its table and called `wing.asset(atlas)`,
    // and its three atlases had lost their slots.
    if (tabled.has(id)) {
      if (unread('slot3d') && kind === 'model3d') return 'model3d';
      if (unread('slot2d') || /\.asset(?:\?\.)?\(/.test(text)) {
        return kind === 'model3d' ? 'model3d' : kind === 'spine2d' ? 'spine2d' : 'sprite2d';
      }
    }
    // Code that reaches its pictures through a helper, as `picture('city', …)` calling `wing.asset(id)`, names the
    // slot as a word of its own, or builds its name: a card game drew `art.picture(ui, 'card-' + card.id, …)`, and
    // its fifteen cards, five tiles and four icons had lost their slots.
    return /\.asset(?:\?\.)?\(/.test(text) && named(id) ? (kind === 'model3d' ? 'model3d' : 'sprite2d') : null;
  };
  const kept = [];
  for (const slot of normalizeSlots(slots, mode)) {
    if (!slot || typeof slot !== 'object' || !slot.id) continue;
    if (slot.kind === 'audio_bgm') kept.push(slot);
    else if (slot.kind === 'audio_voice') {
      // A line a row of the tables names is said from that row, through `wing.say(line.voice)`, as a game that keeps
      // its dialogue in its tables says it.
      if (quoted(slot.id) || said.some(call => slotReached(slot.id, call)) || (tabled.has(slot.id) && unread('say'))) {
        kept.push(slot);
      }
    } else if (slot.kind === 'audio_sfx') {
      const sounds = slot.sounds?.length ? slot.sounds : slot.id.startsWith('sfx-') ? [slot.id.slice(4)] : [];
      if (sounds.some(sound => soundNamed(String(sound)))) kept.push(slot);
    } else if (ICON_SLOT.test(slot.id) && slot.kind !== 'model3d') {
      // The store icon is the export's and the store page's, not the game's: a puzzle drew its icon and named it in
      // no code, and the slot that let the creator replace it had been dropped.
      kept.push({ ...slot, kind: 'sprite2d' });
    } else {
      const used = usedAs(slot.id, slot.kind);
      if (used) kept.push({ ...slot, kind: used === 'sprite2d' && slot.kind === 'spine2d' ? 'spine2d' : used });
    }
  }
  // A call of a kind whose things have slots of their own needs no slot of the kind.
  for (const call of calls) {
    if (call.call === 'asset' || kept.some(slot => slotReached(slot.id, call))) continue;
    const label = call.label || call.id;
    kept.push({ id: call.id, label, kind: call.call === 'slot3d' ? 'model3d' : 'sprite2d', prompt: label, url: null });
  }
  return kept;
}

/** The file a slot puts on the stage: for a 3D slot, its model rather than the model's preview picture. */
export function slotStageUrl(slot) {
  return slot.kind === 'model3d' && slot.glbUrl ? slot.glbUrl : slot.url || null;
}

/**
 * The kinds of a game's slots (see `slotKinds`), read from its code as written (`gameCode`).
 */
export function gameSlotKinds(dir, revision) {
  return [...new Set(gameCode(dir, revision).flatMap(slotKinds))];
}

/**
 * Whether a game's code writes music of its own, `game.music.play(…)`. A music slot's file then stands in for that
 * music and plays where it plays; in a game that writes none, the file plays throughout.
 */
export function playsMusic(code) {
  return /\.\s*music\s*(?:\?\.|\.)\s*play\s*(?:\?\.\s*)?\(/.test(withoutComments(String(code ?? '')));
}

/** Whether a game's code, read as `gameCode` reads it, writes music of its own (`playsMusic`). */
export function gamePlaysMusic(dir, revision) {
  return gameCode(dir, revision).some(playsMusic);
}

/**
 * The code of a game as written: `game.mjs`, or the revision's own, and its modules under `src/`, each on its own.
 * Links are not followed out of the project, and a file that goes while an agent works is passed over.
 */
function gameCode(dir, revision, files) {
  const texts = [];
  const read = file => {
    try {
      texts.push(fs.readFileSync(file, 'utf8'));
    } catch {}
  };
  if (revision) {
    if (revision.sourceFiles)
      return Object.entries(revision.sourceFiles)
        .filter(([file]) => snapshotModule(file))
        .map(([, source]) => source);
    return revision.code ? [revision.code] : [];
  }
  const entry = projectFile(dir, 'game.mjs');
  if (entry && !archivedWebEntry(dir)) read(entry);
  try {
    const src = path.join(dir, 'src');
    if (fs.existsSync(src) && fs.lstatSync(src).isDirectory()) {
      for (const item of fs.readdirSync(src, { recursive: true, withFileTypes: true })) {
        if (item.isFile() && /\.(?:[cm]?js|m?ts)$/i.test(item.name) && !/\.d\.ts$/i.test(item.name)) {
          const file = path.join(item.parentPath ?? item.path, item.name);
          if (!files || !Object.hasOwn(files, path.relative(dir, file).split(path.sep).join('/'))) read(file);
        }
      }
    }
  } catch {}
  if (files) for (const value of Object.values(files)) if (typeof value === 'string') texts.push(value);
  return texts;
}

/** The sounds each audio slot names as the ones it replaces; a slot `sfx-<name>` that names none replaces `<name>`. */
export function slotSoundMap(slots) {
  return Object.fromEntries(
    (slots || [])
      .filter(slot => Array.isArray(slot.sounds) && slot.sounds.length)
      .map(slot => [slot.id, slot.sounds.map(String)])
  );
}

class HistoryError extends Error {}

function snapshotModule(file) {
  return (
    (file.startsWith('src/') || snapshotDependency(file)) &&
    moduleExtension.test(file) &&
    !/\.d\.ts$/i.test(file) &&
    file.split('/').every(p => validSegment(p) && !/^(?:private|node_modules|backups|assets)$/i.test(p))
  );
}

/** A browser drops the query on a relative URL. An import or resource made by a historical stage stays historical. */
function revisionFor(req, url, dir, id, enabled, history) {
  let tags = url.searchParams.getAll('rev');
  if (url.pathname !== '/stage.html' && req.headers.referer) {
    const from = URL.parse(req.headers.referer);
    if (
      from?.origin === 'http://' + req.headers.host &&
      ((from.pathname === '/stage.html' && from.searchParams.get('project') === id) ||
        from.pathname.startsWith('/games-live/' + encodeURIComponent(id) + '/'))
    ) {
      const previous = from.searchParams.getAll('rev');
      if (previous.length && tags.length && previous[0] !== tags[0])
        throw new HistoryError('历史版本发生变化，已停止对照。');
      if (previous.length && !tags.length) tags = previous;
    }
  }
  if (!tags.length) return null;
  const [tag] = tags;
  let revision;
  if (dir && enabled && tags.length === 1 && /^[1-9]\d*$/.test(tag) && Number.isSafeInteger(Number(tag))) {
    try {
      const file = projectFile(dir, '.wing/revisions.json');
      // A project can load hundreds of files. Keep only the requested row while the history file is unchanged.
      const { dev, ino, size, mtimeNs, ctimeNs } = fs.statSync(file, { bigint: true });
      const stamp = [file, tag, dev, ino, size, mtimeNs, ctimeNs].join('\0');
      if (history.stamp !== stamp) {
        const stored = JSON.parse(fs.readFileSync(file, 'utf8')).revisions.filter(row => row.revision === Number(tag));
        history.revision = stored.length === 1 ? stored[0] : null;
        history.stamp = stamp;
      }
      revision = history.revision;
    } catch {}
  }
  if (!revision) throw new HistoryError('无法找到指定的历史版本，请刷新版本列表后再试。');
  const files = revision.sourceFiles;
  const entry = files ? files['src/main.ts'] : revision.code;
  if (typeof entry !== 'string' || !entry.trim()) {
    throw new HistoryError('历史版本缺少入口代码，已停止对照。');
  }
  if (Object.hasOwn(revision, 'previewIdentity')) {
    if (!revision.previewIdentity) throw new HistoryError('历史版本没有可核对的资源记录，已停止对照。');
    if (revision.previewIdentity !== history.identity(dir))
      throw new HistoryError('资源、槽位、布局或数值表已变化或无法核对，已停止对照。');
  }
  return revision;
}

/** Keep the revision on static imports, re-exports and literal dynamic imports, including imports with a query. */
function snapshotCode(dir, file, revision) {
  const { sourceFiles: files, revision: tag } = revision;
  let code;
  if (file === 'game.mjs') {
    if (files) return `import './src/main.ts?rev=${tag}';\n`;
    code = revision.code;
    if (/\bglobalThis\.Egret\b/.test(code)) {
      const url = code.includes('wingPlay3d') ? '/vendor/egret/egret3d.mjs' : '/vendor/egret/egret2d.mjs';
      code = `globalThis.Egret ??= await import('${url}');\n` + code;
    }
  } else {
    if (
      !snapshotModule(file) ||
      typeof files?.[file] !== 'string' ||
      (!file.startsWith('src/') && !importsModule(dir, file, files, true))
    )
      throw new HistoryError('历史版本未保存此模块，已停止对照。');
    code = transpileModuleTextForLiveStage(files[file], path.join(dir, file), dir, files, String(tag));
  }
  const changes = [];
  inspectSpecifiers(code, ({ start, end }, name) => {
    if (!/^\.\.?\//.test(name)) return;
    const url = new URL(name, 'http://preview/' + file);
    let relative = name.split(/[?#]/, 1)[0];
    const key = decodeURIComponent(url.pathname.slice(1));
    if (files && !Object.hasOwn(files, key) && Object.hasOwn(files, key + '.ts')) relative += '.ts';
    url.searchParams.set('rev', String(tag));
    changes.push({ start, end, text: JSON.stringify(relative + url.search + url.hash) });
  });
  for (const { start, end, text } of changes.reverse()) code = code.slice(0, start) + text + code.slice(end);
  return code;
}

/**
 * What a game's own screens need of its folder beyond its tables: its title, its name in each language (`names`, from
 * `release.json` or the `title` row of its strings, so that an English credits screen shows the English name), the
 * language it is written in first (`language` of wing.game.json, Chinese unless it says English) and who made its art,
 * for the credits.
 */
export function bootMeta(dir, slots = []) {
  const read = name => {
    try {
      return JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    } catch {
      return {};
    }
  };
  const meta = read('wing.project.json');
  const game = read('wing.game.json');
  // Keep even empty music slots: the workbench may fill one after the stage started.
  const audio = (Array.isArray(slots) ? slots : []).filter(slot => /^audio_/.test(slot?.kind));
  const gameMusicSlots = audio
    .filter(slot => slot.kind === 'audio_bgm' && slot.playback === 'game')
    .map(slot => slot.id);
  const artBy = [
    ...new Set(
      (Array.isArray(slots) ? slots : [])
        .map(slot =>
          String(slot?.lastProvider ?? '')
            .trim()
            .slice(0, 40)
        )
        .filter(Boolean)
    )
  ].slice(0, 3);
  let names = { zh: '', en: '' };
  try {
    const { name } = readRelease(dir);
    names = { zh: String(name?.zh || ''), en: String(name?.en || '') };
  } catch {}
  return {
    title: String(meta.title || game.title || ''),
    names,
    language: game.language === 'en' || meta.language === 'en' ? 'en' : 'zh',
    ...(gameMusicSlots.length ? { gameMusicSlots } : {}),
    ...(audio.length ? { audioKinds: Object.fromEntries(audio.map(slot => [slot.id, slot.kind])) } : {}),
    artBy
  };
}

// Bound the recursive consumers of table data, counting the root object as the first container.
const MAX_TABLE_DEPTH = 64;

/** Both bare row arrays and named sheets are supported. Reject numbers that could be rounded or saved as null. */
export function validTables(tables) {
  if (!tables || typeof tables !== 'object' || Array.isArray(tables)) return false;
  // A __proto__ key in the object literal of an exported game would set a prototype instead of a data field.
  function portable(value, depth = 0) {
    if (typeof value === 'number')
      return Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value));
    if (!value || typeof value !== 'object') return true;
    return (
      depth < MAX_TABLE_DEPTH &&
      !Object.hasOwn(value, '__proto__') &&
      Object.values(value).every(child => portable(child, depth + 1))
    );
  }
  return (
    Object.entries(tables).every(([id, table]) => id.trim() && (Array.isArray(table) || Array.isArray(table?.rows))) &&
    portable(tables)
  );
}

/** A missing file allows the game's defaults. A broken one must not silently ship or be overwritten as defaults. */
export function projectTables(dir) {
  const file = projectFile(dir, 'tables.json');
  if (!file && !fs.lstatSync(path.join(dir, 'tables.json'), { throwIfNoEntry: false })) return {};
  if (!file) throw new Error('请使用项目目录中的普通文件 tables.json。');
  let tables;
  try {
    tables = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error('无法读取 tables.json，' + error.message);
  }
  if (!validTables(tables))
    throw new Error(`tables.json 格式无效，请检查数据行和数值。大编号请用字符串，嵌套不能超过 ${MAX_TABLE_DEPTH} 层。`);
  return tables;
}

export function projectBoot(dir, projectId, revision, edit) {
  function read(name, fallback) {
    const file = projectFile(dir, name);
    return file ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
  }
  const tuning = revision ? (revision.tuning ?? {}) : read('tuning.json', {});
  const slots = projectSlots(dir, projectId, edit?.projectId);
  const texts = gameCode(dir, revision, edit?.files);
  const layoutFile = projectFile(dir, 'layout.json');
  return {
    projectId,
    tuning: Object.fromEntries((tuning.parameters || []).map(p => [p.key, p.value])),
    slots: Object.fromEntries(
      (slots.slots || []).filter(slot => slotStageUrl(slot)).map(slot => [slot.id, slotStageUrl(slot)])
    ),
    kinds: [...new Set(texts.flatMap(slotKinds))],
    gameMusic: texts.some(playsMusic),
    sounds: slotSoundMap(slots.slots),
    tables: projectTables(dir),
    layout: layoutFile ? readAssetJson(dir, projectId, layoutFile, edit?.projectId) : { overrides: {}, props: [] },
    seed: 'wing-' + (edit?.projectId ?? projectId),
    ...bootMeta(dir, slots.slots)
  };
}

/** Resolve only GLBs already visible in this project's stage. Never follow a slot into another project. */
export async function previewBoot(dir, projectId, revision, edit, captured) {
  const boot = captured ?? projectBoot(dir, projectId, revision, edit);
  const levels = await slotLevels(boot.slots, (_id, url) => {
    const prefix = '/games-live/' + encodeURIComponent(projectId) + '/';
    const file = decodeURIComponent(url.startsWith(prefix) ? url.slice(prefix.length) : url.replace(/^\.\//, '')).split(
      /[?#]/,
      1
    )[0];
    if (!/^assets\/.+\.glb$/i.test(file) || !file.startsWith('assets/') || !file.split('/').every(validSegment))
      return null;
    const source = projectFile(dir, file);
    if (!source) return null;
    const fd = fs.openSync(source, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
    try {
      const info = fs.fstatSync(fd);
      if (!info.isFile() || info.size > maxModelBytes) return null;
      const bytes = Buffer.alloc(info.size);
      return fs.readSync(fd, bytes) === bytes.length ? bytes : null;
    } finally {
      fs.closeSync(fd);
    }
  });
  return { ...boot, ...levels, previewTextures: true };
}

function readAddress(file) {
  const address = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (
    typeof address?.host !== 'string' ||
    !Number.isInteger(address.port) ||
    address.port < 1 ||
    address.port > 65535
  ) {
    throw new Error('Invalid saved preview address in ' + file);
  }
  return address;
}

function listen(server, host, port) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve();
    });
  });
}

function registeredPreviewPorts(registry, matchesHost) {
  const ports = new Set();
  for (const name of fs.readdirSync(registry)) {
    if (!name.endsWith('.json')) continue;
    const address = readAddress(path.join(registry, name));
    if (matchesHost(address.host)) ports.add(address.port);
  }
  return ports;
}

const loopbackHosts = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

export async function bindWorkbench(server, host, port, registry) {
  const requested = Number(port);
  if (!Number.isInteger(requested) || requested < 0 || requested > 65535)
    throw new RangeError('Invalid workbench port');
  const reservedPorts = () => registeredPreviewPorts(registry, name => loopbackHosts.has(name.toLowerCase()));
  const conflict = () =>
    new Error(`Workbench port ${requested} is reserved for a loopback preview. Choose a different workbench port.`);
  if (requested && reservedPorts().has(requested)) throw conflict();

  // Keep HTTP and upgrades unreachable until this exact listening socket is approved.
  const dropConnection = socket => socket.destroy();
  server.prependListener('connection', dropConnection);
  try {
    for (let attempt = 0; attempt < 32; attempt++) {
      await listen(server, host, requested);
      // Preview assignments are published while bound. Recheck while holding the candidate.
      if (!reservedPorts().has(server.address().port)) return;
      await new Promise(resolve => server.close(resolve));
      if (requested) throw conflict();
    }
    throw new Error('Could not allocate an unreserved loopback workbench port');
  } catch (error) {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    throw error;
  } finally {
    server.off('connection', dropConnection);
  }
}

async function bindPreview(server, hosts, record, workbenchPort) {
  const registry = path.dirname(record);
  fs.mkdirSync(registry, { recursive: true });
  if (fs.existsSync(record)) {
    const { host, port } = readAddress(record);
    const origin = 'http://' + host + ':' + port;
    try {
      if (!hosts.includes(host)) throw new Error('Network address is unavailable');
      await listen(server, host, port);
    } catch (cause) {
      throw new Error(
        'Cannot use saved preview origin ' +
          origin +
          '. Restore its address or free its port to keep the game saves. ' +
          cause.message,
        { cause }
      );
    }
    return origin;
  }

  const host = hosts[0];
  // Keep inactive instances' saved origins reserved as well as active sockets.
  const reserved = registeredPreviewPorts(registry, name => name === host);
  if (host === '127.0.0.1') reserved.add(workbenchPort);
  for (;;) {
    await listen(server, host, 0);
    const port = server.address().port;
    if (!reserved.has(port)) {
      const temp = record + '.' + randomUUID() + '.tmp';
      try {
        fs.writeFileSync(temp, JSON.stringify({ host, port }) + '\n', { flag: 'wx', flush: true });
        // Publish a complete first assignment without replacing a concurrent winner.
        fs.linkSync(temp, record);
      } finally {
        fs.rmSync(temp, { force: true });
      }
      return 'http://' + host + ':' + port;
    }
    await new Promise(resolve => server.close(resolve));
  }
}

/** The two files of an engine a stage loads, as the game and Wing's runtime import them. */
const ENGINE_MODULES = ['egret2d.mjs', 'egret3d.mjs'];

/**
 * The stage page for a game that runs on a release Wing downloaded: an import map sends the engine's two addresses,
 * which the game and Wing's runtime import, to that release's files under `/engines/<version>/`. The page is otherwise
 * the same; a game on the engine Wing ships gets the page as it is.
 */
export function stagePageFor(html, version) {
  if (!version) return html;
  const imports = Object.fromEntries(
    ENGINE_MODULES.map(name => ['/vendor/egret/' + name, `/engines/${version}/${name}`])
  );
  const head =
    `<meta name="egret-engine" content="${version}" />\n  <script type="importmap">` +
    JSON.stringify({ imports }) +
    '</script>';
  return html.replace(/<head>/i, match => match + '\n  ' + head);
}

async function readShaderDraft(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    if ((size += chunk.length) > 1024 * 1024) throw new RangeError('The shader is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

export async function startPreview({
  hosts,
  originFile,
  workbenchPort,
  publicDir,
  resolveProject,
  resolveEdit = () => undefined,
  withHistory = false,
  // A Git trial already serves a complete immutable game, including its own asset bytes.
  fixedRevision,
  frameAncestors = () => [],
  serveStaticFile,
  sendJson,
  // The release a game's stage loads (null for the engine Wing ships), and the file of a release kept here.
  slotSnapshot,
  slotWatermark,
  readBoot,
  stageEngine = () => null,
  engineFile = () => null
}) {
  const history = { identity: previewReader() };
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const ancestors = frameAncestors();
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' " + ancestors.join(' '));
      // Asks the browser for a process of the previews' own, away from the page that frames them. Only its port tells a
      // preview from the workbench, and a browser puts such pages on one thread unless asked: a game that draws without
      // a graphics card, or never comes out of a loop, then holds every panel of the workbench. A stage that nothing
      // frames stays with the pages that it frames itself, as the seats of an online game: a click there right after
      // the player changed seats went to the seat shown before.
      if (ancestors.length) res.setHeader('Origin-Agent-Cluster', '?1');
      if (!acceptsAuthority(req, [req.socket.localAddress])) {
        res.writeHead(403).end();
        return;
      }
      // The stage has a page of its own beside the workbench: it asks here what a shader it swaps in says. Nothing is
      // written, and a frozen version has no editor.
      const checked = req.method === 'POST' && /^\/games-live\/([^/]+)\/shader-check$/.exec(req.url);
      if (checked && !fixedRevision && validSegment(checked[1]) && resolveProject(checked[1])) {
        if (new URL(req.headers.origin ?? 'http://none').host !== req.headers.host) return res.writeHead(403).end();
        try {
          const body = await readShaderDraft(req);
          const files = resolveEdit(checked[1])?.files ?? null;
          return sendJson(res, 200, await checkShaderDraft(resolveProject(checked[1]), body, { files }));
        } catch (error) {
          return sendJson(res, error.status ?? 400, { code: error.code, message: error.message });
        }
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      const url = new URL(req.url, 'http://localhost');
      const route = decodeURIComponent(url.pathname).slice(1);
      if (fixedRevision) {
        const tags = url.searchParams.getAll('rev');
        if (
          (tags.length && (tags.length !== 1 || tags[0] !== fixedRevision)) ||
          (route === 'stage.html' && (!tags.length || !resolveProject(url.searchParams.get('project')))) ||
          route.startsWith('play/')
        ) {
          res.writeHead(404).end();
          return;
        }
      }
      if (route === 'stage.html') {
        // The stage reads `inkfeather-seven`, the first official template, when no game is named, as the page itself does.
        const id = url.searchParams.get('project') || 'inkfeather-seven';
        const dir = validSegment(id) ? resolveProject(id) : null;
        if (url.searchParams.has('rev')) {
          res.setHeader('Permissions-Policy', 'payment=()');
          res.setHeader('Content-Security-Policy', res.getHeader('Content-Security-Policy') + '; ' + historyPolicy);
        }
        const revision = fixedRevision
          ? null
          : revisionFor(req, url, dir, id, withHistory && !resolveEdit(id), history);
        const legacy = revision && !Object.hasOwn(revision, 'previewIdentity');
        const version = dir ? stageEngine(dir) : null;
        if (version || legacy) {
          let html = fs.readFileSync(path.join(publicDir, route), 'utf8');
          if (version) html = stagePageFor(html, version);
          if (legacy)
            html = html.replace(
              '<body>',
              '<body><aside role="status" style="position:fixed;top:0;left:0;z-index:101;background:#17213d;color:white;padding:6px;font:13px sans-serif;pointer-events:none">历史代码参考 · 资源和数值表使用当前版本，不能直接对照</aside>'
            );
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(req.method === 'HEAD' ? undefined : html);
          return;
        }
      }
      if (stageFiles.has(route)) return serveStaticFile(res, path.join(publicDir, route));
      const engineRoute = /^engines\/(\d+\.\d+\.\d+)\/(egret[23]d\.mjs)$/.exec(route);
      if (engineRoute) {
        const file = engineFile(engineRoute[1], engineRoute[2]);
        if (file) return serveStaticFile(res, file);
        res.writeHead(404).end();
        return;
      }
      const [prefix, id, ...parts] = route.split('/');
      if (prefix === 'play' && !parts.length && validSegment(id) && resolveProject(id)) {
        return serveStaticFile(res, path.join(publicDir, 'mobile-play.html'));
      }
      if (prefix === 'games-live' && validSegment(id) && parts.every(validSegment)) {
        const dir = resolveProject(id);
        const file = parts.join('/');
        const edit = resolveEdit(id);
        const revision = fixedRevision ? null : revisionFor(req, url, dir, id, withHistory && !edit, history);
        if (dir && file === 'boot.json') {
          const live = !revision && !edit && url.searchParams.has('sync');
          const captured = live && readBoot ? readBoot(id, dir, () => projectBoot(dir, id)) : undefined;
          return sendJson(res, 200, await previewBoot(dir, id, revision, edit, captured));
        }
        // The workbench previews a MotionForge hero with MotionForge's own player; a game never loads this page.
        const preview = parts.length === 2 && parts[0] === 'motionforge' && /^(.+).html$/.exec(parts[1]);
        if (!fixedRevision && dir && preview) {
          const page = motionforgePreviewPage(dir, preview[1]);
          if (page) {
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
            res.end(page);
            return;
          }
        }
        if (revision && moduleExtension.test(file)) {
          const code = snapshotCode(dir, file, revision);
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
          res.end(req.method === 'HEAD' ? undefined : code);
          return;
        }
        const mode =
          dir && moduleExtension.test(file)
            ? legacyStageMode(dir, file, edit?.files, url.searchParams.getAll('__wingStageMode').at(-1))
            : undefined;
        if (dir && file === 'game.mjs' && archivedWebEntry(dir)) {
          const code = transpileModuleTextForLiveStage(
            "import './src/main.ts';\n",
            path.join(dir, file),
            dir,
            edit?.files,
            '',
            undefined,
            mode
          );
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
          res.end(req.method === 'HEAD' ? undefined : code);
          return;
        }
        const virtual = edit && Object.hasOwn(edit.files, file);
        // Resolve the root, not the draft file itself. Unsaved modules may not exist on disk,
        // but their relative imports need the same physical base as modules served by publicModule.
        const moduleRoot = dir && (virtual || moduleExtension.test(file)) && fs.realpathSync.native(dir);
        const modulePath =
          moduleRoot &&
          (virtual
            ? typeof edit.files[file] === 'string' && path.join(moduleRoot, file)
            : publicModule(moduleRoot, file));
        const gameModule =
          modulePath && (file === 'game.mjs' || parts[0] === 'src' || importsModule(moduleRoot, file, edit?.files));
        const asset =
          parts[0] === 'assets' &&
          /\.(?:atlas|fnt|json|txt|xml|svg|png|jpe?g|gif|webp|avif|glb|gltf|bin|mp3|wav|ogg|m4a|mp4|webm)$/i.test(file);
        if (dir && (gameModule || asset)) {
          const target = modulePath || projectFile(dir, file);
          if (target && gameModule) {
            const code = virtual
              ? transpileModuleTextForLiveStage(
                  edit.files[file],
                  target,
                  moduleRoot,
                  edit.files,
                  '',
                  edit.breakpoints?.[file],
                  mode
                )
              : transpileModuleForLiveStage(target, moduleRoot, edit?.files, mode);
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(code);
            return;
          }
          if (target && /\.(?:sheet|spine|bones)\.json$/i.test(file)) {
            return sendJson(res, 200, readAssetJson(dir, id, target, edit?.projectId));
          }
          // Only texture requests select the display profile. Raw requests (including
          // source downloads and integrity checks) keep their exact original bytes.
          if (
            target &&
            asset &&
            /\.png$/i.test(file) &&
            url.searchParams.get('wingTexture') === '1' &&
            fs.statSync(target).size <= 8 * 1024 * 1024
          ) {
            const original = fs.readFileSync(target);
            const bytes = gameTextureBytes(original);
            res.writeHead(200, {
              'Content-Type': 'image/png',
              'Cache-Control': 'no-store',
              'Content-Length': bytes.length
            });
            return res.end(req.method === 'HEAD' ? undefined : bytes);
          }
          if (target && asset && /\.(?:mp3|wav|ogg|m4a|mp4|webm)$/i.test(file))
            return serveRangedFile(req, res, target, 'no-store');
          if (target) return serveStaticFile(res, target);
        }
      }
      res.writeHead(404).end();
    } catch (error) {
      if (error instanceof HistoryError) {
        res.writeHead(409, { 'Content-Type': 'text/plain; charset=utf-8' }).end(error.message);
        return;
      }
      res.writeHead(400).end();
    }
  });

  let url;
  try {
    url = await bindPreview(server, hosts, originFile, workbenchPort);
  } catch (error) {
    if (server.listening) await new Promise(resolve => server.close(resolve));
    throw error;
  }
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 1024,
    verifyClient: ({ req }, done) => {
      const id = new URL(req.url, 'http://localhost').searchParams.get('project');
      done(
        !fixedRevision &&
          acceptsAuthority(req, [req.socket.localAddress]) &&
          validSegment(id) &&
          Boolean(resolveProject(id)),
        403
      );
    }
  });
  wss.on('connection', (client, req) => {
    const query = new URL(req.url, 'http://localhost').searchParams;
    client.projectId = query.get('project');
    client.on('error', () => {});
    client.on('message', () => client.close(1008, 'Read-only preview'));
    if (query.get('sync') !== '1' || !slotSnapshot || !slotWatermark) return;
    const id = client.projectId;
    const dir = resolveProject(id);
    try {
      const snapshot = dir && slotSnapshot(id, dir);
      if (!snapshot) return client.close(1013);
      const { epoch, seq, slots } = snapshot;
      client.sync = true;
      sendBounded(
        client,
        JSON.stringify({ event: 'slot-snapshot', projectId: id, epoch, seq, slots: slots.map(publicSlot) })
      );
      const timer = setInterval(() => {
        try {
          const marker = resolveProject(id) === dir && slotWatermark(id, dir);
          if (!marker) return client.close(1008);
          sendBounded(client, JSON.stringify({ event: 'slot-watermark', projectId: id, ...marker }), true);
        } catch {
          client.close(1013);
        }
      }, 4000);
      timer.unref();
      client.once('close', () => clearInterval(timer));
    } catch {
      client.close(1013);
    }
  });

  return {
    url,
    wss,
    broadcast(event, change) {
      const { projectId, patch, slotId, url, reason } = change;
      let payload;
      if (event === 'tuning-live') payload = { patch };
      else if (event === 'slot-updated') payload = { slotId, url };
      else if (event === 'project-updated') payload = { reason };
      // Only the read-only preview needs a reload. Its game may derive values once at setup.
      else if (event === 'tables-saved') {
        event = 'project-updated';
        payload = { reason: 'tables-saved' };
      } else return;
      for (const client of wss.clients) {
        if (client.readyState === 1 && client.projectId === projectId && resolveProject(projectId)) {
          const item = event === 'slot-updated' && client.sync ? publicSlot(change) : payload;
          sendBounded(client, JSON.stringify({ event, projectId, ...item }), event === 'tuning-live');
        }
      }
    },
    async close() {
      for (const client of wss.clients) client.terminate();
      await new Promise(resolve => wss.close(resolve));
      await new Promise(resolve => server.close(resolve));
    }
  };
}
