import {content,type RecipeRow} from './data.ts';
import {state,type GameState} from './state.ts';

export function eligibleRecipes(run:GameState=state):RecipeRow[] {
  const required=content.rules.maxTubeLevel;
  return content.recipes.filter(recipe=>!run.inventory[recipe.result]
    && run.inventory[recipe.a]===required && run.inventory[recipe.b]===required);
}

/** The stall only calls this in its post-claim window. Checking both ranks
 * again makes repeated taps and overlapping recipes consume one pair once. */
export function exchangeMaterials(id:string):boolean {
  const recipe=eligibleRecipes().find(row=>row.id===id);
  if(state.phase!=='fusion' || !recipe) return false;
  delete state.inventory[recipe.a];
  delete state.inventory[recipe.b];
  state.inventory[recipe.result]=1;
  state.selectedTube=recipe.result;
  state.pendingIgnitionIds.push(recipe.result);
  return true;
}

export function takeIgnition(id:string):string|undefined {
  const slot=state.pendingIgnitionIds.indexOf(id);
  if(slot<0) return undefined;
  state.pendingIgnitionIds.splice(slot,1);
  state.lanternLit=true;
  return id;
}
