// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { WebSocket } from 'ws';
import { compareVersions } from './engine-versions.mjs';
import { compatible, hostEnvironment, latestHost, resolveHost } from './egs-install.mjs';

function loopback(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('EGS 本机端口无效');
  return 'http://127.0.0.1:' + port;
}

// A listening TCP port or a working website alone is not a playable EGS endpoint.
export async function probeEgs(port, signal) {
  const base = loopback(port);
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(3500)]);
  const response = await fetch(base + '/healthz', { signal: deadline, redirect: 'error' });
  if (!response.ok) throw new Error('服务未就绪');
  const bytes = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > 16384) throw new Error('无效的服务状态');
    bytes.push(chunk);
  }
  const data = JSON.parse(Buffer.concat(bytes).toString());
  if (
    data.version !== 1 ||
    !/^[0-9a-f]{64}$/.test(data.buildHash) ||
    !/^[a-z0-9_-]{1,48}$/i.test(data.game) ||
    typeof data.nodeId !== 'string'
  )
    throw new Error('不是兼容的 EGS 服务');
  const socket = new WebSocket(base.replace('http:', 'ws:') + '/v1/socket', {
    origin: base,
    handshakeTimeout: 3000,
    maxPayload: 16384
  });
  socket.on('error', () => {});
  try {
    await once(socket, 'open', { signal: deadline });
  } finally {
    socket.terminate();
  }
  return { port, game: data.game, protocol: data.version, hash: data.buildHash };
}

async function launch(host, env, signal, origin) {
  const args = ['--project', host.project, 'dev', '--port', '0'];
  if (/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin)) args.push('--wing-origin', origin);
  const child = spawn(host.binary, args, {
    cwd: host.project,
    env: hostEnvironment(env),
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true
  });
  const terminate = () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
  };
  process.once('exit', terminate);
  const closed = new Promise(resolve =>
    child.once('close', () => {
      process.off('exit', terminate);
      resolve();
    })
  );
  const ready = Promise.withResolvers();
  const reader = createInterface({ input: child.stdout });
  const fail = () => ready.reject(new Error('EGS 启动失败，请检查主机版本、工程和 Node 环境'));
  child.once('error', fail);
  reader.once('line', ready.resolve);
  closed.then(fail);
  const timeout = setTimeout(fail, 18000);
  const dispose = async () => {
    if (child.exitCode === null && !child.signalCode) child.kill();
    const kill = setTimeout(() => child.kill('SIGKILL'), 2000);
    try {
      await closed;
    } finally {
      clearTimeout(kill);
    }
  };
  signal.addEventListener('abort', fail, { once: true });
  try {
    const data = JSON.parse(await ready.promise);
    const base = loopback(data.port);
    if (!/^[\w-]{1,64}$/.test(data.roomId) || !/^[\w-]+$/.test(data.game)) throw new Error();
    const links = {};
    for (const seat of ['p1', 'p2', 'spectator']) {
      const url = data.links?.[seat];
      const prefix = base + '/?roomId=' + data.roomId + '&game=' + data.game + '#ticket=' + seat + '.';
      if (typeof url !== 'string' || !url.startsWith(prefix) || !/^[\w.-]{1,256}$/.test(url.slice(prefix.length)))
        throw new Error();
      links[seat] = url;
    }
    const proof = await probeEgs(data.port, signal);
    if (proof.game !== data.game || child.exitCode !== null) throw new Error();
    // A restarted room may reuse its predecessor's port and game. Keep invitations private.
    return { ...host, ...proof, instance: randomUUID(), links, dispose, closed };
  } catch {
    await dispose();
    throw new Error('EGS 未能提供有效的双人试玩房间，请检查项目和本机端口后重试');
  } finally {
    reader.close();
    clearTimeout(timeout);
    signal.removeEventListener('abort', fail);
  }
}

/** Only the process started by this workbench can be stopped or replaced. */
export function createEgsService({ root, env = process.env, lookup = latestHost, install = resolveHost }) {
  let running, pending, checking, available, controller;
  let phase = 'idle',
    error = '',
    warning = '',
    checked = 0;
  const status = () => ({
    phase,
    error,
    warning,
    checked,
    latest: available?.version,
    ...(running && {
      source: running.source,
      port: running.port,
      game: running.game,
      version: running.version,
      protocol: running.protocol,
      canPlay: Boolean(running.links),
      instance: running.instance,
      update: Boolean(
        compatible(available?.version) && running.version && compareVersions(available.version, running.version) > 0
      )
    })
  });
  async function check(force = true) {
    if (!force && Date.now() - checked < 6 * 3600000) return status();
    if (!checking)
      checking = (async () => {
        try {
          available = await lookup(AbortSignal.timeout(10000));
          warning = compatible(available.version) ? '' : '新版本需要先核对 Wing 兼容性。';
          checked = Date.now();
        } catch {
          warning = '暂时无法查询新版本，本机试玩不受影响。';
        } finally {
          checking = undefined;
        }
      })();
    await checking;
    return status();
  }
  async function connect(update, origin, signal) {
    phase = 'discovering';
    error = '';
    if (!update && running) {
      try {
        const proof = await probeEgs(running.port, signal);
        if (proof.hash !== running.hash) throw new Error();
        phase = 'ready';
        return;
      } catch {
        await running?.dispose?.();
        running = undefined;
      }
    }
    if (!update) {
      // Do not scan the network. EGS dev listens here by default. An explicit
      // local port is authoritative, so a typo cannot silently create a new room.
      const port = Number(env.EGS_LOCAL_PORT || 8787);
      try {
        const proof = await probeEgs(port, signal);
        signal.throwIfAborted();
        running = { ...proof, source: 'external' };
        phase = 'ready';
        return;
      } catch {
        if (env.EGS_LOCAL_PORT) throw new Error('指定端口没有可用的 EGS，请检查 EGS_LOCAL_PORT。');
      }
    }
    signal.throwIfAborted();
    if (update && (running?.source !== 'managed' || !status().update)) throw new Error('当前服务无法由 Wing 自动升级');
    const host = await install({
      root,
      env,
      update: update ? available : undefined,
      lookup,
      signal,
      report: label => {
        phase = label;
      }
    });
    signal.throwIfAborted();
    phase = 'starting';
    const next = await launch(host, env, signal, origin);
    if (signal.aborted) {
      await next.dispose();
      return;
    }
    const old = running;
    running = next;
    phase = 'ready';
    next.closed.then(() => {
      if (running === next) {
        running = undefined;
        phase = 'error';
        error = '本地 EGS 已退出，可重新连接。';
      }
    });
    await old?.dispose?.();
  }
  function start(update = false, origin = '') {
    if (!pending) {
      controller = new AbortController();
      const { signal } = controller;
      pending = connect(update, origin, signal)
        .catch(reason => {
          if (signal.aborted) return;
          phase = running ? 'ready' : 'error';
          if (reason.code === 'ENGINE_INTEGRITY') {
            error = running ? 'EGS 下载校验失败，已保留原服务。' : 'EGS 下载校验失败，已拒绝安装。请稍后重试。';
            return;
          }
          error =
            reason.message?.includes('EGS') || reason.message?.includes('Rust')
              ? reason.message
              : '安装失败，请检查网络或本机写入权限后重试。';
        })
        .finally(() => {
          pending = undefined;
          controller = undefined;
        });
    }
    return pending;
  }
  async function stop() {
    controller?.abort();
    await pending;
    const owned = running;
    running = undefined;
    await owned?.dispose?.();
    error = '';
    phase = 'idle';
    return status();
  }
  // Opening the panel may discover an existing service. It never installs anything.
  async function inspect() {
    if (pending || phase === 'error') return status();
    const snapshot = running;
    const port = snapshot?.port || Number(env.EGS_LOCAL_PORT || 8787);
    try {
      const proof = await probeEgs(port, AbortSignal.timeout(4000));
      if (snapshot !== running || pending) return status();
      if (snapshot && snapshot.hash !== proof.hash) throw new Error();
      if (!snapshot) running = { ...proof, source: 'external' };
      phase = 'ready';
    } catch {
      if (snapshot && snapshot === running && !pending) {
        running = undefined;
        phase = 'error';
        error = '本地连接已断开，请重新连接。';
        await snapshot.dispose?.();
      }
    }
    return status();
  }
  return {
    status,
    start,
    check,
    stop,
    inspect,
    // Invitation fragments are only handed to explicit, same-origin local play requests.
    async invitations() {
      if (!running?.links || phase !== 'ready') return;
      const selected = running;
      const proof = await probeEgs(selected.port, AbortSignal.timeout(4000));
      if (running === selected && proof.hash === selected.hash) return selected.links;
    }
  };
}
