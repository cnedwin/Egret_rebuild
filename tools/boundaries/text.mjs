// SPDX-License-Identifier: Apache-2.0
import { meshEntries } from './rendering.mjs';
// T1 adds one exact explicit DOM-free entry. Every retained rule above remains.
const textPublicTypes = [
  'TextShadow',
  'TextRasterRequestInput',
  'TextSourceLine',
  'TextRasterRequest',
  'TextBounds2D',
  'TextLineMetricsInput',
  'TextPlanInput',
  'TextLineMetrics',
  'TextRasterPlacement',
  'TextRasterMetrics',
  'TextRasterPlan',
  'TextRasterLimits',
  'TextMeasureContext',
  'TextRasterContext',
  'TextRasterProvider',
  'TextRasterCacheOptions',
  'TextRasterAcquireOptions',
  'PreparedTextRaster',
  'TextRasterCacheStatus',
  'TextRasterCache'
];
const textPrivate = [
  'registerAssetManagerOwner',
  'requireAssetManagerOwner',
  'beginTextCacheCreation',
  'commitTextCacheLifetime',
  'markAssetManagerOwnerClosed',
  'closeOwnedTextCache',
  'observeAssetLeaseRetirement',
  'TextValueInvocation',
  'TextValueFailureCode',
  'TextValueFailure',
  'TextRasterRequestSnapshot',
  'TextRasterRequestSummary',
  'createTextValueInvocation',
  'closeTextValueInvocation',
  'createTextValueFailure',
  'takeTextValueFailure',
  'snapshotTextRasterRequest',
  'summarizeTextRasterRequest',
  'createOwnedTextRasterRequest',
  'isOwnedTextRasterRequest',
  'requireOwnedTextRasterRequest',
  'matchesTextRasterRequestSummary',
  'TextRasterPlanIssuer',
  'createTextRasterPlanIssuer',
  'closeTextRasterPlanIssuer',
  'readIssuedTextRasterPlan',
  'requireIssuedTextRasterPlan',
  'TextBudgetLimits',
  'TextBudgetCounters',
  'TextBudgetDelta',
  'TextBudgetFailure',
  'TextBudget',
  'TEXT_BUDGET_DEFAULTS',
  'TEXT_BUDGET_MINIMA',
  'requestBrand',
  'planBrand',
  'cacheBrand',
  'registerTextFieldEngine',
  'requireTextFieldEngine',
  'TextFieldEnginePort',
  'createTextFieldLeaf',
  'TextFieldLeaf',
  'TextFieldCachePort',
  'createTextFieldRequestInput',
  'TextFieldCommittedDisplay',
  'TextFieldDisplayState',
  'hasTextFieldState',
  'readTextFieldState',
  'writeTextFieldState',
  'assertTextFieldScope'
];
const runtimeText = await import('@egret/runtime/text');
const engineText = await import('@egret/engine/text');
const canvasText = await import('@egret/engine/web/text');
const textEntries = [
  ...meshEntries,
  ['runtime/text', runtimeText, 'packages/runtime/dist/text/index'],
  ['engine/text', engineText, 'packages/engine/dist/text'],
  ['engine/web/text', canvasText, 'packages/engine/dist/web/text']
];

export { canvasText, engineText, runtimeText, textEntries, textPrivate, textPublicTypes };
