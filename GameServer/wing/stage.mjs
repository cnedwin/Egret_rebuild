// SPDX-License-Identifier: Apache-2.0
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startPreview } from '../../Wing/server/play-preview.mjs';
import { fingerprintFile, ownerRelativePath } from '../../tools/lib/file-identity.mjs';
import { parseInvitations } from './stage/invitations.mjs';

const project = realpathSync(fileURLToPath(new URL('./stage', import.meta.url)));
const publicDir = realpathSync(fileURLToPath(new URL('../../Wing/public', import.meta.url)));
const assets = new Map([
  ['stage.html', 'text/html; charset=utf-8'],
  // The stage page asks for this on every start, before it knows whether the game has shaders of its own.
  ['runtime/wing-shaders.mjs', 'text/javascript; charset=utf-8'],
  ['brand/svg/egret7-favicon.svg', 'image/svg+xml'],
  ['brand/svg/egret7-horizontal-zh-reverse.svg', 'image/svg+xml']
]);

function serveStaticFile(response, path) {
  const file = ownerRelativePath(publicDir, path);
  if (!assets.has(file)) return response.writeHead(404).end();
  fingerprintFile(publicDir, file);
  response.writeHead(200, { 'Content-Type': assets.get(file), 'Referrer-Policy': 'no-referrer' });
  response.end(readFileSync(path));
}

/** Give Wing only the launcher as a project. The editable rules and test receipts live on disk elsewhere. */
export async function createWingStage(onlineChecks = 0) {
  const registry = mkdtempSync(join(tmpdir(), 'egs-wing-'));
  let preview;
  let roster = () => ({});
  try {
    preview = await startPreview({
      hosts: ['127.0.0.1'], originFile: join(registry, 'stage.json'), publicDir,
      resolveProject: id => id === 'egs' ? project : null,
      serveStaticFile,
      sendJson(response, status, data) {
        response.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...data, onlineChecks, ...roster() }));
      }
    });
  } catch (error) {
    rmSync(registry, { recursive: true, force: true });
    throw error;
  }
  let closing;
  return {
    origin: preview.url,
    invite(links, { minPlayers, held = new Set() } = {}) {
      const hash = '#' + new URLSearchParams(links);
      const extra = Object.keys(parseInvitations(hash)).slice(2, -1);
      minPlayers ??= extra.length + 2;
      if (!Number.isInteger(minPlayers) || minPlayers < 2 || minPlayers > extra.length + 2) {
        throw new Error('Invalid minimum player count');
      }
      // Only validated seat IDs and the threshold belong in the public stage metadata.
      roster = () => ({ minPlayers, heldSeats: extra.filter(seat => held.has(seat)) });
      return preview.url + '/stage.html?project=egs' + hash;
    },
    dispose() {
      return closing ??= preview.close().finally(() => rmSync(registry, { recursive: true, force: true }));
    }
  };
}
