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
import { pipeline } from 'node:stream';
import { isFile } from '../classic-project.mjs';
import { serve } from '../compare.mjs';
import { plainNotes, screenNotes } from '../rewrite/review-report.mjs';
import { screenKey } from './jobs.mjs';
import { calledAs, pageOf, quotedPlace } from './say.mjs';

const HOST = '127.0.0.1',
  PAGE = {
    '/': ['page/index.html', 'text/html'],
    '/style.css': ['page/style.css', 'text/css'],
    '/app.mjs': ['page/app.mjs', 'text/javascript'],
    '/words.mjs': ['words.mjs', 'text/javascript'],
    '/play': ['page/play.html', 'text/html'],
    '/play.mjs': ['page/play.mjs', 'text/javascript']
  },
  TYPES = { png: 'image/png', jpg: 'image/jpeg', html: 'text/html', json: 'application/json', md: 'text/plain' },
  /** What of the folder of a run the page may show. */
  SHOWN = /^(?:reviews\/|live\/(?:old|new|seen-\d+)\.jpg$|study[^/]*\/pictures\/|report\.(?:html|md)$)/;

/** What goes on with a migration from anywhere, once nothing works on it any more. */
const againIn = ({ folder }) => `${calledAs()} auto --run ${quotedPlace(folder)}`;

/** What a comparison says of one screen of the album, each in both languages: `plain` for everybody, `notes` for programmers. */
function notesOf({ run, folder }, key) {
  const screen = run.screens?.[key],
    { report } = screen?.elsewhere ?? screen ?? {};
  if (!report) return { plain: [], notes: [] };
  const { screens, view } = JSON.parse(fs.readFileSync(path.join(folder, report, 'review.json'), 'utf8')),
    one = screens.list.find(other => screenKey(other) === key);
  return one ? { plain: plainNotes(one, view), notes: screenNotes(one) } : { plain: [], notes: [] };
}

/**
 * The folder of a game that can be played by hand: the original once it was studied, and the new one once every piece of
 * it is there.
 */
function gameIn({ run, folder }, name) {
  const root =
    name === 'old'
      ? (run.options?.old ?? (run.study && path.join(folder, run.study.place, 'original/web')))
      : name === 'new' && ['finished', 'needs you'].includes(run.status) && path.join(folder, 'pages');
  return root && isFile(path.join(root, 'index.html')) ? root : undefined;
}

/**
 * Serves the page of `first`. `act(what, body)` does what is asked for on it. With `look` nothing works on this
 * migration now, and the page says so. When another program has `port`, the page gets a free one and `moved` tells it.
 * With the `port` and the `key` of an earlier run, a page that is open since then goes on by itself. `follow(next)` has
 * every open page go on with another state of the same migration.
 */
export async function serveRun(
  first,
  { port = 0, key = crypto.randomBytes(18).toString('base64url'), act, look = false }
) {
  let state = first;
  const /** The pages that are open, each with what has it hear of `state`. */
    open = new Map(),
    /** The games that somebody opened, by folder. Each has an address of its own, so that its code cannot use this page. */
    games = new Map();
  let address;

  /** Where the game `name` can be played, for a page at `host`. It is as cut off as while both were compared. */
  async function playAt(name, host) {
    const root = gameIn(state, name);
    if (!root) return undefined;
    const { online, query } = state.run.options ?? {},
      asked = new URLSearchParams([query ?? []].flat().join('&'));
    asked.set('play-key', key);
    if (!games.has(root)) games.set(root, serve(root, name === 'old', { key, alone: !online }));
    // The browser keeps the keys of `localhost` and of its number apart.
    return `${(await games.get(root)).url.replace(HOST, host.split(':')[0])}?${asked}`;
  }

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
      const [file, type] = PAGE[url.pathname] ?? [],
        page = () => answer(response, 200, type, fs.readFileSync(pageOf(file)));
      if (url.pathname === '/' && url.searchParams.get('key') === key) {
        response.setHeader('set-cookie', `migrate-${server.address().port}=${key}; HttpOnly; SameSite=Strict; Path=/`);
        return page();
      }
      if (!cookie.split(/; */).includes(`migrate-${server.address().port}=${key}`))
        return answer(response, 403, 'text/plain', 'Open the address that the terminal shows.');
      if (file) return page();
      if (url.pathname === '/notes')
        return answer(
          response,
          200,
          'application/json',
          JSON.stringify(notesOf(state, url.searchParams.get('screen')))
        );
      if (url.pathname === '/live') {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' });
        // A page that sleeps reads nothing. What it misses is not kept for it: it gets all of it anew once it reads on.
        let missed = false,
          leave = () => {};
        const write = message => response.write(`data: ${JSON.stringify(message)}\n\n`),
          send = message => (response.writableNeedDrain ? (missed = true) : write(message)),
          sendAll = () =>
            send({ run: state.run, events: state.recent(), now: state.now(), look, again: againIn(state) }),
          join = () => {
            leave();
            leave = state.listen(send);
            sendAll();
          };
        response.on('drain', () => {
          if (!missed) return;
          missed = false;
          sendAll();
        });
        join();
        const alive = setInterval(() => response.writableNeedDrain || response.write(': \n\n'), 20_000);
        open.set(response, join);
        request.on('close', () => {
          clearInterval(alive);
          open.delete(response);
          leave();
        });
        return undefined;
      }
      if (url.pathname === '/play/about') {
        const { title = 'Egret Migrate', engine, study } = state.run,
          about = { title, engine, view: study?.view ?? [720, 1280] };
        return answer(
          response,
          200,
          'application/json',
          JSON.stringify({ ...about, games: ['old', 'new'].filter(name => gameIn(state, name)) })
        );
      }
      if (url.pathname.startsWith('/play/')) {
        const location = await playAt(url.pathname.slice(6), host);
        if (location) return response.writeHead(302, { location, 'referrer-policy': 'no-referrer' }).end();
        return answer(response, 404, 'text/plain', 'This game is not here any more. 这个游戏的网页版已经不在了。');
      }
      if (url.pathname.startsWith('/files/')) {
        const wanted = path.resolve(state.folder, decodeURIComponent(url.pathname.slice(7))),
          kind = TYPES[path.extname(wanted).slice(1)],
          within = path.relative(state.folder, wanted).split(path.sep).join('/');
        if (!wanted.startsWith(state.folder + path.sep) || !kind || !SHOWN.test(within) || !fs.existsSync(wanted))
          return answer(response, 404, 'text/plain', '');
        response.writeHead(200, {
          'content-type': kind === 'text/plain' ? `${kind}; charset=utf-8` : kind,
          // Pictures of a report never change. What is live does all the time.
          'cache-control':
            within.startsWith('live/') || !kind.startsWith('image/') ? 'no-store' : 'private, max-age=3600',
          'x-content-type-options': 'nosniff'
        });
        // A new comparison may clear the picture away at this moment, or the page may want it no more. Both end here.
        return void pipeline(fs.createReadStream(wanted), response, () => {});
      }
      if (url.pathname === '/do' && request.method === 'POST') {
        if (origin && new URL(origin).host !== host) return answer(response, 403, 'text/plain', '');
        request.setEncoding('utf8');
        let text = '';
        // Whoever is cut off while sending reads no answer.
        for await (const part of request) if (text.length <= 20_000) text += part;
        if (text.length > 20_000) return answer(response, 413, 'text/plain', '');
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
  const listen = wanted =>
    new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(wanted, HOST, () => {
        server.off('error', reject);
        resolve();
      });
    });
  let moved = false;
  try {
    await listen(port);
  } catch (error) {
    if (!port || !['EADDRINUSE', 'EACCES'].includes(error.code)) throw error;
    moved = true;
    await listen(0);
  }
  address = `${HOST}:${server.address().port}`;
  return {
    url: `http://${address}/?key=${key}`,
    ...{ port: server.address().port, key, moved },
    /** Whether somebody has the page open. */
    isWatched: () => open.size > 0,
    follow(next) {
      state = next;
      for (const join of open.values()) join();
    },
    close() {
      for (const one of open.keys()) one.end();
      for (const game of games.values()) game.then(one => one.close());
      server.close();
      // A browser keeps its connections for a while, and the process would wait for them.
      setTimeout(() => server.closeAllConnections(), 300);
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
