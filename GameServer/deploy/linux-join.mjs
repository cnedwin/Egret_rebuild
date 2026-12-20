// SPDX-License-Identifier: Apache-2.0
// Source operations are synchronous, short-lived Linux CLI operations.
// No bearer token, shared secret or database URL is stored in a join record.
import childProcess from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { isIPv4 } from 'node:net';
import os from 'node:os';
import { isAbsolute, join } from 'node:path';

const TTL = 120_000;
const slots = 32;
const limit = 64 * 1024;
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const failure = () => new Error('Cluster join failed');
function check(condition) {
  if (!condition) throw failure();
}

function binding(hostId, meshAddress, kitDigest) {
  check(typeof hostId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(hostId));
  check(typeof meshAddress === 'string' && meshAddress.length <= 21);
  const [ip, port, rest] = meshAddress.split(':');
  check(rest === undefined && isIPv4(ip) && /^(10\.|172\.(1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(ip));
  check(/^[1-9]\d{0,4}$/.test(port) && Number(port) <= 65535);
  check(typeof kitDigest === 'string' && /^[a-fA-F0-9]{64}$/.test(kitDigest));
  return { hostId, meshAddress, kitDigest: kitDigest.toLowerCase() };
}

function profileValue(value, depth = 0) {
  check(depth <= 24);
  if (typeof value === 'number') check(Number.isFinite(value));
  if (!value || typeof value !== 'object') return;
  for (const [key, field] of Object.entries(value)) {
    const name = key.toLowerCase().replace(/[^a-z0-9]/g, '');
    check(!/admin|secret|password|credential|token|databaseurl/.test(name));
    check(!['proto', 'constructor', 'prototype'].includes(name));
    profileValue(field, depth + 1);
  }
}

function projection(id, { databaseUrl, secret, profile }) {
  check(typeof databaseUrl === 'string' && /^postgres(ql)?:\/\//.test(databaseUrl) &&
    !/[\s\0]/.test(databaseUrl) && URL.canParse(databaseUrl));
  check(typeof secret === 'string' && Buffer.byteLength(secret) >= 32 && !/[\r\n\0]/.test(secret));
  check(profile && typeof profile === 'object' && !Array.isArray(profile));
  profileValue(profile);
  const result = { ...id, databaseUrl, secret, profile };
  check(Buffer.byteLength(JSON.stringify(result)) < limit);
  return result;
}

function json(bytes) {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
}

// Never follow a record or secret file symlink, or block on a FIFO.
// current itself may be a release symlink managed by linux-host.
function read(path, max, privateFile = false) {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const fd = fs.openSync(path, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  try {
    const stat = fs.fstatSync(fd);
    check(stat.isFile() && stat.size > 0 && stat.size <= max);
    if (privateFile) check(stat.uid === os.userInfo().uid && (stat.mode & 0o077) === 0 && stat.nlink === 1);
    const bytes = Buffer.alloc(stat.size + 1);
    let used = 0;
    while (used < bytes.length) {
      const n = fs.readSync(fd, bytes, used, bytes.length - used, null);
      if (!n) break;
      used += n;
    }
    check(used === stat.size);
    return bytes.subarray(0, used);
  } finally { fs.closeSync(fd); }
}

function source(root, id) {
  check(digest(read(join(root, 'current', 'inventory.json'), 8 * 1024 * 1024)) === id.kitDigest);
  return projection(id, json(read(join(root, 'cluster.json'), limit, true)));
}

function directory(path, mask) {
  const s = fs.lstatSync(path);
  check(s.isDirectory() && s.uid === os.userInfo().uid && (s.mode & mask) === 0);
  return s;
}

function store(root, issuing) {
  check(os.platform() === 'linux' && isAbsolute(root));
  directory(root, 0o022);
  const path = join(root, '.join');
  if (issuing) {
    source(root, issuing);
    try { fs.mkdirSync(path, { mode: 0o700 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  directory(path, 0o077);
  return path;
}

function removeEmpty(path) {
  try { fs.rmdirSync(path); }
  catch (error) {
    // Another issuer may already have published a nonempty replacement.
    if (!['ENOENT', 'ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
  }
}

// Sweep only our own retired records. A stale reader can never unlink a
// successor because its file name contains the original token digest.
function sweep(path, now) {
  for (const name of fs.readdirSync(path)) {
    const staging = /^new-[a-zA-Z0-9]{6}$/.test(name);
    if (!staging && !/^slot-\d{1,2}$/.test(name)) continue;
    const dir = join(path, name);
    try {
      const s = directory(dir, 0o077);
      if (staging && s.mtimeMs > now - TTL) continue;
      const files = fs.readdirSync(dir);
      if (files.length === 0) { removeEmpty(dir); continue; }
      if (files.length !== 1 || !/^[0-9a-f]{64}\.json$/.test(files[0])) continue;
      const file = join(dir, files[0]);
      if (!staging) {
        try {
          const { expiresAt } = json(read(file, 1024, true));
          if (Number.isSafeInteger(expiresAt) && expiresAt > now && expiresAt <= Date.now() + TTL) continue;
        } catch {
          // Isolate malformed or unreadable records. The directory timestamp
          // also bounds abandoned files when no expiry can be decoded.
          if (s.mtimeMs > now - TTL) continue;
        }
      }
      fs.unlinkSync(file);
      removeEmpty(dir);
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}

export function issue(root, hostId, meshAddress, kitDigest) {
  try {
    const id = binding(hostId, meshAddress, kitDigest);
    const path = store(root, id);
    sweep(path, Date.now());
    const token = randomBytes(32).toString('hex');
    const tmp = fs.mkdtempSync(join(path, 'new-'));
    const file = join(tmp, digest(token) + '.json');
    let published = false;
    try {
      const record = { ...id, expiresAt: Date.now() + TTL };
      fs.writeFileSync(file, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
      // Linux rename cannot replace a nonempty directory. Publish one complete
      // record per slot, even with simultaneous issuers or an interrupted CLI.
      for (let i = 0; i < slots; ++i) {
        const dir = join(path, 'slot-' + i);
        if (fs.existsSync(dir)) continue;
        try {
          fs.renameSync(tmp, dir);
          published = true;
          return token;
        } catch (error) {
          if (!['ENOTEMPTY', 'EEXIST'].includes(error.code)) throw error;
        }
      }
      throw failure();
    } finally {
      if (!published) {
        fs.rmSync(file, { force: true });
        removeEmpty(tmp);
      }
    }
  } catch { throw failure(); }
}

function validToken(value) {
  check(typeof value === 'string' && /^[a-f0-9]{64}$/.test(value));
}

export function consume(root, token) {
  try {
    validToken(token);
    const path = store(root);
    sweep(path, Date.now());
    const name = digest(token) + '.json';
    for (let i = 0; i < slots; ++i) {
      const dir = join(path, 'slot-' + i);
      const file = join(dir, name);
      let record;
      try {
        directory(dir, 0o077);
        record = json(read(file, 1024, true));
      } catch (error) {
        if (error.code === 'ENOENT') continue;
        throw error;
      }
      // Only the winner of unlink can access cluster credentials. A failed
      // inventory check, failed transfer or lost reply requires a new token.
      fs.unlinkSync(file);
      removeEmpty(dir);
      const { hostId, meshAddress, kitDigest, expiresAt } = record;
      const now = Date.now();
      check(Number.isSafeInteger(expiresAt) && now < expiresAt && expiresAt <= now + TTL);
      const result = source(root, binding(hostId, meshAddress, kitDigest));
      check(Date.now() < expiresAt);
      return result;
    }
    throw failure();
  } catch { throw failure(); }
}

// No ssh_config command substitutions, proxy commands, connection sharing,
// password prompts or forwards. Trust only pre-provisioned known_hosts.
const sshOptions = [
  '-F', '/dev/null', '-T', '-a', '-x',
  '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', 'UpdateHostKeys=no',
  '-o', 'PasswordAuthentication=no', '-o', 'KbdInteractiveAuthentication=no',
  '-o', 'PreferredAuthentications=publickey', '-o', 'ClearAllForwardings=yes',
  '-o', 'ForwardAgent=no', '-o', 'ForwardX11=no', '-o', 'ConnectTimeout=5'
];

function remote(sshTarget, root, token) {
  return new Promise((accept, reject) => {
    const command = root + '/current/bin/node ' + root + '/current/linux-host.mjs consume ' + root;
    const env = { PATH: '/usr/bin:/bin' };
    if (process.env.SSH_AUTH_SOCK) env.SSH_AUTH_SOCK = process.env.SSH_AUTH_SOCK;
    const child = childProcess.spawn('ssh', [...sshOptions, '--', sshTarget, command], {
      env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
    });
    const chunks = [];
    let size = 0, finished = false;
    const deadline = setTimeout(fail, 15000);
    function fail() {
      if (finished) return;
      finished = true;
      clearTimeout(deadline);
      child.stdin?.destroy();
      child.stdout?.destroy();
      child.stderr?.destroy();
      try { child.kill('SIGKILL'); } catch { /* Already gone. */ }
      reject(failure());
    }
    child.on('error', fail);
    if (!child.stdin || !child.stdout || !child.stderr) return fail();
    for (const stream of [child.stdin, child.stdout, child.stderr]) stream.on('error', fail);
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => {
        if (finished) return;
        size += chunk.length;
        if (size > limit) return fail();
        if (stream === child.stdout) chunks.push(chunk);
      });
    }
    child.once('close', (code, signal) => {
      if (finished) return;
      if (signal || code !== 0) return fail();
      finished = true;
      clearTimeout(deadline);
      accept(Buffer.concat(chunks));
    });
    try { child.stdin.end(token + '\n'); } catch { fail(); }
  });
}

export async function redeem(sshTarget, remoteDirectory, token) {
  try {
    validToken(token);
    check(typeof sshTarget === 'string' && sshTarget.length <= 318 &&
      /^(?:[a-zA-Z0-9_][a-zA-Z0-9_-]{0,63}@)?[a-zA-Z0-9][a-zA-Z0-9.-]*$/.test(sshTarget));
    check(typeof remoteDirectory === 'string' && remoteDirectory.length <= 512 &&
      /^(?:\/[a-zA-Z0-9_-]+)+$/.test(remoteDirectory));
    const reply = json(await remote(sshTarget, remoteDirectory, token));
    const { hostId, meshAddress, kitDigest } = reply;
    check(Object.keys(reply).length === 6);
    return projection(binding(hostId, meshAddress, kitDigest), reply);
  } catch { throw failure(); }
}
