import { Texture3D, loadTexture3D, type Material3D } from '@egret/3d';
import { paperRepeat } from './landPigment.ts';

/** The small procedural paper is ready synchronously; the authored wash
 * replaces it on the terrain itself, registered in metres on both axes. */
export function loadPaintedPaper(material:Material3D,url:string,width:number,depth:number,uvScale:number,snow:boolean) {
  const request=new AbortController();
  let texture:Texture3D|undefined;
  void loadTexture3D(url,{signal:request.signal,colorSpace:'srgb',wrapS:'repeat',wrapT:'repeat',
    mipmaps:true,minFilter:'linear',magFilter:'linear',anisotropy:4}).then(image=>{
    if(request.signal.aborted){image.dispose();return;}
    image.repeat.set(paperRepeat(width,depth,uvScale,snow));
    image.offset.set(snow?[.46,.13]:[.16,.32]);
    material.map=image;
    texture=image;
  }).catch(()=>{ /* The woven paper remains fully drawable if the painting is unavailable. */ });
  return {dispose(){request.abort();texture?.dispose();}};
}

/** Seamless mulberry paper with short crossed fibres and split brush hairs.
 * Only the fine grain repeats. The large pools of pigment live in world space. */
export function terrainPaper(snow: boolean) {
  const size = 256, pixels = new Uint8Array(size * size * 4);
  let seed = snow ? 76209 : 29431;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  // Periodic value noise breaks up the bands at two scales.
  const grain = Float32Array.from({length:32*32}, () => random());
  function ink(x: number, y: number, frequency: number) {
    const u = x * frequency / size, v = y * frequency / size;
    const ix = Math.floor(u), iy = Math.floor(v);
    const a = u - ix, b = v - iy;
    const at = (i: number, j: number) => grain[(j % frequency) * 32 + i % frequency];
    return (1-b) * ((1-a)*at(ix,iy) + a*at(ix+1,iy))
      + b * ((1-a)*at(ix,iy+1) + a*at(ix+1,iy+1));
  }
  function dye(x: number, y: number, grey: number) {
    const offset = 4 * (((Math.floor(y) + size) % size) * size + (Math.floor(x) + size) % size);
    pixels[offset] = grey + (snow ? 0 : 4);
    pixels[offset+1] = grey + (snow ? 2 : 1);
    pixels[offset+2] = grey + (snow ? 3 : -4);
    pixels[offset+3] = 255;
  }
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u = Math.PI * 2 * x / size, v = Math.PI * 2 * y / size;
    const mottle = ink(x,y,8), flock = ink(x,y,32);
    const vein = .5 + .5 * Math.sin(v * 3 - u + Math.sin(2*u) + 4*mottle);
    dye(x,y, (snow ? 205 : 190) + 24*mottle + 13*flock + 14*random() - 23*vein**5);
  }
  for (let i=0;i<1150;i++) {
    const x = random()*size, y = random()*size, length = 2 + 13*random()**2;
    const a = random() < .75 ? -.27 + .49*random() : .70 + 1.15*random();
    const grey = (i % 4 ? 175 : 221) + 23*random();
    for (let j=0;j<length;j++)
      if (random() > .25) dye(x+j*Math.cos(a),y+j*Math.sin(a)+.38*Math.sin(j/length*Math.PI),grey);
  }
  return new Texture3D({width:size,height:size,data:pixels}, {name:snow?'雪岭冷纸':'沙岸生宣',
    colorSpace:'srgb',wrapS:'repeat',wrapT:'repeat',mipmaps:true,minFilter:'linear',magFilter:'linear'});
}
