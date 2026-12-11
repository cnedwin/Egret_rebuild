// SPDX-License-Identifier: Apache-2.0
import { createHash } from 'node:crypto';
import { withWechatTempDir } from './weapp-official.mjs';
import { buildAndLaunchMiniGameDevTools, runWechatDevTools } from './weapp-devtools.mjs';
import { accountWechatStartup } from './weapp-delivery.mjs';
import { inspectWechatExport } from './weapp-inspection.mjs';

// Bind an upload approval to the exact bytes, target (including the AppID), version and description.
// A preview is explicit too, but the workbench never has a route for version uploads.
export async function requestWechatOutput(
  { action, projectId, bytes, version, description, confirm, customCliPath },
  run = runWechatDevTools
) {
  if (!['preview', 'upload'].includes(action)) throw Error('Unsupported WeChat action');
  if (
    action === 'upload' &&
    (!/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(version ?? '') ||
      typeof description !== 'string' ||
      !description.trim() ||
      description.length > 128 ||
      /[\x00-\x1f\x7f"%!&|<>^]/.test(description))
  )
    throw Error('请填写三段数字版本和 1–128 字的更新说明，去掉命令行特殊字符。');
  const inspection = inspectWechatExport(bytes, { delivery: true });
  const { contentSha256 } = inspection;
  const result = { projectId, action, inspection };
  if (!inspection.canRequestPreview)
    return { ...result, ok: false, code: 'WECHAT_PREFLIGHT', message: '请先解决微信发布检查中的阻塞项。' };
  const approval =
    action === 'upload'
      ? createHash('sha256')
          .update(JSON.stringify([projectId, contentSha256, version, description]))
          .digest('hex')
      : contentSha256;
  if (confirm !== undefined && confirm !== approval)
    return { ...result, ok: false, code: 'EXPORT_CHANGED', message: '工程、目标或说明有变化。请重新预检后再确认。' };
  // Rebuild in a fresh, disposable directory. Never include a developer's private IDE settings,
  // unmanaged files or stale artifacts from their open project in a WeChat request.
  return withWechatTempDir('delivery', async root => {
    const built = await buildAndLaunchMiniGameDevTools({
      projectId,
      outputBaseDir: root,
      zipBuffer: bytes,
      launch: false
    });
    accountWechatStartup(inspection, built.sandboxReport);
    if (!built.ok || !built.buildDir)
      return { ...result, ok: false, code: 'BOOT_FAILED', report: built.sandboxReport, message: built.message };
    if (action === 'upload' && !confirm)
      return {
        ...result,
        ok: true,
        dryRun: true,
        version,
        description,
        approval,
        message: '本地检查完成，未上传。核对目标和版本后，原命令追加 --confirm=' + approval + ' 才上传开发版。'
      };
    const receipt = await run({
      action,
      buildDir: built.buildDir,
      workspace: root,
      version,
      description,
      customCliPath
    });
    return { ...result, ...receipt, ...(action === 'upload' ? { version, dryRun: false } : {}) };
  });
}
