// SPDX-License-Identifier: Apache-2.0
// A public name that a change adds reaches the agents that write games only through what the engine ships for them:
// the guide's cards and llms.txt. This check fails when a change adds a public name, or announces a changed default,
// that neither names, unless guide/api-name-waivers.json lists it with a one-line reason.
//
//   node tools/check-agent-names.mjs [--base <commit>]
//
// The added names are those of tools/check-api-compatibility.mjs, against the same base: --base, else
// EGRET_METADATA_BASE, else the merge base of HEAD and origin/main. A member of an export that the change adds goes
// with its export. The changed defaults are the `changed` lists of the waiting changelog entries. A card names a name
// in its triggers or body, written whole: `createFoo`, or `Name.member` with the first part in any case, so
// `scope.forget` names `Scope.forget`. The rules are in knowledge-base/en/docs/version-and-deprecation-policy.md.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apiName, checkApiCompatibility } from './check-api-compatibility.mjs';
import { readChanges } from './changelog.mjs';
import { loadCards } from './egret-guide.mjs';
import { samePhysicalPath } from './lib/file-identity.mjs';

const repository = fileURLToPath(new URL('..', import.meta.url));
export const WAIVERS = 'guide/api-name-waivers.json';
const REASON_LIMIT = 200;

/** What an agent reads of the engine: the triggers and body of every card, and llms.txt. */
export function agentText(root = repository) {
  const cards = loadCards(path.join(root, 'guide'));
  return [
    ...cards.map(card => card.triggers.join('\n') + '\n' + card.body),
    fs.readFileSync(path.join(root, 'llms.txt'), 'utf8')
  ].join('\n');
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

/** The whole check for one tree, against the base of tools/check-api-compatibility.mjs. */
export function checkAgentNames({ root = repository, base } = {}) {
  const changes = readChanges(root);
  const compatibility = checkApiCompatibility({ root, base, changes });
  const names = namesToTell(compatibility.comparison.added, changes);
  return {
    base: compatibility.base,
    unchanged: compatibility.unchanged,
    names,
    ...judgeAgentNames({ names, text: agentText(root), waivers: readWaivers(root) })
  };
}

if (process.argv[1] && samePhysicalPath(path.resolve(process.argv[1]), fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  if (!(args.length === 0 || (args.length === 2 && args[0] === '--base' && args[1])))
    throw new TypeError('Usage: node tools/check-agent-names.mjs [--base <commit>]');
  const result = checkAgentNames({ base: args[1] });
  const against = result.base.commit.slice(0, 12) + ' (' + result.base.named + ')';
  for (const item of result.unnamed)
    console.error(
      'NOT TOLD ' +
        item.name +
        ' (' +
        item.entries.join(', ') +
        '): name it in a card under guide/cards or in llms.txt, or list it in ' +
        WAIVERS +
        ' with a one-line reason.'
    );
  for (const name of result.needless)
    console.error('NEEDLESS WAIVER ' + name + ': a card or llms.txt names it; remove it from ' + WAIVERS + '.');
  if (result.unnamed.length || result.needless.length) {
    console.error(
      'Agent names FAILED against ' + against + '. See knowledge-base/en/docs/version-and-deprecation-policy.md.'
    );
    process.exit(1);
  }
  console.log(
    'Agent names PASS against ' +
      against +
      ': ' +
      result.names.length +
      ' added or changed name(s), each named by a card, llms.txt or a waiver.'
  );
}
