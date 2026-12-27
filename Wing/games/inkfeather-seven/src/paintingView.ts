import { Bitmap, copyImageData2DPixels } from '@egret/3d';
import { artUrl, type Game, type Wing } from './data.ts';
import type { Island } from './content.ts';
import type { Painting, Point } from './state.ts';
import { placeArt } from './interface.ts';

const sheet = { x: 27, y: 61, width: 574, height: 314 };
const density = 2;

/** Transfer the stage's genuine brush atlas to a detached sheet once. The crops
 * are the five columns and two rows used by the ground's instanced planes. */
async function wetBrushes(g: Game, w: Wing) {
  const lease = await g.browser.loadTexture(artUrl(w, 'ink-marks'));
  try {
    const image = lease.value.imageData;
    const atlas = document.createElement('canvas');
    atlas.width = image.width;
    atlas.height = image.height;
    const context = atlas.getContext('2d')!;
    const pixels = new Uint8ClampedArray(copyImageData2DPixels(image).buffer);
    context.putImageData(new ImageData(pixels, image.width, image.height), 0, 0);
    return atlas;
  } finally { lease.release(); }
}

/** Flatten every recorded world-space stroke into one immutable Wing bitmap.
 * A quiet defeat and a full seven-minute island share exactly the same path. */
export async function hangPainting(g: Game, w: Wing, island: Island, painting: Painting) {
  const { x, y, width, height } = sheet;
  const chart = placeArt(g,w,island.chart,x+width/2,y+height/2,width,height);
  chart.alpha = .72 - .44*Math.min(1,painting.marks.length/1100);
  const mount = g.sprite(undefined,g.ui);
  mount.touchEnabled = false;
  mount.x = x;
  mount.y = y;
  const canvas = document.createElement('canvas');
  canvas.width = width*density;
  canvas.height = height*density;
  const signal = w.scenes.scope.signal;
  // Same axes as the survey pins in the expedition chart. Away from the shore
  // the paper has a margin, so kills on the boundary still retain their splashes.
  const sx = width * .47 / island.halfWidth, sy = height * .475 / island.halfDepth;
  const px = (v: number) => width/2 + v*sx;
  const py = (v: number) => height/2 + v*sy;
  const route = painting.route;
  const end = painting.finalPoint;

  // Keep the survey and its pins readable even when the host cannot make a bitmap.
  function sketch(error: unknown) {
    if (signal.aborted || mount.isDisposed) return;
    console.warn('[Inkfeather Seven] Using a sketch for the route', error);
    const pen = mount.graphics;
    if (route.length) {
      pen.lineStyle(1.4,0x246d6b,.8).moveTo(px(route[0].x),py(route[0].z));
      const stride = Math.ceil(route.length/512);
      for (let i=stride; i<route.length; i+=stride) pen.lineTo(px(route[i].x),py(route[i].z));
      pen.lineTo(px(end.x),py(end.z));
    }
    pen.lineStyle(3,0x2a958f,.6);
    for (const {from,to} of painting.dashes) {
      pen.moveTo(px(from.x),py(from.z)).lineTo(px(to.x),py(to.z));
    }
    pen.lineStyle(2,0xffffff).beginFill(0x101820);
    for (const boss of painting.bossFalls) {
      const x=px(boss.x), y=py(boss.z);
      pen.moveTo(x,y-7).lineTo(x+7,y).lineTo(x,y+7).lineTo(x-7,y).lineTo(x,y-7);
    }
    pen.endFill().beginFill(0x007f82).drawCircle(px(end.x),py(end.z),7).endFill();
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return sketch(new Error('No 2D canvas context'));
  ctx.scale(density,density);
  const atlas = await wetBrushes(g,w).catch(() => null);
  if (signal.aborted) return;

  function stroke(index: number, atX: number, atY: number, angle: number, breadth: number, depth: number) {
    ctx.save();
    ctx.translate(atX,atY);
    ctx.rotate(angle);
    if (atlas) {
      const cellW = atlas.width/5, cellH = atlas.height/2;
      ctx.drawImage(atlas, (index%5)*cellW, Math.floor(index/5)*cellH, cellW, cellH,
        -breadth/2,-depth/2,breadth,depth);
    } else {
      ctx.fillStyle = '#202728';
      ctx.beginPath();
      ctx.ellipse(0,0,breadth*.42,depth*.32,0,0,Math.PI*2);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [i,dash] of painting.dashes.entries()) {
    const ax=px(dash.from.x), ay=py(dash.from.z), bx=px(dash.to.x), by=py(dash.to.z);
    const length=Math.hypot(bx-ax,by-ay);
    if (length<.01) continue;
    ctx.globalAlpha=.53;
    stroke(8+i%2,(ax+bx)/2,(ay+by)/2,Math.atan2(by-ay,bx-ax),length,3.4);
    ctx.globalAlpha=1;
    ctx.beginPath(); ctx.moveTo(ax,ay); ctx.lineTo(bx,by);
    ctx.lineWidth=1; ctx.strokeStyle='rgba(42,149,143,.55)'; ctx.stroke();
  }
  // Each world-space kill prints its own wet brush and three dry splashes.
  for (const mark of painting.marks) {
    const x=px(mark.x), y=py(mark.z);
    const breadth=Math.max(8,4.5*mark.radius*sx), depth=Math.max(6,4.5*mark.radius*sy);
    ctx.globalAlpha=.65;
    stroke(mark.brush,x,y,-mark.angle,breadth,depth);
    ctx.fillStyle='#222c2a';
    ctx.globalAlpha=.62;
    for (let n=0;n<3;n++) {
      const a=mark.angle+mark.brush*.71+n*2.29;
      const offset=.34+.14*n;
      const size=1.05-.23*n;
      ctx.beginPath();
      ctx.ellipse(x+Math.cos(a)*breadth*offset,y+Math.sin(a)*depth*offset,size*1.4,size,a,0,Math.PI*2);
      ctx.fill();
    }
  }
  ctx.globalAlpha=1;
  if (route.length) {
    // A single continuous path preserves every turn. One stroke per coat keeps
    // repeated visits from depositing more pigment on the same strip of shore.
    ctx.beginPath();
    ctx.moveTo(px(route[0].x),py(route[0].z));
    for (const point of route.slice(1)) ctx.lineTo(px(point.x),py(point.z));
    ctx.lineTo(px(end.x),py(end.z));
    ctx.lineWidth = 1.55;
    ctx.strokeStyle = 'rgba(230,242,235,.37)';
    ctx.stroke();
    ctx.lineWidth = .95;
    ctx.strokeStyle = 'rgba(36,109,107,.56)';
    ctx.stroke();
  }
  const reserved=[{x:px(end.x),y:py(end.z)}];
  function pin(point: Point, last: boolean) {
    const bx=px(point.x), by=py(point.z);
    let x=bx,y=by;
    if(!last) {
      const vacant=(tx:number,ty:number)=>tx>=12&&tx<=width-12&&ty>=12&&ty<=height-12&&
        reserved.every(p=>Math.hypot(tx-p.x,ty-p.y)>24);
      for(let i=0;!vacant(x,y)&&i<32;i++) {
        const a=(i%8)*Math.PI/4, offset=27+14*Math.floor(i/8);
        x=bx+offset*Math.cos(a); y=by+offset*Math.sin(a);
      }
      reserved.push({x,y});
      if(x!==bx || y!==by) {
        ctx.beginPath(); ctx.moveTo(bx,by);ctx.lineTo(x,y);
        ctx.strokeStyle='#faf8ef';ctx.lineWidth=4;ctx.stroke();
        ctx.strokeStyle='#263638';ctx.lineWidth=1.4;ctx.stroke();
      }
    }
    ctx.save();ctx.translate(x,y);
    if (!last) ctx.rotate(Math.PI/4);
    const radius=last?7:5.8;
    ctx.beginPath();ctx.arc(0,0,last?12:10.5,0,Math.PI*2);
    ctx.fillStyle='#faf8ef';ctx.fill();
    ctx.fillStyle=last?'#007f82':'#101820';
    ctx.strokeStyle='#ffffff';
    ctx.lineWidth=1.65;
    ctx.beginPath();
    if(last)ctx.arc(0,0,radius,0,Math.PI*2);
    else ctx.rect(-radius,-radius,radius*2,radius*2);
    ctx.fill(); ctx.stroke();
    if(last) {
      ctx.beginPath();ctx.arc(0,0,10,0,Math.PI*2);
      ctx.strokeStyle='#004b4e';ctx.lineWidth=1.8;ctx.stroke();
    }
    ctx.restore();
  }
  for (const boss of painting.bossFalls) pin(boss,false);
  pin(end,true);
  let texture: Awaited<ReturnType<Game['browser']['textureFromCanvas']>>;
  try {
    texture = await g.browser.textureFromCanvas(canvas);
  } catch (error) {
    return sketch(error);
  }
  if (signal.aborted || mount.isDisposed) { texture.release(); return; }
  const bitmap = new Bitmap(texture);
  bitmap.scaleX = bitmap.scaleY = 1/density;
  bitmap.touchEnabled = false;
  mount.addChild(bitmap);
  w.scenes.scope.use({dispose(){ bitmap.dispose(); texture.release(); }});
}
