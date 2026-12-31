// SPDX-License-Identifier: Apache-2.0
// Exercise the public pipes, not an in-process mock. Supply the skin directory
// created by webgpu/verify.mjs --overlay-only or prepare check-overlay.mjs.
import {spawnSync} from 'node:child_process';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';

const {values} = parseArgs({options: {host: {type: 'string'}, out: {type: 'string'}, scene: {type: 'string'},
  backend: {type: 'string', default: 'auto'}, 'library-dir': {type: 'string'}}});
const {out, host, scene, backend} = values;
if (!host || !out || !scene || fs.existsSync(out)) throw Error('Supply --host <player> --scene <skin> --out <new directory>');
const cli = fileURLToPath(new URL('./control.mjs', import.meta.url));
const options = ['--host', host, '--scene', scene, '--backend', backend, '--fixed-step', '--audio'];
if (values['library-dir']) options.push('--library-dir', values['library-dir']);
fs.mkdirSync(out);
function run(name, script, expected) {
  const folder = path.join(out, name);
  const child = spawnSync(process.execPath, [cli, ...options, '--out', folder], {timeout: 90000, maxBuffer: 8 * 1024 * 1024,
    input: script.map((entry, id) => typeof entry === 'string' ? entry : JSON.stringify({...entry, id: id + 1})).join('\n') + '\n',
    encoding: 'utf8'});
  fs.writeFileSync(path.join(out, name + '.jsonl'), child.stdout || '');
  const [ready, ...replies] = (child.stdout || '').trim().split('\n').map(line => JSON.parse(line));
  assert.equal(child.status, expected, child.error?.message ?? (child.stderr || JSON.stringify(replies.filter(row => !row.ok))));
  assert.equal(ready.protocol, 'egret.player/1');
  assert(ready.ok && ready.paused && ready.frame === 1);
  assert.equal(replies.length, script.length + (name === 'empty' ? 1 : 0));
  assert(fs.existsSync(path.join(folder, 'report.json')));
  assert.equal(fs.readFileSync(path.join(folder, 'host.log'), 'utf8').match(/skin-closed/g)?.length, 1);
  for (const [i, row] of replies.entries()) {
    if (script[i] && typeof script[i] !== 'string') assert.equal(row.id, i + 1);
    if (row.file) assert(fs.statSync(path.join(folder, row.file)).size > 0);
  }
  return replies;
}
const advance = frames => ({op: 'advance', frames});
const input = (action, value) => ({op: 'input', action, value});
const replies = run('replay', [
  {op: 'record', every: 3}, advance(5), input('tap', '200:120'), advance(4), input('tap', '20:20'), advance(3),
  input('tap', '200:198'), advance(3), input('compose', 'nihao'), advance(2), input('commit', '你好'), advance(1),
  input('compose', 'ming'), advance(1), input('compose', ''), advance(2), input('key', 'down:Enter'), advance(1),
  input('key', 'up:Enter'), advance(25), {op: 'endRecord', fps: 20}, {op: 'screenshot'},
  {op: 'check', expect: {frame: 48, audible: false}}, {op: 'inspect'}, {op: 'stop'}
], 0);
assert(replies.every(row => row.ok));
const video = replies.at(-5), inspect = replies.at(-2);
assert.equal(video.count, 16);
assert(!video.truncated);
assert.equal(inspect.report.webgpu.devices, 1);
assert.equal(inspect.frame, 48);
assert.equal(replies.at(-1).audioFile, 'mix.wav');
assert(fs.statSync(path.join(out, 'replay', 'mix.wav')).size > 44);
const log = fs.readFileSync(path.join(out, 'replay', 'host.log'), 'utf8');
const record = JSON.parse(/skin-results (\{.*\})/.exec(log)?.[1] ?? 'null');
assert(record && record.taps === 1 && record.world === 1 && record.submissions > 0 &&
  record.text === '你好' && !record.editing && !record.keyLeaks);
assert(!fs.readFileSync(path.join(out, 'replay', 'commands.jsonl'), 'utf8').includes('你好'));

// Oversized and malformed requests cannot consume or reorder the next line.
// Deliberately fail an expectation, capture that frame, then close via EOF.
const invalid = run('negative', ['x'.repeat(20000), '{', advance(0), input('key', 'down:Enter\nstop'),
  {op: 'check', expect: {frame: 101}}, advance(1)], 1);
assert(invalid.slice(0, -1).every(row => !row.ok));
assert.equal(invalid.at(-2).mismatches[0].actual, 1);
assert.match(invalid.at(-2).sha256, /^[a-f0-9]{64}$/);
assert.equal(invalid.at(-1).frame, 2);
const empty = run('empty', [{op: 'record'}], 1);
assert.equal(empty.at(-1).ok, false);
assert.match(empty.at(-1).error, /No frames captured/);
console.log(JSON.stringify({backend: inspect.report.backend, adapter: inspect.report.adapter, frame: inspect.frame,
  record, video, screenshot: replies.at(-4).sha256, negative: invalid.length - 1, eof: true}));
