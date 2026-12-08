// SPDX-License-Identifier: Apache-2.0
/**
 * Stand-in engine releases for Wing's tests, and an npm registry and a GitHub that serve them on this computer.
 *
 * A stand-in release has the five packages of a real one, packed as npm packs them (`package/…` in a gzipped tar).
 * Its `@egret/engine` gives every entry Wing packs, each re-exporting one module: with `engine: 'wing'` that module is
 * the engine Wing ships (`vendor/egret3d/egret3d.mjs`), so a game plays on the release as on the real engine; with
 * `engine: 'tiny'` it is a few stand-in functions under the names Wing's runtime reads, which packs in a moment. The
 * main entry also gives `standInMark`, which names the release, through the package's own `#egret-stand-in` import,
 * `@egret/runtime` and the third-party `robust-predicates`, as the real engine reaches them.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { SINGLE_FILE_ENTRIES_3D, STUDIO_ENTRIES, WING_ENGINE_EXPORTS } from '../../server/engine-packer.mjs';

const wingDir = path.resolve(import.meta.dirname, '..', '..');
export const ENGINE_PACKAGE_NAMES = [
  '@egret/contracts',
  '@egret/runtime',
  '@egret/engine',
  '@egret/project',
  '@egret/spine'
];

/** A gzipped tar of `files` (`[path, bytes]`) under `package/`, as `npm pack` writes one. */
export function tarGz(files) {
  const blocks = [];
  for (const [relative, data] of files) {
    const bytes = Buffer.isBuffer(data) ? data : Buffer.from(data);
    let name = 'package/' + relative;
    let prefix = '';
    if (Buffer.byteLength(name) > 100) {
      const cut = name.lastIndexOf('/', 154);
      prefix = name.slice(0, cut);
      name = name.slice(cut + 1);
    }
    const header = Buffer.alloc(512);
    header.write(name, 0, 100);
    header.write('0000644\0', 100);
    header.write('0000000\0', 108);
    header.write('0000000\0', 116);
    header.write(bytes.length.toString(8).padStart(11, '0') + '\0', 124);
    header.write('00000000000\0', 136);
    header.write('        ', 148);
    header.write('0', 156);
    header.write('ustar\0', 257);
    header.write('00', 263);
    header.write(prefix, 345, 155);
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148);
    blocks.push(header, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512));
  }
  blocks.push(Buffer.alloc(1024));
  return zlib.gzipSync(Buffer.concat(blocks));
}

let wingNames;
/** The names of the engine Wing ships, from its 3D file. */
async function wingEngineNames() {
  wingNames ??= Object.keys(await import(pathToFileURL(path.join(wingDir, 'vendor', 'egret3d', 'egret3d.mjs')).href));
  return wingNames;
}

const slug = entry => (entry === '@egret/engine' ? 'index' : entry.slice('@egret/engine/'.length).replaceAll('/', '-'));
const manifest = value => JSON.stringify(value, null, 2) + '\n';
const LICENSE = 'Apache License 2.0 (stand-in for a test)\n';
const NOTICE = 'Egret Engine stand-in release for Wing tests\n';

/**
 * The five packages of a stand-in release `version`, each as its archive. `drop` leaves entries out of the engine;
 * `dependencies` adds third-party packages the engine imports (`{ name: version }`), each giving `standIn`.
 */
export async function standInRelease(version, { engine = 'tiny', drop = [], dependencies = {} } = {}) {
  const names = engine === 'wing' ? await wingEngineNames() : [...WING_ENGINE_EXPORTS.egret3d];
  const engineSource =
    engine === 'wing'
      ? fs.readFileSync(path.join(wingDir, 'vendor', 'egret3d', 'egret3d.mjs'))
      : names
          .map(name =>
            /^[A-Z]/.test(name)
              ? `export class ${name} {}\n`
              : `export function ${name}() { return ${JSON.stringify(name + ' ' + version)}; }\n`
          )
          .join('');
  const declarations = names.map(name => `export declare const ${name}: any;\nexport type ${name} = any;\n`).join('');
  const entries = [...SINGLE_FILE_ENTRIES_3D, ...STUDIO_ENTRIES].filter(entry => !drop.includes(entry));
  const thirdParty = { 'robust-predicates': '3.0.3', ...dependencies };
  const extraImports = Object.keys(dependencies)
    .map(
      (name, index) =>
        `import { standIn as extra${index} } from '${name}';\nexport const standInExtra${index} = extra${index};\n`
    )
    .join('');
  const common = { version, type: 'module', license: 'Apache-2.0' };
  const packages = new Map();
  packages.set(
    '@egret/contracts',
    tarGz([
      [
        'package.json',
        manifest({
          name: '@egret/contracts',
          ...common,
          exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }
        })
      ],
      ['dist/index.js', `export const contractsVersion = ${JSON.stringify(version)};\n`],
      ['dist/index.d.ts', 'export declare const contractsVersion: string;\n'],
      ['LICENSE', LICENSE],
      ['NOTICE', NOTICE]
    ])
  );
  packages.set(
    '@egret/runtime',
    tarGz([
      [
        'package.json',
        manifest({
          name: '@egret/runtime',
          ...common,
          dependencies: { '@egret/contracts': version },
          exports: { '.': { types: './dist/index.d.ts', import: './dist/index.js' } }
        })
      ],
      [
        'dist/index.js',
        "import { contractsVersion } from '@egret/contracts';\nexport const runtimeMark = 'stand-in ' + contractsVersion;\n"
      ],
      ['dist/index.d.ts', 'export declare const runtimeMark: string;\n'],
      ['LICENSE', LICENSE],
      ['NOTICE', NOTICE]
    ])
  );
  const engineFiles = [
    [
      'package.json',
      manifest({
        name: '@egret/engine',
        ...common,
        dependencies: { '@egret/runtime': version, '@egret/contracts': version, ...thirdParty },
        exports: Object.fromEntries(
          entries.map(entry => [
            entry === '@egret/engine' ? '.' : './' + entry.slice('@egret/engine/'.length),
            { types: `./dist/entries/${slug(entry)}.d.ts`, import: `./dist/entries/${slug(entry)}.js` }
          ])
        ),
        imports: { '#egret-stand-in': { types: './dist/stand-in.d.ts', import: './dist/stand-in.js' } }
      })
    ],
    ['dist/engine.js', engineSource],
    ['dist/engine.d.ts', declarations],
    [
      'dist/stand-in.js',
      "import { runtimeMark } from '@egret/runtime';\nimport { orient2d } from 'robust-predicates';\n" +
        'export const standInMark = runtimeMark;\nexport const standInOrient = orient2d;\n' +
        extraImports
    ],
    [
      'dist/stand-in.d.ts',
      'export declare const standInMark: string;\nexport declare const standInOrient: any;\n' +
        Object.keys(dependencies)
          .map((_, index) => `export declare const standInExtra${index}: any;\n`)
          .join('')
    ],
    ['LICENSE', LICENSE],
    ['NOTICE', NOTICE]
  ];
  for (const entry of entries) {
    const own =
      entry === '@egret/engine'
        ? `export { standInMark, standInOrient${Object.keys(dependencies)
            .map((_, index) => `, standInExtra${index}`)
            .join('')} } from '#egret-stand-in';\n`
        : '';
    engineFiles.push([`dist/entries/${slug(entry)}.js`, "export * from '../engine.js';\n" + own]);
    engineFiles.push([`dist/entries/${slug(entry)}.d.ts`, "export * from '../engine.js';\n" + own]);
  }
  packages.set('@egret/engine', tarGz(engineFiles));
  for (const name of ['@egret/project', '@egret/spine'])
    packages.set(
      name,
      tarGz([
        ['package.json', manifest({ name, ...common, dependencies: { '@egret/contracts': version } })],
        ['dist/index.js', 'export {};\n'],
        ['LICENSE', LICENSE],
        ['NOTICE', NOTICE]
      ])
    );
  return packages;
}

/** A third-party package for the registry: `standIn` names it. */
export function standInDependency(name, version) {
  return tarGz([
    ['package.json', manifest({ name, version, type: 'module', license: 'MIT', exports: './index.js' })],
    ['index.js', `export const standIn = ${JSON.stringify(name + ' ' + version)};\n`],
    ['LICENSE', 'MIT (stand-in for a test)\n']
  ]);
}

const sha512 = bytes => 'sha512-' + crypto.createHash('sha512').update(bytes).digest('base64');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const assetName = (name, version) => 'npm-' + name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz';

/**
 * An npm registry at `<url>/npm/` and the GitHub releases API at `<url>/github/releases` for `releases`: each
 * `{ version, packages }`, where a release without packages is only listed. `dependencies` are third-party packages
 * on npm (`{ name: { version: archive } }`). `state` changes what they do while they run: `npm` or `github` set to
 * `'down'` answers 503; `tamper` (a set of `name@version`) serves other bytes than the record names; `digest: false`
 * leaves GitHub's digests out, and `releaseJson: false` the release's own `release.json` with them. `requests` lists
 * every path asked for. `tarballGate` holds npm tarball replies until a test releases them.
 */
export async function startEngineSources({ releases, dependencies = {} }) {
  const state = { npm: 'up', github: 'up', tamper: new Set(), digest: true, releaseJson: true, tarballGate: null };
  const requests = [];
  const byVersion = new Map(releases.map(release => [release.version, release]));
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    requests.push(url.pathname);
    const base = `http://127.0.0.1:${server.address().port}`;
    const json = value => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(value));
    };
    const bytes = value => {
      res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Length': value.length });
      res.end(value);
    };
    const archiveOf = (name, version) => {
      const original = byVersion.get(version)?.packages?.get(name) ?? dependencies[name]?.[version];
      if (!original) return null;
      return state.tamper.has(name + '@' + version) ? Buffer.concat([original, Buffer.from('tampered')]) : original;
    };
    const originalOf = (name, version) => byVersion.get(version)?.packages?.get(name) ?? dependencies[name]?.[version];
    if (url.pathname.startsWith('/npm/')) {
      if (state.npm === 'down') return res.writeHead(503).end();
      const rest = decodeURIComponent(url.pathname.slice('/npm/'.length));
      const tarball = /^-\/(.+)@(\d+\.\d+\.\d+)\.tgz$/.exec(rest);
      if (tarball) {
        const sendArchive = () => {
          const archive = archiveOf(tarball[1], tarball[2]);
          return archive ? bytes(archive) : res.writeHead(404).end();
        };
        if (state.tarballGate) return void state.tarballGate.then(sendArchive);
        return sendArchive();
      }
      const name = rest;
      const versions = {};
      const known = ENGINE_PACKAGE_NAMES.includes(name)
        ? releases.map(release => release.version)
        : Object.keys(dependencies[name] ?? {});
      if (!known.length) return res.writeHead(404).end();
      if (name === '@egret/engine') known.push('0.0.0-stage', '7.0.1-rc.3');
      for (const version of known) {
        const original = originalOf(name, version);
        versions[version] = {
          name,
          version,
          dist: {
            tarball: `${base}/npm/-/${encodeURIComponent(name)}@${version}.tgz`,
            integrity: original ? sha512(original) : sha512(Buffer.from('listed only ' + version))
          }
        };
      }
      return json({ name, 'dist-tags': { latest: releases[0]?.version }, versions });
    }
    if (url.pathname === '/github/releases') {
      if (state.github === 'down') return res.writeHead(503).end();
      const list = releases.map(release => {
        const assets = ENGINE_PACKAGE_NAMES.map(name => {
          const original = release.packages?.get(name);
          return {
            name: assetName(name, release.version),
            browser_download_url: `${base}/github/download/v${release.version}/${assetName(name, release.version)}`,
            ...(state.digest && original ? { digest: 'sha256:' + sha256(original) } : {})
          };
        });
        if (state.releaseJson)
          assets.push({
            name: 'release.json',
            browser_download_url: `${base}/github/download/v${release.version}/release.json`
          });
        return {
          tag_name: 'v' + release.version,
          name: 'Egret Engine 7.0 · v' + release.version,
          draft: false,
          prerelease: false,
          assets
        };
      });
      list.push(
        { tag_name: 'rsdk-v1.0.3', name: 'Egret Runtime SDK 1.0.3', draft: false, prerelease: false, assets: [] },
        {
          tag_name: 'v9.9.9',
          name: 'a draft',
          draft: true,
          prerelease: false,
          assets: [{ name: assetName('@egret/engine', '9.9.9') }]
        }
      );
      return json(list);
    }
    const download = /^\/github\/download\/v(\d+\.\d+\.\d+)\/(.+)$/.exec(url.pathname);
    if (download) {
      if (state.github === 'down') return res.writeHead(503).end();
      const [, version, file] = download;
      const release = byVersion.get(version);
      if (file === 'release.json' && release?.packages)
        return json({
          schemaVersion: 1,
          version,
          registry: ENGINE_PACKAGE_NAMES.map(name => ({
            name,
            file: assetName(name, version),
            sha256: sha256(release.packages.get(name))
          }))
        });
      const name = ENGINE_PACKAGE_NAMES.find(item => assetName(item, version) === file);
      const archive = name && archiveOf(name, version);
      return archive ? bytes(archive) : res.writeHead(404).end();
    }
    res.writeHead(404).end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return {
    url,
    sources: { npm: url + '/npm/', github: url + '/github/releases' },
    state,
    requests,
    close: () => new Promise(resolve => server.close(resolve))
  };
}
