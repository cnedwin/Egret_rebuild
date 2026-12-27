// SPDX-License-Identifier: Apache-2.0
// Stands in for Egret Wing as a migration uses it: it opens a project, writes into its manifest, has its engine at once
// and exports a page with one module.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { zipOf } from './zip.mjs';

const port = Number(process.argv.find(one => one.startsWith('--port=')).slice('--port='.length)),
  pages = zipOf({
    'index.html': '<script>window.__WING_STANDALONE_EGRET__ = true;</script><script type="module" src="./wing-web.mjs"></script>',
    'wing-web.mjs': 'export {};',
    'src/main.ts': '',
    'wing.project.json': '{}'
  });

fs.writeFileSync(path.join(process.env.EGRET_WING_HOME, 'pid'), String(process.pid));
http
  .createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    if (request.url.endsWith('/source.zip')) return response.end(pages);
    const { folderPath, engine } = body ? JSON.parse(body) : {};
    if (folderPath) {
      fs.mkdirSync(path.join(folderPath, 'types'), { recursive: true });
      fs.writeFileSync(path.join(folderPath, 'types/egret.d.ts'), '');
      const manifest = path.join(folderPath, 'wing.project.json');
      fs.writeFileSync(manifest, JSON.stringify({ ...JSON.parse(fs.readFileSync(manifest, 'utf8')), updatedAt: 'now' }));
    }
    return response.end(JSON.stringify({ state: 'ready', engine: { choice: engine } }));
  })
  .listen(port, '127.0.0.1');
