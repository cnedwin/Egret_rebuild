// SPDX-License-Identifier: Apache-2.0
// Stands in for Egret Wing as a migration uses it: it opens a project, has its engine at once and exports empty pages.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const port = Number(process.argv.find(one => one.startsWith('--port=')).slice('--port='.length)),
  emptyZip = Buffer.concat([Buffer.from([0x50, 0x4b, 0x05, 0x06]), Buffer.alloc(18)]);

fs.writeFileSync(path.join(process.env.EGRET_WING_HOME, 'pid'), String(process.pid));
http
  .createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    if (request.url.endsWith('/source.zip')) return response.end(emptyZip);
    const { folderPath, engine } = body ? JSON.parse(body) : {};
    if (folderPath) {
      fs.mkdirSync(path.join(folderPath, 'types'), { recursive: true });
      fs.writeFileSync(path.join(folderPath, 'types/egret.d.ts'), '');
    }
    return response.end(JSON.stringify({ state: 'ready', engine: { choice: engine } }));
  })
  .listen(port, '127.0.0.1');
