// SPDX-License-Identifier: Apache-2.0
import {createSaveStore} from '@egret/engine/kit';
import {createGame} from './original/rules/game.mjs';
import {FOES} from './original/rules/tune.mjs';

export const runKey='snow-temple-native-campaign';
const uint=value=>Number.isInteger(value) && value>=0 && value<=0xffffffff;
const own=(object,key)=>Object.prototype.hasOwnProperty.call(object,key);

// The pinned upstream generator advances its uint32 state by this amount on
// every call. Start the ORIGINAL generator at its saved offset in constant
// time. The factory consumes the same initial draws for a given mode/tier.
export function createRun(seed,options,draws=0) {
  const nextSeed=(seed+Math.imul(draws,0x6d2b79f5))>>>0;
  const game=createGame(nextSeed,options);
  const original=game.rand;
  let count=draws;
  game.rand=()=>{ count=(count+1)>>>0; return original(); };
  return {game,seed:seed>>>0,draws:()=>count};
}

// The original rule graph contains shared fighter identities. Persist the
// state once per fighter and reconnect shots, targets and the boss by ID.
export function packRun(run) {
  const {rand,events,boss,foes,hero,shots,...state}=run.game;
  const fighters=new Set([boss,...foes,hero.target,hero.counterFoe,...shots.map(s=>s.owner)].filter(Boolean));
  const records=[...fighters].map(({sheet,...record})=>record);
  return {seed:run.seed,draws:run.draws(),state,records,boss:boss.id,foes:foes.map(f=>f.id),
    hero:{...hero,target:hero.target?.id ?? null,counterFoe:hero.counterFoe?.id ?? null},
    shots:shots.map(({owner,...shot})=>owner?{...shot,owner:owner.id}:shot)};
}

export function unpackRun(data) {
  if (!uint(data.seed) || !uint(data.draws) || !['yard','chapter'].includes(data.state?.mode) ||
      !Number.isSafeInteger(data.state.tier) || data.state.tier<1 ||
      !['road','yard','gate','boss','done'].includes(data.state.stage) ||
      !Array.isArray(data.records) || !Array.isArray(data.foes) || !Array.isArray(data.shots) ||
      !Number.isFinite(data.hero?.hp)) throw Error('Invalid game checkpoint');
  const fighters=new Map();
  for (const record of data.records) {
    if (!own(FOES,record.kind) || !uint(record.id) || fighters.has(record.id)) throw Error('Invalid saved fighter');
    fighters.set(record.id,{...record,sheet:FOES[record.kind]});
  }
  function fighter(id) {
    if (id===null) return null;
    const found=fighters.get(id);
    if (!found) throw Error('Missing saved fighter');
    return found;
  }
  const run=createRun(data.seed,{mode:data.state.mode,tier:data.state.tier},data.draws);
  Object.assign(run.game,data.state,{boss:fighter(data.boss),foes:data.foes.map(fighter),
    hero:{...data.hero,target:fighter(data.hero.target),counterFoe:fighter(data.hero.counterFoe)},
    shots:data.shots.map(shot=>own(shot,'owner')?{...shot,owner:fighter(shot.owner)}:shot)});
  if (run.game.boss?.kind!=='lu' || !run.game.foes.includes(run.game.boss)) throw Error('Invalid saved boss');
  return run;
}

// Detect a truncated or damaged snapshot independently of valid JSON syntax.
// This checksum describes accidental damage to local saves, not authenticity.
function checksum(text) {
  let hash=0x811c9dc5;
  for (let i=0;i<text.length;i++) hash=Math.imul(hash^text.charCodeAt(i),0x01000193);
  return hash>>>0;
}
const empty=()=>({payload:'',check:0});
function valid(value) {
  if (!value || typeof value.payload!=='string' || value.payload.length>512*1024) return false;
  return value.payload ? checksum(value.payload)===value.check : value.check===0;
}
export function runStore(storage) {
  const store=createSaveStore({key:runKey,version:1,defaults:empty,validate:valid,storage});
  return {
    read(){
      if (!store.data.payload) return null;
      try {
        const saved=JSON.parse(store.data.payload);
        if (!saved.summary || !Array.isArray(saved.pending) || !Number.isFinite(saved.carry)) return null;
        return {...saved,run:unpackRun(saved.run)};
      } catch { return null; }
    },
    write(run,session) {
      const payload=JSON.stringify({...session,run:packRun(run)});
      return store.save({payload,check:checksum(payload)});
    },
    remove(){store.remove();}
  };
}
