// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inputLimit, capacity, workspaceFiles } from './budget.mjs';
import { runFileJob } from '../workspace-manager.mjs';
import { readRelease } from '../release-kit.mjs';
import { onlineProblem } from '../egs-release.mjs';
import { sendJson } from '../workbench/http.mjs';
import { workspaceRequest } from '../workbench/lifecycle.mjs';

// Resolve once. Keep independent bytes alive through the final compiler read or the socket's drain.
// The SDK's relative imports expect runtime/ beside vendor/spine/. Only these tool inputs are copied.
export async function withFrozenProject(options, consume, signal = workspaceRequest().signal) {
  const dir = fs.realpathSync(options.projectDir);
  const sources = new Map([['game', dir]]);
  if (options.vendorDir) sources.set('vendor/egret', fs.realpathSync(options.vendorDir));
  if (options.sdkPath) {
    const runtime = fs.realpathSync(path.dirname(options.sdkPath));
    sources.set('runtime', runtime);
    const spine = path.resolve(runtime, '../vendor/spine');
    if (fs.existsSync(spine)) sources.set('vendor/spine', spine);
  }
  const dependencies = [...sources.values()].slice(1);
  const baseline = await workspaceFiles.run(
    dir,
    1,
    () => runFileJob({ op: 'measure', dir, dependencies }, signal),
    signal
  );
  const size = baseline.dependencies.reduce((sum, item) => sum + item.bytes, baseline.bytes);
  return workspaceFiles.run(
    dir,
    size,
    async () => {
      const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'wing-input-'));
      try {
        const copies = [...sources].map(([name, src]) => ({ src, dest: path.join(root, name) }));
        await runFileJob({ op: 'freeze', dir, copies, baseline }, signal);
        signal?.throwIfAborted();
        return await consume(
          {
            ...options,
            projectDir: path.join(root, 'game'),
            ...(options.vendorDir && { vendorDir: path.join(root, 'vendor/egret') }),
            ...(options.sdkPath && { sdkPath: path.join(root, 'runtime', path.basename(options.sdkPath)) })
          },
          {
            sourceSha256: baseline.hash,
            sourceSequence: baseline.sequence,
            nodeVersion: process.versions.node,
            dependencySha256: Object.fromEntries(
              [...sources.keys()].slice(1).map((name, i) => [name, baseline.dependencies[i].hash])
            )
          }
        );
      } finally {
        await fs.promises.rm(root, { recursive: true, force: true, maxRetries: 3 });
      }
    },
    signal
  );
}

// Keep the byte reservation until the last network write, including when the browser stops reading.
export function finishDownload(res, bytes, name) {
  if (res.destroyed) return;
  if (bytes.byteLength > inputLimit) throw capacity();
  return new Promise(resolve => {
    const timeout = res.socket?.timeout ?? 0;
    const expire = () => res.destroy();
    function done() {
      res.off('timeout', expire);
      res.socket?.setTimeout(timeout);
      res.off('close', done);
      res.off('finish', done);
      resolve();
    }
    // A peer that has stopped receiving must not occupy the file queue indefinitely.
    res.setTimeout?.(30000, expire);
    res.once('close', done);
    res.once('finish', done);
    res.writeHead(200, {
      'Content-Type': name.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/zip',
      'Content-Disposition': 'attachment; filename="' + name + '"',
      'Content-Length': bytes.byteLength,
      'Cache-Control': 'no-store'
    });
    res.end(bytes);
  });
}

export function downloadProject(res, project, name, kind, target, runtime) {
  const { signal } = workspaceRequest();
  return withFrozenProject(
    project,
    async options => {
      // Validate the frozen copy so a simultaneous edit cannot evade the release check.
      const problem = onlineProblem(readRelease(options.projectDir).egs);
      if (problem) return sendJson(res, 422, { code: 'EGS_RELEASE_REQUIRED', error: problem });
      const bytes = await runFileJob({ op: 'deliver', options, kind, target, runtime }, signal);
      return finishDownload(res, bytes, name);
    },
    signal
  );
}
