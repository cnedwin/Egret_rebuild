// SPDX-License-Identifier: Apache-2.0
// Shader variant census: compiles every shader variant the engine can build, on WebGPU and on WebGL2, in one real
// browser. The variants are enumerated in Node from the engine's own generators (tools/shader-variants/variants.mjs):
// covering designs over the World3D material flag spaces, the materials the engine makes with shader hooks, and every
// post-processing, sky, mipmap, depth-resolve and shared 2D shader whole. Each WGSL module goes through
// createShaderModule, getCompilationInfo and a validation error scope, and each of its render pipelines through
// createRenderPipelineAsync with the layout the engine gives it; each GLSL program is compiled, linked and drawn once.
// Every WGSL module is also read by the headless lint. The report states each variant's flags and what the browser
// said of it. A census is not pixel, performance or device acceptance: it shows that the variants compile here.
//
// Usage: node tools/verify-shader-variants.mjs --playwright <installed-playwright-module> --output <new-directory>
//        [--channel msedge]
// The browser is launched headed with its default flags. Exit 0 only when every variant passed.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { canonicalTextBytes, fingerprintFile } from './lib/file-identity.mjs';
import { checkPlaywrightPackages, isAllowedNode, NODE_RULE } from './lib/tool-versions.mjs';
import { GENERATOR_MODULES, loadShaderGenerators } from './shader-variants/sources.mjs';
import { enumerateShaderVariants } from './shader-variants/variants.mjs';
import { lintWgsl } from './shader-variants/wgsl-lint.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
/** How long the page may take to compile everything; within the five minutes tools/browser-verify.mjs allows. */
const PAGE_TIMEOUT_MS = 4 * 60 * 1000;
/** The files whose bytes the census depends on; they must not change while it runs. */
export const CENSUS_INPUTS = Object.freeze([
  'tools/verify-shader-variants.mjs',
  'tools/shader-variants/census-page.mjs',
  'tools/shader-variants/design.mjs',
  'tools/shader-variants/extensions.mjs',
  'tools/shader-variants/page.html',
  'tools/shader-variants/sources.mjs',
  'tools/shader-variants/test-extension.mjs',
  'tools/shader-variants/variants.mjs',
  'tools/shader-variants/wgsl-lint.mjs',
  ...Object.values(GENERATOR_MODULES)
]);

const sha256 = text => createHash('sha256').update(text).digest('hex');
const fileName = id => id.replace(/[^A-Za-z0-9._-]+/g, '_');

export function parseCensusOptions(args) {
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i];
    if (
      !['--playwright', '--output', '--channel'].includes(key) ||
      !args[i + 1] ||
      Object.hasOwn(options, key.slice(2))
    )
      throw new TypeError(
        'Usage: node tools/verify-shader-variants.mjs --playwright <installed-playwright-module> --output <new-directory> [--channel msedge]'
      );
    options[key.slice(2)] = args[i + 1];
  }
  if (!options.playwright || !options.output) throw new TypeError('--playwright and --output are required');
  return options;
}

async function run(args) {
  const options = parseCensusOptions(args);
  if (!isAllowedNode(process.version))
    throw new Error('Node ' + NODE_RULE + ' is required; this is ' + process.version);
  const output = path.resolve(options.output);
  if (fs.existsSync(output)) throw new Error('The output directory must not exist yet: ' + output);
  const installed = path.resolve(options.playwright);
  const require = createRequire(path.join(installed, 'package.json'));
  const playwrightMeta = JSON.parse(fs.readFileSync(path.join(installed, 'package.json'), 'utf8'));
  const coreMeta = JSON.parse(
    fs.readFileSync(path.join(path.dirname(require.resolve('playwright-core/package.json')), 'package.json'), 'utf8')
  );
  const playwright = checkPlaywrightPackages(playwrightMeta, coreMeta);
  const { chromium } = require(installed);
  const pins = CENSUS_INPUTS.map(file => fingerprintFile(root, file));

  // Enumerate and lint in Node.
  const generators = await loadShaderGenerators();
  const enumerated = enumerateShaderVariants(generators);
  const lint = enumerated.webgpu.map(variant => ({ id: variant.id, findings: lintWgsl(variant.code) }));
  const served = JSON.stringify({
    layouts: enumerated.layouts,
    webgpu: enumerated.webgpu.map(({ id, code, pipelines }) => ({ id, code, pipelines })),
    webgl2: enumerated.webgl2.map(({ id, vertex, fragment }) => ({ id, vertex, fragment }))
  });

  // Serve the page, its script and the variants, nothing else.
  const requests = [];
  const pages = new Map([
    ['/tools/shader-variants/page.html', 'text/html; charset=utf-8'],
    ['/tools/shader-variants/census-page.mjs', 'text/javascript; charset=utf-8']
  ]);
  const server = http.createServer((request, response) => {
    const url = new URL(request.url, 'http://127.0.0.1').pathname;
    const send = (status, type, body) => {
      requests.push({ method: request.method, path: url, status });
      response.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
      response.end(body);
    };
    if (request.method !== 'GET') send(405, 'text/plain', 'Not allowed');
    else if (url === '/variants.json') send(200, 'application/json', served);
    else if (pages.has(url)) send(200, pages.get(url), fs.readFileSync(path.join(root, url.slice(1))));
    else send(404, 'text/plain', 'Not served');
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const consoleMessages = [],
    pageErrors = [];
  let browser,
    browserVersion = '',
    page,
    census,
    failure = null,
    browserClosed = false,
    serverClosed = false;
  const started = Date.now();
  try {
    browser = await chromium.launch({ ...(options.channel ? { channel: options.channel } : {}), headless: false });
    browserVersion = browser.version();
    page = await browser.newPage();
    page.on('console', message => consoleMessages.push({ type: message.type(), text: message.text().slice(0, 2000) }));
    page.on('pageerror', error => pageErrors.push(String(error?.stack ?? error).slice(0, 2000)));
    await page.goto('http://127.0.0.1:' + server.address().port + '/tools/shader-variants/page.html');
    await page.waitForFunction(() => globalThis.__shaderCensus !== undefined, null, { timeout: PAGE_TIMEOUT_MS });
    census = await page.evaluate(() => globalThis.__shaderCensus);
    if (census.failure) failure = census.failure;
  } catch (error) {
    failure = String(error?.stack ?? error);
  } finally {
    try {
      await browser?.close();
      browserClosed = browser !== undefined;
    } finally {
      await new Promise(resolve => server.close(resolve));
      serverClosed = true;
    }
  }

  // Join what the browser said with what was asked of it.
  fs.mkdirSync(output, { recursive: true });
  const write = (name, text) => fs.writeFileSync(path.join(output, name), canonicalTextBytes(text));
  const failures = [];
  const join = (backend, variants, results) =>
    variants.map((variant, index) => {
      const result = results?.[index];
      const entry = {
        id: variant.id,
        group: variant.group,
        how: variant.how,
        flags: variant.flags,
        ...(variant.also.length ? { sameSourceAs: variant.also } : {}),
        ...(backend === 'webgpu'
          ? { sha256: sha256(variant.code), pipelines: variant.pipelines.length }
          : { vertexSha256: sha256(variant.vertex), fragmentSha256: sha256(variant.fragment) }),
        status: result?.id === variant.id ? result.status : 'missing',
        ...(result?.id === variant.id ? { result: { ...result, id: undefined, status: undefined } } : {})
      };
      if (entry.status !== 'pass') {
        failures.push({ backend, id: variant.id, flags: variant.flags, status: entry.status, result: entry.result });
        fs.mkdirSync(path.join(output, 'failures'), { recursive: true });
        if (backend === 'webgpu')
          write(path.join('failures', 'webgpu-' + fileName(variant.id) + '.wgsl'), variant.code);
        else {
          write(path.join('failures', 'webgl2-' + fileName(variant.id) + '.vert'), variant.vertex);
          write(path.join('failures', 'webgl2-' + fileName(variant.id) + '.frag'), variant.fragment);
        }
      }
      return entry;
    });
  const webgpu = join('webgpu', enumerated.webgpu, census?.webgpu?.results),
    webgl2 = join('webgl2', enumerated.webgl2, census?.webgl2?.results);
  const lintFindings = lint.filter(row => row.findings.length);
  for (const row of lintFindings) failures.push({ backend: 'wgsl-lint', id: row.id, findings: row.findings });
  const stable = pins.every(pin => JSON.stringify(fingerprintFile(root, pin.path)) === JSON.stringify(pin));
  const count = (rows, status) => rows.filter(row => row.status === status).length;
  const complete =
    !failure &&
    census?.webgpu?.available === true &&
    census?.webgl2?.available === true &&
    census.webgpu.results.length === enumerated.webgpu.length &&
    census.webgl2.results.length === enumerated.webgl2.length &&
    census.webgpu.lost === null &&
    census.webgl2.contextLost === false &&
    stable &&
    browserClosed &&
    serverClosed;
  const passed =
    complete &&
    failures.length === 0 &&
    census.webgpu.uncaptured.length === 0 &&
    pageErrors.length === 0 &&
    census.webgpu.adapter.isFallbackAdapter !== true;
  const report = {
    schemaVersion: 1,
    status: passed ? 'PASS' : complete ? 'FAIL' : 'INCOMPLETE',
    node: process.version,
    playwright,
    browser: browserVersion,
    launch: { channel: options.channel ?? null, headless: false, additionalFlags: [] },
    started: new Date(started).toISOString(),
    milliseconds: Date.now() - started,
    failure,
    environment: census
      ? {
          userAgent: census.userAgent,
          webgpu: census.webgpu && {
            adapter: census.webgpu.adapter,
            canvasFormat: census.webgpu.canvasFormat,
            requiredFeatures: census.webgpu.requiredFeatures,
            limits: census.webgpu.limits
          },
          webgl2: census.webgl2 && {
            vendor: census.webgl2.vendor,
            renderer: census.webgl2.renderer,
            version: census.webgl2.version,
            shadingLanguage: census.webgl2.shadingLanguage,
            parallelCompile: census.webgl2.parallelCompile,
            limits: census.webgl2.limits
          }
        }
      : null,
    design: enumerated.design,
    counts: {
      webgpu: {
        modules: webgpu.length,
        pipelines: enumerated.webgpu.reduce((n, variant) => n + variant.pipelines.length, 0),
        passed: count(webgpu, 'pass'),
        failed: count(webgpu, 'fail'),
        missing: count(webgpu, 'missing')
      },
      webgl2: {
        programs: webgl2.length,
        passed: count(webgl2, 'pass'),
        failed: count(webgl2, 'fail'),
        missing: count(webgl2, 'missing')
      },
      lint: { modules: lint.length, withFindings: lintFindings.length }
    },
    failures,
    uncaptured: census?.webgpu?.uncaptured ?? [],
    deviceLost: census?.webgpu?.lost ?? null,
    pageErrors,
    console: consoleMessages,
    requests,
    inputs: pins,
    identitiesStable: stable,
    browserClosed,
    serverClosed,
    limits: [
      'Compilation, linking and one draw per GLSL program on this machine and browser only.',
      'No pixels, performance, other GPUs or browsers, or variants the covering designs leave out.'
    ]
  };
  write('report.json', JSON.stringify(report, null, 2));
  write('variants.json', JSON.stringify({ schemaVersion: 1, design: enumerated.design, webgpu, webgl2 }, null, 2));
  write('lint.json', JSON.stringify(lint, null, 2));
  console.log(
    JSON.stringify(
      {
        status: report.status,
        output,
        counts: report.counts,
        failures: failures.map(row => row.backend + ' ' + row.id),
        failure
      },
      null,
      2
    )
  );
  process.exitCode = passed ? 0 : 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(process.argv.slice(2));
