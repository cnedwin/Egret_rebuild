// SPDX-License-Identifier: Apache-2.0
// Optional Web SDK 4.x adapter. The application chooses when to open devices
// and where to render a remote video track. No tracks are acquired on join.
export async function joinWorldMedia({ sdk, authorize, kind, signal, onTrack, onRemove, onError }) {
  if (!['voice', 'live'].includes(kind) || typeof onTrack !== 'function' || typeof onError !== 'function') {
    throw new Error('INVALID_MEDIA_OPTIONS');
  }
  if (signal?.aborted) throw new Error('WORLD_CLOSED');
  const grant = await authorize(kind);
  if (signal?.aborted) throw new Error('WORLD_CLOSED');
  if (grant.kind !== kind || !grant.token || !grant.channel || !grant.uid ||
      !(kind === 'voice' ? ['speaker', 'audience'] : ['host', 'audience']).includes(grant.role)) {
    throw new Error('INVALID_MEDIA_GRANT');
  }
  const client = sdk.createClient({ mode: 'live', codec: 'vp8' });
  const local = new Map();
  const pending = new Set();
  const remote = new Map();
  const listeners = [];
  let closing;
  let renewing;
  function listen(name, fn) {
    listeners.push([name, fn]);
    client.on(name, fn);
  }
  function remove(key) {
    const item = remote.get(key);
    remote.delete(key);
    if (item?.track) {
      item.track.stop();
      onRemove?.(item.uid, item.type);
    }
  }
  function disconnect() {
    leave().catch(onError);
  }
  function leave() {
    if (!closing) closing = Promise.resolve().then(async () => {
      signal?.removeEventListener('abort', disconnect);
      for (const [name, fn] of listeners) client.off(name, fn);
      for (const track of local.values()) track.close();
      local.clear();
      try {
        for (const key of remote.keys()) remove(key);
      } finally {
        await client.leave();
      }
    });
    return closing;
  }
  async function renew() {
    if (closing) return;
    if (!renewing) renewing = (async () => {
      const next = await authorize(kind);
      if (closing) return;
      // Never reuse a connection after a membership, role or channel change.
      if (!next.token || ['uid', 'channel', 'role', 'kind', 'appId'].some(k => next[k] !== grant[k])) {
        throw new Error('MEDIA_GRANT_CHANGED');
      }
      await client.renewToken(next.token);
    })().catch(async error => {
      try { await leave(); } catch (failure) { onError(failure); }
      onError(error);
    }).finally(() => { renewing = undefined; });
    await renewing;
  }
  listen('token-privilege-will-expire', renew);
  listen('token-privilege-did-expire', () => {
    leave().then(() => onError(new Error('MEDIA_EXPIRED')), onError);
  });
  listen('user-published', async (user, type) => {
    if (closing || (type !== 'audio' && (type !== 'video' || kind !== 'live'))) return;
    const key = user.uid + '/' + type;
    if (remote.has(key)) return;
    const entry = { uid: user.uid, type };
    remote.set(key, entry);
    try {
      await client.subscribe(user, type);
      if (closing || remote.get(key) !== entry) return;
      entry.track = type === 'audio' ? user.audioTrack : user.videoTrack;
      if (!entry.track) throw new Error('REMOTE_TRACK_MISSING');
      await onTrack(entry.track, entry.uid, type);
    } catch (error) {
      if (!closing && remote.get(key) === entry) {
        remove(key);
        onError(error);
      }
    }
  });
  listen('user-unpublished', (user, type) => remove(user.uid + '/' + type));
  listen('user-left', user => {
    for (const type of ['audio', 'video']) remove(user.uid + '/' + type);
  });
  try {
    await client.setClientRole(grant.role === 'audience' ? 'audience' : 'host');
    if (signal?.aborted) throw new Error('WORLD_CLOSED');
    await client.join(grant.appId, grant.channel, grant.token, grant.uid);
    if (signal?.aborted || closing) throw new Error('WORLD_CLOSED');
    signal?.addEventListener('abort', disconnect, { once: true });
  } catch (error) {
    await leave();
    throw error;
  }

  // Ownership passes to this session only for tracks made by the supplied factory.
  async function publish(type, factory) {
    if (closing || grant.role === 'audience' || (type === 'video' && grant.role !== 'host')) {
      throw new Error('PUBLISH_FORBIDDEN');
    }
    if (pending.has(type) || local.has(type)) throw new Error('ALREADY_PUBLISHING');
    pending.add(type);
    let track;
    try {
      track = await factory();
      if (closing) throw new Error('MEDIA_CLOSED');
      await client.publish(track);
      if (closing) throw new Error('MEDIA_CLOSED');
      local.set(type, track);
    } catch (error) {
      track?.close();
      throw error;
    } finally {
      pending.delete(type);
    }
  }
  return Object.freeze({
    role: grant.role,
    microphone: () => publish('audio', () => sdk.createMicrophoneAudioTrack()),
    broadcast: mediaStreamTrack => publish('video', () => sdk.createCustomVideoTrack({ mediaStreamTrack })),
    async mute(flag = true) {
      if (!local.has('audio') || closing) throw new Error('MICROPHONE_CLOSED');
      await local.get('audio').setMuted(flag);
    },
    leave,
  });
}
