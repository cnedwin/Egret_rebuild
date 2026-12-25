import type { Graphics, PlayGame, Sprite } from '@egret/2d';

const ink=0x491b1c, vermilion=0x982b20, gold=0xe79b44, light=0xffdc8c;

// Open scrolls. Only the outline is cut: the back lamp remains visible
// through the almond shaped centres and the gaps between each pair of leaves.
function cloud(g:Graphics,x:number,y:number,d:number,r:number) {
  for(const [w,c] of [[3.7,ink],[1.45,gold]]){
    g.lineStyle(w,c).moveTo(x,y).lineTo(x+d*r*.54,y+1)
      .lineTo(x+d*r*1.16,y+r*.66).lineTo(x+d*r*1.64,y+r*.63)
      .lineTo(x+d*r*1.84,y+r*.25).lineTo(x+d*r*1.6,y-r*.1)
      .lineTo(x+d*r*1.28,y).lineTo(x+d*r*1.42,y+r*.33);
  }
}

// The hanging valance stops below the contact edge. No decorative shape
// extends the ledge, closes a jump gap, or changes a cell of the tile query.
export function scallopedStage(game:PlayGame,world:Sprite,map:string[],size:number,palette:string) {
  const dye=palette==='dye'?0x264452:palette==='sky'?0x4b3043:0x73201b;
  const fret=game.sprite(g=>{
    for(let row=0;row<map.length;row++){
      const line=map[row];
      for(let col=0;col<line.length;){
        const top=(i:number)=>line[i]==='=' || (line[i]==='#' && map[row-1]?.[i]!=='#');
        if(!top(col)){col++;continue;}
        const start=col,plank=line[col]==='=';
        while(top(col)&&line[col]===line[start])col++;
        const left=start*size,right=col*size,y=row*size;
        if(plank){
          // The patterned woven surface is left exposed above a brocade band.
          g.lineStyle().beginFill(ink).drawRect(left,y+17,right-left,5).endFill();
          g.beginFill(gold).drawRect(left,y+17,right-left,1.25).endFill();
          for(let i=start;i<col;i++){
            const x=(i+.5)*size;
            g.lineStyle(1.1,ink).beginFill(dye).moveTo(x-16,y+20)
              .lineTo(x-12,y+27).lineTo(x-6,y+27).lineTo(x,y+32)
              .lineTo(x+6,y+27).lineTo(x+12,y+27).lineTo(x+16,y+20).lineTo(x-16,y+20).endFill();
            g.lineStyle(1.1,gold).moveTo(x-15,y+21).lineTo(x-11,y+25).lineTo(x-5,y+24)
              .lineTo(x,y+29).lineTo(x+5,y+24).lineTo(x+11,y+25).lineTo(x+15,y+21);
            g.lineStyle().beginFill(light).drawCircle(x,y+23,1.45).endFill();
          }
          if(col-start>=3) for(const d of [-1,1]){
            const x=d===1?left+5:right-5;
            cloud(g,x,y+29,d,9);
            g.lineStyle(1.7,ink).moveTo(x,y+26).lineTo(x,y+38);
            g.lineStyle(.85,ink).beginFill(vermilion).drawCircle(x,y+38,2.55)
              .moveTo(x,y+40).lineTo(x-2.9,y+49).lineTo(x+2.9,y+49).lineTo(x,y+40).endFill();
            g.lineStyle(1,light).moveTo(x-1.9,y+38).lineTo(x+1.9,y+38);
          }
        }else{
          // Quieter paired scallops on the solid wood. Keep the floor line unbroken.
          const n=Math.ceil((col-start)/2), r=(right-left)/n/2;
          for(let i=0;i<n;i++){
            const x=left+r*(2*i+1);
            g.lineStyle(.95,ink,.92).beginFill(dye,.88).moveTo(x-r,y+5)
              .lineTo(x-r*.61,y+13).lineTo(x,y+17).lineTo(x+r*.61,y+13).lineTo(x+r,y+5)
              .lineTo(x-r,y+5).endFill();
            g.lineStyle(1.12,gold,.83).moveTo(x-r+3,y+6)
              .lineTo(x-r*.56,y+11).lineTo(x,y+14.5).lineTo(x+r*.56,y+11).lineTo(x+r-3,y+6);
            g.lineStyle().beginFill(gold,.91).moveTo(x,y+6).lineTo(x+3,y+9)
              .lineTo(x,y+12).lineTo(x-3,y+9).lineTo(x,y+6).endFill();
          }
        }
      }
    }
  },world);
  fret.touchEnabled=false;
}

// The drying courtyard has two layers of painted silk. The fretted moon
// window is on the back one. Its base fades into the printed roofline.
export function moonWindow(game:PlayGame,layer:Sprite) {
  const frame=game.sprite(g=>{
    const at=(a:number,r:number):[number,number]=>[Math.cos(a)*r,Math.sin(a)*r];
    for(const [r,w] of [[111,2],[115,1],[125,2.8]]){
      g.lineStyle(w,0x933d26,.36).moveTo(...at(2.78,r));
      for(let i=1;i<=40;i++)g.lineTo(...at(2.78+3.87*i/40,r));
    }
    g.lineStyle(1.8,0xa4522e,.37);
    for(let i=0;i<24;i++){
      const a=2.78+3.87*i/24;
      g.moveTo(...at(a,115)).lineTo(...at(a+.044,124)).lineTo(...at(a+.112,124))
        .lineTo(...at(a+.161,115)).moveTo(...at(a+.045,115))
        .lineTo(...at(a+.079,121)).lineTo(...at(a+.113,115));
    }
    // Branch and plum blossoms printed on the reverse, under the linen nap.
    g.lineStyle(3,0x763421,.48).moveTo(-115,31).curveTo(-89,8,-83,-31)
      .lineTo(-61,-51).lineTo(-42,-54);
    g.lineStyle(1.5,0x763421,.54).moveTo(-89,-7).lineTo(-68,-17)
      .lineTo(-53,-33).lineTo(-37,-27).moveTo(-68,-46).lineTo(-70,-70)
      .moveTo(-50,-54).lineTo(-30,-66).lineTo(-11,-65);
    for(const [x,y,r] of [[-84,-20,8],[-70,-70,6],[-45,-55,9],[-36,-27,5],[-16,-65,5]]){
      g.lineStyle(1.3,0x943020,.62);
      for(let i=0;i<5;i++){
        const [u,v]=at(i*Math.PI*.4,r*.61);
        g.moveTo(x,y).lineTo(x+u-v*.6,y+v+u*.6).lineTo(x+u*1.55,y+v*1.55)
          .lineTo(x+u+v*.6,y+v-u*.6).lineTo(x,y);
      }
      g.lineStyle().beginFill(0x963728,.62).drawCircle(x,y,r*.32).endFill();
    }
  },layer);
  frame.y=269;
  frame.alpha=.43;
  frame.touchEnabled=false;
  return (viewX:number)=>{frame.x=game.reducedMotion?480:490-viewX*.17;};
}

// Seven open petals, each made of two blades with a clear light well.
export function peony(game:PlayGame,layer:Sprite) {
  const petals=Array.from({length:7},(_,i)=>{
    const leaf=game.sprite(g=>{
      const r=i%2?64:82;
      for(const d of [-1,1]){
        g.lineStyle(1.4,ink).beginFill(i%2?vermilion:0xc44823,.86)
          .moveTo(0,-10).curveTo(d*5,-27,d*14,-r*.69)
          .curveTo(d*22,-r*.87,d*6,-r)
          .curveTo(d*1,-r*.76,d*7,-r*.72)
          .curveTo(d*5,-r*.55,0,-10).endFill();
        g.lineStyle(1.15,light).moveTo(0,-18).curveTo(d*13,-r*.85,d*9,-r*.91);
      }
      g.lineStyle(1.3,vermilion).moveTo(0,-17).lineTo(0,-r*.81);
      g.lineStyle().beginFill(0xffdf83).drawCircle(0,-r*.82,2.35).endFill();
    },layer);
    leaf.touchEnabled=false;
    return leaf;
  });
  return (open:number)=>{
    petals.forEach((petal,i)=>{
      petal.rotation=(i-3)*(9+open*17);
      petal.scaleY=.36+.64*open;
    });
  };
}
