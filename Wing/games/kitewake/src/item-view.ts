import {createGeometry3D,createUnlitMaterial3D,Mesh3D,type Play3DGame,type PlayThing3D} from '@egret/3d';
import type {WingContext} from '@egret/wing/runtime';
import type {RaceState} from './state.ts';
import type {RaceData} from './defaults.ts';
import {sampleCourse,type Course} from './course.ts';
import {itemBoxLayout,itemPosition,type ActiveTool} from './items.ts';
import {defineModel} from './kit/model3d.ts';

const itemViewBamboo=0xf1bd6c,itemViewWood=0x854835,itemViewRed=0xeb6044,blue=0x64b7bc,ivory=0xffe9b4,itemViewInk=0x292d46,bronze=0xcb8858;
const basket=defineModel('crate-knot',m=>{
  const foot=m.box(1.02,.14,.88,itemViewWood,{bevel:.05}).ground().name('woven-foot');
  for(const x of [-.41,0,.41]){
    const rib=m.box(.11,.83,.12,itemViewBamboo,{bevel:.018}).on(foot,{x,z:.35}).sink(.045).name('cane-rib');
    m.mirror('z',rib);
  }
  const bands=m.row(3,[0,.25,0],()=>m.box(1.06,.075,.84,0xc78a48,{bevel:.032}).at(0,.51,0).name('basket-hoop'));
  const lid=m.box(1.11,.12,.92,itemViewBamboo,{bevel:.045}).at(0,.93,0).name('woven-lid');
  m.box(.17,.07,.94,itemViewRed).on(lid).sink(.025).name('girdle');
  const knot=m.ball(.14,itemViewRed,0).on(lid).sink(.05).name('crown-knot');
  m.wedge(.35,.27,.12,ivory).beside(knot,'front').sink(.045).glow().name('sealed-tally');
  m.box(.42,.34,.08,blue,{bevel:.035}).beside(bands,'front').sink(.02).glow().name('silk-token');
});
const models={
  crackle:defineModel('tool-crackle',m=>{
    const stick=m.taper(.058,.10,1.05,itemViewBamboo,7).turn(87,0,0).ground(.08).name('lacquer-stem');
    for(const z of [-.30,0,.30])m.wedge(.33,.23,.17,itemViewRed).on(stick,{z}).sink(.035).name('folding-clapper');
  }),
  ink:defineModel('tool-ink',m=>{
    const dish=m.taper(.39,.49,.16,0x65959c,12).ground().name('celadon-wheel');
    const rim=m.prism(.45,.06,0xa6ccbe,12).on(dish).sink(.025).name('glazed-lip');
    m.prism(.33,.025,itemViewInk,10).on(rim,{x:.055}).sink(.01).name('ink-pool');
  }),
  whorl:defineModel('tool-whorl',m=>{
    const post=m.taper(.15,.09,.98,itemViewBamboo,8).ground().name('spindle');
    for(const flip of [0,Math.PI]){
      const line=Array.from({length:10},(_,i)=>[Math.cos(i*.72+flip)*(.1+.022*i),.09+i*.088,Math.sin(i*.72+flip)*(.1+.022*i)] as [number,number,number]);
      m.tube(line,.078,flip?ivory:blue,4).name('twisted-silk');
    }
    m.prism(.19,.09,bronze,8).on(post).sink(.03).name('cap');
  }),
  seal:defineModel('tool-seal',m=>{
    const leaf=m.prism(.45,.07,0x4b92a9,6).turn(90,0,0).ground().name('six-sided-leaves');
    m.box(.055,.70,.035,ivory).beside(leaf,'front').sink(.01).name('hinge');
    const corner=m.wedge(.25,.26,.04,ivory).beside(leaf,'front',{x:.15,y:.08}).sink(.02).name('turned-page');
    m.mirror('x',corner);
  }),
  seeker:defineModel('tool-seeker',m=>{
    const pin=m.taper(.11,.07,.23,bronze,7).ground().name('plumb-bob');
    const body=m.box(.15,.09,1,itemViewWood,{bevel:.035}).on(pin).sink(.035).name('spine');
    const wing=m.extrude([[-.04,0],[.04,.60],[.72,-.31],[.33,-.15],[.18,-.42]],.045,itemViewRed).turn(90,0,0).on(body,{x:.31}).sink(.035).name('forked-wing');
    m.mirror('x',wing);
    m.box(.07,.045,.55,ivory).on(body).sink(.012).name('paper-crest');
  }),
  reed:defineModel('tool-reed',m=>{
    const bag=m.ball(.4,itemViewBamboo,1).scale(.78,1,1.13).ground().name('reed-bag');
    m.prism(.23,.10,itemViewRed,8).on(bag).sink(.10).name('orange-cord');
    m.prism(.115,.13,itemViewWood,8).on(bag).sink(.05).name('nozzle');
    const seam=m.box(.063,.38,.07,bronze).beside(bag,'front').sink(.06).name('woven-seam');
    m.mirror('z',seam);
  }),
  bobbin:defineModel('tool-bobbin',m=>{
    const boat=m.prism(.39,.18,0x903e4d,6).scale(1.75,1,.67).ground().name('wooden-shuttle');
    m.box(.27,.075,.29,itemViewBamboo,{bevel:.03}).on(boat).sink(.025).name('coiled-line');
    const end=m.box(.13,.14,.17,ivory).beside(boat,'right').sink(.055).name('line-pin');m.mirror('x',end);
  }),
  bell:defineModel('tool-bell',m=>{
    function crescent(cx:number,cy:number,r:number,colour:number){
      const pts=Array.from({length:11},(_,i)=>[cx+r*Math.cos(.55+i*.50),cy+r*Math.sin(.55+i*.50),0] as [number,number,number]);
      m.tube(pts,.057,colour,6).name('open-crescent');
    }
    crescent(-.11,.31,.24,bronze);crescent(.12,.21,.155,itemViewBamboo);
  }),
};
type Wing=WingContext<Play3DGame>;
type ToolId=keyof typeof models;
const deg=180/Math.PI;
const sizes:Record<ToolId,[number,number,number]>={
  crackle:[.35,.34,1.08],ink:[.98,.22,.98],whorl:[.74,1.04,.74],seal:[.84,.9,.12],
  seeker:[1.4,.32,1.02],reed:[.63,.86,.9],bobbin:[1.45,.23,.53],bell:[.76,.61,.12],
};
function makeTool(game:Play3DGame,wing:Wing,id:string){
  if(!(id in models))return null;
  const key=id as ToolId,[width,height,depth]=sizes[key];
  return wing.slot3d('tool-'+id,{width,height,depth,fallback:()=>models[key].add(game)});
}
/** Render the same unwrapped race coordinates as the physics step; Wing's view reflects world X once. */
export function createItemWorld(game:Play3DGame,wing:Wing,course:Course,data:RaceData){
  const boxes=itemBoxLayout(course,data).map((loc,i)=>{
    const p=sampleCourse(course,loc.station,loc.lane),thing=wing.slot3d('crate-knot',{width:1.11,height:1.2,depth:.94,fallback:()=>basket.add(game)});
    thing.x=-p.x;thing.z=p.z;thing.y=p.y+.16;thing.rotationY=-p.yaw*deg;
    return {p,thing,phase:i*1.07};
  });
  const tracked=new Map<string,{id:string;thing:PlayThing3D}>();
  const footprints=new Map<number,Mesh3D>();
  const points:number[]=[];
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12,b=(i+1)*Math.PI/12;
    points.push(0,0,0,Math.cos(a),0,Math.sin(a),Math.cos(b),0,Math.sin(b));
  }
  const circle=createGeometry3D({positions:points});
  const wire=createGeometry3D({positions:[-1,0,-.06,-1,0,.06,1,0,.06,-1,0,-.06,1,0,.06,1,0,-.06]});
  const puddle=createUnlitMaterial3D({color:0x25263c,side:'double',opacity:.88,alphaMode:'blend',depthWrite:false});
  const cord=createUnlitMaterial3D({color:0xffce77,side:'double'});
  function render(race:RaceState,hiddenRivals:readonly boolean[]){
    const world=race.items,used=new Set<string>(),marked=new Set<number>();
    boxes.forEach(({p,thing,phase},i)=>{
      thing.visible=!(world?.boxes[i]>0);
      thing.y=p.y+.16+.075*Math.sin(race.elapsedS*3.6+phase);thing.rotationY=-p.yaw*deg+10*Math.sin(race.elapsedS*1.7+phase);
    });
    function show(key:string,id:string,x:number,y:number,z:number,yaw:number,scale=1,visible=true){
      used.add(key);
      let e=tracked.get(key);
      if(e?.id!==id){
        if(e)game.remove(e.thing);
        const art=data.items.find(row=>row.id===id)?.art;
        const thing=makeTool(game,wing,art);if(!thing)return;
        e={id,thing};tracked.set(key,e);
      }
      // Keep the same meshes resident. A released projectile has its own visibility.
      e.thing.visible=visible;
      e.thing.x=-x;e.thing.y=y;e.thing.z=z;e.thing.rotationY=-yaw*deg;e.thing.scale=scale;
    }
    function groundMark(t:ActiveTool,kind:string,x:number,y:number,z:number,yaw:number,radius:number){
      marked.add(t.serial);let mesh=footprints.get(t.serial);
      if(!mesh){
        mesh=new Mesh3D(kind==='ink'?circle:wire,kind==='ink'?puddle:cord);mesh.castShadow=false;
        game.scene.addChild(mesh);footprints.set(t.serial,mesh);
      }
      mesh.setScale(radius,1,kind==='ink'?radius:1);mesh.setRotation(0,-yaw,0);mesh.setPosition(-x,y+.08,z);
    }
    world?.active.forEach(t=>{
      const row=data.items.find(v=>v.id===t.id);if(!row)return;
      const p=itemPosition(course,t),y=row.effect==='homing'?Math.max(p.y+.95,(race.cars[t.target]?.y??p.y)+.8):
        p.y+(row.effect==='straight'?.40:row.effect==='lane'?.23:.09);
      show('field-'+t.serial,t.id,row.effect==='straight'?t.x:p.x,y,row.effect==='straight'?t.z:p.z,
        row.effect==='straight'?t.yaw:p.yaw+(row.effect==='lane'?t.age*8:0));
      if(row.effect==='ink'&&t.moved>=row.range-1e-6||row.effect==='tripwire'&&t.age>=row.delay)
        groundMark(t,row.effect,p.x,p.y,p.z,p.yaw,row.radius);
    });
    world?.seats.forEach((s,i)=>{
      const car=race.cars[i];
      if(car.finishMs!==null)return;
      if(s.heldItemId){
        const side=.79,back=.58;
        show('rack-'+i,s.heldItemId,
          car.x+side*Math.cos(car.yaw)-back*Math.sin(car.yaw),car.y+.73,
          car.z-side*Math.sin(car.yaw)-back*Math.cos(car.yaw),car.yaw,.75,!hiddenRivals[i]);
      }
      const tool=s.shieldS>0?(s.shieldId??data.items.find(row=>row.effect==='shield')?.id):
        s.decoyS>0?(s.decoyId??data.items.find(row=>row.effect==='decoy')?.id):
        s.boostS>0?(s.boostId??data.items.find(row=>row.effect==='boost')?.id):'';
      if(!tool)return;
      const angle=car.yaw+race.elapsedS*3.4;
      show('guard-'+i,tool,car.x+Math.sin(angle)*.96,car.y+.86,car.z+Math.cos(angle)*.96,angle,.75,!hiddenRivals[i]);
    });
    for(const [key,e] of tracked)if(!used.has(key)){game.remove(e.thing);tracked.delete(key);}
    for(const [key,m] of footprints)if(!marked.has(key)){m.removeFromParent();footprints.delete(key);}
  }
  return {render,dispose(){
    for(const b of boxes)game.remove(b.thing);
    for(const e of tracked.values())game.remove(e.thing);
    for(const m of footprints.values())m.removeFromParent();
    circle.dispose();wire.dispose();puddle.dispose();cord.dispose();
  }};
}
