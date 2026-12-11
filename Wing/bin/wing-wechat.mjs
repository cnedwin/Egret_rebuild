#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Use Wing's selected engine and saved source. Only this local CLI can request a development upload.
import { runWechatDevTools } from '../server/weapp-devtools.mjs';
import { requestWechatOutput } from '../server/weapp-output.mjs';
const args = process.argv.slice(2);
const usage = [
  'node bin/wing-wechat.mjs --doctor | --list | PROJECT [--build | --open | --preview] [--port=4777]',
  'node bin/wing-wechat.mjs PROJECT --upload --version=1.0.0 --desc="Release notes" [--confirm=SHA256]',
  'A check, --build or --open never uploads. --preview sends the game to WeChat for a private QR code.',
  '--upload prints a local plan first. Repeat with --confirm to upload a development build only.'
].join('\n');
function fail() {
  console.error(usage);
  process.exitCode = 2;
}
function print(data) {
  console.log(JSON.stringify(data, null, 2));
  if (data.ok === false) process.exitCode = 1;
}
async function main() {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  if (args.length === 1 && args[0] === '--doctor') return print(await runWechatDevTools({ action: 'doctor' }));
  const flags = new Map();
  const rest = [];
  for (const arg of args) {
    const match = /^--(port|version|desc|confirm)=(.+)$/.exec(arg);
    if (!match) {
      rest.push(arg);
      continue;
    }
    if (flags.has(match[1])) return fail();
    flags.set(match[1], match[2]);
  }
  const value = flags.get('port') ?? '4777';
  const [id, action] = rest;
  const list = id === '--list';
  if (
    !/^\d{1,5}$/.test(value) ||
    Number(value) < 1 ||
    Number(value) > 65535 ||
    !id ||
    rest.length > 2 ||
    (list
      ? rest.length !== 1
      : id.startsWith('-') ||
        /[\\/?#\x00-\x1f]/.test(id) ||
        id === '.' ||
        id === '..' ||
        (action !== undefined && !['--build', '--open', '--preview', '--upload'].includes(action))) ||
    (action !== '--upload' && [...flags.keys()].some(k => k !== 'port')) ||
    (action === '--upload' &&
      (!flags.get('version') ||
        !flags.get('desc') ||
        (flags.has('confirm') && !/^[a-f0-9]{64}$/.test(flags.get('confirm')))))
  )
    return fail();
  const base = 'http://127.0.0.1:' + Number(value) + '/api';
  const output = action === '--preview' || action === '--upload';
  const url = list
    ? '/bootstrap'
    : '/projects/' +
      encodeURIComponent(id) +
      (output ? '/export/wechat-minigame.zip' : action ? '/launch-devtools' : '/verify-weapp');
  const response = await fetch(base + url, {
    method: list || output ? 'GET' : 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: action && !output ? JSON.stringify({ platform: 'wechat', launch: action === '--open' }) : undefined,
    signal: AbortSignal.timeout(120000)
  });
  if (!response.ok) throw Error((await response.json().catch(() => ({}))).error || 'HTTP ' + response.status);
  if (output) {
    if (!response.headers.get('Content-Type')?.startsWith('application/zip')) throw Error('Expected a Wing ZIP');
    return print(
      await requestWechatOutput({
        action: action.slice(2),
        projectId: id,
        bytes: new Uint8Array(await response.arrayBuffer()),
        version: flags.get('version'),
        description: flags.get('desc'),
        confirm: flags.get('confirm')
      })
    );
  }
  const data = await response.json();
  if (list) return print({ projects: data.projects.map(({ id, title }) => ({ id, title })) });
  return print({
    project: id,
    ok: data.ok === true && (action !== '--open' || data.launched === true),
    report: data.report ?? data.sandboxReport,
    inspection: data.inspection,
    platform: data.platform,
    buildDir: data.buildDir,
    launched: data.launched,
    message: data.message
  });
}
main().catch(error => {
  const message = error.cause?.code === 'ECONNREFUSED' ? 'Start Egret Wing first and check --port.' : error.message;
  console.error(JSON.stringify({ error: message }));
  process.exitCode = 1;
});
