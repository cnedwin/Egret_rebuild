// SPDX-License-Identifier: Apache-2.0
// Run as the final service user. Secrets are read from stdin or owner-only
// state. A release contains only code, its manifest and the reviewed game.
import { randomBytes } from 'node:crypto';
import { constants } from 'node:fs';
import { request } from 'node:http';
import { cp, open, lstat, readdir, mkdir, readFile, readlink, realpath, rename, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isIPv4, createConnection } from 'node:net';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { verifyKit } from './linux-kit.mjs';
import { consume, issue, redeem } from './linux-join.mjs';

const key = () => randomBytes(32).toString('hex');
const hash = /^[a-f0-9]{64}$/;
const here = dirname(fileURLToPath(import.meta.url));
function check(ok, message = 'Invalid host configuration') {
  if (!ok) throw new Error(message);
}

function directory(value) {
  check(typeof value === 'string' && /^(?:\/[a-zA-Z0-9_-]+)+$/.test(value), 'Use an absolute private Linux directory');
  return value;
}

async function privateRoot(root) {
  const stat = await lstat(root);
  check(stat.isDirectory() && stat.uid === process.getuid() && !(stat.mode & 0o077)
    && await realpath(root) === root, 'Use a private, service-owned directory without links');
}

function fields(data, allowed) {
  check(data && typeof data === 'object' && !Array.isArray(data) && Object.keys(data).every(k => allowed.includes(k)));
}

function integer(value, max) {
  check(Number.isSafeInteger(value) && value >= 1 && value <= max);
  return String(value);
}

function validateHost({ hostId, meshAddress, port, maxNodes, mode }) {
  check(typeof hostId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(hostId));
  const [ip, endpoint, ...rest] = String(meshAddress).split(':');
  check(!rest.length && isIPv4(ip) && /^(10\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|127\.)/.test(ip)
    && endpoint === integer(Number(endpoint), 65535));
  check(['adaptive', 'auto', 'fixed'].includes(mode));
  integer(port, 65535);
  integer(maxNodes, 16);
}

function argumentsFor(host, { secret, databaseUrl, profile }, dir) {
  validateHost(host);
  check(typeof secret === 'string' && /^[a-f0-9]{64}$/.test(secret) && secret !== host.admin);
  check(typeof databaseUrl === 'string' && /^postgres(ql)?:\/\//.test(databaseUrl)
    && !/[\s\0]/.test(databaseUrl) && URL.canParse(databaseUrl));
  fields(profile, ['gameOrigin', 'ruleWorkers', 'turnTables', 'turnMemoryMiB', 'statelessRulesSha256']);
  const args = ['--project', join(dir, 'project'), 'fleet', '--host-id', host.hostId, '--mesh', host.meshAddress,
    '--port', String(host.port), '--max-nodes', String(host.maxNodes)];
  if (host.mode !== 'fixed') args.push('--' + host.mode);
  if (profile.gameOrigin !== undefined) {
    const url = URL.parse(profile.gameOrigin);
    check(url?.protocol === 'https:' && url.origin === profile.gameOrigin);
    args.push('--game-origin', url.origin);
  }
  if (profile.ruleWorkers !== undefined) args.push('--rule-workers', integer(profile.ruleWorkers, 64));
  if (profile.turnTables !== undefined) {
    check(profile.ruleWorkers && typeof profile.statelessRulesSha256 === 'string' && hash.test(profile.statelessRulesSha256));
    args.push('--turn-tables', integer(profile.turnTables, 256), '--stateless-rules-sha256', profile.statelessRulesSha256);
    if (profile.turnMemoryMiB !== undefined) {
      check(profile.turnMemoryMiB >= 4);
      args.push('--turn-memory-mib', integer(profile.turnMemoryMiB, 1024));
    }
  } else check(profile.turnMemoryMiB === undefined && profile.statelessRulesSha256 === undefined);
  return args;
}

async function readInput() {
  let value = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) {
    value += chunk;
    check(value.length <= 16384);
  }
  return value.trim();
}

async function configuration(root, file) {
  const path = join(root, file + '.json');
  const stat = await lstat(path);
  check(stat.isFile() && stat.nlink === 1 && stat.uid === process.getuid() && !(stat.mode & 0o077));
  return JSON.parse(await readFile(path, 'utf8'));
}

// A single atomic symlink contains both digests. There is no interval
// where a partially installed release can destroy the rollback target.
async function select(root, digest, previous = digest) {
  check(hash.test(digest) && hash.test(previous));
  const slot = 'slot-' + digest + '-' + previous + '-' + key();
  await symlink('releases/' + digest, join(root, slot));
  const tmp = join(root, '.link-' + key());
  await symlink(slot, tmp);
  await rename(tmp, join(root, 'current'));
}

async function selection(root) {
  const link = await readlink(join(root, 'current'));
  check(/^slot-[a-f0-9]{64}-[a-f0-9]{64}-[a-f0-9]{64}$/.test(link));
  const [, digest, previous] = link.split('-');
  check(await readlink(join(root, link)) === 'releases/' + digest);
  return { digest, previous };
}

async function installed(root, digest) {
  const dir = join(root, 'releases', digest);
  const plan = await verifyKit(dir, digest);
  return { dir, digest, plan };
}

// Never update individual files in the running kit. Re-verify after copying,
// before making the new tree reachable via the current symlink.
async function stage(root, digest) {
  await verifyKit(here, digest);
  const versions = join(root, 'releases');
  await mkdir(versions, { recursive: true, mode: 0o700 });
  await privateRoot(versions);
  const dest = join(versions, digest);
  const exists = await lstat(dest).then(() => true, e => {
    if (e.code !== 'ENOENT') throw e;
    return false;
  });
  if (exists) {
    try { return await verifyKit(dest, digest); }
    catch { /* Preserve the damaged copy for inspection after staging. */ }
  }
  {
    const tmp = join(versions, '.pending-' + key());
    await cp(here, tmp, { recursive: true, force: false, errorOnExist: true });
    await verifyKit(tmp, digest);
    // A failed process can leave this digest absent. A second upgrade
    // from a trusted external kit repairs it without executing the old tree.
    if (exists) await rename(dest, join(versions, '.damaged-' + key()));
    await rename(tmp, dest);
  }
  return verifyKit(dest, digest);
}

function compatible(plan, profile) {
  if (profile.turnTables !== undefined) check(plan.rulesHash === profile.statelessRulesSha256, 'Reapprove this rule build separately');
}

async function initialize(root, digest, source, remote) {
  check(!root.startsWith(here + '/'));
  const plan = await verifyKit(here, digest);
  const input = JSON.parse(await readInput());
  const local = ['port', 'maxNodes', 'mode'];
  fields(input, [...local, ...(source ? ['token'] : ['databaseUrl', 'hostId', 'meshAddress', 'profile'])]);
  const options = { port: input.port ?? 8787, maxNodes: input.maxNodes ?? 4, mode: input.mode ?? 'adaptive' };
  validateHost({ ...options, hostId: 'check', meshAddress: '127.0.0.1:1' });
  const enrollment = source ? await redeem(source, remote, input.token) : { ...input, kitDigest: digest, secret: key() };
  check(enrollment.kitDigest === digest, 'Enrollment requires the same verified kit');
  const { hostId, meshAddress, databaseUrl, secret, profile = {} } = enrollment;
  const host = { hostId, meshAddress, ...options, admin: key() };
  const cluster = { databaseUrl, secret, profile };
  argumentsFor(host, cluster, root);
  compatible(plan, profile);
  await mkdir(root, { mode: 0o700 });
  await privateRoot(root);
  await stage(root, digest);
  for (const [name, body] of Object.entries({ host, cluster })) {
    await writeFile(join(root, name + '.json'), JSON.stringify(body) + '\n', { mode: 0o600, flag: 'wx' });
  }
  await select(root, digest);
  return { hostId, port: host.port, digest };
}

// Verify the already connected socket against the service process before
// sending an operator credential. A different listener can reuse a stopped port.
async function verifyPeer(root, socket) {
  const { pid, digest } = await configuration(root, 'process');
  check(Number.isSafeInteger(pid) && pid > 0 && digest === (await selection(root)).digest);
  const proc = '/proc/' + pid;
  check(await readlink(proc + '/exe') === join(root, 'releases', digest, 'bin/egs'));
  const address = port => '0100007F:' + port.toString(16).toUpperCase().padStart(4, '0');
  const here = address(socket.localPort), peer = address(socket.remotePort);
  // The accept loop may not have picked up a newly connected socket yet.
  for (let i = 0; i < 6; ++i) {
    const lines = (await readFile(proc + '/net/tcp', 'utf8')).split('\n');
    const row = lines.map(line => line.trim().split(/\s+/)).find(r => r[1] === peer && r[2] === here && r[3] === '01');
    if (row && /^[1-9][0-9]*$/.test(row[9])) {
      for (const fd of await readdir(proc + '/fd')) {
        if (await readlink(proc + '/fd/' + fd).catch(() => '') === 'socket:[' + row[9] + ']') return;
      }
    }
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error('Unverified service');
}

async function admin(root, host, change) {
  const socket = createConnection({host:'127.0.0.1', port:host.port});
  socket.on('error', () => {});
  const timer = setTimeout(() => socket.destroy(), 8000);
  try {
    await once(socket, 'connect', {signal:AbortSignal.timeout(8000)});
    await verifyPeer(root, socket);
    check(!socket.destroyed);
    const path = change === undefined ? 'capacity' : 'host-drain';
    const req = request({ hostname:'127.0.0.1', port:host.port, path:'/v1/admin/' + path,
      method: change === undefined ? 'GET' : 'POST', createConnection: () => socket,
      headers:{ authorization:'Bearer ' + host.admin, connection:'close' } });
    const reply = once(req, 'response');
    req.end(change === undefined ? undefined : JSON.stringify(change));
    const [res] = await reply;
    check(res.statusCode === 200, 'The local operator endpoint refused the request');
    let text = '';
    res.setEncoding('utf8');
    for await (const part of res) {
      text += part;
      check(text.length <= 1024 * 1024);
    }
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
    socket.destroy();
  }
}

async function capacity(root, host, change) {
  let data = await admin(root, host);
  const here = () => {
    const local = data.mesh?.hosts?.find(h => h.hostId === host.hostId);
    check(local && data.mesh.hostId === host.hostId, 'Cannot verify the local fleet');
    return local;
  };
  let local = here();
  if (change !== undefined) {
    // Only use the legacy request when the router lacks guarded operations.
    const body = { draining: change };
    if (Object.hasOwn(data.mesh, 'drainRevision')) {
      const revision = data.mesh.drainRevision;
      check(Number.isSafeInteger(revision) && revision >= 0 && local.draining === data.mesh.draining &&
        local.online === true, 'Cannot verify the local fleet');
      Object.assign(body, { hostId: host.hostId, revision });
    }
    await admin(root, host, body);
    data = await admin(root, host);
    local = here();
    check(local.draining === change, 'Cannot verify the local fleet');
  }
  return { hostId: host.hostId, draining: local.draining, active: data.activeRooms, pending: data.reservedRooms,
    // Lease and booking counts overlap heartbeat counters. Do not add them.
    leases: data.mesh.activeLeases ?? null, bookings: data.mesh.outstandingBookings ?? null,
    truncated: data.mesh.truncated ?? null,
    sockets: data.connections, ingress: data.mesh.routerConnections, processes: data.nodes.length,
    peers: data.mesh.hosts.filter(h => h.reachable && h.hostId !== host.hostId).map(h => h.hostId) };
}

// Hold an advisory lock for the entire server lifetime. The kernel releases
// it after a crash. The maintenance commands never signal a running process.
async function locked(root, run) {
  const { O_RDWR, O_CREAT, O_NOFOLLOW, O_NONBLOCK } = constants;
  const lock = await open(join(root, 'service.lock'), O_RDWR | O_CREAT | O_NOFOLLOW | O_NONBLOCK, 0o600);
  try {
    const file = await lock.stat();
    check(file.isFile() && file.nlink === 1 && file.uid === process.getuid() && !(file.mode & 0o077));
    // flock(2) attaches to the shared open file description. Keep the
    // descriptor open in the supervisor for the whole child lifetime.
    const child = spawn('/usr/bin/flock', ['--nonblock', '3'], {
      stdio: ['ignore', 'ignore', 'inherit', lock.fd]
    });
    const [status] = await once(child, 'exit');
    check(status === 0, 'Service busy or operation failed');
    return await run(lock.fd);
  } finally {
    await lock.close();
  }
}

async function serve(root, current, host, cluster, fd) {
  const argv = argumentsFor(host, cluster, current.dir);
  compatible(current.plan, cluster.profile);
  const bin = join(current.dir, 'bin');
  const child = spawn(join(bin, 'egs'), argv, {
    cwd: root, stdio: ['ignore', 'inherit', 'inherit', fd],
    env: { PATH: bin + ':/usr/bin:/bin', HOME: root, LANG: 'C',
      EGS_DATABASE_URL: cluster.databaseUrl, EGS_SECRET: cluster.secret, EGS_ADMIN_KEY: host.admin }
  });
  const done = once(child, 'exit');
  const stop = () => child.kill('SIGTERM');
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  try {
    const tmp = join(root, '.pid-' + key());
    await writeFile(tmp, JSON.stringify({ pid: child.pid, digest: current.digest }), { flag: 'wx', mode: 0o600 });
    await rename(tmp, join(root, 'process.json'));
  } catch (error) {
    stop();
    throw error;
  }
  const [status, signal] = await done;
  check(status === 0 || signal === 'SIGTERM', 'Service busy or operation failed');
}

function service(root) {
  return [
    '[Unit]', 'Description=Egret Game Server Fleet', 'After=network-online.target',
    '[Service]', 'Type=simple', 'WorkingDirectory=' + root,
    'ExecStart=' + root + '/current/bin/node ' + root + '/current/linux-host.mjs start ' + root,
    'Restart=on-failure', 'RestartSec=8', 'TimeoutStopSec=30', 'KillMode=mixed',
    'UMask=0077', 'NoNewPrivileges=true', '[Install]', 'WantedBy=default.target', ''
  ].join('\n');
}

async function main([op, root, ...args]) {
  check(process.platform === 'linux' && process.getuid() !== 0, 'Use a non-root Linux service account');
  process.umask(0o077);
  directory(root);
  if (op === 'init' || op === 'join') {
    check(args.length === (op === 'init' ? 1 : 3) && args.every(Boolean));
    return initialize(root, ...args);
  }
  await privateRoot(root);
  if (op === 'unit' && !args.length) return service(root);
  if (op === 'consume' && !args.length) {
    check(!process.stdout.isTTY);
    return consume(root, await readInput());
  }
  const host = await configuration(root, 'host');
  check(typeof host.admin === 'string' && hash.test(host.admin));
  validateHost(host);
  if (['status', 'drain', 'resume'].includes(op) && !args.length) {
    return capacity(root, host, op === 'status' ? undefined : op === 'drain');
  }
  const cluster = await configuration(root, 'cluster');
  argumentsFor(host, cluster, root);
  if (['start', 'upgrade', 'rollback'].includes(op)) {
    check(args.length === (op === 'upgrade' ? 1 : 0));
    return locked(root, async fd => {
      const { digest, previous } = await selection(root);
      if (op === 'start') return serve(root, await installed(root, digest), host, cluster, fd);
      // A bad current tree must not prevent recovery from an intact version.
      const next = op === 'upgrade'
        ? { digest: args[0], plan: await stage(root, args[0]) }
        : await installed(root, previous);
      compatible(next.plan, cluster.profile);
      if (next.digest !== digest) await select(root, next.digest, digest);
      return { digest: next.digest, replaced: digest };
    });
  }
  const current = await installed(root, (await selection(root)).digest);
  compatible(current.plan, cluster.profile);
  if (op === 'invite' && args.length === 2) {
    check(!process.stdout.isTTY && host.hostId !== args[0] && host.meshAddress !== args[1]);
    return { token: issue(root, ...args, current.digest) };
  }
  check(op === 'doctor' && !args.length, 'Unknown operation');
  return { digest: current.digest, node: current.plan.node, egs: current.plan.egs,
    hostId: host.hostId, mode: host.mode, maxNodes: host.maxNodes, port: host.port };
}

try {
  const result = await main(process.argv.slice(2));
  if (result !== undefined) process.stdout.write(typeof result === 'string' ? result : JSON.stringify(result) + '\n');
} catch (e) {
  // Enrollment and validation may involve a database URL or SSH input.
  // Never expose their contents in output, even on parse failure.
  const safe = ['Use a non-root Linux service account', 'Use an absolute private Linux directory',
    'Use a private, service-owned directory without links', 'Invalid host configuration',
    'Reapprove this rule build separately', 'The local operator endpoint refused the request',
    'Service busy or operation failed', 'Unknown operation', 'Enrollment requires the same verified kit'];
  console.error(safe.includes(e.message) ? e.message : 'EGS host operation failed. Check permissions, kit digest, parameters and service state.');
  process.exitCode = 1;
}
