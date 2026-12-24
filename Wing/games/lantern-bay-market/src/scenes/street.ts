import { showingGreeting } from './voices.ts';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { GameState } from '../state.ts';
import type { MarketData } from '../data.ts';
import { canDeliver, stallFacade, stallRate } from '../rules.ts';
import { keeperOffsetX, residentMotion } from '../resident-motion.ts';
import { plainPen } from './pen.ts';
import { above, fit, room } from './room.ts';
import { shaders, wear } from './shader-shelf.ts';
import { art, box, broad, buttonArea, fitPicture, label, star } from './widgets.ts';

const streetLayers=new WeakMap<PlayGame,{fronts:Sprite;scene:Sprite;decor:Map<string,Sprite>;lookUp:()=>void;fresh:(stall:string)=>void}>();

/** Scene-local response only. Street paths, admission and ticket clocks never change. */
export function signalStall(game:PlayGame,stall:string) {
  const street=streetLayers.get(game);
  if(street && !street.scene.isDisposed && street.scene.parent)street.fresh(stall);
}

export function watchFireworks(game:PlayGame) {
  const street=streetLayers.get(game);
  if(street && !street.scene.isDisposed)street.lookUp();
}

function dimensions({width,height}:{width:number;height:number},foot:number) {
  return {width,height,y:foot+3-height/2};
}

/** Triggered by one paid upgrade. A restored counter draws its saved front without replaying this. */
export function revealRenovation(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,stallId:string,fromGrade:number) {
  const layers=streetLayers.get(game), position=data.street.stalls.find(s=>s.id===stallId),owned=state.stalls[stallId];
  if(!layers||layers.scene.isDisposed||!position||!owned||owned.grade<=fromGrade)return;
  const {width,height,y}=dimensions(position,50+position.y);
  const previous=art(wing,layers.fronts,stallFacade(data,stallId,fromGrade),position.x,y,width,height);
  game.tween(previous).wait(game.reducedMotion?.1:.38).to({alpha:0},game.reducedMotion?.15:.48,'quadOut')
    .call(()=>{if(!previous.isDisposed)game.remove(previous);});
  const plaque=game.sprite(undefined,layers.scene);
  plaque.x=position.x;plaque.y=154;
  box(game,plaque,0,0,124,25,10,0x345c4c,0xefc183);
  label(game,plaque,wing.text('renChanged',{grade:owned.grade,rate:stallRate(state,data,stallId)}),0,0,12,0xffedbd,{bold:true,align:'center'});
  if(!game.reducedMotion)game.burst(position.x,y-23,{color:0xf3c573,count:10,size:2,speed:28,life:.48});
  game.tween(plaque).to({y:149},.24,'quadOut').wait(2.8).to({alpha:0},.32,'quadOut')
    .call(()=>{if(!plaque.isDisposed)game.remove(plaque);});
}

/** A stall opens: the blue-and-white drawing of it takes its colors. Without the shader it fades in. */
function unveil(game:PlayGame,picture:Sprite) {
  const glaze=shaders()?.opening;
  if(!glaze){
    picture.alpha=.3;game.tween(picture).to({alpha:1},.5,'quadOut');
    return;
  }
  const kiln={get fired(){return glaze.uniforms.fired as number;},set fired(value:number){glaze.uniforms.fired=value;}};
  kiln.fired=0;picture.filters=[glaze];
  game.tween(kiln).wait(.35).to({fired:1},1.25,'sineInOut').call(()=>{if(!picture.isDisposed)picture.filters=null;});
}

export function revealInstall(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,id:string) {
  const entry=data.decorations[id], anchor=streetLayers.get(game)?.decor.get(id);
  if(!entry||!anchor||anchor.isDisposed||!state.installedDecorIds.includes(id))return;
  const y=50+entry.y;
  anchor.alpha=.2;anchor.y=y-(game.reducedMotion?1:12);
  game.tween(anchor).to({alpha:1,y},.5,'quadOut');
  game.burst(entry.x,y+9,{color:0xf9d599,count:game.reducedMotion?3:10,life:.45,size:2,speed:26});
  wing.juice.popup(entry.x,y+25+room.drop,entry[wing.language],{size:13,rise:15,color:0xffde9a});
}

export function buildStreet(game: PlayGame, wing: WingContext, layer: Sprite, state: GameState, data: MarketData,
  tapStall: (id:string,index:number) => void, fireworksInSky:()=>boolean=()=>false) {
  const scene = game.sprite(undefined, layer);
  const stall = data.street.stalls.find(s=>s.id===data.keeper.preferredStall);
  const sx=stall.x, sy=50+stall.y;
  // The sky reaches the top of the window, behind the resource bar. A longer phone sees more of the bay, not a wider one.
  const shore=art(wing,scene,'bay-skyline',225,81,517,163.5);
  const nightAir=game.sprite(undefined,scene);
  fit(game,scene,()=>{
    const top=above(),height=174-top;
    scene.clipRect={x:0,y:top,width:450,height};
    shore.scaleX=shore.scaleY=(163.5-top)/163.5;
    shore.y=(163.5+top)/2;
    shore.x=225-14*(shore.scaleX-1);
    broad(nightAir.graphics.clear()).beginLinearGradientFill(0,top,0,144,[
      {offset:0,color:0x162340,alpha:.91},{offset:.65,color:0x162a45,alpha:.84},
      {offset:1,color:0x19394b,alpha:.68}
    ]).drawRect(0,top,450,height).endFill();
  });
  // Put the ferry in the gap under the bridge. A fixed boat in calm mode
  // leaves the same foreground silhouettes, including the roof's two ends.
  const small=plainPen(game);
  const ferry = game.sprite(undefined,scene);
  const hull = small.sprite(g=>{
    g.beginFill(0x172739).moveTo(-30,-7).curveTo(-13,-1,29,-7)
      .curveTo(22,2,12,1).lineTo(-21,1).lineTo(-30,-7).endFill();
    g.beginFill(0x7f3526).drawRect(-15,-16,25,11).endFill();
    for(let i=0;i<4;i++){
      g.beginFill(i%2?0xfdab46:0xffdd83).drawRect(-13+i*5.6,-15,4,8).endFill();
    }
    g.beginFill(0x172739).moveTo(-21,-15).curveTo(-8,-29,15,-17)
      .lineTo(15,-15).lineTo(-21,-15).endFill();
    g.lineStyle(1,0xe5a96b).moveTo(-20,-16).curveTo(-7,-27,14,-17);
    g.lineStyle(1.2,0xd98247).moveTo(-26,-6).curveTo(-3,-3,25,-6);
    g.lineStyle(1,0x2b2332).moveTo(18,-6).lineTo(18,-23).lineTo(24,-23);
    g.lineStyle().beginFill(0xd63721).drawEllipse(20,-22,7,9).endFill();
    g.beginFill(0xffea94).drawEllipse(22,-21,3,6).endFill();
  },ferry);
  const pole = small.sprite(g=>{
    g.lineStyle(1.3,0x41283a).moveTo(0,-4).lineTo(0,14);
    g.lineStyle(2.6,0xfac07e).moveTo(0,10).lineTo(0,14);
  },hull);
  pole.x=-19;pole.y=-10;
  const ripples = small.sprite(g=>{
    for(let i=0;i<6;i++)g.beginFill(0xffb757,.75-i*.1)
      .drawEllipse(-13+i%2*4,i*1.9,21-i*2,1.3).endFill();
    g.beginFill(0xffedb6,.6).drawEllipse(-39,1,23,1).drawEllipse(18,2,9,1).endFill();
  },ferry);
  ferry.touchEnabled=false;
  // A picture breathes a little: wider than the scene, whose edge cuts it.
  art(wing, scene, 'bay-quay',225,153.5,478,42.5);
  // Subtle glaze behind the painted street sign keeps the distant shore visible.
  const glaze=game.sprite(g => {
    broad(g).beginLinearGradientFill(450, 70, 244, 117, [
      {offset:0,color:0x04272c,alpha:.87},{offset:.65,color:0x102836,alpha:.53},{offset:1,color:0x242337,alpha:0}
    ]).drawRect(239,48,211,126).endFill();
    g.beginLinearGradientFill(0,145,0,174,[
      {offset:0,color:0x282635,alpha:0},{offset:1,color:0x241c28,alpha:.48}
    ]).drawRect(0,144,450,30).endFill();
  },scene);
  const reflections = Array.from({length:7}, (_,i) => {
    const s = small.sprite(g=>g.beginFill(i%2?0xe8aa71:0x9cd4ca).drawEllipse(-5,-.6,12-(i%3)*2,1.2).endFill(),scene);
    return {s, x:122+(i*19)%80, y:135+(i*13)%21};
  });
  const lights=data.street.stalls.map(({id,x,y})=>{
    const foot=50+y;
    const pool=game.sprite(g=>{
      broad(g).beginRadialGradientFill(x,foot-28,69,[
        {offset:0,color:0xffcf85,alpha:.69},{offset:.52,color:0xf3a24b,alpha:.30},
        {offset:1,color:0xe99247,alpha:0}
      ],51).drawRect(x-69,foot-79,138,102).endFill();
      g.beginRadialGradientFill(x,foot+19,66,[
        {offset:0,color:0xffdfa3,alpha:.55},{offset:1,color:0xe6ad69,alpha:0}
      ],14).drawRect(x-66,foot+5,132,28).endFill();
    },scene);
    return {id,pool};
  });
  const facades=game.sprite(undefined,scene);
  const signs=game.sprite(undefined,scene);
  const ornaments=game.sprite(undefined,scene),decor=new Map<string,Sprite>();
  const ground=game.sprite(undefined,scene);
  const footprints=Array.from({length:12},()=>{
    const mark=small.sprite(g=>g.beginFill(0xffcc84,.8).drawEllipse(-3,-1,6,2).endFill(),ground);
    mark.visible=false;return {mark,age:1};
  });
  let footIndex=0,lastSound=-1;
  // Warm steam rises separately from the moving customers and their hit areas.
  const steam=Array.from({length:5},(_,i)=>small.sprite(g=>{
    g.lineStyle(1.3,0xfff6d5).moveTo(0,0).curveTo(-4,-4,0,-9).curveTo(4,-14,0,-19);
  },scene));
  const patrons=game.sprite(undefined,scene);
  const keeperRoot=game.sprite(undefined,patrons);
  keeperRoot.x=sx+keeperOffsetX;keeperRoot.y=sy+10;
  const keeperPose=game.sprite(undefined,keeperRoot);
  const keeper=art(wing,keeperPose,data.keeper.slot,0,-26,46,59);
  // A blue-and-white service plate sits on the keeper's sleeve. The
  // plate travels to the hand-off point before the wrapped parcel moves.
  const tray = game.sprite(g=>{
    g.beginFill(0xa62b1b).moveTo(-17,2).lineTo(-8,-4).lineTo(-3,2).lineTo(-11,6).endFill();
    g.beginFill(0xffcc94).drawEllipse(-10,-1,9,6).endFill();
    g.beginFill(0x175260).drawEllipse(-12,-2,24,9).endFill();
    g.beginFill(0xffebbe).drawEllipse(-12,-3,24,6).endFill();
    // A lidded bamboo steamer signals readiness without implying a recipe.
    g.beginFill(0x71372a).drawRoundRect(-9,-9,18,10,4).endFill();
    g.beginFill(0xe6a457).drawRoundRect(-9,-9,18,7,3).endFill();
    g.beginFill(0xffdd85).drawEllipse(-10,-12,20,7).endFill();
    g.beginFill(0xb24b21).drawEllipse(-3,-13,6,4).endFill();
    g.lineStyle(1,0xa26129).moveTo(-9,-5).lineTo(9,-5).lineStyle();
  },keeperPose);
  tray.touchEnabled=false;
  let offered = 0, serving = 0;
  let nextTrayCheck = 0;
  let trayTicket: number | undefined;
  type GuestActor={root:Sprite;pose:Sprite;body:Sprite;parcel:Sprite;joy:Sprite;visit:number;phase:string;step:number;lastFoot:number};
  const people=new Map<string,GuestActor>();
  // Keep replacement clips. A single painted PNG already has its own pose
  // below, and Wing's default action pulse would make it jump in size.
  function playClip(slot:string,actor:Sprite,action:string) {
    if(/\.(bones|spine|sheet)\.json(?:[?#]|$)/i.test(wing.asset(slot)??''))wing.act(actor,action);
  }
  let aromaAge=2, aromaStall='';
  const radiance=game.sprite(g=>{
    broad(g).beginRadialGradientFill(0,0,54,[
      {offset:0,color:0xffec9f,alpha:.9},{offset:.42,color:0xffac3a,alpha:.4},{offset:1,color:0xff983e,alpha:0}
    ]).drawRect(-54,-54,108,108).endFill();
    for(const side of [-1,1]){
      star(g,side*22,-9,3,7,0xffefaa);
      star(g,side*31,3,2,4,0xffdd85);
    }
  },scene);
  radiance.visible=false;
  // Keep the lantern halo on the canvas awning, behind the people it lights.
  game.toFront(patrons);
  streetLayers.set(game,{fronts:facades,scene,decor,fresh:id=>{
    const anchor=data.street.stalls.find(row=>row.id===id);
    if(!anchor||!state.stalls[id]||game.reducedMotion||wing.settings.values.calm)return;
    aromaAge=0;aromaStall=id;
    radiance.x=anchor.x; radiance.y=50+anchor.y-52;
  },lookUp:()=>{
    wing.act(keeper,'cheer');
    for(const person of people.values()){
      if(person.root.visible && person.phase==='waiting')wing.act(person.body,'cheer');
    }
  }});
  let depthOrder='';
  const [lampX,lampY] = data.street.lamps[0];
  const lantern = art(wing,scene,'pier-lamp-lit',lampX,50+lampY,31,43);
  const lamps=[lantern];
  const sparks = Array.from({length:6},(_,i)=> {
    const s=small.sprite(g=>star(g,0,0,1.4,2.2,0xffdb90),scene);
    return {s,x:166+i*41%257,y:77+i*19%62};
  });
  const vapour = Array.from({length:4}, (_,i) => small.sprite(g=>{
    g.lineStyle(1.6,0xffecca,.8).moveTo(0,2).curveTo(-4,-3,0,-7).curveTo(3,-10,0,-14);
  },scene));
  const title=game.sprite(undefined,scene);
  const serif = wing.language==='zh'?'KaiTi':'Georgia';
  const letters=label(game,title,wing.text('counter.title'),0,0,30,0xffe8b4,{align:'center',fontFamily:serif,bold:true,
    stroke:3,strokeColor:0x33202a,shadow:{color:0x070d1c,alpha:.75,offsetX:0,offsetY:3,blur:5}});
  const subtitle=game.sprite(undefined,title);
  const place=label(game,subtitle,data.street[wing.language],0,25,16,0xf9d698,{align:'center',bold:true,stroke:2.5,strokeColor:0x1b2338});
  game.sprite(g=>{
    const reach=place.width/2+12;
    g.lineStyle(1.1,0xe3b677,.85);
    for(const side of [-1,1])g.moveTo(side*reach,25).lineTo(side*(reach+22),25);
  },subtitle);
  const locations=game.sprite(undefined,scene);
  const storefronts=new Map<string,{picture:Sprite;grade:number;sample?:Sprite;item:string|null}>();
  let clock = 0;
  let installedLamps=false;
  return (dt:number) => {
    if(scene.isDisposed||!scene.parent||game.scope.signal.aborted)return;
    clock += dt;
    const levelFraction=(state.marketLevel-1)/Math.max(1,data.levels.length-1);
    nightAir.alpha=.38-.25*levelFraction;
    const calm = game.reducedMotion || wing.settings.values.calm;
    aromaAge=calm?2:Math.min(2,aromaAge+dt);
    // The lamps along the far bank break on the water below them.
    wear(shore,calm?null:shaders()?.ripple??null,{shore:.64,sway:2,wave:6,shimmer:.8});
    const glow=aromaAge<1.2?Math.sin(Math.PI*Math.sqrt(aromaAge/1.2)):0;
    radiance.visible=glow>0;
    radiance.alpha=glow;
    radiance.scaleX=radiance.scaleY=.55+glow*.62;
    for(const {id,pool} of lights){
      const stocked=!!state.stalls[id]?.item;
      pool.visible=stocked || (glow>0 && id===aromaStall);
      pool.alpha=stocked?1:id===aromaStall?glow:0;
    }
    for(const [i,wisp] of steam.entries()){
      const q=(clock*.49+i*.2)%1;
      wisp.x=sx-13+i*7+Math.sin(q*5+i)*4;
      wisp.y=sy-32-q*26;
      wisp.alpha=calm?0:.53*Math.sin(q*Math.PI);
    }
    for(const print of footprints) {
      print.age+=dt;print.mark.visible=print.age<.55;
      if(print.mark.visible)print.mark.alpha=(1-print.age/.55)*(calm?.35:.8);
    }
    let keeperBow=0,lastHandoff=-1;
    const depth=[{key:'keeper',root:keeperRoot,y:keeperRoot.y}];
    const present=new Set<string>();
    for(const guest of state.guests) {
      const {id,x,y,visit,phase,direction}=guest;
      present.add(id);
      let person=people.get(id);
      if(!person) {
        const root=game.sprite(undefined,patrons);
        small.sprite(g=>g.beginFill(0x231f2b,.35).drawEllipse(-9,-2,18,4).endFill(),root);
        const pose=game.sprite(undefined,root);
        const body=art(wing,pose,data.residents[id].slot,0,-24,33,51);
        const parcel=game.sprite(undefined,root);
        art(wing,parcel,'ui-parcel',0,0,15,15);
        const joy=small.sprite(g=>{
          g.lineStyle(1.2,0x692934).beginFill(0xff8263).moveTo(0,4)
            .curveTo(-8,-1,-3,-4).curveTo(-1.5,-5,0,-2.5)
            .curveTo(1.5,-5,3,-4).curveTo(8,-1,0,4).endFill();
          star(g,-2,-2,1.3,1.6,0xffedbe);
        },root);
        wing.tag(body,{id:'guest-'+id,role:'customer',label:data.residents[id][wing.language]});
        person={root,pose,body,parcel,joy,visit:-1,phase:'',step:0,lastFoot:0};people.set(id,person);
      }
      const fresh=person.visit!==visit;
      const moved=fresh?0:Math.hypot(x-person.root.x,y+50-person.root.y);
      const walking=phase!=='waiting';
      if(fresh)person.step=person.lastFoot=0;
      if(fresh||phase!==person.phase) {
        if(!calm) {
          const received=phase==='leaving'&&!fresh;
          playClip(data.residents[id].slot,person.body,received?'cheer':walking?'walk':'idle');
          if(received&&guest.stall===stall.id)playClip(data.keeper.slot,keeper,'cheer');
        }
        person.phase=phase;person.visit=visit;
      }
      person.root.visible=true;person.root.x=x;person.root.y=50+y;
      person.step+=walking?Math.min(16,moved):0;
      const motion=residentMotion(guest,state.streetMs,clock,data.economy.walkSpeed,calm);
      person.pose.scaleX=motion.facing;
      const notice=guest.stall===aromaStall && phase!=='leaving' && aromaAge<.8
        ? Math.sin(Math.PI*aromaAge/.8)**2 : 0;
      person.pose.y=-motion.lift-notice*4;
      // Let the parcel catch the eye at the nod without scaling the painted body.
      const receiving=phase==='leaving'&&!calm?motion.joy:0;
      person.parcel.scaleX=person.parcel.scaleY=1+.17*receiving;
      person.pose.rotation=motion.angle+notice*motion.facing*5;
      person.parcel.visible=motion.parcelAlpha>0;
      person.parcel.alpha=motion.parcelAlpha;
      person.parcel.x=motion.parcelX;person.parcel.y=motion.parcelY;
      person.parcel.rotation=motion.parcelAngle;
      person.joy.visible=motion.joy>0 || notice>0;
      if(person.joy.visible) {
        person.joy.alpha=Math.max(motion.joy,notice);
        person.joy.scaleX=person.joy.scaleY=1+motion.joy*.95+notice*.55;
        person.joy.x=14;
        person.joy.y=notice?-45-notice*9:(guest.path[0]?.[1]??y)-y-42-motion.joyLift;
      }
      if(guest.stall===stall.id&&phase==='leaving'&&guest.startedAt>lastHandoff) {
        lastHandoff=guest.startedAt;
        keeperBow=motion.keeperBow;
      }
      if(walking&&person.step-person.lastFoot>=6&&x>2&&x<448) {
        person.lastFoot=person.step;
        const {mark}=footprints[footIndex];
        footprints[footIndex].age=0;mark.visible=true;mark.alpha=.8;
        mark.x=x-direction*3;mark.y=50+y+1;mark.rotation=direction*12;
        footIndex=(footIndex+1)%footprints.length;
        if(clock-lastSound>.45){game.sfx.play('step',{volume:.26});lastSound=clock;}
      }
      depth.push({key:id,root:person.root,y:50+y});
    }
    for(const [id,p] of people)if(!present.has(id))p.root.visible=false;
    depth.sort((a,b)=>a.y-b.y||a.key.localeCompare(b.key));
    const order=depth.map(a=>a.key).join('|');
    if(order!==depthOrder){for(const a of depth)game.toFront(a.root);depthOrder=order;}
    const ticket = state.ordersByStall[stall.id];
    // Only the decorative pose is sampled. Delivery still validates the live board on tap.
    if (ticket?.ticket !== trayTicket || (ticket && clock >= nextTrayCheck)) {
      trayTicket = ticket?.ticket;
      serving = ticket && canDeliver(state, data, ticket.ticket) ? 1 : 0;
      nextTrayCheck = clock + .1;
    }
    offered = calm ? serving : offered+(serving-offered)*(1-Math.exp(-dt*13));
    tray.visible=offered>.04;
    tray.alpha=offered;
    tray.x=12+4*offered; tray.y=-12-8*offered-keeperBow*1.5;
    tray.rotation=calm?0:-4*keeperBow-7*(1-offered);
    const tide=calm?0:clock;
    ferry.x=210+Math.sin(tide*.097)*38;
    ferry.y=122+Math.sin(tide*1.3)*1.1;
    hull.rotation=1.9*Math.sin(tide*1.5);
    pole.rotation=31+23*Math.sin(tide*2.2);
    ripples.x=2*Math.sin(tide*2.6);
    ripples.scaleX=1+Math.sin(tide*3.3)*.15;
    keeperPose.rotation=calm?0:Math.sin(clock*1.65)*1.1+keeperBow*5;
    keeperPose.y=Math.max(0,keeperBow)*.6-(aromaStall===stall.id?glow*3:0);
    for(const id of state.installedDecorIds){
      const row=data.decorations[id];let anchor=decor.get(id);
      if(!anchor){
        anchor=game.sprite(undefined,ornaments);anchor.x=row.x;anchor.y=50+row.y;
        const size=fitPicture(row,row.streetWidth,row.streetHeight);
        const ornament=art(wing,anchor,row.slot,0,size.height*.38,size.width,size.height);
        wing.tag(ornament,{id:'ornament-'+id,label:row[wing.language],role:'decoration'});
        decor.set(id,anchor);
      }
      const wave=Math.sin(clock*row.swaySpeed+row.x);
      anchor.rotation=calm?0:wave*row.swayAngle;
    }
    const lampCount=data.levels.find(l=>l.level===state.marketLevel)?.lamps??1;
    const firstNewLamp=lamps.length;
    while(lamps.length<Math.min(lampCount,data.street.lamps.length)) {
      const [x,y]=data.street.lamps[lamps.length];
      const lit=art(wing,scene,'pier-lamp-lit',x,y+50,24,36);
      lamps.push(lit);
      if(installedLamps && !calm) {
        lit.alpha=0;
        const delay=(lamps.length-1-firstNewLamp)*.19;
        game.tween(lit).wait(delay).call(()=>{
          if(lit.isDisposed)return;
          game.burst(x,y+52,{count:8,color:0xffdc7f,life:.45,speed:28,size:2});
          wing.act(lit,'cheer');
        }).to({alpha:1},.58,'quadOut');
      }
    }
    installedLamps=true;
    lamps.forEach((s,i)=>{s.rotation=calm?0:Math.sin(clock*1.45+i)*4;});
    const ambientTime=calm?0:clock;
    sparks.forEach(({s,x,y},i)=>{
      s.x=x+(calm?0:Math.sin(ambientTime*.75+i)*3);
      s.y=y+(calm?0:Math.sin(ambientTime*.66+i*1.37)*3.5);
      s.alpha=.20+(1+Math.sin(ambientTime*2+i))* .25;
    });
    reflections.forEach(({s,x,y},i)=>{
      s.x=x+Math.sin(ambientTime*.9+i)*2.4;s.y=y;
      s.scaleX=.75+Math.cos(ambientTime*1.8+i)*.2;s.alpha=.26+Math.sin(ambientTime*1.5+i)*.14;
    });
    vapour.forEach((s,i)=>{
      const phase=(ambientTime*.52+i*.25)%1;
      s.x=sx+14+(i%2)*8+Math.sin(phase*4+i)*3;s.y=sy-8-phase*26;
      s.alpha=Math.sin(Math.PI*phase)*(calm ? .22 : .53);s.scaleX=.55+phase;
    });
    let opened=0;
    for(const [index,position] of data.street.stalls.entries()) {
      const owned=state.stalls[position.id];
      if(!owned)continue;
      opened++;
      const stall=data.stalls[position.id], foot=50+position.y;
      let view=storefronts.get(position.id);
      if(!view||view.grade!==owned.grade) {
        const {width,height,y}=dimensions(position,foot);
        const picture=art(wing,facades,stallFacade(data,position.id,owned.grade),position.x,y,width,height);
        wing.tag(picture,{id:position.id+'-stall',role:'stall',label:stall[wing.language]});
        if(view){
          const former=view.grade;
          if(!view.picture.isDisposed)game.remove(view.picture);
          view.picture=picture;view.grade=owned.grade;
          revealRenovation(game,wing,state,data,position.id,former);
        } else {
          buttonArea(game,locations,position.x,foot-6,124,95,stall[wing.language],()=>tapStall(position.id,index));
          view={picture,grade:owned.grade,item:null};storefronts.set(position.id,view);
          if(dt>0&&!calm)unveil(game,picture);
        }
      }
      if(owned.item!==view.item){
        view.item=owned.item;
        if(view.sample&&!view.sample.isDisposed)game.remove(view.sample);
        view.sample=owned.item?art(wing,signs,data.items[owned.item].slot,position.x+23,foot-10,25,23):undefined;
        if(view.sample&&position.id===data.keeper.preferredStall&&dt>0)wing.act(keeper,'cheer');
      }
    }
    // The small sign sits above the roofline once all three fronts are present.
    const busy=opened===data.street.stalls.length&&opened>1;
    // A long phone has the whole sky for the name of the street. Else it hangs at the right, clear of the pause button.
    const sky=48-(room.top-room.drop+58),wide=sky>=84;
    const size=wide?wing.language==='zh'?38:30:busy?17:wing.language==='zh'?30:22;
    if(letters.size!==size)letters.size=size;
    subtitle.visible=wide||!busy;
    subtitle.y=size/2-10;
    title.x=wide?225:431-letters.width/2;
    title.y=wide?room.top-room.drop+58+sky*.36:busy?67:80;
    title.visible=!showingGreeting(game);
    const signAlpha=fireworksInSky()?0:1;
    title.alpha+=Math.sign(signAlpha-title.alpha)*Math.min(Math.abs(signAlpha-title.alpha),dt*5);
    glaze.alpha=busy?.27:1;
  };
}
