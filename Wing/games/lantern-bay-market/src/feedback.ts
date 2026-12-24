import { keeperOffsetX } from './resident-motion.ts';
import { signalStall } from './scenes/street.ts';
import { liftLid } from './scenes/steamer.ts';
import { playScore } from './score.ts';
import { feel } from './content.ts';
import { lightTheQuay } from './scenes/fireworks.ts';
import { mergeBlooms } from './rules/fireworks.ts';
import type { PlayGame, PlayText } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { MarketData, Level } from './data.ts';
import type { Result } from './rules.ts';
import { cellCenter, GOLD_POINT, STALL_POINT } from './scenes/counter.ts';
import { overlay, room } from './scenes/room.ts';

export function marketMusic(data:MarketData, level:Level, quiet:boolean) {
  playScore(data.music[level.music],quiet);
}

export function feastMusic(data:MarketData) {
  playScore(data.music[data.goals.feast.music]);
}

export function prepareSound(game:PlayGame,data:MarketData):void {
  for(const {id,recipe} of data.sounds) game.sfx.define(id,recipe);
}

/** Words that rise and fade, at a place of the design. An outline keeps them readable over dishes, lamps and people. */
function rise(game:PlayGame,wing:WingContext,x:number,y:number,words:string,style:{color:number;size:number;rise:number}):void {
  wing.juice.popup(x,y+room.drop,words,style);
  const shown=game.ui?.getChildAt(game.ui.numChildren-1) as PlayText|undefined;
  if(shown?.text!==words)return;
  shown.stroke=2.5;
  shown.strokeColor=0x3a1a10;
}

/** Where the reward of the calendar leaves from: the row that was tapped last. */
export const rewardFrom={x:240,y:95};

export function flyCoins(game:PlayGame, wing:WingContext, gold:number, x:number, y:number, destination=GOLD_POINT, lift=22):void {
  if (gold<=0) return;
  game.sfx.play('coin');
  rise(game,wing,x,y,'+'+gold,{color:0xffd76e,size:18,rise:lift});
  if(game.reducedMotion || wing.settings.values.calm)return;
  const count=Math.min(4,gold);
  const seconds=feel('coinFlight');
  for (let i=0;i<count;i++) {
    const coin=wing.slot2d('ui-coin',{x,y,width:18,height:18,layer:overlay(game),fallbackDraw:()=>{}});
    const side=(i-(count-1)/2)*8;
    game.tween(coin)
      .to({x:x+side,y:y-12-i*3},.1,'quadOut')
      .to({x:destination.x,y:destination.y+room.top-room.drop,scaleX:.62,scaleY:.62},seconds,'quadIn')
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
  const calm=game.reducedMotion || wing.settings.values.calm;
  switch (result.kind) {
    case 'merge': {
      const tier=data.items[result.item!].tier;
      const center=data.board.x+data.board.columns*data.board.cellWidth/2;
      const pan=.55*(point.x-center)/(center-data.board.x);
      game.sfx.play('merge',{pitch:1+(tier-2)*.06,pan});
      const dish=data.items[result.item!], basket=tier>=data.displayTier;
      if(!calm){
        liftLid(game,wing,data,point,basket,pan);
        if(basket)signalStall(game,data.chains[dish.chain].stall);
      }
      const top=point.y-data.board.y<data.board.cellHeight;
      const y=top?point.y+52:point.y-21;
      rise(game,wing,Math.min(362,Math.max(88,point.x)),y,basket?dish[wing.language]:wing.text('dishTier',{n:tier}),
        {color:0xffe6a6,size:18,rise:calm?0:top?15:32});
      wing.emitEvent('hit','merge',{tier});
      const count=mergeBlooms(data,result);
      if (count>0) lightTheQuay(game,wing,data,point,count);
      break;
    }
    case 'signDay': case 'claimTask':
      game.sfx.play('stamp');
      flyCoins(game,wing,result.gold??0,rewardFrom.x,rewardFrom.y,{x:244,y:25});
      if(result.energy)rise(game,wing,result.gold?Math.min(372,rewardFrom.x+76):rewardFrom.x,rewardFrom.y,
        wing.text('calEnergy',{n:'+'+result.energy}),{color:0xbdf0c8,size:18,rise:24});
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
      if(!calm)game.burst(point.x,point.y,{color:0xf2e7c5,count:6,speed:30,life:.25,size:2});
      break;
    case 'stock': {
      game.sfx.play('display');
      const stallId=data.chains[data.items[result.item!].chain].stall;
      const pos=data.street.stalls.find(s=>s.id===stallId);
      const x=pos?.x??STALL_POINT.x, y=pos?50+pos.y:STALL_POINT.y;
      if(!calm && result.from!==undefined) {
        signalStall(game,stallId);
        // One short delivery arc for a committed display action. The stall
        // already owns the dish even if the scene closes halfway through it.
        const start=cellCenter(result.from,data.board);
        const food=wing.slot2d(data.items[result.item!].slot,{
          ...start,layer:overlay(game),width:50,height:46,fallbackDraw:()=>{}
        });
        food.touchEnabled=false;
        game.tween(food).to({x:(x+start.x)/2+26,y:Math.min(start.y-48,y+86),scaleX:1.15,scaleY:1.15},.2,'quadOut')
          .to({x,y:y-24,scaleX:.51,scaleY:.51},.14,'quadIn')
          .call(()=>{if(!food.isDisposed){game.remove(food);game.burst(x,y-22,{color:0xffcc72,count:9,life:.32,speed:48});}});
      }
      wing.emitEvent('milestone','stock');
      break;
    }
    case 'deliver': {
      game.sfx.play('serve');
      const stall=data.street.stalls.find(s=>s.id===result.stall);
      if(stall && wing.scenes.current==='market' && !calm){
        signalStall(game,stall.id);
        const keeper=stall.id===data.keeper.preferredStall;
        const rimX=stall.x+(keeper?keeperOffsetX+16:0), rimY=50+stall.y-(keeper?12:3);
        // Only animate the squares the ticket actually took. The handoff,
        // payment and save are already complete if a page opens mid-flight.
        for(const [i,{cell,item}] of (result.served??[]).slice(0,4).entries()){
          const start=cellCenter(cell,data.board);
          const plate=wing.slot2d(data.items[item].slot,{
            ...start,layer:overlay(game),width:45,height:42,fallbackDraw:()=>{}
          });
          plate.touchEnabled=false;
          game.tween(plate).wait(.022*i)
            .to({x:(start.x+rimX)/2+18*(i%2?1:-1),y:start.y-(start.y-rimY)*.64},.10,'quadOut')
            .to({x:rimX,y:rimY,scaleX:.22,scaleY:.22,alpha:.55},.082,'quadIn')
            .call(()=>{
              if(plate.isDisposed)return;
              game.remove(plate);
              if(i===0 && wing.scenes.current==='market')game.sfx.play('stamp',{pitch:1.22,volume:.52});
            });
        }
      }
      // Keep the lantern announcement above both rewards throughout the tween.
      // Wing treats a zero rise as the default 42-pixel lift, even in calm mode.
      const lift=calm?8:14;
      const level=result.levelsGained?.at(-1);
      if(level!==undefined){
        const unlocks=(result.unlockedChains??[]).map(id=>data.chains[id][wing.language]);
        const lights=wing.text('marketLights',{n:level})+(unlocks.length?' · '+unlocks.join(' / '):'');
        rise(game,wing,225,135,lights,{color:0xffe5a1,size:16,rise:lift});
      }
      flyCoins(game,wing,result.gold || 0,348,158,GOLD_POINT,lift);
      rise(game,wing,225,160,wing.text('counter.experience',{n:'+'+(result.xp || 0)}),{color:0xa9f0c6,size:16,rise:lift});
      break;
    }
    case 'selectOrder': case 'selectChain': case 'guide': game.sfx.play('tap'); break;
    default: game.sfx.play('place');
  }
}
