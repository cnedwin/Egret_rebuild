import type { WingContext } from '@egret/wing/runtime';

export function actorArt(wing:WingContext, slot:string, options:Parameters<WingContext['slot2d']>[1]) {
  if(slot.startsWith('hero-'))return wing.slot2d('hero-'+slot.slice(5),options);
  if(slot.startsWith('foe-'))return wing.slot2d('foe-'+slot.slice(4),options);
  if(slot.startsWith('elite-'))return wing.slot2d('elite-'+slot.slice(6),options);
  if(slot.startsWith('boss-'))return wing.slot2d('boss-'+slot.slice(5),options);
  if(slot.startsWith('purse-'))return wing.slot2d('purse-'+slot.slice(6),options);
  const createActor=wing.slot2d.bind(wing);
  return createActor(slot,options);
}
