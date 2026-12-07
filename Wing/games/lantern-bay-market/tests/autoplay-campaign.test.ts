import test from 'node:test';
import assert from 'node:assert/strict';
import { data } from './market-fixture.ts';
import { act, tick, rate } from '../src/rules.ts';
import { createState, snapshotForSave, restoreState } from '../src/state.ts';
import { createAutoplay } from '../src/autoplay.ts';

test('twelve campaigns complete the street and seven actual check-ins, including one missed morning',t=>{
  const results:{seed:number;playerMinutes:number;demoSeconds:number;feastSeconds:number;orders:number;earned:number;calendarAt:number;claimedAt:number;allPagesAt:number;firstTaskAt:number;firstStampAt:number;fullTaskDayAt:number}[]=[];
  for(let seed=1;seed<=12;seed++) {
    const demo=createAutoplay(data), startMs=demo.now(), s=createState(data,startMs,seed);
    const visited=new Set<string>(), chains=new Set<string>(), levels=new Set([s.marketLevel]);
    const firstSeen=new Map<string,number>();
    let scene='title', elapsed=0,receiptDelay=-1, activeInputs=0, firstGoal=0;
    const built=new Set<string>();
    const guests=new Set<string>();
    let sawQueue=false, servedWithSuccessor=false;
    let calendarAt=0, returnedAt=0, claimedAt=0, claimedAmount=0, taskAt=0, signedAt=0;
    let calendarTab=-1, fullTaskDayAt=0, feastAt=0, ordersAtFeast=0, feastLeftAt=0;
    const stamps:number[]=[];
    let scale=3,firstPairAt=0,firstDragAt=0,firstFiveAt=0;
    let flightUntil=0, highMerges=0, stagedDrags=0, repeats=0;
    const dishes=new Set<string>();
    for(let i=0;i<5000;i++) {
      const frame=.05*scale;elapsed+=.05;
      let inputsThisFrame=0;
      if(!firstSeen.has(scene))firstSeen.set(scene,elapsed);
      demo.advance(frame);
      tick(s,data,demo.now());
      for(const g of s.guests)guests.add(g.id);
      if(scene==='market'&&s.guests.some(g=>g.phase==='waiting'&&g.queueIndex>0))sawQueue=true;
      if(receiptDelay>=0) {
        receiptDelay-=frame;
        if(receiptDelay<=0){receiptDelay=-1;scene='receipt';visited.add(scene);}
      }
      demo.step(frame,scene,s,data,receiptDelay>=0,{
        pace(value){
          scale=value;
          if(value===1){assert.equal(s.highestMergedTier,4);firstPairAt=elapsed;}
        },
        previewDrop(from,to){
          assert.equal(s.board[from],s.board[to]);
          assert.ok(data.items[s.board[from]!].tier>=4);
          stagedDrags++;
          if(!firstDragAt){
            assert.ok(elapsed-firstPairAt>=.69);
            firstDragAt=elapsed;
          }
        },
        fireworksPlaying(){return elapsed<flightUntil;},
        act(action,quiet=false) {
          assert.ok(++inputsThisFrame<=96,'the board paints between small production pulses');
          assert.ok(elapsed>=flightUntil,'nothing interrupts a live flight');
          if(action.type==='deliver'&&s.guests.some(g=>g.phase==='waiting'&&g.queueIndex===1&&s.ordersByStall[g.stall]?.ticket===action.ticket))servedWithSuccessor=true;
          const beforeGold=s.gold;
          const oldClaimed=s.offlineGoldClaimed, oldReward=s.taskRewardGold;
          const billAmount=s.pendingBills[0]?.amount??0;
          if(action.type==='claimOffline'){
            assert.equal(scene,'offline');
            assert.equal(action.multiplier,1);
            assert.equal(action.billId,s.pendingBills[0].id);
            if(!claimedAmount)claimedAmount=billAmount;
          }
          const oldTicket=s.receipt, result=act(s,data,action,demo.now());
          assert.ok(result.ok,JSON.stringify({seed,action,result}));
          if(result.kind==='merge'&&data.items[result.item!].tier>=data.fireworkTier&&!quiet){
            const dish=data.items[result.item!];
            assert.equal(quiet,false,'showcase dishes get full merge feedback');
            assert.equal(++highMerges,stagedDrags);
            assert.equal(inputsThisFrame,1,'the high drop is on its own frame');
            if(dishes.has(dish.id))repeats++;
            dishes.add(dish.id);
            const flowers=data.tiers.find(tier=>tier.tier===dish.tier)!.fireworks;
            flightUntil=elapsed+(highMerges===1?2.8:(1.85+(flowers-1)*.36)/scale);
          }
          if(!firstFiveAt&&s.highestMergedTier===5){
            assert.equal(scene,'market');
            assert.ok(firstDragAt>0&&elapsed-firstDragAt>=.47);
            firstFiveAt=elapsed;
          }
          activeInputs++;
          if(action.type==='generate')chains.add(data.items[result.item!].chain);
          if(action.type==='renovate'){
            assert.equal(scene,'stalls');
            built.add(action.stall+'-'+action.toGrade);
            if(built.size===1)assert.equal(result.price,48);
          }
          if(action.type==='installDecor')assert.equal(scene,'decor');
          if(action.type==='claimTask'){
            assert.equal(scene,'calendar');
            assert.equal(calendarTab,0);
            assert.equal(action.day,s.day);
            assert.ok(s.taskRewardGold>oldReward);
            if(!taskAt)taskAt=elapsed;
            if(s.claimedTasks.length===3&&!fullTaskDayAt)fullTaskDayAt=elapsed;
          }
          if(action.type==='signDay'){
            assert.equal(scene,'calendar');
            assert.equal(calendarTab,1);
            assert.equal(action.day,s.day);
            assert.equal(action.page,stamps.length+1);
            assert.equal(s.signedDays,action.page);
            assert.equal(s.lastSignedDay,action.day);
            stamps.push(s.day);
            if(!signedAt)signedAt=elapsed;
          }
          if(action.type==='claimOffline'){
            if(!claimedAt)claimedAt=elapsed;
            assert.equal(s.gold-beforeGold,billAmount);
            assert.equal(s.offlineGoldClaimed-oldClaimed,billAmount);
            assert.equal(s.pendingBills.length,0);
            scene='market';
          }
          if(scene==='title'||scene==='chains'||action.type==='renovate'||action.type==='installDecor')scene='market';
          if(result.feastOpened){
            assert.equal(action.type,'stock');
            assert.equal(s.highestMergedTier,10);
            assert.equal(s.outcome,'won');
            assert.equal(feastAt,0);
            feastAt=elapsed;ordersAtFeast=s.deliveredOrders;
            scene='feast';visited.add(scene);
          }
          if(!oldTicket&&s.receipt)receiptDelay=1.45;
          levels.add(s.marketLevel);
        },
        start(){scene='market';},
        back(){if(scene==='feast')feastLeftAt=elapsed;scene='market';},
        open(page,cell){
          assert.ok(elapsed>=flightUntil,'ledger waits for the water to settle');
          if(page==='food'){assert.ok(cell!==undefined&&s.board[cell]);assert.ok(firstFiveAt>0&&elapsed-firstFiveAt>=2.8);}
          if(page==='goal'&&!firstGoal)firstGoal=elapsed;
          if(page==='calendar'){
            if(!calendarAt)calendarAt=elapsed;
            assert.ok(cell===0||cell===1);
            calendarTab=cell;
          }
          scene=page;visited.add(page);
        },
        away(elapsedMs){
          assert.equal(scene,'market');
          if(!returnedAt) {
            assert.equal(elapsedMs,9*60*60*1000);
            assert.equal(s.stalls.west.grade,2);
            assert.ok(s.energy<data.economy.energyCap);
          } else {
            assert.equal(s.pendingBills.length,0);
            assert.equal(new Date(s.clockMs+elapsedMs).getHours(),7);
          }
          const departure=JSON.parse(JSON.stringify(snapshotForSave(s,data)));
          const oldSales=s.onlineSalesGold, oldWallet=s.gold, oldStreetMs=s.streetMs;
          const credited=Math.min(elapsedMs,data.economy.offlineCapMs);
          const expected=Math.floor((s.salesRemainder+rate(s,data)*credited)/data.economy.salesDenominator);
          demo.elapseAway(elapsedMs);
          Object.assign(s,restoreState(departure,data,demo.now()));
          assert.equal(s.energy,Math.max(departure.energy,data.economy.energyCap));
          assert.equal(s.onlineSalesGold,oldSales);
          assert.equal(s.gold,oldWallet);
          assert.equal(s.streetMs,oldStreetMs);
          assert.equal(s.pendingBills.length,1);
          assert.equal(s.pendingBills[0].elapsedMs,elapsedMs);
          assert.equal(s.pendingBills[0].creditedMs,credited);
          assert.equal(s.pendingBills[0].amount,expected);
          if(!returnedAt)returnedAt=elapsed;
          scene='offline';visited.add(scene);
        },
      });
      assert.ok(s.energy>=0&&s.gold>=0);
      if(s.feast&&s.deliveredOrders>ordersAtFeast&&s.signedDays===7&&scene==='market')break;
    }
    assert.deepEqual([...levels].sort(),data.levels.map(l=>l.level));
    assert.deepEqual([...chains].sort(),['A','B','C']);
    assert.deepEqual([...visited].sort(),['calendar','chains','decor','feast','food','goal','offline','orders','receipt','stalls']);
    assert.equal(firstSeen.size,12);
    const {feast,...earlierPages}=Object.fromEntries(firstSeen);
    assert.ok(repeats>=1 && highMerges===stagedDrags);
    assert.ok(feastAt>0&&feast>=feastAt&&feastAt<20,'feast at '+feastAt);
    assert.ok(feastLeftAt-feastAt>=1.5&&s.deliveredOrders>ordersAtFeast);
    const allPagesAt=Math.max(...Object.values(earlierPages));
    assert.ok(allPagesAt<=18,JSON.stringify(Object.fromEntries(firstSeen)));
    assert.deepEqual(s.installedDecorIds,['shell','fishflag','window']);
    assert.equal(guests.size,6);
    assert.ok(sawQueue&&servedWithSuccessor,'player sees the queue and serves its head');
    assert.equal(s.openingReceiptValue,48);
    assert.ok(firstGoal>0&&firstGoal<20);
    assert.ok(calendarAt>0&&calendarAt<returnedAt&&returnedAt<claimedAt&&claimedAt<20,
      JSON.stringify({calendarAt,returnedAt,claimedAt}));
    assert.ok(claimedAt-returnedAt>=1,'the bill stays up for inspection before claiming');
    assert.ok(claimedAmount>0);
    assert.ok(calendarAt<taskAt&&taskAt<signedAt&&signedAt<returnedAt,'both calendar rewards precede the first return');
    assert.ok(fullTaskDayAt>0,'all three tasks were claimed on one date');
    assert.equal(stamps.length,7);
    assert.deepEqual(stamps.map(day=>day-stamps[0]),[0,1,3,4,5,6,7]);
    assert.equal(s.renovationGoldSpent,Object.values(data.stalls).flatMap(row=>row.renovationPrices).reduce((a,b)=>a+b,0));
    assert.equal(data.levels.find(row=>row.level===s.marketLevel)?.lamps,8);
    for(const [id,stall] of Object.entries(s.stalls))
      assert.ok(data.items[stall.item!]?.tier>=(id==='west'?5:3),id);
    assert.ok(s.prepEnergySpent>data.economy.initialEnergy);
    assert.ok(s.onlineSalesGold>0);
    assert.ok(elapsed<60,'demo took '+elapsed+' seconds');
    results.push({seed,playerMinutes:+((s.clockMs-startMs)/60000).toFixed(1),demoSeconds:+(elapsed).toFixed(1),feastSeconds:+feastAt.toFixed(1),
      orders:s.deliveredOrders,earned:s.gold,calendarAt:+calendarAt.toFixed(1),claimedAt:+claimedAt.toFixed(1),
      allPagesAt:+allPagesAt.toFixed(1),firstTaskAt:+taskAt.toFixed(1),firstStampAt:+signedAt.toFixed(1),
      fullTaskDayAt:+fullTaskDayAt.toFixed(1)});
    assert.ok(activeInputs>s.prepEnergySpent);
  }
  t.diagnostic('balance '+JSON.stringify({runs:results.length,eightLampRate:1,results}));
});

test('resuming a demo never rewinds its trading clock',()=>{
  const demo=createAutoplay(data,0);
  demo.resumeFrom(92000);demo.advance(.5);demo.resumeFrom(500);
  assert.equal(demo.now(),92500);
});
