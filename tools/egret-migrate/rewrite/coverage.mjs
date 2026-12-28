// SPDX-License-Identifier: Apache-2.0
/** Tells which places of a game's TypeScript ran while it was played, from what the browser counted in its scripts. */
import fs from 'node:fs';
import path from 'node:path';

const digits = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** The segments of a source map with one source, ordered by their place in it: [source line, column, script line, column]. */
export function readMappings(map) {
  const found = [];
  let sourceLine = 0,
    sourceColumn = 0;
  JSON.parse(map)
    .mappings.split(';')
    .forEach((line, scriptLine) => {
      let scriptColumn = 0;
      for (const segment of line.split(',')) {
        const values = [];
        let value = 0,
          shift = 0;
        for (const char of segment) {
          const digit = digits.indexOf(char);
          value += (digit & 31) << shift;
          if (digit & 32) shift += 5;
          else values.push(value & 1 ? -(value >> 1) : value >> 1), (value = shift = 0);
        }
        if (!values.length) continue;
        scriptColumn += values[0];
        if (values.length < 4) continue;
        sourceLine += values[2];
        sourceColumn += values[3];
        found.push([sourceLine, sourceColumn, scriptLine, scriptColumn]);
      }
    });
  return found.sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3]);
}

const starts = text => {
  const at = [0];
  for (let index = text.indexOf('\n'); index >= 0; index = text.indexOf('\n', index + 1)) at.push(index + 1);
  return at;
};
/** The last entry of an ordered list that `isBefore` holds for, or -1. */
function lastOf(list, isBefore) {
  let low = -1,
    high = list.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (isBefore(list[middle])) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The functions of a script as [start, start of the body, end], each after those around it. */
function functionsOf(ts, text) {
  const file = ts.createSourceFile('script.js', text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS),
    found = [];
  (function walk(node) {
    if (node.body && ts.isFunctionLike(node)) found.push([node.getStart(file), node.body.getStart(file), node.end]);
    ts.forEachChild(node, walk);
  })(file);
  return found;
}

const wordAt = (text, at) => /^[\w$]+/.exec(text.slice(at, at + 40))?.[0];
/**
 * How many lines stand before the text that a map speaks of. A port puts helpers before some scripts and leaves their
 * maps alone. With the right number, the names of the source stand in the script where the map says.
 */
function linesBefore(mappings, { source, lines, text, scriptLines }) {
  const named = mappings.filter(([line, column]) => wordAt(source, lines[line] + column)).slice(0, 400),
    most = scriptLines.length - 1 - Math.max(0, ...mappings.map(one => one[2]));
  const fits = shift =>
    named.filter(
      ([line, column, at, from]) =>
        wordAt(source, lines[line] + column) === wordAt(text, scriptLines[at + shift] + from)
    ).length;
  let best = 0,
    found = -1;
  for (let shift = 0; shift <= Math.min(most, 40); shift++) {
    const count = fits(shift);
    if (count > found) [best, found] = [shift, count];
  }
  return best;
}

const holds = ({ startOffset, endOffset }, place) => startOffset <= place && place < endOffset;
const smallest = (ranges, place) =>
  ranges
    .filter(range => holds(range, place))
    .reduce(
      (best, one) => (best && best.endOffset - best.startOffset < one.endOffset - one.startOffset ? best : one),
      undefined
    );

/**
 * `script` is one compiled source with its map, or with the `mappings` that would stand in one. `source` is the text it
 * was compiled from, and `runs` what the browser counted for it, once for each time a page was loaded. The answer takes an offset in the source and says whether that
 * place ran, or nothing when no count speaks of it. Its `by` says in which of the runs it did, by their `names`.
 */
export function createRunCheck({ ts, script, source, runs, names = [] }) {
  const mappings = script.mappings ?? readMappings(script.map),
    lines = starts(source),
    scriptLines = starts(script.text),
    functions = functionsOf(ts, script.text),
    shift = linesBefore(mappings, { source, lines, text: script.text, scriptLines });
  /** Whether a place ran while one page was open. */
  function ranIn(counted, place) {
    const around = functions.filter(([start, , end]) => start <= place && place < end).at(-1);
    // The browser says nothing of a function that it never prepared or has thrown away. What it says of the function
    // around that one holds for its text only.
    const own =
      around &&
      counted.find(
        ({ ranges: [whole] }) =>
          whole.endOffset === around[2] && whole.startOffset >= around[0] && whole.startOffset <= around[1]
      );
    const range = smallest(
      (own ? [own] : counted).flatMap(one => one.ranges),
      place
    );
    if (own || !around) return range && range.count > 0;
    return range?.count === 0 ? false : undefined;
  }
  const answersAt = offset => {
    const line = lastOf(lines, start => start <= offset),
      column = offset - lines[line],
      mapped = mappings[lastOf(mappings, one => one[0] < line || (one[0] === line && one[1] < column)) + 1];
    if (!mapped) return [];
    const place = scriptLines[mapped[2] + shift] + mapped[3];
    return runs.map(counted => ranIn(counted, place));
  };
  const check = offset => {
    const answers = answersAt(offset);
    return answers.includes(true) ? true : answers.includes(false) ? false : undefined;
  };
  check.by = offset => [...new Set(answersAt(offset).flatMap((ran, i) => (ran && names[i] ? [names[i]] : [])))];
  return check;
}

/** What the browser counted of one script, wherever the page holds its text, with offsets in that text. */
export const countsOf = (counted, text) =>
  counted.flatMap(({ source, functions }) => {
    const shift = source?.indexOf(text) ?? -1;
    if (shift < 0) return [];
    const move = range => ({ ...range, startOffset: range.startOffset - shift, endOffset: range.endOffset - shift });
    return [functions.map(one => ({ ranges: one.ranges.map(move) }))];
  });

/**
 * What ran of each script of a game, by the file of its source. A script has its compiled `text`, and `mappingsOf` leads
 * its source to that, if anything does. `counted` is what the browser counted for each of the steps files.
 */
export function checkRuns({ ts, owner, scripts }, counted) {
  const checks = new Map();
  for (const { file, text, mappingsOf } of scripts) {
    const told = text.trim() ? counted.map(one => ({ steps: one.steps, runs: countsOf(one.counted, text) })) : [],
      runs = told.flatMap(one => one.runs),
      source = runs.length ? fs.readFileSync(path.join(owner, file), 'utf8') : '',
      mappings = source && mappingsOf(source),
      names = told.flatMap(one => one.runs.map(() => one.steps));
    if (mappings) checks.set(file, createRunCheck({ ts, script: { text, mappings }, source, runs, names }));
  }
  return checks;
}
