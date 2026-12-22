// SPDX-License-Identifier: Apache-2.0
// What a model reached by its API may ask of Wing in a game's folder (server/model-studio.mjs), beyond the build the
// studio's own tests run: a file changed in one place, a long file read in parts, and a look at a model, whose picture
// goes with the next request and no later one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { lendModelLook } from '../server/model-look.mjs';
import { createModelAgent, performAction } from '../server/model-studio.mjs';

function folder(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-actions-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

/** A model that gives these answers in turn, and what each request to it held. */
function modelThatSays(...answers) {
  const requests = [];
  return {
    requests,
    async generateMultimodalText(request) {
      requests.push(structuredClone(request));
      const answer = answers[requests.length - 1];
      return { text: typeof answer === 'string' ? answer : '```json\n' + JSON.stringify(answer) + '\n```' };
    }
  };
}

const done = [{ action: 'done', say: '好了' }];
const picture = text => ({ bytes: Buffer.from(text), width: 4, height: 4, mimeType: 'image/jpeg' });

test('an edit changes the one place it names, and nothing when the place is not there or not the only one', async t => {
  const code = 'const speed = 4;\nconst jump = 4;\n// speed\n';
  const dir = folder(t, { 'src/main.ts': code, 'src/crlf.ts': 'one\r\ntwo\r\nthree\r\n', 'package.json': '{}' });
  const read = name => fs.readFileSync(path.join(dir, name), 'utf8');
  const edit = (name, search, replace) => performAction(dir, { action: 'edit', path: name, search, replace });

  assert.equal(
    await edit('src/main.ts', 'const jump = 4;', 'const jump = 5;'),
    '### edit src/main.ts\nChanged at line 2.'
  );
  assert.equal(read('src/main.ts'), 'const speed = 4;\nconst jump = 5;\n// speed\n');
  // What a text says in a replacement of a pattern is only text here.
  await edit('src/main.ts', '// speed', "// $& $1 $'");
  assert.equal(read('src/main.ts'), "const speed = 4;\nconst jump = 5;\n// $& $1 $'\n");
  await edit('src/main.ts', "// $& $1 $'\n", '');
  const now = read('src/main.ts');
  assert.equal(now, 'const speed = 4;\nconst jump = 5;\n');

  for (const [name, search, replace, said] of [
    ['src/main.ts', 'const', 'let', /in the file 2 times\. Take more of the lines/],
    ['src/main.ts', 'const  speed', 'x', /not in the file\. Read the file again/],
    ['src/main.ts', '', 'x', /the search text is empty/],
    ['src/main.ts', 'const speed', undefined, /both texts/],
    ['src/main.ts', 'const speed', 'const speed', /the new text is the old one/],
    ['src/none.ts', 'a', 'b', /No such file/],
    ['src', 'a', 'b', /Wing writes no such file/],
    ['package.json', '{}', '{"x":1}', /Wing writes no such file/],
    ['.wing/look.mjs', 'a', 'b', /Wing writes no such file/],
    ['../main.ts', 'a', 'b', /outside the folder/]
  ])
    assert.match(await edit(name, search, replace), said, `${name}: ${search}`);
  assert.equal(read('src/main.ts'), now);
  assert.equal(read('package.json'), '{}');
  // Texts that lie over each other are two places too.
  fs.writeFileSync(path.join(dir, 'src', 'over.ts'), 'aaa');
  assert.match(await edit('src/over.ts', 'aa', 'b'), /2 times/);

  // A file with the line breaks of a Windows editor keeps them, whichever the model wrote.
  assert.match(await edit('src/crlf.ts', 'one\ntwo', 'one\n2'), /Changed at line 1/);
  assert.equal(read('src/crlf.ts'), 'one\r\n2\r\nthree\r\n');
  assert.match(await edit('src/crlf.ts', '2\r\nthree', '2\r\n3'), /Changed at line 2/);
  assert.equal(read('src/crlf.ts'), 'one\r\n2\r\n3\r\n');
  // One line looked for, and new lines given with the breaks the file has.
  await edit('src/crlf.ts', '2', 'two\r\ntwo and a half');
  assert.equal(read('src/crlf.ts'), 'one\r\ntwo\r\ntwo and a half\r\n3\r\n');
});

test('a long file is read in parts, each saying where the next begins', async t => {
  const lines = Array.from({ length: 5000 }, (_, i) => `line ${i + 1} ${'x'.repeat(20)}`);
  const dir = folder(t, {
    'src/long.ts': lines.join('\n'),
    'src/short.ts': 'a\nb\nc',
    'src/wide.ts': 'y'.repeat(70_000)
  });
  const read = (name, part = {}) => performAction(dir, { action: 'read', path: name, ...part });
  assert.equal(await read('src/short.ts'), '### read src/short.ts\na\nb\nc');
  assert.equal(
    await read('src/short.ts', { offset: 2, limit: 1 }),
    '### read src/short.ts\nb\n… (Lines 2 to 2 of 3; go on with "offset": 3.)'
  );
  assert.equal(await read('src/short.ts', { offset: 3 }), '### read src/short.ts\nc\n… (Lines 3 to 3 of 3.)');
  assert.match(await read('src/short.ts', { offset: 9 }), /The file has 3 lines/);
  // A number written as a text is meant as the number; one that is none reads from the start.
  assert.match(await read('src/short.ts', { offset: '2', limit: 'x' }), /\nb\nc\n… \(Lines 2 to 3 of 3\.\)/);
  // Followed to its end, the parts are the whole file, and none is over what one read gives.
  const seen = [];
  for (let offset; ; ) {
    const answer = await read('src/long.ts', offset ? { offset } : {});
    assert.ok(answer.length < 61_000, String(answer.length));
    const [, text, note] = /^### read src\/long\.ts\n([^]*)\n… \((.*)\)$/.exec(answer);
    seen.push(text);
    offset = Number(/"offset": (\d+)/.exec(note)?.[1]);
    if (!offset) break;
  }
  assert.ok(seen.length > 1);
  assert.equal(seen.join('\n'), lines.join('\n'));
  // One line longer than a read is cut, and says so: there is no line to go on from.
  const wide = await read('src/wide.ts');
  assert.ok(wide.length < 61_000);
  assert.match(wide, /Line 1 of 1, its first 60000 of 70000 characters/);
});

test('the pictures of a request go with every question to a model, and that of a look with the next alone', async t => {
  const dir = folder(t);
  const asked = [];
  const look = async request => {
    asked.push(request);
    if (request.model === 'src/broken.ts')
      return { result: { ok: false, error: 'no' }, text: 'src/broken.ts:3:1: x is not defined' };
    return { result: { ok: true, picture: picture(request.model) }, text: 'knight: 1 wide' };
  };
  const byok = modelThatSays(
    [{ action: 'look', model: 'src/knight.ts', views: ['front'], draw: 'clay' }],
    [
      { action: 'look', path: 'src/broken.ts' },
      { action: 'list', path: '' }
    ],
    'I will think about it.',
    done
  );
  const image = path.join(dir, 'reference.png');
  fs.writeFileSync(image, 'a picture');
  const notes = [];
  const agent = createModelAgent({ byok, dir, look, onActivity: ({ note }) => notes.push(note) });
  const result = await agent.run('make a knight', { images: [image] });
  assert.equal(result.ok, true);
  assert.deepEqual(asked, [{ model: 'src/knight.ts', views: ['front'], draw: 'clay' }, { model: 'src/broken.ts' }]);
  const pictures = byok.requests.map(({ attachments }) => attachments.map(({ name, mimeType }) => [name, mimeType]));
  const given = ['reference.png', 'image/png'];
  assert.deepEqual(pictures, [[given], [given, ['knight-ts.jpg', 'image/jpeg']], [given], [given]]);
  assert.equal(
    byok.requests[1].attachments[1].dataUrl,
    `data:image/jpeg;base64,${Buffer.from('src/knight.ts').toString('base64')}`
  );
  assert.match(
    byok.requests[1].userPrompt,
    /### look src\/knight\.ts\nknight: 1 wide\nIts picture comes with this message/
  );
  assert.match(byok.requests[2].userPrompt, /### look src\/broken\.ts\nsrc\/broken\.ts:3:1: x is not defined/);
  assert.equal(notes[0], '查看模型的样子');
  assert.match(byok.requests[0].systemPrompt, /"action": "look"/);
  assert.match(byok.requests[0].systemPrompt, /"zoom" \(0\.25 to 8: .*"at" \(the point \[x, y, z\] to look at/);
  assert.match(byok.requests[0].systemPrompt, /"action": "edit"/);
});

test('one answer that looks at many models is shown the last four, and is told so', async t => {
  const dir = folder(t);
  const look = async request => ({ result: { ok: true, picture: picture(request.model) }, text: 'seen' });
  const byok = modelThatSays(
    ['a', 'b', 'c', 'd', 'e', 'f'].map(model => ({ action: 'look', model })),
    done
  );
  await createModelAgent({ byok, dir, look }).run('look');
  assert.deepEqual(
    byok.requests[1].attachments.map(({ name }) => name),
    ['c.jpg', 'd.jpg', 'e.jpg', 'f.jpg']
  );
  assert.match(byok.requests[1].userPrompt, /Only the last 4 pictures come with this message/);
});

test('looks cost rounds as any action does, and a build that is lent no bench has none to ask for', async t => {
  const dir = folder(t);
  const looking = [{ action: 'look', model: 'src/knight.ts' }];
  const look = async () => ({ result: { ok: true, picture: picture('x') }, text: 'seen' });
  const endless = modelThatSays(...Array(10).fill(looking));
  const result = await createModelAgent({ byok: endless, dir, look, rounds: 3 }).run('look for ever');
  assert.equal(result.ok, false);
  assert.match(result.error, /3 轮之内没有做完/);
  assert.equal(endless.requests.length, 3);

  const without = modelThatSays(looking, done);
  assert.equal((await createModelAgent({ byok: without, dir }).run('look')).ok, true);
  assert.doesNotMatch(without.requests[0].systemPrompt, /"look"/);
  assert.match(
    without.requests[1].userPrompt,
    /### look src\/knight\.ts\nRefused: this build has no models to look at/
  );
  assert.deepEqual(without.requests[1].attachments, []);
  // A look that fails in a way nobody foresaw is an answer, and not the end of the build.
  const failing = modelThatSays(looking, done);
  const broken = async () => {
    throw new Error('EPERM: operation not permitted');
  };
  assert.equal((await createModelAgent({ byok: failing, dir, look: broken }).run('look')).ok, true);
  assert.match(failing.requests[1].userPrompt, /### look src\/knight\.ts\nFailed: EPERM/);
});

test("the bench lent to a build answers a model's action as it answers the others, and holds it to the same limits", async t => {
  const dir = folder(t, { 'src/knight.ts': 'export {};\n' });
  const lent = await lendModelLook(dir, {
    looks: 1,
    bench: { async close() {} },
    look: async (_, request, options) => ({
      ok: true,
      models: [],
      notes: [`asked for ${request.model}`],
      ...(options.picture ? { picture: picture('one') } : {})
    })
  });
  t.after(() => lent.close());
  const looking = [{ action: 'look', model: 'src/knight.ts' }];
  const byok = modelThatSays(looking, looking, done);
  await createModelAgent({ byok, dir, look: lent.look }).run('look');
  assert.deepEqual(
    byok.requests.map(({ attachments }) => attachments.length),
    [0, 1, 0]
  );
  assert.match(
    byok.requests[2].userPrompt,
    /asked for src\/knight\.ts\nNo picture: this turn's 1 pictures are used up/
  );
});
