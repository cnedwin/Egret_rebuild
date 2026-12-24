import {InstancedMesh3D,Object3D,Texture3D,createPlaneGeometry3D,createUnlitMaterial3D,setColor3D} from '@egret/3d';
import type {Play3DGame} from '@egret/3d';

// Light that fades to nothing before it ends. A small picture made in code, white in the middle and clear at the rim, is
// added to the street: the halo a lamp has in fog, the pool under it and its long reflection on wet boards. Every one of
// them is an instance of one mesh, so a whole quay of lamps, eyes and signals is a single draw, on a phone as well.
const SIZE=64;
function picture(){
  const data=new Uint8Array(SIZE*SIZE*4).fill(255);
  for(let j=0;j<SIZE;j++)for(let i=0;i<SIZE;i++){
    const u=(i+.5)/SIZE*2-1,v=(j+.5)/SIZE*2-1,square=u*u+v*v;
    // Bright at the source and long in the tail, as light is; the first factor brings it to nothing at the rim.
    data[(j*SIZE+i)*4+3]=square>=1?0:Math.round(255*(1-square)**2/(1+6*square));
  }
  return new Texture3D({width:SIZE,height:SIZE,data},{name:'soft-light',wrapS:'clamp',wrapT:'clamp'});
}
const pane=createPlaneGeometry3D({width:1,height:1});
const glow=createUnlitMaterial3D({map:picture(),alphaMode:'blend',blending:'additive',depthWrite:false,side:'double',fog:false});
const level=[-Math.SQRT1_2,0,0,Math.SQRT1_2];

export interface LightView {x:number;y:number;z:number;tx:number;ty:number;tz:number}
interface Flash {x:number;y:number;z:number;size:number;color:number;strength:number;life:number;age:number;flat:boolean}

// A phone starts without post-processing, and light is then added to finished screen colours instead of to the light of
// the scene, where the same amount is several times as bright. This share of it looks the same there.
const ON_SCREEN=.36;

export function softLights(game:Play3DGame,capacity=160){
  const mesh=new InstancedMesh3D(pane,glow,capacity);
  mesh.name='soft-lights';mesh.renderOrder=4;
  mesh.castShadow=mesh.receiveShadow=mesh.pickable=mesh.frustumCulled=false;
  game.scene.addChild(mesh);
  const eye=new Object3D(),toward=[0,0,0],tint=new Float32Array(3),at=[0,0,0],size=[1,1,1];
  const flashes:Flash[]=[];
  let used=0,focusX=0,focusZ=0,share=1;
  function put(x:number,y:number,z:number,w:number,h:number,color:number,strength:number,turn:ArrayLike<number>){
    if(used>=capacity||strength<=.004||w<=0)return;
    at[0]=x;at[1]=y;at[2]=z;size[0]=w;size[1]=h;
    mesh.setTransformAt(used,at,turn,size);
    setColor3D(tint,color);
    const power=strength*share;
    mesh.setColorAt(used,tint[0]*power,tint[1]*power,tint[2]*power);
    used++;
  }
  /** A glow round what shines, turned to the camera and set a little in front of it. */
  function halo(x:number,y:number,z:number,width:number,color:number,strength:number,front=.35){
    put(x+toward[0]*front,y+toward[1]*front,z+toward[2]*front,width,width,color,strength,eye.quaternion);
  }
  /** The light it throws on the boards. */
  function pool(x:number,z:number,width:number,color:number,strength:number,y=.058){put(x,y,z,width,width,color,strength,level);}
  /** What wet boards give back of it: narrow, and drawn out toward the camera. */
  function sheen(x:number,z:number,width:number,length:number,color:number,strength:number,y=.062){put(x,y,z+length*.26,width,length,color,strength,level);}
  return {
    halo,pool,sheen,
    /** Whether a lamp at this place can reach the picture at all. */
    near(x:number,z:number,range=27){return Math.hypot(x-focusX,z-focusZ)<range;},
    /** Starts a frame, for the camera that will draw it. */
    begin(view:LightView){
      used=0;focusX=view.tx;focusZ=view.tz;
      // A packaged game has no canvas and always adds light to light.
      const {renderer}=game.app;
      share='canvas' in renderer&&!renderer.postProcess.enabled?ON_SCREEN:1;
      const x=view.x-view.tx,y=view.y-view.ty,z=view.z-view.tz,far=Math.hypot(x,y,z)||1;
      toward[0]=x/far;toward[1]=y/far;toward[2]=z/far;
      eye.lookAt(x,y,z);
    },
    /** Light that is gone within `life` seconds: a shot, a spark, a stroke of the bell. */
    flash(x:number,y:number,z:number,width:number,color:number,strength:number,life:number,flat=false){
      flashes.push({x,y,z,size:width,color,strength,life,age:0,flat});
    },
    end(dt:number){
      for(let i=flashes.length-1;i>=0;i--){
        const f=flashes[i],left=1-f.age/f.life;
        if(left<=0){flashes.splice(i,1);continue;}
        const width=f.size*(1.1-.35*left),strength=f.strength*left*left;
        if(f.flat)pool(f.x,f.z,width,f.color,strength,f.y);else halo(f.x,f.y,f.z,width,f.color,strength);
        f.age+=dt;
      }
      mesh.count=used;mesh.visible=used>0;
    },
    dispose(){mesh.removeFromParent();}
  };
}
export type SoftLights=ReturnType<typeof softLights>;
