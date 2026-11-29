// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from './common.mjs';
import { projectFacade } from './packages.mjs';
import { canvasText, textEntries } from './text.mjs';
// WC1 adds one explicit value and no named type surface. Keep old entry guards
// and their refusal precedence; this leaf is never a default or Canvas-host port.
if (
  JSON.stringify(Object.keys(canvasText)) !== JSON.stringify(['createCanvasTextRasterProvider']) ||
  typeof canvasText.createCanvasTextRasterProvider !== 'function'
)
  throw new Error('web/text: exact Canvas text runtime surface mismatch');
const canvasTextStrip = raw =>
  raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/[^\n]*/g, '')
    .trim();
const canvasTextDeclaration = canvasTextStrip(
  readFileSync(path.join(root, 'packages/engine/dist/web/text.d.ts'), 'utf8')
);
if (
  !/^export\s*\{\s*createCanvasTextRasterProvider\s*\}\s*from\s*['"]\.\/text\/CanvasTextRasterProvider\.js['"];?$/.test(
    canvasTextDeclaration
  )
)
  throw new Error('web/text: exact Canvas text declaration surface mismatch');
const canvasProviderDeclaration = canvasTextStrip(
  readFileSync(path.join(root, 'packages/engine/dist/web/text/CanvasTextRasterProvider.d.ts'), 'utf8')
);
if (
  !/^import\s+type\s*\{\s*TextRasterProvider\s*\}\s*from\s*['"]@egret\/engine\/text['"];\s*import\s+type\s*\{\s*CanvasWorkSchedule\s*\}\s*from\s*['"]\.\/browserTextWork\.js['"];\s*export\s+interface\s+CanvasTextRasterProviderOptions\s*\{\s*readonly\s+schedule\?\s*:\s*CanvasWorkSchedule\s*;\s*readonly\s+compatibility\?\s*:\s*['"]game-labels['"]\s*;\s*\}\s*export\s+declare\s+function\s+createCanvasTextRasterProvider\s*\(\s*options\?\s*:\s*CanvasTextRasterProviderOptions\s*\)\s*:\s*TextRasterProvider\s*;$/.test(
    canvasProviderDeclaration
  )
)
  throw new Error('web/text: exact Canvas text factory declaration mismatch');
for (const [entry, values, emittedEntry] of [
  ...textEntries,
  ['project', projectFacade, 'packages/project/dist/index']
]) {
  if (entry === 'engine/web/text') continue;
  const code =
    readFileSync(path.join(root, emittedEntry + '.d.ts'), 'utf8') +
    '\n' +
    readFileSync(path.join(root, emittedEntry + '.js'), 'utf8');
  if (
    'createCanvasTextRasterProvider' in values ||
    /\b(?:createCanvasTextRasterProvider|CanvasTextRasterProvider)\b/.test(code) ||
    /['"][^'"]*\/web\/text\.js['"]/.test(code)
  )
    throw new Error(`${entry}: explicit-only Canvas text port leaked`);
}
// Source, runtime emission and declarations share the exact opt-in boundary.
for (const suffix of [
  'web/text/CanvasTextRasterProvider.ts',
  'web/text.ts',
  'dist/web/text/CanvasTextRasterProvider.js',
  'dist/web/text.js',
  'dist/web/text/CanvasTextRasterProvider.d.ts',
  'dist/web/text.d.ts'
]) {
  const file = 'packages/engine/' + suffix,
    code = canvasTextStrip(readFileSync(path.join(root, file), 'utf8'));
  if (
    /\b(?:FontFace|OffscreenCanvas|fetch|setTimeout|clearTimeout|setInterval|clearInterval|requestAnimationFrame|cancelAnimationFrame)\b|\.fonts\s*\.\s*(?:load|ready|add|delete|clear)\b|\baddEventListener\b/.test(
      code
    )
  )
    throw new Error(`${file}: Canvas text hidden work or font ownership`);
  if (
    /['"][^'"]*(?:runtime\/text|\/text\/(?:TextRasterCache|request|plan|budget|types)|\.\.\/text|textField)\.js['"]/.test(
      code
    )
  )
    throw new Error(`${file}: Canvas text private/value text dependency`);
}
// Import itself is inert in the ordinary Node checker; only the explicit factory
// reports environment unavailability. This is not native Canvas verification.
let canvasTextUnavailable;
try {
  canvasText.createCanvasTextRasterProvider();
} catch (error) {
  canvasTextUnavailable = error;
}
if (canvasTextUnavailable?.code !== 'WEB_TEXT_UNAVAILABLE')
  throw new Error('web/text: nonbrowser factory must be unavailable');
