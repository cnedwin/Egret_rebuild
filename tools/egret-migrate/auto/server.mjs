// SPDX-License-Identifier: Apache-2.0
/**
 * The page that shows a migration while it runs, on this computer alone. Whoever opens it needs the key in its address,
 * which only the terminal names, and other sites cannot reach it through the browser.
 */
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const beside = path.dirname(fileURLToPath(import.meta.url)),
  HOST = '127.0.0.1',
  /** The files of the page: next to this module, or in `auto` beside the single file that the tool is packed as. */
  own = name =>
    [path.join(beside, name), path.join(beside, 'auto', name)].find(file => fs.existsSync(file)) ??
    path.join(beside, name),
  TYPES = { png: 'image/png', jpg: 'image/jpeg', html: 'text/html', json: 'application/json', md: 'text/plain' },
  /** What of the folder of a run the page may show. */
  SHOWN = /^(?:reviews\/|study[^/]*\/(?:pictures|README)|report\.md$)/;

/** Serves the page of `state`. `act(what, body)` does what is asked for on it. */
export async function serveRun(state, { port = 0, act }) {
  const key = crypto.randomBytes(18).toString('base64url'),
    open = new Set();
  let address;

  const answer = (response, status, type, body) =>
    response
      .writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer'
      })
      .end(body);

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${HOST}`),
        { host, cookie = '', origin } = request.headers;
      // A page of another site can lead a name of its own to this computer. It cannot give the right one here.
      if (![address, address.replace(HOST, 'localhost')].includes(host)) return answer(response, 403, 'text/plain', '');
      if (url.pathname === '/' && url.searchParams.get('key') === key) {
        response.setHeader('set-cookie', `migrate-${server.address().port}=${key}; HttpOnly; SameSite=Strict; Path=/`);
        return answer(response, 200, 'text/html', fs.readFileSync(own('page.html')));
      }
      if (!cookie.split(/; */).includes(`migrate-${server.address().port}=${key}`))
        return answer(response, 403, 'text/plain', 'Open the address that the terminal shows.');
      if (url.pathname === '/') return answer(response, 200, 'text/html', fs.readFileSync(own('page.html')));
      if (url.pathname === '/words.mjs') return answer(response, 200, 'text/javascript', fs.readFileSync(own('words.mjs')));
      if (url.pathname === '/live') {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        const send = message => response.write(`data: ${JSON.stringify(message)}\n\n`);
        send({ run: state.run, events: state.recent(), now: state.now() });
        const leave = state.listen(send),
          alive = setInterval(() => response.write(': \n\n'), 20_000);
        open.add(response);
        request.on('close', () => {
          clearInterval(alive);
          open.delete(response);
          leave();
        });
        return undefined;
      }
      if (url.pathname.startsWith('/files/')) {
        const name = decodeURIComponent(url.pathname.slice(7)),
          file = path.resolve(state.folder, name),
          type = TYPES[path.extname(file).slice(1)];
        if (!file.startsWith(state.folder + path.sep) || !type || !SHOWN.test(path.relative(state.folder, file).split(path.sep).join('/')) || !fs.existsSync(file))
          return answer(response, 404, 'text/plain', '');
        response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
        return void fs.createReadStream(file).pipe(response);
      }
      if (url.pathname === '/do' && request.method === 'POST') {
        if (origin && new URL(origin).host !== host) return answer(response, 403, 'text/plain', '');
        let text = '';
        for await (const part of request) if ((text += part).length > 20_000) return answer(response, 413, 'text/plain', '');
        const { act: what, ...body } = JSON.parse(text);
        await act(what, body);
        return answer(response, 200, 'application/json', '{}');
      }
      return answer(response, 404, 'text/plain', '');
    } catch (error) {
      if (!response.headersSent) answer(response, 400, 'text/plain', error.message);
      return undefined;
    }
  });
  await new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, HOST, resolve);
  });
  address = `${HOST}:${server.address().port}`;
  return {
    url: `http://${address}/?key=${key}`,
    close() {
      for (const one of open) one.end();
      server.close();
    }
  };
}

/** Opens an address in the user's browser. It does not matter when there is none. */
export function showPage(url) {
  const [file, ...args] =
    process.platform === 'win32'
      ? ['rundll32', 'url.dll,FileProtocolHandler', url]
      : [process.platform === 'darwin' ? 'open' : 'xdg-open', url];
  spawn(file, args, { stdio: 'ignore', detached: true, windowsHide: true })
    .on('error', () => {})
    .unref();
}
