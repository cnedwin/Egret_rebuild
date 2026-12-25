import { effectTexture } from './effectTexture.ts';
import { actorArt } from '../actorArt.ts';
import { Bitmap, createSharedMaterial2D, createTexturedGeometry2D, Mesh2D, type AssetLease, type PlayGame, type Sprite, type SharedMaterial2D, type Texture } from '@egret/2d';
import type { ObjectMaterial2D } from '@egret/engine/shader2d';
import type { WingContext } from '@egret/wing/runtime';
import { data, type Enemy } from '../data.ts';
import { inSight, sightOf } from './sight.ts';
import { originalMoth } from './swarmSkin.ts';
import { lampShaders } from './lampShaders.ts';
import type { Run } from '../state.ts';
import type { BeaconLight } from './beaconView.ts';

// Shared vertex storage for one species. Egret takes an immutable copy only on a new animation frame.
export function spriteSheetBatch(game:PlayGame, layer:Sprite, lease:AssetLease<Texture>, capacity:number,material?:SharedMaterial2D,reuseUnchanged=false, winged=false) {
  // A moth has two independently projected wings and a rigid centre strip.
  // All three use the same atlas, tint and draw. No per-enemy sprites or leases.
  const strips = winged ? 3 : 1;
  capacity *= strips;
  const xy=new Float32Array(capacity*8),uv=new Float32Array(capacity*8);
  const colors=new Float32Array(capacity*16).fill(1),indices=new Uint16Array(capacity*6);
  for(let i=0;i<capacity;i++){
    uv.set([0,0,1,0,1,1,0,1],i*8);
    const j=i*4;indices.set([j,j+1,j+2,j,j+2,j+3],i*6);
  }
  function panel(index:number, l:number, r:number, y0:number, y1:number, half:number, u0:number, u1:number, alpha:number) {
    const i=index*8,j=index*16;
    xy[i]=xy[i+6]=l;xy[i+2]=xy[i+4]=r;
    xy[i+1]=y0-half;xy[i+3]=y1-half;xy[i+5]=y1+half;xy[i+7]=y0+half;
    uv[i]=uv[i+6]=u0;uv[i+2]=uv[i+4]=u1;
    colors[j+3]=colors[j+7]=colors[j+11]=colors[j+15]=alpha;
  }
  // Keep the amber edge on the lamp side regardless of texture facing. Match
  // both sides of each wing seam and clear reused vertices after the light passes.
  function tint(j:number,left:number,right:number){
    colors[j+1]=colors[j+13]=1-.18*left;
    colors[j+2]=colors[j+14]=1-.66*left;
    colors[j+5]=colors[j+9]=1-.18*right;
    colors[j+6]=colors[j+10]=1-.66*right;
  }
  let n=0,renderedCount=0,changed=false,split=false,mesh:Mesh2D|undefined;
  let tinted=0;
  return {
    /** Draws the batch with a custom shader in place of the light it was made with. */
    wear(shader:ObjectMaterial2D){
      if(!mesh || mesh.material===shader)return;
      mesh.sharedMaterial=null;mesh.material=shader;
    },
    rebind(next:AssetLease<Texture>){
      if(mesh){mesh.visible=false;mesh.clear();}
      lease=next;
      renderedCount=0;
    },
    begin(animate=false){
      if(tinted)colors.fill(1,0,tinted);
      tinted=0;n=0;changed=false;split=winged && animate;
    },
    get submitted(){return n;},
    add(x:number,y:number,w:number,h:number,face:number,alpha:number,stroke=0,warmth=0,side=0){
      if(n>=capacity) return;
      const i=n*8,j=n*16;
      const left=face<0?1:0;
      if(warmth){
        const l=warmth*(.72-.28*side),r=warmth*(.72+.28*side);
        if(split){
          tint(j,l,.72*warmth);
          tint(j+16,.72*warmth,.72*warmth);
          tint(j+32,.72*warmth,r);
        }else tint(j,l,r);
        tinted=j+(split?48:16);
      }
      if (split) {
        const shoulder=w*.083, radius=w*.417, angle=.21+.69*stroke;
        const span=shoulder+radius*Math.cos(angle), rise=radius*.62*Math.sin(angle);
        const sign=1-2*left, a=left+sign*.417,b=left+sign*.583;
        panel(n++,x-span,x-shoulder,y-rise,y,h*.5,left,a,alpha);
        panel(n++,x-shoulder,x+shoulder,y,y,h*.5,a,b,alpha);
        panel(n++,x+shoulder,x+span,y,y-rise,h*.5,b,1-left,alpha);
        changed=true;
        return;
      }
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

// quads counts visible batched foes for compatibility. submittedQuads counts
// actual enemy panels in both passes, including telegraphs and the culling margin.
type SwarmProfile={visible:number;slots:number;quads:number;submittedQuads:number;slotReassignments:number};
let profile:SwarmProfile|undefined;
export function profileSwarm():SwarmProfile {
  return profile={visible:0,slots:0,quads:0,submittedQuads:0,slotReassignments:0};
}

// Each slot supplies both detailed actors and the shared skin for its distant swarm.
// Nearby contacts keep individual actor actions. All on-screen enemies retain their real position and pose.
export function makeSwarm(game:PlayGame,wing:WingContext,layer:Sprite) {
  const scope=game.scope;
  type Batch=ReturnType<typeof spriteSheetBatch>;
  type Skin={lease:AssetLease<Texture>;batch:Batch;flash:Batch;actors:Sprite[];used:number;w:number;h:number;actorHeight:number;
    original:boolean;animate:boolean;useActors:boolean};
  const classes=new Map<string,Skin>();
  // What the mist takes. A body stays here for a moment after its enemy is gone, below everything that still moves.
  type Body={node:Sprite;kind:string;age:number;y:number};
  const remains=game.sprite(undefined,layer),bodies:Body[]=[],spare:Body[]=[];
  let fallen=0;
  const ids=new Map<number,Sprite>();
  const assigned=new WeakMap<Sprite,number>();
  let lastPaint=-100, latestAction=-10;
  // A single batched bed of dark water and copper foam separates the early
  // silhouettes from both the lamp reflections and the bright compass stone.
  const shoal=game.sprite(undefined,layer);
  let wakes:ReturnType<typeof spriteSheetBatch>|undefined;
  const water=effectTexture(game,72,56,c=>{
    c.translate(36,28);c.scale(1,.72);
    const shade=c.createRadialGradient(0,0,7,0,0,34);
    shade.addColorStop(0,'#02111ff2');shade.addColorStop(.62,'#061322af');shade.addColorStop(1,'#03101d00');
    c.fillStyle=shade;c.fillRect(-36,-36,72,72);
    c.strokeStyle='#ff9371';c.lineWidth=2.6;
    c.beginPath();c.ellipse(0,8,18,10,0,.32,Math.PI-.32);c.stroke();
  }).then(lease=>{
    if(!lease)return;
    if(scope.state!=='open'){lease.release();return;}
    wakes=spriteSheetBatch(game,shoal,scope.use(lease),48);
  });
  // Poll once per species, never per foe. Keep the two meshes and the three
  // Wing slot actors across edits. Only their shared texture changes hands.
  function watch(enemy:Enemy){
    const canSplit=enemy.id==='moth' && data.rules.foeCap<=5461;
    const w=enemy.artWidth??Math.max(24,enemy.radius*2.5);
    let requested:string|null|undefined, revision=0, current:AssetLease<Texture>|undefined;
    let skin:Skin|undefined, pending:{lease:AssetLease<Texture>;original:boolean}|undefined;
    let probe:AbortController|undefined;
    scope.use({dispose(){
      revision++;
      probe?.abort();
      pending?.lease.release();
      current?.release();
    }});
    async function load(url:string,ticket:number){
      const lease=await game.browser.loadTexture(url);
      if(scope.state!=='open' || revision!==ticket){lease.release();return;}
      let original=false;
      if(canSplit && lease.value.width===90 && lease.value.height===75){
        probe=new AbortController();
        original=await originalMoth(url,probe.signal);
        if(scope.state!=='open' || revision!==ticket){lease.release();return;}
        probe=undefined;
      }
      // Start the slot actors during initial loading, as before. Defer edits
      // until the next paint so a paused frame never loses its old mesh.
      if(!skin && wing.asset(enemy.slot)===url)apply(lease,original);
      else pending={lease,original};
    }
    function apply(lease:AssetLease<Texture>,original:boolean){
      const h=w*lease.value.height/lease.value.width;
      if(!skin){
        const actors:Sprite[]=[];
        for(let i=0;i<3;i++){
          const actor=actorArt(wing,enemy.slot,{layer,width:w,height:h,label:enemy[wing.language],role:'enemy',fallbackDraw:()=>{}});
          actor.visible=false;actors.push(actor);
        }
        const batch=spriteSheetBatch(game,layer,lease,data.rules.foeCap,undefined,false,canSplit);
        const flash=spriteSheetBatch(game,layer,lease,data.rules.foeCap,hitLight,false,canSplit);
        skin={lease,batch,flash,actors,used:0,w,h,actorHeight:h,original,animate:false,useActors:true};
        classes.set(enemy.id,skin);
      }else{
        clearBodies(enemy.id);
        skin.batch.rebind(lease);
        skin.flash.rebind(lease);
        skin.lease=lease;
        skin.h=h;
        skin.original=original;
        skin.useActors=true;
      }
      current?.release();
      current=lease;
      lastPaint=-100;
    }
    return function sync(initial=false){
      const url=wing.asset(enemy.slot);
      if(pending){
        if(url===requested)apply(pending.lease,pending.original);
        else pending.lease.release();
        pending=undefined;
      }
      if(url===requested)return;
      probe?.abort();
      probe=undefined;
      requested=url;
      const ticket=++revision;
      // Until a replacement decodes, use the last good batch at both distances.
      if(skin)skin.useActors=false;
      lastPaint=-100;
      if(url)return load(url,ticket).catch(error=>{
        if(initial && ticket===revision && scope.state==='open')throw error;
      });
    };
  }
  const watchers=data.enemies.filter(e=>e.rank==='ordinary').map(watch);
  const ready=Promise.all([water,...watchers.map(sync=>sync(true))]);
  let lastCompact=false,lastReduced=false;
  function paint(r:Run,compact=false,light?:BeaconLight) {
    for(const sync of watchers)void sync();
    if(lastPaint===r.time && compact===lastCompact && game.reducedMotion===lastReduced) return;
    lastCompact=compact;lastReduced=game.reducedMotion;
    lastPaint=r.time;ids.clear();
    if(profile){profile.visible=0;profile.slots=0;profile.quads=0;profile.submittedQuads=0;}
    const clarity=compact?0:Math.max(0,Math.min(1,(48-r.foes.length)/18));
    const scale=1+.22*clarity,sea=sightOf(game),flash=lampShaders(game)?.flash;
    wakes?.begin();
    for(const c of classes.values()){
      c.animate=c.original && !compact && !game.reducedMotion;
      c.batch.begin(c.animate);c.flash.begin(c.animate);c.used=0;
    }
    for(const f of r.foes){
      if(!inSight(sea,f.x,f.y,32))continue;
      const kind=f.kind??data.rules.openingEnemy;
      const c=classes.get(kind);
      if(!c)continue;
      const beat=game.reducedMotion?0:Math.sin(r.time*8+f.id*2.4);
      const w=c.w*scale*(1+beat*.042),h=c.h*scale*(f.action==='shell'?.67:1-beat*.035);
      const y=f.y-5+beat*(kind==='crab'?.72:1.6);
      // A moth folds against the light and opens back into its own wingbeat.
      // Never displace contacts, recolor a warning or replace a real hit flash.
      const warmth=light && !f.flash && !f.telegraph && f.action==='walk'
        ? light.strengthAt(f.x,f.y) : 0;
      const side=light && warmth ? Math.max(-1,Math.min(1,(light.site.x-f.x)/65)) : 0;
      const tuck=c.animate ? warmth*(2-warmth) : 0;
      const stroke=c.animate ? Math.sin(r.time*16.2+f.id*2.4)*(1-tuck)+1.55*tuck : 0;
      const alpha=f.telegraph>0?(game.reducedMotion?.72:.66+.16*Math.cos(f.telegraph*11)):1;
      if(clarity)wakes?.add(f.x,f.y-4,72,56,1,alpha*clarity);
      const near=(f.x-r.x)**2+(f.y-r.y)**2<(compact?95**2:155**2);
      const visible=profile && f.hp>0 && f.telegraph<=0 && inSight(sea,f.x,y,0);
      if(visible)profile!.visible++;
      if(c.useActors && near && c.used<(compact?1:c.actors.length)){
        const actor=c.actors[c.used++];actor.visible=true;actor.x=f.x;actor.y=y;
        if(profile){
          const old=assigned.get(actor);if(old!==undefined&&old!==f.id)profile.slotReassignments++;
          assigned.set(actor,f.id);if(visible)profile.slots++;
        }
        actor.rotation=kind==='crab'?beat*f.facing*4:-side*tuck*14;
        const fold=1-.13*stroke-.25*tuck;
        actor.scaleX=f.facing*w/c.w*fold;actor.scaleY=h/c.actorHeight;actor.alpha=alpha;
        const struck=f.flash>0;
        actor.sharedMaterial=struck?flash?null:hitLight:lamplight[Math.round(warmth*4)];
        actor.material=struck&&flash?flash:null;
        if(struck&&flash)actor.setShaderParameter('amount',.45+.55*Math.min(1,f.flash/data.rules.hitFlash));
        ids.set(f.id,actor);
      }else{
        if(visible)profile!.quads++;
        (f.flash>0?c.flash:c.batch).add(f.x,y,w,h,f.facing,alpha,stroke,warmth,side);
      }
    }
    wakes?.finish();
    for(const c of classes.values()){
      for(let i=c.used;i<c.actors.length;i++)c.actors[i].visible=false;
      c.batch.finish();c.flash.finish();if(flash)c.flash.wear(flash);
      if(profile)profile.submittedQuads+=c.batch.submitted+c.flash.submitted;
    }
  }
  function act(id:number|undefined, action:'attack'|'hit'|'die', clock:number) {
    const actor=id===undefined?undefined:ids.get(id);
    if(actor && clock-latestAction>=.035){wing.act(actor,action);latestAction=clock;}
  }
  function clearBodies(kind:string){
    for(const list of [bodies,spare])for(let i=list.length-1;i>=0;i--)if(list[i].kind===kind)game.remove(list.splice(i,1)[0].node);
  }
  /** Leaves the body of a beaten enemy to the mist. In a crowd the oldest makes room. */
  function fall(kind:string|undefined,x:number,y:number,facing:number,compact:boolean){
    const mist=lampShaders(game)?.mist,skin=classes.get(kind??'');
    if(!mist || !skin || game.reducedMotion || !inSight(sightOf(game),x,y,20))return;
    if(bodies.length>=(compact?14:26))rest(0);
    const at=spare.findIndex(b=>b.kind===kind);
    let body=at<0?undefined:spare.splice(at,1)[0];
    if(!body){
      const node=game.sprite(undefined,remains),picture=node.addChild(new Bitmap(skin.lease));
      picture.scaleX=skin.w/picture.naturalWidth;picture.scaleY=skin.h/picture.naturalHeight;
      picture.x=-skin.w/2;picture.y=-skin.h/2;
      body={node,kind:kind!,age:0,y};
      remains.material=mist;
    }
    body.age=0;body.y=y-5;
    body.node.visible=true;body.node.x=x;body.node.y=body.y;body.node.scaleX=facing<0?-1:1;
    body.node.setShaderParameter('seed',fallen++%64);
    body.node.setShaderParameter('progress',0);
    bodies.push(body);
  }
  function rest(i:number){
    const [body]=bodies.splice(i,1);
    body.node.visible=false;spare.push(body);
  }
  /** `dt` is time on the screen, so that a fast voyage shows its mist as long as a slow one. */
  function drift(dt:number){
    for(let i=bodies.length-1;i>=0;i--){
      const body=bodies[i];
      body.age+=dt/.46;
      if(body.age>=1){rest(i);continue;}
      body.node.y=body.y-7*body.age;
      body.node.setShaderParameter('progress',body.age);
    }
  }
  return {ready,paint,act,fall,drift};
}
const lamplight=[null,...[.25,.5,.75,1].map(k=>createSharedMaterial2D({
  light:[1,1-.11*k,1-.46*k,1],dark:[.38*k,.16*k,.02*k]
}))];
const hitLight=createSharedMaterial2D({light:[1,0.98,0.86,1],dark:[1,0.98,0.86]});
