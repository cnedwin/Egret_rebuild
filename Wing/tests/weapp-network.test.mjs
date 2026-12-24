// SPDX-License-Identifier: Apache-2.0
// The network of a mini-game: what a page can send to its server and hear from it, a WeChat or Douyin package can too.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { transformSync } from 'esbuild';
import { strFromU8, unzipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { generateEgret7WeappAdapterJs, verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

// As an export lowers it.
const adapters = Object.fromEntries(
  ['wechat', 'douyin'].map(platform => [
    platform,
    transformSync(generateEgret7WeappAdapterJs(platform), { target: 'es2018' }).code
  ])
);
const bytesOf = text => new TextEncoder().encode(text).buffer;
const later = () => new Promise(resolve => setImmediate(resolve));

/** The scope of a game on a host that answers as `calls` says, with the names of a page that the adapter has made. */
function scope(platform = 'wechat', calls = {}) {
  const host = {
    ArrayBuffer,
    setTimeout,
    clearTimeout,
    console: { error: (...told) => assert.fail(told.join(' ')), warn() {} }
  };
  host[platform === 'douyin' ? 'tt' : 'wx'] = {
    createCanvas: () => ({
      getContext() {
        return this;
      }
    }),
    getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844, pixelRatio: 3 }),
    ...calls
  };
  vm.runInNewContext(adapters[platform], host);
  return host;
}

for (const platform of ['wechat', 'douyin'])
  test(`a game on ${platform} sends its method, headers and body, and reads all of the answer`, async () => {
    const asked = [];
    const { fetch, Headers, URLSearchParams, URL } = scope(platform, {
      request(given) {
        asked.push(given);
        given.success({
          statusCode: 201,
          header: { 'Content-Type': 'application/json', 'X-Round': 7 },
          data: bytesOf('{"名次":3}')
        });
      }
    });
    const answer = await fetch('https://api.example.com/scores#top', {
      method: 'post',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer test' },
      body: JSON.stringify({ score: 42 })
    });
    assert.equal(asked[0].url, 'https://api.example.com/scores');
    assert.equal(asked[0].method, 'POST');
    assert.equal(asked[0].data, '{"score":42}');
    assert.deepEqual({ ...asked[0].header }, { 'content-type': 'application/json', authorization: 'Bearer test' });
    assert.deepEqual([answer.ok, answer.status], [true, 201]);
    assert.equal(answer.headers.get('x-round'), '7');
    assert.equal(answer.headers.get('absent'), null);
    assert.equal((await answer.json()).名次, 3);
    assert.equal(await (await answer.blob()).text(), '{"名次":3}');

    // A text, fields and bytes each say what they are, as in a page.
    const send = async (body, headers) => {
      await fetch(new URL('/log', 'https://api.example.com/a/b'), { method: 'PUT', body, headers });
      return asked.at(-1);
    };
    assert.equal((await send('你好')).header['content-type'], 'text/plain;charset=UTF-8');
    const fields = await send(new URLSearchParams({ name: '小 海', level: 2 }));
    assert.equal(fields.data, 'name=%E5%B0%8F+%E6%B5%B7&level=2');
    assert.equal(fields.header['content-type'], 'application/x-www-form-urlencoded;charset=UTF-8');
    const view = new Uint8Array([9, 1, 2, 9]).subarray(1, 3),
      packed = await send(view, new Headers([['x-kind', 'save']]));
    view.fill(0);
    assert.deepEqual([...new Uint8Array(packed.data)], [1, 2]);
    assert.deepEqual({ ...packed.header }, { 'x-kind': 'save' });
    assert.equal(packed.url, 'https://api.example.com/log');
    await assert.rejects(fetch('https://api.example.com/', { body: 'x' }), { name: 'TypeError' });
  });

test('a request that fails or that the game gives up is refused, and the server hears no more of it', async () => {
  const asked = [];
  let dropped = 0;
  const { fetch, AbortController } = scope('wechat', {
    request(given) {
      asked.push(given);
      return { abort: () => dropped++ };
    }
  });
  const lost = fetch('https://api.example.com/');
  asked[0].fail({ errMsg: 'request:fail url not in domain list' });
  await assert.rejects(lost, error => error.name === 'TypeError' && /not in domain list/.test(error.message));

  const leaving = new AbortController(),
    left = fetch('https://api.example.com/', { signal: leaving.signal });
  leaving.abort();
  await assert.rejects(left, { name: 'AbortError' });
  assert.equal(dropped, 1);
  await assert.rejects(fetch('https://api.example.com/', { signal: leaving.signal }), { name: 'AbortError' });
  assert.equal(asked.length, 2);
  // An error of the server is an answer, and an empty one comes as a text from some hosts.
  const refused = fetch('https://api.example.com/');
  asked[2].success({ statusCode: 503, data: '' });
  const { ok, status, arrayBuffer } = await refused;
  assert.deepEqual([ok, status, (await arrayBuffer()).byteLength], [false, 503, 0]);
});

/** A host whose one socket the test speaks for. */
function socketHost(platform = 'wechat') {
  const task = { sent: [], closed: [] };
  const game = scope(platform, {
    connectSocket(given) {
      task.given = given;
      for (const name of ['onOpen', 'onMessage', 'onError', 'onClose'])
        task[name] = tell => (task[name.slice(2)] = tell);
      task.send = message => task.sent.push(message);
      task.close = end => task.closed.push(end);
      return task;
    }
  });
  const open = (...given) => {
    const socket = new game.WebSocket(...given),
      told = [];
    for (const type of ['open', 'message', 'error', 'close']) socket['on' + type] = event => told.push(event);
    return { socket, told };
  };
  return { task, game, open };
}

for (const platform of ['wechat', 'douyin'])
  test(`a socket on ${platform} opens, speaks and closes as in a page`, async () => {
    const { task, game, open } = socketHost(platform),
      { WebSocket } = game;
    const { socket, told } = open('wss://game.example.com', ['room.v2']);
    const heard = [];
    socket.addEventListener('message', event => heard.push(event.data), { once: true });
    assert.equal(socket.url, 'wss://game.example.com/');
    assert.equal(socket.readyState, WebSocket.CONNECTING);
    assert.deepEqual([...task.given.protocols], ['room.v2']);
    assert.throws(() => socket.send('early'), { name: 'InvalidStateError' });
    task.Open({ header: { 'Sec-WebSocket-Protocol': 'room.v2' } });
    assert.deepEqual([socket.readyState, socket.protocol], [WebSocket.OPEN, 'room.v2']);

    socket.send('进入房间');
    const move = new Uint8Array([1, 2, 3]);
    socket.send(move.subarray(1));
    move.fill(0);
    assert.equal(task.sent[0].data, '进入房间');
    assert.deepEqual([...new Uint8Array(task.sent[1].data)], [2, 3]);
    assert.equal(socket.bufferedAmount, 6);
    for (const message of task.sent) message.success();
    assert.equal(socket.bufferedAmount, 0);

    task.Message({ data: '欢迎' });
    task.Message({ data: new Uint8Array([7, 8]).buffer });
    socket.binaryType = 'arraybuffer';
    task.Message({ data: new Uint8Array([9]).buffer });
    const [, text, blob, buffer] = told;
    assert.equal(text.data, '欢迎');
    assert.equal(text.origin, 'wss://game.example.com');
    assert.deepEqual([...new Uint8Array(await blob.data.arrayBuffer())], [7, 8]);
    assert.deepEqual([...new Uint8Array(buffer.data)], [9]);
    assert.deepEqual(heard, ['欢迎']);

    assert.throws(() => socket.close(1001), { name: 'InvalidAccessError' });
    socket.close(4000, '离开');
    assert.equal(socket.readyState, WebSocket.CLOSING);
    assert.deepEqual([task.closed[0].code, task.closed[0].reason], [4000, '离开']);
    task.Close({ code: 4000, reason: '离开' });
    task.Close({ code: 1006 });
    const ends = told.filter(event => event.type === 'close');
    assert.deepEqual(
      ends.map(({ code, reason, wasClean }) => [code, reason, wasClean]),
      [[4000, '离开', true]]
    );
    assert.equal(socket.readyState, WebSocket.CLOSED);
  });

test('a socket whose server is away closes after its error, once, whatever the host tells', async () => {
  const types = told => told.map(event => event.type);
  for (const fail of [
    ({ task }) => task.given.fail({ errMsg: 'connectSocket:fail' }),
    ({ task }) => task.Error({ errMsg: 'timeout' }),
    ({ task }) => (task.Error({ errMsg: 'timeout' }), task.Close({ code: 1006 }), task.given.fail({ errMsg: 'late' })),
    ({ socket }) => socket.close()
  ]) {
    const host = socketHost(),
      { socket, told } = host.open('wss://game.example.com/room');
    fail({ ...host, socket });
    await later();
    assert.deepEqual(types(told), ['error', 'close']);
    assert.deepEqual([told.at(-1).code, told.at(-1).wasClean, socket.readyState], [1006, false, 3]);
  }
  // A host without sockets, as the check of an export is, says so in the same way.
  const { WebSocket } = scope('wechat'),
    socket = new WebSocket('wss://game.example.com/room'),
    told = [];
  socket.onerror = socket.onclose = event => told.push(event);
  await later();
  assert.deepEqual(types(told), ['error', 'close']);
  assert.match(told[0].message, /connectSocket/);
  assert.throws(() => new WebSocket('room/7'), { name: 'SyntaxError' });
});

test('addresses of a server are read as in a page, and those of files stay as they were', () => {
  const { URL, URLSearchParams } = scope('wechat');
  const address = new URL('../list?page=2#end', 'https://api.example.com:8443/v1/games/7');
  assert.equal(address.href, 'https://api.example.com:8443/v1/list?page=2#end');
  assert.deepEqual([address.protocol, address.host, address.pathname], ['https:', 'api.example.com:8443', '/v1/list']);
  address.searchParams.append('标', '一 二');
  assert.equal(address.href, 'https://api.example.com:8443/v1/list?page=2&%E6%A0%87=%E4%B8%80+%E4%BA%8C#end');
  assert.equal(new URL('assets/model.bin', 'assets/../assets/ship/ship.gltf').href, 'assets/ship/assets/model.bin');
  assert.equal(new URL('tex.png', 'http://localhost/assets/ship.gltf').href, 'http://localhost/assets/tex.png');
  const inline = 'data:application/octet-stream;base64,AA//BB==';
  assert.equal(new URL(inline, 'assets/ship.gltf').href, inline);
  assert.equal(typeof URL.createObjectURL, 'function');
  assert.equal(new URLSearchParams('?a=1&b=%E4%BD%A0').get('b'), '你');
});

test('the code of a game finds the network under its names, and the package says which servers to register', async t => {
  const wing = path.resolve(import.meta.dirname, '..'),
    projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-network-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  const write = (name, value) => {
    fs.mkdirSync(path.dirname(path.join(projectDir, name)), { recursive: true });
    fs.writeFileSync(path.join(projectDir, name), typeof value === 'string' ? value : JSON.stringify(value));
  };
  write('wing.project.json', { id: 'harbour', mode: '2d', title: '港口', aspect: '9:16' });
  write('slots.json', { slots: [] });
  write('release.json', { servers: ['https://api.example.com'] });
  write(
    'src/main.ts',
    `import {wingPlay} from '@egret/wing/runtime';
  await wingPlay({width:360,height:640, async setup(g) {
    const answer = await fetch('https://api.example.com/scores', {
      method: 'POST', headers: new Headers({'x-kind': 'score'}), body: new URLSearchParams({score: '42'})
    }).catch((error: Error) => error);
    if (!(answer instanceof TypeError)) throw Error('The check of an export has no network');
    const socket = new WebSocket('wss://game.example.com/room');
    const code = await new Promise<number>(resolve => { socket.onclose = event => resolve(event.code); });
    if (code !== 1006 || socket.readyState !== WebSocket.CLOSED) throw Error('The socket has no end');
    g.rect(100, 100, 40, 40, 0xffcc00);
  }});`
  );
  for (const platform of ['wechat', 'douyin']) {
    const zip = exportWechatMiniGameZip({
      projectDir,
      platform,
      vendorDir: path.join(wing, 'vendor'),
      sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs')
    });
    const check = await verify(zip, platform);
    assert.ok(check.ok, JSON.stringify(check.errors));
    assert.ok(check.warnings.some(line => /没有连接网络.*https:\/\/api\.example\.com/.test(line)));
    const readme = strFromU8(unzipSync(zip)['README-WECHAT.md']);
    assert.match(
      readme,
      /request 合法域名，wss 开头的加入 socket 合法域名。\n {3}- https:\/\/api\.example\.com\n {3}- wss:\/\/game\.example\.com\n/
    );
  }
});
