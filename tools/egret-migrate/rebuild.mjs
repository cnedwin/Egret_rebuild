// SPDX-License-Identifier: Apache-2.0
import fs from 'node:fs';
import path from 'node:path';
import { engineBannerVersion } from './doctor.mjs';
import { convertProject } from './convert.mjs';
import { hash, readProjectFile, refuse } from './inspect.mjs';
import { isEraserProfile } from './lobby-profile.mjs';

function localJson(owner, key) {
  const { bytes } = readProjectFile(owner, key, 64 * 1024 * 1024);
  try {
    return JSON.parse(bytes.toString('utf8'));
  } catch {
    refuse('MIGRATE_INPUT_JSON', 'Expected a rebuild record in JSON format.', { path: key });
  }
}

/** Rebuild the edited source beside its previous conversion, retaining the save namespace and pinned SDK. */
export async function rebuildProject({
  source,
  out,
  esbuild,
  transaction,
  upgrade,
  replacement,
  typescript,
  strictApi
}) {
  const owner = path.resolve(source);
  const previous = localJson(owner, 'conversion.json');
  if (
    previous?.schemaVersion !== 1 ||
    previous.status !== 'converted' ||
    typeof previous.projectId !== 'string' ||
    !Array.isArray(previous.original?.inputs) ||
    !/^[a-f0-9]{64}$/.test(previous.target?.sha256 ?? '') ||
    hash(JSON.stringify(previous.original.inputs)) !== previous.original.inputSha256
  ) {
    refuse('MIGRATE_REBUILD_RECORD', 'Expected a completed conversion with its original input identities.');
  }
  const lobby = isEraserProfile(previous.original.profile);
  const known = previous.rebuildInputs;
  if (previous.apiReview?.analysis?.mode === 'semantic' && !typescript)
    refuse(
      'MIGRATE_TYPESCRIPT',
      'Repeat --typescript with the original typescript@5.9.3 compiler to preserve semantic review.'
    );
  const exists = key => fs.readdirSync(owner).includes(key);
  const explicitOrder =
    !lobby &&
    (known
      ? known.sourceOrder
      : exists('source-order.json') || !previous.original.inputs.some(item => item.path === 'manifest.json'));
  const hasBones = !lobby && (known ? known.bonesMap : previous.original.bones !== undefined);
  const savedUpgrade = upgrade ?? (exists('upgrade.json') ? localJson(owner, 'upgrade.json') : known?.upgrade);
  let edit = transaction;
  if (edit === undefined && previous.repair) {
    if (!exists('project-transaction.json')) {
      refuse('MIGRATE_REBUILD_TRANSACTION', 'Provide the original repair transaction using --transaction.');
    }
    edit = readProjectFile(owner, 'project-transaction.json').bytes.toString('utf8');
  }
  // Refuse a moved or replaced engine before compiling. Conversion checks the exact bytes it consumes again.
  const engineKey = 'web/egret2d.mjs';
  const originalBundle = readProjectFile(owner, engineKey);
  const detected = engineBannerVersion(originalBundle.bytes);
  if (originalBundle.identity.sha256 !== previous.target.sha256) {
    refuse('MIGRATE_REBUILD_ENGINE', 'Restore the pinned Egret browser bundle or choose an explicit new conversion.');
  }
  // Older conversions could carry a user-supplied version that disagreed with the actual bytes.
  const previousTarget = { version: previous.target.version, sha256: previous.target.sha256 };
  if (detected && detected !== previousTarget.version) previousTarget.detectedVersion = detected;
  return convertProject({
    source: owner,
    out,
    engine: replacement?.engine ?? path.join(owner, engineKey),
    engineVersion: replacement?.engineVersion ?? previous.target.version,
    expectedEngineSha256: replacement?.expectedEngineSha256 ?? previous.target.sha256,
    ...(replacement ? { previousTarget } : {}),
    projectId: previous.projectId,
    esbuild,
    transaction: edit,
    typescript,
    strictApi: known?.strictApi === true || strictApi === true,
    autoSourceOrder: known?.autoSourceOrder === true,
    allowLegacySrgb: known?.allowLegacySrgb === true,
    previousInputs: previous.original.inputs,
    ...(savedUpgrade ? { upgrade: savedUpgrade } : {}),
    ...(lobby
      ? { profile: previous.original.profile, socketUrl: previous.network?.origin ?? undefined }
      : {
          resources: previous.original.manifest,
          theme: previous.original.theme?.themePath,
          sources: explicitOrder ? localJson(owner, 'source-order.json') : undefined,
          movieAtlases: known?.movieAtlases ? localJson(owner, 'movie-atlases.json') : undefined,
          bones: hasBones ? localJson(owner, 'bones-map.json') : undefined,
          autoBones: !hasBones && previous.original.dormantModules?.includes('dragonBones') === true,
          ...(known?.maxSources !== undefined ? { maxSources: known.maxSources } : {}),
          ...(known?.mergeManifests ? { mergeManifests: true } : {}),
          ...(Array.isArray(known?.extraAssets) ? { extraAssets: known.extraAssets } : {})
        })
  });
}
