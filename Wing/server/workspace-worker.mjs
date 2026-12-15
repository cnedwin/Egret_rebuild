// SPDX-License-Identifier: Apache-2.0
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData as job } from 'node:worker_threads';
import { backupBytes, copyDirRecursiveSync, prepareCopy, saveBackup, snapshotBytes } from './workspace-manager.mjs';
import { upgradeProjectToModularTs } from './ts-modular.mjs';

if (job.op === 'copy') {
  const base = process.env.EGRET_WING_BASE_DIR || path.join(import.meta.dirname, '..');
  const binary = path.resolve(
    base,
    'runtime',
    process.platform === 'win32' ? 'wing-workspace-v1.exe' : 'wing-workspace-v1'
  );
  if (fs.existsSync(binary)) {
    const result = spawnSync(binary, [job.srcDir, job.staging], { windowsHide: true, encoding: 'utf8' });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error(result.stderr.trim() || '项目复制失败');
  } else {
    // Web installs and older desktop runtimes need no local compiler or service.
    copyDirRecursiveSync(job.srcDir, job.staging);
  }
  prepareCopy(job.staging, job.nextMeta, job.modular ? upgradeProjectToModularTs : null);
  saveBackup(job.staging, job.nextMeta.id, '初始克隆基线');
  parentPort.postMessage(true);
} else if (job.op === 'snapshot') {
  const bytes = snapshotBytes(job.dir, job.projectId, job.label);
  parentPort.postMessage(bytes, [bytes.buffer]);
} else if (job.op === 'export') {
  const bytes = backupBytes(job.dir);
  parentPort.postMessage(bytes, [bytes.buffer]);
} else {
  throw new Error('未知的工作区任务');
}
