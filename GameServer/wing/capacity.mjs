// SPDX-License-Identifier: Apache-2.0
import { get } from 'node:http';

export class CapacityError extends Error {}

function check(condition) {
  if (!condition) throw new CapacityError('EGS_CAPACITY_INVALID');
}

function counters(source, fields, optional = []) {
  const present = optional.filter(field => Object.hasOwn(source, field));
  return Object.fromEntries([...fields, ...present].map(field => {
    const value = source[field];
    check(Number.isSafeInteger(value) && value >= 0);
    return [field, value];
  }));
}

const quotaFields = ['used', 'limit', 'remaining', 'rejected'];

function quota(source, limit, reason) {
  check(source && typeof source === 'object' && !Array.isArray(source));
  const values = counters(source, quotaFields);
  check(values.limit === limit && values.remaining === limit - values.used);
  check(source.reason === (values.remaining === 0 ? reason : null));
  return { ...values, reason: source.reason };
}

// Older reports omit these diagnostics. Only the in-memory table has a local quota.
function layoutCapacity(node) {
  if (!Object.hasOwn(node, 'layoutCapacity')) return {};
  const data = node.layoutCapacity, storage = data?.storage;
  if (storage === 'legacy' || storage === 'postgresql') {
    check(![...quotaFields, 'reason', 'recommendation'].some(field => Object.hasOwn(data, field)));
    return { layoutCapacity: { storage } };
  }
  check(storage === 'memory' && data.recommendation === 'use_postgresql');
  return { layoutCapacity: { storage, ...quota(data, 4096, 'layout_id_limit'), recommendation: data.recommendation } };
}

// A missing flag in an older v1 report means unknown. Never turn it into a false health signal.
function flag(source, field) {
  if (!Object.hasOwn(source, field)) return {};
  check(typeof source[field] === 'boolean');
  return { [field]: source[field] };
}

const totals = ['activeRooms', 'connections', 'availableRooms', 'availableConnections'];
const reasons = ['capacity', 'workers', 'spare', 'steady', 'limit', 'unavailable', 'draining'];

// Never pass a raw admin document, upstream text or future private fields through stdio.
function project(doc, expectedGame) {
  check(doc?.version === 1 && Array.isArray(doc.nodes));
  if (!doc.nodes.length && doc.reason === 'unavailable') throw new CapacityError('EGS_CAPACITY_UNAVAILABLE');
  check(['buzzer', 'dribble', 'firefly', 'quest'].includes(doc.game));
  check(!expectedGame || doc.game === expectedGame);
  check(typeof doc.buildHash === 'string' && /^[a-f0-9]{64}$/.test(doc.buildHash));
  check(doc.nodes.length >= 1 && doc.nodes.length <= 16);
  check(reasons.includes(doc.reason));
  const seen = new Set();
  const nodes = doc.nodes.map(node => {
    check(typeof node?.nodeId === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(node.nodeId));
    check(!seen.has(node.nodeId) && typeof node.draining === 'boolean');
    seen.add(node.nodeId);
    const metrics = counters(node, [...totals, 'roomLimit', 'connectionLimit', 'queuedMessages',
      'ruleWorkers', 'rulesBusy', 'rulesQueued'],
      ['reservedRooms', 'rejected', 'ruleCalls', 'ruleFailures', 'ruleLatencyUs', 'ruleMaxLatencyUs']);
    return { nodeId: node.nodeId, ...metrics, draining: node.draining, ...flag(node, 'ready'), ...layoutCapacity(node) };
  });
  const metrics = counters(doc, [...totals, 'estimatedRooms', 'recommendedNodes', 'desiredNodes', 'maxNodes'],
    ['reservedRooms']);
  check(nodes.length <= metrics.maxNodes && metrics.maxNodes <= 16);
  for (const count of [metrics.recommendedNodes, metrics.desiredNodes]) check(count >= 1 && count <= metrics.maxNodes);
  if (Object.hasOwn(doc, 'routeCapacity')) {
    metrics.routeCapacity = quota(doc.routeCapacity, 4096 * metrics.maxNodes, 'route_limit');
  }
  return { version: 1, game: doc.game, buildHash: doc.buildHash, nodes, ...metrics, reason: doc.reason, ...flag(doc, 'auto') };
}

/** One direct loopback request. Neither the model nor a project supplies an origin, credentials or an executable. */
export async function readCapacity(expectedGame) {
  const { EGS_FLEET_PORT: port, EGS_ADMIN_KEY: key } = process.env;
  if (!port || !/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65535 || !key || !/^[!-~]{32,4096}$/.test(key)) {
    throw new CapacityError('EGS_CAPACITY_UNCONFIGURED');
  }
  try {
    // node:http does not follow redirects. A single-use connection bypasses any shared proxy agent.
    const bytes = await new Promise((resolve, reject) => {
      const request = get({
        hostname: '127.0.0.1', port: Number(port), agent: false, path: '/v1/admin/capacity',
        signal: AbortSignal.timeout(3000), headers: { Authorization: 'Bearer ' + key, Accept: 'application/json' }
      }, response => {
        if (response.statusCode !== 200) {
          response.destroy();
          reject(new CapacityError('EGS_CAPACITY_UNAVAILABLE'));
          return;
        }
        const chunks = [];
        let size = 0;
        response.on('error', reject);
        response.on('data', chunk => {
          size += chunk.length;
          if (size > 65536) {
            reject(new CapacityError('EGS_CAPACITY_INVALID'));
            response.destroy();
          } else chunks.push(chunk);
        });
        response.on('end', () => resolve(Buffer.concat(chunks)));
      });
      request.on('error', reject);
    });
    const summary = project(JSON.parse(bytes), expectedGame);
    check(!JSON.stringify(summary).includes(key));
    return summary;
  } catch (error) {
    if (error instanceof CapacityError) throw error;
    throw new CapacityError(error instanceof SyntaxError ? 'EGS_CAPACITY_INVALID' : 'EGS_CAPACITY_UNAVAILABLE');
  }
}
