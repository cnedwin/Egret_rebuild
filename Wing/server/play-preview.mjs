// SPDX-License-Identifier: Apache-2.0
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { parse } from 'acorn';
import { transpileModuleForLiveStage } from './ts-modular.mjs';

const stageFiles = new Set([
  'stage.html',
  'runtime/wing-sdk.mjs',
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

export function validSegment(value) {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    !value.startsWith('.') &&
    !/[. ]$/.test(value) &&
    !/[<>:"/\\|?*\x00-\x1f]/.test(value) &&
    !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
  );
}

// Resolve every game read under the selected physical directory, including boot metadata.
function projectFile(dir, relative) {
  const root = fs.realpathSync.native(dir);
  const candidate = path.join(root, relative);
  if (!fs.existsSync(candidate) || fs.realpathSync.native(candidate) !== candidate || !fs.statSync(candidate).isFile())
    return null;
  return candidate;
}

const moduleExtension = /\.(?:[cm]?js|tsx?)$/i;

function publicModule(dir, file) {
  if (!moduleExtension.test(file) || /\.d\.ts$/i.test(file)) return null;
  const parts = file.split('/');
  if (!parts.every(validSegment) || parts.some(p => /^(?:private|node_modules|backups|assets)$/i.test(p))) return null;
  let parent = dir;
  for (const part of parts.slice(0, -1)) {
    parent = path.join(parent, part);
    if (fs.existsSync(path.join(parent, 'wing.project.json'))) return null;
  }
  return projectFile(dir, file);
}

/**
 * The module names a JavaScript module imports: static imports and re-exports, `import()` and `require()` of a
 * literal name. A module that does not parse imports nothing, so nothing beyond it becomes reachable.
 */
export function importedSpecifiers(code) {
  let program;
  try {
    program = parse(code, { ecmaVersion: 'latest', sourceType: 'module', allowHashBang: true });
  } catch {
    return [];
  }
  const names = [];
  const literal = node =>
    node?.type === 'Literal' && typeof node.value === 'string'
      ? node.value
      : node?.type === 'TemplateLiteral' && node.expressions.length === 0
        ? node.quasis[0].value.cooked
        : undefined;
  const visit = node => {
    if (Array.isArray(node)) return node.forEach(visit);
    if (!node || typeof node.type !== 'string') return;
    let name;
    if (
      node.type === 'ImportDeclaration' ||
      node.type === 'ExportAllDeclaration' ||
      node.type === 'ExportNamedDeclaration'
    )
      name = literal(node.source);
    else if (node.type === 'ImportExpression') name = literal(node.source);
    else if (node.type === 'CallExpression' && node.callee.type === 'Identifier' && node.callee.name === 'require')
      name = literal(node.arguments[0]);
    if (name !== undefined) names.push(name);
    for (const key of Object.keys(node)) if (key !== 'type' && typeof node[key] === 'object') visit(node[key]);
  };
  visit(program);
  return names;
}

// Other project directories expose only runtime modules reachable from the entry.
function importsModule(dir, requested, entryCode) {
  const pending = ['game.mjs'];
  const visited = new Set();
  while (pending.length) {
    const file = pending.pop();
    if (visited.has(file)) continue;
    visited.add(file);
    const target = publicModule(dir, file);
    if (!target) continue;
    if (file === requested) return true;
    const code = (file === 'game.mjs' && entryCode) || transpileModuleForLiveStage(target, dir);
    for (const fileName of importedSpecifiers(code)) {
      if (!fileName.startsWith('./') && !fileName.startsWith('../')) continue;
      const relative = decodeURIComponent(fileName.split(/[?#]/, 1)[0]);
      pending.push(path.posix.join(path.posix.dirname(file), relative));
    }
  }
  return false;
}

function readAssetJson(dir, projectId, target) {
  const meta = projectFile(dir, 'wing.project.json');
  const forked = meta && JSON.parse(fs.readFileSync(meta, 'utf8')).forkedFrom;
  const text = fs.readFileSync(target, 'utf8');
  if (!forked) return JSON.parse(text);
  // Older copies and copies of copies may still name the original asset owner.
  return JSON.parse(text, (_, value) =>
    typeof value === 'string'
      ? value.replace(
          /^\/games-live\/[^/]+\/assets\//,
          () => '/games-live/' + encodeURIComponent(projectId) + '/assets/'
        )
      : value
  );
}

export function projectSlots(dir, projectId) {
  const file = projectFile(dir, 'slots.json');
  if (!file) return { slots: [] };
  const doc = readAssetJson(dir, projectId, file);
  const meta = projectFile(dir, 'wing.project.json');
  const mode = meta ? JSON.parse(fs.readFileSync(meta, 'utf8')).mode : undefined;
  return { ...doc, slots: normalizeSlots(doc.slots, mode) };
}

/** The kinds of slot Wing knows: a picture, a Spine skeleton, a 3D model, a sound and a piece of music. */
export const SLOT_KINDS = ['sprite2d', 'spine2d', 'model3d', 'audio_sfx', 'audio_bgm'];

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
  const kind =
    [slot.kind, type].find(value => SLOT_KINDS.includes(value)) ??
    (/-bgm$/.test(id)
      ? 'audio_bgm'
      : Array.isArray(slot.sounds) || /^sfx-|-sfx$/.test(id)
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

/**
 * The slots of a game an AI wrote, made to agree with its code. A picture or model slot takes the kind the code uses
 * it as, `wing.slot3d` a model and `wing.slot2d` a picture or a Spine skeleton; a slot the code draws through
 * `wing.asset`, by its id or through a helper that names it, keeps its kind. One the code never uses is dropped, as is
 * a sound slot none of whose sounds the code names, and a slot the code uses without declaring it is added.
 */
export function reconcileSlots(slots, code, mode) {
  const text = String(code ?? '');
  const quoted = name => new RegExp(`['"\`]${literal(name)}['"\`]`).test(text);
  const usedAs = (id, kind) => {
    const call = name => new RegExp(`\\.${name}\\(\\s*['"\`]${literal(id)}['"\`]`).test(text);
    if (call('slot3d')) return 'model3d';
    if (call('slot2d')) return 'sprite2d';
    if (call('asset')) return kind === 'model3d' ? 'model3d' : 'sprite2d';
    // Code that reaches its pictures through a helper, as `picture('city', …)` calling `wing.asset(id)`, names the
    // slot as a word of its own.
    return /\.asset\(/.test(text) && quoted(id) ? (kind === 'model3d' ? 'model3d' : 'sprite2d') : null;
  };
  const kept = [];
  for (const slot of normalizeSlots(slots, mode)) {
    if (!slot || typeof slot !== 'object' || !slot.id) continue;
    if (slot.kind === 'audio_bgm') kept.push(slot);
    else if (slot.kind === 'audio_sfx') {
      const sounds = slot.sounds?.length ? slot.sounds : slot.id.startsWith('sfx-') ? [slot.id.slice(4)] : [];
      if (sounds.some(quoted)) kept.push(slot);
    } else {
      const used = usedAs(slot.id, slot.kind);
      if (used) kept.push({ ...slot, kind: used === 'sprite2d' && slot.kind === 'spine2d' ? 'spine2d' : used });
    }
  }
  for (const [, dimension, id, options = ''] of text.matchAll(
    /\.slot(2d|3d)\(\s*['"`]([^'"`]+)['"`]\s*(?:,\s*\{([^}]*))?/g
  )) {
    if (kept.some(slot => slot.id === id)) continue;
    const label = /label\s*:\s*['"`]([^'"`]+)['"`]/.exec(options)?.[1] || id;
    kept.push({ id, label, kind: dimension === '3d' ? 'model3d' : 'sprite2d', prompt: label, url: null });
  }
  return kept;
}

/** The file a slot puts on the stage: for a 3D slot, its model rather than the model's preview picture. */
export function slotStageUrl(slot) {
  return slot.kind === 'model3d' && slot.glbUrl ? slot.glbUrl : slot.url || null;
}

/** The sounds each audio slot names as the ones it replaces; a slot `sfx-<name>` that names none replaces `<name>`. */
export function slotSoundMap(slots) {
  return Object.fromEntries(
    (slots || [])
      .filter(slot => Array.isArray(slot.sounds) && slot.sounds.length)
      .map(slot => [slot.id, slot.sounds.map(String)])
  );
}

function readRevision(dir, rev) {
  if (!rev) return undefined;
  const file = projectFile(dir, '.wing/revisions.json');
  if (!file) return undefined;
  const { revisions = [] } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return revisions.find(r => r.revision === Number(rev));
}

export function projectBoot(dir, projectId, revision) {
  function read(name, fallback) {
    const file = projectFile(dir, name);
    return file ? JSON.parse(fs.readFileSync(file, 'utf8')) : fallback;
  }
  const tuning = revision?.tuning ?? read('tuning.json', {});
  const slots = projectSlots(dir, projectId);
  const layoutFile = projectFile(dir, 'layout.json');
  return {
    projectId,
    tuning: Object.fromEntries((tuning.parameters || []).map(p => [p.key, p.value])),
    slots: Object.fromEntries(
      (slots.slots || []).filter(slot => slotStageUrl(slot)).map(slot => [slot.id, slotStageUrl(slot)])
    ),
    sounds: slotSoundMap(slots.slots),
    tables: read('tables.json', {}),
    layout: layoutFile ? readAssetJson(dir, projectId, layoutFile) : { overrides: {}, props: [] },
    seed: 'wing-' + projectId
  };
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

export async function startPreview({
  hosts,
  originFile,
  workbenchPort,
  publicDir,
  resolveProject,
  withHistory = false,
  frameAncestors = () => [],
  serveStaticFile,
  sendJson
}) {
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' " + frameAncestors().join(' '));
      if (!acceptsAuthority(req, [req.socket.localAddress])) {
        res.writeHead(403).end();
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end();
        return;
      }
      const url = new URL(req.url, 'http://localhost');
      const route = decodeURIComponent(url.pathname).slice(1);
      if (stageFiles.has(route)) return serveStaticFile(res, path.join(publicDir, route));
      const [prefix, id, ...parts] = route.split('/');
      if (prefix === 'play' && !parts.length && validSegment(id) && resolveProject(id)) {
        return serveStaticFile(res, path.join(publicDir, 'mobile-play.html'));
      }
      if (prefix === 'games-live' && validSegment(id) && parts.every(validSegment)) {
        const dir = resolveProject(id);
        const file = parts.join('/');
        if (dir && file === 'boot.json') {
          return sendJson(
            res,
            200,
            projectBoot(dir, id, withHistory && readRevision(dir, url.searchParams.get('rev')))
          );
        }
        const modulePath = dir && publicModule(dir, file);
        const revision = modulePath && withHistory && readRevision(dir, url.searchParams.get('rev'));
        const gameModule =
          modulePath && (file === 'game.mjs' || parts[0] === 'src' || importsModule(dir, file, revision?.code));
        const asset =
          parts[0] === 'assets' &&
          /\.(?:atlas|json|svg|png|jpe?g|gif|webp|avif|glb|gltf|bin|mp3|wav|ogg|m4a|mp4|webm)$/i.test(file);
        if (dir && (gameModule || asset)) {
          const target = modulePath || projectFile(dir, file);
          if (target && gameModule) {
            const code = (file === 'game.mjs' && revision?.code) || transpileModuleForLiveStage(target, dir);
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(code);
            return;
          }
          if (target && /\.(?:sheet|spine)\.json$/i.test(file)) {
            return sendJson(res, 200, readAssetJson(dir, id, target));
          }
          if (target) return serveStaticFile(res, target);
        }
      }
      res.writeHead(404).end();
    } catch {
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
      done(acceptsAuthority(req, [req.socket.localAddress]) && validSegment(id) && Boolean(resolveProject(id)), 403);
    }
  });
  wss.on('connection', (client, req) => {
    client.projectId = new URL(req.url, 'http://localhost').searchParams.get('project');
    client.on('error', () => {});
    client.on('message', () => client.close(1008, 'Read-only preview'));
  });

  return {
    url,
    wss,
    broadcast(event, { projectId, patch, slotId, url, reason }) {
      let payload;
      if (event === 'tuning-live') payload = { patch };
      else if (event === 'slot-updated') payload = { slotId, url };
      else if (event === 'project-updated') payload = { reason };
      else return;
      for (const client of wss.clients) {
        if (client.readyState === 1 && client.projectId === projectId && resolveProject(projectId)) {
          client.send(JSON.stringify({ event, projectId, ...payload }));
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
