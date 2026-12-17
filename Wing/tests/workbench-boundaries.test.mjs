// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import path from 'node:path';
import fs from 'node:fs';

const wing = path.resolve(import.meta.dirname, '..');
async function graph(entryPoints, platform) {
  const { metafile } = await build({
    absWorkingDir: wing,
    entryPoints,
    platform,
    format: 'esm',
    outdir: 'memory',
    bundle: true,
    write: false,
    metafile: true,
    packages: 'external',
    jsx: 'automatic',
    logLevel: 'silent'
  });
  return metafile.inputs;
}

test('the browser can use only the portable Wing game helpers, with no native or server authority', async () => {
  // Local rehearsal and the server share only the subject rules and pure pose builders.
  // Pin their entire import graph so a new dependency cannot pull in a provider or file access.
  const rigImports = new Map([
    ['server/rig-subject.mjs', []],
    ['server/rig-craft.mjs', []],
    ['server/rig-phoenix.mjs', ['server/rig-craft.mjs']]
  ]);
  const shared = new Set(
    [
      'creation-format',
      'retro-rig-edit',
      'retro-retarget',
      'retro-motion-sample',
      'retro-motion-direction',
      'motionforge/lib/atlas',
      'motionforge/lib/pose'
    ].map(name => 'server/' + name + '.mjs')
  );
  const inputs = await graph(['src/main.tsx'], 'browser');
  for (const [file, imports] of rigImports) {
    assert.deepEqual(
      inputs[file]?.imports.map(edge => edge.path),
      imports,
      file
    );
    shared.add(file);
  }
  for (const [file, mod] of Object.entries(inputs)) {
    if (file.startsWith('server/')) assert.ok(shared.has(file), file);
    assert.ok(!file.startsWith('desktop/'), file);
    for (const dependency of mod.imports) {
      assert.ok(!dependency.path.startsWith('node:'), file + ' -> ' + dependency.path);
      if (file.startsWith('server/')) assert.equal(dependency.external ?? false, false, file);
      if (file.startsWith('src/workbench/') || file.startsWith('src/creation/'))
        assert.notEqual(dependency.path, 'src/App.tsx', file);
    }
  }
});

test('the local rig preview worker only uses portable drawing and palette modules', async () => {
  const entry = 'src/retro-rig-human.worker.mjs';
  const inputs = await graph([entry], 'browser');
  assert.deepEqual(Object.keys(inputs).sort(), [
    'server/motionforge/lib/procedural.mjs',
    'server/motionforge/lib/raster.mjs',
    'server/retro-human-palette.mjs',
    entry
  ]);
  for (const [file, mod] of Object.entries(inputs))
    for (const dependency of mod.imports) assert.ok(!dependency.external, file + ' -> ' + dependency.path);
});

test('measuring workspace inputs does not load the compiler, exporters or project manager', async () => {
  const entry = 'server/workspace-worker.mjs';
  const modules = await graph([entry], 'node');
  const eager = new Set([entry]);
  for (const file of eager) {
    for (const edge of modules[file].imports) {
      if (edge.kind === 'dynamic-import') continue;
      assert.notEqual(edge.path, 'sucrase', file);
      if (!edge.external) eager.add(edge.path);
    }
  }
  for (const name of [
    'workspace-manager',
    'ts-modular',
    'engine-versions',
    'exporter',
    'rsdk-project',
    'weapp-delivery'
  ])
    assert.ok(!eager.has('server/' + name + '.mjs'), name);
});

test('the commit journal, work scheduler and live transport have no dependency on each other or the UI', async () => {
  const roots = [
    'server/project/commit.mjs',
    'server/workspace/budget.mjs',
    'server/workbench/slot-stream.mjs',
    'server/workbench/lifecycle.mjs',
    'server/workbench/http.mjs'
  ];
  const entries = new Set([...roots, 'server/project-modules.mjs']);
  const inputs = await graph(roots, 'node');
  for (const [file, mod] of Object.entries(inputs)) {
    assert.ok(entries.has(file), file);
    for (const edge of mod.imports) {
      if (!edge.external) assert.equal(edge.path, 'server/project-modules.mjs', file + ' -> ' + edge.path);
    }
  }
  for (const folder of ['project', 'workspace', 'workbench']) {
    const dir = path.join(wing, 'server', folder);
    for (const filename of fs.readdirSync(dir).filter(x => x.endsWith('.mjs'))) {
      const text = fs.readFileSync(path.join(dir, filename), 'utf8');
      assert.doesNotMatch(text, /(?:from\s+|import\(\s*)['"]\.\.\/index\.mjs['"]/, filename);
    }
  }
});
