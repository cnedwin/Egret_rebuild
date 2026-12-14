// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { createAppleGameCloud } from '../cloud-native.mjs';

const url = 'https://play.example.org/lobby';
const token = 'c'.repeat(32);
const nonce = 'b'.repeat(64);
const state = 'd'.repeat(64);
const loginCode = 'e'.repeat(64);
const account = { appAccountToken: '55710f92-d856-4589-bad2-984fb71cddbf', environment: 'Sandbox', products: ['coin'] };
const jws = 'a'.repeat(20000) + '.body.signature';
const transaction = { transactionID: '326579', productID: 'coin', jws };
const receipt = { transactionID: transaction.transactionID, originalTransactionID: '326579', productID: 'coin',
  active: true, granted: true, finish: true, environment: 'Sandbox', expiresDate: null };

function game(t) {
  const events = [];
  const routes = {
    login: () => ({ playerId: 'test', session: token, expiresAt: 650, rooms: [] }),
    'apple/start': () => ({ nonce, state, expiresAt: 100 }),
    'apple/finish': () => ({ loginCode, expiresAt: 120 }),
    'apple/account': () => ({ deletionURL: 'https://play.example.org/account/delete' }),
    claimLogin: () => routes.login(),
    logout: () => ({ ok: true }),
    'storekit/account': () => account,
    'storekit/confirm': () => receipt,
    'storekit/entitlements': () => ({ environment: 'Sandbox', entitlements: [], balances: { coin: 3 } }),
    'storekit/consume': () => ({ productID: 'coin', spent: true, balance: 2 })
  };
  const handlers = {
    signIn: () => ({ state, authorizationCode: 'private', identityToken: 'sensitive' }),
    purchase: () => ({ status: 'purchased', transaction }),
    unfinished: () => ({ transactions: [transaction] }),
    restore: () => ({ ok: true }),
    currentEntitlements: () => ({ transactions: [] }),
    finish: () => ({ ok: true })
  };
  const network = { async request(address, req) {
    const action = address.slice(url.length + 1);
    const body = JSON.parse(new TextDecoder().decode(req.bytes));
    const data = await routes[action](body);
    events.push([action, body, req.headers?.authorization]);
    if (data === 403) return { status: 403 };
    if (data === null) return { status: 503 };
    return { status: 200, bytes: new TextEncoder().encode(JSON.stringify(data)) };
  } };
  const host = { async call(name, input) {
    events.push([name, input]);
    return handlers[input.operation](input);
  } };
  const cloud = createAppleGameCloud({ network, host, sharedGameCapabilities: ['host.signInWithApple', 'host.storeKit'] }, { url });
  t.after(() => cloud.dispose());
  return { events, handlers, routes, cloud, apple: cloud.apple };
}

test('only EGS receives Apple authorization, a one-time login claim and the private bearer', async t => {
  const { cloud, apple, events, routes } = game(t);
  const player = await apple.signIn();
  assert.equal(player.playerId, 'test');
  assert.deepEqual(events.map(e => e[0]), ['apple/start', 'egret.signInWithApple', 'apple/finish', 'claimLogin']);
  assert.deepEqual(events[1][1], { operation: 'signIn', state, nonce });
  assert.equal(events[0][2], undefined);
  assert.equal(events[2][2], undefined);
  assert.equal(events[3][2], 'Bearer ' + loginCode);
  assert.equal(JSON.stringify(player).includes(token), false);
  assert.equal((await apple.account()).deletionURL, 'https://play.example.org/account/delete');
  assert.equal(events.at(-1)[2], 'Bearer ' + token);
  routes['apple/finish'] = () => ({ revoked: true });
  await apple.revoke();
  await assert.rejects(cloud.readSave(0), { code: 'CLOUD_UNAUTHORIZED' });
});

test('cancelling the final login claim leaves no session', async t => {
  const { apple, routes } = game(t);
  const controller = new AbortController();
  routes.claimLogin = () => { controller.abort(); return routes.login(); };
  await assert.rejects(apple.signIn(controller.signal), { code: 'CLOUD_CANCELLED' });
  await assert.rejects(apple.account(), { code: 'CLOUD_UNAUTHORIZED' });
});

test('a different Apple account is refused before revocation and leaves the active player signed in', async t => {
  const { apple, routes, events } = game(t);
  await apple.signIn();
  routes['apple/finish'] = () => 403;
  await assert.rejects(apple.revoke(), { code: 'CLOUD_FORBIDDEN' });
  assert.ok(await apple.account());
  assert.equal(events.at(-1)[2], 'Bearer ' + token);
  routes['apple/finish'] = () => ({ revoked: true });
  await apple.revoke();
  await assert.rejects(apple.account(), { code: 'CLOUD_UNAUTHORIZED' });
});

test('a lost revocation reply retires only the session used for revocation', async t => {
  const { apple, routes, cloud } = game(t);
  await apple.signIn();
  routes['apple/finish'] = () => null;
  await assert.rejects(apple.revoke());
  await assert.rejects(cloud.readSave(0), { code: 'CLOUD_UNAUTHORIZED' });
  await cloud.login(loginCode);
  routes['apple/finish'] = async () => { await cloud.login(loginCode); return null; };
  await assert.rejects(apple.revoke(), { code: 'CLOUD_CANCELLED' });
  assert.ok(await apple.account());
});

test('mismatched state and switched sessions cannot redeem credentials or finish a delayed purchase', async t => {
  const { cloud, apple, events, handlers } = game(t);
  handlers.signIn = () => ({ state: nonce, identityToken: 'sensitive', authorizationCode: 'private' });
  await assert.rejects(apple.signIn());
  assert.ok(!events.some(e => e[0] === 'apple/finish'));
  await cloud.login(loginCode);
  handlers.purchase = async () => {
    await cloud.logout();
    return { status: 'purchased', transaction };
  };
  await assert.rejects(apple.purchase('coin'), { code: 'CLOUD_CANCELLED' });
  assert.ok(!events.some(e => e[0] === 'storekit/confirm'));
});

test('confirm before finishing, replay a large unfinished transaction and preserve a pending purchase', async t => {
  const { cloud, apple, events, handlers, routes } = game(t);
  await cloud.login(loginCode);
  await assert.rejects(apple.purchase('other'));
  assert.ok(!events.some(e => e[1].operation === 'purchase'));
  assert.equal((await apple.purchase('coin')).granted, true);
  assert.deepEqual(events.slice(-4).map(e => e[0]), ['storekit/account', 'egret.storeKit', 'storekit/confirm', 'egret.storeKit']);
  assert.equal(events.at(-3)[1].appAccountToken, account.appAccountToken);
  assert.equal(events.at(-2)[1].jws, jws);
  assert.deepEqual(events.at(-1)[1], { operation: 'finish', transactionID: '326579' });
  handlers.purchase = () => ({ status: 'pending' });
  assert.deepEqual(await apple.purchase('coin'), { status: 'pending' });
  routes['storekit/confirm'] = () => ({ ...receipt, granted: false });
  assert.equal((await apple.recover())[0].granted, false);
  assert.equal((await apple.restore()).balances.coin, 3);
  assert.equal((await apple.consume('coin', 1, 'action_1')).balance, 2);
});

test('restore scopes both pages to the EGS account and rechecks missing orders with EGS', async t => {
  const { apple, cloud, routes, events, handlers } = game(t);
  await cloud.login(loginCode);
  let removed = false;
  handlers.unfinished = () => ({ transactions: [{ ...transaction, productID: 'retired' }, transaction] });
  routes['storekit/entitlements'] = () => ({ environment: 'Sandbox', entitlements: removed ? [] : [receipt], balances: {} });
  routes['storekit/reconcile'] = body => {
    assert.deepEqual(body, { productID: 'coin', transactionID: transaction.transactionID });
    removed = true;
    return { ...receipt, active: false };
  };
  assert.deepEqual((await apple.restore()).entitlements, []);
  assert.equal(events.filter(e => e[0] === 'storekit/confirm').length, 1);
  assert.deepEqual(events.filter(e => ['unfinished', 'currentEntitlements'].includes(e[1].operation))
    .map(e => e[1].appAccountToken), [account.appAccountToken, account.appAccountToken]);
  await assert.rejects(apple.consume('coin', 1000001, 'spend'));
});

test('network failures, wrong receipt, store refusals and cancellation leave transactions unfinished', async t => {
  const { cloud, apple, events, routes } = game(t);
  await cloud.login(loginCode);
  for (const reply of [null, {}, { ...receipt, finish: false }, { ...receipt, transactionID: '1' },
    { ...receipt, productID: 'x' }, { ...receipt, environment: 'Production' }]) {
    routes['storekit/confirm'] = () => reply;
    await assert.rejects(apple.purchase('coin'));
  }
  const controller = new AbortController();
  controller.abort();
  const count = events.length;
  await assert.rejects(apple.purchase('coin', controller.signal));
  assert.equal(events.length, count);
  assert.ok(!events.some(e => e[1].operation === 'finish'));
});
