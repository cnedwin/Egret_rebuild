import { data } from './data.ts';
import { state } from './state.ts';
import { commitCareer, type PersistCareer } from './economy.ts';

export type ContentKind='character'|'map';
export function unlockContent(kind:ContentKind,id:string,persist?:PersistCareer):boolean {
  if(kind!=='character' && kind!=='map')return false;
  const c=state.career,characters=kind==='character';
  const row=(characters?data.characters:data.maps).find(item=>item.id===id);
  const owned=characters?'unlockedCharacters':'unlockedMaps';
  if(!row || c[owned].includes(id) || c.coins<row.price)return false;
  return commitCareer({...c,[owned]:[...c[owned],id],coins:c.coins-row.price,revision:c.revision+1},persist);
}
export function selectContent(kind:ContentKind,id:string,persist?:PersistCareer):boolean {
  if(kind!=='character' && kind!=='map')return false;
  const c=state.career,characters=kind==='character';
  const selected=characters?'selectedCharacter':'selectedMap';
  if(!(characters?data.characters:data.maps).some(item=>item.id===id))return false;
  if(!(characters?c.unlockedCharacters:c.unlockedMaps).includes(id) || c[selected]===id)return false;
  return commitCareer({...c,[selected]:id,revision:c.revision+1},persist);
}
