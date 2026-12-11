#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Keep the CLI on Wing's loopback API. Only an explicit --open may ask Wing to start the IDE.
const usage = [
  'node bin/wing-douyin.mjs (--doctor | --list | PROJECT [--build | --open]) [--port=4777]',
  'Start Egret Wing first. A project check writes no build directory.',
  '--build refreshes the local Douyin project. --open requests import in verified Windows DevTools. Neither uploads.'
].join('\n');

function fail() {
  console.error(usage);
  process.exitCode = 2;
}

function print(data) {
  console.log(JSON.stringify(data, null, 2));
  if (data.ok === false) process.exitCode = 1;
}

async function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  let port = 4777;
  let hasPort = false;
  const rest = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg !== '--port' && !arg.startsWith('--port=')) {
      rest.push(arg);
      continue;
    }
    const value = arg === '--port' ? args[++i] : arg.slice('--port='.length);
    if (hasPort || !/^\d{1,5}$/.test(value) || Number(value) < 1 || Number(value) > 65535) return fail();
    port = Number(value);
    hasPort = true;
  }

  const [id, action] = rest;
  const list = id === '--list';
  const doctor = id === '--doctor';
  if (list || doctor) {
    if (rest.length !== 1) return fail();
  } else if (
    !id?.trim() ||
    id.startsWith('-') ||
    id === '.' ||
    id === '..' ||
    /[\\/?#\x00-\x1f]/.test(id) ||
    rest.length > 2 ||
    (action !== undefined && action !== '--build' && action !== '--open')
  )
    return fail();

  let route, body;
  if (list) {
    route = '/bootstrap';
  } else if (doctor) {
    route = '/devtools/douyin/doctor';
    body = {};
  } else {
    route = '/projects/' + encodeURIComponent(id) + '/douyin' + (action ? '/launch-devtools' : '/verify-weapp');
    body = { platform: 'douyin' };
    if (action) body.launch = action === '--open';
  }
  const response = await fetch('http://127.0.0.1:' + port + '/api' + route, {
    method: list ? 'GET' : 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120000)
  });
  if (!response.ok) throw Error((await response.json().catch(() => ({})))?.error || 'HTTP ' + response.status);
  const data = await response.json();
  if (list) return print({ projects: data.projects.map(({ id, title }) => ({ id, title })) });
  if (doctor) return print(data);
  return print({
    project: id,
    ok: data.ok === true && (action !== '--open' || data.launched === true),
    report: data.report ?? data.sandboxReport,
    inspection: data.inspection,
    platform: data.platform,
    buildDir: data.buildDir,
    launched: data.launched,
    importConfirmed: data.importConfirmed,
    code: data.code,
    message: data.message
  });
}

main(process.argv.slice(2)).catch(error => {
  const message = error.cause?.code === 'ECONNREFUSED' ? 'Start Egret Wing first and check --port.' : error.message;
  console.error(JSON.stringify({ error: message }));
  process.exitCode = 1;
});
