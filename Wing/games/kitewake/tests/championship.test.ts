import test from 'node:test';
import assert from 'node:assert/strict';
import {data,tables,tuning} from './content.ts';
import { createRace } from '../src/state.ts';
import { emptyProfile, grantCup, recordRace, settleRound, standings, compareTie, ribbonNeighbour, type CupRun } from '../src/championship.ts';
import { session, initialize, recordLessons, startNew, saveRace, resumeSaved, settleRace, nextRound, equipRibbon, reportChampionship, resultDestination } from '../src/session.ts';

test('三条已获绶带可上下循环选取；横向移到另一杯距离最近的已获颜色',()=>{
  const owned=[{column:0,row:0},{column:0,row:1},{column:1,row:0}];
  assert.equal(ribbonNeighbour(owned,0,0,-1),1);
  assert.equal(ribbonNeighbour(owned,1,0,1),0);
  assert.equal(ribbonNeighbour(owned,1,1,0),2);
  assert.equal(ribbonNeighbour(owned,2,1,0),2);
  assert.equal(ribbonNeighbour(owned,2,-1,0),0);
});

test('换站发车先保存八车阵容，写入失败保留照绢渡，重试成功才切换簇灯埠',()=>{
  const prefs=new Map<string,unknown>(),writes:any[]=[],starts:unknown[]=[];
  let saved:any,fail=false;
  const wing:any={table:(_id:string,v:unknown)=>v,text:(s:string)=>s,ui:{toast(){}},
    progress:{configure(){},load:()=>structuredClone(saved),save:(_key:string,bundle:unknown)=>{
      writes.push(structuredClone(bundle));
      if(fail)return false;
      saved=structuredClone(bundle);return true;
    }},
    save:{get:(k:string,d:unknown)=>prefs.get(k)??d,set:(k:string,v:unknown)=>prefs.set(k,v),
      add:(k:string,n:number,d:number)=>{const v=Number(prefs.get(k)??d)+n;prefs.set(k,v);return v;}},
    commercial:{track:(_name:string,event:unknown)=>starts.push(event)}};
  initialize(wing,{tables,tuning});
  startNew(wing);
  session.race.elapsedS=14;
  assert.ok(saveRace(wing));
  const silk=structuredClone(saved),previousRace=session.race,previousRun=session.run;
  const destination={mode:'single',id:'lamp'} as const;
  fail=true;
  assert.equal(startNew(wing,destination),false);
  assert.equal(session.race,previousRace);assert.equal(session.run,previousRun);
  assert.deepEqual(session.choice,silk.choice);assert.deepEqual(saved,silk);
  assert.equal(resumeSaved(wing),'road');assert.equal(session.race.elapsedS,14);
  assert.equal(session.course.track.id,'silk');assert.equal(starts.length,1);
  const grid=writes.at(-1);
  fail=false;
  assert.equal(startNew(wing,destination),true);assert.deepEqual(saved,grid);
  initialize(wing,{tables,tuning});
  assert.equal(session.course.track.id,'lamp');assert.equal(session.race.phase,'countdown');
  assert.equal(session.race.cars.length,8);assert.deepEqual(session.race.cars,grid.race.cars);
  assert.deepEqual(session.choice,destination);assert.equal(session.run,null);assert.equal(starts.length,2);
});

function complete(id:string,place=1,ms:number|null=70000){
  const race=createRace(data,11,{},id);
  race.phase='finished';race.outcome=ms!==null&&place<=3?'won':'lost';
  const sorted=[...race.cars.slice(1)];sorted.splice(place-1,0,race.cars[0]);
  sorted.forEach((car,i)=>{car.position=i+1;car.finishMs=car===race.cars[0]?ms:65000+i*1800;car.completedLaps=car.finishMs!==null?3:2;});
  return race;
}
test('两杯积分独立，2、4、1 名合计 26；重复结算、未完赛不获重复积分或绶带',()=>{
  const profile=emptyProfile();
  for(const cup of data.cups){
    const run:CupRun={cupId:cup.id,driverId:'sui',rounds:[]};
    cup.tracks.forEach((id,i)=>{
      const race=complete(id,[2,4,1][i]);
      assert.equal(settleRound(run,cup,race,data),true);
      assert.equal(settleRound(run,cup,race,data),false);
      assert.equal(standings(run).find(r=>r.driverId==='sui')!.points,[9,14,26][i]);
      assert.equal(run.rounds[i].results.reduce((n,r)=>n+r.points,0),43);
    });
    const receipt=grantCup(profile,run,data)!;assert.equal(receipt.points,26);
    const count=profile.ribbons.length;
    assert.deepEqual(grantCup(profile,run,data),receipt);assert.equal(profile.ribbons.length,count);
    const lost:CupRun={cupId:cup.id,driverId:'sui',rounds:[]};
    cup.tracks.forEach(id=>settleRound(lost,cup,complete(id,8,null),data));
    assert.deepEqual(grantCup(profile,lost,data),{rank:8,points:0,won:false,awards:[]});
  }
});
test('三站第四、冠军、再夺冠，藏色依次 1、3、3；两杯全部获得为 6',()=>{
  const p=emptyProfile();
  for(const [i,cup] of data.cups.entries()){
    for(const place of [4,1,1]){
      const run:CupRun={cupId:cup.id,driverId:'sui',rounds:[]};
      cup.tracks.forEach(id=>settleRound(run,cup,complete(id,place),data));
      const receipt=grantCup(p,run,data)!;assert.equal(receipt.rank,place);
      assert.equal(p.ribbons.length,3*i+(place===4?1:3));
    }
  }
});
test('同分依次按冠军数、总用时、末站排名、首站车号；未完赛计 151 秒',()=>{
  const cup=data.cups[0],run:CupRun={cupId:cup.id,driverId:'sui',rounds:[]};
  const r=complete('silk',8,null);settleRound(run,cup,r,data);
  assert.equal(standings(run).find(s=>s.driverId==='sui')!.totalMs,151000);
  const a={driverId:'a',points:18,wins:1,totalMs:210000,lastRank:2,grid:3,finishes:3};
  assert.equal(compareTie(a,{...a,wins:0})?.label,'cup.tieWins');
  assert.equal(compareTie(a,{...a,totalMs:211000})?.label,'cup.tieTime');
  assert.equal(compareTie(a,{...a,lastRank:3})?.label,'cup.tieLast');
  assert.equal(compareTie(a,{...a,grid:4})?.label,'cup.tieGrid');
  for(const field of ['wins','totalMs','lastRank','grid'] as const){
    const testRun=structuredClone(run);
    const first=testRun.rounds[0].results[0],second=testRun.rounds[0].results[1];
    Object.assign(first,{points:12,rank:2,grid:1,finishMs:70000});
    Object.assign(second,{points:12,rank:2,grid:2,finishMs:70000});
    if(field==='wins')second.rank=1;
    if(field==='totalMs')second.finishMs=69000;
    if(field==='lastRank')first.rank=3;
    assert.equal(standings(testRun)[0].driverId,(field==='grid'?first:second).driverId);
  }
});
test('领奖台上两组同分分别列出相邻两人的裁定值，三人同分可由不同条件判开',()=>{
  const base={points:18,wins:1,finishes:3,totalMs:240000,lastRank:3,grid:2};
  const rows=[
    {...base,driverId:'sui',points:24},
    {...base,driverId:'yan',wins:2},
    {...base,driverId:'lin',totalMs:239857},
    {...base,driverId:'tong'},
    {...base,driverId:'xiu',points:12,lastRank:2},
    {...base,driverId:'ge',points:12},
    {...base,driverId:'lu',points:12,grid:5},
    {...base,driverId:'cen',points:3},
  ];
  const adjacent=rows.slice(1).map((row,i)=>{
    const tie=compareTie(rows[i],row);
    return tie?[tie.label,tie.first,tie.second]:null;
  });
  assert.deepEqual(adjacent,[null,['cup.tieWins',2,1],['cup.tieTime',239857,240000],
    null,['cup.tieLast',2,3],['cup.tieGrid',2,5],null]);
});
test('仅完整三圈更新本赛道、本难度的纪录，成绩保留更新前的基准',()=>{
  const profile=emptyProfile(),r=complete('cloud',1,71240);
  for(const [ms,prev,expected] of [[71240,0,71240],[72100,71240,71240],[70950,71240,70950]]){
    r.cars[0].finishMs=ms;assert.equal(recordRace(profile,r),prev);assert.equal(profile.records['cloud/steady'],expected);
  }
  r.difficultyId='gale';r.cars[0].finishMs=null;assert.equal(recordRace(profile,r),0);
  assert.equal(profile.records['cloud/gale'],undefined);
  r.cars[0].finishMs=72000;recordRace(profile,r);assert.equal(profile.records['cloud/gale'],72000);
  assert.equal(profile.records['silk/gale'],undefined);
  r.difficultyId='draft';r.cars[0].finishMs=69500;recordRace(profile,r);
  assert.deepEqual(profile.records,{'cloud/steady':70950,'cloud/gale':72000,'cloud/draft':69500});
});
test('从真实赛事入口走完两杯六站，每站中段、成绩及领奖均能跨会话继续；单赛只记时',()=>{
  const events:{name:string;payload:Record<string,unknown>}[]=[];
  const storage=new Map<string,unknown>(),progress=new Map<string,unknown>();
  const copy=<T>(x:T)=>x===undefined?x:structuredClone(x);
  const wing:any={table:(_id:string,v:unknown)=>v,save:{
    get:(k:string,v:unknown)=>copy(storage.get(k)??v),set:(k:string,v:unknown)=>storage.set(k,copy(v)),
    add:(k:string,n:number,v:number)=>{const value=Number(storage.get(k)??v)+n;storage.set(k,value);return value;}
  },progress:{configure:()=>{},save:(k:string,x:unknown)=>{progress.set(k,copy(x));return true;},
    load:(k:string)=>copy(progress.get(k)),erase:(k:string)=>progress.delete(k)},ui:{toast:()=>{}},text:(s:string)=>s,
    commercial:{track:(name,payload)=>events.push({name,payload})},emitEvent:()=>{}};
  initialize(wing,{tables,tuning});
  for(const cup of data.cups){
    startNew(wing,{mode:'cup',id:cup.id});
    for(const [i,id] of cup.tracks.entries()){
      assert.equal(session.course.track.id,id);session.race.elapsedS=10;assert.ok(saveRace(wing));
      initialize(wing,{tables,tuning});assert.equal(resumeSaved(wing),'road');assert.equal(session.race.elapsedS,10);
      session.race=complete(id);
      const committed=copy(progress.get('auto')),beforeFinish=copy(session.profile);
      const saveFinish=wing.progress.save;
      const captures:any[]=[];
      wing.progress.save=(_key:string,bundle:unknown)=>{captures.push(copy(bundle));return false;};
      assert.equal(settleRace(wing),false);
      assert.equal(nextRound(wing),'end');
      assert.equal(session.run?.rounds.length,i);
      assert.equal(session.stage,'road');
      assert.deepEqual(session.profile,beforeFinish);
      assert.deepEqual(progress.get('auto'),committed);
      // A later retry must use the captured finish even if a caller still holds the old race.
      session.race.cars[0].finishMs=99000;
      assert.equal(settleRace(wing),false);
      assert.deepEqual(captures[1],captures[0]);
      wing.progress.save=saveFinish;
      assert.ok(settleRace(wing));settleRace(wing);
      assert.deepEqual(progress.get('auto'),captures[0]);
      assert.equal(session.race.cars[0].finishMs,70000);
      initialize(wing,{tables,tuning});assert.equal(resumeSaved(wing),'end');
      assert.equal(session.run?.rounds.length,i+1);assert.equal(session.course.track.id,id);
      assert.equal(session.run?.rounds[i].results.length,8);
      assert.equal(session.run?.rounds[i].results.reduce((n,r)=>n+r.points,0),43);
      assert.equal(reportChampionship('end').cupPoints,12*(i+1));
      assert.equal(reportChampionship('end').roundOutcome,'won');
      assert.equal(reportChampionship('end').phase,'standings');
      assert.equal(reportChampionship('end').outcome,'playing');
      const existing=structuredClone(session.profile);
      const write=wing.progress.save;wing.progress.save=()=>false;
      assert.equal(nextRound(wing),'end');
      assert.equal(session.run?.rounds.length,i+1);
      assert.deepEqual(session.profile,existing);
      assert.equal(session.course.track.id,id);
      wing.progress.save=write;
      assert.equal(nextRound(wing),i<2?'road':'podium');
    }
    const receipt=structuredClone(session.run!.receipt),saved=progress.get('auto');
    assert.equal(resultDestination(),'podium');
    assert.deepEqual(session.run!.receipt,receipt);assert.equal(progress.get('auto'),saved);
    initialize(wing,{tables,tuning});assert.equal(resumeSaved(wing),'podium');assert.equal(reportChampionship('podium').outcome,'won');
    assert.equal(session.profile.results[cup.id].points,36);
  }
  const upgrades=events.filter(e=>e.name==='upgrade');
  assert.equal(upgrades.length,data.cupRewards.length);
  assert.deepEqual(new Set(upgrades.map(e=>e.payload.ribbon)),new Set(data.cupRewards.map(r=>r.id)));
  assert.ok(upgrades.every(e=>Number(e.payload.level)>0&&Number(e.payload.seconds)>0));
  assert.equal(events.filter(e=>e.name==='level_win').length,data.tracks.length);
  assert.equal(session.profile.ribbons.length,6);
  assert.ok(equipRibbon(wing,'copper'));initialize(wing,{tables,tuning});assert.equal(session.profile.equippedRibbon,'copper');
  startNew(wing,{mode:'single',id:'shuttle'});assert.equal(session.run,null);
  session.race=complete('shuttle',1,69999);
  const practice={throttle:true,steer:true,brake:true,drift:true,item:false};
  recordLessons(wing,practice);
  assert.equal(events.filter(e=>e.name==='tutorial_complete').length,0);
  recordLessons(wing,{...practice,item:true});recordLessons(wing,{...practice,item:true});
  const tutorial=events.filter(e=>e.name==='tutorial_complete');
  assert.equal(tutorial.length,1);
  assert.equal(tutorial[0].payload.track,'shuttle');
  assert.equal(tutorial[0].payload.seconds,69.999);
  const saveSingle=wing.progress.save,oldRecord=session.profile.records['shuttle/steady'];
  wing.progress.save=()=>false;
  assert.equal(settleRace(wing),false);assert.equal(nextRound(wing),'end');
  assert.equal(session.profile.records['shuttle/steady'],oldRecord);
  assert.equal(reportChampionship('end').outcome,'playing');
  assert.equal((progress.get('auto') as any).stage,'road');
  wing.progress.save=saveSingle;assert.ok(settleRace(wing));
  initialize(wing,{tables,tuning});assert.equal(resumeSaved(wing),'end');
  assert.equal(reportChampionship('end').outcome,'won');
  assert.equal(reportChampionship('end').phase,'results');
  assert.equal(session.profile.records['shuttle/steady'],69999);
  assert.equal(nextRound(wing),'title');assert.equal(progress.has('auto'),false);
});
test('按届次与站号记账，重领奖读取原回执，后一次夺冠只补发两色',()=>{
  const cup=data.cups[0],profile=emptyProfile();
  function tour(attemptId:string,position:number){
    const run:CupRun={attemptId,cupId:cup.id,driverId:'sui',rounds:[]};
    for(const id of cup.tracks)assert.ok(settleRound(run,cup,complete(id,position),data));
    assert.deepEqual(run.rounds.map(r=>r.key),[1,2,3].map(n=>attemptId+'/'+n));
    return run;
  }
  const first=tour('relay/10',4),second=tour('relay/13',1);
  assert.deepEqual(grantCup(profile,first,data)?.awards,['reed']);
  const unclaimedSave=structuredClone(second);
  const prize=grantCup(profile,second,data);
  assert.deepEqual(prize?.awards,['bridge','sun']);
  assert.deepEqual(grantCup(profile,unclaimedSave,data),prize);
  assert.equal(grantCup(profile,first,data)?.rank,4);
  assert.equal(profile.results.relay.rank,1);
  assert.deepEqual(grantCup(profile,tour('relay/16',1),data)?.awards,[]);
  assert.deepEqual(profile.ribbons,['reed','bridge','sun']);
});

test('六站三档分别留存三圈最佳用时，首次纪录和未完赛各自独立',()=>{
  const profile=emptyProfile();
  for(const [i,track] of data.tracks.entries())for(const [j,difficulty] of data.difficulties.entries()){
    const race=complete(track.id,5,71240+i*100+j);
    race.difficultyId=difficulty.id;
    const key=track.id+'/'+difficulty.id,first=race.cars[0].finishMs!;
    assert.equal(recordRace(profile,race),0);
    race.cars[0].finishMs=first+860;
    assert.equal(recordRace(profile,race),first);
    race.cars[0].finishMs=first-290;
    assert.equal(recordRace(profile,race),first);
    race.cars[0].finishMs=null;
    assert.equal(recordRace(profile,race),first-290);
    assert.equal(profile.records[key],first-290);
  }
  assert.equal(Object.keys(profile.records).length,18);
});
