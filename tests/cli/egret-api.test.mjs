// SPDX-License-Identifier: Apache-2.0
// Exercise the command boundary with built declarations and isolated, locally authored package fixtures.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { main } from '../../tools/egret.mjs';
import { agentKitFiles, vendorGame } from '../../tools/vendor-game.mjs';

async function query(...args) {
  const { code, text } = await main(['api', ...args, '--json'], []);
  const row = JSON.parse(text);
  assert.equal(row.command, 'api');
  assert.equal(row.exitCode, code);
  assert.equal(row.ok, code === 0);
  assert.deepEqual(row.outputs, []);
  return row;
}

test('api keeps help and returns the signature from this checkout without inventing a release', async () => {
  const help = await main(['help', '--json'], []);
  assert.match(JSON.parse(help.text).text, /egret\.mjs api /);
  const row = await query('createEngine', '--detail');
  assert.equal(row.exitCode, 0);
  assert.equal(row.module, '@egret/engine');
  assert.equal(row.name, 'createEngine');
  assert.equal(row.version, '0.0.0');
  assert.equal(row.source, 'workspace');
  assert.equal(row.typeOnly, false);
  assert.deepEqual(row.signatures, ['export declare function createEngine(options: EngineOptions): Promise<Engine>;']);
  assert.equal(row.details.declarations[0].file, 'packages/engine/dist/core/createEngine.d.ts');
  const other = await query('createEngine', '--version', '7.2.1');
  assert.equal(other.exitCode, 3);
  assert.equal(other.signatures, undefined);
  assert.match(other.diagnostics[0].message, /7\.2\.1.*workspace/i);
});

test('api resolves recovery, disposal, inherited members, generics and type-only exports', async () => {
  const host = await query('@egret/engine/webgl2', 'SharedWebGL2Host.whenReady');
  assert.equal(host.typeOnly, true);
  assert.deepEqual(host.signatures, ['whenReady(): Promise<void>;']);
  assert.equal(host.details, undefined);
  const gpu = await query('SharedWebGPUHost.whenReady', '--module', '@egret/engine/webgpu');
  assert.deepEqual(gpu.signatures, host.signatures);
  const engine = await main(['api', '@egret/engine', 'Engine.dispose'], []);
  assert.match(engine.text, /workspace.*0\.0\.0/i);
  assert.match(engine.text, /dispose\(\): Promise<void>;/);
  assert.match((await query('Sprite.addChild')).signatures[0], /addChild/);
  assert.match((await query('UiScreenStack.open')).signatures[0], /open<P, R>.*Promise<R \| undefined>/);
  assert.match((await query('createMouseInput')).deprecated, /createBrowserPointerInput/);
});

test('api rejects ambiguous, misplaced and hidden names without falling back to an approximate match', async () => {
  const duplicate = await query('SharedDeviceSessionState');
  assert.equal(duplicate.exitCode, 1);
  assert.match(duplicate.diagnostics[0].message, /@egret\/engine\/webgl2/);
  assert.match(duplicate.diagnostics[0].message, /@egret\/engine\/webgpu/);
  const wrong = await query('@egret/engine', 'createSharedWebGL2Host');
  assert.equal(wrong.exitCode, 1);
  assert.match(wrong.diagnostics[0].message, /@egret\/engine\/webgl2/);
  assert.match((await query('createEngin')).diagnostics[0].message, /createEngine/);
  assert.match((await query('@egret/engine/webgl', 'SharedWebGL2Host')).diagnostics[0].message, /webgl2/);
  for (const name of ['Engine.runClose', 'Engine.watchDisplayRevision', 'constructEngine']) {
    const result = await query(name);
    assert.equal(result.exitCode, 1);
    assert.equal(result.signatures, undefined);
    assert.ok(!JSON.stringify(result.diagnostics[0].suggestions).includes(name));
  }
  const surface = (await query('Engine')).signatures.join('\n');
  assert.match(surface, /dispose\(\)/);
  assert.doesNotMatch(surface, /private|watchDisplayRevision|runClose/);
});

test('api keeps constant declarations and distinguishes a public constructor from a hidden one', async () => {
  const constant = await query('SHARED_FRAME_PROFILE_2D');
  assert.match(constant.signatures[0], /^export declare const SHARED_FRAME_PROFILE_2D = .+;$/);
  const sprite = await query('Sprite.constructor');
  assert.deepEqual(sprite.signatures, ['constructor();']);
  assert.equal((await query('Engine.constructor')).exitCode, 1);
  assert.equal((await query('Engine')).publicConstructor, false);
  assert.equal((await query('Sprite')).publicConstructor, true);
});

test('api refuses paths, extra arguments and conflicting options', async () => {
  for (const args of [
    [],
    ['../index.js'],
    ['Engine', 'another'],
    ['Engine', '--module'],
    ['Engine', '--run'],
    ['@egret/engine', 'Engine', '--module', '@egret/engine'],
    ['Engine', '--version', 'latest']
  ]) {
    const row = await query(...args);
    assert.equal(row.exitCode, 2, args.join(' '));
    assert.match(row.diagnostics[0].message, /egret api /);
  }
});

test('api follows an alias and returns all overloads in order without loading the runtime or project', async () => {
  const { queryApi } = await import('../../tools/egret-api.mjs');
  using folder = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-signatures-'));
  const root = fs.realpathSync(folder.path);
  const pkg = path.join(root, 'packages/engine');
  fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
  const manifest = {
    name: '@egret/engine',
    version: '8.1.2',
    type: 'module',
    exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }
  };
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(pkg, 'dist/index.js'), 'throw Error("runtime was executed")');
  fs.writeFileSync(path.join(root, 'tsconfig.json'), 'invalid project config');
  const args = ['choose', '--version', '8.1.2'];
  assert.equal(queryApi(args, root).exitCode, 1);
  const entry = [
    "export { pick as choose } from './pick.js';",
    '/** @internal Reserved for the backend. */',
    'export declare const hidden: number;',
    'export declare class Handle { protected reset(): void; close(): void; }'
  ];
  fs.writeFileSync(path.join(pkg, 'dist/index.d.ts'), entry.join('\n'));
  const signatures = [
    'export declare function pick(value: string): number;',
    'export declare function pick(value: number): string;'
  ];
  fs.writeFileSync(path.join(pkg, 'dist/pick.d.ts'), signatures.join('\n'));
  const result = queryApi(args, root);
  assert.equal(result.name, 'choose');
  assert.equal(result.declaredAs, 'pick');
  assert.deepEqual(result.signatures, signatures);
  assert.equal(result.version, '8.1.2');
  assert.equal(queryApi(['Handle.reset'], root).exitCode, 1);
  assert.equal(queryApi(['hidden'], root).exitCode, 1);
});

test('a vendored game keeps its old help and refuses api before loading checkout tools', () => {
  assert.ok(!agentKitFiles().some(([from]) => from === 'tools/egret-api.mjs'));
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-game-'));
  vendorGame(game.path, ['@egret/engine']);
  const run = (...args) =>
    spawnSync(process.execPath, ['vendor/egret.mjs', ...args], { cwd: game.path, encoding: 'utf8' });
  const help = run('help');
  assert.equal(help.status, 0);
  assert.match(help.stdout, /node vendor\/egret\.mjs guide/);
  assert.doesNotMatch(help.stdout, /vendor\/egret\.mjs api /);
  const result = run('api', 'Engine', '--json');
  assert.equal(result.status, 3, result.stderr);
  assert.equal(JSON.parse(result.stdout).diagnostics[0].code, 'EGRET_CLI_CHECKOUT_REQUIRED');
});

// This is a local test package, not an assertion about the contents of a published release.
function installedGame(root) {
  const pkg = path.join(root, 'node_modules/@egret/engine');
  fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
  const trap = 'throw Error("project code must not run")';
  fs.writeFileSync(path.join(root, 'tsconfig.json'), 'invalid game config');
  fs.writeFileSync(path.join(root, 'index.js'), trap);
  fs.writeFileSync(path.join(pkg, 'index.js'), trap);
  const manifest = {
    name: '@egret/engine',
    type: 'module',
    version: '7.2.0',
    scripts: { postinstall: 'node index.js' },
    exports: {
      '.': { types: './dist/index.d.ts', import: './index.js' },
      './webgpu': { types: './dist/gpu.d.ts', import: './index.js' }
    }
  };
  const save = () => fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify(manifest));
  save();
  fs.writeFileSync(path.join(pkg, 'dist/index.d.ts'), "export { release } from './device.js';");
  fs.writeFileSync(
    path.join(pkg, 'dist/device.d.ts'),
    [
      'export declare function release(id: number): void;',
      'export declare function release(id: string): Promise<void>;'
    ].join('\n')
  );
  fs.writeFileSync(path.join(pkg, 'dist/gpu.d.ts'), 'export interface Device { whenReady(): Promise<boolean>; }');
  return { pkg, manifest, save };
}

test('api --project checks an installed package and never substitutes workspace signatures or versions', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret installed-'));
  const { pkg, manifest, save } = installedGame(game.path);
  const args = ['--project', game.path, '--version', '7.2.0'];
  const row = await query('@egret/engine', 'release', ...args, '--detail');
  assert.equal(row.exitCode, 0, JSON.stringify(row.diagnostics));
  assert.equal(row.source, 'installed');
  assert.equal(row.version, '7.2.0');
  assert.deepEqual(row.signatures, [
    'export declare function release(id: number): void;',
    'export declare function release(id: string): Promise<void>;'
  ]);
  assert.equal(row.details.declarations[0].file, 'node_modules/@egret/engine/dist/device.d.ts');
  const gpu = await query('Device.whenReady', '--module', '@egret/engine/webgpu', ...args);
  assert.deepEqual(gpu.signatures, ['whenReady(): Promise<boolean>;']);
  assert.equal((await query('createEngine', ...args)).exitCode, 1);
  const mismatch = await query('release', '--project', game.path, '--version', '7.2.1');
  assert.equal(mismatch.exitCode, 3);
  assert.match(mismatch.diagnostics[0].message, /7\.2\.1.*7\.2\.0/);
  assert.equal(mismatch.signatures, undefined);
  const text = await main(['api', 'release', '--project', game.path], []);
  assert.match(text.text, /installed 7\.2\.0/);
  assert.equal((await query('release', ...args, '--project', game.path)).exitCode, 2);
  assert.equal((await query('release', '--project')).exitCode, 2);
  assert.equal((await query('release', '--project', pkg)).exitCode, 1);
  delete manifest.exports;
  manifest.types = 'dist/index.d.ts';
  save();
  assert.equal((await query('release', ...args)).exitCode, 0);
  manifest.name = '@other/engine';
  save();
  assert.equal((await query('release', ...args)).exitCode, 1);
});

test('installed queries reject unsafe entries, escaping links and foreign dependencies', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-declarations-'));
  const { pkg, manifest, save } = installedGame(game.path);
  const outside = path.join(game.path, 'outside.d.ts');
  fs.writeFileSync(outside, 'export declare const exposed: "not a public declaration";');
  const args = ['exposed', '--project', game.path];
  const rejected = async () => {
    const row = await query(...args);
    assert.equal(row.exitCode, 1);
    assert.equal(row.signatures, undefined);
    assert.doesNotMatch(JSON.stringify(row), /not a public declaration/);
  };
  for (const target of ['../../../outside.d.ts', outside, './dist/../../other.d.ts', './index.js', './dist\\x.d.ts']) {
    manifest.exports['.'].types = target;
    save();
    await rejected();
  }
  manifest.exports['.'].types = './dist/index.d.ts';
  save();
  const file = path.join(pkg, 'dist/index.d.ts');
  for (const source of ['../../../../outside.js', '@egret/engine-private', '@egret/runtime']) {
    fs.writeFileSync(file, "export { exposed } from '" + source + "';");
    await rejected();
  }
  const link = path.join(pkg, 'dist/escape');
  const foreign = path.join(game.path, 'other');
  fs.mkdirSync(foreign);
  fs.copyFileSync(outside, path.join(foreign, 'outside.d.ts'));
  fs.symlinkSync(foreign, link, process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(file, "export { exposed } from './escape/outside.js';");
  await rejected();
  manifest.exports['.'].types = './dist/escape/outside.d.ts';
  save();
  await rejected();
});

// Exercise the real checkout declarations behind a local installation. No registry package is downloaded.
test('installed entry resolution follows the built WebGL2 entry and a package-local type alias', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-installed-webgl-'));
  const { pkg, manifest, save } = installedGame(game.path);
  const web = path.join(pkg, 'dist/web');
  fs.mkdirSync(path.join(web, 'webgl2'), { recursive: true });
  for (const file of ['webgl2.d.ts', 'webgl2/webgl2Types.d.ts']) {
    const from = new URL('../../packages/engine/dist/web/' + file, import.meta.url);
    fs.copyFileSync(from, path.join(web, file));
  }
  manifest.exports = {
    '.': { types: './dist/index.d.ts' },
    './webgl2': { types: './dist/web/webgl2.d.ts' }
  };
  manifest.imports = { '#device': { types: './dist/device.d.ts' } };
  fs.writeFileSync(path.join(pkg, 'dist/index.d.ts'), "export { release } from '#device';");
  save();
  const args = ['--project', game.path, '--version', '7.2.0'];
  const result = await query('@egret/engine/webgl2', 'SharedWebGL2Host.whenReady', ...args);
  assert.deepEqual(result.signatures, ['whenReady(): Promise<void>;']);
  assert.equal((await query('release', ...args)).signatures.length, 2);
  manifest.exports['.'].types = './dist/missing.d.ts';
  save();
  const mismatch = await query('release', '--project', game.path, '--version', '7.2.1');
  assert.equal(mismatch.exitCode, 3);
  assert.equal(mismatch.source, 'installed');
  assert.equal(mismatch.version, '7.2.0');
});

test('api uses the receiving type for generic parameters and mapped optional properties', async () => {
  const capture = await query('@egret/engine/input', 'PointerInput.capture', '--detail');
  assert.deepEqual(capture.signatures, ['capture(session: PointerSession, target: DisplayObject): boolean;']);
  assert.equal(capture.details.declarations[0].file, 'packages/runtime/dist/input/types.d.ts');
  const flag = await query('@egret/engine/webgl2', 'SharedWebGL2HostOptions.enableEffects');
  assert.deepEqual(flag.signatures, ['readonly enableEffects?: boolean;']);
});

function installedDeclarations(folder, lines) {
  const { pkg } = installedGame(folder);
  fs.writeFileSync(path.join(pkg, 'dist/index.d.ts'), lines.join('\n'));
  return (...words) => query(...words, '--project', folder);
}

test('installed queries resolve standard utility types without opening game libraries', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-types-'));
  const lookup = installedDeclarations(game.path, [
    'interface Flags { readonly enabled: boolean; other: number; }',
    'export interface Options extends Partial<Pick<Flags, "enabled">> {}',
    'export interface RequiredOptions extends Required<Options> {}',
    'export interface ReadOptions extends Readonly<Flags> {}',
    'interface Route<T> { capture(target: T): T; capture(target: T, index: number): T[]; }',
    'export interface Child extends Route<string> {}'
  ]);
  assert.deepEqual((await lookup('Options.enabled')).signatures, ['readonly enabled?: boolean;']);
  assert.equal((await lookup('Options.other')).exitCode, 1);
  assert.deepEqual((await lookup('RequiredOptions.enabled')).signatures, ['readonly enabled: boolean;']);
  assert.deepEqual((await lookup('ReadOptions.other')).signatures, ['readonly other: number;']);
  assert.deepEqual((await lookup('Child.capture')).signatures, [
    'capture(target: string): string;',
    'capture(target: string, index: number): string[];'
  ]);
});

test('installed type-only re-exports cannot become public constructors through another alias', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-alias-'));
  const lookup = installedDeclarations(game.path, ["export { Thing as Handle, Live } from './middle.js';"]);
  const dist = path.join(game.path, 'node_modules/@egret/engine/dist');
  fs.writeFileSync(
    path.join(dist, 'middle.d.ts'),
    "export type { Thing } from './thing.js';\nexport { Thing as Live } from './thing.js';"
  );
  fs.writeFileSync(path.join(dist, 'thing.d.ts'), 'export declare class Thing { constructor(); close(): void; }');
  const row = await lookup('Handle');
  assert.equal(row.typeOnly, true);
  assert.equal(row.publicConstructor, false);
  assert.equal((await lookup('Handle.constructor')).exitCode, 1);
  assert.equal((await lookup('Handle.close')).typeOnly, true);
  assert.equal((await lookup('Live')).publicConstructor, true);
});

test('installed queries refuse malformed declarations with a bounded diagnostic and no signature', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-syntax-'));
  const lookup = installedDeclarations(game.path, ["export { broken } from './bad.js';"]);
  const dist = path.join(game.path, 'node_modules/@egret/engine/dist');
  fs.writeFileSync(path.join(dist, 'bad.d.ts'), '// first line\nexport declare function broken(value: ): number;');
  const row = await lookup('broken');
  assert.equal(row.exitCode, 1);
  assert.equal(row.signatures, undefined);
  assert.equal(row.diagnostics[0].code, 'EGRET_API_INVALID_DECLARATION');
  assert.match(row.diagnostics[0].message, /bad\.d\.ts:2:\d+.*TS\d+/);
  assert.ok(!row.diagnostics[0].message.includes(game.path));
  assert.doesNotMatch(JSON.stringify(row), /value:/);
});

test('installed member lookup instantiates accessors, type predicates and method constraints', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-methods-'));
  const lookup = installedDeclarations(game.path, [
    'interface Base<T> {',
    '  get item(): T;',
    '  set item(next: T);',
    '  test(value: unknown): value is T;',
    '  take<X extends T = T>(value: X, ...rest: T[]): X;',
    '}',
    'export interface Child extends Base<string> {}'
  ]);
  assert.deepEqual((await lookup('Child.item')).signatures, ['get item(): string;', 'set item(next: string);']);
  assert.deepEqual((await lookup('Child.test')).signatures, ['test(value: unknown): value is string;']);
  assert.deepEqual((await lookup('Child.take')).signatures, [
    'take<X extends string = string>(value: X, ...rest: string[]): X;'
  ]);
});

test('installed export type star preserves the type boundary', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-star-'));
  const lookup = installedDeclarations(game.path, ["export type * from './thing.js';"]);
  const dist = path.join(game.path, 'node_modules/@egret/engine/dist');
  fs.writeFileSync(path.join(dist, 'thing.d.ts'), 'export declare class Thing { constructor(); }');
  assert.equal((await lookup('Thing')).typeOnly, true);
  assert.equal((await lookup('Thing.constructor')).exitCode, 1);
  fs.writeFileSync(path.join(dist, 'middle.d.ts'), "export type * from './thing.js';");
  fs.writeFileSync(path.join(dist, 'index.d.ts'), "export { Thing as Other } from './middle.js';");
  assert.equal((await lookup('Other')).typeOnly, true);
  assert.equal((await lookup('Other.constructor')).exitCode, 1);
});

test('installed library resolution never substitutes project packages or follows game references', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-shadow-'));
  const lookup = installedDeclarations(game.path, [
    '/// <reference path="../../../../lib.es5.d.ts" />',
    'export interface Options extends Partial<{ enabled: boolean }> {}',
    "export { secret } from '@egret/runtime';"
  ]);
  const trap = 'export declare const secret: "foreign data";';
  fs.writeFileSync(path.join(game.path, 'lib.es5.d.ts'), 'declare interface Object { foreign: ; }');
  for (const name of ['@typescript/lib-es5', '@egret/runtime']) {
    const dir = path.join(game.path, 'node_modules', name);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, types: 'index.d.ts' }));
    fs.writeFileSync(path.join(dir, 'index.d.ts'), trap);
  }
  const row = await lookup('secret');
  assert.equal(row.exitCode, 1);
  assert.equal(row.signatures, undefined);
  assert.doesNotMatch(JSON.stringify(row), /foreign data/);
  assert.deepEqual((await lookup('Options.enabled')).signatures, ['enabled?: boolean;']);
});

test('installed diagnostics do not quote manifest data or expose the game directory', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-diagnostic-'));
  const { pkg } = installedGame(game.path);
  fs.writeFileSync(path.join(pkg, 'package.json'), '{"secret":"sensitive-data",broken}');
  const malformed = await query('Engine', '--project', game.path);
  assert.equal(malformed.exitCode, 1);
  assert.match(malformed.diagnostics[0].message, /package\.json/);
  assert.doesNotMatch(malformed.diagnostics[0].message, /sensitive-data/);
  const missing = await query('Engine', '--project', path.join(game.path, 'missing'));
  assert.equal(missing.exitCode, 1);
  assert.ok(!missing.diagnostics[0].message.includes(game.path));
});

const accessorTypes = [
  'interface Base<T> {',
  '  get value(): T;',
  '  set value(next: T | number);',
  '}',
  'export interface Child extends Base<string> {}'
];

test('installed generic setters retain their distinct write type', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-setter-'));
  const lookup = installedDeclarations(game.path, accessorTypes);
  const row = await lookup('Child.value', '--detail');
  assert.deepEqual(row.signatures, ['get value(): string;', 'set value(next: string | number);']);
  assert.deepEqual(
    row.details.declarations.map(d => d.line),
    [2, 3]
  );
});

test('installed mapped accessors expose a single readonly optional property', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-mapped-'));
  const lookup = installedDeclarations(game.path, [...accessorTypes, 'export type R = Readonly<Partial<Child>>;']);
  const row = await lookup('R.value', '--detail');
  assert.deepEqual(row.signatures, ['readonly value?: string;']);
  assert.equal(row.details.declarations.length, 1);
  assert.equal(row.details.declarations[0].line, 2);
});

test('installed mixed star exports preserve a value path in either order', async () => {
  using game = fs.mkdtempDisposableSync(path.join(os.tmpdir(), 'egret-api-mixed-'));
  const stars = ["export * from './base.js';", "export type * from './base.js';"];
  const lookup = installedDeclarations(game.path, stars);
  const dist = path.join(game.path, 'node_modules/@egret/engine/dist');
  fs.writeFileSync(path.join(dist, 'base.d.ts'), 'export declare class Foo { constructor(x: number); }');
  for (const lines of [stars, stars.toReversed()]) {
    fs.writeFileSync(path.join(dist, 'index.d.ts'), lines.join('\n'));
    const row = await lookup('Foo');
    assert.equal(row.typeOnly, false);
    assert.equal(row.publicConstructor, true);
    assert.deepEqual((await lookup('Foo.constructor')).signatures, ['constructor(x: number);']);
  }
});
