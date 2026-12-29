// SPDX-License-Identifier: Apache-2.0
/**
 * `egret-migrate web`: makes the folder that goes to a web server from the project as it is now. A migration ends with
 * such a folder, and this makes a new one after a change.
 */
import path from 'node:path';
import { toolFolder } from '../doctor.mjs';
import { readJson } from './gates.mjs';
import { checkPlace, renewSite } from './site.mjs';
import { gatherTools } from './tools.mjs';
import { lend, projectAt, startWing } from './wing.mjs';
import { wordsOf } from './words.mjs';

/** Where the folder goes that players get: beside the project, by its name. */
export const placeOfWeb = project => `${project}-web`;

export async function webProject(options, { signal, tell = () => {} } = {}) {
  const project = projectAt(options, 'WEB_INPUT'),
    out = path.resolve(options.out ?? placeOfWeb(project));
  checkPlace(out);
  const tools = await gatherTools(
      { ...options, source: project },
      {
        ...{ signal, needs: ['wing'] },
        tell: (code, detail) => tell(...[false, true].map(chinese => wordsOf({ code, ...detail }, chinese)))
      }
    ),
    { engine, engineVersion } = readJson(path.join(project, 'wing.project.json')),
    giveBack = lend(project);
  tell('Exporting the game', '正在导出游戏');
  try {
    const wing = await startWing({ bin: tools.wing, home: path.join(toolFolder(), '..', 'wing'), signal });
    try {
      const { folder: web, ...size } = renewSite(
        await wing.site(await wing.open(project, engine ?? engineVersion)),
        out
      );
      return { status: 'ready', project, web, ...size };
    } finally {
      await wing.stop();
    }
  } finally {
    giveBack();
  }
}
