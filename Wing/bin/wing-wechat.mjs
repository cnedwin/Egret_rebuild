#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Share Wing's running workspace, project engine selection and packaging checks. No second server or login.
const args = process.argv.slice(2);
const usage = 'node bin/wing-wechat.mjs (--list | PROJECT [--build | --open]) [--port=4777]';
async function main() {
  if (args.length === 1 && args[0] === '--help') return console.log(usage);
  const ports = args.filter(arg => arg.startsWith('--port='));
  const value = ports[0]?.slice(7) ?? '4777';
  const rest = args.filter(arg => !arg.startsWith('--port='));
  const [id, action] = rest;
  const list = id === '--list';
  if (
    ports.length > 1 ||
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
        (action !== undefined && !['--build', '--open'].includes(action)))
  ) {
    console.error(usage);
    process.exitCode = 2;
    return;
  }
  const base = `http://127.0.0.1:${Number(value)}/api`;
  const url = list
    ? '/bootstrap'
    : '/projects/' + encodeURIComponent(id) + (action ? '/launch-devtools' : '/verify-weapp');
  const response = await fetch(base + url, {
    method: list ? 'GET' : 'POST',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: action ? JSON.stringify({ platform: 'wechat', launch: action === '--open' }) : undefined,
    signal: AbortSignal.timeout(120000)
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'HTTP ' + response.status);
  if (list) {
    console.log(JSON.stringify({ projects: data.projects.map(({ id, title }) => ({ id, title })) }, null, 2));
    return;
  }
  const ok = data.ok === true && (action !== '--open' || data.launched === true);
  console.log(
    JSON.stringify(
      {
        project: id,
        ok,
        report: data.report ?? data.sandboxReport,
        inspection: data.inspection,
        buildDir: data.buildDir,
        launched: data.launched,
        message: data.message
      },
      null,
      2
    )
  );
  if (!ok) process.exitCode = 1;
}

main().catch(error => {
  const message = error.cause?.code === 'ECONNREFUSED' ? 'Start Egret Wing first and check --port.' : error.message;
  console.error(JSON.stringify({ ok: false, error: message }));
  process.exitCode = 1;
});
