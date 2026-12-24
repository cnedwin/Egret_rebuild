// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import { readBodyJson, sendJson, serveStaticFile } from './http.mjs';

/** A report's own styles and the pictures beside it, and nothing else: no script, no frame and no other address. */
const REPORT_POLICY =
  "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; sandbox allow-same-origin allow-popups";

/**
 * The imports of Egret 5 games (`egret5-import.mjs`) as the workbench reaches them, below `/api/egret5/`:
 * `POST check` looks at a folder, `POST imports` begins an import, `GET imports` lists them, and an import has
 * `POST stop`, `resume`, `rewrite`, `review` and `remove`, and its pictures and reports under `files/`.
 */
export async function handleEgret5(req, res, pathname, imports) {
  const [, , , what, id, action, ...rest] = pathname.split('/');
  if (req.method === 'POST' && what === 'check' && !id) {
    const { source, classicEngine } = await readBodyJson(req);
    return sendJson(res, 200, await imports.check({ source, classicEngine }));
  }
  if (what !== 'imports') return sendJson(res, 404, { error: '没有这个接口' });
  if (!id) {
    if (req.method === 'GET') return sendJson(res, 200, { imports: imports.list(), agent: imports.agent() });
    if (req.method === 'POST') return sendJson(res, 202, { import: await imports.start(await readBodyJson(req)) });
  }
  if (id && req.method === 'GET') {
    if (!action) return sendJson(res, 200, { import: imports.get(id) });
    if (action === 'files') {
      const file = imports.file(id, rest.join('/'));
      if (!file || !file.endsWith('.html')) return serveStaticFile(res, file ?? '');
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store',
        'Content-Security-Policy': REPORT_POLICY
      });
      // The page has both languages, and a script that chooses one. Without scripts it is told which.
      return res.end(fs.readFileSync(file, 'utf8').replace('<html lang="en">', '<html lang="zh">'));
    }
  }
  if (id && req.method === 'POST' && !rest.length) {
    const body = await readBodyJson(req);
    if (action === 'stop') return sendJson(res, 200, { import: imports.stop(id) });
    if (action === 'resume') return sendJson(res, 202, { import: await imports.resume(id, body) });
    if (action === 'rewrite') return sendJson(res, 202, { import: await imports.rewrite(id, body) });
    if (action === 'review')
      return sendJson(res, 202, { import: await imports.rewrite(id, { ...body, review: true }) });
    if (action === 'remove') {
      imports.remove(id);
      return sendJson(res, 200, { imports: imports.list() });
    }
  }
  return sendJson(res, 404, { error: '没有这个接口' });
}
