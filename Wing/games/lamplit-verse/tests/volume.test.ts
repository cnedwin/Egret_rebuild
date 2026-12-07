import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from '../src/data.ts';
import { inscribedPages } from '../src/inscriptions.ts';
import { buyBook, buyMaterial, buySeal } from '../src/market.ts';
import { scoreRecital } from '../src/recital.ts';
import { beginRun, currentEncounter, currentHost, discardSelected, enterShop, leaveShop,
  moveCard, moveSeal, preview, restore, scoreCards, submitSelected, toggleCard } from '../src/rules.ts';
import { chooseWares, multiplyLast } from '../src/shop-policy.ts';
import { chooseTableTurn } from '../src/turn-policy.ts';
import { report, state, type GameState } from '../src/state.ts';
import { legalLines } from '../src/verse.ts';
import { loadTestTables } from './catalog.ts';

function casualTurn() {
  const edict = currentEncounter().hasEdict ? currentHost().edict : undefined;
  let bestScore = -1;
  let bestIds: string[] = [];
  for (const ids of legalLines(state.hand, undefined, edict)) {
    const points = scoreCards(ids)!.total;
    if (points > bestScore) { bestScore = points; bestIds = ids; }
  }
  return { action: 'play' as const, ids: bestIds };
}

function strongTurn() {
  const turn = chooseTableTurn();
  turn.sealOrder.forEach((id, i) => moveSeal(id, i));
  if (turn.action === 'play') turn.ids.forEach((id, i) => moveCard(id, i));
  return turn;
}

function playVolume(seed: number, strategy: 'strong' | 'casual' = 'strong', beforeTurn?: () => void) {
  beginRun(seed);
  let seconds = 0, plays = 0, blooms = 0, shops = 0, earned = 0, spent = 0;
  const hosts = new Set<string>();
  const remainingPlays: number[] = [];
  const initialPurse = data.runRules[0].startingFee;
  while (state.phase !== 'end') {
    const encounter = currentEncounter();
    const host = currentHost();
    hosts.add(host.id);
    assert.equal(report().activeEdictId, encounter.hasEdict ? host.edict.operation : '');
    assert.ok(state.hostSample!.bill.total > 0);
    while (state.phase === 'table') {
      beforeTurn?.();
      const turn = strategy === 'strong' ? strongTurn() : casualTurn();
      turn.ids.forEach(id => assert.ok(toggleCard(id)));
      if (turn.action === 'discard') {
        assert.ok(discardSelected());
        seconds += 3;
      } else {
        const priorScore = state.score;
        const estimate = preview();
        const bill = submitSelected();
        assert.ok(bill);
        assert.deepEqual(bill, estimate);
        const recital = scoreRecital(bill,priorScore,state.target,encounter.bloomMultiplier);
        if (recital.initialBloom || recital.beats.some(beat => beat.bloom)) blooms++;
        seconds += 8 + recital.doneAt / 1000;
        plays++;
      }
    }
    remainingPlays.push(state.playsLeft);
    if (state.outcome === 'lost') {
      assert.equal(state.playsLeft, 0);
      assert.ok(state.score < encounter.target);
      assert.equal(enterShop(), false);
      break;
    }
    assert.equal(state.receipts.length, state.encounterIndex + 1);
    const receipt = state.receipts.at(-1)!;
    assert.equal(receipt.encounterId, encounter.id);
    assert.equal(receipt.reward, encounter.fee + Math.min(state.playsLeft, data.runRules[0].remainingPlayBonusCap));
    assert.ok(receipt.score >= encounter.target);
    earned += receipt.reward;
    assert.equal(state.feeBalance, initialPurse + earned - spent);
    assert.ok(enterShop());
    assert.equal(state.outcome, 'playing');
    shops++;
    seconds += 9;
    if (shops === 24) {
      const paidShop = structuredClone(state);
      assert.ok(restore(paidShop));
      assert.deepEqual(state, paidShop);
      assert.equal(enterShop(), false);
      assert.equal(state.receipts.length, 24);
      assert.equal(state.shopOffers.length, 4);
    }
    for (let choice = chooseWares(); choice; choice = chooseWares()) {
      const price = state.shopOffers.find(offer => offer.slot === choice.slot)!.price;
      if (choice.slot === 'material') assert.ok(buyMaterial(choice.cardId!));
      else if (choice.slot === 'book') assert.ok(buyBook());
      else {
        assert.ok(buySeal(choice.slot));
        const move = strategy === 'strong' && multiplyLast();
        if (move) assert.ok(moveSeal(state.sealOrder[move.from], move.to));
      }
      spent += price;
      seconds += 2;
      assert.equal(state.feeBalance, initialPurse + earned - spent);
      assert.ok(state.feeBalance >= 0);
    }
    assert.equal(leaveShop(), shops === 24 ? 'end' : 'table');
  }
  assert.equal(spent, state.purchases.reduce((total, purchase) => total + purchase.price, 0));
  assert.equal(shops, state.clearedEncounters);
  if (state.outcome === 'won') {
    assert.deepEqual([hosts.size, shops, state.lastInscriptionId], [8, 24, 'v08']);
    const pages = inscribedPages(state);
    assert.deepEqual(pages.map(page => page.verse.id), data.stages.map(stage => stage.verseId));
    pages.forEach(page => assert.deepEqual(page.seats.map(stamp => stamp.encounter.seat), ['small','middle','large']));
    assert.ok(earned >= 128 && earned <= 176);
    assert.equal(leaveShop(), null);
  }
  return {seed, outcome:state.outcome, seats:shops, plays, blooms, remainingPlays, earned, spent, minutes:Number((seconds/60).toFixed(2)),
    seals:state.sealOrder.length, edited:Object.keys(state.cardEdits).length,
    levels:Object.values(state.bookLevels).reduce((sum, level) => sum + level, 0)};
}

test('the full volume rewards strategy and spreads losses across seats on seeds 1–60', t => {
  loadTestTables();
  assert.deepEqual([data.stages.length, data.encounters.length, data.hosts.length, data.verses.length], [8,24,8,8]);
  assert.equal(data.encounters.reduce((sum, seat) => sum + seat.fee, 0), 128);
  const seeds = Array.from({length:60}, (_, i) => i + 1);
  const strong = seeds.map(seed => playVolume(seed));
  const casual = seeds.map(seed => playVolume(seed, 'casual'));
  const strongWins = strong.filter(run => run.outcome === 'won').length;
  const casualWins = casual.filter(run => run.outcome === 'won').length;
  const losses = strong.filter(run => run.outcome === 'lost');
  const lossesBySeat: Record<string, number> = {};
  for (const run of losses) {
    const seat = data.encounters[run.seats].id;
    lossesBySeat[seat] = (lossesBySeat[seat] ?? 0) + 1;
  }
  const runs = strong.slice(0,12);
  const victories = runs.filter(run => run.outcome === 'won');
  const minutes = victories.reduce((sum, run) => sum + run.minutes, 0) / victories.length;
  const plays = runs.reduce((sum, run) => sum + run.plays, 0);
  const blooms = runs.reduce((sum, run) => sum + run.blooms, 0);
  const seats = data.encounters.map((seat, index) => {
    const remaining = strong.filter(run => run.remainingPlays.length > index).map(run => run.remainingPlays[index]);
    return { seat:seat.id, entered:remaining.length, losses:lossesBySeat[seat.id] ?? 0,
      remaining:[0,1,2,3].map(n => remaining.filter(left => left === n).length) };
  });
  t.diagnostic('balance ' + JSON.stringify({runs:strong.length, wins:strongWins, casualWins, lossesBySeat, seats,
    firstTwelve:{runs:runs.length, wins:victories.length, minutes, plays, blooms}}));
  assert.ok(strongWins > casualWins, 'rehearsing and changing the rack should earn more victories');
  assert.ok(losses.length > 0);
  for (const [seat, count] of Object.entries(lossesBySeat)) {
    assert.ok(count <= 0.6 * losses.length, `${seat}: ${count} of ${losses.length} losses`);
  }
  assert.ok(blooms > 0 && blooms < plays, 'ink blooms on selected high-multiplier hands');
  assert.ok(victories.length >= 4 && victories.length <= 9, 'four to nine finished volumes');
  assert.ok(minutes >= 10 && minutes <= 22, 'mean normal play time for finished volumes');
  const median = (values: number[]) => {
    values.sort((a,b) => a-b);
    return (values[Math.floor((values.length-1)/2)] + values[Math.floor(values.length/2)]) / 2;
  };
  assert.ok(median(victories.map(run => run.seals)) >= 3);
  assert.ok(median(victories.map(run => run.edited)) >= 2);
  assert.ok(median(victories.map(run => run.levels)) >= 2);
});

test('a saved dawn table, paid win and exhausted loss keep their issued target after retuning', () => {
  loadTestTables(tables => { tables.encounters.rows[23].target = 4050; });
  let entry: GameState | undefined;
  let lastTurn: GameState | undefined;
  playVolume(1, 'strong', () => {
    if (state.encounterIndex !== 23) return;
    entry ??= structuredClone(state);
    lastTurn = structuredClone(state);
  });
  assert.ok(entry && lastTurn);
  const won = structuredClone(state);
  assert.equal(won.version,1);
  assert.equal(won.outcome,'won');
  assert.ok(won.score >= 4050);
  assert.ok(restore(entry));
  while (state.phase === 'table') {
    assert.ok(toggleCard(state.hand[0]));
    assert.ok(submitSelected());
  }
  const lost = structuredClone(state);
  assert.equal(lost.outcome,'lost');

  loadTestTables();
  assert.equal(data.encounters[23].target,5600);
  for (const terminal of [won,lost]) {
    assert.ok(restore(terminal));
    assert.deepEqual(state,terminal);
    assert.equal(leaveShop(),null);
  }
  assert.ok(restore(lastTurn));
  assert.deepEqual(state,lastTurn);
  const turn = strongTurn();
  assert.equal(turn.action,'play');
  turn.ids.forEach(id => assert.ok(toggleCard(id)));
  assert.deepEqual(submitSelected(),won.lastBill);
  assert.equal(state.target,4050);
  assert.equal(state.seatOutcome,'won');
  assert.deepEqual(state.receipts,won.receipts);
  assert.ok(enterShop());
  assert.equal(leaveShop(),'end');
  assert.deepEqual(state.record,won.record);
});

test('the last four stops post twelve ascending targets, eight lines of verse and the four new edicts', () => {
  loadTestTables();
  const lastStops = [
    {stage:'stage05', host:'moon',   verse:'v05', line:'月磨石角纸生潮', targets:[2050,2350,2650], rule:'discardLimit', value:1},
    {stage:'stage06', host:'bamboo', verse:'v06', line:'雪在空篁借一声', targets:[2700,3040,3410], rule:'seasonZero', value:0},
    {stage:'stage07', host:'pine',   verse:'v07', line:'烟把群峰拓两层', targets:[3480,3860,4280], rule:'preSealBaseCap', value:65},
    {stage:'stage08', host:'dawn',   verse:'v08', line:'天从纸背认灯痕', targets:[4360,4800,5600], rule:'freezeRightSeal', value:1}
  ];
  for (const stop of lastStops) {
    const stage = data.stages.find(row => row.id === stop.stage)!;
    assert.deepEqual([stage.hostId, stage.verseId, stage.view], [stop.host, stop.verse, 'view-'+stop.host]);
    const host = data.hosts.find(row => row.id === stop.host)!;
    assert.deepEqual(host.edict, {operation:stop.rule, value:stop.value});
    assert.equal(host.slot, 'host-'+stop.host);
    const verse = data.verses.find(row => row.id === stop.verse)!;
    assert.equal(verse.zh, stop.line);
    assert.ok(verse.en.length > 0);
    const seats = data.encounters.filter(row => row.stageId === stage.id);
    assert.deepEqual(seats.map(row => row.target), stop.targets);
    assert.deepEqual(seats.map(row => row.fee), [4,5,7]);
    assert.deepEqual(seats.map(row => row.hasEdict), [false,false,true]);
    assert.ok(host.lineZh && host.lineEn && host.sampleZh && host.sampleEn);
  }
});
