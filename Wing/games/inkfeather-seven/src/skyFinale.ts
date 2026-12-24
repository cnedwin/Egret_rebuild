import { createGeometry3D, createStandardMaterial3D, createUnlitMaterial3D, InstancedMesh3D, mat4Compose, Mesh3D, Texture3D } from '@egret/3d';
import type { Game, Wing } from './data.ts';
import type { Run } from './state.ts';
import { advanceFinale, finaleFrame, smooth, type FinaleTiming } from './finaleRules.ts';

import { firstPaintedRow, lightSpill, prepareSkyMark } from './skyMark.ts';

type InkRow = { mesh: InstancedMesh3D; at: number };
const lerp = (a:number,b:number,t:number) => a+(b-a)*t;

export function skyFinale(g:Game,w:Wing,run:Run,rows:InkRow[],cue:FinaleTiming,clearBattle:()=>void,finish:()=>void) {
  const scope=w.scenes.scope;
  let mark: Awaited<ReturnType<typeof prepareSkyMark>> | undefined;
  void prepareSkyMark(w).then(result => { if (!scope.signal.aborted) mark = result; });
  const camera=g.camera, node=camera.node;
  g.follow();
  node.updateWorldMatrix();
  const old=node.matrixWorld.slice(), start=[camera.x,camera.y,camera.z];
  const forward=[-old[8],-old[9],-old[10]];
  let time=0, released=false, lit=false, closing=false, completed=false;
  let sheet:ReturnType<typeof printLayer>, seven:ReturnType<typeof printLayer>, spill:ReturnType<typeof printLayer>;
  let finishedPrint:ReturnType<typeof printLayer> | undefined;
  const connections: ReturnType<typeof printLayer>[] = [];
  let screenPosition:(u:number,v:number,depth?:number)=>number[];
  let paths: ReturnType<typeof flightPaths> | undefined;
  const inkPages = new Set(rows.map(row => row.mesh));
  const crowded = Math.min(1,rows.length/1200);
  let inkVisible = true, canContinue = false;
  const veil=g.rect(g.screen.x+g.screen.width/2,g.screen.y+g.screen.height/2,
    g.screen.width+4,g.screen.height+4,0xf2f5f0,g.ui);
  veil.alpha=0;veil.touchEnabled=false;
  const skip=()=>{
    if(!canContinue || completed) return;
    completed=true;
    finish();
  };
  // It stands below the mark, whatever the window's shape: see `above` in `release`.
  const button=w.ui.button(w.text('islandScroll'),{role:'primary',width:242,
    x:g.safe.x+g.safe.width-146,y:g.safe.y+g.safe.height-44,size:24},()=>{g.sfx.play('tap');skip();});
  button.sprite.visible=false;

  // Freeze the raised camera before laying out ink. The normal camera tilts
  // to the mountain sky; reduced motion keeps the exact last battle framing.
  function frameCamera(s:number) {
    camera.x=start[0]; camera.y=start[1]+4.1*s; camera.z=start[2]+8.4*s;
    camera.lookAt(camera.x+forward[0]*16,camera.y+lerp(forward[1]*16,5.5,s),camera.z+forward[2]*16);
  }
  function texture(pixels:ImageData,name:string) {
    return scope.use(new Texture3D({width:pixels.width,height:pixels.height,data:new Uint8Array(pixels.data.buffer)},{
      name,colorSpace:'srgb',flipY:false,mipmaps:true,minFilter:'linear',magFilter:'linear'}));
  }
  function printLayer(map:Texture3D,name:string,order:number,left=0,right=1,bottom=1,emitting=false) {
    const positions=[...screenPosition(left,0),...screenPosition(right,0),
      ...screenPosition(right,bottom),...screenPosition(left,bottom)];
    const geom=scope.use(createGeometry3D({positions,indices:[0,2,1,0,3,2],
      uvs:[left,0,right,0,right,bottom,left,bottom]}));
    const options = {map,fog:false,side:'double',alphaMode:'blend',depthWrite:false,depthTest:false,opacity:0} as const;
    // The original alpha is the emitter aperture. Light energy exceeds the scene's HDR bloom threshold.
    const material = scope.use(emitting ? createStandardMaterial3D({...options,color:0x000000,
      emissive:[.066,.68,.50],roughness:1,environmentIntensity:0}) : createUnlitMaterial3D(options));
    const mesh=new Mesh3D(geom,material);
    mesh.name=name;mesh.renderOrder=order;mesh.castShadow=mesh.receiveShadow=mesh.pickable=false;
    g.scene.addChild(mesh);
    scope.use({dispose(){mesh.removeFromParent();}});
    return material;
  }
  function release(image: NonNullable<typeof mark>) {
    const {width,height} = image.ink;
    released=true;
    clearBattle();
    const post=g.app.renderer.postProcess;
    const oldSaturation=post.saturation, oldThreshold=post.bloomThreshold;
    post.saturation=.93;
    post.bloomThreshold=.51;
    scope.use({dispose(){ post.saturation=oldSaturation; post.bloomThreshold=oldThreshold; }});
    g.sfx.play('finaleBreath');
    node.updateViewMatrices();
    const m=node.matrixWorld.slice(), proj=node.projectionMatrix;
    const halfX=1/proj[0], halfY=1/proj[5], aspect=halfX/halfY;
    // The mark takes 76% of the height and stands a little above the middle, which leaves its foot to the button.
    const tall=.76, above=.13;
    const extent=Math.min(.88,tall*width/(height*aspect));
    screenPosition=(u,v,d=9)=>{
      const x=(2*u-1)*extent*d*halfX;
      // Vertical and horizontal limits frame the entire mark on both landscape aspect ratios.
      const y=(above+(1-2*v)*extent*height/width*aspect)*d*halfY;
      return [m[12]+x*m[0]+y*m[4]-d*m[8],m[13]+x*m[1]+y*m[5]-d*m[9],m[14]+x*m[2]+y*m[6]-d*m[10]];
    };
    sheet=printLayer(texture(image.ink,'stacked ink'),'EGRET ENGINE · ink',10);
    if (image.full) finishedPrint=printLayer(texture(image.full,'stacked primary'),'Egret · held impression',10);
    if (image.teal) {
      const links=texture(image.teal,'stacked teal');
      // The digit occupies the otherwise empty bottom of the teal layer. Reserve that row
      // for the independently exposed digit and reveal the original network from left to right.
      const bottom=firstPaintedRow(image.seven);
      for(let i=0;i<10;i++) connections.push(printLayer(links,'Egret · neural links',11,i/10,(i+1)/10,bottom));
    }
    spill=printLayer(texture(lightSpill(image.seven),'light in the air'),'7 · light spill',12);
    seven=printLayer(texture(image.seven,'stacked seven'),'7 · last light',13,0,1,1,true);
  }
  function flightPaths() {
    const pigment=mark!.ink, {width,height}=pigment;
    const points:{u:number;v:number}[]=[];
    for(let y=2;y<height;y+=5) for(let col=1;col<width;col+=5) {
      if(pigment.data[(y*width+col)*4+3]>150) points.push({u:col/width,v:y/height});
    }
    return run.marks.map((mark,i)=>{
      const h=((i+.5)*.61803398875)%1;
      const p=points[Math.min(points.length-1,Math.floor(h*points.length))];
      const wave=mark.angle+(i%13)*.41, lag=((i*.754877666)%1)*.30;
      // Each bank contributes to a coherent curl, leaving negative space
      // between streams until they fan into the ordinary printed letters.
      const strand=(Math.floor((mark.x+mark.z)*.31)%4+4)%4;
      const gather=screenPosition(p.u*1.34-.17,
        .63+.34*strand+.48*Math.sin(5.2*p.u+.7*strand)+.065*Math.sin(wave),10.1+.49*strand);
      const bend=Math.min(3.8,Math.hypot(gather[0]-mark.x,gather[2]-mark.z)*.17);
      return {end:screenPosition(p.u,p.v),gather,lag,bend,dx:bend*Math.cos(wave),dz:bend*Math.sin(wave)};
    });
  }
  const pos=[0,0,0], rotation=[0,0,0,1], scale=[1,1,1], matrix=new Float32Array(16);
  function lift({rise,join,wash}:ReturnType<typeof finaleFrame>) {
    paths ??= flightPaths();
    for (let i=0;i<rows.length;i++) {
      const mark=run.marks[i], path=paths[i], slot=rows[i];
      const a=smooth((rise-path.lag)/(1-path.lag)), arc=Math.sin(Math.PI*a);
      const {gather,end,bend}=path;
      const startY=.012+.0004*(i%7);
      pos[0]=lerp(lerp(mark.x,gather[0],a)+arc*path.dx,end[0],join);
      pos[1]=lerp(lerp(startY,gather[1],a)+arc*(.7+bend),end[1],join);
      pos[2]=lerp(lerp(mark.z,gather[2],a)+arc*path.dz,end[2],join);
      const pitch=a*Math.PI*.25, yaw=mark.angle*.5*(1-a);
      rotation[0]=Math.sin(pitch)*Math.cos(yaw);rotation[1]=Math.cos(pitch)*Math.sin(yaw);
      rotation[2]=-Math.sin(pitch)*Math.sin(yaw);rotation[3]=Math.cos(pitch)*Math.cos(yaw);
      scale[0]=lerp(mark.radius,.10,a)+arc*.24;
      scale[2]=lerp(mark.radius,.045,a)*(1-arc*.52);
      mat4Compose(matrix,pos,rotation,scale);
      slot.mesh.instanceMatrices.set(matrix,slot.at*16);
      const colors=slot.mesh.instanceColors;
      if(colors) {
        // Fine, dilute bristles separate the many overlapping prints when a
        // busy run lifts. The original saturated ground ink starts unchanged.
        colors[slot.at*4+3]=wash*(.81+(i%5)*.04)*(1-arc*.50*crowded);
      }
    }
    for (const page of inkPages) page.instanceVersion++;
  }
  return (dt:number)=>{
    if(completed || !mark) return;
    // Combat fast-forward ends with the final strike. The preview and the
    // player both see the physical lift, gathering, last light and paper close.
    time=advanceFinale(cue,time,dt);
    const calm=Boolean(w.settings.values.calm || g.reducedMotion);
    const frame=finaleFrame(cue,time,calm);
    if(!released) {
      if(!calm) frameCamera(frame.camera);
      if(frame.released) release(mark);
    }
    if(released) {
      if(inkVisible !== frame.flyInk) {
        inkVisible = frame.flyInk;
        for(const mesh of inkPages) mesh.visible=inkVisible;
      }
      if(frame.flyInk) lift(frame);
      const holdOriginal=!!finishedPrint && frame.light===1;
      if(finishedPrint) finishedPrint.opacity=holdOriginal ? 1 : 0;
      sheet.opacity=holdOriginal ? 0 : frame.print;
      const network=(time-cue.print)/(cue.light-cue.print);
      for (const [i,layer] of connections.entries())
        layer.opacity = holdOriginal ? 0 : calm ? smooth(network) : smooth((network-i/connections.length*.70)/.30);
      spill.opacity=frame.light;
      seven.opacity=frame.light;
    }
    if(!lit && frame.lit) {
      lit=true;
      g.sfx.play('finaleSeven');
    }
    canContinue=frame.canContinue;
    if(canContinue) {
      if(!closing) { closing=true; button.sprite.visible=true; g.sfx.play('finalePaper'); }
      veil.alpha=frame.paper;
      if(frame.done || g.keys.pressed('enter','space','pad:a')) skip();
    }
    return { finaleSeconds:time, finaleInkRows:rows.length, finaleCamera:frame.camera,
      finaleGather:frame.join, finaleLight:frame.light };
  };
}
