// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';

/** The same canonical TLS origin profile is consumed by each native exporter. */
export async function readNetworkProfile(filename) {
  const config = JSON.parse(await readFile(filename, 'utf8'));
  const legacy = config && config.schemaVersion === 1 && Object.keys(config).length === 2;
  const strict = config && config.schemaVersion === 2 && Object.keys(config).length === 3 &&
    config.webSocketRedirects === 'reject';
  if ((!legacy && !strict) ||
      !Array.isArray(config.origins) || !config.origins.length || config.origins.length > 32)
    throw new TypeError('Expected 1 to 32 secure origins and a valid network profile version/policy.');
  const origins = config.origins.map(input => {
    if (typeof input !== 'string') throw new TypeError('Expected an HTTPS or WSS origin.');
    const uri = new URL(input);
    if (!['https:', 'wss:'].includes(uri.protocol) || !/^[a-z0-9.:[\]-]+$/i.test(uri.host) ||
        input !== uri.origin || uri.port === '0') throw new TypeError('Use a canonical HTTPS/WSS origin without a path.');
    return uri.origin;
  });
  return {origins, webSocketRedirects: strict ? 'reject' : 'platform-default'};
}

export async function readNetworkOrigins(filename) {
  return (await readNetworkProfile(filename)).origins;
}
