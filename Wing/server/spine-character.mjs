// SPDX-License-Identifier: Apache-2.0
// Legacy export keeps the game's pinned official runtime and requires its own playback check.
import { fileURLToPath } from 'node:url';
import { forgeCharacter, publishCharacter } from './motionforge-character.mjs';
import { checkWithOfficialRuntime, loadOfficialRuntime } from './motionforge/lib/official.mjs';
import { SPINE_RUNTIME_VERSION, SPINE_CORE_FILE } from './spine-runtime.mjs';
export { WING_ACTIONS, wingClip, motionforgePreviewPage } from './motionforge-character.mjs';

/** The official runtime file Wing's games play with, loaded once to check every hero. */
let officialRuntime;
function wingSpineRuntime() {
  officialRuntime ??= loadOfficialRuntime({
    target: '4.3',
    runtime: fileURLToPath(new URL('../public/' + SPINE_CORE_FILE, import.meta.url))
  });
  return officialRuntime;
}

/**
 * Rigs and animates a hero and writes it into the project's assets.
 * @param {{projectId: string, projectDir: string, slotId: string, prompt?: string, byok?: object,
 *   actions?: string[]}} options - `actions` are the clip names the game plays; Wing's own four by default.
 */

export async function generateAgentSpineCharacter(options) {
  return publishCharacter(
    options.projectDir,
    await forgeCharacter(options, {
      native: false,
      async check(document, atlasText) {
        const { slotId } = options;
        const runtime = await wingSpineRuntime();
        if (!runtime.spine) throw new Error('The official Spine runtime is missing: ' + runtime.missing);
        const official = checkWithOfficialRuntime(runtime, document, atlasText);
        if (official.status !== 'passed') {
          const failed = (official.clips ?? [])
            .filter(clip => !clip.passed)
            .map(clip => clip.name + ' ' + JSON.stringify(clip.reasons ?? clip))
            .join('; ');
          throw new Error(
            'The official Spine runtime ' +
              SPINE_RUNTIME_VERSION +
              ' refused the hero for ' +
              slotId +
              ': ' +
              (official.error ?? failed)
          );
        }

        return 'Spine Core ' + official.version;
      }
    })
  );
}
