// SPDX-License-Identifier: Apache-2.0
// Backend only. Deliver one result at a time. Acknowledge only after a durable
// publish receipt. The sink still needs a unique key across process restarts.
export async function forwardWorldResult({ port, realm, adminKey, publish, signal }) {
  if (!Number.isInteger(port) || port < 1 || port > 65535 ||
      typeof realm !== 'string' || !/^[a-zA-Z0-9_-]{1,24}$/.test(realm) ||
      typeof adminKey !== 'string' || adminKey.length < 32 || typeof publish !== 'function') {
    throw new Error('INVALID_RELAY_CONFIG');
  }
  const deadline = AbortSignal.timeout(4000);
  const stop = signal ? AbortSignal.any([signal, deadline]) : deadline;
  async function request(body) {
    const response = await fetch('http://127.0.0.1:' + port + '/world/v1/durable', {
      method: 'POST', redirect: 'error', signal: stop,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + adminKey },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('DELIVERY_' + response.status);
    return response.json();
  }
  const item = await request({ op: 'pull' });
  if (item === null) return false;
  stop.throwIfAborted();
  if (item.id !== item.payload.encounter || item.payload.realm !== realm) throw new Error('WRONG_ENCOUNTER');
  const controller = new Promise((_, reject) => {
    stop.addEventListener('abort', () => reject(stop.reason), { once: true });
  });
  const result = await Promise.race([
    controller,
    publish({ key: realm + '/' + item.id, value: item.payload, attempt: item.attempt, signal: stop }),
  ]);
  if (result !== true) throw new Error('PUBLISH_UNCONFIRMED');
  await request({ op: 'ack', id: item.id, lease: item.lease });
  return true;
}
