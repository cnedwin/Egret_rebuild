import { mountPrint } from './prints.ts';
import { makeKeeper } from './keeper-paper.ts';
import { makePuppet } from './folded-cast.ts';
import { drumShell } from '../projectiles.ts';
import { landingTurn, rhythm, type Rhythm } from '../paper-beats.ts';
import { formationAtRest, paperTarget, sightGuide } from '../formation-sight.ts';
import type { Graphics, PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { countText, feel, content, type Point } from '../data.ts';
import { enemyPoint, trajectoryInfo } from '../rules.ts';
import { state, type Projectile } from '../state.ts';
import { aimLength, gateCapacity } from '../workshop.ts';
import { impactFrame, inkLimits } from '../impact-frame.ts';
import { salvoPose, signatureTiming } from '../signature-timing.ts';
import { sound } from '../audio.ts';
import { makeFightEffects } from './fight-effects.ts';
import { makeCorridorView } from './corridor-view.ts';
import { hangWaveCord, makeEnemySigns, markEnemy } from './enemy-signs.ts';
import { makeLaneLights } from './lane-lights.ts';
import { tubeName } from './tube-rack.ts';
import { head, page } from './screen-fit.ts';
import { lampLight } from './light.ts';
import { board, label, uiFont } from './street.ts';
import { beadsForFlight, showWeaponMark, trailInk, type WeaponMark } from './tube-effects.ts';

const gold = 0xffcb74, ivory = 0xffedc4, ink = 0x181a26;

// Prints can be replaced by the creator. While a new PNG decodes, these small
// paper silhouettes preserve the face, launcher and brightness of the lane.
function impSilhouette(g:Graphics) {
  g.lineStyle(1.3,gold).beginFill(0xa23935).moveTo(-19,-22).lineTo(-12,-18).lineTo(-10,-9)
    .lineTo(10,-9).lineTo(13,-18).lineTo(19,-22).lineTo(17,-5).lineTo(14,1)
    .lineTo(18,15).lineTo(12,14).lineTo(12,23).lineTo(4,23).lineTo(2,14)
    .lineTo(-2,14).lineTo(-5,23).lineTo(-13,23).lineTo(-13,14).lineTo(-18,16)
    .lineTo(-14,1).lineTo(-18,-5).lineTo(-19,-22).endFill();
  g.lineStyle(1.6,ivory).moveTo(-11,-3).lineTo(-4,-1).moveTo(11,-3).lineTo(4,-1)
    .moveTo(-5,5).lineTo(0,8).lineTo(5,5);
}
function keeperSilhouette(g:Graphics) {
  g.lineStyle(1.5,gold).beginFill(0x983d34).moveTo(-21,-20).lineTo(16,-20)
    .lineTo(20,-5).lineTo(32,21).lineTo(15,16).lineTo(18,38).lineTo(-26,38)
    .lineTo(-16,14).lineTo(-29,20).lineTo(-18,-8).lineTo(-21,-20).endFill();
  g.beginFill(0xde8f56).drawCircle(-3,-21,11).endFill()
    .beginFill(0x593236).moveTo(-24,-24).lineTo(-5,-42).lineTo(18,-26).lineTo(-24,-24).endFill();
}
function tubeSilhouette(g:Graphics) {
  g.lineStyle(1,gold).beginFill(0xbb463c).drawRoundRect(-5,-9,10,18,2).endFill()
    .lineStyle(1.6,ivory).moveTo(-4,-6).lineTo(4,-6).moveTo(-4,6).lineTo(4,6);
}

interface ImpArt {
  root:Sprite; actor:Sprite; plate:Sprite; paper:ReturnType<typeof makePuppet>;
  gridY:number; x:number; index:number; hp:number; armor:number; posture:string;
}
interface Mark { x: number; y: number; t: number }
interface FlightArt { marks:Mark[]; display?:{art:Sprite;trail:Sprite}; age:number; tube:string; charges:number; rotation:number; small:boolean }
interface Thrown { imp:ImpArt; x:number; y:number; dx:number; height:number; spin:number; age:number; time:number; killed:boolean; arrival?:number }

/** The puppet that the shot would strike first, traced in gold. One filter, on one puppet at a time. */
const aimedAt={outline:{color:0xffe08a,width:2}};

export function makeFightView(game: PlayGame, w: WingContext, sign?: Sprite) {
  const { rules, arena } = content;
  const imps = new Map<string, ImpArt>();
  const flights = new Map<string, FlightArt>();
  const props = new Map<string, Sprite>();
  const thrown = new Map<string,Thrown>();
  const aim = game.sprite();
  let aimed:ImpArt|undefined;
  hangWaveCord(game);
  const status = game.sprite(g => {
    board(g, 17, 102, 416, 43, 16);
    for (const x of [148, 301]) g.lineStyle(1, gold, .3).moveTo(x, 113).lineTo(x, 134);
  }, head(game));
  const fire = mountPrint(game,w,'ui-hp',{x:173,y:124,width:23,height:23,layer:status,role:'gate-health'});
  const wave = label(game, '', 82, 124, 20, gold, true, status, true);
  const hp = label(game, '', 237, 124, 20, ivory, true, status, true);
  const ammo = label(game, '', 365, 124, 19, ivory, false, status, true);

  // The gate line sits at the real breach row. Leave the top and the middle of the lane clear.
  const gateY = rules.rowY + rules.gateRow * rules.rowPitch;
  lampLight(game, game.world, (arena.left + arena.right) / 2, gateY, 215, 13, .32, 0xff5a32);
  game.sprite(v => {
    v.lineStyle(1.4, 0xff9a72, .8);
    for (let x = arena.left + 4; x < arena.right - 7; x += 19) v.moveTo(x, gateY).lineTo(x+8, gateY);
  });
  const threshold = game.sprite(v => board(v, -47, -13, 94, 26, 10, .9));
  threshold.x = arena.corridor.direction>0 ? arena.left+48 : arena.right-48;
  threshold.y = gateY-28;
  label(game,w.text('dangerLine'),0,0,18,0xffc69b,false,threshold);
  for (const ob of arena.obstacles) {
    const opt = {x: ob.x, y: ob.y, width: ob.radius*2.17, height: ob.radius*(ob.kind === 'lantern' ? 3.05 : 2.2),
      role: 'obstacle', label:content.mechanisms[ob.kind][w.language], id: ob.id};
    const item = mountPrint(game, w, ob.kind === 'lantern' ? 'prop-lantern' : 'prop-stump', opt);
    props.set(ob.id, item);
  }
  const lights=makeLaneLights(game,w);
  const mechanism=makeCorridorView(game,w);
  const enemySigns=makeEnemySigns(game,w,sign);
  props.set('rotor',mechanism.wheel);
  const effects=makeFightEffects(game,w);
  // The fire of the gate lights the paving about the keeper: the more of it is left, the brighter.
  const hearth = lampLight(game, game.world, rules.originX, rules.originY + 4, 168, 92, .62);
  const fires = gateCapacity();
  const cradle = game.sprite(v => {
    v.beginRadialGradientFill(0, 0, 47, [{offset:0,color:0xffb64a,alpha:.8},{offset:1,color:0xec862c,alpha:0}], 14)
      .drawEllipse(-47,-14,94,28).endFill();
    v.lineStyle(1.6, gold, .7).drawEllipse(-36,-8,72,16);
  });
  cradle.x = rules.originX;
  cradle.y = rules.originY + 22;
  mountPrint(game,w,'firing-desk',{x:rules.originX,y:rules.originY+28,width:114,height:29,role:'launcher-base'});
  const keeper=makeKeeper(game,w,keeperSilhouette);
  const chambers=new Map(Object.keys(state.inventory).map(id=>[id,mountPrint(game,w,content.tubes[id].slot,
    {x:rules.originX,y:rules.originY,width:17,height:27,role:'launcher',fallbackDraw:tubeSilhouette})]));
  // The lit fuse of the loaded tube. It is drawn once; only its place and its size change.
  const pulse = lampLight(game,game.world,0,0,26,26,.8,0xffa838);
  game.sprite(v=>v.beginFill(0xfff0c0).drawCircle(0,0,4).endFill(),pulse);
  let elapsed = 0;
  let preview:ReturnType<typeof trajectoryInfo>;
  let pathStamp = '';
  let loaded = '';
  let saluteLeft=0;
  let saluteOriginX=0;
  let foregroundSalute=false;
  let liveContact=0;
  let ringing=false;
  let lastShot='';

  // 每次绘制只印一次合计伤害。连锁、回声和试演的多步求解仍逐次进入命中规则。
  const readouts=impactFrame();
  // Status occupies the strip below the scoreboard. Damage keeps the target's
  // coordinates even when several neighbours lose their armor in one volley.
  const notice=game.sprite(g=>board(g,-88,-15,176,30,14,.97),head(game));
  notice.x=225;notice.y=163;notice.visible=false;
  const noticeText=label(game,'',0,0,18,gold,true,notice);
  let noticeUntil=0;
  function showStatus(text:string) {
    noticeText.text=text;notice.visible=true;noticeUntil=performance.now()+650;
  }
  // Damage is read over paper, lamps and sparks alike: large figures with a dark edge, and gold ones for a last blow.
  const numbers=Array.from({length:inkLimits.damageLabels},()=>{
    const node=game.text('',{size:34,bold:true,color:ivory,stroke:4,strokeColor:0x2a0b12,align:'center',baseline:'middle',
      layer:page(game),fontFamily:uiFont});
    node.visible=false;
    return {node,key:'',age:1,baseY:0,lift:0,size:.8};
  });
  const marks=Array.from({length:inkLimits.weaponMarks},()=>{
    const node=game.sprite();
    node.visible=false;
    return {node,age:1};
  });
  let markIndex=0,lastAccent=-Infinity,lastFall=-Infinity,lastOrdinaryBounce=-Infinity;
  const lastProp=new Map<string,number>();
  function printNumber(key:string,x:number,y:number,text:string,killed:boolean) {
    const slot=numbers.find(s=>s.key===key)??numbers.reduce((a,b)=>a.age>=b.age?a:b);
    // Neighbours that are struck together take turns, one low and one high, so no figure lies on another.
    if(slot.key!==key || !slot.node.visible)
      slot.lift=numbers.some(s=>s!==slot && s.age<.1 && Math.abs(s.node.x-x)<60 && Math.abs(s.baseY-y)<16)?32:0;
    slot.key=key;slot.baseY=y-slot.lift;slot.age=0;
    slot.size=killed?1:.8;slot.node.color=killed?0xffd75e:ivory;
    slot.node.text=text;slot.node.x=x;slot.node.y=Math.max(192,slot.baseY);slot.node.visible=true;slot.node.alpha=1;
  }
  function paintImpacts(dt:number) {
    if(notice.visible && performance.now()>=noticeUntil) notice.visible=false;
    const hits=readouts.take();
    const audible=hits.find(h=>h.killed&&!h.salvo)??hits.find(h=>!h.salvo);
    const now=performance.now();
    if(audible && now-lastAccent>=75) {
      lastAccent=now;
      sound(game,audible.killed?'crack':'pop',1,audible.x);
      if(!game.reducedMotion) {game.hitStop(feel(w,'hitStop'));game.shake(feel(w,'hitShake'),feel(w,'hitShakeTime'));}
    }
    for(const h of hits) {
      if(!h.salvo) effects.spark(h.x,h.y,6,rules.maxBounces);
      effects.flash(h.x,h.y,h.killed?1.9:1.2);
      printNumber(h.id,h.x,h.y-20,'−'+h.damage,h.killed);
      const puppet=imps.get(h.id);
      if(puppet && !h.killed && !thrown.has(h.id)) w.act(puppet.actor,'hit');
    }
    for(const s of numbers) if(s.node.visible) {
      const t=Math.min(1,s.age/.56);
      s.node.y=Math.max(192,s.baseY-(game.reducedMotion?0:28*t));
      s.node.alpha=t<.62?1:(1-t)/.38;
      s.node.scaleX=s.node.scaleY=s.size*(game.reducedMotion?1:1+.35*Math.max(0,1-s.age/.12)**2);
      s.node.visible=t<1;s.age+=dt;
    }
    for(const s of marks) if(s.node.visible) {
      const t=Math.min(1,s.age/.36);
      s.node.alpha=t<.4?1:(1-t)/.6;
      s.node.visible=t<1;s.age+=dt;
    }
  }

  function alignTargets() {
    for (const [index, enemy] of state.enemies.entries()) {
      if (enemy.hp <= 0) continue;
      const pos = enemyPoint(enemy);
      const posture=[enemy.row,enemy.col,enemy.shell,enemy.exposed,enemy.intent?.kind,enemy.intent?.col,enemy.armorBrokenTurn===state.turn,
        enemy.lastCast?.turn===state.turn-1?enemy.lastCast.kind:''].join('/');
      const present = imps.get(enemy.id);
      if (present) {
        if(present.hp!==enemy.hp || present.armor!==enemy.armor || present.posture!==posture) {
          if(present.armor>0 && !enemy.armor) {
            effects.confetti(pos.x,pos.y-11,10);
            sound(game,'crack',.78);
            showStatus(w.text('armorBreak'));
          }
          if(present.armor<enemy.armor) {
            effects.spark(pos.x,pos.y,5,rules.maxBounces);
            showStatus(w.text('bossGuard')+' +'+(enemy.armor-present.armor));
          }
          if(present.hp<enemy.hp) {
            showStatus(content.enemies[enemy.kind][w.language==='en'?'en':'zh']+' +'+(enemy.hp-present.hp));
          }
          markEnemy(present.plate,enemy);
          present.paper.sync(enemy);
          present.hp=enemy.hp; present.armor=enemy.armor; present.posture=posture;
        }
        if (present.gridY !== pos.y || present.x !== pos.x) {
          present.gridY = pos.y; present.x = pos.x;
          game.tween(present.root).to({x:pos.x, y:pos.y}, game.reducedMotion ? .01 : .25, 'quadOut');
        }
        continue;
      }
      const root = game.sprite();
      root.x = pos.x; root.y = pos.y;
      // Preserve the silhouette of red paper against a street of red lanterns.
      game.sprite(g=>g.beginRadialGradientFill(0,-3,34,[
        {offset:0,color:ink,alpha:.98},{offset:.61,color:ink,alpha:.8},
        {offset:1,color:ink,alpha:0}
      ],39).drawEllipse(-35,-44,70,82).endFill(),root);
      // A narrow shadow keeps the cut-paper feet attached to their assigned paving stone.
      const shadow = game.sprite(v => v.beginFill(ink,.53).drawEllipse(-18,12,36,9).endFill(), root);
      shadow.y = 1;
      game.sprite(v => v.lineStyle(1.4,0xffad55,.72)
        .moveTo(-17,16).curveTo(-2,22,15,16),root);
      const paper=makePuppet(game,w,root,enemy,index,impSilhouette);
      const plate=game.sprite(undefined,root);
      markEnemy(plate,enemy);
      imps.set(enemy.id,{root,actor:paper.actor,paper,plate,x:pos.x,gridY:pos.y,index,hp:enemy.hp,armor:enemy.armor,posture});
    }
    const live = new Set(state.enemies.filter(e => e.hp>0).map(e => e.id));
    for (const [id, imp] of imps) if (!live.has(id)) {
      imps.delete(id);
      game.tween(imp.root).to({y:gateY + 30, alpha:0}, .2, 'quadIn');
      game.after(.22, () => game.remove(imp.root));
    }
  }

  /** Moves the golden outline to another puppet, or takes it away. */
  function trace(imp?:ImpArt) {
    if(imp===aimed) return;
    if(aimed && !aimed.root.isDisposed) aimed.paper.body.renderEffect=undefined;
    aimed=imp;
    if(imp) imp.paper.body.renderEffect=aimedAt;
  }
  const settledFormation=()=>formationAtRest(state.enemies,enemyPoint,id=>imps.get(id)?.root);
  function drawAim() {
    const encore=state.phase==='cleared' && state.pendingIgnitionIds.includes(state.selectedTube);
    const ready = !state.shot && (state.phase==='front' || state.phase==='aim' || encore) && settledFormation();
    const chamber=chambers.get(state.selectedTube);
    for(const tube of chambers.values()) tube.visible=ready && tube===chamber;
    aim.visible = pulse.visible = ready;
    if (!ready || !chamber) {
      pathStamp='';
      trace(undefined);
      return;
    }
    const key = [state.aimAngle, state.selectedTube, aimLength(), state.ammoSpent, state.turn, state.enemies.length, state.corridorReadyTurn,
      Math.round(state.rotorAngle/2)].join('/');
    // 用与刚体相同的发射点、半径和机关坐标预测折点；角度或风车转动才重算，瞄线不向物理世界施力。
    if (key !== pathStamp) { preview = sightGuide(trajectoryInfo(state.aimAngle,rules.previewReflections,aimLength()), state.selectedTube); pathStamp = key; }
    const path=preview.points;
    const art = aim.graphics;
    art.clear();
    // Same launch parameters, inflated circles and wall coordinates as the physics adapter.
    // Rings mark actual projected impacts; evenly spaced light grains show the travel direction.
    let spacing = game.reducedMotion ? 5 : elapsed*25 % 15;
    let remaining=aimLength();
    for (let i=1; i<path.length && remaining>0; i++) {
      const a=path[i-1], b=path[i], dx=b.x-a.x, dy=b.y-a.y, len=Math.hypot(dx,dy);
      if (len<.001) continue;
      const visible=Math.min(len,remaining);
      remaining-=visible;
      const uncertain=preview.dynamicFrom>=0 && i-1>=preview.dynamicFrom;
      if(!uncertain && i===1) art.lineStyle(7,0x401a09,.8).moveTo(a.x,a.y)
        .lineTo(a.x+dx*visible/len,a.y+dy*visible/len);
      if(!uncertain) art.lineStyle(preview.entry?3:2, gold, (preview.entry?.91:.72)/i).moveTo(a.x,a.y).lineTo(a.x+dx*visible/len,a.y+dy*visible/len);
      art.lineStyle(0).beginFill(ivory,(uncertain?.43:.88)/i);
      for (let d=spacing; d<visible; d+=15) art.drawCircle(a.x+dx*d/len,a.y+dy*d/len, i===1?2.45:1.7);
      art.endFill();
      const clippedEnd=i===path.length-1 && preview.distance>=aimLength() && !preview.enemyId;
      if(!uncertain && visible===len && !clippedEnd) {
        if(i===1) {
          const r=game.reducedMotion?12:12+Math.sin(elapsed*5)*2;
          art.lineStyle(1.6,ivory,.85).moveTo(b.x-r,b.y).lineTo(b.x,b.y-r)
            .lineTo(b.x+r,b.y).lineTo(b.x,b.y+r).lineTo(b.x-r,b.y);
        }
        art.lineStyle(1.4, gold, .84/i).drawCircle(b.x,b.y,i===1?6.5:4);
      }
      spacing = (spacing - len%15 + 15)%15;
    }
    // The puppet that this shot would strike first is traced in gold, clear of armour, intent and health.
    // A rotor can still turn under the shot, so uncertain paths retain their dotted guide alone.
    const paper=paperTarget(preview,state.enemies);
    trace(paper && imps.get(paper.id));
    const theta = state.aimAngle*Math.PI/180;
    chamber.x = rules.originX + Math.sin(theta)*24;
    chamber.y = rules.originY - Math.cos(theta)*24;
    chamber.rotation = state.aimAngle;
    pulse.x=chamber.x; pulse.y=chamber.y-6;
    pulse.scaleX=pulse.scaleY=game.reducedMotion?1:1+Math.sin(elapsed*5)*.12;
  }

  function travel(p: Projectile) {
    if(state.shot && state.shot.id!==lastShot) {
      lastShot=state.shot.id;liveContact=0;ringing=false;
    }
    if(p.guided){liveContact=p.bounces;ringing=true;}
    let v = flights.get(p.id);
    if (!v) {
      v={marks:[],age:0,tube:p.tubeId??state.selectedTube,charges:0,rotation:0,small:p.generation>0};
      flights.set(p.id,v);
    }
    v.age += rules.step;
    v.charges=beadsForFlight(v.tube,p.bounces);
    // 记下固定物理步走过的弹心；渲染按年龄淡去旧点，低帧率也保留真实拐角。
    v.marks.push({x:p.x,y:p.y,t:v.age});
    const life = feel(w,'trailLife');
    while(v.marks.length && v.age - v.marks[0].t > life) v.marks.shift();
    v.rotation=Math.atan2(p.vx,-p.vy)*180/Math.PI;
  }
  function ribbons() {
    const live = new Set((state.shot?.projectiles ?? []).map(p => p.id));
    for (const [id,v] of flights) {
      if(!live.has(id)) {
        if(v.display){game.remove(v.display.art);game.remove(v.display.trail);}
        flights.delete(id);continue;
      }
      // 拖尾沿真实固定步采样，只有跨过显示帧的弹芯才占用图槽。
      const head=v.marks[v.marks.length-1];
      if(!v.display) {
        const trail=game.sprite(),art=game.sprite();
        lampLight(game,art,0,-5,v.small?34:54,v.small?34:54,.8,0xffa236);
        mountPrint(game,w,content.tubes[v.tube].slot,{x:0,y:2,layer:art,
          width:v.small?12:20,height:v.small?18:29,role:'projectile',fallbackDraw:tubeSilhouette});
        // A dark keyline separates the hot, solid nose from gold rail ink.
        const core=game.sprite(g=>{
          const r=v.small?4.5:7;
          g.lineStyle(2.5,0x191a29).beginRadialGradientFill(0,-r-1,r+1,[{offset:0,color:0xffffff},{offset:.4,color:0xfff2b4},
            {offset:.78,color:0xffc34c},{offset:1,color:0xff9426}]).drawCircle(0,-r,r).endFill();
        },art);
        w.tag(core,{id:'hot-core-'+id,role:'projectile-light'});
        v.display={art,trail};
      }
      v.display.art.x=head.x;v.display.art.y=head.y;v.display.art.rotation=v.rotation;
      const a=v.display.trail.graphics; a.clear();
      const pattern=content.tubes[v.tube].inkPattern??v.tube;
      for (let n=1;n<v.marks.length;n++) {
        const prev=v.marks[n-1], next=v.marks[n], t=n/v.marks.length;
        const color=trailInk[pattern]??gold;
        if(!game.reducedMotion) {
          a.lineStyle(4+16*t,color,.13*t).moveTo(prev.x,prev.y).lineTo(next.x,next.y);
          a.lineStyle(1+7*t,color,.5*t).moveTo(prev.x,prev.y).lineTo(next.x,next.y);
        }
        a.lineStyle(1+(game.reducedMotion?2:2.6)*t,game.reducedMotion?color:0xffe0a4,.92*t)
          .moveTo(prev.x,prev.y).lineTo(next.x,next.y);
        // Keep glyph spacing in fixed-step samples, independent of render cadence.
        const behind=v.marks.length-1-n;
        if(behind%4!==2) continue;
        a.lineStyle(1.2,color,.97);
        if((pattern==='bead'||pattern==='tally') && Math.floor(behind/4)<v.charges) {
          a.beginFill(ivory,.95).drawCircle(next.x,next.y,3.8).endFill();
        } else if(pattern==='rattle') {
          a.drawCircle(next.x,next.y,3+t*2.2);
        } else if(pattern==='snap') {
          a.moveTo(next.x,next.y-3).lineTo(next.x+2.5,next.y).lineTo(next.x,next.y+3).lineTo(next.x-2.5,next.y).lineTo(next.x,next.y-3);
        } else if(pattern==='seal'){
          a.drawRect(next.x-2.5,next.y-2.5,5,5);
        } else if(pattern==='wick'){
          a.drawCircle(next.x,next.y,2);
        } else if(pattern==='spool'||pattern==='tassel'){
          const dx=next.x-prev.x,dy=next.y-prev.y,length=Math.max(1,Math.hypot(dx,dy));
          const ox=-dy/length*4,oy=dx/length*4;
          if(pattern==='spool')
            a.moveTo(prev.x+ox,prev.y+oy).lineTo(next.x,next.y).lineTo(prev.x-ox,prev.y-oy);
          else a.moveTo(next.x+ox,next.y+oy).lineTo(prev.x+ox,prev.y+oy+4)
            .moveTo(next.x-ox,next.y-oy).lineTo(prev.x-ox,prev.y-oy+4);
        }
      }
    }
  }
  function hit(id:string,x:number,y:number,damage:number,killed:boolean,last:boolean,salvo=false) {
    readouts.add({id,x,y,damage,killed,salvo});
    w.emitEvent('hit',tubeName(w),{id,damage});
    const imp=imps.get(id);
    if (!imp) return;
    if (!salvo && !killed) {
      imp.paper.struck(damage);
      return;
    }
    if (killed) imps.delete(id);
    const side = imp.x<rules.originX?-1:1;
    // Keep the whole puppet intact while it is lifted. Living targets settle back on their
    // grid stone; defeated targets tear into particles at the end of their visible arc.
    const far=saluteOriginX<game.width/2?game.width-16:16;
    const arrival=salvo?signatureTiming().sweep*Math.min(1,Math.abs((imp.x-saluteOriginX)/(far-saluteOriginX||1))):undefined;
    thrown.set(id,{imp,x:imp.root.x,y:imp.root.y,dx:side*(salvo?18+imp.index%3*5:26),
      height:salvo?54+imp.index%3*12:32,spin:side*(salvo?65:51),age:0,time:last?.45:.35,killed,arrival});
  }
  function updateThrown(dt:number,real:number,beat:Rhythm) {
    for(const [id,b] of thrown) {
      b.age+=b.arrival===undefined?dt:real;
      const t=Math.min(1,b.age/b.time);
      const pose=b.arrival===undefined?undefined:salvoPose(b.age,b.arrival,game.reducedMotion);
      const lift=game.reducedMotion?0:pose?.lift??Math.sin(t*Math.PI);
      const {root}=b.imp;
      // 金线没扫到该列之前，不能先播压扁和掀角。
      b.imp.paper.pose(elapsed,dt,beat,b.age-(b.arrival??0));
      const turn=pose&&!b.killed?landingTurn(b.age,pose.turn):pose?.turn??(b.killed?t:lift);
      root.x=b.x+(game.reducedMotion?0:b.dx)*turn;
      root.y=b.y-b.height*lift-(game.reducedMotion?0:b.killed?22*turn:0);
      root.rotation=game.reducedMotion?0:b.spin*turn;
      root.alpha=b.killed?(pose?.alpha??(t>.78?1-(t-.78)/.22:1)):1;
      if(pose ? !pose.done : t<1) continue;
      if(b.killed) {
        w.act(b.imp.actor,'die'); effects.confetti(root.x,root.y,9); game.remove(root);
        const now=performance.now();
        if(now-lastFall>=90){sound(game,'fall',1,root.x);lastFall=now;}
      } else {
        root.x=b.imp.x;root.y=b.imp.gridY;root.rotation=0;root.alpha=1;
        b.imp.paper.land();
        w.act(b.imp.actor,'hit');
      }
      thrown.delete(id);
    }
  }
  function bounce(p:Projectile,obstacle:string,contact:Point=p) {
    const now=performance.now();
    // 压缩试演会在一次绘制内解出数发，避免把三十二个音符同时塞给扬声器。
    // 有实际飞行时间的每响仍逐击升调，满响始终收在最高音。
    const rendered=!w.autoplay || (state.wave===1 && state.ammoSpent===1) || !!state.shot?.ignitionId;
    if(rendered || now-lastOrdinaryBounce>=18 || p.bounces===rules.maxBounces) {
      sound(game,'bounce',2**((p.bounces-1)/rules.bouncePitchSteps),contact.x);lastOrdinaryBounce=now;
    }
    effects.contact(contact.x,contact.y,p.bounces,rules.maxBounces);
    liveContact=p.bounces;
    if(obstacle==='rotor') sound(game,'rotor');
    const prop=props.get(obstacle);
    if (prop && !game.reducedMotion && now-(lastProp.get(obstacle)??-Infinity)>80) {
      if(obstacle==='rotor')mechanism.strikeVane();
      lastProp.set(obstacle,now);w.juice.squash(prop,1.12,.86,.14);
    }
  }
  function update(seconds:number,real=0,pull=0) {
    elapsed += seconds;
    saluteLeft=Math.max(0,saluteLeft-real);
    const hash = [state.wave,state.hp,state.ammo,state.turn,w.language].join('/');
    if (hash!==loaded) {
      loaded=hash;
      wave.text=w.text('wave',{n:state.wave});
      hp.text=w.text('gateHp',{n:state.hp});
      [fire.x,hp.x]=w.language==='en'?[167,240]:[173,237];
      hp.color=state.hp<=2?0xffa184:ivory;
      ammo.text=countText(w,'shotsLeft',{n:state.ammo});
    }
    lights.update(real);alignTargets(); enemySigns();
    // 只动内层，根节点继续负责格位补间和 settledFormation。
    cradle.alpha=game.reducedMotion?1:.78+.17*Math.cos(elapsed*3.1);
    hearth.alpha=(.3+.7*Math.min(1,state.hp/fires))*(game.reducedMotion?1:.9+.1*Math.sin(elapsed*2.3));
    drawAim(); ribbons();
    // A new shot owns the counter immediately, even while the previous bloom fades.
    const fresh=state.shot && state.shot.id!==lastShot;
    const celebrating=saluteLeft>0 && (!state.shot || (!fresh && liveContact===rules.maxBounces));
    const beat=rhythm(drumShell(),state.enemies,celebrating);
    for(const [id,p] of imps) if(!thrown.has(id)) p.paper.pose(elapsed,seconds,beat);
    keeper.update(real,elapsed,state.aimAngle,pull,beat);
    mechanism.update(elapsed,!!preview?.entry,fresh?0:liveContact,!fresh&&ringing&&!!state.shot,celebrating,beat.count,real);
    effects.update(seconds,real);updateThrown(seconds,real,beat);
    if(seconds>0) paintImpacts(seconds);
  }
  return {update, travel, hit, bounce, settledFormation, weapon(mark:WeaponMark) {
    if(!['twin','whistle','bloom'].includes(mark.tube)) {
      const stamp=marks[markIndex++%marks.length];
      showWeaponMark(stamp.node,mark);
      stamp.node.visible=true;stamp.node.alpha=1;stamp.age=0;
    }
    if(mark.stage==='echo') sound(game,'pop',.62,mark.origin.x);
  }, dispose(){effects.dispose();}, bloom(x:number,y:number,radius:number) {
    effects.bloom(x,y,radius);
  }, corridor(p:Projectile) {
    ringing=true;liveContact=p.bounces;sound(game,'switch',1.5);
    effects.spark(p.x,p.y,6,rules.maxBounces);
  }, ignitionHold:lights.remaining,signatureHold:()=>Math.max(foregroundSalute?saluteLeft:0,lights.remaining()),
  salvo(face:Point,rowY:number) {
    saluteLeft=signatureTiming().saluteEnd; liveContact=rules.maxBounces;
    saluteOriginX=face.x;foregroundSalute=!w.autoplay||(state.runId===1 && state.wave===1 && state.ammoSpent===1);
    keeper.salute();
    effects.salute(face,rowY);
    sound(game,'salvo');
    if(!game.reducedMotion){game.hitStop(feel(w,'heavyHitStop'));game.shake(feel(w,'heavyHitShake'),feel(w,'hitShakeTime'));}
  }, beat:keeper.beat, launch() {
    lights.launch();
    keeper.launch();
    sound(game,'launch');
    effects.contact(rules.originX,rules.originY-16,4,rules.maxBounces);
  }};
}
