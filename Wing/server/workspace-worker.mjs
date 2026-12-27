// SPDX-License-Identifier: Apache-2.0
import { spawn } from 'node:child_process';
import { rememberBackup } from './workspace/ownership.mjs';
import {
  archive,
  inputs,
  assertSame,
  digest,
  fileDigest,
  copyDirRecursiveSync,
  snapshotBytes
} from './workspace/input.mjs';
import { projectSequence } from './project/commit.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData as job } from 'node:worker_threads';

function enter() {
  if (Atomics.compareExchange(job.phase, 0, 0, 2) !== 0) throw new Error('任务已停止。');
}
function leave() {
  if (Atomics.exchange(job.phase, 0, 0) === 1) throw new Error('任务已停止。');
}
function sequenceOf(dir) {
  enter();
  try {
    return projectSequence(dir);
  } finally {
    leave();
  }
}

function check(dir, before) {
  assertSame(before, inputs(dir));
  if (before.sequence !== sequenceOf(dir)) throw new Error('源项目已提交新版本。');
}

if (job.op === 'measure') {
  const sequence = sequenceOf(job.dir);
  const baseline = inputs(job.dir);
  if (sequence !== sequenceOf(job.dir)) throw new Error('源项目已更改。');
  const dependencies = (job.dependencies ?? []).map(dir => inputs(dir));
  parentPort.postMessage({ ...baseline, sequence, dependencies });
} else if (job.op === 'freeze') {
  for (const [index, { src, dest }] of job.copies.entries()) {
    const baseline = index === 0 ? job.baseline : job.baseline.dependencies[index - 1];
    copyDirRecursiveSync(src, dest);
    assertSame(baseline, inputs(dest));
    if (index !== 0) assertSame(baseline, inputs(src));
  }
  check(job.dir, job.baseline);
  parentPort.postMessage(true);
} else if (job.op === 'copy') {
  // Only a new project can require TypeScript scaffolding. Keep the compiler off the input measurement,
  // snapshot, frozen copy and rotation paths, which each run in a fresh worker.
  const { prepareCopy, saveBackup } = await import('./workspace-manager.mjs');
  const { projectEngineDir } = await import('./engine-versions.mjs');
  const { ENGINE_DECLARATIONS, upgradeProjectToModularTs } = await import('./ts-modular.mjs');
  const base = process.env.EGRET_WING_BASE_DIR || path.join(import.meta.dirname, '..');
  const binary = path.resolve(
    base,
    'runtime',
    process.platform === 'win32' ? 'wing-workspace-v1.exe' : 'wing-workspace-v1'
  );
  // Older installations copy only a subset of these paths. An OTA cannot replace that binary.
  if (!job.baseline.needsPathFilter && fs.existsSync(binary)) {
    enter();
    await new Promise((resolve, reject) => {
      const proc = spawn(binary, [job.srcDir, job.staging], { windowsHide: true, stdio: 'ignore' });
      const stop = () => proc.kill('SIGKILL');
      parentPort.once('message', stop);
      proc.once('error', reject);
      proc.once('close', code => {
        parentPort.off('message', stop);
        if (code === 0) resolve();
        else reject(new Error('项目复制失败'));
      });
    });
    leave();
  } else {
    // Web installs and older desktop runtimes need no local compiler or service.
    copyDirRecursiveSync(job.srcDir, job.staging);
  }
  assertSame(job.baseline, inputs(job.staging));
  check(job.srcDir, job.baseline);
  let scaffold = job.modular;
  if (scaffold === 'if-available') {
    const engine = projectEngineDir(job.staging);
    scaffold = ENGINE_DECLARATIONS.every(file =>
      fs.statSync(path.join(engine, file), { throwIfNoEntry: false })?.isFile()
    );
  }
  prepareCopy(job.staging, job.nextMeta, scaffold ? upgradeProjectToModularTs : null, job.localizeDesign);
  saveBackup(job.staging, job.nextMeta.id, '初始克隆基线', job.home);
  parentPort.postMessage(true);
} else if (job.op === 'deliver') {
  // Packaging may compress many assets or invoke synchronous game bundlers. Never run it on the HTTP loop.
  let data;
  if (job.kind === 'playable' || job.kind === 'source') {
    const { exportPlayableHtml, exportProjectSourceZip } = await import('./exporter.mjs');
    data = await (job.kind === 'source' ? exportProjectSourceZip : exportPlayableHtml)(job.options);
  } else if (job.kind === 'mobile') {
    const { releaseZip } = await import('./rsdk-project.mjs');
    data = await releaseZip(job.options, job.target, job.runtime);
  } else if (job.kind === 'wechat' || job.kind === 'douyin') {
    const { wechatArchive, douyinArchive } = await import('./weapp-delivery.mjs');
    data = await (job.kind === 'wechat' ? wechatArchive : douyinArchive)(job.options);
  } else throw new Error('不支持的导出格式');
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : Uint8Array.from(data);
  parentPort.postMessage(bytes, [bytes.buffer]);
} else if (job.op === 'snapshot') {
  const bytes = snapshotBytes(job.dir, job.projectId, job.label, job.baseline);
  check(job.dir, job.baseline);
  parentPort.postMessage({ bytes, sha256: digest(bytes) }, [bytes.buffer]);
} else if (job.op === 'rotate') {
  const stat = fs.lstatSync(job.backups, { bigint: true });
  const file = path.join(job.backups, job.file);
  if (stat.isDirectory() && stat.dev === job.dev && stat.ino === job.ino && fileDigest(file) === job.sha256) {
    rememberBackup(job.home, job.backups, job.file, job.sha256);
  }
  parentPort.postMessage(true);
} else if (job.op === 'export') {
  const bytes = archive(job.dir, null, job.baseline);
  check(job.dir, job.baseline);
  parentPort.postMessage(bytes, [bytes.buffer]);
} else {
  throw new Error('未知的工作区任务');
}
