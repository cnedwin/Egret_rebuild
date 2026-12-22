// SPDX-License-Identifier: Apache-2.0
// A manual submission and an automatic fill share the same ownership checks. A retry only follows an existing ID.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeJsonAtomic } from './workspace-manager.mjs';
import { waitsForModel, wantsRig } from './studio-replies.mjs';

const running = new Map();

export function physicalModelProject(dir) {
  const root = fs.realpathSync.native(dir);
  const stat = fs.statSync(root, { bigint: true });
  return JSON.stringify([root, String(stat.dev), String(stat.ino)]);
}

// Each slot has at most one active job. While a paid submission is waiting for its ID, a write
// could orphan that job. Once the ID is saved, protect only against another submission or retry.
function reserveModel(dir, slotId, submitting) {
  const key = physicalModelProject(dir) + '/' + slotId;
  if (running.has(key)) return null;
  const claim = {
    submitting,
    release() {
      if (running.get(key) === claim) running.delete(key);
    }
  };
  running.set(key, claim);
  return claim;
}

export function reserveModelSubmission(dir, slotId) {
  return reserveModel(dir, slotId, true)?.release ?? null;
}

export function modelSubmissionPending(dir, slotId) {
  return running.get(physicalModelProject(dir) + '/' + slotId)?.submitting === true;
}

export function modelDeliveryPending(dir, slotId) {
  return running.has(physicalModelProject(dir) + '/' + slotId);
}

// Resolve the id again after each await. A different registered project may now shadow it, or a directory
// with the same spelling may have replaced it. Read raw JSON so other slots and extension fields survive intact.
function bindProject({ projectId, dir, resolveProject }) {
  const identity = physicalModelProject(dir);
  const storage = resolveProject(projectId)?.storageSource;
  const file = path.join(dir, 'slots.json');
  function read(slotId, expected) {
    try {
      const current = resolveProject(projectId);
      const currentDir = typeof current === 'string' ? current : current?.dir;
      if (
        !currentDir ||
        current?.isTemplate ||
        current?.storageSource !== storage ||
        (current?.id && current.id !== projectId) ||
        physicalModelProject(currentDir) !== identity ||
        physicalModelProject(dir) !== identity
      )
        return null;
      if (!fs.lstatSync(file).isFile()) return null;
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      const matches = doc.slots.filter(entry => entry?.id === slotId);
      const slot = matches[0];
      if (matches.length !== 1 || slot.kind !== 'model3d' || (expected && !isDeepStrictEqual(expected, slot)))
        return null;
      return { slot, save: () => writeJsonAtomic(file, doc) };
    } catch {
      return null;
    }
  }
  return { read };
}

function issue(error) {
  // The service's raw response can include signed URLs, account details or request text.
  const text = String(error?.message || '');
  const http = /\bHTTP\s+(\d{3})\b/i.exec(text);
  if (http) return '模型服务或下载失败（HTTP ' + http[1] + '），已保留原模型。';
  if (/超时|秒内|分钟内|timed? ?out|timeout/i.test(text)) return '等待模型超时，已保留原模型。';
  if (/64 MB|GLB|模型文件/.test(text)) return '未取得有效 GLB 模型文件，已保留原模型。';
  return '三维建模任务未完成，已保留原模型。';
}

// The service may return HTML, a truncated binary or a ZIP entry with the wrong content. Only a self-contained
// GLB 2.0 with a mesh and bounded buffer views can replace an existing model. Rendering is reviewed separately.
export function checkModelFile(source) {
  const invalid = () => {
    throw new Error('Invalid GLB');
  };
  const stat = fs.lstatSync(source);
  if (!stat.isFile() || stat.size < 28 || stat.size > 64 * 1024 * 1024) invalid();
  const bytes = fs.readFileSync(source);
  const word = offset => bytes.readUInt32LE(offset);
  if (word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== bytes.length || word(16) !== 0x4e4f534a) invalid();
  const end = 20 + word(12);
  if (end % 4 || end + 8 > bytes.length || word(end + 4) !== 0x004e4942) invalid();
  const binSize = word(end);
  if (binSize % 4 || end + 8 + binSize !== bytes.length) invalid();
  let doc;
  try {
    doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, end)));
  } catch {
    invalid();
  }
  const size = doc?.buffers?.[0]?.byteLength;
  if (
    doc?.asset?.version !== '2.0' ||
    !Number.isInteger(size) ||
    size < 1 ||
    size > binSize ||
    binSize - size > 3 ||
    doc.buffers.length !== 1 ||
    doc.buffers[0].uri !== undefined
  )
    invalid();
  if (!Array.isArray(doc.bufferViews) || !doc.bufferViews.length) invalid();
  for (const view of doc.bufferViews) {
    const start = view?.byteOffset ?? 0,
      length = view?.byteLength;
    if (
      view?.buffer !== 0 ||
      !Number.isInteger(start) ||
      start < 0 ||
      !Number.isInteger(length) ||
      length < 1 ||
      start + length > size
    )
      invalid();
  }
  for (const image of doc.images ?? []) if (image?.uri !== undefined && !/^data:image\//i.test(image.uri)) invalid();
  if (
    !Array.isArray(doc.nodes) ||
    !doc.nodes.some(
      node =>
        Number.isInteger(node?.mesh) &&
        doc.meshes?.[node.mesh]?.primitives?.some(primitive => {
          const id = primitive?.attributes?.POSITION;
          const accessor = doc.accessors?.[id];
          return (
            Number.isInteger(id) && accessor?.type === 'VEC3' && Number.isInteger(accessor.count) && accessor.count > 0
          );
        })
    )
  )
    invalid();
}

function install({ dir, projectId, slotId, stage, model, entry, providerLabel, prompt }) {
  const source = path.join(stage, 'assets', path.basename(model.glbUrl || ''));
  checkModelFile(source);
  const assets = path.join(dir, 'assets');
  fs.mkdirSync(assets, { recursive: true });
  if (!fs.lstatSync(assets).isDirectory()) throw new Error('Invalid assets folder');
  const file = slotId + '-' + Date.now() + '.glb';
  const target = path.join(assets, file);
  const { slot } = entry;
  for (const key of [
    'taskId',
    'taskProvider',
    'taskPrompt',
    'taskError',
    'modelStats',
    'rigBody',
    'clips',
    'rigProblem',
    'placeholder',
    'previewUrl',
    'url'
  ])
    delete slot[key];
  slot.glbUrl = '/games-live/' + encodeURIComponent(projectId) + '/assets/' + encodeURIComponent(file);
  slot.file = 'assets/' + file;
  slot.lastProvider = providerLabel;
  slot.animated = false;
  if (prompt !== undefined) slot.prompt = prompt;
  if (model.rig) Object.assign(slot, { rigBody: model.rig, clips: model.clips || [] });
  if (model.rigProblem)
    slot.rigProblem = /https?:|secret|bearer|api.?key|token/i.test(model.rigProblem)
      ? '未能绑定骨骼，已使用静态模型。'
      : String(model.rigProblem).slice(0, 300);
  fs.copyFileSync(source, target, fs.constants.COPYFILE_EXCL);
  try {
    entry.save();
  } catch (error) {
    fs.rmSync(target, { force: true });
    throw error;
  }
}

// Only this automatic entry may make a new task. The batch binds its project before the first request.
export function createModelBatch(options) {
  const project = bindProject(options);
  return (slot, onStage) => deliver({ ...options, slotId: slot.id, onStage }, project, slot);
}

export async function awaitSlotModel(options) {
  return deliver(options, bindProject(options));
}

async function deliver(options, project, emptySlot) {
  const { byok, projectId, dir, slotId, prompt, timeoutMs, pollMs, onStage, onSlot } = options;
  let { provider, taskId, providerLabel } = options;
  const stale = { status: 'stale' };

  if (typeof slotId !== 'string' || !slotId || path.win32.basename(slotId) !== slotId || /[:\0]/.test(slotId))
    return stale;
  let expected = project.read(slotId, emptySlot)?.slot;
  if (!expected || !provider) return stale;
  if (emptySlot) {
    if (expected.taskId || !waitsForModel(expected)) return stale;
  } else if (!taskId || expected.taskId !== taskId || (expected.taskProvider && expected.taskProvider !== provider))
    return stale;
  const rig = options.rig ?? wantsRig(expected);
  const claim = reserveModel(dir, slotId, Boolean(emptySlot));
  if (!claim) return { status: 'busy' };
  let stage, result;
  try {
    if (emptySlot) {
      const task = await byok.generateSlotAsset({
        slotId,
        label: expected.label,
        kind: 'model3d',
        prompt: expected.prompt,
        projectDir: dir,
        providerOverride: provider,
        rig,
        allowPlaceholder: false
      });
      const entry = project.read(slotId, expected);
      if (!entry) return stale;
      if (!task?.taskId) throw new Error('No task id');
      taskId = task.taskId;
      provider = task.providerId || provider;
      providerLabel = task.provider;
      Object.assign(entry.slot, { taskId, taskProvider: provider });
      delete entry.slot.taskError;
      entry.save();
      claim.submitting = false;
      expected = entry.slot;
    }
    // A late download is confined to the task's private directory, even if the project is deleted or replaced.
    stage = fs.mkdtempSync(path.join(os.tmpdir(), 'wing-model-delivery-'));
    const model = await byok.awaitModelTask({
      provider,
      taskId,
      projectDir: stage,
      slotId,
      rig,
      pollMs,
      timeoutMs,
      onStage
    });
    const entry = project.read(slotId, expected);
    if (!entry) return stale;
    install({ dir, projectId, slotId, stage, model, entry, providerLabel: providerLabel || provider, prompt });
    result = { status: 'ready', slot: entry.slot };
  } catch (error) {
    const entry = project.read(slotId, expected);
    if (!entry) return stale;
    entry.slot.taskError = issue(error);
    entry.save();
    result = { status: 'failed', slot: entry.slot };
  } finally {
    claim.release();
    if (stage) fs.rmSync(stage, { recursive: true, force: true, maxRetries: 3 });
  }
  await onSlot?.(result.slot);
  return result;
}
