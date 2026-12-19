// SPDX-License-Identifier: Apache-2.0
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { localEnvironment } from './preview.mjs';

const execute = promisify(execFile);
export const templates = Object.freeze(['buzzer', 'dribble', 'firefly', 'quest']);
export class CapabilitiesError extends Error {}

// Wing never probes. Only local status codes and their matching v1 actions may cross stdio.
const localSteps = new Map([
  ['featureMissing', 'buildModelHttp'], ['unconfigured', 'configureRole'],
  ['invalid', 'checkSettings'], ['ready', 'probeExplicitly']
]);

function check(condition) {
  if (!condition) throw new CapabilitiesError('EGS_CAPABILITIES_INVALID');
}

function role(value, modelHttp) {
  check(typeof value?.configured === 'boolean' && typeof value.supported === 'boolean');
  const { configured, status, next, supported } = value;
  check(localSteps.has(status) && next === (supported ? localSteps.get(status) : 'chooseSupportedTemplate'));
  check((status === 'featureMissing') === !modelHttp);
  if (status === 'ready') check(configured);
  if (status === 'unconfigured') check(!configured);
  return { configured, status, next, supported };
}

// An explicit empty setting is invalid. Dropping it only on creation would
// let a blocked preflight turn into a real request without credentials.
export function authorEnvironment() {
  const env = localEnvironment();
  for (const key of ['EGS_AUTHOR_URL', 'EGS_AUTHOR_MODEL', 'EGS_AUTHOR_KEY']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  return env;
}

/** Local configuration only. No project, author input or provider probe is accepted. */
export async function readCapabilities(binary, template) {
  const args = ['capabilities'];
  if (template !== undefined) {
    if (!templates.includes(template)) throw new CapabilitiesError('EGS_INVALID_ARGUMENT');
    args.push('--template', template);
  }
  // Scope both roles to this trusted child only. Never extend the play or creation environment.
  const env = authorEnvironment();
  for (const key of ['EGS_BOT_URL', 'EGS_BOT_MODEL', 'EGS_BOT_KEY', 'EGS_BOT_SEAT']) {
    if (process.env[key] !== undefined) env[key] = process.env[key];
  }
  let stdout;
  try {
    ({ stdout } = await execute(binary, args, { env, timeout: 5000, maxBuffer: 16384, windowsHide: true }));
  } catch {
    throw new CapabilitiesError('EGS_CAPABILITIES_UNAVAILABLE');
  }
  let doc;
  try { doc = JSON.parse(stdout); }
  catch {
    // Parser diagnostics can contain excerpts of the private response.
    throw new CapabilitiesError('EGS_CAPABILITIES_INVALID');
  }
  check(doc?.version === 1 && typeof doc.modelHttp === 'boolean' && doc.template === (template ?? null));
  const author = role(doc.author, doc.modelHttp);
  const bot = role(doc.bot, doc.modelHttp);
  check(['offline', 'online', 'blocked'].includes(doc.description));
  check((doc.description === 'online') === (author.status === 'ready'));
  check((doc.description === 'offline') === (env.EGS_AUTHOR_URL === undefined));
  return { version: 1, modelHttp: doc.modelHttp, template: doc.template, description: doc.description, author, bot };
}
