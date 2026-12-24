import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { content } from '../data.ts';
import { enemyPoint } from '../rules.ts';
import { state, type Enemy } from '../state.ts';
import { sound } from '../audio.ts';
import { head } from './screen-fit.ts';
import { mountPrint } from './prints.ts';
import { board, edgeOf, uiFont } from './street.ts';

const ivory=0xffe7bc, jade=0x8ee6cd, amber=0xffc36e, ink=0x182337, vermilion=0xe78772;

/** The cord follows the wave table, including any boss waves a creator adds. */
export function hangWaveCord(game:PlayGame) {
  const knots=content.waves;
  const rope=game.sprite(undefined,head(game));
  const g=rope.graphics;
  const left=47, right=403, y=93;
  g.lineStyle(4,ink,.94).moveTo(left-10,y).lineTo(right+10,y)
    .lineStyle(1.5,0xb98c65).moveTo(left-10,y).lineTo(right+10,y);
  knots.forEach((k,i)=>{
    const x=left+(right-left)*i/Math.max(1,knots.length-1);
    const selected=k.number===state.wave, cleared=k.number<=state.wavesCleared;
    const face=selected?ivory:cleared?amber:ink;
    const border=selected?amber:cleared?0xe5a04f:0xb79572;
    g.beginFill(face).lineStyle(selected?2:1.5,border);
    if(k.boss) g.moveTo(x,y-5).lineTo(x+5.5,y).lineTo(x,y+5).lineTo(x-5.5,y).lineTo(x,y-5);
    else g.drawCircle(x,y,selected?3.8:2.7);
    g.endFill();
    if(selected) g.lineStyle(1.2,ivory,.94).drawCircle(x,y,7.2);
  });
  // The knot of this wave is a lit bead.
  const now=knots.findIndex(k=>k.number===state.wave);
  if(now<0) return;
  const light=game.sprite(g=>g.lineStyle().beginRadialGradientFill(0,0,24,[{offset:0,color:0xffd88a,alpha:.9},
    {offset:.35,color:0xffa838,alpha:.4},{offset:1,color:0xff7a2a,alpha:0}]).drawCircle(0,0,24).endFill(),rope);
  light.blendMode='add';
  light.x=left+(right-left)*now/Math.max(1,knots.length-1);light.y=y;
}

/** A bar with light along its upper edge. */
function bar(g:Graphics,x:number,y:number,width:number,height:number,light:number,dark:number,corner:number) {
  if(width>0) g.lineStyle(0).beginLinearGradientFill(0,y,0,y+height,[{offset:0,color:light},{offset:.55,color:dark},{offset:1,color:dark}])
    .drawRoundRect(x,y,width,height,corner).endFill();
}

function ring(g:Graphics,x:number,y:number,color:number,r:number) {
  g.lineStyle(3.6,ink,.96).drawCircle(x,y,r);
  g.lineStyle(2,color,.98).drawCircle(x,y,r);
  g.beginFill(color).lineStyle(0).drawRoundRect(x-2.5,y-r-4,5,6,2).endFill();
}

function stitch(g:Graphics,x:number,y:number) {
  g.lineStyle(4,ink).moveTo(x-4,y).lineTo(x+4,y).moveTo(x,y-4).lineTo(x,y+4)
    .lineStyle(2.2,jade).moveTo(x-4,y).lineTo(x+4,y).moveTo(x,y-4).lineTo(x,y+4);
}

function groundMarks(g:Graphics,e:Enemy) {
  const intent=e.intent;
  if(!intent) return;
  const {columnX,rowY,rowPitch,gateRow}=content.rules;
  const p=enemyPoint(e);
  const nextY=p.y+rowPitch;
  if(intent.kind==='step') {
    const landing=columnX[intent.col], sx=Math.sign(landing-p.x);
    g.lineStyle(2,amber,.83).moveTo(p.x+sx*8,p.y+16)
      .lineTo(p.x+sx*23,nextY-9).lineTo(landing-sx*4,nextY-9);
    if(sx) g.moveTo(landing-sx*11,nextY-15).lineTo(landing-sx*4,nextY-9).lineTo(landing-sx*11,nextY-3);
    g.lineStyle(1.3,amber,.68).drawEllipse(landing-14,nextY+5,28,8);
  } else if(intent.kind==='guard' || intent.kind==='heal') {
    const ally=state.enemies.find(target=>target.id===intent.targetId);
    if(!ally) return;
    const end=enemyPoint(ally), healing=intent.kind==='heal';
    const c=healing?0xc1ffab:jade;
    const cx=(p.x+end.x)/2,cy=Math.max(p.y,end.y)+(healing?57:34);
    g.lineStyle(4.5,ink,.95).moveTo(p.x,p.y+16).curveTo(cx,cy,end.x,end.y+18)
      .lineStyle(healing?2.6:1.7,c).moveTo(p.x,p.y+16).curveTo(cx,cy,end.x,end.y+18);
    g.lineStyle(1.5,c).drawEllipse(end.x-13,end.y+15,26,9);
    if(healing) stitch(g,cx,(p.y+16+end.y+18+cy*2)/4);
  } else if(intent.kind==='summon') {
    const y=rowY+content.enemies[e.kind].summonRow!*rowPitch;
    for(const col of intent.columns??[]) {
      const x=columnX[col];
      // Tiny empty cut-paper seats mark the exact two summoning cells.
      g.lineStyle(2,amber).beginFill(ink,.9).moveTo(x-14,y).lineTo(x-8,y-7).lineTo(x,y-1)
        .lineTo(x+8,y-7).lineTo(x+14,y).lineTo(x+10,y+11).lineTo(x-10,y+11).lineTo(x-14,y).endFill();
      g.lineStyle(1.4,ivory).moveTo(x-5,y+5).lineTo(x+5,y+5);
    }
  } else if(intent.kind==='ward') {
    for(const col of intent.columns??[]) {
      const x=columnX[col], top=rowY+5, bottom=rowY+rowPitch*gateRow-13;
      g.lineStyle(0).beginFill(vermilion,.095).drawRect(x-16,top,32,bottom-top).endFill();
      for(const sign of [-1,1]) for(let y=top+13;y<bottom-9;y+=25) {
        g.lineStyle(1.5,vermilion,.83).moveTo(x+sign*16,y).lineTo(x+sign*16,y+9);
      }
      ring(g,x,top+5,vermilion,7);ring(g,x,bottom-5,vermilion,6);
    }
  }
}

function bossCondition(w:WingContext,e:Enemy) {
  const def=content.enemies[e.kind], en=w.language==='en';
  if(e.armorBrokenTurn===state.turn && def.brokenZh) return en?def.brokenEn:def.brokenZh;
  if(e.intent?.kind==='reforge') return en?def.reforgeEn:def.reforgeZh;
  if(e.intent?.kind==='summon' || e.intent?.kind==='ward') return en?def.omenEn:def.omenZh;
  if(e.exposed) return w.text('bossExposed',{n:def.exposedDamage});
  if(e.intent?.kind==='step') return w.text('bossStep',{dir:e.intent.col<e.col?'←':'→'});
  if(e.lastCast?.turn===state.turn-1) return e.lastCast.kind==='reforge' ?
    (en?def.reforgedEn:def.reforgedZh) : (en?def.castEn:def.castZh);
  return e.armor?w.text('bossGuard'):w.text('armorBreak');
}

/** Red rings, folded paper seats and green stitches remain legible with motion disabled.
 * All locations come from the actual pending command. No animation predicts a different target. */
export function makeEnemySigns(game:PlayGame,w:WingContext,sign?:Sprite) {
  const floor=game.sprite();
  // The boss's board hangs where the sign of the game was, above the field, and leaves the entrance row free for summons.
  const boss=game.sprite(g=>board(g,14,8,358,74,18,.98),head(game));
  const line=(x:number,y:number,size:number,color:number,align:'left'|'right',bold=false)=>game.text('',{x,y,size,color,align,bold,
    baseline:'middle',layer:boss,fontFamily:uiFont,retainLastText:true,...edgeOf(color,size)});
  const title=line(27,30,20,amber,'left',true);
  const condition=line(358,31,18,ivory,'right');
  const vitals=line(27,60,18,ivory,'left');
  const meter=game.sprite(undefined,boss);
  const armorSeal=mountPrint(game,w,'ui-armor',{x:222,y:62,width:14,height:14,layer:boss,role:'boss-armor'});
  let last='',announced='';
  return ()=>{
    const key=[state.turn,w.language,...state.enemies.map(e=>[e.id,e.row,e.col,e.hp,e.armor,
      e.intent?.kind,e.intent?.col,e.intent?.columns,e.intent?.targetId,e.exposed,e.armorBrokenTurn,
      e.lastCast?.turn,e.lastCast?.kind].join(','))].join('/');
    if(key===last) return;
    last=key;
    const g=floor.graphics;
    g.clear();
    for(const e of state.enemies) groundMarks(g,e);
    const e=state.enemies.find(enemy=>!!content.bosses[enemy.kind]);
    boss.visible=!!e;
    if(sign) sign.visible=!e;
    if(!e) return;
    const def=content.bosses[e.kind];
    if(e.intent && announced!==e.id+'/'+state.turn+'/'+e.intent.kind) {
      announced=e.id+'/'+state.turn+'/'+e.intent.kind; sound(game,'omen');
    }
    title.text=w.language==='en'?def.en:def.zh;
    condition.text=bossCondition(w,e);
    vitals.text=w.text('bossVitals',{hp:e.hp,max:e.maxHp,armor:e.armor});
    armorSeal.visible=e.armor>0;
    const m=meter.graphics;
    m.clear().lineStyle(1,0x05080f,.9).beginFill(0x2b1a22).drawRoundRect(234,50,123,10,8).endFill()
      .beginFill(0x182b30).drawRoundRect(234,63,123,7,6).endFill();
    bar(m,235.5,51.5,120*e.hp/e.maxHp,7,0xffc0a0,0xe2563a,6);
    if(e.armor>0) bar(m,235.5,64.5,120*Math.min(1,e.armor/def.armor),4,0xd6fff2,0x55c9ac,4);
  };
}

/** Each cutout retains its printed face. Hinged contour marks change silhouette as the
 * wooden shutters, accordion pleats or bronze rings open and shut. */
export function markEnemy(plate:Sprite,e:Enemy) {
  const g=plate.graphics;
  g.clear();
  const def=content.enemies[e.kind];
  const boss=!!content.bosses[e.kind];
  if(def.hideFullHealth && e.hp===e.maxHp && !e.armor) return;
  const width=boss?38:27, y=boss?30:22;
  g.lineStyle(0).beginFill(0x070b14,.95).drawRoundRect(-width/2-1.5,y-1.5,width+3,e.armor?10:7,4).endFill();
  bar(g,-width/2,y,width*e.hp/e.maxHp,4,0xffd9a4,0xe8743c,2);
  if(e.armor>0) bar(g,-width/2,y+5,width*Math.min(1,e.armor/(def.armor||3)),2.5,0xd6fff2,0x55c9ac,1);
  if(e.exposed) g.lineStyle(2,amber,.92).drawCircle(0,-1,22);
  if(e.shell==='folded') {
    for(const side of [-1,1]) {
      g.lineStyle(1.7,amber).beginFill(0x612b2b,.96).moveTo(side,-11).lineTo(side*14,-15)
        .lineTo(side*14,13).lineTo(side,18).lineTo(side,-11).endFill();
      ring(g,side*5,0,amber,2);
    }
  } else if(e.shell==='broken'){
    for(const side of [-1,1]) g.lineStyle(2,ivory).moveTo(side*19,-12).lineTo(side*16,-3)
      .lineTo(side*21,1).lineTo(side*17,11);
  }
  if(e.intent?.kind==='heal') {
    // The knot above the needle and the cross on the thread identify healing at a glance.
    g.lineStyle(2,jade).moveTo(-8,-22).lineTo(7,-32);
    ring(g,7,-32,jade,2.6);
  }
  if(!boss) return;
  if(e.armor===0) {
    for(const side of [-1,1]) g.lineStyle(2.2,amber).moveTo(side*27,6).lineTo(side*23,11)
      .lineTo(side*27,12).lineTo(side*22,18);
  }
  if(e.intent?.kind==='summon') {
    for(const side of [-1,1]) g.lineStyle(1.8,amber).beginFill(0x903d32,.92)
      .moveTo(side*22,5).lineTo(side*37,-12).lineTo(side*34,7).lineTo(side*29,5)
      .lineTo(side*26,13).lineTo(side*22,5).endFill();
  } else if(e.lastCast?.kind==='summon' && e.lastCast.turn===state.turn-1) {
    for(const side of [-1,1]) g.lineStyle(2,amber).moveTo(side*22,6).lineTo(side*31,1)
      .lineTo(side*33,6).lineTo(side*39,2);
  } else if(e.intent?.kind==='reforge' || (e.lastCast?.kind==='reforge' && e.lastCast.turn===state.turn-1)){
    ring(g,-4,9,jade,7);ring(g,4,9,jade,7);stitch(g,0,-5);
  } else if(e.intent?.kind==='ward') {
    ring(g,-25,4,vermilion,6);ring(g,25,4,vermilion,6);
  } else if(e.lastCast?.kind==='ward' && e.lastCast.turn===state.turn-1) {
    ring(g,0,10,jade,8);
  }
}
