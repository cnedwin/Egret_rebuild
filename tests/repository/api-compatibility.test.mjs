// SPDX-License-Identifier: Apache-2.0
// The public API check. A name or member that the base does not mark @deprecated cannot be removed; one that it marks
// can, once a waiting changelog entry announces the removal; additions pass; a new deprecation names its version and
// its replacement and is announced. The fixture cases compile two small packages, at a base commit and in the working
// tree, with the installed compiler, exactly as the check compiles the published packages.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  checkApiCompatibility,
  compareSurfaces,
  deprecationVersion,
  judgeCompatibility,
  namesReplacement
} from '../../tools/check-api-compatibility.mjs';
import { feedbackCommands } from '../../tools/check-incremental.mjs';
import { EVIDENCE_TOOLS } from '../../tools/lib/evidence-lane.mjs';

const repository = fileURLToPath(new URL('../..', import.meta.url));
const compiler = path.join(repository, 'node_modules/typescript/bin/tsc');
const PACKAGES = ['alpha', 'beta'];

const json = value => JSON.stringify(value, null, 2) + '\n';
const manifest = (name, exports, dependencies) => ({
  name,
  version: '0.0.0',
  private: true,
  type: 'module',
  ...(dependencies ? { dependencies } : {}),
  exports: Object.fromEntries(
    Object.entries(exports).map(([key, file]) => [key, { types: `./dist/${file}.d.ts`, import: `./dist/${file}.js` }])
  )
});
const BASE_ALPHA = `/** A widget. */
export class Widget {
  size = 1;
  /** @deprecated Since 7.1.0. Use \`size\` instead. */
  legacy = 2;
  color = 'red';
  protected hook(): void {}
  private secret = 3;
  static create(): Widget {
    return new Widget();
  }
}
export interface Options {
  readonly width: number;
  readonly height?: number;
}
export const LIMITS = Object.freeze({ maxBytes: 10, maxItems: 5 });
export function plain(): number {
  return 1;
}
/** @deprecated Since 7.1.0. Use \`plain\` instead. */
export function old(): number {
  return 0;
}
export function tone(): string {
  return 'a';
}
`;
const BASE_TOOLS = `export { Widget } from './index.js';
export function helper(): void {}
`;
const BASE_BETA = `import { Widget } from '@egret/alpha';
export class Gadget extends Widget {
  label = 'g';
}
export type { Options } from '@egret/alpha';
`;

/** Two packages committed as the base; the working tree is changed by each case, built, and compared. */
function fixture() {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'egret-api-compatibility-')));
  const put = (file, text) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (r.status !== 0) throw new Error('git ' + args.join(' ') + ': ' + r.stderr);
    return r.stdout.trim();
  };
  put('.gitignore', 'node_modules/\ndist/\n*.tsbuildinfo\n');
  put(
    'tsconfig.base.json',
    json({
      compilerOptions: {
        target: 'ES2022',
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        lib: ['ES2022'],
        types: [],
        strict: true,
        declaration: true,
        composite: true
      }
    })
  );
  put('packages/alpha/package.json', json(manifest('@egret/alpha', { '.': 'index', './tools': 'tools' })));
  put(
    'packages/alpha/tsconfig.json',
    json({ extends: '../../tsconfig.base.json', compilerOptions: { rootDir: 'src', outDir: 'dist' }, include: ['src'] })
  );
  put('packages/beta/package.json', json(manifest('@egret/beta', { '.': 'index' }, { '@egret/alpha': 'workspace:*' })));
  put(
    'packages/beta/tsconfig.json',
    json({
      extends: '../../tsconfig.base.json',
      compilerOptions: { rootDir: 'src', outDir: 'dist' },
      references: [{ path: '../alpha' }],
      include: ['src']
    })
  );
  put('packages/alpha/src/index.ts', BASE_ALPHA);
  put('packages/alpha/src/tools.ts', BASE_TOOLS);
  put('packages/beta/src/index.ts', BASE_BETA);
  // What an install does for the working tree: the workspace package beside its dependant.
  const link = path.join(root, 'packages/beta/node_modules/@egret/alpha');
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(path.join(root, 'packages/alpha'), link, process.platform === 'win32' ? 'junction' : 'dir');
  git('init', '-q');
  git('add', '-A');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'base');
  const build = () => {
    const r = spawnSync(
      process.execPath,
      [compiler, '--build', 'packages/alpha/tsconfig.json', 'packages/beta/tsconfig.json'],
      { cwd: root, encoding: 'utf8' }
    );
    assert.equal(r.status, 0, r.stdout + r.stderr);
  };
  const check = options => checkApiCompatibility({ root, base: 'HEAD', packages: PACKAGES, ...options });
  return { root, put, git, build, check, close: () => fs.rmSync(root, { recursive: true, force: true }) };
}
/** Each refusal as `<reason>: <entry> <name>, ...`, in a stable order. */
const refusalLines = result =>
  result.refusals
    .map(refusal => refusal.reason + ': ' + refusal.items.map(item => item.entry + ' ' + item.label).join(', '))
    .sort();

// Break caught: let a change remove an export, a member of a class, interface or frozen object, a static or a
// protected member, or a whole entry, without a deprecation in the base.
test('AC01 removing a name or member that the base does not mark @deprecated is refused', () => {
  const f = fixture();
  try {
    f.put(
      'packages/alpha/src/index.ts',
      BASE_ALPHA.replace('  size = 1;\n', '')
        .replace('  protected hook(): void {}\n', '')
        .replace('  private secret = 3;\n', '')
        .replace(/  static create\(\): Widget \{\n.*\n  \}\n/, '')
        .replace('  readonly height?: number;\n', '')
        .replace(', maxItems: 5', '')
        .replace(/export function plain\(\): number \{\n.*\n\}\n/, '')
    );
    f.put('packages/alpha/package.json', json(manifest('@egret/alpha', { '.': 'index' })));
    f.build();
    const result = f.check({ changes: [] });
    assert.equal(result.unchanged, false);
    assert.deepEqual(refusalLines(result), [
      'not-deprecated: @egret/alpha LIMITS.maxItems',
      'not-deprecated: @egret/alpha Options.height, @egret/beta Options.height',
      // A subclass inherits the statics of its base class, so Gadget loses create too.
      'not-deprecated: @egret/alpha Widget.create (static), @egret/beta Gadget.create (static)',
      'not-deprecated: @egret/alpha Widget.hook (protected), @egret/beta Gadget.hook (protected)',
      'not-deprecated: @egret/alpha Widget.size, @egret/beta Gadget.size',
      'not-deprecated: @egret/alpha plain',
      'not-deprecated: @egret/alpha/tools Widget',
      'not-deprecated: @egret/alpha/tools helper'
    ]);
    // A private member is not public API, so removing it is no removal at all.
    assert.equal(
      result.comparison.removed.some(item => item.member === 'secret'),
      false
    );
  } finally {
    f.close();
  }
});

// Break caught: refuse a removal that the base deprecated, refuse an addition or a changed body, accept a removal or
// a new deprecation that no changelog entry announces, or accept a deprecation tag without its version.
test('AC02 a deprecated name or member may go once announced; additions and other edits pass', () => {
  const f = fixture();
  try {
    f.put(
      'packages/alpha/src/index.ts',
      BASE_ALPHA.replace(/  \/\*\* @deprecated Since 7\.1\.0\. Use `size` instead\. \*\/\n  legacy = 2;\n/, '')
        .replace(/\/\*\* @deprecated Since 7\.1\.0\. Use `plain` instead\. \*\/\nexport function old[^}]*\}\n/, '')
        .replace("  color = 'red';\n", "  /** @deprecated Kept for now. */\n  color = 'red';\n  extra = true;\n")
        .replace('return 1;', 'return 2; // a new body')
        .replace('export function tone', '/** @deprecated Since 7.2.0. Use `fresh` instead. */\nexport function tone') +
        'export function fresh(): string {\n  return "b";\n}\n'
    );
    f.build();
    const announcements = [
      {
        file: 'changes/fixture.json',
        removed: [
          { entry: '@egret/alpha', name: 'old', since: '7.1.0' },
          { entry: '@egret/alpha', name: 'Widget.legacy', since: '7.1.0' }
        ],
        deprecated: [
          {
            entry: '@egret/alpha',
            name: 'tone',
            since: '7.2.0',
            replacement: { entry: '@egret/alpha', name: 'fresh' }
          }
        ]
      }
    ];
    const result = f.check({ changes: announcements });
    assert.deepEqual(
      result.comparison.added.map(item => item.entry + ' ' + item.label),
      ['@egret/alpha Widget.extra', '@egret/alpha fresh', '@egret/alpha/tools Widget.extra', '@egret/beta Gadget.extra']
    );
    // Only the deprecation of Widget.color is wrong: its tag names no version and no replacement, and nothing
    // announces it. The tag of tone was read as written in the source.
    assert.deepEqual(refusalLines(result), [
      'deprecation-tag: @egret/alpha Widget.color, @egret/alpha/tools Widget.color, @egret/beta Gadget.color',
      'deprecation-unannounced: @egret/alpha Widget.color, @egret/alpha/tools Widget.color, @egret/beta Gadget.color'
    ]);
    const color = result.comparison.deprecated.filter(item => item.member === 'color');
    const fixed = color.map(item => ({ ...item, deprecated: 'Since 7.2.0. Use `size` instead.' }));
    const comparison = {
      ...result.comparison,
      deprecated: [...result.comparison.deprecated.filter(item => item.member !== 'color'), ...fixed]
    };
    const colorNote = {
      entry: '@egret/beta',
      name: 'Gadget.color',
      since: '7.2.0',
      replacement: { entry: '@egret/beta', name: 'Gadget.size' }
    };
    const withColor = [{ ...announcements[0], deprecated: [...announcements[0].deprecated, colorNote] }];
    // One announcement under any entry that exports the declaration covers it everywhere.
    assert.deepEqual(judgeCompatibility(comparison, withColor), []);
    // A removal that no entry announces, and announcements whose version differs from the tag.
    const unannounced = [{ ...withColor[0], removed: withColor[0].removed.slice(0, 1) }];
    assert.deepEqual(
      judgeCompatibility(comparison, unannounced).map(refusal => refusal.reason + ' ' + refusal.items[0].label),
      ['removal-unannounced Widget.legacy']
    );
    const wrongVersion = [
      {
        ...withColor[0],
        removed: [{ ...withColor[0].removed[0], since: '7.0.0' }, withColor[0].removed[1]],
        deprecated: [{ ...withColor[0].deprecated[0], since: '7.3.0' }, colorNote]
      }
    ];
    assert.deepEqual(
      judgeCompatibility(comparison, wrongVersion)
        .map(refusal => refusal.reason + ' ' + refusal.items[0].label)
        .sort(),
      ['deprecation-version tone', 'removal-version old']
    );
  } finally {
    f.close();
  }
});

// Break caught: build the base for a change that leaves every package alone, or compare bytes instead of names.
test('AC03 a change outside the packages is not compiled; the same surface from other bytes passes', () => {
  const f = fixture();
  try {
    f.put('README.md', 'Documentation only.\n');
    const quiet = f.check({ changes: [] });
    assert.equal(quiet.unchanged, true);
    assert.deepEqual(quiet.refusals, []);
    f.put(
      'packages/alpha/src/index.ts',
      '// Reworded comments and bodies only.\n' + BASE_ALPHA.replace('return 0;', 'return -1;')
    );
    f.build();
    const moved = f.check({ changes: [] });
    assert.equal(moved.unchanged, false);
    assert.deepEqual(moved.refusals, []);
    assert.deepEqual(moved.comparison.removed, []);
    assert.deepEqual(moved.comparison.added, []);
    assert.ok(moved.current.exports >= 9 && moved.current.members >= 10, JSON.stringify(moved.current));
  } finally {
    f.close();
  }
});

// Break caught: count the methods that the language's library declares on a branded string as the package's own.
test('AC07 members that the packages do not declare are not part of their surface', () => {
  const f = fixture();
  try {
    f.put(
      'packages/alpha/src/index.ts',
      BASE_ALPHA +
        "declare const brand: unique symbol;\nexport type Id = string & { readonly [brand]: 'Id' };\n" +
        'export type Tagged = Options & { readonly tag: string };\n'
    );
    f.build();
    const result = f.check({ changes: [] });
    assert.deepEqual(result.refusals, []);
    assert.deepEqual(
      result.comparison.added.map(item => item.entry + ' ' + item.label),
      [
        '@egret/alpha Id',
        '@egret/alpha Tagged',
        '@egret/alpha Tagged.height',
        '@egret/alpha Tagged.tag',
        '@egret/alpha Tagged.width'
      ]
    );
  } finally {
    f.close();
  }
});

// Break caught: accept a tag that does not start with its version, or one that names no replacement.
test('AC04 a deprecation tag starts with Since X.Y.Z and names its replacement in code or says there is none', () => {
  assert.equal(deprecationVersion('Since 7.2.0. Use `createActionControl` instead.'), '7.2.0');
  assert.equal(deprecationVersion('since 7.2.0. Use `x`.'), null);
  assert.equal(deprecationVersion('Kept for games that use it. Since 7.2.0.'), null);
  assert.equal(deprecationVersion('Since 7.2. Use `x`.'), null);
  assert.equal(namesReplacement('Since 7.2.0. Use `createActionControl` of `@egret/engine/ui` instead.'), true);
  assert.equal(namesReplacement('Since 7.2.0. Use {@link Engine.createScope} instead.'), true);
  assert.equal(namesReplacement('Since 7.2.0. No replacement: games draw it themselves.'), true);
  assert.equal(namesReplacement('Since 7.2.0. Use the new one.'), false);
});

// Break caught: report every member of a removed export again, miss a member whose class was deprecated, or count an
// unchanged item as added.
test('AC05 the comparison folds the members of a removed export into it and honours a deprecated parent', () => {
  const item = (name, member, deprecated = null, extra = {}) => ({
    key: ['@egret/x', name, member ?? ''].join('|'),
    entry: '@egret/x',
    name,
    member,
    label: member === null ? name : name + '.' + member,
    deprecated,
    parentDeprecated: false,
    origin: name + '.' + member,
    ...extra
  });
  const surface = items => ({ items: new Map(items.map(row => [row.key, row])) });
  const base = surface([
    item('Gone', null),
    item('Gone', 'a'),
    item('Kept', null, 'Since 7.1.0. Use `Fresh` instead.'),
    item('Kept', 'b', null, { parentDeprecated: true }),
    item('Stay', null)
  ]);
  const current = surface([
    item('Kept', null, 'Since 7.1.0. Use `Fresh` instead.'),
    item('Stay', null),
    item('New', null)
  ]);
  const comparison = compareSurfaces(base, current);
  assert.deepEqual(
    comparison.removed.map(row => row.label),
    ['Gone', 'Kept.b']
  );
  assert.deepEqual(
    comparison.added.map(row => row.label),
    ['New']
  );
  assert.deepEqual(comparison.deprecated, []);
  assert.deepEqual(
    judgeCompatibility(comparison, [{ removed: [{ entry: '@egret/x', name: 'Kept.b', since: '7.1.0' }] }]).map(
      refusal => refusal.reason + ' ' + refusal.items[0].label
    ),
    ['not-deprecated Gone']
  );
});

// Break caught: leave the check out of a route that builds, put it in the evidence lane, or run it on a change
// that touches documentation only.
test('AC06 the check runs in verify, push and incremental feedback, and is not evidence', () => {
  const verify = fs.readFileSync(path.join(repository, 'tools/verify.mjs'), 'utf8'),
    gates = [...(/\nconst gates = \[([^\n]*)\];\n/.exec(verify)?.[1] ?? '').matchAll(/"([a-z0-9/-]+)"/g)].map(
      m => m[1]
    );
  assert.ok(gates.includes('check-api-compatibility'), gates.join());
  assert.ok(gates.indexOf('build') < gates.indexOf('check-api-compatibility') || !gates.includes('build'));
  assert.equal(EVIDENCE_TOOLS.includes('check-api-compatibility'), false);
  const push = fs.readFileSync(path.join(repository, 'tools/check-push.mjs'), 'utf8');
  assert.ok(push.indexOf("'tools/check-test-baselines.mjs'") < push.indexOf("'tools/check-api-compatibility.mjs'"));
  for (const plan of [{ profile: 'full' }, { profile: 'dependency', selectedTests: ['tests/x.test.mjs'] }]) {
    const commands = feedbackCommands(plan).map(args => args.join(' '));
    assert.ok(
      commands.indexOf('tools/build.mjs') < commands.indexOf('tools/check-api-compatibility.mjs'),
      plan.profile
    );
  }
  assert.equal(
    feedbackCommands({ profile: 'documentation' }).some(args => args.includes('tools/check-api-compatibility.mjs')),
    false
  );
});
