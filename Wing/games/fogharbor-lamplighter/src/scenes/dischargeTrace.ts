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
  // One piece of a line. `ax`…`by` are its ends, and the two normals tell how far its sides are from them.
  function piece(ax:number,ay:number,bx:number,by:number,nax:number,nay:number,nbx:number,nby:number,strength:number){
    const i=count*8,j=count++*16;
    colors[j+3]=colors[j+7]=colors[j+11]=colors[j+15]=strength;
    xy[i]=ax+nax;xy[i+1]=ay+nay;xy[i+2]=bx+nbx;xy[i+3]=by+nby;
    xy[i+4]=bx-nbx;xy[i+5]=by-nby;xy[i+6]=ax-nax;xy[i+7]=ay-nay;dirty=true;
  }
  const trace={ready,
    clear(){count=0;dirty=false;if(mesh)mesh.visible=false;if(vectorInk){layer.graphics.clear();vectorInk=false;}},
    fadeOlder(factor:number){
      for(let i=3;i<count*16;i+=4)colors[i]=Math.max(.13,colors[i]*factor);
      dirty=count>0;
    },
    line(ax:number,ay:number,bx:number,by:number,thickness:number){
      const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
      if(len<.01 || count>=capacity)return;
      if(!skin){
        vectorInk=true;
        layer.graphics.lineStyle(thickness,0x348f8b,.85).moveTo(ax,ay).lineTo(bx,by).endFill()
          .lineStyle(Math.max(.8,thickness*.34),0xeeffe4).moveTo(ax,ay).lineTo(bx,by).endFill();
      }
      const nx=-dy*thickness/(2*len),ny=dx*thickness/(2*len);
      piece(ax,ay,bx,by,nx,ny,nx,ny,1);
    },
    /** A line through several points, thin at both ends. Its pieces share their corners, so nothing opens at a bend. */
    path(points:readonly {x:number;y:number}[],thickness:number,strength:number){
      if(!skin){
        for(let i=1;i<points.length;i++)trace.line(points[i-1].x,points[i-1].y,points[i].x,points[i].y,thickness*.4);
        return;
      }
      let nx=0,ny=0;
      points.forEach((here,i)=>{
        const from=points[Math.max(0,i-1)],to=points[Math.min(points.length-1,i+1)];
        const end=!i || i===points.length-1,dx=to.x-from.x,dy=to.y-from.y,x=nx,y=ny;
        const half=thickness*(end?.12:.5)/(Math.hypot(dx,dy)||1);
        nx=-dy*half;ny=dx*half;
        if(i && count<capacity)piece(from.x,from.y,here.x,here.y,x,y,nx,ny,strength);
      });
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
  return trace;
}
