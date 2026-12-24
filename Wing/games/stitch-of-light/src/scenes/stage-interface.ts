import type { Graphics, PlayGame, PlayText, Sprite, TextRun } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { currentLevel, state } from '../state.ts';
import { actLabel, bossMoveOf, content, enemyOf, heroOf } from '../data.ts';
import { canLift } from '../silk-lift.ts';
import { actionEdges } from '../action-edges.ts';
import { paperGlyph } from './paper-glyph.ts';
import { paperUi } from './paper-ui.ts';
import { board, cream, edge, edgeOf, gauge, gold, lampLight, notice, page, passage, theme } from './chrome.ts';
import { onScreen, safeEdges } from './screen-fit.ts';

/** The words of the stage keep to their boards and keys, so they are drawn once and never measured by hand. */
const printed = (color: number, size: number = theme.font.caption) => ({ size, color, ...edgeOf(color, size) });

/** A round lacquered key: lit from above on the left, with a gold rim. */
function keycap(radius: number, light: number, dark: number) {
  return (g: Graphics) => g.lineStyle(2.5, 0xe8b863).beginRadialGradientFill(-radius * .3, -radius * .45, radius * 1.7, [
    { offset: 0, color: light }, { offset: .55, color: dark }, { offset: 1, color: 0x14060a }
  ]).drawCircle(0, 0, radius - 2).endFill()
    .lineStyle(1, 0xfff0c0, .34).drawCircle(0, 0, radius - 6).lineStyle();
}

/** The stick and the keys as they stand on this screen. A touch control takes its touches where it was made, so they are
 * mounted anew when the screen changes, and never moved. */
function mountKeys(game:PlayGame, w:WingContext, run:(direction:number)=>void, tap:(key:string)=>void) {
  const {left,right,bottom}=safeEdges(game);
  // Low in the corner, below the lead's feet: every scene starts the lead at x 80, above this stick.
  const stick=game.touchStick({x:left+84,y:bottom-58,radius:42,always:true});
  const knob=stick.getChildAt(0) as Sprite;
  const disc=paperGlyph(game,w,stick,'ui-actions',0,0,0,97);
  stick.setChildIndex(disc,0);
  paperGlyph(game,w,knob,'ui-actions',1,0,0,44);
  // The stick keeps its native dragging and multi-touch. Its two sides can also
  // be activated independently, so a reader can keep running while choosing a jump.
  for (const direction of [-1,1]) {
    const side = game.sprite(g => g.beginFill(0, .001).drawRect(-38,-38,76,76).endFill(),stick);
    side.x = direction * 38;
    side.y = -32;
    game.onTap(side, activation => { if (activation.source === 'semantic') run(direction); },
      { name: w.text(direction < 0 ? 'runLeft' : 'runRight') });
  }
  const lower = game.sprite(g => g.beginFill(0,.001).drawRect(-38,-38,76,76).endFill(),stick);
  lower.y = 44;
  // Use the same down+jump command as a finger pushing the stick down while jumping.
  game.onTap(lower, activation => { if (activation.source === 'semantic') tap('drop'); }, { name: w.text('dropThrough') });
  const buttons=[
    {text:'touchJump', key:'space',dx:70,dy:72,r:50,light:0xffe9a6,dark:0xc97d24},
    {text:'touchLight',key:'j',dx:173,dy:64,r:39,light:0x8d6250,dark:0x33191b},
    {text:'touchHeavy',key:'k',dx:172,dy:158,r:39,light:0xb8643a,dark:0x4d2016},
    {text:'touchDodge',key:'l',dx:266,dy:110,r:39,light:0x5fa09b,dark:0x153a3c},
    {text:'touchTrio',key:'i',dx:70,dy:181,r:39,light:0xd6523f,dark:0x601519}
  ].map((def,i)=>{
    const button=game.touchButton(w.text(def.text),{x:right-def.dx,y:bottom-def.dy,
      radius:def.r,color:0xffcf80,key:def.key,always:true});
    const words=button.getChildAt(0) as PlayText;
    const face=game.sprite(keycap(def.r,def.light,def.dark),button);
    button.setChildIndex(face,0);
    const glyph=paperGlyph(game,w,face,'ui-actions',i+2,0,i ? -12 : -10,i ? 38 : 46);
    words.y=i ? 14 : 21; words.size=theme.font.caption;
    Object.assign(words,{color:cream,stroke:3.5,strokeColor:i ? edge : 0x5a2a0c});
    game.onTap(button, activation => { if (activation.source === 'semantic') tap(def.key); }, { name: w.text(def.text) });
    return {button,face,glyph,key:def.key};
  });
  const loop=game.sprite(g=>{
    g.lineStyle(3,0xffdc79).drawCircle(0,0,38);
    for (const side of [-1,1]) g.lineStyle(2,0xfff4b6).moveTo(side*23,-23)
      .lineTo(side*17,-29).lineTo(side*10,-23);
  },buttons[3].face);
  loop.visible=false;
  const trioButton=buttons[4].button;
  const tag=game.sprite(g=>board(g,-33,-15,66,30,12),trioButton);
  tag.y=-55;
  const amount=game.text('',{x:0,y:0,align:'center',baseline:'middle',bold:true,retainLastText:true,...printed(0xffe3a5),layer:tag});
  // With a full lamp the key itself is lit. The light is a gradient that is added to the stage behind the key.
  const halo=lampLight(game,trioButton,0,0,76,76,.95,0xffb23e);
  trioButton.setChildIndex(halo,0);
  const rim=game.sprite(g=>g.lineStyle(3.5,0xffe39a).drawCircle(0,0,37),trioButton);
  return {buttons,loop,
    remove() { game.remove(stick); for(const {button} of buttons) game.remove(button); },
    charge(share:number) {
      halo.visible=rim.visible=share>=1; tag.visible=share<1;
      if(amount.text!==Math.round(100*share)+'%') amount.text=Math.round(100*share)+'%';
      if(halo.visible && !game.reducedMotion) halo.alpha=.72+.28*Math.sin(state.elapsed*5);
    }
  };
}

/** touchStick and touchButton own separate pointers. Wing routes their axis
 * and press edges into the same PlayKeys sample used by keyboard and pad. */
export function stageInputs(game:PlayGame, w:WingContext) {
  const level=currentLevel(), max=content.rules.combat.maxEnergy;
  let readerMove = 0, dropRequested = false;
  const taps = new Set<string>();
  const mount = () => mountKeys(game,w,
    direction => { readerMove = readerMove === direction ? 0 : direction; },
    key => { if (key === 'drop') { dropRequested = true; taps.add('space'); } else taps.add(key); });
  let keys:ReturnType<typeof mountKeys> | undefined;
  // The thumbs reach the corners of the screen, whatever its shape: outside the design on a long phone, clear of a notch.
  onScreen(()=>{ keys?.remove(); keys=mount(); keys.charge(state.player.energy/max); });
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
  // A recovery notice must never sit between the player and the next foe.
  let last:Sprite | undefined;
  function cue(reason:string, energy:number) {
    if (last?.parent) last.visible=false;
    last=notice(game,w,w.text(reason,{n:max-energy}),game.safe.y+134,reason==='waitStrike'?.36:.83);
  }
  let down=false, move=0, dropTick=false;
  return {
    get pressingDown() { return down || dropTick; },
    sample() {
      const k=game.keys, {buttons,loop,charge}=keys!;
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
      charge(p.energy/max);
    },
    next() {
      const command = {move,down:down || dropTick,jump:jump.read(true),dodge:dodge.read(true),light:light.read(),heavy:heavy.read(),ultimate:trio.read(true)};
      if (command.jump) dropTick=false;
      return command;
    }
  };
}

/** A number that springs off a blow and fades. Light letters with a dark edge read on the cloth, on a puppet and in front
 * of the lamp alike. */
export function leap(game:PlayGame,words:string,x:number,y:number,color:number,size:number,rise=30,rim=0x4a130e) {
  const number=game.text(words,{x,y,size,color,stroke:size>30?5.5:4,strokeColor:rim,bold:true,align:'center',baseline:'middle',layer:page(game)});
  const large=game.reducedMotion ? 1 : 1.14;
  if(!game.reducedMotion) number.scaleX=number.scaleY=.5;
  game.tween(number).to({y:y-rise,scaleX:large,scaleY:large},.2,'backOut').to({y:y-rise-14,alpha:0},.46,'quadIn')
    .call(()=>game.remove(number));
}

/** A gauge of the lead with its emblem, its name and its numbers. */
function meter(game:PlayGame,w:WingContext,layer:Sprite,y:number,light:number,dark:number,emblem:number,name:string) {
  const {track,fill}=gauge(game,layer,12,y,246,25,light,dark);
  paperGlyph(game,w,track,'ui-marks',emblem,15,12.5,24);
  game.text(name,{x:31,y:13,baseline:'middle',...printed(cream),layer:track});
  const words=game.text('',{x:236,y:13,align:'right',baseline:'middle',bold:true,retainLastText:true,...printed(cream),layer:track});
  return (value:number,most:number)=>{ fill(value/most); words.text=value+' / '+most; };
}

export function stageHud(game:PlayGame,w:WingContext) {
  const level=currentLevel(), hero=heroOf(state.heroId), zh=w.language==='zh';
  const lead=game.sprite(g=>board(g,0,0,270,96),page(game));
  game.text(zh?hero.nameZh:hero.nameEn,{x:15,y:20,baseline:'middle',bold:true,...printed(0xffdf9c,24),layer:lead});
  const life=meter(game,w,lead,35,0xff9a7c,0xc22f28,2,w.text('hudVital'));
  const lamp=meter(game,w,lead,64,0xffe699,0xd98a22,3,w.text('hudFire'));
  // The scene, and its three wicks: each lights up in its place as it is found.
  const tallyWidth=270, tally=game.sprite(g=>board(g,0,0,tallyWidth,72),page(game));
  const stageName=w.text('stageTag',{act:actLabel(level,w.language),name:zh?level.nameZh:level.nameEn});
  passage(game,w,stageName,tallyWidth/2,20,tallyWidth-16,26,theme.font.caption,0xf6cf93,{layer:tally,maxLines:1});
  const wickText=game.text('',{x:tallyWidth/2+27,y:51,align:'center',baseline:'middle',bold:true,retainLastText:true,...printed(cream,23),layer:tally});
  const wicks=level.wicks.map((_,i)=>{
    const mount=game.sprite(undefined,tally);
    mount.x=33+i*26; mount.y=50;
    const light=lampLight(game,mount,0,0,21,21,.9);
    const pic=w.slot2d('wick',{layer:mount,width:25,height:29,role:'decoration',fallbackDraw(){}});
    return {light,pic};
  });
  // What to do now, on one board between the stick and the keys. The key to press is the bright word of the line.
  const strip=paperUi(game,w).box({in:page(game),x:0,y:0,layout:'column',align:'center',justify:'end'});
  const plate=paperUi(game,w).box({in:strip,layout:'row',padding:[8,20,7,18]});
  const lacquer=game.sprite(undefined,plate);
  const hint=paperUi(game,w).label({in:plate,align:'center',wordWrap:true,lineSpacing:3,...printed(cream)});
  onScreen(()=>{
    const {left,right,top,bottom}=safeEdges(game);
    lead.x=left+14; lead.y=top+12;
    // The pause seal stands in the corner, 76 wide.
    tally.x=right-100-tallyWidth; tally.y=top+12;
    strip.set({x:left+150,y:bottom-110,width:right-316-left-150,height:100});
    hint.set({maxWidth:right-316-left-150-36});
  });
  let hintId='';
  function teach(id:string,key:string,pad:string,touch:string,custom?:string) {
    const signature=[id,game.device,w.language].join('/');
    if(hintId===signature) return;
    hintId=signature;
    const keys:Record<string,string>={space:w.text('keySpace'),right:'→',down:'↓',j:'J / K',l:'L',k:'K',i:'I / U'};
    // Directions print as arrows in both languages; pad buttons keep their printed names (A, RB, LB …).
    const control=game.device==='touch'?w.text(touch):game.device==='gamepad'?(pad==='right'?'→':pad==='down'?'↓':pad.toUpperCase()):keys[key];
    const press:TextRun={text:control,color:gold,bold:true};
    hint.text=[press,'   '+(custom??w.text(id))];
    // The words are drawn a moment after they are set. Their board changes with them.
    const frame=()=>{ if(!lacquer.isDisposed) board(lacquer.graphics.clear(),0,0,plate.width,plate.height,14); };
    void hint.ready.then(frame,frame);
  }
  function lowStepAhead(x:number,y:number,facing:number) {
    const size=level.tileSize, row=Math.floor((y-1)/size);
    const col=Math.floor((x+facing*(content.rules.motion.width/2+size))/size);
    return level.map[row]?.[col]==='#' && level.map[row-1]?.[col]==='.';
  }
  let lastHp=-1,lastEnergy=-1,lastWicks='';
  const seam=content.secrets.find(s=>s.levelId===level.id);
  function update(pressingDown=false) {
    const p=state.player;
    if(p.hp!==lastHp) {lastHp=p.hp;life(p.hp,p.maxHp);}
    if(p.energy!==lastEnergy) {lastEnergy=p.energy;lamp(p.energy,content.rules.combat.maxEnergy);}
    const found=state.pickedIds.join();
    if(found!==lastWicks || !wickText.text) {
      lastWicks=found;
      wickText.text=w.text('hudWicks',{n:state.pickedIds.length,m:level.wicks.length});
      wicks.forEach(({light,pic},i)=>{light.visible=state.pickedIds.includes(level.wicks[i].id);pic.alpha=light.visible?1:.3;});
    }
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
  /** `lampAt` is where the light of a wick flies to: the emblem of the lamp's bar. */
  return {update,lampAt:()=>({x:lead.x+27,y:lead.y+76})};
}
