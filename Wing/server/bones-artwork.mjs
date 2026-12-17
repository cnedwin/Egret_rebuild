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
async function processArtwork(input, options, preview, signal) {
  signal?.throwIfAborted();
  const worker = new Worker(new URL('./bones-artwork-worker.mjs', import.meta.url), {
    workerData: { input, options, preview },
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: 192 }
  });
  let timer, cancel;
  try {
    return await new Promise((resolve, reject) => {
      cancel = () => reject(signal.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      timer = setTimeout(() => reject(new Error('切图或绑骨用时过长，请减少图层或动作数量。')), 30000);
      worker.once('message', msg => (msg.error ? reject(new Error(msg.error)) : resolve(msg.bundle)));
      worker.once('error', reject);
      worker.once('exit', () => reject(new Error('分层文件处理提前结束。')));
    });
  } finally {
    signal?.removeEventListener('abort', cancel);
    clearTimeout(timer);
    await worker.terminate();
  }
}

// No project handle, directory lookup or generation is available to the preview.
export async function previewArtwork(files, signal) {
  signal?.throwIfAborted();
  if (!Array.isArray(files) || files.length !== 1 || files[0]?.path !== 'source/character.png')
    throw Error('请选择一张透明背景的角色 PNG。');
  const input = decodeFiles(files);
  if (input.get('source/character.png').length > 12 * 1024 * 1024) throw Error('角色 PNG 不能超过 12 MiB。');
  return processArtwork(input, {}, true, signal);
}

// Render the same corrected layers as publication, without a project, output path or model.
export async function previewArtworkLayers(files, signal, review = false) {
  signal?.throwIfAborted();
  if (
    !Array.isArray(files) ||
    files.length !== 2 ||
    files[0]?.path !== 'source/character.png' ||
    files[1]?.path !== 'joints.json' ||
    typeof files[1]?.data !== 'string' ||
    files[1].data.length > 8192
  )
    throw Error('请先估算单张原画的关节，再预览分层。');
  return processArtwork(decodeFiles(files), { review }, 'layers', signal);
}

// Use the same bounded compiler and geometry checks as a save, entirely in memory.
export async function rehearseArtwork(files, signal) {
  const { files: outputs, result } = await processArtwork(
    decodeFiles(files),
    { projectId: 'review', slotId: 'draft' },
    false,
    signal
  );
  const read = url => outputs.get(path.posix.basename(url));
  const document = JSON.parse(read(result.url));
  const atlasText = read(result.atlasUrl);
  const pages = {};
  let textureBytes = 0;
  for (const [name, url] of Object.entries(document._wingBonesMeta.pageUrls)) {
    const page = Buffer.from(read(url));
    textureBytes += page.readUInt32BE(16) * page.readUInt32BE(20) * 4;
    pages[name] = 'data:image/png;base64,' + page.toString('base64');
  }
  return { document, atlasText, pages, textureBytes };
}

export async function generateArtworkCharacter({ projectId, projectDir, slotId, actions }, files) {
  const bundle = await processArtwork(decodeFiles(files), { projectId, slotId, actions }, false);
  return publishCharacter(projectDir, bundle);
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
