// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const folder = 'asset-packs';
const manifest = 'asset-packs.json';
const limit = 1024 * 1024;
const record = value => value && typeof value === 'object' && !Array.isArray(value);
const shape = (value, keys) =>
  record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));

function validURL(value) {
  if (typeof value !== 'string' || value.length > 2048 || !value.startsWith('https://')) return false;
  const [host, ...parts] = value.slice(8).split('/');
  const labels = host.split('.');
  return (
    host.length <= 253 &&
    labels.length > 1 &&
    /^[a-zA-Z]{2,63}$/.test(labels.at(-1)) &&
    labels.every(s => /^[A-Za-z0-9-]{1,63}$/.test(s) && !s.startsWith('-') && !s.endsWith('-')) &&
    parts.every(s => /^[A-Za-z0-9._~-]+$/.test(s) && s !== '.' && s !== '..')
  );
}

function read(bytes) {
  if (bytes.length > limit) throw new Error();
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  // Match the packager's integer grammar. Count keys in the already valid
  // JSON so duplicate properties cannot be collapsed by JSON.parse.
  let keys = 0;
  const data = JSON.parse(text, (_, value, context) => {
    if (typeof value === 'number' && !/^\d+$/.test(context.source)) throw new Error();
    if (record(value)) keys += Object.keys(value).length;
    return value;
  });
  const syntax = text.replace(/"(?:\\.|[^"\\])*"/g, '');
  if ((syntax.match(/:/g)?.length ?? 0) !== keys) throw new Error();
  return data;
}

function invalid(reason) {
  throw new Error('请检查 native/ios/asset-packs.json。' + reason);
}

// The package step also checks actual RSDK storage and every alias. Wing checks
// the declaration before invoking Xcode and binds it to portable project names.
export function assetPlan(entries, exported = false) {
  const bytes = entries['game/native/ios/' + manifest];
  if (!bytes) return;
  let data;
  try {
    data = read(bytes);
  } catch {
    invalid('请使用 UTF-8 JSON 文件。');
  }
  if (
    !shape(data, ['schemaVersion', 'baseURL', 'budgetBytes', 'packs']) ||
    data.schemaVersion !== 1 ||
    !validURL(data.baseURL) ||
    !Number.isSafeInteger(data.budgetBytes) ||
    data.budgetBytes < limit ||
    data.budgetBytes > 1024 * limit ||
    !Array.isArray(data.packs) ||
    !data.packs.length ||
    data.packs.length > 64
  )
    invalid('请核对 HTTPS 地址、缓存上限（1 MiB 至 1 GiB）和分包数量（1 至 64 个）。');
  const counts = new Map();
  const seen = new Set();
  for (const pack of data.packs) {
    if (
      !shape(pack, ['id', 'assets']) ||
      typeof pack.id !== 'string' ||
      !/^[a-z][a-z0-9-]{0,39}$/.test(pack.id) ||
      counts.has(pack.id) ||
      !Array.isArray(pack.assets) ||
      !pack.assets.length ||
      pack.assets.length + seen.size > 4096
    )
      invalid('请使用唯一分包名，每包至少一项资源，合计最多 4096 项。');
    counts.set(pack.id, pack.assets.length);
    for (const file of pack.assets) {
      if (
        typeof file !== 'string' ||
        file.length > 1024 ||
        !/\.(png|jpe?g|wav|glb)$/i.test(file) ||
        !file
          .split('/')
          .every(
            s =>
              /^[A-Za-z0-9_][\w.-]*$/.test(s) &&
              !s.endsWith('.') &&
              !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(s)
          ) ||
        seen.has(file) ||
        (exported && !Object.hasOwn(entries, 'game/' + file))
      )
        invalid('请核对资源路径、大小写和重复项。仅支持 PNG、JPEG、WAV 和 GLB。');
      seen.add(file);
    }
  }
  const { baseURL, budgetBytes } = data;
  return { baseURL, budgetBytes, counts };
}

export function assetSummary(entries) {
  const plan = assetPlan(entries);
  if (plan) return { baseURL: plan.baseURL, budgetBytes: plan.budgetBytes, packCount: plan.counts.size };
}

function fail() {
  const message = 'iOS 分包文件与项目或构建回执不一致，请核对 asset-packs.json 后重新构建。';
  throw Object.assign(new Error(message), {
    diagnostics: { status: 'blocked', issues: [{ code: 'asset-packs', message }] }
  });
}

function directory(root, name) {
  const dir = path.join(root, name);
  if (!fs.readdirSync(root).includes(name) || !fs.lstatSync(dir).isDirectory()) fail();
  return dir;
}

function regular(file, max) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile() || stat.nlink !== 1 || !stat.size || stat.size > max) fail();
  return stat.size;
}

const sha = bytes => createHash('sha256').update(bytes).digest('hex');

// Verify the staging area first. Recheck the exact published bytes after the
// Rust worker has exported the app, before returning wing-build.json. Never
// recursively publish a build directory or contact the game's CDN.
export async function verifyAssetPacks(root, plan, receipt, out) {
  if (!plan) {
    if (receipt !== undefined || fs.lstatSync(path.join(root, folder), { throwIfNoEntry: false })) fail();
    return;
  }
  if (
    !shape(receipt, ['directory', 'manifestSha256', 'packCount', 'resourceCount', 'bytes']) ||
    receipt.directory !== folder ||
    receipt.packCount !== plan.counts.size ||
    !Number.isSafeInteger(receipt.resourceCount) ||
    receipt.resourceCount < 1 ||
    receipt.resourceCount > 4096
  )
    fail();
  const dir = directory(root, folder);
  const scene = directory(root, 'scene');
  const names = new Set(fs.readdirSync(dir));
  if (names.size !== receipt.resourceCount + 1 || !names.delete(manifest) || !fs.readdirSync(scene).includes(manifest))
    fail();
  const config = path.join(dir, manifest);
  regular(config, limit);
  const bytes = fs.readFileSync(config);
  const companion = path.join(scene, manifest);
  if (
    regular(companion, limit) !== bytes.length ||
    !bytes.equals(fs.readFileSync(companion)) ||
    sha(bytes) !== receipt.manifestSha256
  )
    fail();
  let data;
  try {
    data = read(bytes);
  } catch {
    fail();
  }
  if (
    !shape(data, ['schemaVersion', 'baseURL', 'budgetBytes', 'resources']) ||
    data.schemaVersion !== 1 ||
    data.baseURL !== plan.baseURL ||
    data.budgetBytes !== plan.budgetBytes ||
    !record(data.resources) ||
    Object.keys(data.resources).length !== names.size
  )
    fail();

  const dest = out && path.join(out, folder);
  if (dest) {
    if (!fs.existsSync(out)) fs.mkdirSync(out, { mode: 0o700 });
    if (!fs.lstatSync(out).isDirectory()) fail();
    fs.mkdirSync(dest, { mode: 0o700 });
  }
  const used = new Map();
  let total = 0;
  for (const name of names) {
    const item = data.resources[name];
    if (
      !/^asset-[0-9a-f]{64}\.data$/.test(name) ||
      !shape(item, ['pack', 'bytes', 'sha256']) ||
      item.sha256 !== name.slice(6, -5) ||
      !plan.counts.has(item.pack)
    )
      fail();
    const count = (used.get(item.pack) || 0) + 1;
    if (count > plan.counts.get(item.pack)) fail();
    used.set(item.pack, count);
    const source = path.join(dir, name);
    if (regular(source, plan.budgetBytes) !== item.bytes) fail();
    const target = dest ? path.join(dest, name) : source;
    if (dest) {
      await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      fs.chmodSync(target, 0o600);
      if (regular(target, plan.budgetBytes) !== item.bytes) fail();
    }
    const hash = createHash('sha256');
    for await (const chunk of fs.createReadStream(target)) hash.update(chunk);
    if (hash.digest('hex') !== item.sha256) fail();
    total += item.bytes;
  }
  if (used.size !== plan.counts.size || total !== receipt.bytes) fail();
  if (dest) {
    const file = path.join(dest, manifest);
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    if (!bytes.equals(fs.readFileSync(file))) fail();
  }
  return { ...receipt, baseURL: plan.baseURL, budgetBytes: plan.budgetBytes, uploaded: false };
}
