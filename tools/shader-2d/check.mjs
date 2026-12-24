#!/usr/bin/env node
// SPDX-License-Identifier: Apache-2.0
// Checks the 2D shaders in files and, with --preview, draws them:
//
//   node tools/shader-2d/check.mjs src/shaders/dissolve.ts
//   node tools/shader-2d/check.mjs src/shaders/*.ts --json
//   node tools/shader-2d/check.mjs src/shaders/dissolve.ts --preview out --sweep progress --picture assets/hero.png
//
// The exit code is 1 when a shader has a mistake or its preview fails. See tools/shader-2d/skill/SKILL.md.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { engineFolder, readShaderFile } from './read.mjs';

const USAGE = `check.mjs <file.mjs|file.ts> ... [options]
  --json                    print the findings as JSON
  --lang en|zh              language of the findings (en)
  --engine <folder>         the @egret/engine package to use (the one the file's project installed)
  --preview <folder>        draw every shader at three moments and write pictures and preview.json there
    --backend webgl2|webgpu|both   (webgl2)
    --as material|filter    how to put it on the picture (material; filter for a shader that reads beside a pixel)
    --padding <units>       room around the picture for a filter (32)
    --picture <file>|white  the picture to put it on (a painted figure), or a white square
    --texture name=<file>   an extra picture of the shader (soft noise)
    --set name=value        a parameter: a number, 0xRRGGBB, or numbers with commas
    --sweep name            moves this parameter from its min to its max over the moments
    --at 0.5,1,1.5          the moments in seconds
    --playwright <module>   Playwright, or set EGRET_PLAYWRIGHT; else playwright or playwright-core of the project`;

const { values: options, positionals: files } = parseArgs({
  allowPositionals: true,
  options: {
    help: { type: 'boolean', short: 'h', default: false },
    json: { type: 'boolean', default: false },
    lang: { type: 'string', default: 'en' },
    engine: { type: 'string' },
    preview: { type: 'string' },
    backend: { type: 'string', default: 'webgl2' },
    as: { type: 'string', default: 'material' },
    padding: { type: 'string', default: '32' },
    picture: { type: 'string' },
    texture: { type: 'string', multiple: true, default: [] },
    set: { type: 'string', multiple: true, default: [] },
    sweep: { type: 'string' },
    at: { type: 'string', default: '0.5,1,1.5' },
    playwright: { type: 'string' }
  }
});
async function main() {
  if (options.help || files.length === 0) {
    console.log(USAGE);
    process.exitCode = options.help ? 0 : 2;
    return;
  }
  for (const [name, allowed] of [
    ['lang', ['en', 'zh']],
    ['backend', ['webgl2', 'webgpu', 'both']],
    ['as', ['material', 'filter']]
  ])
    if (!allowed.includes(options[name])) throw new Error(`--${name} is one of ${allowed.join(', ')}`);

  const reports = [];
  for (const file of files) reports.push(...(await readShaderFile(file, { engine: options.engine })));

  let preview;
  if (options.preview && reports.every(report => report.ok)) {
    const { previewShaders } = await import('./preview.mjs');
    preview = await previewShaders(reports, {
      ...options,
      output: path.resolve(options.preview),
      engine: options.engine ? path.resolve(options.engine) : engineFolder(path.dirname(path.resolve(files[0])))
    });
  }
  const wrong = reports.filter(report => !report.ok).length,
    failed = wrong > 0 || (preview?.some(one => one.problems.length > 0) ?? false);
  const result = { format: 'egret.shader2d-check/1', ok: !failed, shaders: reports, ...(preview && { preview }) };
  if (options.preview && preview) {
    fs.mkdirSync(options.preview, { recursive: true });
    fs.writeFileSync(path.join(options.preview, 'preview.json'), JSON.stringify(result, null, 2) + '\n');
  }
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else {
    const zh = options.lang === 'zh';
    for (const report of reports) {
      const { file, name } = report;
      if (report.ok) {
        const reads = [
            report.usesTime && (zh ? '时间' : 'time'),
            report.usesScreen && (zh ? '屏幕' : 'the screen')
          ].filter(Boolean),
          many = report.objectsInADraw;
        console.log(
          zh
            ? `${file}  ${name}  通过：WebGL2、WebGPU、Metal。每行 ${report.rowVectors} 格参数${many ? `，参数各不相同时一次绘制最多 ${many} 个对象` : ''}${reads.length ? `，读取${reads.join('、')}` : ''}`
            : `${file}  ${name}  OK: WebGL2, WebGPU, Metal. ${report.rowVectors} vectors of parameters${many ? `, up to ${many} objects with values of their own in a draw call` : ''}${reads.length ? `, reads ${reads.join(' and ')}` : ''}`
        );
      } else console.log(`${file}  ${name}  ${zh ? '有错' : 'has mistakes'}`);
      for (const problem of report.problems)
        console.log(
          `  ${problem.path}:${problem.line}:${problem.column}  ${problem.severity} ${problem.code}  ${problem.message[zh ? 'zh' : 'en']}${problem.within ? ` (${problem.within})` : ''}`
        );
    }
    for (const one of preview ?? []) {
      console.log(
        `${one.picture}  ${one.name} ${one.backend}: ${(one.changed * 100).toFixed(1)} % ${zh ? '的像素有变化' : 'of the pixels changed'}`
      );
      for (const problem of one.problems) console.log(`  ${problem[zh ? 'zh' : 'en']}`);
      for (const note of one.notes) console.log(`  ${note[zh ? 'zh' : 'en']}`);
    }
  }
  process.exitCode = failed ? 1 : 0;
}
main().catch(error => {
  console.error(`check.mjs: ${error.message}`);
  process.exitCode = 2;
});
