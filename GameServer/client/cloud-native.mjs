// SPDX-License-Identifier: Apache-2.0
import { EgretError } from './engine.mjs';
import { createGameCloud } from './cloud.mjs';

// RSDK supplies byte requests. The ECMAScript URI codecs implement strict UTF-8
// on both native engines without browser globals or a second transport.
function encode(body, limit) {
  const text = encodeURIComponent(JSON.stringify(body));
  const bytes = new Uint8Array(Math.min(text.length, limit));
  let size = 0;
  for (let i = 0; i < text.length; i++) {
    if (size === bytes.length) return;
    if (text[i] === '%') {
      bytes[size++] = Number.parseInt(text.slice(i + 1, i + 3), 16);
      i += 2;
    } else bytes[size++] = text.charCodeAt(i);
  }
  return bytes.subarray(0, size);
}

function decode(bytes) {
  let text = '';
  for (const byte of bytes) {
    // Escape literal percent signs too, including those in a saved URI.
    text += byte < 128 && byte !== 37 ? String.fromCharCode(byte) : '%' + byte.toString(16);
  }
  return JSON.parse(decodeURIComponent(text));
}

export function createNativeGameCloud(network, options) {
  return nativeCloud(network, options);
}

function nativeCloud(network, options, bindApple) {
  if (typeof network?.request !== 'function') throw new EgretError('NATIVE_GAME_HTTP_UNAVAILABLE');
  return createGameCloud({
    url: options?.url, timeoutMs: options?.timeoutMs ?? (bindApple ? 20000 : undefined),
    createSocket: url => liveSocket(network, url),
    async request(url, token, body, signal) {
      // An Apple signed transaction contains its own certificate chain.
      const payload = encode(body, bindApple && url.endsWith('/storekit/confirm') ? 266240 : 16384);
      if (!payload) return { status: 413 };
      const { status, bytes } = await network.request(url, {
        method: 'POST', bytes: payload, contentType: 'application/json',
        ...(token !== null && { headers: { authorization: 'Bearer ' + token } }), signal
      });
      if (status !== 200 || !(bytes instanceof Uint8Array) || bytes.byteLength > 65536) return { status };
      try { return { status, data: decode(bytes) }; }
      catch { return { status }; }
    }
  }, bindApple);
}

// The redirect-free packaged network owns TLS and the origin allowlist.
// The only outbound text is the initial authentication frame.
function liveSocket(network, url) {
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let channel;
  const socket = {
    send(text) {
      if (!signal.aborted) void channel.sendText(text, signal).catch(fail);
    },
    close() {
      if (signal.aborted) return;
      lifetime.abort();
      if (channel) void channel.close().catch(() => {});
    }
  };
  function fail() {
    if (!signal.aborted) socket.onerror?.();
  }
  async function open() {
    const caps = await network.capabilities?.(signal);
    if (signal.aborted) return;
    if (caps?.webSocket !== true || caps.webSocketRedirects !== 'reject' || typeof network.connect !== 'function') {
      socket.onerror?.(new EgretError('NATIVE_GAME_WSS_UNAVAILABLE'));
      return;
    }
    channel = await network.connect(url, { allowText: true, signal });
    if (signal.aborted) return channel.close();
    socket.onopen?.();
    while (!signal.aborted) {
      const item = channel.receiveText ? await channel.receiveText(signal) : await channel.receive(signal);
      if (signal.aborted) return;
      if (item.done) { socket.onclose?.(); return; }
      socket.onmessage?.({ data: item.text });
    }
  }
  void Promise.resolve().then(open).catch(fail);
  return socket;
}

// All account and commerce traffic uses the existing allowlisted RSDK network.
// Apple credentials and signed transactions are consumed here, never in game saves.
export function createAppleGameCloud(services, options) {
  if (!services?.network || typeof services.host?.call !== 'function' || !Array.isArray(services.sharedGameCapabilities))
    throw new EgretError('NATIVE_GAME_APPLE_UNAVAILABLE');
  return nativeCloud(services.network, options, begin => {
    const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max;
    const product = value => text(value, 100) && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value);
    const transaction = value => text(value, 32) && /^[0-9]+$/.test(value);
    const challenge = value => text(value, 64) && /^[a-f0-9]{64}$/.test(value);
    const environment = value => ['Sandbox', 'Production'].includes(value);
    function require(ok, code = 'INVALID_CLOUD_RESPONSE') {
      if (!ok) throw new EgretError(code);
    }
    let busy = false;
    async function run(signal, action, anonymous = false) {
      require(!busy, 'CLOUD_BUSY');
      const scope = begin(anonymous, signal);
      const native = async (service, request) => {
        scope.active();
        require(services.sharedGameCapabilities.includes('host.' + service), 'NATIVE_GAME_APPLE_UNAVAILABLE');
        const result = await services.host.call('egret.' + service, request, signal);
        scope.active();
        require(result && typeof result === 'object');
        return result;
      };
      busy = true;
      try {
        return await action(scope, request => native('storeKit', request), native);
      } finally { busy = false; }
    }

    function identity(action, signal) {
      return run(signal, async (scope, _, native) => {
        const { state, nonce } = await scope.request('apple/start', { action });
        require(challenge(state) && challenge(nonce));
        const result = await native('signInWithApple', { operation: 'signIn', state, nonce });
        require(result.state === state && text(result.identityToken, 12288) && text(result.authorizationCode, 2048));
        const finish = () => scope.request('apple/finish', {
          state, identityToken: result.identityToken, authorizationCode: result.authorizationCode
        });
        if (action === 'login') {
          const response = await finish();
          require(challenge(response.loginCode));
          return scope.claim(response.loginCode);
        }
        try {
          require((await finish()).revoked === true);
        } catch (error) {
          // EGS rejects a mismatched identity with 403 before retiring any session.
          // An outage or lost reply can instead follow a committed revocation.
          if (error?.code !== 'CLOUD_FORBIDDEN') scope.revoked();
          throw error;
        }
        scope.revoked();
        return { revoked: true };
      }, action === 'login');
    }

    async function account(scope) {
      const data = await scope.request('storekit/account');
      require(environment(data.environment) && Array.isArray(data.products) && data.products.every(product) &&
        text(data.appAccountToken, 36) && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(data.appAccountToken));
      return data;
    }
    async function confirm(scope, store, config, record, finish) {
      require(transaction(record?.transactionID) && config.products.includes(record.productID) && text(record.jws, 262144));
      const { transactionID, productID, jws } = record;
      const receipt = await scope.request('storekit/confirm', { transactionID, productID, jws });
      require(receipt.transactionID === transactionID && receipt.productID === productID &&
        receipt.environment === config.environment && transaction(receipt.originalTransactionID) &&
        typeof receipt.active === 'boolean' && typeof receipt.granted === 'boolean' && receipt.finish === true &&
        (receipt.expiresDate === null || Number.isSafeInteger(receipt.expiresDate)));
      if (finish) require((await store({ operation: 'finish', transactionID })).ok === true);
      // Consume only the authoritative balance, even if a retry was a duplicate.
      const { active, granted, originalTransactionID, expiresDate } = receipt;
      return { productID, transactionID, originalTransactionID, expiresDate, active, granted };
    }
    async function sweep(scope, store, operation) {
      const config = await account(scope);
      const receipts = [];
      let cursor;
      const cursors = new Set();
      do {
        const page = await store({ operation, appAccountToken: config.appAccountToken, ...(cursor && { cursor }) });
        require(Array.isArray(page.transactions) && page.transactions.length <= 4);
        for (const item of page.transactions) {
          if (product(item?.productID) && !config.products.includes(item.productID)) continue;
          receipts.push(await confirm(scope, store, config, item, operation === 'unfinished'));
        }
        cursor = page.nextCursor;
        if (cursor !== undefined) {
          require(text(cursor, 64) && !cursors.has(cursor) && cursors.size < 256);
          cursors.add(cursor);
        }
      } while (cursor);
      return receipts;
    }
    async function entitlements(scope) {
      const data = await scope.request('storekit/entitlements');
      require(environment(data.environment) && Array.isArray(data.entitlements) && data.balances &&
        typeof data.balances === 'object' && !Array.isArray(data.balances) &&
        Object.entries(data.balances).every(([name, n]) => product(name) && Number.isSafeInteger(n)) &&
        data.entitlements.every(item => product(item?.productID) && transaction(item.transactionID) &&
          transaction(item.originalTransactionID) && (item.expiresDate === null || Number.isSafeInteger(item.expiresDate))));
      return data;
    }

    return Object.freeze({
      signIn: signal => identity('login', signal),
      revoke: signal => identity('revoke', signal),
      account: signal => run(signal, async scope => {
        const { deletionURL } = await scope.request('apple/account');
        require(deletionURL === null || (text(deletionURL, 2048) && /^https:\/\/[a-zA-Z0-9.-]+(?::[0-9]{1,5})?\/[^?#\s]*$/.test(deletionURL)));
        return { deletionURL };
      }),
      products: signal => run(signal, async (scope, store) => {
        const config = await account(scope);
        const { products } = await store({ operation: 'products' });
        require(Array.isArray(products));
        return products.filter(item => config.products.includes(item?.productID));
      }),
      purchase: (productID, signal) => run(signal, async (scope, store) => {
        require(product(productID), 'INVALID_PRODUCT');
        const config = await account(scope);
        require(config.products.includes(productID), 'INVALID_PRODUCT');
        const result = await store({ operation: 'purchase', productID, appAccountToken: config.appAccountToken });
        if (result.status === 'pending' || result.status === 'canceled') return { status: result.status };
        require(result.status === 'purchased' && result.transaction?.productID === productID);
        return { status: 'purchased', ...await confirm(scope, store, config, result.transaction, true) };
      }),
      recover: signal => run(signal, (scope, store) => sweep(scope, store, 'unfinished')),
      restore: signal => run(signal, async (scope, store) => {
        require((await store({ operation: 'restore' })).ok === true);
        await sweep(scope, store, 'unfinished');
        const current = await sweep(scope, store, 'currentEntitlements');
        const previous = await entitlements(scope);
        const missing = previous.entitlements.filter(item => !current.some(order =>
          order.originalTransactionID === item.originalTransactionID && order.productID === item.productID));
        // Absence on a device is not proof of a refund. Recheck with Apple through EGS.
        for (const { productID, transactionID } of missing) {
          const result = await scope.request('storekit/reconcile', { productID, transactionID });
          require(result.transactionID === transactionID && result.productID === productID &&
            result.environment === previous.environment && typeof result.active === 'boolean');
        }
        return missing.length ? entitlements(scope) : previous;
      }),
      updates: signal => run(signal, async (_, store) => {
        const { revision } = await store({ operation: 'updates' });
        require(text(revision, 64));
        return revision;
      }),
      entitlements: signal => run(signal, entitlements),
      consume: (productID, quantity, requestID, signal) => run(signal, async scope => {
        require(product(productID) && Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 1000000 &&
          text(requestID, 64) && /^[a-zA-Z0-9_-]+$/.test(requestID), 'INVALID_PURCHASE');
        const data = await scope.request('storekit/consume', { productID, quantity, requestID });
        require(data.productID === productID && typeof data.spent === 'boolean' && Number.isSafeInteger(data.balance));
        return data;
      })
    });
  });
}
