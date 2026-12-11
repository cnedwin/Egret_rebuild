// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { wechatCdnDestination, douyinCdnDestination } from './weapp-cdn.mjs';
import { parse } from 'acorn';

const stageName = id =>
  typeof id === 'string' && /^[A-Za-z0-9_\p{L}][A-Za-z0-9_.\p{L}-]{0,63}$/u.test(id) && id !== 'startup';
const invalidFor = platform => message => {
  throw Error(platform + '.loading.json: ' + message);
};

export function readWechatLoading(dir, platform = 'wechat') {
  const configName = platform === 'douyin' ? 'douyin.loading.json' : 'wechat.loading.json';
  const invalid = invalidFor(platform);
  const filename = path.join(dir, configName);
  const stat = fs.lstatSync(filename, { throwIfNoEntry: false });
  if (!stat) return { version: 1 };
  if (!stat.isFile() || stat.size > 256 * 1024) invalid('expected a regular file up to 256 KiB');
  const doc = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (doc?.version !== 1 || Object.keys(doc).some(k => !['version', 'startup', 'stages', 'cdnBaseUrl'].includes(k)))
    invalid('expected version 1, startup, stages and optional cdnBaseUrl');
  if ('stages' in doc && (!doc.stages || typeof doc.stages !== 'object' || Array.isArray(doc.stages)))
    invalid('expected a stages object');
  if ('cdnBaseUrl' in doc) {
    if (typeof doc.cdnBaseUrl !== 'string' || !doc.cdnBaseUrl) invalid('expected an HTTPS base URL');
    try {
      (platform === 'douyin' ? douyinCdnDestination : wechatCdnDestination)(doc.cdnBaseUrl);
    } catch {
      invalid('expected a public HTTPS base path without credentials, queries or fragments');
    }
  }
  return doc;
}

// Inspect the compiled game's literal scene registrations. Exporting a ZIP must never
// execute a game to discover its resources. Unknown and shared inputs stay immediately available.
function sceneReferences(code, mark) {
  let ast;
  try {
    ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowAwaitOutsideFunction: true });
  } catch {
    return;
  }
  const starts = new Set(['title', 'startup']);
  const references = [];
  function walk(node, scene) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'CallExpression') {
      const callee = node.callee;
      const value = node.arguments[0]?.value;
      if (callee?.object?.property?.name === 'scenes' && stageName(value)) {
        if (callee.property?.name === 'start') starts.add(value);
        if (callee.property?.name === 'register') {
          walk(node.arguments[1], value);
          return;
        }
      }
      if (callee?.property?.name === 'asset' && typeof value === 'string') references.push([value, scene]);
    }
    // Helpers often pass slot IDs through an array or an art function. Only
    // literals resolving to shipped resources affect classification.
    if (node.type === 'Literal' && typeof node.value === 'string') references.push([node.value, scene]);
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) {
        for (const child of value) if (child?.type) walk(child, scene);
      } else if (value?.type) walk(value, scene);
    }
  }
  walk(ast, null);
  for (const [ref, id] of references) mark(ref, starts.has(id) ? 'startup' : id);
}

export function assignWechatStages({ code, tables, config, platform = 'wechat' }, items, slots, layout, dependencies) {
  const invalid = invalidFor(platform);
  const uses = new Map();
  const lookup = value => {
    if (typeof value !== 'string') return;
    const source = slots.get(value) ?? value.replace(/^(?:\.{0,2}\/)?assets\//, '').split(/[?#]/)[0];
    return items.get(source);
  };
  function mark(value, id, strict = false) {
    const item = lookup(value);
    if (!item) {
      if (strict) invalid('unknown shipped slot or file ' + JSON.stringify(value));
      return;
    }
    const prior = uses.get(item);
    uses.set(item, prior && prior !== id ? 'startup' : id);
  }
  // A literal in an unscoped helper is inconclusive. A declared stage can
  // resolve that ambiguity, but cannot displace a proven title or layout use.
  const outside = new Set();
  sceneReferences(code, (ref, id) => (id ? mark(ref, id) : outside.add(lookup(ref))));
  const configured = new Set();
  for (const [source, item] of items) {
    const id = /^(?:levels|stages)\/([^/]+)\//.exec(source)?.[1];
    if (stageName(id)) mark(source, id);
    // Keep alias targets available even if one consumer has no explicit scene.
    if (!id && item.alias) mark(source, 'startup');
  }
  for (const key of ['levels', 'stages']) {
    const rows = tables[key]?.rows;
    if (!Array.isArray(rows)) continue;
    for (const [index, row] of rows.entries()) {
      const id = String(row?.id ?? '');
      if (!stageName(id)) continue;
      const group = index === 0 ? 'startup' : id;
      for (const key of ['backdrop', 'background', 'model', 'texture', 'image', 'assets', 'slots', 'victoryBackdrop']) {
        for (const ref of [row[key]].flat()) if (typeof ref === 'string') mark(ref, group);
      }
    }
  }
  const apply = (list, id) => {
    if (!Array.isArray(list) || list.some(v => typeof v !== 'string' || !v))
      invalid('expected slot names or file paths for ' + id);
    for (const ref of list) {
      mark(ref, id, true);
      configured.add(lookup(ref));
    }
  };
  if ('startup' in config) apply(config.startup, 'startup');
  for (const [id, list] of Object.entries(config.stages ?? {})) {
    if (!stageName(id)) invalid('invalid stage id');
    apply(list, id);
  }
  for (const item of outside) if (item && !configured.has(item)) uses.set(item, 'startup');
  for (const name of layout) mark(name, 'startup');
  // A sheet / Spine document needs its page files. Propagate startup and shared
  // ownership to a fixed point, even when references are cyclic or deduplicated.
  const pending = [...new Set(items.values())];
  for (const item of pending) {
    if (!uses.has(item) && !item.child) uses.set(item, 'startup');
  }
  for (let i = 0; i < pending.length; i++) {
    const owner = pending[i];
    if (!uses.has(owner)) continue;
    for (const target of dependencies.get(owner) ?? []) {
      const prior = uses.get(target),
        next = uses.get(owner);
      if (prior === next || prior === 'startup') continue;
      uses.set(target, prior ? 'startup' : next);
      pending.push(target);
    }
  }
  for (const item of items.values()) item.stage = uses.get(item) ?? 'startup';
}

// This function ships inside game.js. A package owns a single in-flight operation,
// regardless of how many images, sounds, fetches or explicit preloads need it.
export function createWechatPacks(api, parts) {
  const pending = new Map();
  const ready = new Set();
  const queue = [];
  let active = 0;
  function pump() {
    while (active < 2 && queue.length) {
      const name = queue.shift();
      const listeners = pending.get(name);
      active++;
      let timer;
      function finish(error) {
        if (pending.get(name) !== listeners) return;
        pending.delete(name);
        if (timer !== undefined) clearTimeout(timer);
        active--;
        if (!error) ready.add(name);
        for (const callback of listeners) callback(error);
        pump();
      }
      const reject = e => finish(Error(name + ': ' + (e?.errMsg || e?.message || 'loadSubpackage failed')));
      try {
        if (typeof setTimeout === 'function' && typeof clearTimeout === 'function')
          timer = setTimeout(() => reject(Error('loadSubpackage timed out')), 30000);
        api.loadSubpackage({ name, success: () => finish(null), fail: reject, complete: reject });
      } catch (error) {
        reject(error);
      }
    }
  }
  function request(part, done) {
    if (ready.has(part.name)) return done(null);
    const listeners = pending.get(part.name);
    if (listeners) {
      listeners.push(done);
      return;
    }
    pending.set(part.name, [done]);
    queue.push(part.name);
    pump();
  }
  function load(stage, done) {
    const group = parts.filter(p => p.stage === stage);
    let remaining = group.length;
    if (!remaining) return done(Error('Unknown mini-game stage: ' + stage));
    for (const part of group) {
      if (!remaining) break;
      request(part, error => {
        if (!remaining) return;
        if (error) {
          remaining = 0;
          done(error);
        } else if (!--remaining) done(null);
      });
    }
  }
  return {
    load,
    preload(id) {
      return new Promise((resolve, reject) => load(id, error => (error ? reject(error) : resolve())));
    },
    wait(url) {
      if (typeof url !== 'string' || !url.startsWith('subpackages/')) return;
      const part = parts.find(p => url.startsWith(p.root));
      if (!part || ready.has(part.name)) return;
      return new Promise((resolve, reject) => request(part, error => (error ? reject(error) : resolve())));
    }
  };
}
