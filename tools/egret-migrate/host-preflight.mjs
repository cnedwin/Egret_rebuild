// SPDX-License-Identifier: Apache-2.0
// Checks on the page bindings of converted projects, not on a particular phone or on an arbitrary RSDK host.
import { largestPicture, legacyAndroidLimits } from './compat/versions.mjs';
import { hasPngSignature } from './legacy-assets.mjs';
import { pictureSizeOf } from './rewrite/resources.mjs';

function picturePage(path, bytes) {
  const ktx2 = bytes.length >= 28 && bytes.toString('hex', 0, 12) === 'ab4b5458203230bb0d0a1a0a';
  const [width, height] = (ktx2 ? [bytes.readUInt32LE(20), bytes.readUInt32LE(24)] : pictureSizeOf(bytes)) ?? [];
  return { path, width, height, png: hasPngSignature(bytes), ktx2 };
}

/** Each selected URL takes one binding, including the implicit pages of sheets and fonts. Frame aliases take none. */
export function selectedPages(uses, read, movie) {
  const pages = [];
  for (const { file, imageFile } of uses.values())
    if (imageFile && !movie?.replaced.has(file.sourcePath))
      pages.push(picturePage(file.destinationPath, read(file.sourcePath)));
  for (const { key, bytes } of movie?.assets ?? []) pages.push(picturePage(key, bytes));
  return pages;
}

// These are optional execution paths. Older pinned engines keep the existing conversion
// path. A host export cannot prove that a texture is readable or that a cache can be built.
function displayPlan(hints, features, pending, android, pages) {
  const uses = new Set(hints);
  const plan = {};
  if (uses.has('sortableChildren') || uses.has('sortChildren'))
    plan.order = features?.order ? 'display' : 'child-index';
  if (uses.has('cacheAsBitmap')) plan.cache = features?.cache ? 'eligible-panels' : 'isolate';
  if (uses.has('pixelHitTest')) {
    plan.pixelHit = features?.pixelHit ? 'readable-pixels' : 'geometry';
    if (!features?.pixelHit) pending.push({ reason: 'pixel-hit-needs-display' });
    else if (pages?.some(page => page.ktx2)) pending.push({ reason: 'check-readable-hit-texture' });
  }
  if (uses.has('drawToTexture')) plan.drawToTexture = 'synchronous-raster';
  if (uses.has('drawToTextureAsync')) {
    plan.drawToTextureAsync = features?.snapshot ? 'gpu-readback' : 'unavailable';
    if (!features?.snapshot) pending.push({ reason: android ? 'snapshot-needs-web-host' : 'snapshot-needs-display' });
  }
  return plan;
}

export function checkHost(host, pages, apiReview, bundle) {
  const android = host === 'legacy-android',
    version = bundle?.version,
    known = /^7\.\d+\.\d+(?:-[A-Za-z0-9.-]+)?$/.test(version),
    limits = android
      ? legacyAndroidLimits
      : { maxEdge: 4096, maxPixels: known ? largestPicture(version) : null, maxImagesPerFrame: 64 },
    dynamic = apiReview?.issues.some(issue => issue.category === 'dynamic-api' && issue.symbol === 'egret[*]'),
    required = apiReview?.supportedApisUsed.includes('egret.CustomFilter') || (apiReview && !dynamic ? false : null),
    available = android ? false : (bundle?.features.customFilter ?? null),
    blocked = [],
    pending = [];
  if (!android && !known) pending.push({ reason: 'select-versioned-web-bundle' });
  if (!apiReview || !pages) pending.push({ reason: 'select-convertible-sources-and-resources' });
  else if (apiReview.issues.some(issue => issue.category === 'dynamic-api'))
    pending.push({ reason: 'review-dynamic-api' });
  if (required && !available) {
    const issues = available === null ? pending : blocked;
    issues.push({ reason: 'custom-filter', host });
  }
  if (android && pages?.length > limits.lastPage - limits.firstPage + 1)
    blocked.push({ reason: 'page-count', count: pages.length });
  // The Web limit counts different pictures in a single frame, never all the files in a project.
  if (!android && pages?.length > limits.maxImagesPerFrame)
    pending.push({ reason: 'check-simultaneous-pages', count: pages.length });

  const display =
    apiReview?.displayHints &&
    displayPlan(apiReview.displayHints, android ? undefined : bundle?.features.display, pending, android, pages);
  let largest;
  for (const { path, width, height, png, ktx2 } of pages ?? []) {
    if (
      android &&
      (!png || !path.endsWith('.png') || !path.split('/').every(s => /^[A-Za-z0-9_][A-Za-z0-9._-]*$/.test(s)))
    )
      blocked.push({ reason: 'legacy-android-png-binding', path });
    if (!android && ktx2 && bundle && !bundle.features.ktx2) blocked.push({ reason: 'ktx2', path });
    if (!width || !height) {
      pending.push({ reason: 'unknown-picture-size', path });
      continue;
    }
    const pixels = width * height;
    if (!largest || pixels > largest.pixels) largest = { path, width, height, pixels };
    if (width > limits.maxEdge || height > limits.maxEdge || (limits.maxPixels && pixels > limits.maxPixels))
      blocked.push({ reason: 'page-size', path, width, height });
  }
  return {
    host,
    status: blocked.length ? 'blocked' : pending.length ? 'review-required' : 'within-limits',
    ...(bundle && !android && { engine: { version, sha256: bundle.sha256 } }),
    customFilter: { required, available },
    ...(display && { display }),
    limits,
    pages: pages?.length ?? null,
    ...(largest && { largest }),
    blocked,
    pending
  };
}
