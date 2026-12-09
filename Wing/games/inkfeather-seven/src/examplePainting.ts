import { forExpedition, type Content } from './content.ts';
import { newProfile, newRun, settle, type Painting } from './state.ts';
import { step } from './rules.ts';
import { steer } from './autoplay.ts';

// A direct visit before a player's first result can still exhibit a real run.
// Play it on a separate account; no progress, commerce or scene hooks run here.
const examples=new WeakMap<Content,Promise<Painting>>();
export function examplePainting(c:Content):Promise<Painting> {
  let ready=examples.get(c);
  if(!ready) {
    ready=playExample(c);
    examples.set(c,ready);
  }
  return ready;
}
async function playExample(c:Content) {
  const profile=newProfile(c);
  profile.selectedMapId=(c.maps.find(map=>map.terrain==='temple') ?? c.map).id;
  const expedition=forExpedition(c,profile.selectedMapId,profile.selectedDifficultyId);
  const run=newRun(expedition,1,'example-'+expedition.map.id,'desktop',profile);
  while(run.outcome==='playing') {
    const stop=performance.now()+12;
    do { step(run,expedition,steer(run,expedition)); }
    while(run.outcome==='playing' && performance.now()<stop);
    if(run.outcome==='playing') await new Promise<void>(resolve=>setTimeout(resolve,0));
  }
  settle(run,profile,expedition);
  return profile.lastPainting!;
}
