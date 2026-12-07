import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { buyBook, buySeal, quoteBook, quoteMaterial, quoteSeal, stockShelf } from '../src/market.ts';
import { beginRun, chooseTurn, discardSelected, enterShop, leaveShop, moveCard, moveSeal, restore,
  scoreCards, submitSelected, toggleCard } from '../src/rules.ts';
import { state } from '../src/state.ts';
import { loadTestTables } from './catalog.ts';

loadTestTables();

function clearSeat() {
  while (state.phase === 'table') {
    const {action, ids} = chooseTurn();
    if (action === 'play') ids.forEach((id,index) => moveCard(id,index));
    ids.forEach(id => assert.ok(toggleCard(id)));
    if (action === 'play') assert.ok(submitSelected());
    else assert.ok(discardSelected());
  }
  assert.ok(enterShop());
}

test('the first two published stalls stay fixed; later booths draw two distinct unowned seals', () => {
  const first = ['s03','s09','gold','p04'];
  const second = ['s10','s12','wick','p04'];
  const owned = ['s01','s02','s03','s09','s10'];
  const shelves = new Set<string>();
  for (let seed = 1; seed <= 12; seed++) {
    assert.deepEqual(stockShelf(seed,0,owned).map(row => row.itemId),first);
    assert.deepEqual(stockShelf(seed,1,owned).map(row => row.itemId),second);
    const shelf = stockShelf(seed,2,owned);
    assert.deepEqual(stockShelf(seed,2,[...owned].reverse()),shelf);
    const ids = shelf.slice(0,2).map(row => row.itemId);
    assert.equal(new Set(ids).size,2);
    assert.ok(ids.every(id => !owned.includes(id)));
    shelves.add(ids.join(','));
  }
  assert.ok(shelves.size > 1);
});

test('award 6 to the original 3, preview 240, pay 5 once; a four-coin balance still buys a craft but cannot pay for a book', () => {
  beginRun(92);
  assert.equal(quoteSeal('seal1').reason,'closed');
  const shelf = structuredClone(state.shopOffers);
  clearSeat();
  assert.deepEqual(state.shopOffers,shelf);
  assert.equal(state.feeBalance,9);
  const before = structuredClone(state);
  const quote = quoteSeal('seal1');
  assert.equal(quote.price,5);
  assert.equal(scoreCards(state.lastBill!.cardIds,quote.sealOrder)!.total,240);
  assert.deepEqual(state,before);
  assert.ok(buySeal('seal1'));
  assert.equal(state.feeBalance,4);
  assert.deepEqual(state.sealOrder,['s01','s02','s03']);
  assert.deepEqual(state.purchases,[{encounterIndex:0,slot:'seal1',itemId:'s03',price:5,replacedId:null}]);
  const purchased = structuredClone(state);
  const slots = ['seal1','seal2','material','book'] as const;
  assert.deepEqual(slots.map(slot => quoteSeal(slot).reason),
    ['sold','shortFunds','badSlot','badSlot']);
  assert.ok(quoteMaterial('spring2').ok);
  assert.equal(quoteBook().reason,'shortFunds');
  assert.equal(buyBook(),false);
  for (const slot of slots) assert.equal(buySeal(slot),false);
  assert.deepEqual(state,purchased);
  assert.ok(moveSeal('s02',0));
  assert.equal(scoreCards(state.lastBill!.cardIds)!.total,180);
  assert.equal(moveCard(state.hand[0],1),false);
  assert.ok(restore(structuredClone(state)));
  assert.equal(leaveShop(),'table');
  assert.deepEqual(state.hostSample!.sealOrder,['s02','s01','s03']);
  assert.equal(state.feeBalance,4);
  assert.equal(state.purchases.length,1);
});

test('five-seal case requires an explicit replacement and preserves the other positions, debit and receipt on resume', () => {
  beginRun(109);
  let replaced = false;
  while (state.phase === 'table' && !replaced) {
    clearSeat();
    const seals = state.shopOffers.slice(0,2).sort((a,b) => a.price - b.price);
    for (const offer of seals) {
      if (offer.price > state.feeBalance) continue;
      if (state.sealOrder.length < data.runRules[0].maxSeals) {
        assert.ok(buySeal(offer.slot));
        continue;
      }
      const before = structuredClone(state);
      assert.equal(quoteSeal(offer.slot).reason,'chooseOld');
      for (const i of [undefined,-1,5,1.5]) assert.equal(buySeal(offer.slot,i),false);
      assert.deepEqual(state,before);
      const index = 2;
      const expected = [...before.sealOrder];
      expected[index] = offer.itemId;
      assert.deepEqual(quoteSeal(offer.slot,index).sealOrder,expected);
      assert.ok(buySeal(offer.slot,index));
      assert.deepEqual(state.sealOrder,expected);
      assert.equal(state.feeBalance,before.feeBalance-offer.price);
      assert.equal(state.purchases.at(-1)!.replacedId,before.sealOrder[index]);
      const after = structuredClone(state);
      beginRun(5);
      assert.ok(restore(after));
      assert.deepEqual(state,after);
      assert.equal(buySeal(offer.slot,index),false);
      replaced = true;
      break;
    }
    if (!replaced) leaveShop();
  }
  assert.ok(replaced);
});

test('published shelf and receipts keep their exact prices and IDs when later editions add and reorder seals', () => {
  beginRun(11);
  clearSeat();
  assert.ok(buySeal('seal1'));
  leaveShop();
  clearSeat();
  leaveShop();
  clearSeat();
  assert.ok(buySeal('seal1'));
  const snapshot = structuredClone(state);
  try {
    loadTestTables(tables => {
      const seals = tables.seals.rows;
      seals.reverse();
      seals.unshift({...seals[0],id:'s31',slot:'seal-s31',zh:'竹窗',en:'Bamboo Window'});
      for (const price of tables.prices.rows) price.amount = Number(price.amount) + 25;
    });
    assert.ok(restore(snapshot));
    assert.deepEqual(state,snapshot);
    assert.equal(quoteSeal('seal1').reason,'sold');
    const price = snapshot.shopOffers[1].price;
    assert.equal(quoteSeal('seal2').price,price);
    assert.ok(buySeal('seal2'));
    assert.equal(state.feeBalance,snapshot.feeBalance - price);
    assert.ok(restore(structuredClone(state)));
    leaveShop();
    assert.ok(state.shopOffers.every(offer => offer.price >= 25));
  } finally {
    loadTestTables();
  }
});
