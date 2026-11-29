// SPDX-License-Identifier: Apache-2.0
import { readFile, realpath } from 'node:fs/promises';
import path from 'node:path';

export async function selectPublicSdk(project, explicit, fromEnvironment) {
  let properties = '';
  try {
    properties = await readFile(path.join(project, 'local.properties'), 'utf8');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  let configured;
  for (const line of properties.split(/\r?\n/)) {
    const match = /^\s*sdk\.dir\s*(?:=(.*))?$/.exec(line);
    if (match) {
      // Hvigor reads the last assignment and normalizes Java-style Windows paths.
      const value = (match[1] ?? '').trimStart().replace(/\\\\/g, '/').replace(/\\/g, '/').replace(/\/:/g, ':');
      configured = value ? path.resolve(project, value) : '';
    }
  }
  if (configured === '') throw Error('local.properties has an empty sdk.dir.');
  const requested = explicit || fromEnvironment;
  if (configured && requested) {
    const [local, selected] = await Promise.all([realpath(configured), realpath(path.resolve(requested))]);
    if (path.relative(local, selected) !== '') throw Error('local.properties sdk.dir differs from the selected OpenHarmony SDK.');
  }
  if (!configured && !requested) throw Error('Supply --sdk <public SDK root>, set OHOS_BASE_SDK_HOME, or configure sdk.dir.');
  return configured ?? path.resolve(requested);
}
