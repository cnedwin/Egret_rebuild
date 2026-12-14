// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';

const command = path.resolve(import.meta.dirname, '../scripts/compare-studio.mjs');
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);
const id = 'secret-sample-id';
const brief = '纸燕飞越三扇窗 <script>privateLabel()</script>';
function fixture(t) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-compare-'));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const out = path.join(tmp, 'review');
  const flags = ['--out', out];
  const file = (group, name) => path.join(tmp, group, name);
  const put = (group, name, data) => fs.writeFileSync(file(group, name), JSON.stringify(data));
  const patch = (group, name, edit) => {
    const data = JSON.parse(fs.readFileSync(file(group, name), 'utf8'));
    edit(data);
    put(group, name, data);
  };
  for (const group of ['a', 'b']) {
    fs.mkdirSync(file(group, 'home'), { recursive: true });
    fs.mkdirSync(file(group, id + '/made'), { recursive: true });
    put(group, 'briefs.json', [{ id, brief, choices: { dimension: '3d', orientation: 'landscape' } }]);
    const phases = Object.fromEntries(
      ['plan', 'build', 'fix', 'review'].map(k => [
        k,
        { model: 'model-private', effort: k === 'fix' ? 'medium' : 'high' }
      ])
    );
    put(group, 'home/providers.local.json', {
      preferredBrain: 'local-cli',
      preferredCli: 'codex',
      studioReviewRounds: 1,
      studioAgents: { codex: phases },
      token: 'secret-token'
    });
    const pictures = ['1-opening', '2-playing', '3-later', '8-motion'].map(p => id + '/made/' + p + '.png');
    for (const name of pictures)
      fs.writeFileSync(file(group, name), Buffer.concat([pixel, Buffer.from('secret-trailing-bytes')]));
    const row = {
      id,
      brief,
      ok: true,
      mode: '3d',
      title: 'secret-title-' + group,
      worked: '规划 model-private · high；搭建 model-private · high',
      grown: [],
      playtest: { pictures, autoplay: { seconds: 13 } }
    };
    put(group, 'results.json', {
      agent: 'codex',
      build: 'core',
      grow: 0,
      rounds: 1,
      freshSessions: false,
      results: [row]
    });
    flags.push(
      '--' + group,
      file(group, ''),
      '--briefs-' + group,
      file(group, 'briefs.json'),
      '--autoplay-' + group,
      '20'
    );
  }
  const run = () => execFileSync(process.execPath, [command, ...flags], { encoding: 'utf8', stdio: 'pipe' });
  return { run, out, patch, file, flags };
}

test('the reviewer gets an offline anonymous ballot and a separate key keeps the evidence', t => {
  const { run, out } = fixture(t);
  run();
  const html = fs.readFileSync(path.join(out, 'review.html'), 'utf8');
  const key = JSON.parse(fs.readFileSync(path.join(out, 'private-key.json'), 'utf8'));
  assert.deepEqual([key.pairs[0].left, key.pairs[0].right].sort(), ['a', 'b']);
  assert.equal(key.pairs[0].id, id);
  assert.match(key.runs.a.resultsSha256, /^[a-f0-9]{64}$/);
  assert.ok(html.includes(key.ballot));
  assert.ok(html.includes('纸燕飞越三扇窗 &lt;script&gt;'));
  assert.doesNotMatch(html, /secret-|model-private|<script>privateLabel|private-key|https?:\/\//);
  assert.doesNotMatch(JSON.stringify(key), /secret-token/);
  const shots = [...html.matchAll(/data:image\/png;base64,([a-zA-Z0-9+/=]+)/g)];
  assert.equal(shots.length, 8);
  for (const shot of shots) assert.deepEqual(Buffer.from(shot[1], 'base64'), pixel);
  assert.throws(run, /exist/i);
  assert.equal(fs.readFileSync(path.join(out, 'review.html'), 'utf8'), html);
});

test('require matching briefs, choices, model and playtest budgets before writing either output', t => {
  for (const [name, change] of [
    [
      'home/providers.local.json',
      v => {
        v.studioAutoplaySeconds = 5;
      }
    ],
    [
      'results.json',
      v => {
        v.autoplaySeconds = 12;
      }
    ],
    [
      'results.json',
      v => {
        v.results[0].choices = { dimension: '2d', build: 'core' };
      }
    ],
    [
      'briefs.json',
      v => {
        v[0].choices.dimension = '2d';
      }
    ],
    [
      'results.json',
      v => {
        v.results[0].brief += '!';
      }
    ],
    [
      'results.json',
      v => {
        v.results[0].worked = '规划 model-private · high；搭建 wrong · high';
      }
    ],
    [
      'results.json',
      v => {
        v.grow = 1;
      }
    ],
    [
      'results.json',
      v => {
        v.results.push(v.results[0]);
      }
    ],
    [
      'results.json',
      v => {
        v.results[0].ok = false;
      }
    ],
    [
      'home/providers.local.json',
      v => {
        v.studioAgents.codex.fix.effort = 'high';
      }
    ]
  ]) {
    const { patch, run, out } = fixture(t);
    patch('a', name, change);
    assert.throws(run);
    assert.ok(!fs.existsSync(out));
  }
  const { flags, run, out } = fixture(t);
  flags[flags.indexOf('--autoplay-b') + 1] = '19';
  assert.throws(run);
  assert.ok(!fs.existsSync(out));
});

test('only the matching checkpoint pictures belonging to the brief can enter the page', t => {
  for (const name of ['../1-opening.png', 'fake/made/1-opening.png', id + '/made/1-Opening.png']) {
    const { patch, run, out } = fixture(t);
    patch('b', 'results.json', v => {
      v.results[0].playtest.pictures[0] = name;
    });
    assert.throws(run);
    assert.ok(!fs.existsSync(out));
  }
  const { run, file } = fixture(t);
  fs.writeFileSync(file('a', id + '/made/2-playing.png'), 'not a PNG');
  assert.throws(run);
});

test('unconfigured runs need confirmed matching model evidence', t => {
  const { patch, run } = fixture(t);
  for (const group of ['a', 'b'])
    patch(group, 'home/providers.local.json', v => {
      delete v.studioAgents;
    });
  patch('b', 'results.json', v => {
    v.results[0].worked = '规划 model-private · high（请求值，实际未确认）';
  });
  assert.throws(run);
  patch('b', 'results.json', v => {
    v.results[0].worked = '规划 model-private · high；搭建 model-private · high（2 轮）';
  });
  run();
});

test('reject a corrupted image or a second reference to the same run', t => {
  const { run, flags, file } = fixture(t);
  const original = flags[flags.indexOf('--b') + 1];
  flags[flags.indexOf('--b') + 1] = flags[flags.indexOf('--a') + 1];
  assert.throws(run, /distinct benchmark folders/);
  flags[flags.indexOf('--b') + 1] = original;
  const corrupt = Buffer.from(pixel);
  corrupt[44] ^= 1;
  fs.writeFileSync(file('a', id + '/made/1-opening.png'), corrupt);
  assert.throws(run, /Corrupt PNG/);
});

test('actual mode and shot dimensions must agree even with identical authoring requests', t => {
  const { run, patch, file } = fixture(t);
  patch('b', 'results.json', v => {
    v.results[0].mode = '2d';
  });
  assert.throws(run, /mode/);
  patch('b', 'results.json', v => {
    v.results[0].mode = '3d';
  });
  const wider = Buffer.from(pixel);
  wider.writeUInt32BE(2, 16);
  wider.writeUInt32BE(crc32(wider.subarray(12, 29)), 29);
  fs.writeFileSync(file('a', id + '/made/1-opening.png'), wider);
  assert.throws(run, /dimensions/);
});

test('compare every milestone, check growth receipts, and use the actual grown-N folder', t => {
  const { run, patch, file, out } = fixture(t);
  for (const group of ['a', 'b']) {
    fs.mkdirSync(file(group, id + '/grown-4'));
    patch(group, 'results.json', v => {
      const row = v.results[0];
      v.grow = 2;
      const pictures = [...row.playtest.pictures, id + '/made/10-composition.png'].map(name =>
        name.replace('/made/', '/grown-4/')
      );
      for (const name of pictures) fs.writeFileSync(file(group, name), pixel);
      row.grown = [
        { ok: true, milestone: 2, reply: '- **模型与思考强度**：搭建 model-private · high' },
        {
          ok: true,
          milestone: 4,
          reply: group === 'a' ? '' : '- **模型与思考强度**：搭建 model-private · high',
          playtest: { pictures, autoplay: { seconds: 12 } }
        }
      ];
    });
  }
  patch('b', 'results.json', v => {
    v.results[0].grown[0].milestone = 3;
  });
  assert.throws(run, /growth/);
  patch('b', 'results.json', v => {
    v.results[0].grown[0].milestone = 2;
    v.results[0].grown[0].reply = '- **模型与思考强度**：搭建 wrong · high';
  });
  assert.throws(run, /Model receipt/);
  patch('b', 'results.json', v => {
    v.results[0].grown[0].reply = '- **模型与思考强度**：搭建 model-private · high';
  });
  run();
  const key = JSON.parse(fs.readFileSync(path.join(out, 'private-key.json'), 'utf8'));
  assert.equal(key.pairs[0].stage, 'grown-4');
  assert.deepEqual(key.pairs[0].milestones, [2, 4]);
  assert.equal(key.pairs[0].mode, '3d');
  assert.equal(key.pairs[0].shots.length, 5);
  assert.equal(key.runs.a.confirmed, false);
  assert.equal(key.runs.b.confirmed, true);
});

test('the inline budget counts images across both sides and all review steps', t => {
  const { run, flags, out } = fixture(t);
  flags.push('--max-image-bytes', String(7 * pixel.toString('base64').length));
  assert.throws(run, /Inline image budget/);
  assert.ok(!fs.existsSync(out));
});
