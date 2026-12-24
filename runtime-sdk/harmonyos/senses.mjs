// SPDX-License-Identifier: Apache-2.0
// The launcher holds none of the senses of a phone. A game that uses some gets the code and the permissions of these alone.
import { copyFile, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SENSES = {
  vibrate: { type: 'PhoneVibration', permissions: ['VIBRATE'] },
  motion: { type: 'PhoneMotion', permissions: ['ACCELEROMETER', 'GYROSCOPE'] },
  // The system takes the exact place only together with the rough one, of which the user may allow that alone.
  location: { type: 'PhoneLocation', permissions: ['APPROXIMATELY_LOCATION', 'LOCATION'] }
};

/** Adds the senses of a game to its fresh project, and returns the permissions that they need. */
export async function stageSenses(stage, { senses = [], locationPurpose } = {}) {
  if (!senses.length) return [];
  const pages = path.join(stage, 'entry/src/main/ets/pages'), used = senses.map(name => SENSES[name]);
  for (const { type } of used)
    await copyFile(fileURLToPath(new URL(`./senses/${type}.ets`, import.meta.url)), path.join(pages, type + '.ets'));
  await writeFile(path.join(pages, 'SenseList.ets'), [
    '// SPDX-License-Identifier: Apache-2.0',
    "import type common from '@ohos.app.ability.common';",
    "import { PhoneSense, SenseReply } from './PhoneSenses';",
    ...used.map(({ type }) => `import { ${type} } from './${type}';`),
    '',
    'export function sensesOf(context: common.UIAbilityContext, reply: SenseReply): PhoneSense[] {',
    `  return [${used.map(({ type }) => `new ${type}(context, reply)`).join(', ')}];`,
    '}',
    ''
  ].join('\n'));
  // The user reads the reason as the system asks for the place.
  const asked = {};
  if (senses.includes('location')) {
    const file = path.join(stage, 'entry/src/main/resources/base/element/string.json');
    const strings = JSON.parse(await readFile(file, 'utf8'));
    strings.string.push({ name: 'location_reason', value: locationPurpose });
    await writeFile(file, JSON.stringify(strings, null, 2) + '\n');
    asked.location = { reason: '$string:location_reason', usedScene: { abilities: ['EntryAbility'], when: 'inuse' } };
  }
  return senses.flatMap(name => SENSES[name].permissions.map(permission => ({ name: 'ohos.permission.' + permission, ...asked[name] })));
}
