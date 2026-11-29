// SPDX-License-Identifier: Apache-2.0
import { readFile } from 'node:fs/promises';

/** The same canonical TLS origin profile is consumed by each native exporter. */
export async function readNetworkOrigins(filename) {
  const config = JSON.parse(await readFile(filename, 'utf8'));
  if (!config || Object.keys(config).length !== 2 || config.schemaVersion !== 1 ||
      !Array.isArray(config.origins) || !config.origins.length || config.origins.length > 32)
    throw new TypeError('Expected 1 to 32 secure origins in a version 1 network config.');
  return config.origins.map(input => {
    if (typeof input !== 'string') throw new TypeError('Expected an HTTPS or WSS origin.');
    const uri = new URL(input);
    if (!['https:', 'wss:'].includes(uri.protocol) || !/^[a-z0-9.:[\]-]+$/i.test(uri.host) ||
        input !== uri.origin || uri.port === '0') throw new TypeError('Use a canonical HTTPS/WSS origin without a path.');
    return uri.origin;
  });
}
