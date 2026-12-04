// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { transpileModuleForLiveStage } from './ts-modular.mjs';

const stageFiles = new Set([
  'stage.html', 'runtime/wing-sdk.mjs', 'vendor/egret/egret2d.mjs', 'vendor/egret/egret3d.mjs',
  'brand/svg/egret7-favicon.svg', 'brand/svg/egret7-horizontal-zh-reverse.svg', 'brand/svg/egret7-compact-mark-reverse.svg'
]);

export function acceptsAuthority(req, hosts, ports = [req.socket.localPort]) {
  if (req.headersDistinct.host?.length !== 1) return false;
  const authority = req.headers.host.toLowerCase();
  if (!hosts.some(host => ports.some(port => authority === (port === 80 ? host : host + ':' + port)))) return false;
  return req.headers.origin === undefined || (req.headersDistinct.origin.length === 1 && req.headers.origin === 'http://' + authority);
}

export function validSegment(value) {
  return typeof value === 'string' && value.length > 0 && !value.startsWith('.') && !/[. ]$/.test(value)
    && !/[<>:"/\\|?*\x00-\x1f]/.test(value) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value);
}

// Resolve every game read under the selected physical directory, including boot metadata.
function projectFile(dir, relative) {
  const root = fs.realpathSync.native(dir);
  const candidate = path.join(root, relative);
  if (!fs.existsSync(candidate) || fs.realpathSync.native(candidate) !== candidate || !fs.statSync(candidate).isFile()) return null;
  return candidate;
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
  const slots = read('slots.json', {});
  return {
    projectId,
    tuning: Object.fromEntries((tuning.parameters || []).map(p => [p.key, p.value])),
    slots: Object.fromEntries((slots.slots || []).filter(s => s.url).map(s => [s.id, s.url])),
    tables: read('tables.json', {}),
    layout: read('layout.json', { overrides: {}, props: [] }),
    seed: 'wing-' + projectId
  };
}

export async function startPreview({ host, publicDir, resolveProject, resolveAssetProject = resolveProject, withHistory = false, frameAncestors = () => [], serveStaticFile, sendJson }) {
  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    try {
      res.setHeader('Content-Security-Policy', "frame-ancestors 'self' " + frameAncestors().join(' '));
      if (!acceptsAuthority(req, [host])) { res.writeHead(403).end(); return; }
      if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405, { Allow: 'GET, HEAD' }).end(); return; }
      const url = new URL(req.url, 'http://localhost');
      const route = decodeURIComponent(url.pathname).slice(1);
      if (stageFiles.has(route)) return serveStaticFile(res, path.join(publicDir, route));
      const [prefix, id, ...parts] = route.split('/');
      if (prefix === 'play' && !parts.length && validSegment(id) && resolveProject(id)) {
        return serveStaticFile(res, path.join(publicDir, 'mobile-play.html'));
      }
      if (prefix === 'games-live' && validSegment(id) && parts.every(validSegment)) {
        const dir = parts[0] === 'assets' ? resolveAssetProject(id) : resolveProject(id);
        const file = parts.join('/');
        if (dir && file === 'boot.json') {
          return sendJson(res, 200, projectBoot(dir, id, withHistory && readRevision(dir, url.searchParams.get('rev'))));
        }
        const gameModule = file === 'game.mjs' || (parts[0] === 'src' && /\.(?:[cm]?js|tsx?)$/i.test(file));
        const asset = parts[0] === 'assets' && /\.(?:atlas|json|svg|png|jpe?g|gif|webp|avif|glb|gltf|bin|mp3|wav|ogg|m4a|mp4|webm)$/i.test(file);
        if (dir && (gameModule || asset)) {
          const target = projectFile(dir, file);
          if (target && gameModule) {
            const revision = withHistory && file === 'game.mjs' && readRevision(dir, url.searchParams.get('rev'));
            const code = revision?.code || transpileModuleForLiveStage(target, dir);
            res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
            res.end(code);
            return;
          }
          if (target) return serveStaticFile(res, target);
        }
      }
      res.writeHead(404).end();
    } catch {
      res.writeHead(400).end();
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, verifyClient: ({ req }, done) => {
    const id = new URL(req.url, 'http://localhost').searchParams.get('project');
    done(acceptsAuthority(req, [host]) && validSegment(id) && Boolean(resolveProject(id)), 403);
  } });
  wss.on('connection', (client, req) => {
    client.projectId = new URL(req.url, 'http://localhost').searchParams.get('project');
    client.on('error', () => {});
    client.on('message', () => client.close(1008, 'Read-only preview'));
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, host, resolve);
  });
  return {
    url: 'http://' + host + ':' + server.address().port,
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
