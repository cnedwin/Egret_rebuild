// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Execute the actual ArkTS provider with its operating-system APIs substituted.
// Vendor compilation and device transport are checked separately.
const source = await readFile(new URL('./NetworkProvider.ets', import.meta.url), 'utf8');
const body = stripTypeScriptTypes(source)
  .replace(/^import .*;$/gm, '')
  .replace('export class NetworkProvider', 'class NetworkProvider');
const createProviderClass = new Function('http', 'webSocket', 'util', 'url', 'hilog', 'networkOrigins',
  body + '\nreturn NetworkProvider;');

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function harness() {
  const httpCalls = [], sockets = [], responses = new Map();
  const http = {
    RequestMethod: { GET: 'GET', POST: 'POST' }, HttpDataType: { ARRAY_BUFFER: 1 },
    createHttp() {
      const completion = deferred();
      const call = {
        completion, destroys: 0,
        request(url, options) { call.url = url; call.options = options; return completion.promise; },
        destroy() { call.destroys++; }
      };
      httpCalls.push(call);
      return call;
    }
  };
  const webSocket = {
    createWebSocket() {
      const events = new Map();
      const send = deferred();
      const ws = {
        closeCount: 0,
        on(type, callback) { events.set(type, callback); },
        off(type) { events.delete(type); },
        emit(type, value) { events.get(type)(undefined, value); },
        connect(target, options) { ws.target = target; ws.options = options; return Promise.resolve(true); },
        sendPacket: send,
        send(data) { ws.sent = new Uint8Array(data); return send.promise; },
        close() { ws.closeCount++; return Promise.resolve(true); }
      };
      sockets.push(ws);
      return ws;
    }
  };
  const util = { Base64Helper: class {
    decodeSync(value) { return Uint8Array.fromBase64(value); }
    encodeToStringSync(value) { return value.toBase64(); }
  }};
  const Provider = createProviderClass(http, webSocket, util, { URL: { parseURL: value => new URL(value) } }, {warn() {}},
    ['https://unit.example', 'wss://unit.example']);
  const provider = new Provider((id, ok, text) => {
    assert.ok(!responses.has(id), 'a request must finish once');
    responses.set(id, { ok, text });
  });
  function start(id, value) { provider.dispatch(JSON.stringify([{ id, json:JSON.stringify(value) }])); }
  function cancel(id) { provider.dispatch(JSON.stringify([{ id, cancel:true }])); }
  return { provider, httpCalls, sockets, responses, start, cancel };
}

test('HTTP uses system TLS, disables redirects, bounds operations, and retires canceled requests', async t => {
  const h = harness();
  t.after(() => h.provider.close());
  h.start(1, { op:'http', url:'https://unit.example/path', method:'POST', body:'AP8=', contentType:'application/json' });
  assert.equal(h.httpCalls.length,1);
  const request = h.httpCalls[0];
  assert.equal(request.options.maxRedirects,0);
  assert.equal(request.options.remoteValidation,'system');
  assert.equal(request.options.maxLimit,32768);
  assert.deepEqual(new Uint8Array(request.options.extraData), Uint8Array.of(0,255));
  h.start(2, { op:'http', url:'https://other.example' });
  h.start(3, { op:'http', url:'http://unit.example' });
  assert.equal(h.responses.get(2).text,'NETWORK_INVALID_REQUEST');
  assert.equal(h.responses.get(3).text,'NETWORK_INVALID_REQUEST');
  assert.equal(h.httpCalls.length,1);
  request.completion.resolve({ result:Uint8Array.of(255,0).buffer, responseCode:403 });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(JSON.parse(h.responses.get(1).text), {status:403,body:'/wA='});
  assert.equal(request.destroys,1);
  for(let id=4; id<=8; id++) h.start(id, {op:'http',url:'https://unit.example'});
  assert.equal(h.responses.get(8).text,'NETWORK_BACKPRESSURE');
  const canceled = h.httpCalls[1];
  h.cancel(4);
  canceled.completion.resolve({result:new ArrayBuffer(0),responseCode:200});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.responses.has(4),false);
  assert.equal(canceled.destroys,1);
});

test('WebSocket stays binary, acknowledges received packets, rejects stale handles and retires listeners', async t => {
  const h = harness();
  t.after(() => h.provider.close());
  h.start(1,{op:'open',id:1,url:'wss://unit.example/room'});
  const ws = h.sockets[0];
  ws.emit('open', {});
  assert.equal(h.responses.get(1).ok,true);
  assert.equal(ws.options.skipServerCertVerification,false);
  h.start(2,{op:'receive',id:1});
  h.cancel(2);
  ws.emit('message',Uint8Array.of(1,2).buffer);
  h.start(3,{op:'receive',id:1});
  const first = JSON.parse(h.responses.get(3).text);
  assert.deepEqual(first,{done:false,sequence:1,body:'AQI='});
  h.start(4,{op:'receive',id:1});
  assert.deepEqual(JSON.parse(h.responses.get(4).text),first);
  h.start(5,{op:'ack',id:1,sequence:1});
  h.start(6,{op:'send',id:1,body:'AwQ='});
  h.start(7,{op:'send',id:1,body:'BQ=='});
  assert.equal(h.responses.get(7).text,'NETWORK_BACKPRESSURE');
  assert.deepEqual(ws.sent,Uint8Array.of(3,4));
  ws.sendPacket.resolve(true);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.responses.get(6).ok,true);
  h.start(8,{op:'close',id:1});
  h.start(9,{op:'open',id:2,url:'wss://unit.example/next'});
  h.sockets[1].emit('open',{});
  h.start(10,{op:'send',id:1,body:'Bg=='});
  assert.equal(h.responses.get(10).text,'NETWORK_STALE_SOCKET');
  h.start(11,{op:'receive',id:2});
  h.sockets[1].emit('message','text');
  assert.equal(h.responses.get(11).text,'NETWORK_BINARY_REQUIRED');
  h.start(12,{op:'open',id:3,url:'wss://unit.example'});
  h.cancel(12);
  h.sockets[2].emit('open',{});
  assert.equal(h.responses.has(12),false);
  assert.ok(h.sockets[2].closeCount>=1);
});
