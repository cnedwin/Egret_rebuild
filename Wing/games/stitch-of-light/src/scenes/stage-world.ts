import { trioMotion } from '../ultimate.ts';
import { tune } from '../content.ts';
import { createCamera2D, createParticleEmitter, createTileMap, importTiledMap } from '@egret/2d';
import type { PlayGame, Sprite } from '@egret/2d';
import type { WingContext } from '@egret/wing/runtime';
import { currentLevel, state } from '../state.ts';
import { actOf,bossOf,content,enemyOf,heroOf,ultimateOf } from '../data.ts';
import { shuttleAt } from '../movement.ts';
import { pressAt } from '../press.ts';
import { W, H } from '../stage.ts';
import { moonWindow, scallopedStage } from './paper-stage.ts';
import { hangThread } from './shadow-thread.ts';
import { hangLamp } from './lamp.ts';
import { hangVent } from './vent.ts';
import { hangPrint, puppetTextureUrl } from './curtain-art.ts';
import { lampColor, lampLight, rim } from './chrome.ts';
import { acrossScreen, onScreen } from './screen-fit.ts';

/** How far out of focus the painted cloths behind the stage are, in stage units; 0 draws them sharp. */
const farBlur = 2;

/** Tiles in this atlas are top edge, soil, and a one-way woven plank. The tile
 * material used by the renderer is also what our swept-foot collision reads. */
function mapData(rows: string[], size: number, atlas: string) {
  const width = rows[0].length, height = rows.length;
  const data = rows.flatMap((line,r) => Array.from(line,(cell,c) =>
    cell === '=' ? 3 : cell === '#' ? (rows[r-1]?.[c] === '#' ? 2 : 1) : 0));
  return importTiledMap({
    orientation: 'orthogonal', width, height, tilewidth: size, tileheight: size,
    tilesets: [{firstgid: 1, name: 'paper', image: atlas+'.png', tilewidth: size, tileheight: size,
      columns: 3, tilecount: 3, imagewidth: size*3, imageheight: size,
      tiles: ['#','#','='].map((value,id) => ({ id, properties:[{name:'material',type:'string',value}] }))}],
    layers: [{type:'tilelayer', name:'stage', width, height, x:0,y:0,data}]
  });
}

// Acquire decoded images before the curtain rises. Slot actors reuse the engine's texture cache;
// the leases belong to the game's scope and can be released together on disposal.
export async function warmStage(game: PlayGame, wing: WingContext) {
  const urls = new Set([
    wing.asset('cloth'), wing.asset('back-alley'), wing.asset('spark'), wing.asset('place-drying'),
    wing.asset('shuttle'), wing.asset('seam'), wing.asset('seed-shot'), wing.asset('shadow-atlas'),
    wing.asset('oil-lamp'), wing.asset('wick'), wing.asset('goal'), wing.asset('anchor'),
    wing.asset('confetti'), wing.asset('rig-parts'), wing.asset('ui-actions'), wing.asset('ui-marks'),
    ...content.acts.map(act => wing.asset('tiles-' + act.tiles)),
    ...content.ultimates.map(u => wing.asset('trail-' + u.trail.slice(6))),
    ...[...content.heroes, ...content.enemies].map(actor => puppetTextureUrl(wing, actor.slot))
  ]);
  await Promise.all([...urls].map(async url => {
    if(url) game.scope.use(await game.browser.loadTexture(url));
  }));
}

export async function hangStage(game: PlayGame, wing: WingContext) {
  const level = currentLevel();
  const stageArt={role:'scenery',fallbackDraw(){}};
  // The far cloths hang in one set, W × H in its own units and enlarged to cover the screen. The set is a little out of
  // focus, one filter for all of it, so the puppets and the carved frame before it stand out from the painting.
  const far=game.sprite(undefined,game.world);
  far.renderEffect={blurRadius:farBlur};
  const hang=(id:string,alpha=1)=>{
    const cloth=hangPrint(game,wing,id,far);
    cloth.x=W/2; cloth.y=H/2; cloth.alpha=alpha;
    return cloth;
  };
  hang(level.place==='place-drying'?'stage-back':level.place);
  // The dawn over the city lies behind the last thread, and comes through as it is untied.
  const dawn=level.place==='place-mend' ? hang('back-sky',0) : undefined;
  const alley=level.place==='place-drying' ? hang('back-alley',0) : undefined;
  const stitches=dawn && game.sprite(g=>{
    for(let i=0;i<13;i++){
      const t=(i+.5)/13,x=(464+148*t)*W/1024,y=(173+18*Math.sin(t*3.2)-27*t)*H/576;
      g.lineStyle(2,0x965c39).moveTo(x-3,y-6).lineTo(x+4,y+6);
      g.lineStyle(1,0xffe296).moveTo(x-3,y-7).lineTo(x+4,y+5);
    }
  },far);
  if(stitches)stitches.alpha=0;
  const moon = level.place==='place-drying' ? moonWindow(game,far) : undefined;
  onScreen(()=>{
    const {x,y,width,height}=game.screen, cover=Math.max((width+24)/W,(height+24)/H);
    far.scaleX=far.scaleY=cover;
    far.x=x+(width-W*cover)/2; far.y=y+(height-H*cover)/2;
  });
  // The lamp stands behind the middle of the cloth. Its light is added to the painting, which falls into the dusk of the
  // house towards the edges of the screen.
  acrossScreen(game,game.world,({graphics:g},x,y,width,height)=>{
    g.beginRadialGradientFill(x+width/2,y+height*.46,width*.66,[
      {offset:0,color:0x2a0d12,alpha:0},{offset:.5,color:0x2a0d12,alpha:.06},{offset:.8,color:0x220a10,alpha:.42},
      {offset:1,color:0x16060b,alpha:.74}],height*.86).drawRect(x,y,width,height).endFill();
  });
  const glow=lampLight(game,game.world,490,250,430,300,.34,lampColor);
  // The window onto the stage is as wide as the screen and as high as the design; on a squarer screen it stands at the
  // foot, where the thumbs are. The camera moves the world inside it.
  const view=game.sprite(undefined,game.world), world=game.sprite(undefined,view);
  const light=await hangLamp(game,wing,world,view,level,glow);
  const size = level.tileSize;
  const camera = game.scope.use(createCamera2D({world,width:game.screen.width,height:H,
    bounds:{x:0,y:0,width:level.map[0].length*size,height:Math.max(H,level.map.length*size)}}));
  onScreen(()=>{
    const {x,y,width,height}=game.screen;
    view.x=x; view.y=y+height-H;
    camera.resize(width,H);
  });
  /** Where a point of the world is on the screen, in the units of `game.ui`. */
  const at=(x:number,y:number)=>{
    const point=camera.worldToScreen(x,y);
    return {x:point.x+view.x,y:point.y+view.y};
  };
  const lead=tune(wing,'cameraLead'), turnTime=tune(wing,'cameraTurn');
  let look = state.player.facing * lead;
  const focus=()=>({x:state.player.x+look,y:state.player.y-H*.29});
  camera.lookAt(focus().x,focus().y);
  camera.follow(focus,{smoothing:tune(wing,'cameraSmoothing'),
    deadZone:{width:tune(wing,'cameraDeadWidth'),height:tune(wing,'cameraDeadHeight')}});
  camera.update(0);

  const act = actOf(level), atlas = 'tiles-' + act.tiles;
  const url = wing.asset('tiles-' + act.tiles);
  if (!url) throw new Error('缺少舞台瓦片图集 '+atlas);
  const lease = game.scope.use(await game.browser.loadTexture(url));
  const tiles = game.scope.use(createTileMap({map:mapData(level.map,size,atlas),textures:{paper:lease},chunkSize:16}));
  for (const [i,wick] of level.wicks.entries()) {
    if (level.place!=='place-drying' || i===1) continue;
    const rack=wing.slot2d('place-drying',{...stageArt,x:wick.x+50,y:level.start.y-68,width:170,height:136,layer:world});
    rack.alpha=0.34;
  }
  world.addChild(tiles.display);
  scallopedStage(game,world,level.map,size,act.tiles);
  const seam=content.secrets.find(s=>s.levelId===level.id);
  const seamSlot=seam?.slot??'seam', seamWidth=seam?.slot?87:64;
  const flapOptions=seam && {...stageArt,x:seam.entry.x+seam.entry.width/2,
    y:seam.entry.y+seam.entry.height-38,width:seamWidth,height:76,layer:world};
  const flap = seam && (seamSlot === 'seam' ? wing.slot2d('seam', flapOptions)
    : wing.slot2d('seam-' + seamSlot.slice(5), flapOptions));
  const decks=(level.shuttles??[]).map(spawn=>{
    const first=shuttleAt(spawn,0), last=first.x+spawn.direction*content.hazards[spawn.kind].distance;
    game.sprite(g=>g.lineStyle(2,0x766044,.72).moveTo(first.x-first.width/2,first.y+15)
      .lineTo(last+first.width/2,first.y+15),world);
    const pic=wing.slot2d('shuttle',{...stageArt,x:first.x,y:first.y+11,width:first.width,height:27,layer:world});
    return {spawn,pic};
  });
  const presses=(level.presses ?? []).map(spawn=>{
    const plate=pressAt(spawn,state.elapsed);
    const strands=game.sprite(g=>{
      for (const x of [-plate.width*.33,plate.width*.33])
        g.lineStyle(2,0x534035,.74).moveTo(x,0).lineTo(x,1);
    },world);
    strands.x=spawn.x; strands.y=spawn.y-content.hazards[spawn.kind].clearance-plate.height-32;
    const pic=wing.slot2d('press',{...stageArt,x:spawn.x,y:plate.bottom-plate.height/2,
      width:plate.width,height:plate.height,layer:world});
    // Ivory V-shaped cuts flank the red contact stripe and read on a muted display.
    const warn=game.sprite(g=>{
      g.beginFill(0xb9422a).drawRect(-plate.width/2,-4,plate.width,4).endFill();
      for(const x of [-plate.width*.30,0,plate.width*.30])
        g.lineStyle(2,0xffe4ac).moveTo(x-4,-11).lineTo(x,-7).lineTo(x+4,-11);
    },world);
    warn.x=spawn.x; warn.y=spawn.y;
    return {spawn,pic,warn,strands,phase:plate.phase};
  });
  const goal = wing.slot2d('goal',{...stageArt,x:level.goal.x,y:level.goal.y-62,width:78,height:124,layer:world});
  const anchor = wing.slot2d('anchor',{...stageArt,x:level.anchor.x,y:level.anchor.y-39,width:56,height:78,layer:world});
  const pickups = level.wicks.map((wick,i) => {
    const light=lampLight(game,world,wick.x,wick.y,58,58,.8);
    const pic=wing.slot2d('wick',{...stageArt,x:wick.x,y:wick.y,width:32,height:38,layer:world});
    wing.tag(pic,{id:wick.id,role:"pickup",label:wing.language==="en"?content.wick.nameEn:content.wick.nameZh});
    light.visible=pic.visible=!state.pickedIds.includes(wick.id);
    return {pic,light,wick,phase:i*1.8};
  });
  const actors=game.sprite(undefined, world);
  // One filter lights the edges of the whole company; the trio, which plays before a dark veil with filters of its own,
  // does without it.
  let rimmed=false;
  const rims=(lit:boolean)=>{if(lit!==rimmed){rimmed=lit;actors.renderEffect=lit?rim:undefined;}};
  const thread=flap && await hangThread(game,wing,world,flap);
  let lift=0;
  light?.cast('goal',78,124,()=>({x:goal.x,y:goal.y+62,rotation:goal.rotation}));
  light?.cast('anchor',56,78,()=>({x:anchor.x,y:anchor.y+39}));
  if(flap) light?.cast(seamSlot,seamWidth,76,()=>({x:flap.x,y:flap.y+38,scaleX:flap.scaleX}));
  for(const {pic} of pickups) light?.cast('wick',32,38,()=>({x:pic.x,y:pic.y+19,visible:pic.visible}));
  for(const {pic} of presses) light?.cast('press',72,30,()=>({x:pic.x,y:pic.y+15,rotation:pic.rotation}),true);
  const shots=new Map<string,Sprite>();
  // A single paper chip texture is multiplied by the emitter's vertex colours.
  const chip = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAKUlEQVQoU2NgQAL/oQBZDA5gklgVoUvCAF5JGCCsAJ8peN2BIgkD2CQBM1afYR2Da3IAAAAASUVORK5CYII=';
  const tex = game.scope.use(await game.browser.loadTexture(chip));
  const vents = (level.vents ?? []).map(spawn => {
    const vent = hangVent(game, wing, world, spawn, tex, state.elapsed);
    light?.cast('vent',48,38,()=>({x:vent.body.x,y:vent.body.y+19,facing:spawn.dir,rotation:vent.body.rotation}));
    return vent;
  });
  if (vents.length) world.setChildIndex(actors, world.numChildren - 1);
  const paper = game.scope.use(createParticleEmitter({texture:tex,rate:0,running:false,maxParticles:120,
    lifetime:[0.35,0.84],speed:[40,152],angle:[195,345],gravity:{x:0,y:250},drag:0.4,size:{width:6,height:4},
    spin:[-310,310],startColor:0xe98a52,endColor:0x5a2c27,endScale:0.35,endAlpha:0}));
  world.addChild(paper.display);
  const sparkTexture=game.scope.use(await game.browser.loadTexture(wing.asset('spark')));
  const sparks = game.scope.use(createParticleEmitter({texture:sparkTexture,rate:0,running:false,maxParticles:120,
    lifetime:[0.16,0.42],speed:[55,160],angle:[195,347],gravity:{x:0,y:85},size:{width:5,height:2},
    startColor:0xffda76,endColor:0xf5a04e,endAlpha:0,endScale:0.2,blendMode:'add'}));
  world.addChild(sparks.display);
  const paperSlot = ultimateOf(heroOf(state.heroId).ultimateId).confetti;
  const paperTexture = wing.asset(paperSlot);
  const perforated=game.scope.use(await game.browser.loadTexture(paperTexture));
  const shreds=new Map<string,ReturnType<typeof createParticleEmitter>>();
  function shred(x:number,y:number,kind:string) {
    const calm=game.reducedMotion, key=kind+(calm?'/calm':'');
    let emitter=shreds.get(key);
    if(!emitter) {
      // An ultimate can deal the final blow to the boss as well as an ordinary puppet.
      const ink = (enemyOf(kind) ?? enemyOf(bossOf(kind).minionKind)).paperInk;
      emitter=game.scope.use(createParticleEmitter({texture:perforated,rate:0,running:false,maxParticles:72,
        lifetime:[1.04,1.32],speed:calm?[16,36]:[88,240],angle:[190,350],gravity:{x:calm?0:18,y:calm?80:270},
        drag:.65,size:{width:19,height:11},spin:calm?[-16,16]:[-250,290],startColor:ink,endColor:0x9d673d,endAlpha:0,endScale:.57}));
      world.addChild(emitter.display);shreds.set(key,emitter);
    }
    emitter.x=x;emitter.y=y;emitter.burst(trioMotion(calm).chips);
  }
  function burst(x:number,y:number,shreds:boolean,count:number) {
    if (game.reducedMotion) return;
    const emitter=shreds?paper:sparks;
    emitter.x=x; emitter.y=y; emitter.burst(count);
  }
  // Bake the immutable engine tile properties once; keep swept collisions allocation-free.
  const materials=level.map.map((line,row)=>Array.from(line,(_,col)=>tiles.tileAt('stage',col,row)?.properties.material));
  function query(col:number,row:number): '.'|'#'|'=' {
    const value=materials[row]?.[col];
    return value==='#'||value==='=' ? value : '.';
  }
  function update(dt:number,pressingDown:boolean) {
    const t=state.elapsed;
    if(alley){
      // The darker workshop cloth comes into the light near the final tassel.
      const blend=Math.max(0,Math.min(1,(state.player.x-level.goal.x+210)/120));
      alley.alpha=blend*blend*(3-2*blend);
    }
    if(dawn && stitches && state.boss?.intent==='dead'){
      dawn.alpha=Math.min(1,dawn.alpha+dt*1.4);
      stitches.alpha=Math.min(1,stitches.alpha+dt*1.8);
    }
    const delta=state.player.facing*lead-look;
    look+=Math.sign(delta)*Math.min(Math.abs(delta),2*lead*dt/turnTime);
    camera.update(dt);
    const view=camera.snapshot().view;
    tiles.cull(view);
    moon?.(view.x);
    glow.alpha=game.reducedMotion ? .84 : .84+Math.sin(t*2.4)*.1;
    for (const {pic,light,wick,phase} of pickups) {
      light.visible=pic.visible=!state.pickedIds.includes(wick.id) && (wick.id!==seam?.wickId || state.secretRouteId===seam.id);
      if(!pic.visible) continue;
      light.y=pic.y=wick.y+Math.sin(t*3.3+phase)*3; pic.rotation=Math.sin(t*2.1+phase)*4;
      light.alpha=game.reducedMotion ? .85 : .8+.2*Math.sin(t*4.1+phase);
    }
    goal.rotation=Math.sin(t*2.3)*1.2;
    lift=thread?.update(pressingDown) ?? 0;
    if(flap && seam) {
      const open=state.secretRouteId===seam.id;
      const amount=dt===0 || game.reducedMotion ? 1 : 1-Math.exp(-(lift?17:9)*dt);
      const width=open ? 0.25 : 1;
      flap.scaleX+=(width-flap.scaleX)*amount;
      flap.x+=(seam.entry.x+seam.entry.width*(open ? 0.88 : 0.5)-flap.x)*amount;
      flap.alpha=open ? 0.45 : 0.9;
    }
    for(const vent of vents) vent.update(t,dt,state.player.x);
    for(const {spawn,pic} of decks) pic.x=shuttleAt(spawn,t).x;
    for(const press of presses) {
      const {spawn,pic,warn,strands}=press, plate=pressAt(spawn,t);
      const warning=plate.phase==='warn', nearby=Math.abs(state.player.x-spawn.x)<W*.42;
      pic.y=plate.bottom-plate.height/2;
      pic.rotation=warning && !game.reducedMotion ? Math.sin(plate.progress*Math.PI*6)*plate.progress*2 : 0;
      strands.scaleY=Math.max(1,plate.bottom-plate.height-strands.y+2);
      warn.alpha=warning ? .45+.55*plate.progress : plate.phase==='drop' || plate.phase==='hold' ? .94 : .14;
      if(nearby && press.phase!==plate.phase) {
        if(warning) game.sfx.play('warning');
        if(plate.phase==='hold') {game.sfx.play('land');burst(spawn.x,spawn.y-2,false,8);}
      }
      press.phase=plate.phase;
    }
    const visible=new Set(state.projectiles.map(shot=>shot.id));
    for(const [id,pic] of shots) if(!visible.has(id)){game.remove(pic);shots.delete(id);}
    for(const shot of state.projectiles) {
      let pic=shots.get(shot.id);
      if(!pic) {
        const owner=state.foes.find(foe=>foe.id===shot.ownerId)!;
        pic=wing.slot2d('seed-' + enemyOf(owner.kind).shotSlot!.slice('seed-'.length),{...stageArt,width:24,height:15,layer:actors});
        shots.set(shot.id,pic);
      }
      pic.x=shot.x;pic.y=shot.y;pic.scaleX=shot.facing;pic.rotation=7*Math.sin(t*20);
    }
    if(paper.alive) paper.update(dt);
    if(sparks.alive) sparks.update(dt);
    for(const emitter of shreds.values()) if(emitter.alive) emitter.update(dt);
  }
  return {world,view,far,at,rims,actors,camera,anchor,goal,presses,light,query,update,burst,shred,
    thread, liftPose:()=>lift, releaseThread:()=>thread?.release()};
}

export type StageWorld=Awaited<ReturnType<typeof hangStage>>;
