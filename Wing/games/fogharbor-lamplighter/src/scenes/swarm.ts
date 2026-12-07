import { actorArt } from '../actorArt.ts';
import { createSharedMaterial2D, createTexturedGeometry2D, Mesh2D, type AssetLease, type PlayGame, type Sprite, type SharedMaterial2D, type Texture } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { data } from '../data.ts';
import type { Run } from '../state.ts';

// Shared vertex storage for one species. Egret takes an immutable copy only on a new animation frame.
export function spriteSheetBatch(game:PlayGame, layer:Sprite, lease:AssetLease<Texture>, capacity:number,material?:SharedMaterial2D,reuseUnchanged=false) {
  const xy=new Float32Array(capacity*8),uv=new Float32Array(capacity*8);
  const colors=new Float32Array(capacity*16).fill(1),indices=new Uint16Array(capacity*6);
  for(let i=0;i<capacity;i++){
    uv.set([0,0,1,0,1,1,0,1],i*8);
    const j=i*4;indices.set([j,j+1,j+2,j,j+2,j+3],i*6);
  }
  let n=0,renderedCount=0,changed=false,mesh:Mesh2D|undefined;
  return {
    begin(){n=0;changed=false;},
    add(x:number,y:number,w:number,h:number,face:number,alpha:number){
      if(n>=capacity) return;
      const i=n*8,j=n*16;
      const left=face<0?1:0;
      // Arrival cracks do not move until their enemy enters. Their previous mesh can
      // serve the entire warning, including frames in which the camera pans across it.
      if(reuseUnchanged && !changed && n<renderedCount && xy[i]===Math.fround(x-w/2)
        && xy[i+2]===Math.fround(x+w/2) && xy[i+1]===Math.fround(y-h/2)
        && xy[i+5]===Math.fround(y+h/2) && uv[i]===left && colors[j+3]===Math.fround(alpha)){
        n++;return;
      }
      changed=true;
      xy[i]=xy[i+6]=x-w/2;xy[i+2]=xy[i+4]=x+w/2;
      xy[i+1]=xy[i+3]=y-h/2;xy[i+5]=xy[i+7]=y+h/2;
      uv[i]=uv[i+6]=left;uv[i+2]=uv[i+4]=1-left;
      colors[j+3]=colors[j+7]=colors[j+11]=colors[j+15]=alpha;
      n++;
    },
    finish(){
      if(!n){if(mesh)mesh.visible=false;return;}
      if(mesh && !changed && n===renderedCount){mesh.visible=true;return;}
      const geometry=createTexturedGeometry2D({positions:xy.subarray(0,n*8),uvs:uv.subarray(0,n*8),
        lightColors:colors.subarray(0,n*16),indices:indices.subarray(0,n*6)});
      if(mesh) mesh.setContent(lease,geometry);
      else {mesh=layer.addChild(game.scope.use(new Mesh2D(lease,geometry)));if(material)mesh.sharedMaterial=material;}
      mesh.visible=true;
      renderedCount=n;
    }
  };
}

// The USB profiler attaches only during a QA run. Submitted quads inside the
// viewport and reused slot bodies can be checked independently of rule counts.
type SwarmProfile={visible:number;slots:number;quads:number;slotReassignments:number};
let profile:SwarmProfile|undefined;
export function profileSwarm():SwarmProfile {
  return profile={visible:0,slots:0,quads:0,slotReassignments:0};
}

// Each slot supplies both detailed actors and the shared skin for its distant swarm.
// Nearby contacts keep individual actor actions. All on-screen enemies retain their real position and pose.
export function makeSwarm(game:PlayGame,wing:WingContext,layer:Sprite) {
  const scope=game.scope;
  const classes=new Map<string,{batch:ReturnType<typeof spriteSheetBatch>;flash:ReturnType<typeof spriteSheetBatch>;actors:Sprite[];used:number;w:number;h:number}>();
  const ids=new Map<number,Sprite>();
  const assigned=new WeakMap<Sprite,number>();
  let lastPaint=-100, latestAction=-10;
  const ready=Promise.all(data.enemies.filter(e=>e.rank==='ordinary').map(async enemy=>{
    const url=wing.asset(enemy.slot);
    if(!url) return;
    const lease=await game.browser.loadTexture(url);
    if(scope.state!=='open'){lease.release();return;}
    scope.use(lease);
    const batch=spriteSheetBatch(game,layer,lease,data.rules.foeCap);
    const w=enemy.artWidth??Math.max(24,enemy.radius*2.5),h=w*lease.value.height/lease.value.width;
    const flash=spriteSheetBatch(game,layer,lease,data.rules.foeCap,hitLight);
    const actors:Sprite[]=[];
    for(let i=0;i<3;i++){
      const actor=actorArt(wing,enemy.slot,{layer,width:w,height:h,label:enemy[wing.language],role:'enemy',fallbackDraw:()=>{}});
      actor.visible=false;actors.push(actor);
    }
    classes.set(enemy.id,{batch,flash,actors,used:0,w,h});
    lastPaint=-100;
  }));
  function paint(r:Run,compact=false) {
    if(lastPaint===r.time) return;
    lastPaint=r.time;ids.clear();
    if(profile){profile.visible=0;profile.slots=0;profile.quads=0;}
    for(const c of classes.values()){c.batch.begin();c.flash.begin();c.used=0;}
    for(const f of r.foes){
      if(f.x<game.view.x-32||f.x>game.view.x+992||f.y<game.view.y-32||f.y>game.view.y+572)continue;
      const c=classes.get(f.kind??data.rules.openingEnemy);
      if(!c)continue;
      const beat=Math.sin(r.time*8+f.id*2.4);
      const w=c.w*(1+beat*.042),h=c.h*(f.action==='shell'?.67:1-beat*.035);
      const y=f.y-5+beat*1.6;
      const alpha=f.telegraph>0?0.5+0.22*Math.cos(f.telegraph*11):1;
      const near=(f.x-r.x)**2+(f.y-r.y)**2<(compact?95**2:155**2);
      const visible=profile && f.hp>0 && f.telegraph<=0 && f.x>=game.view.x && f.x<game.view.x+960 &&
        y>=game.view.y && y<game.view.y+540;
      if(visible)profile!.visible++;
      if(near && c.used<(compact?1:c.actors.length)){
        const actor=c.actors[c.used++];actor.visible=true;actor.x=f.x;actor.y=y;
        if(profile){
          const old=assigned.get(actor);if(old!==undefined&&old!==f.id)profile.slotReassignments++;
          assigned.set(actor,f.id);if(visible)profile.slots++;
        }
        actor.scaleX=f.facing*w/c.w;actor.scaleY=h/c.h;actor.alpha=alpha;
        actor.sharedMaterial=f.flash>0?hitLight:null;ids.set(f.id,actor);
      }else{
        if(visible)profile!.quads++;
        (f.flash>0?c.flash:c.batch).add(f.x,y,w,h,f.facing,alpha);
      }
    }
    for(const c of classes.values()){
      for(let i=c.used;i<c.actors.length;i++)c.actors[i].visible=false;
      c.batch.finish();c.flash.finish();
    }
  }
  function act(id:number|undefined, action:'attack'|'hit'|'die', clock:number) {
    const actor=id===undefined?undefined:ids.get(id);
    if(actor && clock-latestAction>=.035){wing.act(actor,action);latestAction=clock;}
  }
  return {ready,paint,act};
}
const hitLight=createSharedMaterial2D({light:[1,0.98,0.86,1],dark:[1,0.98,0.86]});
