// SPDX-License-Identifier: Apache-2.0
// Experience Synthesis & Upgrade CLI (`egret-migrate upgrade`):
// Applies Egret 7 visual, performance, touch-ergonomic, and DOM-accessibility upgrades to a converted Egret 5 project
// while preserving its deterministic projectId, save namespace, and asset ownership.
import path from 'node:path';
import { inspectEngineBundle } from './doctor.mjs';
import { rebuildProject } from './rebuild.mjs';
import { refuse } from './inspect.mjs';

export const UPGRADE_PRESETS = Object.freeze({
  'classic-parity': Object.freeze({
    preset: 'classic-parity',
    backend: 'webgl2',
    blendSpace: 'srgb',
    webgl2Sampling: 'exact',
    semantics: false,
    stats: false
  }),
  'hd-smooth': Object.freeze({
    preset: 'hd-smooth',
    backend: 'auto',
    blendSpace: 'srgb',
    pixelRatio: 2,
    webgl2Sampling: 'hardware',
    staticLayers: true,
    textWorkBudgetMs: 4,
    semantics: true,
    stats: false
  }),
  'pixel-crisp': Object.freeze({
    preset: 'pixel-crisp',
    backend: 'auto',
    blendSpace: 'srgb',
    wholeScale: true,
    webgl2Sampling: 'exact',
    staticLayers: true,
    semantics: true,
    stats: false
  }),
  'mobile-ergonomic': Object.freeze({
    preset: 'mobile-ergonomic',
    backend: 'auto',
    blendSpace: 'srgb',
    pixelRatio: 2,
    webgl2Sampling: 'hardware',
    staticLayers: true,
    textWorkBudgetMs: 3,
    padHitArea: 44,
    semantics: true,
    stats: false
  })
});

export function buildUpgradeProfile(options = {}) {
  const presetName = options.preset ?? 'hd-smooth';
  if (!Object.hasOwn(UPGRADE_PRESETS, presetName)) {
    refuse(
      'MIGRATE_ARGUMENTS',
      'Unknown upgrade preset: ' + presetName + '. Choose classic-parity, hd-smooth, pixel-crisp, or mobile-ergonomic.'
    );
  }
  const profile = { ...UPGRADE_PRESETS[presetName] };
  if (options.backend !== undefined) {
    if (!['auto', 'webgpu', 'webgl2'].includes(options.backend))
      refuse('MIGRATE_ARGUMENTS', '--backend must be auto, webgpu, or webgl2.');
    profile.backend = options.backend;
  }
  if (options.pixelRatio !== undefined) {
    const pr = Number(options.pixelRatio);
    if (!Number.isFinite(pr) || pr < 1 || pr > 2) refuse('MIGRATE_ARGUMENTS', '--pixel-ratio must be between 1 and 2.');
    profile.pixelRatio = pr;
    delete profile.wholeScale;
  }
  if (options.wholeScale === true) {
    profile.wholeScale = true;
    delete profile.pixelRatio;
  }
  if (options.sampling !== undefined) {
    if (!['exact', 'hardware'].includes(options.sampling))
      refuse('MIGRATE_ARGUMENTS', '--sampling must be exact or hardware.');
    profile.webgl2Sampling = options.sampling;
  }
  if (options.padHitArea !== undefined) {
    const pad = Number(options.padHitArea);
    if (!Number.isInteger(pad) || pad < 0 || pad > 128)
      refuse('MIGRATE_ARGUMENTS', '--pad-hit-area must be an integer between 0 and 128.');
    if (pad > 0) profile.padHitArea = pad;
    else delete profile.padHitArea;
  }
  if (options.semantics !== undefined) profile.semantics = Boolean(options.semantics);
  if (options.stats !== undefined) profile.stats = Boolean(options.stats);
  return profile;
}

export async function upgradeConvertedProject({
  source,
  out,
  esbuild,
  engine,
  engineVersion,
  typescript,
  strictApi,
  ...flags
}) {
  if (engineVersion !== undefined && !engine) refuse('MIGRATE_ARGUMENTS', 'Supply --engine with --engine-version.');
  if (engine !== undefined && !engine) refuse('MIGRATE_ARGUMENTS', 'Choose a browser bundle with --engine.');
  let replacement;
  if (engine) {
    const bundle = inspectEngineBundle(engine);
    if (!bundle || !(engineVersion ?? bundle.version)) {
      refuse('MIGRATE_TARGET_VERSION', 'Choose a versioned browser bundle or specify its exact --engine-version.');
    }
    replacement = {
      engine: bundle.path,
      engineVersion: engineVersion ?? bundle.version,
      expectedEngineSha256: bundle.sha256
    };
  }
  // An engine-only upgrade must not change a game's rendering or input policy.
  const changeProfile =
    !replacement ||
    Object.entries(flags).some(([key, value]) => (key === 'wholeScale' ? value === true : value !== undefined));
  const upgrade = changeProfile ? buildUpgradeProfile(flags) : undefined;
  const report = await rebuildProject({
    source: path.resolve(source),
    out: path.resolve(out),
    esbuild,
    replacement,
    typescript,
    strictApi,
    upgrade
  });
  return {
    ...report,
    upgradeApplied: report.upgrade ?? null
  };
}
