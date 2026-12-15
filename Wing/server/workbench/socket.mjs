// SPDX-License-Identifier: Apache-2.0
import { WebSocketServer } from 'ws';
import { sendBounded } from './slot-stream.mjs';
import { validSegment } from '../project-modules.mjs';

// The workbench is private to loopback clients. The LAN preview has its own read-only socket.
export function connectWorkbench({
  server,
  lifecycle,
  acceptsWorkbench,
  slotSnapshot,
  broadcast,
  checkProject,
  marker
}) {
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    verifyClient: ({ req }, done) => done(!lifecycle.draining && acceptsWorkbench(req), 403)
  });
  wss.on('connection', (client) => {
    client.on('error', () => {});
    client.on('message', (rawBuf) => {
      try {
        const msg = JSON.parse(rawBuf.toString('utf8'));
        if (msg.event === 'shutdown-check') return lifecycle.reply(client, msg);
        if (lifecycle.draining) return;
        if (msg.event === 'slot-subscribe' && validSegment(msg.projectId)) {
          const snapshot = slotSnapshot(msg.projectId);
          if (snapshot) {
            client.slotsFor = msg.projectId;
            sendBounded(client, JSON.stringify({ event: 'slot-snapshot', ...snapshot }));
          }
          return;
        }
        if (msg.event === 'tuning-live' && msg.projectId && msg.patch) {
          if (msg.projectKey !== undefined) checkProject(msg.projectId, msg.projectKey);
          broadcast('tuning-live', { projectId: msg.projectId, patch: msg.patch }, client);
        } else if (msg.event === 'active-project-sync' && msg.projectId) {
          broadcast('active-project-sync', { projectId: msg.projectId }, client);
        }
      } catch {}
    });
  });

  const watermark = setInterval(() => {
    const messages = new Map();
    for (const client of wss.clients) {
      const id = client.slotsFor;
      if (!id) continue;
      try {
        if (!messages.has(id)) {
          const point = marker(id);
          if (!point) continue;
          const { epoch, seq } = point;
          messages.set(id, JSON.stringify({ event: 'slot-watermark', projectId: id, epoch, seq }));
        }
        sendBounded(client, messages.get(id), true);
      } catch {
        /* The next heartbeat retries a busy workspace. */
      }
    }
  }, 4000);
  watermark.unref();

  wss.once('close', () => clearInterval(watermark));
  return wss;
}
