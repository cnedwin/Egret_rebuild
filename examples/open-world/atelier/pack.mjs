// SPDX-License-Identifier: Apache-2.0
// node examples/open-world/atelier/pack.mjs <esbuild directory> <new player.html>
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { workspaceModules } from '../../../tools/pack-single-file.mjs';

const dir = path.dirname(fileURLToPath(import.meta.url)),
  root = path.resolve(dir, '../../..');
const [esbuild, out] = process.argv.slice(2);
if (!esbuild || !out || !out.endsWith('.html')) throw Error('Expected esbuild and an output HTML path');
const { build } = createRequire(import.meta.url)(path.resolve(esbuild));
const mods = workspaceModules(root);
async function bundle(entry, define = {}) {
  const result = await build({
    absWorkingDir: dir,
    entryPoints: [entry],
    format: 'iife',
    minify: true,
    platform: 'browser',
    target: 'es2022',
    bundle: true,
    write: false,
    define,
    plugins: [
      {
        name: 'Egret',
        setup(b) {
          b.onResolve({ filter: /^(@egret\/|#)/ }, args => {
            const p = mods.get(args.path);
            if (!p) throw Error(args.path);
            return { path: p };
          });
        }
      }
    ]
  });
  return result.outputFiles[0].text;
}
const worker = await bundle('worker.mjs');
const app = await bundle('app.mjs', { ATELIER_WORKER: JSON.stringify(worker) });
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const notice = ['LICENSE', 'NOTICE', 'third-party/robust-predicates-3.0.3.LICENSE'].map(read).join('\n');
const html = fs
  .readFileSync(path.join(dir, 'index.html'), 'utf8')
  .replace('/*APP*/', () =>
    [app, '/*', notice.replaceAll('*/', '* /'), '*/'].join('\n').replace(/<\/script/gi, '<\\/script')
  );
fs.writeFileSync(out, html, { flag: 'wx' });
console.log(Buffer.byteLength(html), 'bytes');
