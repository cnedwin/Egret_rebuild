// SPDX-License-Identifier: Apache-2.0
// Compare the game's authored inputs with the installed Wing examples. Never run
// project code or read build outputs, the shared player, certificates or saves.
import { createHash } from 'node:crypto';
import { constants, promises as fs } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';

const metadata = new Set([
  'release.json',
  'wing.project.json',
  'wing.game.json',
  'tables.json',
  'slots.json',
  'layout.json'
]);
const shared = new Set(['node_modules', 'vendor', 'engine', 'runtime', 'dist', 'build', 'kit', 'tests']);
const levelTable =
  /^(levels?|maps?|stages?|encounters?|waves?|bosses|chapters|arenas|tracks|cups|acts|orders|boardLayouts|routes|missions)$/i;
const media = /\.(png|jpe?g|webp|svg|avif|gif|glb|gltf|wav|ogg|mp3|m4a|aac)$/i;
const ui = /^src\/(scenes|views|ui|screens|hud)\/|(?:hud|screen|layout|view|interface|menu|widget)[^/]*\.[cm]?[jt]s$/i;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const rows = table => (Array.isArray(table) ? table : Array.isArray(table?.rows) ? table.rows : []);
const mib = 1024 * 1024;

async function inventory(dir, project, { listing, iconSlot }) {
  const data = {};
  const gameplay = new Map(),
    layout = new Map(),
    levels = new Map(),
    art = new Map();
  const sizes = new Set();
  let remaining = 2048,
    budget = 96 * mib,
    incomplete = false;

  // Open only enumerated local files. An incomplete scan is visible, including
  // when a large asset or a linked directory would escape this bounded read.
  async function read(file, asset) {
    // A different byte length rules out a match. Avoid opening every texture
    // in all installed templates when the game does not contain that size.
    if (asset && project && !project.sizes.has((await fs.lstat(file)).size)) return null;
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > Math.min(budget, asset ? 24 * mib : 2 * mib)) {
        incomplete = true;
        return;
      }
      budget -= stat.size;
      const bytes = Buffer.alloc(stat.size);
      if ((await handle.read(bytes)).bytesRead !== stat.size) {
        incomplete = true;
        return;
      }
      if (asset) sizes.add(stat.size);
      return bytes;
    } finally {
      await handle.close();
    }
  }

  async function walk(folder, depth) {
    if (depth > 8) {
      incomplete = true;
      return;
    }
    const entries = [];
    for await (const entry of await fs.opendir(path.join(dir, folder))) {
      if (--remaining < 0) {
        incomplete = true;
        break;
      }
      entries.push(entry);
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, 'en'));
    for (const entry of entries) {
      const name = entry.name;
      if (name.startsWith('.') || shared.has(name)) continue;
      if (!folder && !['assets', 'src', 'game.mjs'].includes(name) && !metadata.has(name)) continue;
      const rel = folder ? folder + '/' + name : name;
      if (entry.isSymbolicLink()) {
        incomplete = true;
        continue;
      }
      if (entry.isDirectory()) {
        if (folder || name === 'assets' || name === 'src') await walk(rel, depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      const asset = rel.startsWith('assets/');
      if (asset ? !media.test(rel) : !metadata.has(rel) && !/\.[cm]?[jt]s$/i.test(name)) continue;
      if (/\.d\.ts$|^src\/(?:stage|autoplay)\.[cm]?[jt]s$/i.test(rel)) continue;
      try {
        const bytes = await read(path.join(dir, rel), asset);
        if (bytes === null) art.set(rel, null);
        if (!bytes) continue;
        if (metadata.has(rel)) {
          data[rel] = JSON.parse(bytes.toString().replace(/^\uFEFF/, '')) ?? {};
        } else if (bytes.length && asset) {
          art.set(rel, digest(bytes));
        } else if (
          bytes.length &&
          !(
            rel === 'game.mjs' &&
            /^(?:\s*\/\/[^\n]*\n)*\s*import\s*['"]\.\/src\/main\.[cm]?[jt]s['"];?\s*$/.test(bytes.toString())
          )
        ) {
          (ui.test(rel) ? layout : gameplay).set(digest(bytes), rel);
        }
      } catch {
        incomplete = true;
      }
    }
  }

  if (!(await fs.lstat(dir)).isDirectory()) throw new Error('Expected a local Wing project.');
  await walk('', 0);
  const meta = data['wing.project.json'];
  if (!meta) throw new Error('Missing project manifest.');
  const tables = data['tables.json'] ?? {};
  const release = listing(data['release.json'] ?? {}, meta, data['wing.game.json'] ?? {}, tables);
  const identity = new Map();
  for (const [key, label] of [
    ['name', '名称'],
    ['summary', '简介'],
    ['description', '介绍']
  ]) {
    for (const [lang, prefix] of [
      ['zh', '中文'],
      ['en', '英文']
    ]) {
      if (release[key][lang]) identity.set(prefix + label, release[key][lang]);
    }
  }
  const appId = release.mobile.appId;
  if (typeof appId === 'string' && appId && !/^(?:org|com)\.example\.|^org\.egret\.runtime\.ios\.sample$/i.test(appId))
    identity.set('应用标识', appId);
  const slot = rows(data['slots.json']?.slots).find(slot => iconSlot.test(slot?.id));
  const icon = slot?.url?.split?.('/assets/')[1] ?? slot?.file?.replace?.(/^assets\//, '');
  const iconFile = art.has('assets/' + icon)
    ? 'assets/' + icon
    : [...art.keys()].find(file => /^assets\/(?:app[-_])?icon\.[a-z]+$/i.test(file));
  if (iconFile) {
    identity.set('图标', art.get(iconFile));
    art.delete(iconFile);
  }
  const assets = project ? art : new Set(art.values());
  const scene = data['layout.json'];
  if (scene?.props?.length || Object.keys(scene?.overrides ?? {}).length)
    layout.set(digest(JSON.stringify(scene)), 'layout.json');

  for (const [table, value] of Object.entries(tables)) {
    if (!levelTable.test(table)) continue;
    for (const [index, row] of rows(value).entries()) {
      if (!row || typeof row !== 'object') continue;
      if (levels.size >= 4096) {
        incomplete = true;
        break;
      }
      const id = JSON.stringify([table, row.id ?? index]);
      levels.set(id, { row, example: table + ' #' + (index + 1) });
    }
  }
  return {
    gameplay,
    layout,
    levels,
    assets,
    identity,
    sizes,
    incomplete,
    fork: meta.forkedFrom,
    title: release.name.zh || release.name.en
  };
}

function comparison(project, template, id) {
  const groups = [];
  function group(kind, entries, match) {
    const examples = [];
    let same = 0;
    for (const [key, item] of entries) {
      const example = match(key, item);
      if (!example) continue;
      same++;
      if (examples.length < 2) examples.push(example);
    }
    if (same) groups.push({ kind, same, total: entries.size, examples });
  }
  group('gameplay', template.gameplay, (key, file) => project.gameplay.has(key) && file);
  group(
    'levels',
    template.levels,
    (key, item) => isDeepStrictEqual(project.levels.get(key)?.row, item.row) && item.example
  );
  group('interface', template.layout, (key, file) => project.layout.has(key) && file);
  group('assets', template.assets, (file, hash) => hash && project.assets.has(hash) && file);
  group('identity', template.identity, (field, value) => project.identity.get(field) === value && field);
  return { id, name: template.title || id, forked: project.fork === id, groups };
}

// A fork hint can order the findings, but it cannot manufacture a match.
// The report contains only installed example labels and counts, never project
// contents, user paths or a prediction about a store's review.
export async function compareTemplates(dir, templatesRoot, ids, helpers) {
  const project = await inventory(dir, null, helpers);
  let checked = 0,
    incomplete = project.incomplete;
  const matches = [];
  // Keep at most four file handles active, with no cached player inputs or
  // stale comparisons after an edit or a template update.
  for (let offset = 0; offset < ids.length; offset += 4) {
    const batch = await Promise.allSettled(
      ids.slice(offset, offset + 4).map(async id => {
        if (!/^[a-z0-9-]+$/.test(id)) throw new Error('Invalid template ID.');
        const template = await inventory(path.join(templatesRoot, id), project, helpers);
        return { item: comparison(project, template, id), partial: template.incomplete };
      })
    );
    for (const outcome of batch) {
      if (outcome.status === 'rejected') {
        incomplete = true;
        continue;
      }
      const { item, partial } = outcome.value;
      incomplete ||= partial;
      checked++;
      if (item.groups.length) matches.push(item);
    }
  }
  const defaults = ['应用标识', '图标'].filter(field => !project.identity.has(field));
  matches.sort((a, b) => Number(b.forked) - Number(a.forked) || b.groups.length - a.groups.length);
  const status =
    incomplete || !checked || checked < ids.length
      ? 'incomplete'
      : matches.length || defaults.length
        ? 'review'
        : 'no-match';
  return { schema: 1, status, checked, total: ids.length, defaults, matches };
}
