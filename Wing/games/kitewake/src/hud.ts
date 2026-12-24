import {raceShowcase} from './showcase.ts';
import { picture } from './art.ts';
import type { Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { clamp, sampleCourse, wrap } from './course.ts';
import { featuresFor, reedBarriersAhead } from './course-features.ts';
import { frontTarget,rearPursuer } from './items.ts';
import { lessonFor } from './lessons.ts';
import { session } from './session.ts';
import type { createControls } from './controls.ts';
import { cutoffWarning, type RaceState } from './state.ts';
import type { LakeLanding } from './race-features.ts';
import { corner, edged, onScreen, strokeOf } from './screen.ts';

export function createHud(game:Play3DGame, wing:WingContext<Play3DGame>) {
  const ink=0x162e37, cream=0xfff4db, gold=0xffc873, pale=0xd3e6e1;
  /** A layer whose readings change sides, as the item box does between a keyboard and a touch screen. */
  const roaming=()=>{const layer=game.sprite(undefined,game.ui);layer.touchEnabled=layer.touchChildren=false;return layer;};
  // Under everything else: the streaks of speed and the ground of the engine's own key hint.
  const under=roaming();
  // The race fills the screen: each reading keeps to its own edge or corner of it, laid out as on the 960 × 540 design.
  const topLeft=corner(game,wing,{x:'left',y:'top'}),topRight=corner(game,wing,{x:'right',y:'top'}),top=corner(game,wing,{y:'top'});
  const low={left:corner(game,wing,{x:'left',y:'bottom'}),right:corner(game,wing,{x:'right',y:'bottom'})};
  type Layer=typeof top;
  // What the ink and a knock leave at the very edge of the glass, beside a notch too.
  const rims=[roaming(),roaming()];
  onScreen(wing,()=>{rims[0]!.x=game.screen.x;rims[1]!.x=game.screen.x+game.screen.width-960;});
  const follow=(layer:Layer,home:Layer)=>{layer.x=home.x;layer.y=home.y;};
  // Fixed silk backplates share the menu's hem. Build them once, independently of the changing readouts.
  function panel(layer:Layer,x:number,y:number,width:number,height:number){
    const l=-width/2, t=-height/2, r=-l, b=-t;
    const cut=Math.min(height*.16,9);
    const p=game.sprite(g=>{
      g.lineStyle(1,0xffe093,.76).beginLinearGradientFill(l,t,r,b,[
        {offset:0,color:0x0b2c38},{offset:.9,color:0x164344},{offset:1,color:0x123638}
      ]).moveTo(l,t).lineTo(r,t).lineTo(r,b-cut).lineTo(r-cut,b).lineTo(l,b).lineTo(l,t).endFill();
      g.lineStyle(1.5,gold,.87).moveTo(r-cut*2.5,b-4).lineTo(r-cut-2,b-4)
        .lineTo(r-4,b-cut-2).lineTo(r-4,b-cut*2.5);
      if(height>50){
        g.lineStyle().beginFill(0xd85532).moveTo(l+2,t+2).lineTo(l+15,t+2)
          .lineTo(l+2,t+15).lineTo(l+2,t+2).endFill();
      }
    },layer);
    p.x=x;p.y=y;p.alpha=.9;p.touchEnabled=false;
    return p;
  }
  /**
   * A reading with a dark edge of its own. The previous words stay up until the next ones are drawn, so that a number
   * that changes at speed never blinks.
   */
  function label(layer:Layer,words:string,x:number,y:number,size:number,color=cream,bold=false,
                 align:'left'|'right'|'center'='left') {
    return edged(game,words,x,y,size,{color,bold,align,layer});
  }
  /**
   * Whether a text's plate is up. A text is drawn a frame or more after its words change, so a plate raised with new
   * words would stand empty until then: a plate goes up once its words are drawn. The engine draws the words of a text
   * hidden on the stage too, so the words of a plate still down are ready on the frame it comes up. While it is up, changed words keep
   * it up, the last words drawn standing until the new ones are; empty words take it down at once.
   */
  function plateFor(text:ReturnType<typeof label>){
    let drawn='',asked='',up=false;
    return (wanted:boolean)=>{
      if(text.text!==asked){
        const words=asked=text.text;
        if(!words)drawn='';
        else text.ready.then(()=>{if(text.text===words)drawn=words;}).catch(()=>{});
      }
      up=wanted && !!text.text && (up || drawn===text.text);
      return up;
    };
  }
  panel(topLeft,129,54,228,78);
  game.rect(19,54,5,78,gold,topLeft);
  const place=label(topLeft,'—',34,21,43,gold,true);
  label(topLeft,'/ '+session.race.cars.length,80,41,20,pale);
  const lap=label(topLeft,'',134,24,22,cream,true);
  label(topLeft,wing.text('racePosition'),30,65,18,pale);
  const checkpoint=label(topLeft,'',133,59,18,pale);
  panel(topRight,788,44,162,58);
  const cameraControl=label(topRight,'',722,18,19,cream);
  const clock=label(topRight,'0:00.0',722,40,25,cream,true);
  panel(low.left,112,468,196,70);
  const speed=label(low.left,'0',31,437,41,cream,true);
  label(low.left,wing.text('kmh'),108,457,18,gold,true);
  const gauge=game.rect(31,493,150,3,gold,low.left);
  const tiers=[...session.data.driftTiers].sort((a,b)=>a.tier-b.tier);
  const fireGauge=tiers.map((tier,i)=>{
    const x=18+i*64,color=parseInt(tier.color.slice(1),16);
    const base=game.rect(x+29,418,60,10,ink,low.left);
    const glow=game.rect(x+29,418,56,6,color,low.left);
    return {base,glow,x:x+1,tier,previous:i?tiers[i-1].thresholdS:0};
  });
  const bannerWidth=wing.language==='en'?222:151;
  const finishPlate=panel(top,480,105,bannerWidth,61);
  const finishEdge=game.rect(480,135,bannerWidth,3,gold,top);
  finishPlate.visible=finishEdge.visible=false;
  // The signal and its paper border are drawn once. They share no timing with the physics.
  const signal=game.sprite(p=>{
    p.beginFill(ink,.94).moveTo(-79,0).lineTo(-53,-35).lineTo(53,-35).lineTo(79,0)
      .lineTo(53,35).lineTo(-53,35).lineTo(-79,0).endFill();
    for (const side of [-1,1]) {
      p.lineStyle(2,gold).moveTo(35*side,-30).lineTo(50*side,-30).lineTo(72*side,0)
        .lineTo(50*side,30).lineTo(35*side,30);
      p.lineStyle().beginFill(gold).moveTo(57*side,-6).lineTo(62*side,0)
        .lineTo(57*side,6).lineTo(52*side,0).lineTo(57*side,-6).endFill();
    }
  },top);
  signal.x=480; signal.y=115; signal.visible=false; signal.touchEnabled=false;
  const count=label(top,'',480,87,48,gold,true,'center'),countPlate=plateFor(count);
  const trackPlate=panel(top,480,34,402,38);
  const track=label(top,'',480,21,18,cream,true,'center');
  type Sprite=ReturnType<Play3DGame['sprite']>;
  const artNodes=new Map<string,Sprite>();
  let active=true;
  // The race scene awaits these before it starts. One that arrives for a HUD already disposed is not kept, and Wing
  // places one whose screen has ended on no layer.
  const loads:Promise<void>[]=[];
  function load(url:string,x:number,y:number,size:number,layer:Layer,keep:(s:Sprite)=>void){
    loads.push(game.image(url,{x,y,width:size,height:size,layer}).then(s=>{
      if(!active)return;
      s.visible=false;keep(s);
    }).catch(()=>{}));
  }
  function icon(id:string,x:number,y:number,size:number,layer:Layer){
    load(picture(wing,id),x,y,size,layer,s=>artNodes.set(id,s));
  }
  // The item box and what is told of the item stand with the pedals on a touch screen, by the speed at a keyboard.
  const itemLayer=roaming();
  const map=game.sprite(()=>{},topLeft),mapInk=map.graphics;
  const course=session.course,xs=course.points.map(p=>p.x),zs=course.points.map(p=>p.z);
  const minX=Math.min(...xs),maxX=Math.max(...xs),minZ=Math.min(...zs),maxZ=Math.max(...zs);
  const scale=Math.min(127/Math.max(1,maxX-minX),71/Math.max(1,maxZ-minZ));
  const mapX=(v:number)=>88+(v-(minX+maxX)/2)*scale;
  const mapY=(v:number)=>147-(v-(minZ+maxZ)/2)*scale;
  mapInk.beginFill(ink,.80).drawRoundRect(16,102,144,90,8).endFill();
  mapInk.lineStyle(2,0x9db2a9);
  course.points.forEach((p,i)=>{if(i===0)mapInk.moveTo(mapX(p.x),mapY(p.z));else mapInk.lineTo(mapX(p.x),mapY(p.z));});
  mapInk.lineTo(mapX(course.points[0].x),mapY(course.points[0].z));
  const dots=game.sprite(()=>{},topLeft);
  icon('marker-kart',0,0,14,topLeft);
  function pedal(x:number,key:string) {
    const box=panel(low.right,x,463,108,76), caption=label(low.right,wing.text(key),x,470,19,cream,true,'center');
    return (visible:boolean)=>{box.visible=caption.visible=visible;};
  }
  const brake=pedal(895,'brake'), gas=pedal(540,'throttle'), drift=pedal(773,'drift');
  const leftPad=panel(low.left,67,386,104,38),rightPad=panel(low.right,893,386,104,38);
  const left=label(low.left,wing.text('turnLeft'),67,374,20,gold,true,'center');
  const right=label(low.right,wing.text('turnRight'),893,374,20,gold,true,'center');
  for(const [key,x] of [['gas',540],['drift',773],['brake',895]] as const)icon('control-'+key,x,446,34,low.right);
  icon('control-pause',917,34,33,topRight);
  // Repeat the live charge under the drifting thumb. The brighter end of each
  // segment reaches the seam at exactly the same instant as the speedometer.
  const thumbFire=tiers.map((tier,i)=>{
    const fill=game.rect(741+32*i,429,29,5,parseInt(tier.color.slice(1),16),low.right);
    fill.visible=false;
    return fill;
  });
  const turnMarks=[-1,1].map(side=>({side,bar:game.rect(side<0?67:893,401,88,4,gold,side<0?low.left:low.right)}));
  const modePanel=panel(low.left,112,518,196,28);
  const mode=label(low.left,'',108,505,18,pale,true,'center');
  const toolBox=panel(itemLayer,655,463,108,76), tool=label(itemLayer,'',655,451,18,cream,true,'center');
  icon('control-empty',655,450,38,itemLayer);
  /**
   * The size at which a name fits the item key: 108 units wide on a touch screen, between the gas and drift keys, and
   * about 156 at a keyboard. As the engine draws them, a Chinese character is about one size wide and a Latin letter
   * about half of one ("Wayfinding Kite" is 126 units at 17).
   */
  function fitted(words:string,size:number,room:number){
    let units=0;
    for(const ch of words)units+=/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)?1:.5;
    return Math.max(12,Math.min(size,Math.floor(room/Math.max(1,units))));
  }
  // English lines run longer than Chinese ones: their plates are wider.
  const english=wing.language==='en';
  const waterAlert=panel(top,480,56,english?356:310,38);
  const waterWarning=label(top,wing.text('shortGlide'),480,43,21,0xffa36f,true,'center');
  waterAlert.visible=waterWarning.visible=false;
  const effectLayer=roaming();
  const effectPlate=panel(effectLayer,480,98,english?300:252,36);
  effectPlate.alpha=.82;effectPlate.visible=false;
  const effect=label(effectLayer,'',480,82,25,gold,true,'center'),effectPlateUp=plateFor(effect);
  function hazardRow(){
    const layer=roaming();
    const bg=panel(layer,0,0,285,31),edge=game.rect(0,0,5,31,0xff875c,layer);
    const caption=label(layer,'',0,0,18,cream,true);
    const rail=game.rect(0,0,282,2,0xff875c,layer);
    return {layer,bg,edge,caption,rail};
  }
  icon('signal-threat',0,0,22,game.ui);
  const markers:ReturnType<typeof hazardRow>[]=[];
  const rearPlate=panel(itemLayer,0,0,196,32),rearLabel=label(itemLayer,'',0,0,18,gold,true,'center');
  const targetPlate=panel(itemLayer,0,0,228,49),targetRange=label(itemLayer,'',0,0,16,pale,false,'center'),targetStatus=label(itemLayer,'',0,0,19,gold,true,'center');
  const inkEdges=[0,1,2,3].flatMap(i=>[-1,1].map(side=>{
    const w=[22,12,28,15][i],mark=game.rect(side<0?0:960,186+i*69,w,80,0x25263c,side<0?rims[0]:rims[1]);
    mark.rotation=side*(i%2?7:-5);mark.visible=false;return mark;
  }));
  const forkPanel=panel(top,480,44,wing.language==='en'?352:314,38),fork=label(top,'',480,31,21,cream,true,'center');
  const forkPlate=plateFor(fork);
  forkPanel.visible=fork.visible=false;
  const noticePanel=panel(top,480,46,178,40),notice=label(top,wing.text('lastLap'),480,32,24,gold,true,'center');
  noticePanel.alpha=.78;noticePanel.visible=notice.visible=false;
  let noticeLeft=0,landingLeft=0,seenLandings=session.race.cars[0].feature.landingCount;
  const lessonKeys={
    throttle:['teachGas','w','r2','pedalLaunchHint'],steer:['steerLeft','left','left','teachTurn'],
    drift:['teachDrift','space','r1','drift'],brake:['teachBrake','s','l2','brake'],item:['useTool','e','x','teachItem']
  } as const;
  const practiced=new Set(wing.save.get<string[]>('practiced-tools',[]));
  function learnedCast(id:string){
    if(!practiced.has(id)){practiced.add(id);wing.save.set('practiced-tools',[...practiced]);}
  }
  let lastLesson='',bar:ReturnType<typeof game.hints>;
  const hintGround=game.sprite(undefined,under);
  onScreen(wing,()=>{
    const {x,y,width,height}=game.safe,scale=game.uiScale;
    hintGround.x=x+width/2;hintGround.y=y+height-26*scale;hintGround.scaleX=hintGround.scaleY=scale;
  });
  /** The ground of the engine's key hint, whose words have no edge of their own: as wide as the hint shown now. */
  function groundHint(cap:string,action:string){
    const across=(words:string,size:number)=>[...words].reduce((sum,ch)=>sum+size*(/[\u2e80-\u9fff\uff00-\uffef]/.test(ch)?1:.56),0);
    const width=across(cap,16)+across(action,18)+54;
    hintGround.graphics.clear().beginFill(ink,.8).drawRoundRect(-width/2,-16,width,32,12).endFill();
  }
  const icons=new Map<string,Sprite>();
  for(const row of session.data.items) {
    const asset=picture(wing,'item-'+row.art);
    if(asset) load(asset,655,455,46,itemLayer,s=>icons.set(row.id,s));
  }
  const rays=Array.from({length:14},(_,i)=>{
    const side=i%2===0?-1:1,y=107+Math.floor(i/2)*47;
    const line=game.rect(side<0?50:910,y,90+(i%3)*17,2,i%3===0?0x6dded1:0xffdb93,under);
    line.rotation=side*Math.atan2(y-269,430)*180/Math.PI;line.visible=false;return line;
  });
  // A short, directional lacquer chip stays outside the driving line and the pedals.
  const chips=[-1,1].map(side=>{
    const mark=game.sprite(p=>{
      p.beginFill(0x672d26).moveTo(0,-62).lineTo(36,0).lineTo(0,62).endFill();
      p.beginFill(0xff773f).moveTo(0,-54).lineTo(30,0).lineTo(0,54).endFill();
      p.beginFill(0xffebae).moveTo(0,-27).lineTo(19,0).lineTo(0,27).endFill();
      p.beginFill(gold).moveTo(34,-23).lineTo(50,0).lineTo(34,23).lineTo(42,0).endFill();
    },side<0?rims[0]:rims[1]);
    mark.x=side<0?0:960;mark.y=269;mark.scaleX=-side;
    mark.touchEnabled=false;mark.visible=false;
    return {side,mark};
  });
  let impactSide=0,impactLeft=0;
  function impact(side:number,wall:boolean){
    impactSide=side;impactLeft=wall?.36:.22;
  }
  let shownGate=-1, shownPosition=-1, shownCount='';
  function accent(target:ReturnType<typeof label>, strength:number) {
    if(game.reducedMotion) return;
    target.scaleX=target.scaleY=strength;
    game.tween(target).to({scaleX:1,scaleY:1},0.18,'quadOut');
  }
  function draw(race:RaceState,controls:ReturnType<typeof createControls>,realDt=0,showingFinish=true,landing?:LakeLanding) {
    const car=race.cars[0];
    if(shownGate>=0 && car.gatesPassed!==shownGate) accent(checkpoint,1.12);
    if(shownPosition>=0 && car.position!==shownPosition) accent(place,1.18);
    shownGate=car.gatesPassed; shownPosition=car.position;
    place.text=String(car.position);
    lap.text=wing.text('lapPlace',{n:Math.min(race.lapGoal,car.completedLaps+1),total:race.lapGoal});
    checkpoint.text=car.finishMs===null ? wing.text('nextGate',{n:car.nextGate+1,total:race.routeLayout.gates.length}) : wing.text('finish');
    const seconds=car.finishMs == null ? race.elapsedS : car.finishMs/1000;
    clock.text=Math.floor(seconds/60)+':'+(seconds%60).toFixed(1).padStart(4,'0');
    speed.text=String(Math.round(Math.abs(car.speedMps)*3.6));
    const fill=Math.max(0.015,Math.min(1,car.speedMps/car.top));
    gauge.scaleX=fill; gauge.x=31+75*fill;
    const ready = race.countdownS > 0;
    count.y=(car.finishMs!==null?80:ready?87:94)-strokeOf(48);
    count.size=car.finishMs!==null||ready?48:34;
    count.color=ready||car.finishMs!==null?gold:0x82f6ce;
    count.text=race.countdownS>0 ? String(Math.ceil(race.countdownS/0.5)) :
      car.finishMs !== null ? (showingFinish?wing.text('finish'):'') : race.elapsedS<0.65 ? wing.text('countdownGo') : '';
    const signalReady = countPlate(!!count.text);
    signal.visible = signalReady && car.finishMs === null;
    finishPlate.visible=finishEdge.visible=signalReady && car.finishMs!==null && showingFinish;
    if(count.text && count.text!==shownCount) accent(count,1.2);
    shownCount=count.text;
    track.visible=race.elapsedS<3;
    const driving=car.finishMs===null,touch=controls.touch&&driving;
    const {automatic,learned}=controls, seat=race.items?.seats[0], f=car.feature;
    const remaining=cutoffWarning(race,session.data.raceRules[0].cutoffWarningS);
    cameraControl.text=remaining!==null?wing.text('race.remaining',{s:remaining}):
      wing.text(controls.touch?'lookTouch':controls.pad?'lookPad':'lookKeys');
    cameraControl.color=remaining!==null?gold:cream;
    if(f.landingCount>seenLandings)landingLeft=1.15;
    seenLandings=f.landingCount;
    landingLeft=Math.max(0,landingLeft-realDt);
    const row=session.data.items.find(r=>r.id===seat?.heldItemId);
    const heldIcon=row && icons.get(row.id);
    const toolX=touch?655:296;toolBox.x=tool.x=toolX;
    follow(itemLayer,touch?low.right:low.left);
    toolBox.scaleX=touch?1:1.45;
    if(heldIcon)heldIcon.x=toolX;
    icons.forEach((ico,id)=>ico.visible=driving&&id===row?.id);
    tool.visible=toolBox.visible=driving;tool.text=row?row[wing.language]:wing.text('emptyBox')+(touch?'':controls.pad?' [X]':' [E]');
    const hasIcon=heldIcon||(!row&&artNodes.has('control-empty'));
    tool.y=(hasIcon?476:451)-strokeOf(18);tool.size=fitted(tool.text,hasIcon?17:20,touch?104:150);
    for(const key of ['gas','brake','drift','empty','pause']){
      const image=artNodes.get('control-'+key);
      if(!image)continue;
      image.visible=key==='empty'?driving&&!row:key==='gas'?touch&&!automatic:touch;
      if(key==='empty')image.x=toolX;
    }
    gas(touch&&!automatic);brake(touch);drift(touch);modePanel.visible=mode.visible=left.visible=right.visible=leftPad.visible=rightPad.visible=touch;
    mode.text=wing.text(automatic?'autoGas':'manualGas');
    for(const {side,bar} of turnMarks){
      bar.visible=touch&&car.steer*side>.03;
      bar.scaleX=Math.min(1,Math.abs(car.steer)*1.65);
    }
    for(const {side,mark} of chips){
      mark.visible=driving&&impactLeft>0&&(!impactSide||impactSide===side);
      mark.alpha=game.reducedMotion?.82:Math.min(1,impactLeft*7);
    }
    impactLeft=Math.max(0,impactLeft-realDt);
    const best=car.finishMs===null && f && f.driftBoostS>0 ? f.lastTier : 0;
    for(const [i,{base,glow,x,tier,previous}] of fireGauge.entries()){
      base.visible=car.finishMs===null && (f.chargeS>0 || best>0);
      const amount=f.chargeS>0?clamp((f.chargeS-previous)/Math.max(.001,tier.thresholdS-previous),0,1):
        tier.tier<=best?1:0;
      glow.visible=base.visible&&amount>0;
      glow.scaleX=amount;glow.x=x+28*amount;
      const thumb=thumbFire[i];
      thumb.visible=touch&&glow.visible;
      thumb.scaleX=amount;thumb.x=741+32*i-14.5*(1-amount);
    }
    const layout=featuresFor(session.course);
    const toFork=layout.branchStart-wrap(car.stationM,session.course.lengthM);
    // The fork's words are kept up to date while hidden, so that they are drawn when the fork comes into view.
    const n=reedBarriersAhead(session.course,race.brokenObstacles);
    const route=session.course.track.shortcutName?.[wing.language];
    const caption=route?wing.text(n?'cup.forkRisk':'cup.forkClear',{route,n}):wing.text(n?'reedRisk':'reedClear',{n});
    fork.text=layout.branchSide<0?'◀  '+caption:caption+'  ▶';
    const forkAhead=car.finishMs===null && noticeLeft<=0 && toFork>0 &&
      toFork<=clamp(car.speedMps*1.8,20,48) && !f.branch;
    fork.visible=forkPanel.visible=forkPlate(forkAhead);
    if(forkAhead)track.visible=false;
    const show=raceShowcase(race,game.reducedMotion);
    const {width}=game.screen,wide=width/960;
    rays.forEach((line,i)=>{
      line.visible=show.speedLines;
      if(!line.visible)return;
      const side=i%2===0?-1:1,phase=(race.elapsedS*1.9+i*.37)%1;
      const reach=.83+.29*phase,dy=107+Math.floor(i/2)*47-269;
      line.x=480+side*430*reach*wide;line.y=269+dy*reach;
      line.scaleX=.48+.75*phase;line.alpha=.82*Math.sin(Math.PI*phase);
    });
    const warnings=driving?(seat?.warnings??[]):[];
    map.visible=dots.visible=driving && !warnings.some(w=>w.side<=0) && !f.gliding;
    const kart=artNodes.get('marker-kart'),pen=dots.graphics.clear();
    if(kart){kart.visible=map.visible;kart.x=mapX(car.x);kart.y=mapY(car.z);kart.rotation=car.yaw*180/Math.PI;}
    if(map.visible)pen.lineStyle(1.3,gold).drawCircle(mapX(car.x),mapY(car.z),7).lineStyle(0,0);
    if(map.visible)for(const c of race.cars){
      if(c===car&&kart)continue;
      pen.beginFill(c===car?gold:0xd58c57).drawCircle(mapX(c.x),mapY(c.z),c===car?4:2.25).endFill();
    }
    const threatIcon=artNodes.get('signal-threat');
    if(threatIcon){
      const first=warnings[0];threatIcon.visible=!!first;
      if(first){threatIcon.x=first.side>0?944+topRight.x:16+topLeft.x;threatIcon.y=119+top.y;threatIcon.scaleX=first.side>0?1:-1;}
    }
    const levels=[0,0];
    for(const [i,threat] of warnings.entries()){
      const marker=markers[i]??(markers[i]=hazardRow());
      const column=threat.side===0?Number(levels[1]<levels[0]):Number(threat.side>0);
      const x=column?800:160, y=119+levels[column]++*34;
      const location=threat.front?['frontLeft','frontCenter','frontRight']:['backLeft','backCenter','backRight'];
      const name=session.data.items.find(it=>it.id===threat.id)?.[wing.language]??wing.text('incoming');
      follow(marker.layer,column?topRight:topLeft);
      marker.bg.x=x;marker.edge.x=x-140;marker.caption.x=x-131-strokeOf(18);
      marker.bg.y=marker.edge.y=y;marker.caption.y=y-12-strokeOf(18);
      marker.caption.text=wing.text('dangerAt',{where:wing.text(location[threat.side+1]),name});
      const fraction=clamp(threat.remaining/session.data.raceRules[0].itemWarningS,.06,1);
      marker.rail.x=x-141+141*fraction;marker.rail.y=y+14;marker.rail.scaleX=fraction;
      marker.rail.visible=marker.bg.visible=marker.edge.visible=marker.caption.visible=true;
    }
    for(let i=warnings.length;i<markers.length;i++){
      const m=markers[i];m.rail.visible=m.bg.visible=m.edge.visible=m.caption.visible=false;
    }
    const rear=driving&&(row?.effect==='ink'||row?.effect==='tripwire')?rearPursuer(race,car,session.course,session.data):undefined;
    rearLabel.visible=rearPlate.visible=!!rear;
    if(rear){
      rearPlate.x=rearLabel.x=toolX;rearPlate.y=402;rearLabel.y=390-strokeOf(18);
      rearLabel.text=wing.text('trapRange',{where:wing.text(['backLeft','backCenter','backRight'][rear.side+1]),n:Math.round(rear.distance)});
    }
    const seeking=driving&&row?.effect==='homing';
    const target=seeking?frontTarget(race,0,session.course,row):-1;
    targetPlate.visible=targetRange.visible=targetStatus.visible=seeking;
    if(seeking){
      targetPlate.x=targetRange.x=targetStatus.x=toolX;
      targetPlate.y=384;targetRange.y=362-strokeOf(16);targetStatus.y=381-strokeOf(19);
      targetRange.text=wing.text('seekerRange',{n:row.range});
      const rival=target>=0?session.data.drivers.find(d=>d.id===race.cars[target].driverId):undefined;
      targetStatus.text=rival?wing.text('seekerLock',{name:rival[wing.language]}):wing.text('seekerWait');
    }
    for(const edge of inkEdges){
      edge.visible=driving&&seat?.inkS>0;edge.alpha=Math.min(.86,(seat?.inkS??0)*4);
    }
    waterAlert.visible=driving&&f.gliding&&landing?.kind==='water';
    waterWarning.visible=waterAlert.visible;
    effect.text=!driving?'':seat && seat.spinS>0?wing.text('spinHit'):
      f.gliding||landingLeft>0?wing.text(f.gliding?'flightMetres':f.tailwindLanding?'bankTailwind':'landedMetres',{n:Math.floor(f.glideDistanceM)}):best?wing.text('surge',{n:best}):
      seat?.shieldS>0?wing.text('guardReady'):seat?.decoyS>0?wing.text('decoyReady'):seat?.boostS>0?wing.text('reedBoost'):
      f?.driftTier?wing.text('charge',{n:f.driftTier}):f?.stripBoostS>0?wing.text('tailwind'):'';
    const flightReadout=f.gliding||landingLeft>0;
    follow(effectLayer,flightReadout?low.left:top);
    effectPlate.x=effect.x=flightReadout?(english?163:145):480;
    // In flight the readout sits over the speed panel, clear of the left turn key of a touch screen and of the line at
    // the middle of the screen where Wing tells of an item.
    const itemReadout=seeking || !!rear;
    effectPlate.y=flightReadout?(itemReadout&&!touch?327:345):98;
    effect.scaleX=Math.min(1,(english?282:237)/Math.max(1,effect.width));
    effect.y=effectPlate.y-16-strokeOf(25);
    effect.visible=effectPlate.visible=effectPlateUp(true);
    const cup=session.run&&session.data.cups.find(c=>c.id===session.run?.cupId);
    const round=cup?wing.text('cup.route',{n:cup.tracks.indexOf(race.trackId)+1,total:cup.tracks.length}):'';
    const limit=race.countdownS>0?wing.text('race.limit',{s:race.limitS}):'';
    track.text=[session.course.track[wing.language],round,limit].filter(Boolean).join(' · ');
    trackPlate.visible=track.visible && !!track.text;
    track.scaleX = Math.min(1, 376 / Math.max(1, track.width));
    noticePanel.visible=notice.visible=noticeLeft>0;
    noticeLeft=Math.max(0,noticeLeft-realDt);
    const ahead=sampleCourse(session.course,car.stationM+Math.max(7,car.speedMps*.65));
    const bend=Math.abs(ahead.curvature);
    const lesson=lessonFor({...learned,item:practiced.has(row?.id)},{finished:car.finishMs!==null,held:!!row,speed:car.speedMps,bend,
      drifting:f.driftHeld,grounded:!f.gliding,minDrift:session.data.raceRules[0].driftMinSpeed});
    let spec:readonly string[]=lesson&&lessonKeys[lesson];
    if(lesson==='item'&&row)spec=seeking&&target<0?undefined:[row.action,'e','x','tool'];
    if(f.gliding)spec=['aimLanding','A/D','LS','teachTurn'];
    if(warnings.length){
      const counter=row?.effect==='shield'||row?.effect==='decoy'&&warnings.some(w=>session.data.items.find(r=>r.id===w.id)?.effect==='homing');
      if(counter)spec=[row.action,'e','x','tool'];
      else{
        const direction=warnings[0].side;
        const mixed=warnings.some(w=>w.side!==direction);
        const action=mixed?'dangerMixed':direction===0?'dodgeEither':direction<0?'dodgeRight':'dodgeLeft';
        spec=[action,mixed||!direction?'a/d':direction<0?'d':'a','LS','steerLeft'];
      }
    }
    const signature=[spec?.[0],touch,controls.pad,automatic].join('/');
    if(signature!==lastLesson){
      lastLesson=signature;
      const gesture=spec?wing.text(lesson==='throttle'&&automatic&&!warnings.length?'autoGas':spec[3]):'';
      const list=spec?[{action:wing.text(spec[0]),key:touch?gesture:spec[1],pad:spec[2],touch:gesture}]:[];
      if(bar)bar.set(list);else bar=game.hints(list);
      const [hint]=list;
      hintGround.visible=!!hint;
      if(hint)groundHint(touch?gesture:controls.pad?hint.pad:hint.key,hint.action);
    }
  }
  /** Wing's pause button takes the bamboo mark of the race for its face, whatever the race is driven with. */
  function dressPause(button:ReturnType<Play3DGame['button']>|undefined){
    const mark=artNodes.get('control-pause');
    if(!button||!mark)return;
    artNodes.delete('control-pause');
    mark.x=mark.y=0;mark.visible=true;mark.touchEnabled=false;
    button.label.visible=false;button.addChild(mark);
  }
  return {draw,impact,learnedCast,dressPause,ready:Promise.all(loads).then(()=>{}),lastLap(){noticeLeft=.8;},dispose(){active=false;bar?.dispose();}};
}
