import {content} from './data.ts';
import {state,type Enemy} from './state.ts';
import {consumeEffect,passiveValue} from './rewards.ts';

/** Rank visible lanes, breaking ties toward the boss, then the left edge.
 * Preserve the chosen columns for the whole turn and in the save. */
function commandColumns(enemy:Enemy,kind:'summon'|'ward'):number[] {
  const species=content.enemies[enemy.kind];
  const ranked=content.rules.columnX.map((_,col)=>({
    col,allies:state.enemies.filter(e=>e!==enemy && e.col===col).length
  })).filter(({col})=>kind!=='summon' || !state.enemies.some(e=>e.col===col && e.row===species.summonRow));
  ranked.sort((a,b)=>(kind==='ward'?b.allies-a.allies:0)
    || Math.abs(a.col-enemy.col)-Math.abs(b.col-enemy.col) || a.col-b.col);
  return ranked.slice(0,kind==='summon'?species.summonCount:species.wardCount).map(lane=>lane.col);
}

/** Commit an intent only after players have seen it for the entire turn. The
 * array is in spawn order; a vacated space is available to later actors. */
export function markIntents():void {
  for(const enemy of state.enemies){
    delete enemy.intent;
    const species=content.enemies[enemy.kind];
    if(!species.period || state.turn%species.period!==0) continue;
    if(species.action==='step'){
      let direction=enemy.direction??1;
      if(enemy.col+direction<0 || enemy.col+direction>=content.rules.columnX.length) direction=direction===1?-1:1;
      enemy.direction=direction;
      enemy.intent={kind:'step',col:enemy.col+direction};
    } else if(species.action==='guard'){
      const target=state.enemies.filter(e=>e!==enemy && e.row===enemy.row)
        .sort((a,b)=>Math.abs(a.col-enemy.col)-Math.abs(b.col-enemy.col))[0];
      if(target) enemy.intent={kind:'guard',col:target.col,targetId:target.id};
    } else if(species.action==='heal'){
      const range=species.healRange!;
      const candidates=state.enemies.filter(e=>e!==enemy && e.hp<e.maxHp
        && Math.abs(e.row-enemy.row)<=range && Math.abs(e.col-enemy.col)<=range);
      const target=candidates.sort((a,b)=>(b.maxHp-b.hp)-(a.maxHp-a.hp))[0];
      if(target) enemy.intent={kind:'heal',col:target.col,targetId:target.id};
    } else if(species.action==='ward' && !enemy.reforged && enemy.hp<enemy.maxHp*species.reforgeAt!){
      enemy.intent={kind:'reforge',col:enemy.col};
    } else if(species.action==='summon' || species.action==='ward'){
      if(species.action==='summon' && enemy.armorBrokenTurn===state.turn) continue;
      const columns=commandColumns(enemy,species.action);
      if(columns.length) enemy.intent={kind:species.action,col:columns[0],columns};
    }
  }
}
export function advanceEnemies():void {
  let shield=passiveValue('shield');
  const survivors:Enemy[]=[];
  for(const e of state.enemies){
    e.row++;
    const species=content.enemies[e.kind];
    if(e.row>=content.rules.gateRow){
      const absorbed=Math.min(species.breach,shield);
      if(absorbed>0){shield-=absorbed;consumeEffect('shield');}
      const damage=Math.min(state.hp,species.breach-absorbed);
      if(damage>0){
        state.hp-=damage;
        state.breachDamageTaken+=damage;
        state.lastBreachKind=e.kind;
      }
      if(species.returnRow===undefined) continue;
      e.row=species.returnRow;
    }
    survivors.push(e);
  }
  state.enemies=survivors;
  if(!state.hp) return;
  // New summons have no action this turn, and appear after all gate crossings.
  for(const e of [...survivors]){
    const intent=e.intent,species=content.enemies[e.kind];
    if(!intent) continue;
    if(intent.kind==='step'){
      if(survivors.some(other=>other!==e && other.col===intent.col && other.row===e.row)) continue;
      e.col=intent.col;
      if(species.exposedDamage) e.exposed=true;
    } else if(intent.kind==='heal'){
      const target=survivors.find(other=>other.id===intent.targetId);
      if(target && Math.abs(target.row-e.row)<=species.healRange! && Math.abs(target.col-e.col)<=species.healRange!)
        target.hp=Math.min(target.maxHp,target.hp+species.healAmount!);
    } else if(intent.kind==='guard'){
      const target=survivors.find(other=>other.id===intent.targetId && other.row===e.row);
      if(target) target.armor=Math.max(target.armor,Math.min(species.armorLimit!,target.armor+species.armorGift!));
    } else if(intent.kind==='summon'){
      if(e.armorBrokenTurn===state.turn) continue;
      const wave=content.waves[state.wave-1],kind=species.summonKind!,row=species.summonRow!;
      const child=content.enemies[kind],hp=child.hp+wave.healthBonus;
      for(const col of intent.columns!){
        if(survivors.some(other=>other.row===row && other.col===col)) continue;
        survivors.push({id:e.id+'-fold-'+state.turn+'-'+col,kind,col,row,hp,maxHp:hp,armor:child.armor});
        e.lastCast={kind:'summon',turn:state.turn};
      }
    } else if(intent.kind==='ward'){
      for(const ally of survivors){
        if(ally!==e && intent.columns!.includes(ally.col)) ally.armor+=species.armorGift!;
      }
      e.lastCast={kind:'ward',turn:state.turn};
    } else if(intent.kind==='reforge' && !e.reforged){
      e.armor+=species.reforgeArmor!;
      e.reforged=true;
      e.lastCast={kind:'reforge',turn:state.turn};
    }
  }
}
