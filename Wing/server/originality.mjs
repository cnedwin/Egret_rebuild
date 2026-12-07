// SPDX-License-Identifier: Apache-2.0
/**
 * Whether a game carries the names, characters and signature words of well-known games and franchises, read from the
 * words its players and its stores read: its tables (the strings among them), `release.json`, its design, its plan,
 * the labels and prompts of `wing.game.json`, the labels of `tuning.json` and the names of its asset files. A poetry
 * deckbuilder had scored with "mult", the wording of Balatro, though its task said to take no words of another game.
 *
 * The names and terms are data, in both languages (`originality-terms.json`). A strong term is flagged wherever it
 * stands. A weak term is an ordinary word as well, as "joker" is a playing card: it counts only beside a strong term of
 * its franchise, or when enough of the franchise's weak terms stand together, and only in the context the data names
 * (a card game for Balatro's). Words of two languages that say the same count once. English terms match as words,
 * with their accents folded and a plural `s`; Chinese terms match where they stand. The findings are advice: Wing
 * reports them to the creator and to the consistency reviewer, and the task asks the agent to avoid them.
 */
import fs from 'node:fs';
import path from 'node:path';

/** The data of the names and terms Wing looks for. */
export const ORIGINALITY_TERMS_FILE = path.join(import.meta.dirname, 'originality-terms.json');

/** At most this many places are kept for each term found. */
const PLACES_PER_TERM = 3;

/** Text as it is matched: accents folded (`Pokémon` reads as `Pokemon`) and full-width forms made plain. */
export function foldText(text) {
  return String(text ?? '')
    .normalize('NFKD')
    .replace(/\p{M}/gu, '');
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a term is written in Chinese characters, and so matched where it stands rather than as a word. */
const HAN = /\p{Script=Han}/u;

/**
 * The regular expression source of a term: a space or a hyphen in it may be written as a space, a hyphen, an
 * underscore or nothing, `×` as `x` or `*`, and an apostrophe either way. An English term stands as a word and may
 * take a plural `s`.
 */
function termParts(term) {
  const folded = foldText(term);
  const body = escapeRegExp(folded)
    .replace(/\s*×\s*/g, '\u0000')
    .replace(/\s+|-/g, '[\\s_-]*')
    .replace(/'/g, "['’]?")
    .replace(/\u0000/g, '\\s*[x×*✕]\\s*');
  if (HAN.test(folded)) return { body, word: false };
  return { body: body + (/[a-z]$/i.test(folded) ? '(?:e?s)?' : ''), word: true };
}

/** Where a word may begin and end: not beside a letter or a digit. */
const WORD_START = '(?<![\\p{L}\\p{N}])';
const WORD_END = '(?![\\p{L}\\p{N}])';

function termSource(term) {
  const { body, word } = termParts(term);
  return word ? `${WORD_START}${body}${WORD_END}` : body;
}

/** A term of the data as Wing uses it: a string, or `{ term, case, not }`. */
function readTerm(entry) {
  if (typeof entry === 'string') return { term: entry, caseSensitive: false, not: [] };
  return {
    term: String(entry?.term ?? ''),
    caseSensitive: entry?.case === true,
    not: Array.isArray(entry?.not) ? entry.not.map(foldText) : []
  };
}

let compiled = null;

/**
 * The data, compiled once: every term with the franchise it belongs to, its kind (`strong`, `weak` or `together`)
 * and its concept, and one expression for each of case-sensitive and case-blind terms, the longest first.
 */
export function originalityTerms(file = ORIGINALITY_TERMS_FILE) {
  if (compiled?.file === file) return compiled;
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const terms = [];
  const add = (entry, franchise, kind, concept) => {
    const read = readTerm(entry);
    if (!read.term.trim()) return;
    const parts = termParts(read.term);
    terms.push({
      ...read,
      ...parts,
      franchise: franchise.id,
      kind,
      concept,
      exact: new RegExp(`^(?:${termSource(read.term)})$`, read.caseSensitive ? 'u' : 'iu')
    });
  };
  const franchises = (Array.isArray(data.franchises) ? data.franchises : []).map(franchise => ({
    id: String(franchise.id),
    name: { en: String(franchise.name?.en ?? franchise.id), zh: String(franchise.name?.zh ?? franchise.id) },
    cluster: Number.isInteger(franchise.cluster) ? franchise.cluster : 2,
    context: typeof franchise.context === 'string' ? franchise.context : '',
    groups: Array.isArray(franchise.together) ? franchise.together.length : 0,
    raw: franchise
  }));
  for (const franchise of franchises) {
    const { raw } = franchise;
    for (const entry of raw.strong ?? []) add(entry, franchise, 'strong', '');
    (raw.weak ?? []).forEach((entry, at) => {
      for (const one of Array.isArray(entry) ? entry : [entry]) add(one, franchise, 'weak', `weak-${at}`);
    });
    (raw.together ?? []).forEach((group, at) => {
      group.forEach((concept, part) => {
        for (const one of Array.isArray(concept) ? concept : [concept]) {
          add(one, franchise, 'together', `together-${at}-${part}`);
        }
      });
    });
    delete franchise.raw;
  }
  const contexts = Object.fromEntries(
    Object.entries(data.contexts ?? {}).map(([id, cues]) => [
      id,
      new RegExp((Array.isArray(cues) ? cues : []).map(cue => termSource(cue)).join('|') || '(?!)', 'iu')
    ])
  );
  // The words share one test of where a word begins and ends, which a scan tries far more cheaply than one per term.
  const joined = list => {
    if (!list.length) return null;
    const alternatives = word =>
      [...list]
        .filter(term => term.word === word)
        .sort((a, b) => b.term.length - a.term.length)
        .map(term => term.body)
        .join('|');
    const words = alternatives(true);
    const han = alternatives(false);
    return new RegExp(
      [words ? `${WORD_START}(?:${words})${WORD_END}` : '', han ? `(?:${han})` : ''].filter(Boolean).join('|'),
      list[0].caseSensitive ? 'gu' : 'giu'
    );
  };
  compiled = {
    file,
    franchises,
    terms,
    contexts,
    blind: joined(terms.filter(term => !term.caseSensitive)),
    sensitive: joined(terms.filter(term => term.caseSensitive))
  };
  return compiled;
}

/** Whether a match at `at` of `text` lies inside one of the longer words its term is only a part of. */
function insideLonger(text, at, found, not) {
  const word = found.toLowerCase();
  return not.some(longer => {
    const inner = longer.toLowerCase().indexOf(word);
    return (
      inner >= 0 &&
      at >= inner &&
      text.slice(at - inner, at - inner + longer.length).toLowerCase() === longer.toLowerCase()
    );
  });
}

/**
 * The names and terms of other games that `units` hold, each unit `{ where, text }`: one entry for each franchise
 * found, `{ id, name, terms: [{ term, kind, found, where: [...] }] }`, the strongest evidence first. Weak terms count
 * only as the data says (see the module's description).
 */
export function findOriginalityHits(units, { file } = {}) {
  const data = originalityTerms(file);
  const separator = '\n\u0001\n';
  const starts = [];
  let text = '';
  for (const unit of units) {
    starts.push(text.length);
    text += foldText(unit.text) + separator;
  }
  const unitAt = index => {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= index) low = middle;
      else high = middle - 1;
    }
    return units[low];
  };
  const hits = [];
  for (const expression of [data.blind, data.sensitive]) {
    if (!expression) continue;
    expression.lastIndex = 0;
    for (const match of text.matchAll(expression)) {
      const found = match[0];
      const unit = unitAt(match.index);
      for (const term of data.terms) {
        if (!term.exact.test(found)) continue;
        if (term.not.length && insideLonger(text, match.index, found, term.not)) continue;
        hits.push({ term, found, where: unit.where });
      }
    }
  }
  const cues = Object.fromEntries(Object.entries(data.contexts).map(([id, cue]) => [id, cue.test(text)]));
  const result = [];
  for (const franchise of data.franchises) {
    const own = hits.filter(hit => hit.term.franchise === franchise.id);
    if (!own.length) continue;
    const strong = own.filter(hit => hit.term.kind === 'strong');
    // A group of `together` counts when each of its concepts is there.
    const concepts = new Set(own.filter(hit => hit.term.kind === 'together').map(hit => hit.term.concept));
    const groups = new Set();
    for (let at = 0; at < franchise.groups; at++) {
      const parts = [...data.terms]
        .filter(term => term.franchise === franchise.id && term.concept.startsWith(`together-${at}-`))
        .map(term => term.concept);
      if (parts.length && [...new Set(parts)].every(part => concepts.has(part))) groups.add(at);
    }
    const together = own.filter(
      hit => hit.term.kind === 'together' && groups.has(Number(hit.term.concept.split('-')[1]))
    );
    const inContext = !franchise.context || cues[franchise.context];
    const weak = inContext ? own.filter(hit => hit.term.kind === 'weak') : [];
    const weakConcepts = new Set(weak.map(hit => hit.term.concept));
    const signal = strong.length > 0 || together.length > 0;
    const counted = signal
      ? [...strong, ...together, ...weak]
      : franchise.cluster > 0 && weakConcepts.size >= franchise.cluster
        ? weak
        : [];
    if (!counted.length) continue;
    const terms = new Map();
    for (const hit of counted) {
      const key = `${hit.term.kind}:${hit.term.term.toLowerCase()}`;
      const entry = terms.get(key) ?? { term: hit.term.term, kind: hit.term.kind, found: hit.found, where: [] };
      if (!entry.where.includes(hit.where) && entry.where.length < PLACES_PER_TERM) entry.where.push(hit.where);
      entry.count = (entry.count ?? 0) + 1;
      terms.set(key, entry);
    }
    const rank = { strong: 0, together: 1, weak: 2 };
    result.push({
      id: franchise.id,
      name: franchise.name,
      terms: [...terms.values()].sort((a, b) => rank[a.kind] - rank[b.kind] || b.count - a.count)
    });
  }
  return result.sort((a, b) => b.terms.length - a.terms.length);
}

function readJson(file) {
  try {
    const text = fs.readFileSync(file, 'utf8');
    return JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return undefined;
  }
}

/** Every string a JSON value holds, each with its path, leaving out the fields named in `skip`. */
function stringsOf(value, where, skip = new Set(), found = []) {
  if (typeof value === 'string') {
    if (value.trim()) found.push({ where, text: value });
  } else if (Array.isArray(value)) {
    value.forEach((item, at) => {
      const id = item && typeof item === 'object' && typeof item.id === 'string' ? item.id : String(at);
      stringsOf(item, `${where}[${id}]`, skip, found);
    });
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (!skip.has(key)) stringsOf(item, where ? `${where}.${key}` : key, skip, found);
    }
  }
  return found;
}

/** The files under `sub` of `dir`, as paths from `dir` with forward slashes. */
function filesUnder(dir, sub) {
  const root = path.join(dir, sub);
  if (!fs.existsSync(root)) return [];
  return fs
    .readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry =>
      path
        .relative(dir, path.join(entry.parentPath ?? entry.path, entry.name))
        .split(path.sep)
        .join('/')
    )
    .sort();
}

/**
 * The words of the game in `dir` that players, stores and the creator read, as units `{ where, text }`: each string of
 * its tables, `release.json`, `plan.json` and `wing.game.json` (its addresses left out), each label of `tuning.json`,
 * each line of its design, and the name of each asset file, its words parted where its case changes.
 */
export function originalityUnits(dir) {
  const units = [];
  const tables = readJson(path.join(dir, 'tables.json'));
  if (tables && typeof tables === 'object') {
    for (const [id, table] of Object.entries(tables)) {
      const rows = Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : [];
      if (typeof table?.label === 'string') units.push({ where: `tables.json ${id}.label`, text: table.label });
      rows.forEach((row, at) => {
        const name = row && typeof row === 'object' && row.id !== undefined ? String(row.id) : String(at);
        units.push(...stringsOf(row, `tables.json ${id}/${name}`));
      });
    }
  }
  const addresses = new Set(['url', 'file', 'glbUrl', 'previewUrl', 'storeUrl', 'analyticsUrl']);
  for (const name of ['release.json', 'plan.json', 'wing.game.json']) {
    const read = readJson(path.join(dir, name));
    if (read && typeof read === 'object')
      units.push(...stringsOf(read, '', addresses).map(unit => ({ ...unit, where: `${name} ${unit.where}` })));
  }
  const tuning = readJson(path.join(dir, 'tuning.json'));
  for (const parameter of Array.isArray(tuning?.parameters) ? tuning.parameters : []) {
    for (const field of ['label', 'group']) {
      if (typeof parameter?.[field] === 'string')
        units.push({ where: `tuning.json ${parameter.key}.${field}`, text: parameter[field] });
    }
  }
  for (const name of ['design.md', 'design.zh-CN.md']) {
    const file = path.join(dir, name);
    if (!fs.existsSync(file)) continue;
    fs.readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .forEach((line, at) => {
        if (line.trim()) units.push({ where: `${name}:${at + 1}`, text: line });
      });
  }
  for (const name of filesUnder(dir, 'assets')) {
    units.push({ where: name, text: name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[/._]/g, ' ') });
  }
  return units;
}

/** The names and terms of other games the game in `dir` carries (`findOriginalityHits`). */
export function originalityHits(dir, options = {}) {
  return findOriginalityHits(originalityUnits(dir), options);
}

/** The hits as lines for the agent and the reviewer: each franchise with its terms and where each stands. */
export function originalityLines(hits) {
  return hits.map(
    hit =>
      `${hit.name.en} (${hit.name.zh}): ${hit.terms
        .map(term => `"${term.found}" in ${term.where.join(', ')}${term.count > term.where.length ? ' and more' : ''}`)
        .join('; ')}`
  );
}

/** What the task tells the agent of the names and words it may not take. */
export function originalitySection(file) {
  const names = originalityTerms(file).franchises.map(franchise => franchise.name.en);
  return `## Its own names and words

The game's names, characters, places and words, and the names of its mechanics, are its own. Take none from another
game, film or book, not even as a nod or a joke: not their titles, their characters, their places or their signature
words, in the strings and tables, design.md, plan.json, release.json, wing.game.json's labels and prompts or the names
of files. Wing looks for those of ${names.slice(0, -1).join(', ')} and ${names.at(-1)}, among others, and tells the
creator where it found them. A card game scores in words of its own world, not with Balatro's "mult" or "chips × mult",
its jokers, antes and blinds, or its tarot, planet and spectral cards; a multiplier is a "multiplier" or 倍率. History,
legend and the public domain are free to use.
`;
}
