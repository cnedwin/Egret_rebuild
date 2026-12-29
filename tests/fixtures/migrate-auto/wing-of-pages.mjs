// SPDX-License-Identifier: Apache-2.0
// Stands in for Egret Wing where two versions of a game are exported. The page of each is what its `page.json` holds,
// so that a browser of small stand-ins can play them.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { zipOf } from './zip.mjs';

const port = Number(process.argv.find(one => one.startsWith('--port=')).slice('--port='.length)),
  folders = new Map(),
  read = (folder, name) => fs.readFileSync(path.join(folder, name), 'utf8');

http
  .createServer(async (request, response) => {
    let body = '';
    for await (const part of request) body += part;
    const { folderPath, engine } = body ? JSON.parse(body) : {},
      [, , , id] = request.url.split('/');
    if (request.url.endsWith('/source.zip'))
      return response.end(zipOf({ 'index.html': read(folders.get(id), 'page.json') }));
    if (folderPath) folders.set(JSON.parse(read(folderPath, 'wing.project.json')).id, folderPath);
    return response.end(JSON.stringify({ state: 'ready', engine: { choice: engine } }));
  })
  .listen(port, '127.0.0.1');
