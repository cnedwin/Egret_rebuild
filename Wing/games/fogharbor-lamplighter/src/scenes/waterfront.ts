import type { PlayGame, Sprite } from '@egret/2d';
import { glow, print, reflection, shape, stroke, type Brush } from './harborPrint.ts';
import { sightOf } from './sight.ts';

const span=800;
const ink='#061825',copper='#ce8344',gold='#ffe0a0';

function lantern(c:Brush,x:number,y:number,s:number){
  glow(c,x,y,s*5,'#ff9d315c');
  c.fillStyle='#bd4a20';c.fillRect(x-s,y-s,s*2,s*2.5);
  c.fillStyle='#ffb449';c.fillRect(x-s*.75,y-s,s*1.5,s*2);
  c.fillStyle=gold;c.fillRect(x-s*.35,y-s,s*.65,s*1.8);
  stroke(c,copper,1,x,y+s*1.5,x,y+s*2.3);
}

function quay(c:Brush,dock:boolean){
  const sky=c.createLinearGradient(0,0,0,266);
  sky.addColorStop(0,'#04111cec');sky.addColorStop(.44,dock?'#293951d9':'#124459dd');
  sky.addColorStop(.55,'#081f32eb');sky.addColorStop(1,'#12304600');
  c.fillStyle=sky;c.fillRect(0,0,span,266);
  // Rooflines behind the wharf, high windows and the tide gauge tower.
  for(let i=0;i<24;i++){
    const x=i*35,y=62+29*Math.cos(i*1.4);
    c.fillStyle='#123040';c.fillRect(x,y,36,139-y);
    shape(c,'#102c3c',x-5,y+3,x+13,y-12,x+23,y-10,x+40,y+3);
    for(let j=0;j<3;j++){
      c.fillStyle=(i+j)%3?'#c0ab7c55':'#ffb65688';
      c.fillRect(x+5+j*8,y+6,3,5);
    }
  }
  for(const [x,y,w] of [[50,85,83],[165,110,126],[335,91,97],[548,116,73],[689,77,112],[763,98,70]]){
    c.fillStyle=ink;c.fillRect(x-w*.44,y,w*.88,149-y);
    for(let k=0;k<3;k++){
      const h=y-k*15,b=w*(.55-k*.115);
      c.fillRect(x-b*.48,h-10,b*.96,11);
      shape(c,ink,x-b,h-4,x-b*.68,h-3,x-6,h-15,x+6,h-15,x+b*.68,h-3,x+b,h-4,x+b*.72,h+4,x-b*.72,h+4);
      stroke(c,'#509098',1,x-b,h-4,x-b*.7,h-3,x-6,h-15,x+6,h-15,x+b*.7,h-3,x+b,h-4);
      stroke(c,copper,1,x-b*.69,h+4,x+b*.69,h+4);
      for(let a=-2;a<=2;a++){
        c.fillStyle=a%2?'#ef9b4e':'#ffd686';c.fillRect(x+a*b*.17-1.5,h+5,3,6);
      }
    }
    stroke(c,ink,2,x,y-45,x,y-57);
    for(const d of [-1,1])lantern(c,x+d*w*.34,y+15,3);
    reflection(c,x,151,72,w*.6,'#e99044');
  }
  for(const x of [253,473,602]){
    stroke(c,ink,3,x,144,x,58);
    stroke(c,ink,1.5,x-42,137,x,61,x+60,142);
    shape(c,dock?'#4d3841':'#653b32',x-4,70,x-5,121,x-35,126,x-30,91);
    for(let i=0;i<4;i++)stroke(c,'#b36d47',1,x-4,81+11*i,x-30,92+10*i);
    shape(c,ink,x-59,128,x+65,125,x+44,145,x-39,144);
    stroke(c,copper,1.5,x-58,128,x+60,125);
    lantern(c,x+27,118,4);
    reflection(c,x+27,149,97,42,'#fac472');
  }
  for(let i=0;i<5;i++){
    const x=160*i;
    c.fillStyle=ink;c.fillRect(x-3,96,6,60);
    for(let k=0;k<8;k++){
      const arc=(t:number)=>99+Math.sin(t*Math.PI/8)*17;
      stroke(c,ink,1.8,x+k*20,arc(k),x+k*20+20,arc(k+1));
      if(k%2)lantern(c,x+k*20,arc(k)+4,2.8);
    }
    c.fillStyle=ink;c.fillRect(x,139,160,4);
    reflection(c,x+60,149,62,35,'#ffaf54');
  }
  for(let i=0;i<200;i++){
    c.fillStyle=i%3?'#6cc2c738':'#9de6dd66';
    c.fillRect((i*127)%span,146+(i*37)%91,3+i%19,1);
  }
}

function moorings(c:Brush){
  const sea=c.createLinearGradient(0,0,0,184);
  sea.addColorStop(0,'#03233d00');sea.addColorStop(.62,'#041f31ce');sea.addColorStop(1,'#04111bf2');
  c.fillStyle=sea;c.fillRect(0,0,span,184);
  for(let i=0;i<160;i++){
    c.fillStyle=i%6?'#43868e63':'#b6e6da7d';
    c.fillRect((i*163)%span,32+i*41%150,3+i%29,1.2);
  }
  for(let i=0;i<5;i++){
    const x=i*160,y=77+13*Math.sin(i*4);
    for(const dy of [0,5]){
      c.beginPath();c.moveTo(x,y+dy);c.quadraticCurveTo(x+80,149+dy,x+160,77+13*Math.sin((i+1)%5*4)+dy);
      c.lineWidth=dy?2:5;c.strokeStyle=dy?'#8d714c':ink;c.stroke();
    }
    c.fillStyle=ink;c.fillRect(x-10,54,20,91);
    stroke(c,'#5f4c34',3,x+6,55,x+6,142);
    for(let j=0;j<5;j++)stroke(c,'#96734c',2,x-11,65+4*j,x+11,61+4*j);
    stroke(c,'#906034',4,x-10,54,x+35,54);
    stroke(c,ink,2,x+30,54,x+30,63);
    lantern(c,x+30,72,7);
    reflection(c,x+30,94,90,53,'#ffc168');
    stroke(c,'#b1eff2ac',1,x-22,144,x,146,x+22,144);
  }
}

// The opening bank is framed by a lit waterfront and a low rope rail. They
// follow the actual receding shore, leaving the old compass and all posts in place.
export function waterfront(game:PlayGame,layer:Sprite,dock:boolean,scope:PlayGame['scope']){
  const top=game.sprite(undefined,layer),bottom=game.sprite(undefined,layer);
  // Five lengths of quay reach past the last tide on the longest phone. Every other one is mirrored, so they join.
  const tiles=(side:Sprite)=>[-2,-1,0,1,2].map(i=>{
    const tile=game.sprite(undefined,side);
    tile.x=i*span+(i%2?span/2:-span/2);tile.scaleX=i%2?-1:1;
    return tile;
  });
  const north=tiles(top),south=tiles(bottom);
  const ready=Promise.all([print(game,scope,north,span,266,c=>quay(c,dock)),print(game,scope,south,span,184,moorings)]);
  return {ready,update(halfHeight:number,time:number){
    const sea=sightOf(game);
    top.y=-halfHeight;bottom.y=halfHeight-184;
    top.visible=sea.top<top.y+266;bottom.visible=sea.bottom>bottom.y;
    for(let i=0;i<north.length;i++){
      const mid=(i-2)*span;
      north[i].visible=south[i].visible=mid+span/2>sea.left && mid-span/2<sea.right;
    }
    const glint=game.reducedMotion?0:Math.sin(time*1.45);
    top.alpha=.78+glint*.025;bottom.alpha=.73-glint*.035;
  }};
}
