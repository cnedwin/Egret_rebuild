// SPDX-License-Identifier: Apache-2.0
// `Path2D` in the mini-games that Wing exports: what a game that uses it asks of the canvases of WeChat and Douyin, which
// have no such object. The platforms are stand-ins whose pens write down their calls; no phone is met here.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { strFromU8, unzipSync } from 'fflate';
import { exportWechatMiniGameZip } from '../server/exporter.mjs';
import { verifyWeappBundleInJsvmSandbox as verify } from '../server/weapp-adapter.mjs';

const wing = fileURLToPath(new URL('../', import.meta.url));
const options = { vendorDir: path.join(wing, 'vendor'), sdkPath: path.join(wing, 'public/runtime/wing-sdk.mjs') };

/** The package of a game that does this with a pen of its own before it is ready. */
function packageOf(t, platform, uses) {
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-path-'));
  t.after(() => fs.rmSync(projectDir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(projectDir, 'src'));
  fs.writeFileSync(
    path.join(projectDir, 'wing.project.json'),
    JSON.stringify({ id: 'paths', title: 'Paths', mode: '2d' })
  );
  fs.writeFileSync(
    path.join(projectDir, 'src/main.ts'),
    `import { wingPlay } from '@egret/wing/runtime';
    const pen = document.createElement('canvas').getContext('2d')!;
    ${uses}
    await wingPlay({ width: 360, height: 640, setup() {} });`
  );
  return exportWechatMiniGameZip({ ...options, projectDir, platform });
}
/** What a phone gives such a package, and the calls that the pens of its canvases hear. */
function open(zip, platform, without = []) {
  const [name, realm] = platform === 'wechat' ? ['wx', '__WING_WECHAT_HOST__'] : ['tt', '__WING_DOUYIN_HOST__'];
  const heard = [];
  const names =
    'beginPath moveTo lineTo closePath quadraticCurveTo bezierCurveTo ellipse arc rect roundRect save restore transform fill stroke clip isPointInPath';
  const createCanvas = () => {
    const pen = {};
    for (const call of names.split(' '))
      if (!without.includes(call)) pen[call] = (...values) => heard.push([call, ...values]);
    return { getContext: () => pen };
  };
  const api = { createCanvas, getSystemInfoSync: () => ({ windowWidth: 390, windowHeight: 844 }) };
  const context = { [name]: api, setTimeout, console };
  vm.runInNewContext(strFromU8(unzipSync(zip)['egret7-weapp-adapter.js']), context);
  const host = context[realm];
  return { host, heard, pen: host.document.createElement('canvas').getContext('2d') };
}

for (const platform of ['wechat', 'douyin'])
  test(`a game in ${platform} draws the kept paths of a page`, async t => {
    const zip = packageOf(t, platform, "pen.fill(new Path2D('M0 0H10V10Z'));");
    const report = await verify(zip, platform);
    assert.equal(report.ok, true, JSON.stringify(report));

    const { host, heard, pen } = open(zip, platform);
    const { Path2D } = host;
    pen.fill(new Path2D('M1 2h8q1 0 1 1z'), 'evenodd');
    assert.deepEqual(heard.splice(0), [
      ['beginPath'],
      ['moveTo', 1, 2],
      ['lineTo', 9, 2],
      ['quadraticCurveTo', 10, 2, 10, 3],
      ['closePath'],
      ['fill', 'evenodd']
    ]);
    // A path within a path has a matrix of its own, and leaves that of the pen as it was.
    const whole = new Path2D();
    whole.rect(0, 0, 4, 4);
    whole.addPath(new Path2D('M0 0L1 1'), { a: 2, d: 2, e: 5 });
    pen.stroke(whole);
    assert.deepEqual(heard.splice(0), [
      ...[['beginPath'], ['rect', 0, 0, 4, 4], ['save'], ['transform', 2, 0, 0, 2, 5, 0]],
      ...[['moveTo', 0, 0], ['lineTo', 1, 1], ['restore'], ['stroke']]
    ]);
    pen.isPointInPath(whole, 3, 4);
    assert.deepEqual(heard.splice(0).at(-1), ['isPointInPath', 3, 4]);
    // Its own path is drawn as ever.
    pen.moveTo(1, 1);
    pen.fill();
    pen.clip('evenodd');
    assert.deepEqual(heard, [['moveTo', 1, 1], ['fill'], ['clip', 'evenodd']]);
  });

test('a circle is drawn also by a pen that knows no ellipse', t => {
  const zip = packageOf(t, 'wechat', "pen.stroke(new Path2D('M0 0a5 5 0 1 1 10 0a5 5 0 1 1 -10 0z'));");
  const { host, heard, pen } = open(zip, 'wechat', ['ellipse']);
  pen.stroke(new host.Path2D('M0 0a5 5 0 1 1 10 0a5 5 0 1 1 -10 0z'));
  const points = heard.filter(([call]) => call === 'lineTo');
  assert.deepEqual([heard[1], heard.at(-2), heard.at(-1)], [['moveTo', 0, 0], ['closePath'], ['stroke']]);
  assert.ok(points.length > 20);
  for (const [, x, y] of points) assert.ok(Math.abs(Math.hypot(x - 5, y) - 5) < 0.001, `${x} ${y}`);
});

test('a game without them has nothing of this in its package', t => {
  const files = unzipSync(packageOf(t, 'wechat', 'pen.fill();'));
  assert.ok(!strFromU8(files['egret7-weapp-adapter.js']).includes('wingPaths'));
  assert.ok(!/const \{[^}]*Path2D/.test(strFromU8(files['wing-bundle.js'])));
});
