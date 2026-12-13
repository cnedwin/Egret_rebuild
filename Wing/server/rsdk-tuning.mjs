// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';

// Only a project owner can opt in. The server gets no authority to add keys,
// expressions, paths, feature switches or new game rules.
export function tuningSpec(dir, { appId, version, versionCode }) {
  const config = path.join(dir, 'mobile-tuning.json');
  const info = fs.lstatSync(config, { throwIfNoEntry: false });
  if (!info) return;
  if (!info.isFile() || info.size > 8192 || !fs.readdirSync(dir).includes('mobile-tuning.json'))
    throw new Error('请检查 mobile-tuning.json 文件');
  const configBody = JSON.parse(fs.readFileSync(config, 'utf8'));
  const { url, keys } = configBody;
  if (
    Object.keys(configBody).sort().join(',') !== 'keys,url' ||
    !Array.isArray(keys) ||
    !keys.length ||
    keys.length > 64 ||
    new Set(keys).size !== keys.length ||
    typeof url !== 'string' ||
    url.length > 1024 ||
    !URL.canParse(url)
  )
    throw new Error('请检查 mobile-tuning.json 的 url 和 keys');
  const endpoint = new URL(url);
  if (
    endpoint.protocol !== 'https:' ||
    endpoint.port === '0' ||
    !endpoint.hostname ||
    endpoint.href !== endpoint.origin + endpoint.pathname ||
    url !== endpoint.href ||
    !endpoint.pathname.endsWith('.json')
  )
    throw new Error('调参地址须为不含凭据、查询或片段的 HTTPS JSON 地址');
  const tuning = path.join(dir, 'tuning.json');
  if (!fs.lstatSync(tuning).isFile() || !fs.readdirSync(dir).includes('tuning.json'))
    throw new Error('请检查 tuning.json');
  const parameters = JSON.parse(fs.readFileSync(tuning, 'utf8')).parameters;
  const limits = Object.create(null);
  for (const key of keys) {
    if (
      typeof key !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(key) ||
      Object.hasOwn(Object.prototype, key) ||
      key === 'prototype'
    )
      throw new Error('无效的调参名称');
    const matches = parameters.filter(p => p.key === key);
    const { value, min, max, step } = matches[0] ?? {};
    if (
      matches.length !== 1 ||
      ![value, min, max, step].every(Number.isFinite) ||
      min > value ||
      max < value ||
      min >= max ||
      step <= 0 ||
      (max - min) / step > 1000000
    )
      throw new Error('请在 tuning.json 为数值设置唯一名称、范围和步长：' + key);
    limits[key] = { min, max, step };
  }
  return { url, appId, version, versionCode, limits };
}
