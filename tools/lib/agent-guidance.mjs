// SPDX-License-Identifier: Apache-2.0
// Public names, declared behaviour changes and the two ways an agent discovers them.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiName, CHANGELOGS } from '../changelog.mjs';
import { loadCards, parseCard, search } from '../egret-guide.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
export const WAIVERS = 'guide/api-name-waivers.json';
const REASON_LIMIT = 200;

/** What an agent reads of the engine: the triggers and body of every card, and llms.txt. */
export function agentText(root = repository) {
  return combinedText(loadCards(path.join(root, 'guide')), fs.readFileSync(path.join(root, 'llms.txt'), 'utf8'));
}

function combinedText(cards, llms) {
  return [...cards.map(card => card.triggers.join('\n') + '\n' + card.body), llms].join('\n');
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a text names `name` whole: an export as written, a member as `Name.member` with the first part in any case. */
export function namedIn(text, name) {
  const dot = name.indexOf('.');
  const pattern =
    dot < 0
      ? new RegExp('(?<![\\w$])' + escape(name) + '(?![\\w$])')
      : new RegExp(
          '(?<![\\w$])(?i:' + escape(name.slice(0, dot)) + ')\\.' + escape(name.slice(dot + 1)) + '(?![\\w$])'
        );
  return pattern.test(text);
}

/**
 * The names an agent has to be told of, `{ name, entries }`, in the order given: each added export and each added
 * member of an export the base had, and each changed default the waiting entries list. A name added to several entries
 * is told once.
 */
export function namesToTell(added, changes = []) {
  const fresh = new Set(added.filter(item => item.member === null).map(item => item.entry + '|' + item.name));
  const found = new Map();
  const tell = (name, entry) => found.set(name, [...new Set([...(found.get(name) ?? []), entry])].sort());
  for (const item of added)
    if (item.member === null || !fresh.has(item.entry + '|' + item.name)) tell(apiName(item), item.entry);
  for (const change of changes) for (const item of change.changed ?? []) tell(item.name, item.entry);
  return [...found].map(([name, entries]) => ({ name, entries }));
}

/** The waivers of guide/api-name-waivers.json, `{ name, reason }`. Throws on a malformed file; none when it is absent. */
export function readWaivers(root = repository) {
  const file = path.join(root, WAIVERS);
  if (!fs.existsSync(file)) return [];
  const fail = reason => {
    throw new Error(WAIVERS + ': ' + reason);
  };
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    fail('is not JSON: ' + error.message);
  }
  if (
    data === null ||
    typeof data !== 'object' ||
    Object.keys(data).sort().join(',') !== 'schemaVersion,waivers' ||
    data.schemaVersion !== 1 ||
    !Array.isArray(data.waivers)
  )
    fail('has exactly schemaVersion 1 and a list of waivers');
  const seen = new Set();
  data.waivers.forEach((waiver, index) => {
    const at = 'waivers[' + index + ']';
    if (waiver === null || typeof waiver !== 'object' || Object.keys(waiver).sort().join(',') !== 'name,reason')
      fail(at + ' has exactly name and reason');
    if (typeof waiver.name !== 'string' || !/^[A-Za-z_$][\w$]*(?:\.[^\s`.][^\s`]*)?$/.test(waiver.name))
      fail(at + '.name is a public name or Name.member, written without backticks');
    if (
      typeof waiver.reason !== 'string' ||
      waiver.reason.trim() !== waiver.reason ||
      waiver.reason === '' ||
      /[\r\n]/.test(waiver.reason) ||
      waiver.reason.length > REASON_LIMIT
    )
      fail(at + '.reason is one line of words, at most ' + REASON_LIMIT + ' characters');
    if (seen.has(waiver.name)) fail(at + ' repeats ' + waiver.name);
    seen.add(waiver.name);
  });
  return data.waivers;
}

/**
 * The names no card and no llms.txt names and no waiver lists, and the waivers of names that a card or llms.txt
 * names already, which are to be removed.
 */
export function judgeAgentNames({ names, text, waivers }) {
  const waived = new Set(waivers.map(waiver => waiver.name));
  return {
    unnamed: names.filter(item => !waived.has(item.name) && !namedIn(text, item.name)),
    needless: waivers.filter(waiver => namedIn(text, waiver.name)).map(waiver => waiver.name)
  };
}

// Compare pending entries and their folded form as one multiset. An old note moved into the
// changelog must neither excuse a later change nor force another edit to the guide.
export function newSignals(before, changes, folded) {
  const signals = (entries, text) => {
    const result = [];
    for (const entry of entries) {
      for (const { since, name, entry: path } of entry.changed ?? []) result.push({ since, name, entry: path });
      if (Array.isArray(entry.guide)) for (const card of entry.guide) result.push({ card });
      else if (entry.guide) for (const file of entry.guide.files) result.push({ file, internal: entry.guide.internal });
    }
    const blocks = text.replaceAll('\r\n', '\n').trimEnd().split(/\n\n+/);
    for (let i = 1; i < blocks.length; i++) {
      const heading = blocks[i - 1];
      if (heading !== '### Changed defaults' && heading !== '### Agent guidance') continue;
      for (const line of blocks[i].split('\n')) {
        const changed = /^- Changed in (\d+\.\d+\.\d+): the default of `([^`]+)` from `([^`]+)`\.$/.exec(line);
        const card = /^- Agent guide card `([a-z0-9-]+)`$/.exec(line);
        const internal = /^- Internal change to `([^`]+)` · (.+)$/.exec(line);
        if (changed && heading === '### Changed defaults')
          result.push({ since: changed[1], name: changed[2], entry: changed[3] });
        else if (card && heading === '### Agent guidance') result.push({ card: card[1] });
        else if (internal && heading === '### Agent guidance')
          result.push({ file: internal[1], internal: internal[2] });
        else throw new Error('Unexpected folded guide record: ' + line);
      }
    }
    return result;
  };
  const base = [];
  for (const [file, text] of before) if (/^changes\/[^/]+\.json$/.test(file)) base.push(JSON.parse(text));
  const counts = new Map();
  for (const signal of signals(base, before.get(CHANGELOGS.en) ?? '')) {
    const key = JSON.stringify(signal);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return signals(changes, folded).filter(signal => {
    const key = JSON.stringify(signal);
    if (!counts.get(key)) return true;
    counts.set(key, counts.get(key) - 1);
    return false;
  });
}

// Do not count front matter, invisible comments, moved lines or whitespace-only edits.
function freshLines(text, old, index = false) {
  const lines = value => {
    const visible = value.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
    let fence;
    const prose = visible.split(/\r?\n/).filter(line => {
      if (!index) return true;
      const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
      if (fence) {
        if (marker?.startsWith(fence) && line.trim() === marker) fence = undefined;
        return false;
      }
      fence = marker;
      return !marker && !/^(?:    |\t)/.test(line);
    });
    return prose.map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
  };
  const previous = new Set(lines(old));
  return lines(text)
    .filter(line => !previous.has(line))
    .join('\n');
}

// Versions, entry paths and topic ids have boundaries other than JavaScript identifiers.
const tokenIn = (text, token) => new RegExp('(?<![\\w@./-])' + escape(token) + '(?![\\w/-]|\\.[\\w])').test(text);

/** Every public change needs a new route in llms.txt to a topic that actually teaches it. */
export function judgeUpdates({ cards, llms, before, names, signals, sources, release }) {
  const problems = [];
  const index = freshLines(llms, before.get('llms.txt') ?? '', true);
  const routeText = index.replace(/(`+)([^\n]*?)\1/g, (_, ticks, content) => content.replace(/[\[\]()]/g, ' '));
  const linked = new Set(
    [...routeText.matchAll(/(?<![!\\])\[[^\]\n]+\]\((guide\/cards\/[a-z0-9-]+\/[a-z0-9-]+\.txt)\)/g)].map(
      match => match[1]
    )
  );
  const updates = new Map();
  const topics = new Set();
  for (const card of cards) {
    const file = 'guide/' + card.file;
    const old = before.get(file);
    const body = freshLines(card.body, old ? parseCard(old, file).body : '');
    if (!body) continue;
    updates.set(card.id, body);
    if (linked.has(file) && !card.file.startsWith('cards/changes/')) topics.add(card.id);
  }
  const routes = [];
  for (const { name } of names) {
    const matches = cards.filter(
      card =>
        !card.file.startsWith('cards/changes/') &&
        (name.startsWith('@') ? tokenIn : namedIn)(updates.get(card.id) ?? '', name)
    );
    if (!matches.length)
      problems.push(name + ': teach this name in new topic text under guide/cards and link it from llms.txt.');
    else if (!matches.some(card => topics.has(card.id)))
      problems.push(name + ': update llms.txt with a link to guide/' + matches[0].file + '.');
    else routes.push(matches.filter(card => topics.has(card.id)).map(card => card.id));
  }
  for (const { card } of signals) {
    if (card && !topics.has(card)) problems.push(card + ': update this topic body and its link in llms.txt.');
    if (card) routes.push([card]);
  }
  const internal = new Set(signals.filter(item => item.internal).map(item => item.file));
  const uncovered = sources.find(file => !internal.has(file));
  const required = names.length || routes.length || uncovered || (sources.length && topics.size);
  if (required && !topics.size && !problems.length)
    problems.push(
      uncovered +
        ': update a topic card and its llms.txt link. For internal work only, give guide.files and guide.internal in a new changes/*.json entry.'
    );
  if (release && required) {
    const version = release.slice(1);
    if (!tokenIn(index, version)) problems.push('Mention ' + version + ' in the new llms.txt guidance.');
    const summary = search(cards, version)[0]?.card;
    const queries = ['what changed in ' + version, version + ' 新增了哪些 API'];
    const body = updates.get(summary?.id) ?? '';
    if (!routes.length) routes.push([...topics]);
    if (
      summary?.id !== 'changed-in-' + version.split('.').slice(0, 2).join('-') ||
      !summary.file.startsWith('cards/changes/') ||
      queries.some(query => search(cards, query)[0]?.card !== summary) ||
      !summary.triggers.includes(version) ||
      !tokenIn(body, version) ||
      routes.some(group => !group.some(id => tokenIn(body, id)))
    )
      problems.push(
        'Update guide/cards/changes with ' +
          version +
          ' as a trigger and in the body, pointing to the updated topic by id.'
      );
  }
  return problems;
}

export function checkUpdates(root, compatibility, changes, { before, sources }, release) {
  const cards = loadCards(path.join(root, 'guide'));
  const llms = fs.readFileSync(path.join(root, 'llms.txt'), 'utf8');
  const signals = newSignals(before, changes, fs.readFileSync(path.join(root, CHANGELOGS.en), 'utf8'));
  const added = compatibility.comparison.added;
  const names = namesToTell(added, [{ changed: signals.filter(item => item.name) }]);
  const waivers = readWaivers(root);
  const waived = new Set(waivers.map(item => item.name));
  const required = names.filter(item => !waived.has(item.name));
  for (const entry of compatibility.addedEntries ?? []) required.push({ name: entry });
  const problems = judgeUpdates({ cards, llms, before, names: required, signals, sources, release });
  return {
    base: compatibility.base,
    unchanged: compatibility.unchanged,
    names,
    problems,
    ...judgeAgentNames({ names: namesToTell(added, changes), text: combinedText(cards, llms), waivers })
  };
}

export function reportUpdates(result) {
  const against = result.base.commit.slice(0, 12) + ' (' + result.base.named + ')';
  for (const item of result.unnamed)
    console.error(
      'NOT TOLD ' +
        item.name +
        ' (' +
        item.entries.join(', ') +
        '): update the linked topic or give a reason in ' +
        WAIVERS +
        '.'
    );
  for (const name of result.needless) console.error('NEEDLESS WAIVER ' + name + ': remove it from ' + WAIVERS + '.');
  for (const problem of result.problems) console.error('GUIDE UPDATE ' + problem);
  const ok = !result.unnamed.length && !result.needless.length && !result.problems.length;
  console.log(
    'Agent guidance ' +
      (ok ? 'PASS' : 'FAILED') +
      ' against ' +
      against +
      ' for ' +
      result.names.length +
      ' new or changed name(s).'
  );
  return ok;
}
