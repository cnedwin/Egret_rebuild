import {createTexturedGeometry2D,Mesh2D,type AssetLease,type PlayGame,type Sprite,type Texture} from '@egret/2d';
import type {Gem,Run} from '../state.ts';
import {effectTexture} from './effectTexture.ts';

// The upper atlas strip is a soft-edged ribbon. The lower half is a round light.
// One mesh carries every flying light and the selected trails behind the original gem skins.
export function starRiver(game:PlayGame,layer:Sprite,gemCap:number){
  const scope=game.scope,root=game.sprite(undefined,layer),capacity=gemCap+160;
  const xy=new Float32Array(capacity*8),uv=new Float32Array(capacity*8),color=new Float32Array(capacity*16);
  const indices=new Uint16Array(capacity*6);
  for(let i=0;i<capacity;i++){const j=i*4;indices.set([j,j+1,j+2,j,j+2,j+3],i*6);}
  let skin:AssetLease<Texture>|undefined,mesh:Mesh2D|undefined,count=0,vectorInk=false;
  const ready=effectTexture(game,32,64,brush=>{
    const strip=brush.createLinearGradient(0,0,0,32);
    strip.addColorStop(0,'#ffffff00');strip.addColorStop(.32,'#ffffff38');
    strip.addColorStop(.46,'#fffffff2');strip.addColorStop(.54,'#fff');
    strip.addColorStop(.68,'#ffffff38');strip.addColorStop(1,'#ffffff00');
    brush.fillStyle=strip;brush.fillRect(0,0,32,32);
    const glow=brush.createRadialGradient(16,48,0,16,48,15.5);
    glow.addColorStop(0,'#fff');glow.addColorStop(.17,'#ffffffed');
    glow.addColorStop(.34,'#ffffff7a');glow.addColorStop(.66,'#ffffff22');glow.addColorStop(1,'#ffffff00');
    brush.fillStyle=glow;brush.fillRect(0,32,32,32);
  }).then(lease=>{if(!lease)return;if(scope.state==='open')skin=scope.use(lease);else lease.release();});
  function quad(ax:number,ay:number,bx:number,by:number,nx:number,ny:number,wa:number,wb:number,warm:boolean,light:boolean,a:number,b:number){
    if(count>=capacity)return;
    const i=count*8,j=count*16,k=light?.51:.01,q=light?.99:.49;
    xy[i]=ax+wa*nx;xy[i+1]=ay+wa*ny;xy[i+2]=bx+wb*nx;xy[i+3]=by+wb*ny;
    xy[i+4]=bx-wb*nx;xy[i+5]=by-wb*ny;xy[i+6]=ax-wa*nx;xy[i+7]=ay-wa*ny;
    uv[i]=uv[i+6]=.01;uv[i+2]=uv[i+4]=.99;uv[i+1]=uv[i+3]=k;uv[i+5]=uv[i+7]=q;
    for(let n=0;n<4;n++){
      const v=j+4*n;color[v]=warm?1:.40;color[v+1]=warm?.82:1;color[v+2]=warm?.40:.88;
      color[v+3]=n===1||n===2?b:a;
    }
    count++;
  }
  function strand(ax:number,ay:number,bx:number,by:number,wa:number,wb:number,a:number,b:number,warm:boolean){
    const dx=bx-ax,dy=by-ay,len=Math.hypot(dx,dy);
    if(len<.5)return;
    if(skin)quad(ax,ay,bx,by,-dy/len,dx/len,wa,wb,warm,false,a,b);
    else root.graphics.lineStyle(wb*.64,warm?0xffd383:0x87ffdd,b*.75).moveTo(ax,ay).lineTo(bx,by).endFill();
  }
  return {ready,
    begin(){count=0;if(vectorInk){root.graphics.clear();vectorInk=false;}},
    star(run:Run,gem:Gem,withTrail:boolean){
      const f=gem.flight,x=gem.x,y=gem.y-3,warm=gem.value>=6;
      if(withTrail && f){
        const p=Math.min(1,f.elapsed/f.duration);
        // Sample the same cubic travel and sinusoidal bow used by flyStar, twice in its recent past.
        const dx=run.x-f.fromX,dy=run.y-f.fromY,d=Math.hypot(dx,dy)||1;
        const oldest=Math.max(0,p-.135/f.duration),middle=(oldest+p)*.5;
        const s0=oldest*oldest*(3-2*oldest),s1=middle*middle*(3-2*middle);
        const b0=Math.sin(Math.PI*oldest)*f.bend,b1=Math.sin(Math.PI*middle)*f.bend;
        const ax=f.fromX+dx*s0-dy/d*b0,ay=f.fromY+dy*s0+dx/d*b0-3;
        const mx=f.fromX+dx*s1-dy/d*b1,my=f.fromY+dy*s1+dx/d*b1-3;
        strand(ax,ay,mx,my,.4,1.9,.04,.52,warm);
        strand(mx,my,x,y,1.9,2.8,.52,.95,warm);
      }else if(withTrail && gem.pulling){
        const dx=run.x-x,dy=run.y-gem.y,d=Math.hypot(dx,dy)||1;
        strand(x-dx/d*13,y-dy/d*13,x,y,.45,2.0,.08,.75,warm);
      }
      const size=warm?15:11;
      if(skin)quad(x-size,y,x+size,y,0,1,size,size,warm,true,.92,.92);
      else{
        vectorInk=true;
        root.graphics.beginFill(warm?0xffdb8e:0x8bffe1,.25).drawCircle(x,y,size*.45).endFill();
      }
    },
    finish(){
      if(!skin)return;
      if(!count){if(mesh)mesh.visible=false;return;}
      const shape=createTexturedGeometry2D({positions:xy.subarray(0,count*8),uvs:uv.subarray(0,count*8),
        lightColors:color.subarray(0,count*16),indices:indices.subarray(0,count*6)});
      if(mesh)mesh.setContent(skin,shape);else mesh=root.addChild(scope.use(new Mesh2D(skin,shape)));
      mesh.visible=true;
    }
  };
}
