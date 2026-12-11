// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { previewJpegToPng } from './weapp-images.mjs';
import { decodePng, encodePng } from './motionforge/lib/png.mjs';

export const failure = (code, message) => ({ ok: false, code, message });

// The CLI can return status zero on a rejected command. Its output may contain credentials,
// account data or full paths. Classify it here and never include it in a returned message.
export function wechatStatus(action, status, stdout, stderr) {
  const out = stripVTControlCharacters(stdout);
  const text = out + '\n' + stripVTControlCharacters(stderr);
  if (
    /service port (?:is )?(?:disabled|not enabled|closed|not open)|服务端口.{0,12}(?:未开启|未打开|已关闭|禁用)/i.test(
      text
    )
  ) {
    return failure('SERVICE_PORT_DISABLED', '请在微信开发者工具「设置 → 安全设置」中开启服务端口后重试。');
  }
  if (
    /不存在此\s*AppID|AppID.{0,16}(?:不存在|无效|不合法)|invalid appid|appid (?:does not exist|not found)/i.test(text)
  ) {
    return failure(
      'INVALID_APPID',
      '微信开发者工具不识别此 AppID。请在 Wing 发布面板填写有效的小游戏测试号或正式 AppID，核对当前账号的开发权限后重新生成工程。'
    );
  }
  const errorText =
    /\[\s*(?:error|fatal|错误)\s*\]|^\s*(?:✖|×|error\b|错误)|\b(?:failed|fatal)\b|\berror\s*[:：]|失败|错误[:：]/im;
  const errorCode = /(?:^|[{,])\s*["']?(?:code|err_?code)["']?\s*:\s*["']?-?[1-9]\d*/im;
  const rejected = /"(?:ok|success)"\s*:\s*false|"error"\s*:\s*(?:true|-?[1-9]|\{|"[^"])/i;
  if (status !== 0 || errorText.test(text) || errorCode.test(text) || rejected.test(text)) {
    return failure('CLI_ERROR', '微信开发者工具 CLI 执行失败，请在开发者工具中检查工程和登录状态。');
  }
  if (action !== 'doctor') return { ok: true, code: 'OK', message: '微信开发者工具已接受请求。' };

  // islogin prints a JSON line as well as progress/spinner lines. A checkmark alone is inconclusive.
  const records = out
    .split(/[\r\n]+/)
    .map(line => line.trim())
    .filter(line => line.startsWith('{'));
  if (records.length === 1) {
    try {
      const record = JSON.parse(records[0]);
      if (record.login === true) return { ok: true, code: 'OK', message: '微信开发者工具已登录。', loggedIn: true };
      if (record.login === false) {
        return { ...failure('NOT_LOGGED_IN', '请先登录微信开发者工具。'), loggedIn: false };
      }
    } catch {
      // Invalid or ambiguous output is not evidence of login.
    }
  }
  return failure('LOGIN_UNKNOWN', '无法确认微信开发者工具登录状态。');
}

function readOutput(file, limit) {
  const stat = fs.lstatSync(file);
  if (!stat.isFile() || stat.nlink !== 1 || stat.size < 1 || stat.size > limit || fs.realpathSync.native(file) !== file)
    throw new Error('Invalid CLI output file');
  return fs.readFileSync(file);
}

// Only expose byte counts from the official size.total and size.packages receipt.
function readSizes(file) {
  const data = JSON.parse(readOutput(file, 256 * 1024).toString('utf8'));
  const size = data?.size;
  if (
    data?.ok === false ||
    data?.success === false ||
    data?.error ||
    data?.code ||
    data?.errCode ||
    data?.errcode ||
    data?.err_code ||
    !Number.isSafeInteger(size?.total) ||
    size.total <= 0
  )
    throw new Error('Invalid size receipt');
  const info = { totalBytes: size.total };
  if (size.packages !== undefined) {
    if (!Array.isArray(size.packages)) throw new Error('Invalid packages');
    const names = new Set();
    const packages = [];
    for (const item of size.packages) {
      if (
        typeof item?.name !== 'string' ||
        !item.name ||
        names.has(item.name) ||
        !Number.isSafeInteger(item.size) ||
        item.size < 0 ||
        item.size > size.total
      )
        throw new Error('Invalid package size');
      names.add(item.name);
      if (item.name === 'main') info.mainBytes = item.size;
      else if (item.name !== 'TOTAL') packages.push(item.size);
    }
    info.packageBytes = packages;
  }
  return info;
}

async function readQr(file) {
  const source = readOutput(file, 4 * 1024 * 1024);
  const bytes = source.readUInt16BE(0) === 0xffd8 ? await previewJpegToPng(source) : source;
  // Check dimensions before allocating pixels. Decode and re-encode to validate chunks, checksums
  // and the compressed stream and to drop any non-image metadata from the returned data URL.
  const width = bytes.readUInt32BE(16);
  if (width < 21 || width > 2048 || width !== bytes.readUInt32BE(20)) throw new Error('Invalid QR dimensions');
  const image = decodePng(bytes);
  // Reject blank placeholders, including fully transparent images. Composite over white.
  let dark = false;
  let light = false;
  const { data } = image;
  for (let i = 0; i < data.length && !(dark && light); i += 4) {
    const grey = (data[i] + data[i + 1] + data[i + 2]) / 3;
    const value = 255 - ((255 - grey) * data[i + 3]) / 255;
    if (value < 96) dark = true;
    if (value > 160) light = true;
  }
  if (!dark || !light) throw new Error('Blank QR image');
  const png = encodePng(image);
  return 'data:image/png;base64,' + Buffer.from(png).toString('base64');
}

// Cleanup must never mask a receipt or the original exception.
export async function withWechatTempDir(kind, operation) {
  const cli = kind === 'cli';
  const prefix = cli ? 'wing-wechat-cli-' : 'wing-wechat-delivery-';
  const folder = fs.mkdtempSync(path.join(fs.realpathSync.native(os.tmpdir()), prefix));
  let result;
  try {
    result = await operation(folder);
  } finally {
    try {
      fs.rmSync(folder, { recursive: true, force: true, maxRetries: cli ? 2 : 3 });
    } catch {
      if (result) {
        const warning = cli
          ? { code: 'CLI_CLEANUP_FAILED', message: '微信回执或二维码可能仍在本机临时目录中，请手动清理。' }
          : { code: 'DELIVERY_CLEANUP_FAILED', message: '微信小游戏工程副本可能仍在本机临时目录中，请手动清理。' };
        result = { ...result, warnings: [...(result.warnings ?? []), warning] };
      }
    }
  }
  return result;
}

// Each command owns an initially empty directory. Never reuse an earlier QR or upload receipt.
export async function withWechatOutputs(action, invoke) {
  return withWechatTempDir('cli', async folder => {
    const qr = path.join(folder, 'preview.png');
    const infoFile = path.join(folder, 'info.json');
    const result = await invoke(qr, infoFile);
    if (!result.ok) return result;
    let info;
    try {
      info = readSizes(infoFile);
    } catch {
      return failure('INVALID_RECEIPT', '未取得有效的微信包体回执，操作结果未确认。请先在开发者工具中核实。');
    }
    if (action === 'upload') return { ok: true, code: 'OK', message: '微信开发者工具已返回上传回执。', info };
    try {
      return { ok: true, code: 'OK', message: '已取得微信预览二维码。', info, qrDataUrl: await readQr(qr) };
    } catch {
      return failure('INVALID_QR', '未取得有效的微信预览二维码。');
    }
  });
}
