import { playScore } from './score.ts';
import { feel } from './content.ts';
import { lightTheQuay } from './scenes/fireworks.ts';
import { mergeBlooms } from './rules/fireworks.ts';
import type { PlayGame } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData, Level } from './data.ts';
import type { Result } from './rules.ts';
import { cellCenter, GOLD_POINT, STALL_POINT } from './scenes/counter.ts';

export function marketMusic(data:MarketData, level:Level, quiet:boolean) {
  playScore(data.music[level.music],quiet);
}

export function feastMusic(data:MarketData) {
  playScore(data.music[data.goals.feast.music]);
}

export function prepareSound(game:PlayGame,data:MarketData):void {
  for(const {id,recipe} of data.sounds) game.sfx.define(id,recipe);
}

export function flyCoins(game:PlayGame, wing:WingContext, gold:number, x:number, y:number, destination=GOLD_POINT):void {
  if (gold<=0) return;
  game.sfx.play('coin');
  wing.juice.popup(x,y,'+'+gold,{color:0xffce68,size:18,rise:22});
  const count=game.reducedMotion ? 1 : Math.min(4,gold);
  const seconds=feel('coinFlight');
  for (let i=0;i<count;i++) {
    const coin=wing.slot2d('ui-coin',{x,y,width:18,height:18,layer:game.ui,fallbackDraw:()=>{}});
    const side=(i-(count-1)/2)*8;
    game.tween(coin)
      .to({x:x+side,y:y-12-i*3},.1,'quadOut')
      .to({x:destination.x,y:destination.y,scaleX:.62,scaleY:.62},seconds,'quadIn')
      .call(()=>{if(!coin.isDisposed) game.remove(coin);});
  }
}

export function answer(game:PlayGame, wing:WingContext, data:MarketData, result:Result):void {
  if (!result.ok) {
    game.sfx.play('refuse');
    if (result.reason) game.toast(wing.text(result.reason));
    wing.emitEvent('miss',result.reason);
    return;
  }
  const point=Number.isInteger(result.to) ? cellCenter(result.to!,data.board) : STALL_POINT;
  switch (result.kind) {
    case 'merge': {
      const tier=data.items[result.item!].tier;
      const center=data.board.x+data.board.columns*data.board.cellWidth/2;
      const pan=.55*(point.x-center)/(center-data.board.x);
      game.sfx.play('merge',{pitch:1+(tier-2)*.06,pan});
      if(!game.reducedMotion) game.burst(point.x,point.y,{color:0xffce75,count:10,speed:48,life:.32,size:2});
      wing.juice.popup(point.x,point.y-12,wing.text('dishTier',{n:tier}),{color:0x793113,size:17,rise:34});
      wing.emitEvent('hit','merge',{tier});
      const count=mergeBlooms(data,result);
      if (count>0) lightTheQuay(game,wing,data,point,count);
      break;
    }
    case 'signDay': case 'claimTask':
      game.sfx.play('stamp');
      flyCoins(game,wing,result.gold??0,240,95,{x:245,y:25});
      if(result.energy)wing.juice.popup(338,95,wing.text('calEnergy',{n:'+'+result.energy}),{color:0x356348,size:16,rise:24});
      break;
    case 'claimOffline':
      game.sfx.play('ledger');
      flyCoins(game,wing,result.gold??0,225,190);
      break;
    case 'installDecor': game.sfx.play('hang'); break;
    case 'renovate':
      game.sfx.play('build');
      break;
    case 'generate':
      game.sfx.play(data.generators[data.chains[data.items[result.item!].chain].generator].sound);
      game.burst(point.x,point.y,{color:0xf2e7c5,count:6,speed:30,life:.25,size:2});
      break;
    case 'stock': {
      game.sfx.play('display');
      const stallId=data.chains[data.items[result.item!].chain].stall;
      const pos=data.street.stalls.find(s=>s.id===stallId);
      const x=pos?.x??STALL_POINT.x, y=pos?50+pos.y:STALL_POINT.y;
      if(!game.reducedMotion && !wing.settings.values.calm && result.from!==undefined) {
        // One short delivery arc for a committed display action. The stall
        // already owns the dish even if the scene closes halfway through it.
        const start=cellCenter(result.from,data.board);
        const food=wing.slot2d(data.items[result.item!].slot,{
          ...start,layer:game.ui,width:50,height:46,fallbackDraw:()=>{}
        });
        food.touchEnabled=false;
        game.tween(food).to({x:(x+start.x)/2+26,y:Math.min(start.y-48,y+86),scaleX:1.15,scaleY:1.15},.2,'quadOut')
          .to({x,y:y-24,scaleX:.51,scaleY:.51},.14,'quadIn')
          .call(()=>{if(!food.isDisposed){game.remove(food);game.burst(x,y-22,{color:0xffcc72,count:9,life:.32,speed:48});}});
      }
      wing.emitEvent('milestone','stock');
      break;
    }
    case 'deliver':
      game.sfx.play('serve');
      flyCoins(game,wing,result.gold || 0,348,195);
      wing.juice.popup(224,199,wing.text('counter.experience',{n:'+'+(result.xp || 0)}),{color:0x98dfb6,size:15,rise:24});
      break;
    case 'selectOrder': case 'selectChain': case 'guide': game.sfx.play('tap'); break;
    default: game.sfx.play('place');
  }
}
