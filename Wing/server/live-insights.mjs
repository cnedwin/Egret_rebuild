// SPDX-License-Identifier: Apache-2.0
/**
 * What players did with a game once it was out, read back into the studio. An exported game reports its sessions to
 * the address its release gives (`createLiveReport` in the runtime): the screens players reached, the moments the
 * game noted and the errors that stopped it. Wing collects those reports itself when the address is its own (to try
 * a game on this machine), or takes them imported from the creator's own server. From them it reads where players
 * stop, which levels they lose far more than they win, and which errors recur, tells the creator in a line, and puts
 * them to the agent as a change to make. A game had reported to its maker and nothing had read the reports.
 */
import fs from 'node:fs';
import path from 'node:path';

/** Where a game keeps the reports of its players, one batch to a line. */
export const LIVE_FILE = path.join('.wing', 'live', 'batches.jsonl');
/** How much of the reports a game keeps: the latest, once the file grows past this. */
const LIVE_BYTES = 8 * 1024 * 1024;
const MAX_EVENTS = 200;
const WORD = /^[\w.:-]{1,64}$/;

/** A tracked moment's details as kept: a few plain values, strings cut short. */
function plainProps(props) {
  const out = {};
  if (!props || typeof props !== 'object' || Array.isArray(props)) return out;
  for (const [key, value] of Object.entries(props).slice(0, 20)) {
    const name = String(key).slice(0, 40);
    if (typeof value === 'number' && Number.isFinite(value)) out[name] = value;
    else if (typeof value === 'boolean') out[name] = value;
    else if (typeof value === 'string') out[name] = value.slice(0, 300);
  }
  return out;
}

/**
 * A batch as a game sends it, `{ game, version, session, events: [{ event, props, at }] }`, kept to what Wing reads;
 * null when it is not one. Events past 200, and events without a name, are left out.
 */
export function cleanBatch(batch) {
  if (!batch || typeof batch !== 'object' || !Array.isArray(batch.events)) return null;
  const session = String(batch.session ?? '');
  if (!/^[\w-]{1,64}$/.test(session)) return null;
  const events = batch.events
    .slice(0, MAX_EVENTS)
    .filter(event => event && typeof event === 'object' && WORD.test(String(event.event ?? '')))
    .map(event => ({
      event: String(event.event),
      props: plainProps(event.props),
      at: Number.isFinite(Number(event.at)) ? Number(event.at) : 0
    }));
  if (!events.length) return null;
  return {
    game: String(batch.game ?? '').slice(0, 80),
    version: String(batch.version ?? '').slice(0, 20),
    session,
    events
  };
}

/** Keeps a batch of a game's reports; returns whether it was one. The oldest go once the file outgrows its bound. */
export function recordLiveBatch(dir, batch) {
  const clean = cleanBatch(batch);
  if (!clean) return false;
  const file = path.join(dir, LIVE_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(clean) + '\n');
  try {
    if (fs.statSync(file).size > LIVE_BYTES) {
      const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
      fs.writeFileSync(file, lines.slice(Math.floor(lines.length / 2)).join('\n') + '\n');
    }
  } catch {}
  return true;
}

/**
 * Takes the reports a creator exported from their own server: a JSON array of batches, `{ batches: [...] }`, or one
 * batch to a line. Returns how many batches were kept and how many were not batches.
 */
export function importLiveData(dir, text) {
  const source = String(text ?? '').trim();
  let items = [];
  try {
    const parsed = JSON.parse(source);
    items = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.batches) ? parsed.batches : [parsed];
  } catch {
    items = source
      .split(/\r?\n/)
      .filter(Boolean)
      .map(line => {
        try {
          return JSON.parse(line);
        } catch {
          return null;
        }
      });
  }
  let kept = 0;
  for (const item of items) if (recordLiveBatch(dir, item)) kept += 1;
  return { kept, refused: items.length - kept };
}

/** Forgets every report of the game. */
export function clearLiveData(dir) {
  fs.rmSync(path.join(dir, LIVE_FILE), { force: true });
}

function readBatches(dir) {
  let text = '';
  try {
    text = fs.readFileSync(path.join(dir, LIVE_FILE), 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .filter(Boolean)
    .map(line => {
      try {
        return cleanBatch(JSON.parse(line));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/** A level's begin, win and lose, whatever the game calls the run: `level_start`, `run_win`, `stage_fail`… */
const LEVEL_EVENT =
  /^(level|stage|run|battle|wave|round|match)_(start|begin|win|won|complete|clear|lose|lost|fail|failed)$/;
const OUTCOME = { start: 'start', begin: 'start', win: 'win', won: 'win', complete: 'win', clear: 'win' };
const QUIET = new Set(['session_start', 'session_end', 'screen', 'error']);
const share = (part, whole) => (whole ? Math.round((part / whole) * 100) / 100 : 0);
const naturally = (a, b) => String(a).localeCompare(String(b), 'en', { numeric: true });

/**
 * What the reports of the game in `dir` say, or null without any: how many sessions and of which versions; the
 * screens players reached and the share of sessions that reached each, in the order they are reached; the screens
 * sessions ended on; each level's begins, wins, losses, win rate and seconds; the errors that stopped the game, by
 * message and screen; and how often each other moment was noted.
 */
export function liveInsights(dir) {
  const batches = readBatches(dir);
  if (!batches.length) return null;
  const sessions = new Map();
  for (const batch of batches) {
    const session = sessions.get(batch.session) ?? { version: batch.version, events: [] };
    session.events.push(...batch.events);
    sessions.set(batch.session, session);
  }
  const reached = new Map();
  const endedOn = new Map();
  const levels = new Map();
  const errors = new Map();
  const moments = new Map();
  for (const [id, session] of sessions) {
    session.events.sort((a, b) => a.at - b.at);
    const seen = new Set();
    let last = null;
    for (const event of session.events) {
      const props = event.props;
      if (event.event === 'screen' && props.id) {
        const screen = String(props.id);
        last = screen;
        if (seen.has(screen)) continue;
        const entry = reached.get(screen) ?? { id: screen, sessions: 0, position: 0 };
        entry.sessions += 1;
        entry.position += seen.size;
        reached.set(screen, entry);
        seen.add(screen);
        continue;
      }
      if (event.event === 'error') {
        const key = `${props.message ?? ''}\n${props.screen ?? ''}`;
        const entry = errors.get(key) ?? {
          message: String(props.message ?? ''),
          screen: String(props.screen ?? ''),
          count: 0,
          sessions: new Set()
        };
        entry.count += 1;
        entry.sessions.add(id);
        errors.set(key, entry);
        continue;
      }
      const level = LEVEL_EVENT.exec(event.event);
      if (level) {
        const name = props.level ?? props.stage ?? props.wave ?? props.name ?? '';
        const key = `${level[1]}${name === '' ? '' : ` ${name}`}`;
        const entry = levels.get(key) ?? { key, starts: 0, wins: 0, losses: 0, seconds: [] };
        const outcome = OUTCOME[level[2]] ?? 'lose';
        if (outcome === 'start') entry.starts += 1;
        else {
          if (outcome === 'win') entry.wins += 1;
          else entry.losses += 1;
          if (Number.isFinite(props.seconds)) entry.seconds.push(props.seconds);
        }
        levels.set(key, entry);
      }
      if (!QUIET.has(event.event)) moments.set(event.event, (moments.get(event.event) ?? 0) + 1);
    }
    if (last) endedOn.set(last, (endedOn.get(last) ?? 0) + 1);
  }
  const total = sessions.size;
  return {
    sessions: total,
    batches: batches.length,
    versions: [...new Set([...sessions.values()].map(session => session.version).filter(Boolean))].sort(naturally),
    screens: [...reached.values()]
      .sort((a, b) => a.position / a.sessions - b.position / b.sessions || b.sessions - a.sessions)
      .map(entry => ({ id: entry.id, sessions: entry.sessions, share: share(entry.sessions, total) })),
    endedOn: [...endedOn.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([id, count]) => ({ id, sessions: count, share: share(count, total) })),
    levels: [...levels.values()]
      .sort((a, b) => naturally(a.key, b.key))
      .map(entry => ({
        key: entry.key,
        starts: entry.starts,
        wins: entry.wins,
        losses: entry.losses,
        winRate: entry.wins + entry.losses ? share(entry.wins, entry.wins + entry.losses) : null,
        seconds: entry.seconds.length
          ? Math.round(entry.seconds.reduce((sum, value) => sum + value, 0) / entry.seconds.length)
          : null
      })),
    errors: [...errors.values()]
      .sort((a, b) => b.count - a.count)
      .map(entry => ({
        message: entry.message,
        screen: entry.screen,
        count: entry.count,
        sessions: entry.sessions.size
      })),
    moments: [...moments.entries()].sort((a, b) => b[1] - a[1]).map(([event, count]) => ({ event, count }))
  };
}

const percent = value => `${Math.round(value * 100)}%`;
/** A level played to an end at least this often is judged by its win rate. */
const JUDGED = 3;

/** The level players lose most, among those played to an end often enough to judge; null without one. */
function hardest(insights) {
  return (
    insights.levels
      .filter(level => level.winRate !== null && level.wins + level.losses >= JUDGED)
      .sort((a, b) => a.winRate - b.winRate)[0] ?? null
  );
}

/** What the creator is told of the reports, in Chinese, a line to a finding. */
export function insightLines(insights) {
  if (!insights) return [];
  const lines = [
    `${insights.sessions} 局${insights.versions.length ? `（版本 ${insights.versions.join('、')}）` : ''}`
  ];
  const stop = insights.endedOn[0];
  if (stop) lines.push(`最多人停在「${stop.id}」：${percent(stop.share)} 的局在这里结束`);
  const funnel = insights.screens.filter(screen => screen.share < 1).slice(0, 3);
  if (funnel.length) {
    lines.push(`到达画面：${funnel.map(screen => `「${screen.id}」${percent(screen.share)}`).join('，')}`);
  }
  const hard = hardest(insights);
  if (hard)
    lines.push(`最难的是「${hard.key}」：胜率 ${percent(hard.winRate)}（${hard.wins}/${hard.wins + hard.losses}）`);
  for (const error of insights.errors.slice(0, 2)) {
    lines.push(`出错 ${error.count} 次${error.screen ? `（在「${error.screen}」）` : ''}：${error.message}`);
  }
  return lines;
}

/** The creator's line of players' data, for a reply; empty without reports. */
export function liveLine(insights) {
  const lines = insightLines(insights);
  return lines.length ? `- **玩家数据**：${lines.join('；')}` : '';
}

/**
 * The co-director's card of players' data, whose action asks for the change the data calls for; null without
 * reports. Errors come first, then the screen most sessions end on and the level players lose most.
 */
export function liveCard(insights) {
  if (!insights) return null;
  const lines = insightLines(insights);
  const hard = hardest(insights);
  const title = insights.errors.length
    ? `玩家遇到 ${insights.errors.reduce((sum, error) => sum + error.count, 0)} 次让游戏停下的错误`
    : hard && hard.winRate < 0.35
      ? `玩家在「${hard.key}」只赢了 ${percent(hard.winRate)}`
      : `${insights.sessions} 局玩家数据：最多人停在「${insights.endedOn[0]?.id ?? '开头'}」`;
  return {
    id: 'live-data',
    kind: 'live',
    badge: '📈 玩家数据',
    title,
    reason: lines.slice(1).join('；') || lines[0],
    actionPrompt: `按玩家数据调整游戏（${lines.join('；')}）：先修好报错，再让玩家最常停下和输得最多的地方符合设计文档里的目标，其余保持不变。`
  };
}

/** What the agent is told of the players' data when a change is asked of it, in English; empty without reports. */
export function insightPrompt(insights) {
  if (!insights) return '';
  const lines = [
    `PLAYERS' DATA. Players of the exported game reported ${insights.sessions} sessions${
      insights.versions.length ? ` of version ${insights.versions.join(', ')}` : ''
    }.`
  ];
  if (insights.screens.length) {
    lines.push(
      `Screens reached (share of sessions): ${insights.screens.map(screen => `${screen.id} ${percent(screen.share)}`).join(', ')}.`
    );
  }
  if (insights.endedOn.length) {
    lines.push(
      `Where sessions ended: ${insights.endedOn
        .slice(0, 5)
        .map(screen => `${screen.id} ${percent(screen.share)}`)
        .join(', ')}.`
    );
  }
  for (const level of insights.levels.slice(0, 20)) {
    lines.push(
      `- ${level.key}: ${level.starts} begun, ${level.wins} won, ${level.losses} lost${
        level.winRate === null ? '' : ` (win rate ${percent(level.winRate)})`
      }${level.seconds === null ? '' : `, ${level.seconds} s on average`}`
    );
  }
  for (const error of insights.errors.slice(0, 5)) {
    lines.push(
      `- Error that stopped the game${error.screen ? ` on ${error.screen}` : ''}, ${error.count} times in ${error.sessions} sessions: ${error.message}`
    );
  }
  if (insights.moments.length) {
    lines.push(
      `Moments noted: ${insights.moments
        .slice(0, 12)
        .map(moment => `${moment.event} ${moment.count}`)
        .join(', ')}.`
    );
  }
  lines.push(
    "Fix every error first. Then change the game where the data shows players stop or lose far more than design.md's targets, keep what works, and say in your reply which numbers each change should move."
  );
  return lines.join('\n');
}
