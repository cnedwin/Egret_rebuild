// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.ts': 'application/javascript; charset=utf-8',
  '.atlas': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.fnt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.glb': 'model/gltf-binary',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

/**
 * The extension a file put in a slot is saved under: by its type, or by its own name when the type tells nothing, as
 * a browser gives no type for a kind of file the system does not know. MP3, WAV, OGG and M4A sounds are kept as what
 * they are; an M4A sound, of type `audio/mp4` or `audio/x-m4a`, had been saved as a PNG picture and never played.
 */
export function uploadExtension(type, fileName = '') {
  const mime = String(type || '').toLowerCase();
  const own = /\.([a-z0-9]+)$/.exec(String(fileName || '').toLowerCase())?.[1] ?? '';
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3';
  if (mime.includes('wav')) return 'wav';
  if (mime.includes('ogg')) return 'ogg';
  if (mime.includes('m4a') || mime === 'audio/mp4') return 'm4a';
  if (mime.includes('gltf') || own === 'glb') return 'glb';
  if (mime.includes('svg')) return 'svg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('jpeg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (['mp3', 'wav', 'ogg', 'm4a', 'svg', 'webp', 'png'].includes(own)) return own;
  if (own === 'jpg' || own === 'jpeg') return 'jpg';
  return 'png';
}

export function getLanHosts() {
  const hosts = [];
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    for (const item of list || []) {
      if (
        item.family === 'IPv4' &&
        !item.internal &&
        /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|169\.254\.)/.test(item.address)
      )
        hosts.push(item.address);
    }
  }
  return hosts;
}

/**
 * The most a request with pictures of the creator's may hold: a few photographs as a phone takes them. They are sent as
 * text, a third longer than they are.
 */
export const PICTURES_LIMIT = 60 * 1024 * 1024;

/**
 * A request that holds more than its route takes, with the status and the code the workbench is answered with. `file` is
 * a request that carries one: the creator is told how large the file may be.
 */
export class BodyTooLarge extends Error {
  constructor(limitBytes, { file = false } = {}) {
    const most = bytes => Math.max(1, Math.floor(bytes / (1024 * 1024)));
    const files = most((limitBytes * 3) / 4);
    super(
      file
        ? `文件太大，没有传上去：一次最多 ${files} MB。`
        : limitBytes === PICTURES_LIMIT
          ? `图片一次最多能发 ${files} MB，这次超过了，没有发出去。请少加几张，或换小一点的再试。`
          : `内容太大，没有保存：一次最多 ${most(limitBytes)} MB。`
    );
    this.name = 'BodyTooLarge';
    this.status = 413;
    this.code = 'BODY_TOO_LARGE';
  }
}

export function readBodyJson(req, limitBytes = 25 * 1024 * 1024, { file = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limitBytes) {
        // The rest is read and dropped: a connection cut here never tells the creator what was wrong.
        chunks.length = 0;
        reject(new BodyTooLarge(limitBytes, { file }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (e) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

// A closed dialog should release the image worker or model request immediately.
export async function retroPreview(res, run) {
  if (res.destroyed) return;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  res.once('close', cancel);
  try {
    const result = await run(controller.signal);
    if (!controller.signal.aborted) sendJson(res, 200, result);
  } catch (error) {
    if (!controller.signal.aborted) throw error;
  } finally {
    res.off('close', cancel);
  }
}

export function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

// Navigation can unpipe a paused source before EOF. Close it even if no more bytes are requested.
function streamFile(res, filePath, options) {
  if (res.destroyed) return;
  const source = fs.createReadStream(filePath, options);
  const release = () => source.destroy();
  res.once('close', release);
  source.once('close', () => res.off('close', release));
  source.once('error', () => res.destroy());
  source.pipe(res);
}

export function serveStaticFile(res, filePath, cacheControl = 'no-store') {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
    'Cache-Control': cacheControl
  });
  if (res.req.method === 'HEAD') {
    res.end();
    return;
  }
  streamFile(res, filePath);
}

/**
 * Immutable build films can be cached for a day. Mutable live media must opt out of caching,
 * including when the player probes a two-byte range before decoding.
 */
export function serveRangedFile(req, res, filePath, cacheControl = 'private, max-age=86400') {
  let size;
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile()) throw new Error('not a file');
    size = stat.size;
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const headers = {
    'Content-Type': MIME_MAP[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': cacheControl,
    'Accept-Ranges': 'bytes'
  };
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  let start = 0;
  let end = size - 1;
  if (range && (range[1] || range[2])) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start > end || start >= size) {
      res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
      return;
    }
    res.writeHead(206, {
      ...headers,
      'Content-Range': `bytes ${start}-${end}/${size}`,
      'Content-Length': end - start + 1
    });
  } else {
    res.writeHead(200, { ...headers, 'Content-Length': size });
  }
  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return;
  }
  streamFile(res, filePath, { start, end });
}
