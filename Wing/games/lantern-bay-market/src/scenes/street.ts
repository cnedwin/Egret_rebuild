import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import type { GameState } from '../state.ts';
import type { MarketData } from '../data.ts';
import { stallFacade, stallRate } from '../rules.ts';
import { keeperOffsetX, residentMotion } from '../resident-motion.ts';
import { art, box, buttonArea, fitPicture, label, star } from './widgets.ts';

const streetLayers=new WeakMap<PlayGame,{fronts:Sprite;scene:Sprite;decor:Map<string,Sprite>;lookUp:()=>void}>();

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

export function revealInstall(game:PlayGame,wing:WingContext,state:GameState,data:MarketData,id:string) {
  const entry=data.decorations[id], anchor=streetLayers.get(game)?.decor.get(id);
  if(!entry||!anchor||anchor.isDisposed||!state.installedDecorIds.includes(id))return;
  const y=50+entry.y;
  anchor.alpha=.2;anchor.y=y-(game.reducedMotion?1:12);
  game.tween(anchor).to({alpha:1,y},.5,'quadOut');
  game.burst(entry.x,y+9,{color:0xf9d599,count:game.reducedMotion?3:10,life:.45,size:2,speed:26});
  wing.juice.popup(entry.x,y+25,entry[wing.language],{size:13,rise:15,color:0xffde9a});
}

export function buildStreet(game: PlayGame, wing: WingContext, layer: Sprite, state: GameState, data: MarketData,
  tapStall: (id:string,index:number) => void, fireworksInSky:()=>boolean=()=>false) {
  const scene = game.sprite(undefined, layer);
  const stall = data.street.stalls.find(s=>s.id===data.keeper.preferredStall);
  const sx=stall.x, sy=50+stall.y;
  scene.clipRect = {x:0, y:48, width:450, height:126};
  art(wing, scene, 'bay-skyline', 225, 93, 458, 141);
  const nightAir=game.sprite(g=>g.beginLinearGradientFill(0,48,0,144,[
    {offset:0,color:0x162340,alpha:.91},{offset:.65,color:0x162a45,alpha:.84},
    {offset:1,color:0x19394b,alpha:.68}
  ]).drawRect(0,48,450,126).endFill(),scene);
  art(wing, scene, 'bay-quay',225,153.5,450,40);
  // Subtle glaze behind the painted street sign keeps the distant shore visible.
  const glaze=game.sprite(g => {
    g.beginLinearGradientFill(450, 70, 244, 117, [
      {offset:0,color:0x04272c,alpha:.87},{offset:.65,color:0x102836,alpha:.53},{offset:1,color:0x242337,alpha:0}
    ]).drawRect(239,48,211,126).endFill();
    g.beginLinearGradientFill(0,145,0,174,[
      {offset:0,color:0x282635,alpha:0},{offset:1,color:0x241c28,alpha:.48}
    ]).drawRect(0,144,450,30).endFill();
  },scene);
  const reflections = Array.from({length:7}, (_,i) => {
    const s = game.sprite(g=>g.beginFill(i%2?0xe8aa71:0x9cd4ca).drawEllipse(-5,-.6,12-(i%3)*2,1.2).endFill(),scene);
    return {s, x:122+(i*19)%80, y:135+(i*13)%21};
  });
  const lights=data.street.stalls.map(({id,x,y})=>{
    const foot=50+y;
    const pool=game.sprite(g=>{
      g.beginRadialGradientFill(x,foot-28,69,[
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
    const mark=game.sprite(g=>g.beginFill(0xffcc84,.8).drawEllipse(-3,-1,6,2).endFill(),ground);
    mark.visible=false;return {mark,age:1};
  });
  let footIndex=0,lastSound=-1;
  // Warm steam rises separately from the moving customers and their hit areas.
  const steam=Array.from({length:5},(_,i)=>game.sprite(g=>{
    g.lineStyle(1.3,0xfff6d5).moveTo(0,0).curveTo(-4,-4,0,-9).curveTo(4,-14,0,-19);
  },scene));
  const patrons=game.sprite(undefined,scene);
  const keeperRoot=game.sprite(undefined,patrons);
  keeperRoot.x=sx+keeperOffsetX;keeperRoot.y=sy+10;
  const keeperPose=game.sprite(undefined,keeperRoot);
  const keeper=art(wing,keeperPose,data.keeper.slot,0,-23,42,53);
  type GuestActor={root:Sprite;pose:Sprite;body:Sprite;parcel:Sprite;joy:Sprite;visit:number;phase:string;step:number;lastFoot:number};
  const people=new Map<string,GuestActor>();
  // Keep replacement clips. A single painted PNG already has its own pose
  // below, and Wing's default action pulse would make it jump in size.
  function playClip(slot:string,actor:Sprite,action:string) {
    if(/\.(bones|spine|sheet)\.json(?:[?#]|$)/i.test(wing.asset(slot)??''))wing.act(actor,action);
  }
  streetLayers.set(game,{fronts:facades,scene,decor,lookUp:()=>{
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
    const s=game.sprite(g=>star(g,0,0,1.4,2.2,0xffdb90),scene);
    return {s,x:166+i*41%257,y:77+i*19%62};
  });
  const vapour = Array.from({length:4}, (_,i) => game.sprite(g=>{
    g.lineStyle(1.6,0xffecca,.8).moveTo(0,2).curveTo(-4,-3,0,-7).curveTo(3,-10,0,-14);
  },scene));
  const title=game.sprite(undefined,scene);
  const words = wing.text('counter.title');
  const serif = wing.language==='zh'?'KaiTi':'Georgia';
  const titleSize = wing.language==='zh'?30:22;
  label(game,title,words,430.5,81.5,titleSize,0x36242b,{align:'right',fontFamily:serif,bold:true});
  label(game,title,words,429,80,titleSize,0xffe4ab,{align:'right',fontFamily:serif,bold:true});
  const subtitle=game.sprite(undefined,title);
  game.sprite(g=>g.lineStyle(1.1,0xe3b677,.85).moveTo(410,103).lineTo(428,103),subtitle);
  label(game,subtitle,data.street[wing.language],404,103,11,0xf9d698,{align:'right',bold:true});
  const locations=game.sprite(undefined,scene);
  const storefronts=new Map<string,{picture:Sprite;grade:number;sample?:Sprite;item:string|null}>();
  let clock = 0;
  let installedLamps=false;
  return (dt:number) => {
    if(scene.isDisposed||!scene.parent||game.scope.signal.aborted)return;
    clock += dt;
    const levelFraction=(state.marketLevel-1)/Math.max(1,data.levels.length-1);
    nightAir.alpha=.38-.25*levelFraction;
    for(const {id,pool} of lights)pool.visible=Boolean(state.stalls[id]?.item);
    const calm = game.reducedMotion || wing.settings.values.calm;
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
        game.sprite(g=>g.beginFill(0x231f2b,.35).drawEllipse(-9,-2,18,4).endFill(),root);
        const pose=game.sprite(undefined,root);
        const body=art(wing,pose,data.residents[id].slot,0,-21,29,45);
        const parcel=game.sprite(undefined,root);
        art(wing,parcel,'ui-parcel',0,0,15,15);
        const joy=game.sprite(g=>{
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
      person.pose.y=-motion.lift;
      person.pose.rotation=motion.angle;
      person.parcel.visible=motion.parcelAlpha>0;
      person.parcel.alpha=motion.parcelAlpha;
      person.parcel.x=motion.parcelX;person.parcel.y=motion.parcelY;
      person.parcel.rotation=motion.parcelAngle;
      person.joy.visible=motion.joy>0;
      if(person.joy.visible) {
        // Let the small heart rise from the counter while the guest walks down to the road.
        person.joy.alpha=motion.joy;
        person.joy.x=14;
        person.joy.y=(guest.path[0]?.[1]??y)-y-39-motion.joyLift;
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
    keeperPose.rotation=calm?0:Math.sin(clock*1.65)*1.1+keeperBow*5;
    keeperPose.y=Math.max(0,keeperBow)*.6;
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
          if(dt>0&&!calm){picture.alpha=.3;game.tween(picture).to({alpha:1},.5,'quadOut');}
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
    title.scaleX=title.scaleY=busy?.55:1;
    title.x=busy?195:0;title.y=busy?13:0;subtitle.visible=!busy;
    const signAlpha=fireworksInSky()?0:1;
    title.alpha+=Math.sign(signAlpha-title.alpha)*Math.min(Math.abs(signAlpha-title.alpha),dt*5);
    glaze.alpha=busy?.27:1;
  };
}
