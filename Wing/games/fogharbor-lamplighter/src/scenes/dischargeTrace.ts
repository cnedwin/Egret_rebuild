import {createTexturedGeometry2D,Mesh2D,type AssetLease,type PlayGame,type Sprite,type Texture} from '@egret/2d';
import {effectTexture} from './effectTexture.ts';

// All branches in one cast share a strip of ink with a bright core and soft teal edges.
// Their real endpoints arrive over several ticks. Upload the accumulated line mesh once per changed frame.
export function dischargeTrace(game:PlayGame,layer:Sprite,capacity:number) {
  const scope=game.scope,xy=new Float32Array(capacity*8),uv=new Float32Array(capacity*8);
  const colors=new Float32Array(capacity*16).fill(1);
  const indices=new Uint16Array(capacity*6);
  for(let i=0;i<capacity;i++){
    uv.set([0,0,1,0,1,1,0,1],i*8);
    const k=i*4;indices.set([k,k+1,k+2,k,k+2,k+3],i*6);
  }
  let count=0,dirty=false,vectorInk=false,skin:AssetLease<Texture>|undefined,mesh:Mesh2D|undefined;
  const ready=effectTexture(game,4,32,brush=>{
    const tint=brush.createLinearGradient(0,0,0,32);
    for(const [position,color] of [[0,'#348f8b00'],[.18,'#348f8bba'],[.36,'#94f8e1ff'],
      [.45,'#fff5d1'],[.55,'#fff5d1'],[.64,'#94f8e1ff'],[.82,'#348f8bba'],[1,'#348f8b00']] as const){
      tint.addColorStop(position,color);
    }
    brush.fillStyle=tint;brush.fillRect(0,0,4,32);
  }).then(lease=>{
    if(!lease)return;
    if(scope.state==='open')skin=scope.use(lease);else lease.release();
  });
  return {ready,
    clear(){count=0;dirty=false;if(mesh)mesh.visible=false;if(vectorInk){layer.graphics.clear();vectorInk=false;}},
    fadeOlder(factor:number){
      for(let i=3;i<count*16;i+=4)colors[i]=Math.max(.13,colors[i]*factor);
      dirty=count>0;
    },
    line(ax:number,ay:number,bx:number,by:number,thickness:number,strength=1){
      const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
      if(len<.01 || count>=capacity)return;
      if(!skin){
        vectorInk=true;
        layer.graphics.lineStyle(thickness*.6,0x348f8b,.85*strength).moveTo(ax,ay).lineTo(bx,by).endFill()
          .lineStyle(Math.max(.8,thickness*.2),0xeeffe4,strength).moveTo(ax,ay).lineTo(bx,by).endFill();
      }
      const nx=-dy*thickness/(2*len),ny=dx*thickness/(2*len),i=count*8,j=count++*16;
      colors[j+3]=colors[j+7]=colors[j+11]=colors[j+15]=strength;
      xy[i]=ax+nx;xy[i+1]=ay+ny;xy[i+2]=bx+nx;xy[i+3]=by+ny;
      xy[i+4]=bx-nx;xy[i+5]=by-ny;xy[i+6]=ax-nx;xy[i+7]=ay-ny;dirty=true;
    },
    flush(){
      if(!skin || !dirty)return;
      if(vectorInk){layer.graphics.clear();vectorInk=false;}
      const geometry=createTexturedGeometry2D({positions:xy.subarray(0,count*8),uvs:uv.subarray(0,count*8),
        lightColors:colors.subarray(0,count*16),indices:indices.subarray(0,count*6)});
      if(mesh)mesh.setContent(skin,geometry);else mesh=layer.addChild(scope.use(new Mesh2D(skin,geometry)));
      mesh.visible=true;dirty=false;
    }
  };
}
