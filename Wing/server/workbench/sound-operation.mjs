// SPDX-License-Identifier: Apache-2.0
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { projectSlots } from '../play-preview.mjs';
import { commitProject, readProject, reserveProjectOperation } from '../project/commit.mjs';
import { validSegment } from '../project-modules.mjs';

function conflict(message) {
  throw Object.assign(new Error(message), { code: 'PROJECT_CONFLICT', status: 409 });
}

// Order short journal sections by physical project, including aliases. The provider runs
// outside this queue. SQLite still arbitrates other processes and checks the exact baseline.
const journals = new Map();
async function withSoundJournal(dir, work) {
  const key = fs.realpathSync.native(dir);
  const previous = journals.get(key);
  const { promise, resolve } = Promise.withResolvers();
  journals.set(key, promise);
  try {
    if (previous) await previous;
    return await work();
  } finally {
    if (journals.get(key) === promise) journals.delete(key);
    resolve();
  }
}

// Only the local file publication can be retried. A provider may already have charged for its answer.
export async function generateSound({
  target,
  slot,
  body,
  byok,
  operationId = randomUUID(),
  verifyOwner,
  backgroundVoice = false
}) {
  const { id: projectId, dir } = target;
  const slotId = slot.id;
  if (!validSegment(slotId) || !validSegment(projectId) || !/^[A-Za-z0-9_-]{1,128}$/.test(operationId))
    conflict('无效的生成操作或音频槽位。');
  const requestHash = createHash('sha256')
    .update(JSON.stringify(['audio', projectId, slotId, body.prompt ?? null, body.provider ?? null]))
    .digest('hex');
  const prior = await withSoundJournal(dir, () => {
    verifyOwner();
    return reserveProjectOperation(dir, operationId, requestHash);
  });
  if (prior.state === 'pending') conflict('该操作已提交，结果仍待核实。请勿重复生成。');
  if (prior.state === 'committed') return prior;

  verifyOwner();
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-sound-'));
  const scratch = path.join(base, projectId);
  try {
    const prompt = body.prompt || slot.prompt || slot.label;
    const voiced = slot.kind === 'audio_voice';
    const gen = await byok.generateSlotAsset({
      slotId,
      kind: slot.kind,
      label: slot.label,
      projectDir: scratch,
      voice: voiced ? prompt : '',
      prompt: voiced ? slot.line || slot.label || slotId : prompt,
      providerOverride: body.provider || null
    });
    const name = path.basename(gen.url || '');
    if (!validSegment(name) || !gen.url?.endsWith('/assets/' + name) || !/[.](wav|mp3|m4a|ogg)$/i.test(name))
      conflict('未收到可用的音频文件。');
    const audio = await fs.promises.readFile(path.join(scratch, 'assets', name));
    if (!audio.length) conflict('音频文件为空。');
    const url = '/games-live/' + projectId + '/assets/' + name;
    const result = { projectId, slotId, url, stageUrl: url, provider: gen.provider, kind: slot.kind, animated: false };
    return await withSoundJournal(dir, async () => {
      for (let attempt = 0; ; attempt++) {
        verifyOwner();
        const change = readProject(dir, () => {
          const before = fs.readFileSync(path.join(dir, 'slots.json'));
          const doc = projectSlots(dir, projectId);
          const actual = doc.slots.find(row => row.id === slotId);
          if (!isDeepStrictEqual(slot, actual)) {
            if (backgroundVoice) return null;
            conflict('生成期间音频槽位已更改，未覆盖新内容。');
          }
          Object.assign(actual, {
            prompt,
            lastProvider: gen.provider || slot.lastProvider || null,
            url,
            animated: false,
            previewUrl: null,
            glbUrl: null
          });
          return { before, after: JSON.stringify(doc, null, 2) + '\n' };
        });
        // Retain a late take outside the published game without changing the active slot or its delivery receipt.
        if (!change) {
          const candidate = '.wing/voice-candidates/' + slotId + '-' + operationId + path.extname(name);
          return commitProject(dir, {
            operationId,
            requestHash,
            claim: prior.claim,
            kind: 'voice-candidate',
            key: slotId,
            result: { candidate },
            changes: { [candidate]: { before: null, after: audio } }
          });
        }
        try {
          return await commitProject(dir, {
            operationId,
            requestHash,
            claim: prior.claim,
            kind: 'sound',
            key: slotId,
            result,
            changes: { ['assets/' + name]: { before: null, after: audio }, 'slots.json': change }
          });
        } catch (error) {
          if (attempt >= 3 || error.code !== 'PROJECT_CONFLICT') throw error;
        }
      }
    });
  } finally {
    await fs.promises.rm(base, { recursive: true, force: true, maxRetries: 3 });
  }
}
