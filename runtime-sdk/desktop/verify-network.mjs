// SPDX-License-Identifier: Apache-2.0
// Play the packaged EGS native quiz in the desktop host, over TLS, against a
// real Egret Game Server on this machine: seat admission, commands with
// receipts, a score, and an automatic reconnect after the connection drops.
//
// A front on 127.0.0.1 terminates TLS with a certificate authority this run
// makes. The host trusts that authority for loopback origins only, through
// --test-ca; nothing is added to the system's trust. The front proxies HTTP
// and the WebSocket upgrade to `egs serve`, and stands in for a business
// backend with a one-time login route. The grant, the secret and the
// administrator key stay in this process's memory: they never reach the
// package, a log or the output directory.
//
// node runtime-sdk/desktop/verify-network.mjs --host <egret-desktop> --egs <egs>
//   --esbuild <module-directory> --out <new-directory> [--backend auto|dx12|vulkan|metal|gl]
//   [--library-dir <dir> ...] [--public https://<host>]
import {spawn} from 'node:child_process';
import {generateKeyPairSync, randomBytes, sign, X509Certificate} from 'node:crypto';
import {copyFile, lstat, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as sleep} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {values} = parseArgs({options: {
  host: {type: 'string'}, egs: {type: 'string'}, esbuild: {type: 'string'}, out: {type: 'string'},
  backend: {type: 'string', default: 'auto'}, 'library-dir': {type: 'string', multiple: true, default: []},
  public: {type: 'string'}
}});
if (!values.host || !values.egs || !values.esbuild || !values.out)
  throw Error('Supply --host <egret-desktop> --egs <egs> --esbuild <module-directory> --out <new-directory>');
const root = fileURLToPath(new URL('../..', import.meta.url));
const out = path.resolve(values.out);
try { await lstat(out); throw Error('The output directory already exists'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(out, {recursive: true});
const work = path.join(out, 'work');
await mkdir(work);

// The quiz's schedule, in frames at 60 per second, at the stage's logical
// coordinates: start, then buzz and try each of the four choices in turn, so
// one answer is right whatever the question; after the drop and the
// reconnect, four more taps act on the new connection.
const FRAMES = 720;
const taps = [[30, 20, 95]];
for (let choice = 0; choice < 4; choice++) taps.push([60 + 60 * choice, 20, 95], [90 + 60 * choice, 40 + 80 * choice, 95]);
for (const frame of [480, 540, 600, 660]) taps.push([frame, 20, 95]);

// Minimal DER for one certificate authority and one server certificate.
function tlv(tag, body) {
  const n = body.length;
  const length = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...length]), body]);
}
const seq = (...parts) => tlv(0x30, Buffer.concat(parts));
function oid(text) {
  const arcs = text.split('.').map(Number);
  const bytes = [arcs[0] * 40 + arcs[1]];
  for (const arc of arcs.slice(2)) {
    const groups = [arc & 0x7f];
    for (let rest = Math.floor(arc / 128); rest > 0; rest = Math.floor(rest / 128)) groups.unshift(0x80 | (rest & 0x7f));
    bytes.push(...groups);
  }
  return tlv(0x06, Buffer.from(bytes));
}
const name = common => seq(tlv(0x31, seq(oid('2.5.4.3'), tlv(0x0c, Buffer.from(common)))));
const utcTime = date => tlv(0x17, Buffer.from(date.toISOString().replace(/[-:T]/g, '').slice(2, 14) + 'Z'));
const extension = (id, critical, value) =>
  seq(oid(id), ...(critical ? [tlv(0x01, Buffer.from([0xff]))] : []), tlv(0x04, value));
function certificate(subject, publicKey, issuer, issuerKey, extensions) {
  const algorithm = seq(oid('1.2.840.10045.4.3.2'));
  const serial = randomBytes(8);
  serial[0] = (serial[0] & 0x3f) | 0x40;
  const now = Date.now();
  const tbs = seq(tlv(0xa0, tlv(0x02, Buffer.from([2]))), tlv(0x02, serial), algorithm, name(issuer),
    seq(utcTime(new Date(now - 86_400_000)), utcTime(new Date(now + 86_400_000))), name(subject),
    publicKey.export({type: 'spki', format: 'der'}), tlv(0xa3, seq(...extensions)));
  return seq(tbs, algorithm, tlv(0x03, Buffer.concat([Buffer.from([0]), sign('sha256', tbs, issuerKey)])));
}
const pem = der => `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
function testCertificates() {
  const authority = generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const caPem = pem(certificate('Egret test authority', authority.publicKey, 'Egret test authority', authority.privateKey, [
    extension('2.5.29.19', true, seq(tlv(0x01, Buffer.from([0xff])))),
    extension('2.5.29.15', true, tlv(0x03, Buffer.from([0x01, 0x06])))]));
  const server = generateKeyPairSync('ec', {namedCurve: 'P-256'});
  const serverPem = pem(certificate('Egret test server', server.publicKey, 'Egret test authority', authority.privateKey, [
    extension('2.5.29.15', true, tlv(0x03, Buffer.from([0x07, 0x80]))),
    extension('2.5.29.37', false, seq(oid('1.3.6.1.5.5.7.3.1'))),
    extension('2.5.29.17', false, seq(tlv(0x87, Buffer.from([127, 0, 0, 1]))))]));
  const ca = new X509Certificate(caPem), leaf = new X509Certificate(serverPem);
  if (!ca.ca || !leaf.verify(ca.publicKey) || leaf.checkIP('127.0.0.1') !== '127.0.0.1')
    throw Error('The test certificates do not verify');
  return {caPem, key: server.privateKey.export({type: 'pkcs8', format: 'pem'}), cert: serverPem};
}

async function startEgs(secret, admin) {
  const env = {EGS_SECRET: secret, EGS_ADMIN_KEY: admin};
  for (const key of ['PATH', 'SystemRoot']) if (process.env[key] !== undefined) env[key] = process.env[key];
  const child = spawn(values.egs, ['serve', '--port', '0', '--game', 'buzzer'],
    {env, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true});
  const exited = new Promise(resolve => child.once('exit', resolve));
  const line = await Promise.race([
    new Promise(resolve => createInterface({input: child.stdout}).once('line', resolve)),
    exited.then(() => { throw Error('EGS exited before it listened'); }),
    sleep(15_000).then(() => { throw Error('EGS did not listen within 15 s'); })]);
  if (/grant|secret|ticket|admin/i.test(line)) throw Error('EGS printed a credential field on startup');
  return {child, exited, port: JSON.parse(line).port};
}

async function admin(port, key, route, body) {
  const response = await fetch(`http://127.0.0.1:${port}${route}`,
    {method: 'POST', headers: {authorization: 'Bearer ' + key}, body: JSON.stringify(body)});
  if (response.status !== 200) throw Error(`EGS ${route} answered ${response.status}`);
  return response.json();
}

// TLS on 127.0.0.1: the one-time login, and everything else passed to EGS.
async function startFront({key, cert}, egsPort, login) {
  const front = {handshakes: 0, protocols: new Set(), logins: 0, sessions: 0, upgrades: [], live: new Set(), drops: 0};
  const server = https.createServer({key, cert}, (request, response) => {
    if (request.url === '/test/login') {
      front.logins++;
      request.resume();
      if (request.method !== 'POST' || front.logins > 1) return response.writeHead(409).end();
      const body = JSON.stringify(login);
      return response.writeHead(200, {'content-type': 'application/json', 'content-length': Buffer.byteLength(body)}).end(body);
    }
    if (request.url.split('?')[0] === '/v1/session') front.sessions++;
    const upstream = http.request({host: '127.0.0.1', port: egsPort, method: request.method, path: request.url,
      headers: request.headers}, reply => {
      response.writeHead(reply.statusCode, reply.headers);
      reply.pipe(response);
    });
    upstream.on('error', () => { if (!response.headersSent) response.writeHead(502); response.end(); });
    request.pipe(upstream);
  });
  server.on('secureConnection', socket => {
    front.handshakes++;
    front.protocols.add(`${socket.getProtocol()} ${socket.getCipher()?.standardName ?? ''}`.trim());
  });
  server.on('upgrade', (request, socket, head) => {
    front.upgrades.push({at: performance.now()});
    const upstream = net.connect(egsPort, '127.0.0.1', () => {
      const lines = [`${request.method} ${request.url} HTTP/1.1`];
      for (let i = 0; i < request.rawHeaders.length; i += 2) lines.push(`${request.rawHeaders[i]}: ${request.rawHeaders[i + 1]}`);
      upstream.write(lines.join('\r\n') + '\r\n\r\n');
      if (head.length) upstream.write(head);
      upstream.pipe(socket);
      socket.pipe(upstream);
    });
    const pair = {socket, upstream};
    front.live.add(pair);
    const end = () => { front.live.delete(pair); socket.destroy(); upstream.destroy(); };
    for (const side of [socket, upstream]) { side.on('error', end); side.on('close', end); }
  });
  server.listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  // A drop is abrupt: the TLS connection ends without close_notify or a close frame.
  front.drop = () => {
    front.drops++;
    for (const {socket, upstream} of front.live) { socket.destroy(); upstream.destroy(); }
  };
  front.close = () => { front.drop(); server.closeAllConnections?.(); server.close(); };
  front.port = server.address().port;
  return front;
}

// The other player, straight to EGS without TLS, recording every view it sees.
async function joinPeer(egsPort, room) {
  const views = [];
  const ws = new WebSocket(`ws://127.0.0.1:${egsPort}/v1/socket`);
  ws.binaryType = 'arraybuffer';
  ws.onmessage = event => {
    const row = JSON.parse(typeof event.data === 'string' ? event.data : Buffer.from(event.data).toString('utf8'));
    if (row.type === 'view') views.push({at: performance.now(), view: row.view});
  };
  await Promise.race([new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; }),
    sleep(10_000).then(() => { throw Error('The peer could not connect to EGS'); })]);
  ws.send(JSON.stringify({version: 1, type: 'join', roomId: room.roomId, game: room.game, ticket: room.tickets.p2}));
  for (let i = 0; i < 500 && views.length === 0; i++) await sleep(10);
  if (views.length === 0) throw Error('The peer saw no view');
  return {ws, views};
}

async function prepare(entry, profile, stage) {
  const child = spawn(process.execPath, [path.join(root, 'runtime-sdk/desktop/prepare.mjs'), '--esbuild', values.esbuild,
    '--out', stage, '--entry', entry, '--network', profile], {stdio: ['ignore', 'ignore', 'inherit'], windowsHide: true});
  const code = await new Promise(resolve => child.once('exit', resolve));
  if (code !== 0) throw Error('Preparing the scene failed');
}

async function runHost(args, seconds, watch) {
  const child = spawn(values.host, args, {stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true});
  const errors = [];
  child.stderr.on('data', chunk => errors.push(chunk));
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve(code ?? signal)));
  const deadline = setTimeout(() => child.kill(), seconds * 1000);
  const watching = setInterval(() => watch?.(), 10);
  const code = await exited;
  clearTimeout(deadline);
  clearInterval(watching);
  return {code, log: Buffer.concat(errors).toString('utf8')};
}

const hostArgs = (scene, report, extra) => ['--scene', scene, '--headless', '--no-dialog', '--report', report,
  '--save-dir', path.join(work, 'saves'), '--backend', values.backend,
  ...values['library-dir'].flatMap(dir => ['--library-dir', path.resolve(dir)]), ...extra];

async function readJson(file) {
  try { return JSON.parse(await readFile(file, 'utf8')); } catch { return null; }
}

// Did p1 act after the reconnect? Only p1 can take the buzzer for p1, raise
// p1's score, or give the buzzer back within a round by answering wrong.
function actedAfter(views, since) {
  for (let i = 1; i < views.length; i++) {
    if (since === undefined || views[i].at <= since) continue;
    const before = views[i - 1].view, after = views[i].view;
    if ((after.holder === 'p1' && before.holder !== 'p1') || (after.scores?.p1 ?? 0) > (before.scores?.p1 ?? 0) ||
        (before.holder === 'p1' && after.holder === null && after.round === before.round)) return true;
  }
  return false;
}

async function publicCheck(origin) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin.replace(/\/$/, '')) throw Error('--public takes an https origin');
  const entry = path.join(work, 'public.mjs');
  await writeFile(entry, `import {createEngine} from '@egret/engine';
import {createPlayerNetwork} from '@egret/native-player-network';
export async function openGame(services) {
  const network = createPlayerNetwork(services.host);
  let status = 0;
  try {
    ({status} = await network.request(${JSON.stringify(url.origin + '/')}, {signal: services.signal}));
    console.log('public-status ' + status);
  } catch (error) {
    console.log('public-failed ' + (error?.code ?? error?.message));
  }
  const engine = await createEngine({host: services});
  return {width: 64, height: 64, pages: [], pause() {}, resume() {}, input() {},
    capture: () => engine.captureSharedFrame({width: 64, height: 64, clearColor: status ? 0x1f7a3a : 0x7a1f1f,
      clearAlpha: 1, outputAlpha: 'opaque'}),
    close: () => engine.dispose()};
}
`);
  const profile = path.join(work, 'public-profile.json');
  await writeFile(profile, JSON.stringify({schemaVersion: 2, origins: [url.origin], webSocketRedirects: 'reject'}) + '\n');
  const stage = path.join(work, 'public-stage');
  await prepare(entry, profile, stage);
  const reportFile = path.join(out, 'public-report.json');
  const run = await runHost(hostArgs(stage, reportFile, ['--frames', '30']), 90);
  await writeFile(path.join(out, 'public.log'), run.log);
  const report = await readJson(reportFile);
  const status = Number(/\[js\] public-status (\d+)/.exec(run.log)?.[1] ?? 0);
  return {origin: url.origin, hostExit: run.code, status, network: report?.network ?? null,
    passed: run.code === 0 && status >= 100 && report?.network?.tls === 'system' && report.network.httpResponses === 1};
}

const secret = randomBytes(32).toString('hex'), adminKey = randomBytes(32).toString('hex');
let egs, front, peer;
const secrets = [secret, adminKey];
try {
  const certificates = testCertificates();
  const caFile = path.join(work, 'test-ca.pem');
  await writeFile(caFile, certificates.caPem);
  egs = await startEgs(secret, adminKey);
  const room = await admin(egs.port, adminKey, '/v1/rooms', {roomId: 'desktop'});
  const {grant} = await admin(egs.port, adminKey, '/v1/grants', {roomId: 'desktop', seat: 'p1'});
  secrets.push(grant, ...Object.values(room.tickets ?? {}));
  front = await startFront(certificates, egs.port, {roomId: 'desktop', grant, seat: 'p1'});
  peer = await joinPeer(egs.port, room);

  // The quiz as published, its server address pointed at the front.
  const origin = `https://127.0.0.1:${front.port}`, socketOrigin = `wss://127.0.0.1:${front.port}`;
  const quiz = path.join(work, 'quiz');
  await mkdir(path.join(quiz, 'native'), {recursive: true});
  await mkdir(path.join(quiz, 'client'));
  for (const file of await readdir(path.join(root, 'GameServer/client')))
    if (file.endsWith('.mjs')) await copyFile(path.join(root, 'GameServer/client', file), path.join(quiz, 'client', file));
  const original = await readFile(path.join(root, 'GameServer/native/game.mjs'), 'utf8');
  if (original.split('game.example.invalid').length !== 4) throw Error('The quiz no longer names its server three times');
  await writeFile(path.join(quiz, 'native/game.mjs'),
    original.replaceAll('https://game.example.invalid', origin).replaceAll('wss://game.example.invalid', socketOrigin));
  const entry = path.join(work, 'entry.mjs');
  await writeFile(entry, `// The business backend's part for this run: fetch the seat login over the
// network, hand it to the quiz once, then open the quiz.
import {createPlayerNetwork} from '@egret/native-player-network';
import {openGame as openQuiz} from './quiz/native/game.mjs';
export async function openGame(services) {
  const network = createPlayerNetwork(services.host);
  const {status, bytes} = await network.request(${JSON.stringify(origin + '/test/login')}, {method: 'POST', signal: services.signal});
  if (status !== 200) throw new Error('The test login answered ' + status);
  const login = JSON.parse(String.fromCharCode(...bytes));
  globalThis.takeGameLogin = () => { delete globalThis.takeGameLogin; return login; };
  return openQuiz(services);
}
`);
  const profile = path.join(work, 'profile.json');
  await writeFile(profile, JSON.stringify({schemaVersion: 2, origins: [origin, socketOrigin], webSocketRedirects: 'reject'}) + '\n');
  const stage = path.join(work, 'stage');
  await prepare(entry, profile, stage);

  // Drop the host's connection once it has scored, and let it reconnect by itself.
  let dropAt;
  const reportFile = path.join(out, 'report.json');
  const run = await runHost(hostArgs(stage, reportFile, ['--frames', String(FRAMES), '--test-ca', caFile,
    '--screenshot', path.join(out, 'frame.png'), ...taps.flatMap(([frame, x, y]) => ['--tap', `${frame}:${x}:${y}`])]),
  FRAMES / 60 + 90, () => {
    if (dropAt === undefined && peer.views.some(row => (row.view.scores?.p1 ?? 0) >= 1)) {
      dropAt = performance.now();
      front.drop();
    }
  });
  await sleep(200);
  await writeFile(path.join(out, 'host.log'), run.log);
  const report = await readJson(reportFile);
  const outputs = [run.log, JSON.stringify(report), await readFile(path.join(stage, 'scene.js'), 'utf8')];
  const leaked = outputs.some(text => secrets.some(value => value && text.includes(value)));
  const views = peer.views;
  const before = views.filter(row => dropAt === undefined || row.at < dropAt);
  const reconnectAt = front.upgrades[1]?.at;
  const last = views.at(-1)?.view;
  const checks = {
    hostExited: run.code === 0,
    testAuthorityForLoopback: report?.network?.tls === 'system+test-ca',
    loggedInOnce: front.logins === 1,
    started: views.some(row => row.view.phase === 'playing'),
    tookBuzzerBeforeDrop: before.some(row => row.view.holder === 'p1'),
    scoredBeforeDrop: before.some(row => (row.view.scores?.p1 ?? 0) >= 1),
    droppedOnce: front.drops === 1,
    reconnectedWithFreshTicket: front.sessions >= 2 && front.upgrades.length >= 2,
    actedAfterReconnect: actedAfter(views, reconnectAt),
    // A drop that ends without a close frame closes with 1006; one that the network
    // resets, as Windows does to a connection destroyed with bytes unread, fails.
    abruptEndSeen: (report?.network?.closeCodes?.['1006'] ?? 0) + (report?.network?.failures?.NETWORK_SOCKET_FAILED ?? 0) >= 1,
    noCredentialInOutput: !leaked
  };
  const summary = {
    schemaVersion: 1, kind: 'egret-desktop-network-egs', platform: `${process.platform}-${process.arch}`,
    node: process.version,
    host: report && {backend: report.backend, adapter: report.adapter, deviceType: report.deviceType,
      frames: report.frames, readyMs: report.readyMs, network: report.network, failure: report.failure ?? null},
    hostExit: run.code,
    front: {tlsHandshakes: front.handshakes, negotiated: [...front.protocols], logins: front.logins,
      sessionExchanges: front.sessions, upgrades: front.upgrades.length, drops: front.drops,
      reconnectMs: dropAt !== undefined && reconnectAt !== undefined ? Math.round(reconnectAt - dropAt) : null},
    peer: {views: views.length, lastPhase: last?.phase ?? null, lastRound: last?.round ?? null, lastScores: last?.scores ?? null},
    taps: taps.length, checks, passed: Object.values(checks).every(Boolean)
  };
  if (values.public) {
    summary.publicCheck = await publicCheck(values.public);
    summary.passed &&= summary.publicCheck.passed;
  }
  await writeFile(path.join(out, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
  process.exitCode = summary.passed ? 0 : 1;
} finally {
  try { peer?.ws.close(); } catch {}
  front?.close();
  if (egs && egs.child.exitCode === null) { egs.child.kill(); await egs.exited; }
  await rm(work, {recursive: true, force: true});
}
