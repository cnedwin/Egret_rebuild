// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {cp, mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {stripTypeScriptTypes} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {stageSenses} from './senses.mjs';
import {createHarmonySession} from './session.mjs';

const template=fileURLToPath(new URL('./project',import.meta.url)),pages='entry/src/main/ets/pages';
const ets=async file=>stripTypeScriptTypes(await readFile(new URL(file,import.meta.url),'utf8')).replace(/^import .*;$/gm,'').replace(/^export /gm,'');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
const context={ability:'EntryAbility'};

/** The senses of the page themselves, with the parts of the system substituted. A device is not part of this. */
const createSenses=new Function('vibrator','sensor','geoLocationManager','abilityAccessCtrl',[
  await ets('./project/'+pages+'/PhoneSenses.ets'),
  // Each file has names of its own.
  ...await Promise.all(['PhoneVibration','PhoneMotion','PhoneLocation'].map(async type=>`const ${type}=(()=>{${await ets(`./senses/${type}.ets`)}\nreturn ${type};})();`)),
  'return {PhoneSenses,PhoneAwake,PhoneVibration,PhoneMotion,PhoneLocation};'
].join('\n'));

function fixture({lacks=[],allows=[0,0],locationFails}={}) {
  const told=[],calls=[],on=new Map();
  const vibrator={async startVibration(effect,attribute){calls.push(['vibrate',effect.duration]);assert.equal(attribute.usage,'physicalFeedback');},
    async stopVibration(){calls.push(['still']);}};
  const SensorId={ACCELEROMETER:1,GYROSCOPE:2,LINEAR_ACCELEROMETER:258,ROTATION_VECTOR:259};
  const sensor={SensorId,
    on(id,call,{interval}){if(lacks.includes(id))throw Error('No such sensor');assert.equal(interval,16000000);on.set(id,call);},
    off(id,call){if(!on.has(id))throw Error('It is not on');assert.equal(on.get(id),call);on.delete(id);}};
  const geoLocationManager={UserActivityScenario:{NAVIGATION:0x401,DAILY_LIFE_SERVICE:0x404},
    LocationError:{LOCATING_FAILED_DEFAULT:-1,LOCATING_FAILED_LOCATION_PERMISSION_DENIED:-2},
    on(type,...given){
      if(type==='locationChange'){if(locationFails)throw locationFails;calls.push(['locate',given[0].locationScenario]);}
      on.set(type,given.at(-1));},
    off(type){if(!on.delete(type))throw Error('It is not on');}};
  const abilityAccessCtrl={createAtManager:()=>({async requestPermissionsFromUser(asked,names){
    assert.equal(asked,context);calls.push(['permit',...names]);
    if(allows instanceof Error)throw allows;
    return {authResults:allows};}})};
  const {PhoneSenses,PhoneVibration,PhoneMotion,PhoneLocation}=createSenses(vibrator,sensor,geoLocationManager,abilityAccessCtrl);
  const reply=(id,ok,text)=>told.push([id,ok,ok ? JSON.parse(text) : text]);
  const senses=new PhoneSenses([PhoneVibration,PhoneMotion,PhoneLocation].map(Sense=>new Sense(context,reply)),reply);
  const ask=(id,action,question)=>senses.dispatch(JSON.stringify([{id,action:'egret.'+action,json:JSON.stringify(question)}]));
  return {senses,ask,on,sensor:SensorId,told:()=>told.splice(0),calls:()=>calls.splice(0)};
}

test('a pattern vibrates by the clock, and a new one or none ends it',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture();
  assert.equal(f.senses.names,'vibrate motion location');
  f.ask(1,'vibrate',{pattern:[200,100,300]});
  assert.deepEqual([f.told(),f.calls()],[[[1,true,true]],[['vibrate',200]]]);
  t.mock.timers.tick(299);assert.deepEqual(f.calls(),[]);
  t.mock.timers.tick(1);assert.deepEqual(f.calls(),[['vibrate',300]]);
  t.mock.timers.tick(300);t.mock.timers.tick(10000);
  assert.deepEqual(f.calls(),[]);
  f.ask(2,'vibrate',{pattern:[5000]});t.mock.timers.tick(1000);
  f.ask(3,'vibrate',{pattern:[0,50,60]});
  assert.deepEqual(f.calls(),[['vibrate',5000],['still']]);
  t.mock.timers.tick(50);assert.deepEqual(f.calls(),[['vibrate',60]]);
  f.ask(4,'vibrate',{pattern:[]});f.ask(5,'vibrate',{pattern:[]});
  assert.deepEqual(f.calls(),[['still']]);
  // The page goes away.
  f.ask(6,'vibrate',{pattern:[100,100,100]});f.senses.stop();t.mock.timers.tick(1000);
  assert.deepEqual(f.calls(),[['vibrate',100],['still']]);
});

test('the sensors that a game listens to work until it stops, and each answer is news',()=>{
  const f=fixture(),{ACCELEROMETER,GYROSCOPE,LINEAR_ACCELEROMETER,ROTATION_VECTOR}=f.sensor;
  f.ask(1,'motion',{orientation:true,motion:false,after:0});
  assert.deepEqual([...f.on.keys()],[ROTATION_VECTOR]);
  f.on.get(ROTATION_VECTOR)({x:0,y:0,z:.6,w:.8});
  assert.deepEqual(f.told(),[[1,true,{at:1,interval:16,turned:[0,0,.6,.8]}]]);
  f.on.get(ROTATION_VECTOR)({x:0,y:0,z:0,w:1});f.on.get(ROTATION_VECTOR)({x:1,y:0,z:0,w:0});
  assert.deepEqual(f.told(),[]);
  f.ask(2,'motion',{orientation:true,motion:false,after:1});f.ask(3,'motion',{orientation:true,motion:false,after:3});
  assert.deepEqual(f.told(),[[2,true,{at:3,interval:16,turned:[1,0,0,0]}]]);

  f.ask(4,'motion',{orientation:true,motion:true,after:0});
  assert.deepEqual([...f.on.keys()],[ROTATION_VECTOR,LINEAR_ACCELEROMETER,GYROSCOPE,ACCELEROMETER]);
  f.on.get(ROTATION_VECTOR)({x:0,y:0,z:0,w:1});f.on.get(LINEAR_ACCELEROMETER)({x:1,y:2,z:3});f.on.get(GYROSCOPE)({x:.1,y:.2,z:.3});
  assert.deepEqual(f.told(),[]);
  f.on.get(ACCELEROMETER)({x:0,y:0,z:9.8});
  assert.deepEqual(f.told(),[[4,true,{at:4,interval:16,turned:[0,0,0,1],acceleration:[1,2,3],gravity:[0,0,9.8],spin:[.1,.2,.3]}]]);
  f.ask(5,'motion',{orientation:true,motion:true,after:4});
  f.senses.dispatch('[{"id":5,"cancel":true}]');
  f.on.get(ACCELEROMETER)({x:0,y:0,z:9.8});
  assert.deepEqual([f.told(),f.on.size],[[],4]);
  f.ask(6,'motion',{stop:true});
  assert.deepEqual([f.told(),f.on.size],[[[6,true,true]],0]);
  f.ask(7,'motion',{orientation:false,motion:true,after:0});f.senses.stop();
  assert.equal(f.on.size,0);
});

test('a device without a sensor leaves its part of an event out',()=>{
  const without=fixture({lacks:[1,2,258]});
  without.ask(1,'motion',{orientation:true,motion:true,after:0});
  without.on.get(259)({x:0,y:0,z:0,w:1});
  assert.deepEqual(without.told(),[[1,true,{at:1,interval:16,turned:[0,0,0,1]}]]);
  const still=fixture({lacks:[2,258,259]});
  still.ask(1,'motion',{orientation:true,motion:true,after:0});
  still.on.get(1)({x:0,y:9.8,z:0});
  assert.deepEqual(still.told(),[[1,true,{at:1,interval:16,gravity:[0,9.8,0]}]]);
});

test('a place comes from the user first, and then from the phone until the game has enough',async()=>{
  const f=fixture({allows:[0,-1]});
  f.ask(1,'location',{permission:true});await settle();
  assert.deepEqual([f.told(),f.calls()],[[[1,true,{granted:true}]],[['permit','ohos.permission.APPROXIMATELY_LOCATION','ohos.permission.LOCATION']]]);
  f.ask(2,'location',{highAccuracy:true,after:0});
  assert.deepEqual(f.calls(),[['locate',0x401]]);
  const place={latitude:39.9,longitude:116.4,accuracy:12,timeStamp:1766550000000,altitude:0,speed:0,direction:0};
  f.on.get('locationChange')(place);
  assert.deepEqual(f.told(),[[2,true,{at:1,latitude:39.9,longitude:116.4,accuracy:12,timestamp:1766550000000}]]);
  f.on.get('locationChange')({...place,altitude:44,altitudeAccuracy:3,speed:1.5,direction:90});
  f.ask(3,'location',{highAccuracy:true,after:1});
  const {altitude,altitudeAccuracy,heading,speed}=f.told()[0][2];
  assert.deepEqual([altitude,altitudeAccuracy,heading,speed],[44,3,90,1.5]);
  f.ask(4,'location',{highAccuracy:true,after:2});
  f.on.get('locationError')(-1);f.ask(5,'location',{highAccuracy:true,after:3});f.on.get('locationError')(-2);
  assert.deepEqual(f.told().map(([id,,{error}])=>[id,error]),[[4,2],[5,1]]);
  f.ask(6,'location',{stop:true});
  assert.deepEqual([f.told(),f.on.size],[[[6,true,true]],0]);
  f.ask(7,'location',{highAccuracy:false,after:0});
  assert.deepEqual(f.calls(),[['locate',0x404]]);
  // The page is away. A game that is still loading does not hear of it, and has its place when it is seen again.
  f.senses.stop();assert.equal(f.on.size,0);
  f.senses.resume();f.senses.resume();
  assert.deepEqual([f.calls(),f.told()],[[['locate',0x404]],[]]);
  f.on.get('locationChange')(place);
  assert.deepEqual(f.told().map(([id,,{latitude}])=>[id,latitude]),[[7,39.9]]);
  // One that heard of it asks no more.
  f.ask(8,'location',{highAccuracy:false,after:5});f.senses.stop();
  f.senses.dispatch('[{"id":8,"cancel":true}]');f.ask(9,'location',{stop:true});f.told();
  f.senses.resume();
  assert.deepEqual([f.on.size,f.calls()],[0,[]]);
});

test('a place that the user or the phone refuses has the error of a page',async()=>{
  const denied=fixture({allows:[-1,-1]});
  denied.ask(1,'location',{permission:true});await settle();
  assert.deepEqual(denied.told(),[[1,true,{granted:false}]]);
  const broken=fixture({allows:Error('no window')});
  broken.ask(1,'location',{permission:true});await settle();
  assert.deepEqual(broken.told(),[[1,false,'Error: no window']]);
  for(const [code,error] of [[201,1],[3301100,2]]) {
    const f=fixture({locationFails:Object.assign(Error('refused'),{code})});
    f.ask(1,'location',{highAccuracy:false,after:0});
    assert.deepEqual(f.told(),[[1,true,{at:1,error,message:'refused'}]]);
  }
  denied.senses.dispatch('[{"id":9,"action":"egret.camera","json":"{}"}]');
  assert.deepEqual(denied.told(),[[9,false,'Invalid question to a sense']]);
});

test('the window keeps its screen on while the game asks for that and is seen',async()=>{
  const told=[],kept=[];
  let isBusy=false;
  const window={async setWindowKeepScreenOn(on){if(isBusy)throw Error('busy');kept.push(on);}};
  const {PhoneSenses,PhoneAwake}=createSenses(),reply=(...answer)=>told.push(answer);
  const page={windowStage:{getMainWindowSync:()=>window}};
  const senses=new PhoneSenses([new PhoneAwake(page,reply)],reply);
  const ask=async(id,on)=>{senses.dispatch(JSON.stringify([{id,action:'egret.keepAwake',json:JSON.stringify({on})}]));await settle();};
  const heard=()=>[told.splice(0),kept.splice(0)];
  assert.equal(senses.names,'keepAwake');
  senses.stop();senses.resume();
  assert.deepEqual(heard(),[[],[]]);
  await ask(1,true);
  assert.deepEqual(heard(),[[[1,true,'true']],[true]]);
  // A game that still loads while its page is away asks no second time.
  senses.stop();senses.resume();
  assert.deepEqual(heard(),[[],[false,true]]);
  await ask(2,false);
  senses.stop();senses.resume();
  assert.deepEqual(heard(),[[[2,true,'true']],[false]]);
  isBusy=true;
  await ask(3,true);
  page.windowStage.getMainWindowSync=()=>{throw Error('no window');};
  await ask(4,true);
  senses.stop();
  assert.deepEqual(heard(),[[[3,false,'The window lets its screen dim'],[4,false,'The window lets its screen dim']],[]]);
});

test('a game has the senses that its page names, and they hear no question of another',async()=>{
  const open=async options=>{
    let host;
    const session=createHarmonySession(async value=>{host=value;return {width:64,height:64,pages:[],capture(){},close(){}};},{},undefined,options);
    await session.ready;
    return {session,host};
  };
  const all=['host.vibrate','host.motion','host.location','host.keepAwake'];
  for(const [options,expected] of [[{},[]],[{senses:undefined},[]],[{senses:''},[]],[{senses:'location camera vibrate'},['host.vibrate','host.location']],
    [{senses:'keepAwake'},['host.keepAwake']]]) {
    const {session,host}=await open(options);
    assert.deepEqual(all.filter(name=>host.sharedGameCapabilities.includes(name)),expected);
    assert.deepEqual(session.senseRequests(),[]);
    await session.close();
  }
  const {session,host}=await open({senses:'motion',networkEnabled:true});
  const turned=host.host.call('egret.motion',{orientation:true,motion:false,after:0});
  assert.deepEqual([session.networkRequests(),session.editorRequests()],[[],[]]);
  const [job]=session.senseRequests();
  assert.deepEqual([job.action,JSON.parse(job.json)],['egret.motion',{orientation:true,motion:false,after:0}]);
  session.senseResult(job.id,true,'{"at":1,"turned":[0,0,0,1]}');
  assert.deepEqual(await turned,{at:1,turned:[0,0,0,1]});
  await assert.rejects(host.host.call('egret.location',{permission:true}));
  await session.close();
  assert.deepEqual(session.senseRequests(),[]);
});

test('a game hears the languages of the phone as a page tells them, and an older host tells none',async()=>{
  for(const [options,expected] of [[{languages:'zh-Hans-CN,en-Latn-US,en-US,ja'},['zh-CN','en-US','ja']],[{languages:''},undefined],[{languages:undefined},undefined]]) {
    let host;
    const session=createHarmonySession(async value=>{host=value;return {width:64,height:64,pages:[],capture(){},close(){}};},{},undefined,options);
    await session.ready;
    assert.deepEqual(host.languages,expected);
    await session.close();
  }
});

test('a package has the code and the permissions of what its game uses, and no more',async t=>{
  const folder=await mkdtemp(path.join(os.tmpdir(),'egret-senses-'));
  t.after(()=>rm(folder,{recursive:true,force:true}));
  const stage=async (name,project)=>{
    const target=path.join(folder,name);
    await cp(path.join(template,'entry'),path.join(target,'entry'),{recursive:true,filter:source=>!/\/(?:build|\.cxx|oh_modules)$/.test(source)});
    const permissions=await stageSenses(target,project),strings=JSON.parse(await readFile(path.join(target,'entry/src/main/resources/base/element/string.json'),'utf8'));
    return {permissions,strings:strings.string,files:(await readdir(path.join(target,pages))).filter(file=>/^Phone|^Sense/.test(file)),
      list:await readFile(path.join(target,pages,'SenseList.ets'),'utf8')};
  };
  const original=await readFile(path.join(template,pages,'SenseList.ets'),'utf8');
  for(const [name,project] of [['none',{senses:[]}],['bare',undefined]]) {
    const {permissions,files,list,strings}=await stage(name,project);
    assert.deepEqual([permissions,files,list,strings.length],[[],['PhoneSenses.ets','SenseList.ets'],original,1]);
  }
  const shake=await stage('shake',{senses:['vibrate']});
  assert.deepEqual(shake.permissions,[{name:'ohos.permission.VIBRATE'}]);
  assert.deepEqual(shake.files,['PhoneSenses.ets','PhoneVibration.ets','SenseList.ets']);
  assert.match(shake.list,/return \[new PhoneVibration\(context, reply\)\];/);
  const all=await stage('all',{senses:['vibrate','motion','location'],locationPurpose:'显示您在哪里。'});
  assert.deepEqual(all.permissions.map(({name})=>name.replace('ohos.permission.','')),['VIBRATE','ACCELEROMETER','GYROSCOPE','APPROXIMATELY_LOCATION','LOCATION']);
  for(const permission of all.permissions.slice(3))
    assert.deepEqual([permission.reason,permission.usedScene],['$string:location_reason',{abilities:['EntryAbility'],when:'inuse'}]);
  assert.deepEqual(all.strings.at(-1),{name:'location_reason',value:'显示您在哪里。'});
});
