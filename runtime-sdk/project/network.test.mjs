// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import { createPlayerNetwork } from './network.mjs';

test('binary requests preserve sliced bytes, return owned data, and keep socket handles distinct', async () => {
  const calls = [];
  const network = createPlayerNetwork({ async call(action, value, signal) {
    assert.equal(action, 'network.request');
    calls.push({ value, signal });
    if (value.op === 'http') return { status: 201, body: value.body };
    if (value.op === 'receive') return { done: false, sequence: 12, body: 'AP8=' };
    return null;
  }});
  const raw = Uint8Array.of(44, 0, 255, 44);
  const result = await network.request('https://test.invalid', { method: 'POST', bytes: raw.subarray(1,3) });
  assert.deepEqual(result, { status: 201, bytes: Uint8Array.of(0, 255) });
  assert.equal(calls[0].value.body, 'AP8=');
  const first = await network.connect('wss://test.invalid');
  await first.send(raw.subarray(1,3));
  assert.deepEqual(await first.receive(), {done:false, bytes:Uint8Array.of(0,255)});
  assert.deepEqual(calls.at(-1).value, {op:'ack', id:calls[1].value.id, sequence:12});
  await first.close();
  const second = await network.connect('wss://test.invalid');
  const third = await network.connect('wss://test.invalid', { allowText: true });
  assert.notEqual(calls.at(-1).value.id, calls[1].value.id);
  assert.equal(calls.at(-1).value.allowText, true);
  await third.sendText('hello-egret');
  assert.deepEqual(calls.at(-1).value, { op: 'sendText', id: calls.at(-2).value.id, text: 'hello-egret' });
  await assert.rejects(second.sendText('denied'), TypeError);
  const large = new Uint8Array(64 * 1024);
  large.fill(0x5a);
  const largeReply = await network.request('https://test.invalid', {
    method: 'POST', bytes: large, headers: { 'X-Session-Token': 'tok-123' }
  });
  assert.equal(largeReply.bytes.byteLength, 64 * 1024);
  assert.equal(calls.at(-1).value.headers['x-session-token'], 'tok-123');
  await assert.rejects(network.request('https://test.invalid', { headers: { 'X-Forwarded-For': '1.2.3.4' } }), TypeError);
  await assert.rejects(network.request('https://test.invalid', {method: 'POST', bytes:new Uint8Array(4 * 1024 * 1024 + 1)}), RangeError);
  await assert.rejects(second.send(new Uint8Array(1024 * 1024 + 1)), RangeError);
});

test('a canceled handshake sends cleanup only for its own connection', async () => {
  const lifetime = new AbortController(), calls=[];
  const network = createPlayerNetwork({ async call(_, value, signal) {
    calls.push(value);
    if (value.op === 'open') { lifetime.abort(); throw signal.reason; }
  }});
  await assert.rejects(network.connect('wss://test.invalid', lifetime.signal), {name:'AbortError'});
  assert.deepEqual(calls.map(({op,id})=>[op,id]), [['open',calls[0].id],['close',calls[0].id]]);
});

test('production HTTP admits only declared methods and application headers', async () => {
  const calls = [];
  const network = createPlayerNetwork({ async call(_, value) {
    calls.push(value);
    if (value.op === 'capabilities') return {
      httpMethods: ['GET','HEAD','POST','PUT','DELETE','OPTIONS'], httpHeaders: true,
      webSocket: true, webSocketRedirects: 'reject'
    };
    return { status: 304, body: '', headers: { etag: '"v7"', location: '/new' } };
  }});
  assert.equal((await network.capabilities()).webSocketRedirects, 'reject');
  const result = await network.request('https://unit.invalid', {
    method: 'PUT', bytes: Uint8Array.of(1), contentType: 'application/json; charset=utf-8',
    headers: { Authorization: 'Bearer synthetic', 'If-Match': '"v6"' }
  });
  assert.deepEqual(calls.at(-1).headers, { authorization: 'Bearer synthetic', 'if-match': '"v6"' });
  assert.deepEqual(result, { status:304, bytes: new Uint8Array(), headers: { etag:'"v7"', location:'/new' } });
  for (const options of [
    {method:'TRACE'}, {method:'GET',bytes:new Uint8Array()},
    {headers:{Host:'unit.invalid'}}, {headers:{Authorization:'a\r\nb'}},
    {headers:{Accept:'text/plain',accept:'application/json'}},
    {headers:{Authorization:'a'.repeat(2049)}}
  ]) await assert.rejects(network.request('https://unit.invalid', options), TypeError);
  assert.equal(calls.length, 2);
});

test('text-only reads consume an ordered stream with one bridge request per packet', async () => {
  for (const combined of [false, true]) {
    let calls = 0, next = 1;
    const network = createPlayerNetwork({ async call(_, value) {
      if (value.op === 'open') return null;
      calls++;
      if (!combined && value.op === 'ack') {
        assert.equal(value.sequence, next++);
        return null;
      }
      assert.equal(value.op, 'receive');
      if (combined && calls > 1) assert.equal(value.ackSequence, next++);
      else assert.equal(value.ackSequence, undefined);
      return next <= 100 ? { done:false, sequence:next, text:'白鹭🪶' + next, ...(combined ? {ackNext:true} : {}) }
        : {done:true, code:1000};
    }});
    const socket = await network.connect('wss://test.invalid', {allowText:true});
    for (let i = 1; i <= 100; i++) {
      assert.deepEqual(await socket.receiveText(), {done:false, text:'白鹭🪶' + i});
    }
    assert.deepEqual(await socket.receiveText(), {done:true, code:1000});
    assert.equal(calls, combined ? 101 : 201);
  }
});

test('cancel before or after native admission retries the same ACK and retains the new head', async () => {
  for (const admitted of [false,true]) {
    let seq = 1;
    const calls = [];
    const controller = new AbortController();
    const network = createPlayerNetwork({ async call(_, value, signal) {
      if (value.op === 'open') return null;
      calls.push(value);
      if (value.op === 'ack') { assert.equal(value.sequence, 3); return null; }
      if (value.ackSequence === seq && (signal !== controller.signal || admitted)) seq++;
      if (signal === controller.signal) {
        await Promise.resolve();
        controller.abort();
        throw signal.reason;
      }
      if (seq === 3) return {done:false,sequence:seq,body:'AP8='};
      return {done:false,sequence:seq,text:'packet' + seq,ackNext:true};
    }});
    const socket = await network.connect('wss://test.invalid', {allowText:true});
    assert.deepEqual(await socket.receiveText(), {done:false, text:'packet1'});
    const interrupted = socket.receiveText(controller.signal);
    await assert.rejects(socket.receive(), /NETWORK_READ_PENDING/);
    await assert.rejects(interrupted, {name:'AbortError'});
    assert.deepEqual(await socket.receiveText(), {done:false, text:'packet2'});
    assert.equal(calls[1].ackSequence, 1);
    assert.deepEqual(calls[1], calls[2]);
    await assert.rejects(socket.receiveText(), /NETWORK_TEXT_REQUIRED/);
    assert.deepEqual(await socket.receive(), {done:false,bytes:Uint8Array.of(0,255)});
    assert.equal(calls.at(-1).op, 'ack');
  }
});

test('legacy providers use immediate ACKs and invalid text never advances a sequence', async () => {
  const calls = [];
  let head;
  const network = createPlayerNetwork({ async call(_, value) {
    calls.push(value);
    if (value.op === 'receive') return head;
    return null;
  }});
  const binary = await network.connect('wss://test.invalid');
  await assert.rejects(binary.receiveText(), TypeError);
  const socket = await network.connect('wss://test.invalid', {allowText:true});
  head = {done:false, sequence:1, text:'兼容'};
  assert.deepEqual(await socket.receiveText(), {done:false, text:'兼容'});
  assert.deepEqual(calls.at(-1), {op:'ack',id:calls[1].id,sequence:1});
  for (const text of ['\ud800','\udc00','白'.repeat(87382)]) {
    head = {done:false, sequence:2, text, ackNext:true};
    await assert.rejects(socket.receiveText());
    assert.deepEqual(calls.at(-1), {op:'receive',id:calls[1].id});
  }
  head = {done:false,sequence:2,text:'🪶'.repeat(65536),ackNext:true};
  assert.equal((await socket.receiveText()).text,head.text);
  for (const sequence of [2, 4]) {
    head = {done:false,sequence,text:'out of order',ackNext:true};
    await assert.rejects(socket.receiveText(), /NETWORK_STALE_PACKET/);
    assert.equal(calls.at(-1).ackSequence,2);
  }
  head = {done:false,sequence:3,text:'read'};
  assert.deepEqual(await socket.receive(), {done:false,bytes:Uint8Array.of(114,101,97,100),text:'read'});
  assert.equal(calls.at(-2).ackSequence,2);
  assert.equal(calls.at(-1).sequence,3);
});
