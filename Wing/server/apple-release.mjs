// SPDX-License-Identifier: Apache-2.0
// Explicit, local CLI only. The desktop server and project scripts have no
// route to the team key, Apple validation, uploads or beta-group mutations.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, lstatSync, readFileSync, realpathSync } from 'node:fs';
import { copyFile, mkdtemp, rm, chmod } from 'node:fs/promises';
import { readIosRecord, verifyIosEvidence } from './mobile/ios-evidence.mjs';
import { parseArgs, promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';

const usage =
  'egret-wing apple <inspect|validate|upload|status|distribute> <private-build-directory> [--confirm <IPA-SHA256>] [--internal-group <group-id>]';
const execute = promisify(execFile);
const id = /^[A-Za-z0-9-]{1,100}$/;
const hash = /^[0-9a-f]{64}$/;
const check = (condition, message = '需要完整的 App Store 发行签名构建目录，请重新导出并核对回执。') => {
  if (!condition) throw Error(message);
};
async function match(file, expected) {
  const digest = createHash('sha256');
  for await (const part of createReadStream(file)) digest.update(part);
  check(digest.digest('hex') === expected, 'IPA 或调试文件与构建回执不匹配，请使用原始输出目录。');
}
async function inspect(root) {
  const r = readIosRecord(root);
  const { exportedApp: app } = r;
  check(
    r.distribution === 'app-store-connect' &&
      r.distributionSigned === true &&
      r.uploaded === false &&
      app?.distributionProfileVerified === true &&
      app.developmentProfileVerified !== true &&
      r.archivedApp?.developmentProfileVerified === true &&
      typeof r.ipa === 'string' &&
      /^export\/[^/\\\x00-\x1f]+\.ipa$/.test(r.ipa) &&
      hash.test(r.ipaSha256) &&
      typeof r.bundleIdentifier === 'string' &&
      /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(r.bundleIdentifier) &&
      typeof r.version === 'string' &&
      /^\d+\.\d+\.\d+$/.test(r.version) &&
      Number.isSafeInteger(r.versionCode) &&
      r.versionCode > 0 &&
      Number.isSafeInteger(r.ipaBytes) &&
      r.ipaBytes > 0
  );
  await verifyIosEvidence(root, 'app-store', r);
  const packageFile = path.join(root, r.ipa);
  return {
    packageFile,
    identity: {
      bundleId: r.bundleIdentifier,
      version: r.version,
      build: String(r.versionCode),
      ipaSha256: r.ipaSha256,
      iosPlugins: r.iosPlugins || [],
      privacyManifest: r.privacyManifest === true
    }
  };
}

export function appleToken(kid, iss, key) {
  const iat = Math.floor(Date.now() / 1000);
  const encoded = data => Buffer.from(JSON.stringify(data)).toString('base64url');
  const token =
    encoded({ alg: 'ES256', kid, typ: 'JWT' }) + '.' + encoded({ iss, iat, exp: iat + 300, aud: 'appstoreconnect-v1' });
  return token + '.' + sign('sha256', Buffer.from(token), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
}

function apple(env) {
  const { EGRET_ASC_KEY_ID: kid, EGRET_ASC_ISSUER_ID: issuer, EGRET_ASC_KEY_FILE: pem } = env;
  check(
    /^[A-Z0-9]{10}$/.test(kid) &&
      /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(issuer) &&
      pem &&
      path.isAbsolute(pem),
    '请在本机配置 EGRET_ASC_KEY_ID、EGRET_ASC_ISSUER_ID 和 EGRET_ASC_KEY_FILE。'
  );
  let key;
  try {
    const stat = lstatSync(pem);
    if (!stat.isFile() || stat.size > 16384 || stat.mode & 0o077) throw Error();
    key = createPrivateKey(readFileSync(pem));
    if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw Error();
  } catch {
    throw Error('请使用本机独享、权限为 600 的 App Store Connect 团队 .p8 密钥。');
  }
  return {
    async tool(phase, ipa) {
      check(process.platform === 'darwin', 'Apple 验证与上传需要 Mac 和 Xcode。');
      const action = phase === 'validate' ? '--validate-app' : '--upload-package';
      const config = {
        env: { HOME: os.homedir(), PATH: '/usr/bin:/bin', LANG: 'en_US.UTF-8' },
        cwd: path.dirname(ipa),
        timeout: 30 * 60 * 1000,
        maxBuffer: 8 * 1024 * 1024
      };
      try {
        const { stdout, stderr } = await execute('/usr/bin/xcrun', ['altool', '--help'], config);
        const help = stdout + stderr;
        check([action, '--api-key', '--api-issuer', '--p8-file-path'].every(flag => help.includes(flag)));
        await execute(
          '/usr/bin/xcrun',
          [
            'altool',
            action,
            ipa,
            '--api-key',
            kid,
            '--api-issuer',
            issuer,
            '--p8-file-path',
            pem,
            '--output-format',
            'json'
          ],
          config
        );
      } catch (error) {
        // Never replay child command lines or credential-bearing tool output.
        const code = Number.isInteger(error.code) ? String(error.code) : 'unavailable';
        const issue = /\b(?:ITMS-\d{4,6}|[A-Z_]+\.ENTITY_ERROR\.[A-Z_]+)\b/.exec(
          String(error.stdout || '') + String(error.stderr || '')
        )?.[0];
        throw Error(
          'altool ' +
            action +
            ' (' +
            code +
            ') ' +
            (issue || '') +
            '。请检查 Xcode 命令版本、App 记录、签名与团队密钥权限。上传中断后先查 status。'
        );
      }
    },
    async request(endpoint, body) {
      const response = await fetch('https://api.appstoreconnect.apple.com/v1/' + endpoint, {
        method: body ? 'POST' : 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: { Authorization: 'Bearer ' + appleToken(kid, issuer, key), 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined
      });
      check(response.ok, 'App Store Connect HTTP ' + response.status + '。请检查团队权限、构建号和测试组设置。');
      return response.status === 204 ? null : response.json();
    }
  };
}

function single(result) {
  check(
    result.data?.length === 1 && !result.links?.next && id.test(result.data[0].id),
    'App Store Connect 未找到唯一记录。请核对团队、应用、版本及构建号。'
  );
  return result.data[0];
}
async function query(info, ports, group) {
  const app = single(
    await ports.request('apps?' + new URLSearchParams({ 'filter[bundleId]': info.bundleId, limit: 2 }))
  );
  check(app.attributes.bundleId === info.bundleId);
  const params = new URLSearchParams({
    'filter[app]': app.id,
    'filter[version]': info.build,
    'filter[preReleaseVersion.platform]': 'IOS',
    'filter[preReleaseVersion.version]': info.version,
    include: 'buildBetaDetail,appStoreVersion',
    limit: 2
  });
  const records = await ports.request('builds?' + params);
  if (records.data?.length === 0 && !group) return { processingState: 'NOT_VISIBLE', groupAssigned: false };
  const build = single(records);
  check(build.attributes.version === info.build);
  function related(name) {
    const ref = build.relationships?.[name]?.data;
    return ref && records.included?.find(row => row.id === ref.id && row.type === ref.type)?.attributes;
  }
  const beta = related('buildBetaDetail');
  const version = related('appStoreVersion');
  const result = {
    buildId: build.id,
    processingState: build.attributes.processingState,
    expired: build.attributes.expired,
    internalBuildState: beta?.internalBuildState ?? null,
    externalBuildState: beta?.externalBuildState ?? null,
    appReviewState: version?.appVersionState ?? version?.appStoreState ?? null
  };
  if (!group) return result;
  check(
    result.processingState === 'VALID' &&
      result.expired === false &&
      ['READY_FOR_BETA_TESTING', 'IN_BETA_TESTING'].includes(result.internalBuildState),
    '构建暂不可用于内部测试。请先处理构建错误、过期或出口合规问题。'
  );
  const endpoint = 'betaGroups/' + group;
  const { data } = await ports.request(endpoint);
  check(
    data?.id === group && data.attributes?.isInternalGroup === true && data.attributes.hasAccessToAllBuilds === false,
    '仅允许向指定的手动分发内部测试组添加构建。'
  );
  const owner = (await ports.request(endpoint + '/app')).data;
  check(owner?.id === app.id && owner.attributes?.bundleId === info.bundleId, '内部测试组不属于此应用。');
  await ports.request(endpoint + '/relationships/builds', { data: [{ type: 'builds', id: build.id }] });
  return { ...result, groupAssigned: true, groupId: group };
}

export async function appleCli(args, env, transport) {
  if (!args.length || args[0] === '--help') return { usage };
  const parsed = parseArgs({
    args,
    allowPositionals: true,
    options: {
      confirm: { type: 'string' },
      'internal-group': { type: 'string' }
    }
  });
  const [action, directory] = parsed.positionals;
  const group = parsed.values['internal-group'];
  const write = action === 'distribute' || action === 'upload';
  check(
    parsed.positionals.length === 2 &&
      ['inspect', 'validate', 'upload', 'status', 'distribute'].includes(action) &&
      (action === 'distribute' ? group && id.test(group) : group === undefined) &&
      (write || parsed.values.confirm === undefined),
    usage
  );
  const { identity, packageFile } = await inspect(realpathSync.native(directory));
  if (action === 'inspect')
    return {
      ...identity,
      appleValidated: false,
      uploaded: false,
      review: [
        'rights',
        'privacy and tracking',
        'encryption',
        'age rating',
        'distinct gameplay',
        'installation and upgrade'
      ]
    };
  check(!write || parsed.values.confirm === identity.ipaSha256, '请用 --confirm 指定已复核的 IPA SHA-256。');
  const ports = transport || apple(env);
  if (action === 'status' || action === 'distribute') return { ...identity, ...(await query(identity, ports, group)) };
  // Pin a private snapshot across validation and upload. No automatic retries:
  // a timed-out upload may have reached Apple.
  const dir = await mkdtemp(path.join(os.tmpdir(), 'egret-apple-'));
  try {
    const ipa = path.join(dir, 'Game.ipa');
    await copyFile(packageFile, ipa);
    await chmod(ipa, 0o400);
    await match(ipa, identity.ipaSha256);
    await ports.tool('validate', ipa);
    if (action === 'upload') {
      await match(ipa, identity.ipaSha256);
      await ports.tool('upload', ipa);
    }
    return { ...identity, appleValidated: true, uploaded: action === 'upload' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
