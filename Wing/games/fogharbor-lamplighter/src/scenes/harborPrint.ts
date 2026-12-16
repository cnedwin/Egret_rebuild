import { Bitmap, type PlayGame, type Sprite } from '@egret/2d';
import { effectTexture } from './effectTexture.ts';

export type Brush = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// One baked impression per scene, even where a whole row of lights shares it.
// Make parents synchronously so completion order never changes the depth of a print.
export async function print(game:PlayGame, nodes:Sprite[], width:number, height:number,
  draw:(c:Brush)=>void, x=0,y=0, fallback?:(node:Sprite)=>void) {
  const scope=game.scope;
  const lease=await effectTexture(game,width,height,draw);
  if(scope.state!=='open'){lease?.release();return;}
  if(!lease){if(fallback)nodes.forEach(fallback);return;}
  scope.use(lease);
  for(const node of nodes){
    const image=node.addChild(scope.use(new Bitmap(lease)));
    image.x=x;image.y=y;
  }
}

export function shape(c:Brush,color:string,...p:number[]) {
  c.fillStyle=color;c.beginPath();c.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.closePath();c.fill();
}

export function stroke(c:Brush,color:string,width:number,...p:number[]) {
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();c.moveTo(p[0],p[1]);
  for(let i=2;i<p.length;i+=2)c.lineTo(p[i],p[i+1]);
  c.stroke();
}

export function glow(c:Brush,x:number,y:number,r:number,tint:string) {
  const shine=c.createRadialGradient(x,y,0,x,y,r);
  shine.addColorStop(0,tint);shine.addColorStop(1,tint.slice(0,7)+'00');
  c.fillStyle=shine;c.fillRect(x-r,y-r,r*2,r*2);
}

// Broken columns of light, more widely scattered towards the viewer.
export function reflection(c:Brush,x:number,y:number,depth:number,span:number,tint:string) {
  c.save();c.fillStyle=tint;
  for(let i=0;i<34;i++){
    const t=i/34, w=span*(.26+.2*Math.cos(i*7.8))*(1+t);
    c.globalAlpha=(1-t)*(.33+.24*Math.sin(i*5.2));
    c.fillRect(x-w/2+Math.sin(i*21+x)*span*(.14+t*.42),y+t*depth,w,1+i%3*.52);
  }
  c.restore();
}
