// SPDX-License-Identifier: Apache-2.0
/**
 * What somebody at a terminal sees of a migration: the lines that stay, and under them one that says how far it is and
 * is written anew in its place. A program that reads the lines gets those that stay alone.
 */

import { STAGE_WORDS, tally, toGo, wordsOf } from './words.mjs';

/** How many columns a character takes. Those of Chinese and what goes with them take two. */
const widthOf = character =>
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/.test(character)
    ? 2
    : 1;

/** As much of a text as fits into so many columns. */
export function cut(text, columns) {
  let width = 0,
    kept = '';
  for (const character of text) {
    width += widthOf(character);
    if (width > columns) return kept;
    kept += character;
  }
  return kept;
}

/** Minutes and seconds, or hours and minutes, as a clock shows them. */
export function clock(milliseconds) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000)),
    two = number => String(number).padStart(2, '0');
  return seconds < 3600
    ? `${Math.floor(seconds / 60)}:${two(seconds % 60)}`
    : `${Math.floor(seconds / 3600)}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

/** What goes on at this moment, for the line that is written anew: the stage, how long it has lasted, and how far it is. */
export function nowWords({ run, now }, chinese) {
  const say = (en, zh) => (chinese ? zh : en),
    stage = run.stages.find(one => one.status === 'running');
  if (run.status !== 'running' || !stage) return '';
  if (run.paused)
    return say('Resting, because you asked for it on the page', '按你的意思歇着，在网页上点“继续”就接着做');
  if (run.waiting) {
    const minutes = run.waiting.minutes - (Date.now() - run.waiting.since) / 60_000;
    return wordsOf({ code: 'waits', ...run.waiting, minutes: Math.max(0.02, minutes) }, chinese);
  }
  const live = now.find(one => one.stage === stage.id && !one.job) ?? {},
    left = live.left ? say(', ', '，') + toGo(live.left, chinese) : '',
    far = {
      tools: () =>
        live.all && say(`${live.here} of about ${live.all} MB`, `已下载 ${live.here} MB，共约 ${live.all} MB`) + left,
      study: () => live.seen && say(`${live.seen} screens so far`, `看到 ${live.seen} 幅画面`),
      write: () => tally(run.jobs, chinese) + left
    }[stage.id]?.();
  return [`${STAGE_WORDS[stage.id][chinese ? 1 : 0]} ${clock(Date.now() - stage.began)}`, far]
    .filter(Boolean)
    .join(' · ');
}

/** Writes to `stream`. `line` adds one that stays, and `below` says what stands under them, or nothing. */
export function createTerminal(stream) {
  let under = '';
  const isLive = stream.isTTY === true,
    clear = () => under && stream.write('\r\x1b[K');
  return {
    line(text) {
      clear();
      stream.write(`${text}\n${under}`);
    },
    below(text = '') {
      const next = isLive ? cut(text, (stream.columns || 80) - 1) : '';
      if (next === under) return;
      clear();
      under = next;
      if (under) stream.write(under);
    },
    /** Whoever left for something else hears that it has ended, or finds a mark on the window. */
    ring() {
      if (isLive) stream.write('\x07');
    }
  };
}
