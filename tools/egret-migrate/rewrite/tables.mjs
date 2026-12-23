// SPDX-License-Identifier: Apache-2.0
/**
 * Turns the data files of a classic game into tables that Wing edits, and writes the code that reads them back in the
 * shape the rules of the game always used. What is no list of rows becomes a module of its own.
 */

import { KEYWORDS } from './views.mjs';

const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const upper = word => word[0].toUpperCase() + word.slice(1);
/** `lang_zh_json` is called `langZh` in code. */
export const wordOf = name => {
  const made = name
    .replace(/_(?:json|txt|xml|fnt)$/i, '')
    .replace(/[^\p{L}\p{N}]+(\p{L}|\p{N})?/gu, (_, next) => (next ?? '').toUpperCase());
  return (/^[\p{L}_$]/u.test(made) ? made : `data${made}`).replace(/^./u, one => one.toLowerCase());
};
const singular = word =>
  word
    .replace(/ies$/, 'y')
    .replace(/(?<=[sxz]|ch|sh)es$/, '')
    .replace(/(?<=[^s])s$/, '');

const keyText = key =>
  /^[A-Za-z_$][\w$]*$/.test(key) ? key : `'${key.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;

/** A value of a data file as code. Short lists and objects stand on one line. */
export function valueText(value, indent = '') {
  if (typeof value === 'string')
    return `'${value
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/\n/g, '\\n')
      .replace(/\r/g, '\\r')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029')}'`;
  if (value === null || typeof value !== 'object') return Object.is(value, -0) ? '-0' : String(value);
  const list = Array.isArray(value),
    open = list ? '[' : '{',
    close = list ? ']' : '}',
    parts = list
      ? value.map(one => valueText(one, `${indent}  `))
      : Object.entries(value).map(([key, one]) => `${keyText(key)}: ${valueText(one, `${indent}  `)}`);
  if (!parts.length) return open + close;
  const line = list ? `[${parts.join(', ')}]` : `{ ${parts.join(', ')} }`;
  if (!line.includes('\n') && line.length + indent.length <= 110) return line;
  return `${open}\n${parts.map(one => `${indent}  ${one}`).join(',\n')}\n${indent}${close}`;
}

/** The TypeScript type of the values that stand at one place. */
export function typeText(values, indent = '') {
  const kinds = new Set();
  const records = values.filter(isRecord),
    lists = values.filter(Array.isArray);
  for (const value of values)
    if (value === null || typeof value !== 'object') kinds.add(value === null ? 'null' : typeof value);
  if (lists.length) {
    const inner = lists.flat();
    const type = inner.length ? typeText(inner, indent) : 'unknown';
    kinds.add(/[|&]/.test(type.replace(/\{[\s\S]*\}/, '')) ? `(${type})[]` : `${type}[]`);
  }
  if (records.length) kinds.add(shapeText(records, indent));
  return [...kinds].join(' | ') || 'unknown';
}

/** An object as many keys as rows is a dictionary; any other is a record whose fields have names. */
function shapeText(records, indent) {
  const keys = new Map();
  for (const one of records) for (const key of Object.keys(one)) keys.set(key, (keys.get(key) ?? 0) + 1);
  if (records.length === 1 && isDictionary(records[0]))
    return `Record<string, ${typeText(Object.values(records[0]), indent)}>`;
  const lines = [...keys].map(
    ([key, times]) =>
      `${indent}  ${keyText(key)}${times < records.length ? '?' : ''}: ${typeText(
        records.filter(one => Object.hasOwn(one, key)).map(one => one[key]),
        `${indent}  `
      )};`
  );
  return lines.length ? `{\n${lines.join('\n')}\n${indent}}` : 'Record<string, never>';
}

/** Whether the values of an object are things of one kind, each under its name. */
function isDictionary(value) {
  const all = Object.values(value);
  if (all.length < 2) return false;
  if (all.every(isRecord)) {
    const names = all.map(one => Object.keys(one)),
      common = names[0].filter(key => names.every(list => list.includes(key)));
    return common.length > 0 && common.length >= Math.max(...names.map(list => list.length)) / 3;
  }
  return false;
}
const isWords = value =>
  isRecord(value) && Object.keys(value).length >= 2 && Object.values(value).every(one => typeof one === 'string');

/** What Wing keeps in a table: numbers it can write again without loss, and no name that would set a prototype. */
const portable = value =>
  typeof value === 'number'
    ? Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))
    : !value ||
      typeof value !== 'object' ||
      (!Object.hasOwn(value, '__proto__') && Object.values(value).every(portable));

/** The languages of a game stand in files of the same keys, such as `lang_zh` and `lang_en`: one table holds them all. */
function wordFamilies(files) {
  const families = [];
  for (const one of files.filter(({ value }) => isWords(value))) {
    const stem = one.word.replace(/(?:[A-Z][a-z]*|\d+)$/, ''),
      keys = Object.keys(one.value);
    const family = families.find(
      other =>
        other.stem === stem &&
        stem &&
        keys.filter(key => other.keys.has(key)).length >= Math.min(keys.length, other.keys.size) * 0.6
    );
    if (family) family.files.push(one), keys.forEach(key => family.keys.add(key));
    else families.push({ stem, keys: new Set(keys), files: [one] });
  }
  return families;
}

/**
 * `files` are `{ name, value }`, the name being that of the resource. Gives back the tables, the modules for the rest,
 * and last the text of `src/data/config.ts`, whose `readConfig(wing)` answers `{ [name]: value }` as the files held them.
 * `freePlace(file)` tells where a module may stand beside what is there already.
 */
export function toTables(files, { folder = 'src/data', freePlace = file => file } = {}) {
  const taken = new Set([...KEYWORDS, 'config', 'keyed', 'words', 'wing', 'readConfig']),
    claim = wanted => {
      let word = wanted;
      while (taken.has(word)) word += '_';
      taken.add(word);
      return word;
    },
    all = files.map(({ name, value }) => ({ name, value, word: claim(wordOf(name)) }));
  const tables = {},
    modules = [],
    types = [],
    reads = new Map(),
    helpers = new Set();
  const typeNames = new Set(['Config', 'Record', 'ReturnType', 'WingContext']);
  const typeName = word => {
    let made = upper(singular(word));
    while (typeNames.has(made)) made += 'Row';
    typeNames.add(made);
    return made;
  };
  const declare = (word, records) => {
    const name = typeName(word);
    types.push(`export interface ${name} ${shapeOf(records)}`);
    return name;
  };
  const shapeOf = records => {
    const text = shapeText(records.length === 1 ? [...records, ...records] : records, '');
    return text.startsWith('{') ? text : '{\n  [key: string]: unknown;\n}';
  };

  for (const { stem, files: family } of wordFamilies(all)) {
    if (!family.every(({ value }) => portable(value))) continue;
    const several = family.length > 1,
      column = one => {
        const made = several ? one.word.slice(stem.length).toLowerCase() : 'text';
        // One of the languages may go without a name, and a row has an `id` of its own.
        return /^(?:|id)$/.test(made) ? one.word : made;
      },
      // Wing knows a table of this name as the words of the game, and shows the one language or the other.
      isWords = several && !taken.has('strings') && family.every(one => /^(?:zh|en)$/.test(column(one))),
      table = !several
        ? family[0].word
        : isWords
          ? claim('strings')
          : family.some(one => one.word === stem)
            ? stem
            : claim(stem),
      keys = [...new Set(family.flatMap(({ value }) => Object.keys(value)))];
    tables[table] = keys.map(id => ({
      id,
      ...Object.fromEntries(
        family.filter(({ value }) => Object.hasOwn(value, id)).map(one => [column(one), one.value[id]])
      )
    }));
    helpers.add('words');
    for (const one of family) reads.set(one, `words(wing.table('${table}'), '${column(one)}')`);
  }
  for (const one of all) {
    if (reads.has(one)) continue;
    const { value, word } = one;
    if (portable(value) && Array.isArray(value) && value.length && value.every(isRecord)) {
      tables[word] = value;
      reads.set(one, `wing.table('${word}') as ${declare(word, value)}[]`);
      continue;
    }
    if (portable(value) && isRecord(value) && isDictionary(value)) {
      const rows = Object.values(value),
        key = rows.some(row => Object.hasOwn(row, 'id')) ? 'key' : 'id';
      if (!rows.some(row => Object.hasOwn(row, key))) {
        tables[word] = Object.entries(value).map(([id, row]) => ({ [key]: id, ...row }));
        helpers.add('keyed');
        reads.set(one, `keyed<${declare(word, rows)}>(wing.table('${word}')${key === 'id' ? '' : `, '${key}'`})`);
        continue;
      }
    }
    modules.push({
      path: `${freePlace(`${folder}/${word}`)}.ts`,
      name: word,
      text: `// Made from ${one.name} of the original.\nexport const ${word}: ${typeText([value])} = ${valueText(value)};\n`
    });
    reads.set(one, word);
  }

  const code = [
    '/**',
    ' * The data of the original game. Its rows are tables that a creator edits in Wing; what is no list of rows stands in',
    ' * files beside this one. `readConfig` gives it all in the shape that the rules of the game always read.',
    ' */',
    `import type { WingContext } from '@egret/wing/runtime';`,
    ...modules.map(({ path, name }) => `import { ${name} } from './${path.slice(folder.length + 1)}';`),
    '',
    ...types.flatMap(one => [one, '']),
    ...(helpers.has('keyed')
      ? [
          '/** Rows by their id, as the original kept them. */',
          "const keyed = <T>(rows: Record<string, unknown>[], key = 'id'): Record<string, T> =>",
          '  Object.fromEntries(rows.map(({ [key]: id, ...row }) => [String(id), row as T]));',
          ''
        ]
      : []),
    ...(helpers.has('words')
      ? [
          '/** One column of words by their id. A row that lacks a word in this column is left out. */',
          'const words = (rows: Record<string, string>[], column: string): Record<string, string> =>',
          '  Object.fromEntries(rows.filter(row => row[column] !== undefined).map(row => [row.id, row[column]]));',
          ''
        ]
      : []),
    'export function readConfig(wing: WingContext) {',
    ...(all.length
      ? ['  return {', all.map(one => `    ${keyText(one.name)}: ${reads.get(one)}`).join(',\n'), '  };']
      : ['  return {};']),
    '}',
    'export type Config = ReturnType<typeof readConfig>;',
    ''
  ].join('\n');
  return {
    tables,
    files: [
      ...modules.map(({ path, text }) => ({ path, text })),
      { path: `${freePlace(`${folder}/config`)}.ts`, text: code }
    ]
  };
}
