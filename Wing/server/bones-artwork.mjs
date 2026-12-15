// SPDX-License-Identifier: Apache-2.0
// A browser folder is a virtual, read-only map. Neither uploaded names nor job references become filesystem paths.
import fs from 'node:fs';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { publishCharacter } from './motionforge-character.mjs';

const MAX_BYTES = 14 * 1024 * 1024,
  MAX_FILES = 96;

export function artworkPath(name) {
  if (
    typeof name !== 'string' ||
    name.length > 240 ||
    !/[.](?:json|png)$/i.test(name) ||
    name
      .split('/')
      .some(
        part =>
          !part ||
          part.startsWith('.') ||
          /[. ]$/.test(part) ||
          /[\\:*?"<>|%\u0000-\u001f\u007f]/.test(part) ||
          /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
      )
  )
    throw new Error('分层目录仅支持相对路径下的 JSON 和 PNG 文件。');
  return name;
}

function decodeFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > MAX_FILES)
    throw new Error('分层目录需要 1 到 96 个文件。');
  const input = new Map(),
    seen = new Set();
  let remaining = MAX_BYTES;
  for (const file of files) {
    const name = artworkPath(file?.path);
    const key = name.normalize('NFC').toLowerCase();
    if (seen.has(key)) throw new Error('分层目录含重复文件。');
    seen.add(key);
    const data = file.data;
    if (
      Object.keys(file).some(k => k !== 'path' && k !== 'data') ||
      typeof data !== 'string' ||
      !data.length ||
      data.length % 4
    )
      throw new Error('分层文件数据无效。');
    if (data.length > 4 * Math.ceil(remaining / 3)) throw new Error('分层目录总大小不能超过 14 MiB。');
    const bytes = Buffer.from(data, 'base64');
    if (bytes.toString('base64') !== data) throw new Error('分层文件编码无效。');
    remaining -= bytes.length;
    if (remaining < 0) throw new Error('分层目录总大小不能超过 14 MiB。');
    input.set(name, bytes);
  }
  return input;
}

/** Untrusted cut plans run with a bounded lifetime, away from the server event loop. Only publish a completed bundle. */
export async function generateArtworkCharacter({ projectId, projectDir, slotId, actions }, files) {
  const input = decodeFiles(files);
  const worker = new Worker(new URL('./bones-artwork-worker.mjs', import.meta.url), {
    workerData: { input, options: { projectId, slotId, actions } },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 192 }
  });
  let timer;
  try {
    const bundle = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('切图或绑骨用时过长，请减少图层或动作数量。')), 30000);
      worker.once('message', msg => (msg.error ? reject(new Error(msg.error)) : resolve(msg.bundle)));
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('分层文件处理提前结束。')));
    });
    return publishCharacter(projectDir, bundle);
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}

/** Trusted local automation only. Network requests must supply bytes to generateArtworkCharacter instead. */
export async function generateLocalArtwork(options) {
  const files = [];
  let budget = MAX_BYTES;
  function visit(dir, prefix) {
    if (!fs.lstatSync(dir).isDirectory() || prefix.length > 240) throw new Error('请选择本地分层目录。');
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) throw new Error('分层目录不能包含符号链接。');
      const file = path.join(dir, entry.name);
      const name = prefix + entry.name;
      if (entry.isDirectory()) visit(file, name + '/');
      else if (entry.isFile() && /\.(?:json|png)$/i.test(name)) {
        budget -= fs.statSync(file).size;
        if (budget < 0 || files.length >= MAX_FILES) throw new Error('分层目录最多 96 个文件、14 MiB。');
        files.push({ path: artworkPath(name), data: fs.readFileSync(file).toString('base64') });
      }
    }
  }
  visit(options.artworkDir, '');
  return generateArtworkCharacter(options, files);
}
