import type { PlayGame, PlayText, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { currentLevel, state } from '../state.ts';
import { actLabel, bossMoveOf, content, enemyOf, heroOf } from '../data.ts';
import { W, H } from '../stage.ts';
import { canLift } from '../silk-lift.ts';
import { actionEdges } from '../action-edges.ts';
import { paperGlyph } from './paper-glyph.ts';
import { printLines, theme } from './chrome.ts';

/** touchStick and touchButton own separate pointers. Wing routes their axis
 * and press edges into the same PlayKeys sample used by keyboard and pad. */
export function stageInputs(game:PlayGame, w:WingContext) {
  const bottom=Math.min(H, game.safe.y+game.safe.height), right=Math.min(W,game.safe.x+game.safe.width);
  // Low in the corner, below the lead's feet: every scene starts the lead at x 80, above this stick.
  const stick=game.touchStick({x:Math.max(0,game.safe.x)+84,y:bottom-58,radius:42,always:true});
  const knob=stick.getChildAt(0) as Sprite;
  const disc=paperGlyph(game,w,stick,'ui-actions',0,0,0,97);
  stick.setChildIndex(disc,0);
  paperGlyph(game,w,knob,'ui-actions',1,0,0,44);
  let readerMove = 0, dropRequested = false;
  const taps = new Set<string>();
  // The stick keeps its native dragging and multi-touch. Its two sides can also
  // be activated independently, so a reader can keep running while choosing a jump.
  for (const direction of [-1,1]) {
    const side = game.sprite(g => g.beginFill(0, .001).drawRect(-38,-38,76,76).endFill(),stick);
    side.x = direction * 38;
    side.y = -32;
    game.onTap(side, activation => { if (activation.source === 'semantic') readerMove = readerMove === direction ? 0 : direction; },
      { name: w.text(direction < 0 ? 'runLeft' : 'runRight') });
  }
  const lower = game.sprite(g => g.beginFill(0,.001).drawRect(-38,-38,76,76).endFill(),stick);
  lower.y = 44;
  // Use the same down+jump command as a finger pushing the stick down while jumping.
  game.onTap(lower, activation => {
    if (activation.source === 'semantic') { dropRequested = true; taps.add('space'); }
  }, { name: w.text('dropThrough') });
  const buttons=[
    {text:'touchJump', key:'space',dx:70,dy:72,r:50,color:theme.palette.primary},
    {text:'touchLight',key:'j',dx:173,dy:64,r:39,color:0x322a2b},
    {text:'touchHeavy',key:'k',dx:172,dy:158,r:39,color:0x51342c},
    {text:'touchDodge',key:'l',dx:266,dy:110,r:39,color:0x2a4041},
    {text:'touchTrio',key:'i',dx:70,dy:181,r:39,color:0x642e29}
  ].map((def,i)=>{
    const button=game.touchButton(w.text(def.text),{x:right-def.dx,y:bottom-def.dy,
      radius:def.r,color:0xffcf80,key:def.key,always:true});
    const words=button.getChildAt(0) as PlayText;
    const face=game.sprite(g=>g.lineStyle(1.4,0xe5bb77,.95).beginFill(def.color,.96)
      .drawCircle(0,0,def.r-2).endFill(),button);
    button.setChildIndex(face,0);
    const glyph=paperGlyph(game,w,face,'ui-actions',i+2,0,-10,34);
    words.y=16; words.size=theme.font.caption;
    words.color=i===0 ? theme.palette.onPrimary : theme.palette.onSecondary;
    game.onTap(button, activation => {
      if (activation.source === 'semantic') taps.add(def.key);
    }, { name: w.text(def.text) });
    return {button,face,glyph,key:def.key};
  });
  const level=currentLevel();
  const loop=game.sprite(g=>{
    g.lineStyle(3,0xffdc79).drawCircle(0,0,38);
    for (const side of [-1,1]) g.lineStyle(2,0xfff4b6).moveTo(side*23,-23)
      .lineTo(side*17,-29).lineTo(side*10,-23);
  },buttons[3].face);
  loop.visible=false;
  const trioButton=buttons[4].button;
  const tag=game.sprite(g=>g.beginFill(0x302026).drawRoundRect(-30,-14,60,28,4).endFill(),trioButton);
  tag.y=-56;
  const amount=game.text('',{x:0,y:0,size:theme.font.caption,align:'center',baseline:'middle',bold:true,color:0xffe3a5,layer:tag});
  const rim=game.sprite(g=>g.lineStyle(3,0xffdb7e).drawCircle(0,0,37),trioButton);
  rim.visible=false;
  // Collapse aliases into one physical hold. Keep short press edges alive until a simulation tick consumes them.
  function action(...aliases:string[]) {
    const edges=actionEdges();
    return {
      sample() {
        edges.sample(game.keys.down(...aliases),game.keys.pressed(...aliases) || aliases.some(key => taps.has(key)));
      },
      read:edges.read
    };
  }
  const jump=action('w','up','space','pad:a'), dodge=action('l','shift','pad:r1');
  const light=action('j','pad:x'), heavy=action('k','pad:y');
  const trio=action('i','u','pad:l1');
  const max=content.rules.combat.maxEnergy;
  // A recovery notice must never sit between the player and the next foe.
  let notice: Sprite | null = null;
  function cue(reason:string, energy:number) {
    if (notice?.parent) notice.visible=false;
    notice=w.ui.toast(w.text(reason,{n:max-energy}),{seconds:reason==='waitStrike'?.36:.83}) as Sprite|null;
    if (notice) notice.y=133;
  }
  let down=false, move=0, lastEnergy=-1, dropTick=false;
  return {
    get pressingDown() { return down || dropTick; },
    sample() {
      const k=game.keys;
      const axis=k.axis();
      if (Math.abs(axis.x)>0.18) readerMove=0;
      move=Math.abs(axis.x)>0.18?axis.x:readerMove;
      down=axis.y>0.5 || k.down('s','down','pad:down');
      if (dropRequested) { dropTick=true; dropRequested=false; }
      jump.sample(); dodge.sample(); light.sample(); heavy.sample(); trio.sample();
      for(const item of buttons) item.face.scaleX=item.face.scaleY=game.keys.down(item.key) ? .92 : 1;
      const p=state.player;
      loop.visible=canLift(state,level) && (move>0 || !move && p.facing>0) && !down && !dropTick && !p.dodgeHeld;
      const busy=!!state.ultimate;
      const dodgeReason=p.dodgeCooldown>0 ? 'waitDodge' : !p.grounded && p.airDodgeUsed ? 'landDodge' : '';
      const reasons=[busy?'waitTrio':'', busy?'waitTrio':p.attack?'waitStrike':'',
        busy?'waitTrio':p.attack?'waitStrike':'', busy?'waitTrio':dodgeReason,
        busy?'waitTrio':p.energy<max?'needEnergy':''];
      buttons.forEach(({glyph,key},i)=>{
        const reason=reasons[i];
        glyph.alpha=reason ? .45 : 1;
        if(reason && (k.pressed(key) || taps.has(key))) cue(reason,p.energy);
      });
      taps.clear();
      if(state.player.energy!==lastEnergy) {
        lastEnergy=state.player.energy;
        rim.visible=lastEnergy>=max;
        amount.text=Math.round(100*lastEnergy/max)+'%';
        tag.visible=!rim.visible;
      }
    },
    next() {
      const command = {move,down:down || dropTick,jump:jump.read(true),dodge:dodge.read(true),light:light.read(),heavy:heavy.read(),ultimate:trio.read(true)};
      if (command.jump) dropTick=false;
      return command;
    }
  };
}

function meter(game:PlayGame,layer:Sprite,x:number,y:number,width:number,color:number) {
  const r=game.sprite(g=>g.beginFill(0x574039).drawRect(0,0,width,5).endFill(),layer);
  r.x=x; r.y=y;
  return game.sprite(g=>g.beginFill(color).drawRect(0,0,width,5).endFill(),r);
}

export function stageHud(game:PlayGame,w:WingContext) {
  const level=currentLevel(), hero=heroOf(state.heroId);
  const group=game.sprite(g=>g.beginFill(0x2d2224,0.96).drawRoundRect(0,0,249,86,6,6).endFill()
    .beginFill(0xeaba64).drawRect(0,4,3,78).endFill(),game.ui);
  group.x=Math.max(game.safe.x,0)+17; group.y=Math.max(game.safe.y,0)+14;
  const name=w.language==='zh'?hero.nameZh:hero.nameEn;
  const labelColor=0xffdfa4;
  game.text(name,{x:13,y:4,size:24,color:labelColor,bold:true,layer:group});
  paperGlyph(game,w,group,'ui-marks',2,18,46,22);
  paperGlyph(game,w,group,'ui-marks',3,18,70,22);
  game.text(w.text('hudVital'),{x:34,y:34,size:theme.font.caption,color:0xf3dcc4,layer:group});
  game.text(w.text('hudFire'),{x:34,y:58,size:theme.font.caption,color:0xf3dcc4,layer:group});
  const hp=meter(game,group,105,46,46,0xe9a19a), energy=meter(game,group,105,70,46,0xeabd64);
  const hpText=game.text('',{x:237,y:32,align:'right',size:theme.font.caption,color:0xffe9d2,layer:group});
  const energyText=game.text('',{x:237,y:56,align:'right',size:theme.font.caption,color:0xffdf95,layer:group});
  const tallyWidth=246;
  const tally=game.sprite(g=>g.beginFill(0x30242a,0.94).drawRoundRect(0,0,tallyWidth,67,6,6).endFill(),game.ui);
  tally.x=Math.min(W,game.safe.x+game.safe.width)-110-tallyWidth; tally.y=group.y;
  const stageName=w.text('stageTag',{act:actLabel(level,w.language),name:w.language==='zh'?level.nameZh:level.nameEn});
  const stageLines=printLines(game,stageName,tallyWidth-12,theme.font.caption);
  const tallyHeight=stageLines.length*24+38;
  tally.graphics.clear().beginFill(0x30242a,.96).drawRoundRect(0,0,tallyWidth,tallyHeight,6).endFill();
  stageLines.forEach((words,i)=>game.text(words,{x:tallyWidth/2,y:4+i*24,align:'center',size:theme.font.caption,color:0xedc38d,layer:tally}));
  const wickText=game.text('',{x:tallyWidth/2,y:tallyHeight-32,align:'center',size:24,color:0xffeac6,bold:true,layer:tally});
  const hints=game.hints([]);
  const largeHint=game.sprite(undefined,game.ui);
  const hintLeft=Math.max(0,game.safe.x)+136, hintRight=Math.min(W,game.safe.x+game.safe.width)-320;
  const hintWidth=hintRight-hintLeft;
  largeHint.x=(hintLeft+hintRight)/2;
  const hintLines:PlayText[]=[];
  let hintId='';
  function teach(id:string,key:string,pad:string,touch:string,custom?:string) {
    const compact=game.canvas.clientHeight<540 || game.device==='touch';
    const printed=compact || game.device==='keyboard' || game.device==='mouse';
    const signature=[id,printed,game.device,w.language].join('/');
    if(hintId===signature) return;
    hintId=signature;
    largeHint.visible=printed;
    if(printed) {
      hints.set([]);
      const keys:Record<string,string>={space:w.text('keySpace'),right:'→',down:'↓',j:'J / K',l:'L',k:'K',i:'I / U'};
      // Directions print as arrows in both languages; pad buttons keep their printed names (A, RB, LB …).
      const control=game.device==='touch'?w.text(touch):game.device==='gamepad'?(pad==='right'?'→':pad==='down'?'↓':pad.toUpperCase()):keys[key];
      const lines=printLines(game,control+'   '+(custom??w.text(id)),hintWidth-24,theme.font.caption);
      const height=lines.length*25+12;
      largeHint.y=Math.min(H,game.safe.y+game.safe.height)-10-height/2;
      largeHint.graphics.clear().beginFill(0x251d22,.96).drawRoundRect(-hintWidth/2,-height/2,hintWidth,height,6,6).endFill();
      while(hintLines.length<lines.length) hintLines.push(game.text('',{x:0,y:0,size:theme.font.caption,align:'center',baseline:'middle',color:0xffedcf,layer:largeHint}));
      hintLines.forEach((words,i)=>{
        words.text=lines[i]??'';
        words.y=(i-(lines.length-1)/2)*25;
      });
    } else hints.set([{action:custom??w.text(id),key,pad,touch:w.text(touch)}]);
  }
  function lowStepAhead(x:number,y:number,facing:number) {
    const size=level.tileSize, row=Math.floor((y-1)/size);
    const col=Math.floor((x+facing*(content.rules.motion.width/2+size))/size);
    return level.map[row]?.[col]==='#' && level.map[row-1]?.[col]==='.';
  }
  let lastHp=-1,lastEnergy=-1,lastWicks=-1;
  const seam=content.secrets.find(s=>s.levelId===level.id);
  function update(pressingDown=false) {
    const p=state.player;
    if(p.hp!==lastHp) {lastHp=p.hp; hp.scaleX=Math.max(0,p.hp/p.maxHp);hpText.text=p.hp+'/'+p.maxHp;}
    if(p.energy!==lastEnergy) {lastEnergy=p.energy;energy.scaleX=p.energy/content.rules.combat.maxEnergy;energyText.text=p.energy+'/'+content.rules.combat.maxEnergy;}
    if(state.pickedIds.length!==lastWicks) {lastWicks=state.pickedIds.length;wickText.text=w.text('hudWicks',{n:lastWicks,m:level.wicks.length});}
    const near=state.foes.find(f=>f.hp>0 && Math.abs(f.x-p.x)<(enemyOf(f.kind)?.behavior === 'ranged'?260:170));
    const b=state.boss,move=b?.moveId?bossMoveOf(b.moveId):undefined;
    if(move && b?.intent==='windup'){
      const leap=['wind','roll','ribbon','weft'].includes(move.kind);
      const place=['pins','close','drop','register'].includes(move.kind);
      teach(move.id,leap?'space':place?'right':'l',leap?'a':place?'right':'rb',
        leap?'touchJump':place?'touchRun':'touchDodge',w.language==='zh'?move.hintZh:move.hintEn);
    }
    else if(p.liftTick)
      teach('liftRelease','right','right','touchRun',w.language==='zh'?'松开落脚，向右拾芯':'Release to land, right for the wick');
    else if(!pressingDown && canLift(state,level) && p.facing>0 && !p.dodgeHeld)
      teach('liftReady','l','rb','touchDodge',w.language==='zh'?'金线亮了，借影上檐':'Gold thread! Slip to the eaves');
    else if(level.showOpening && !state.secretRouteId && !p.dodgeCooldown && p.grounded &&
      p.facing>0 && p.x>=seam.entry.x-8*level.tileSize && p.x<seam.entry.x-5*level.tileSize)
      teach('liftApproach','right','right','touchRun',w.language==='zh'?'跑到帘下，金线亮时点闪':'Run under the curtain. Slip on gold');
    else if(p.energy===content.rules.combat.maxEnergy && (near||b?.hp)) teach('teachTrio','i','lb','touchTrio');
    else if(p.x>level.goal.x-310) teach('teachGoal','right','right','touchRun');
    else if(enemyOf(near?.kind)?.behavior === 'ranged') teach('teachSeed','l','rb','touchDodge');
    else if(enemyOf(near?.kind)?.behavior === 'shield') teach('teachGuard','k','y','touchHeavy');
    else if(near) {
      const def=enemyOf(near.kind), tip=w.language==='zh'?def.hintZh:def.hintEn;
      const dodge=enemyOf(near.kind)?.behavior === 'fly';
      teach(tip?near.kind:'teachFight',dodge?'l':'j',dodge?'rb':'x',dodge?'touchDodge':'touchLight',tip);
    }
    else if(seam && !state.secretRouteId && Math.abs(p.x-seam.entry.x)<140)
      teach(level.shuttles?.length?'teachUnder':'teachSecret',level.shuttles?.length?'down':'space',
        level.shuttles?.length?'down':'a',level.shuttles?.length?'touchRun':'touchJump',w.language==='zh'?seam.hintZh:seam.hintEn);
    else if(level.vents?.some(v=>Math.abs(p.x-v.x)<150 && Math.abs(p.y-v.y)<80)) teach('teachVent','space','a','touchJump');
    else if(level.shuttles?.some(deck=>Math.abs(p.x-deck.x)<175)) teach('teachShuttle','right','right','touchRun');
    else if(p.grounded && lowStepAhead(p.x,p.y,p.facing)) teach('teachStep','space','a','touchJump');
    else if(!p.grounded && p.jumpsRemaining===1) teach('teachAir','space','a','touchJump');
    else if(p.x>level.anchor.x+300 || (p.x>level.start.x+70 && p.x<level.wicks[0].x-18))
      teach('teachGap','space','a','touchJump');
    else if(p.x>level.start.x+70 && !state.pickedIds.includes(level.wicks[0].id))
      teach('teachWick','right','right','touchRun');
    else teach('teachRun','right','right','touchRun');
  }
  update();
  return update;
}
