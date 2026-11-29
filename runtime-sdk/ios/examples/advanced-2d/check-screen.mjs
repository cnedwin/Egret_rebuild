// SPDX-License-Identifier: Apache-2.0
// Locate the stage from its authored corner colors. Coordinates below are independent
// artwork landmarks in stage units. They also work when a phone exports a rotated image.
import {execFileSync} from 'node:child_process';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PNG} from 'pngjs';

const surface = 0x182430, red = 0xff0000, green = 0x00ff00, blue = 0x0000ff, yellow = 0xffff00;
const patch = 0xd230b3, jpeg = 0x2491d0;
const panels = {
  atlas:[[44,40,surface],[54,34,green],[72,34,yellow],[54,54,red],[72,54,blue],[84,40,surface]],
  mesh:[[31,32,red],[85,28,red],[28,55,red],[48,39,green],[76,54,surface]],
  material:[[26,30,red],[39,41,0],[55,49,blue],[63,59,0xff00ff],[79,40,0x002400],[94,50,surface]],
  effects:[[25,40,surface],[34,32,blue],[44,41,green],[59,40,surface],[75,40,surface],[90,47,red],[104,47,surface]],
  png:[[45,31,red],[75,31,green],[45,61,blue],[75,61,yellow],[55,41,red],[65,51,yellow],[85,41,surface]],
  patch:[[45,31,red],[75,31,green],[45,61,blue],[75,61,yellow],[55,41,patch],[65,51,patch],[85,41,surface]],
  jpeg:[[45,31,jpeg],[68,38,jpeg],[94,40,jpeg],[45,51,surface],[75,61,surface],[104,41,surface]]
};
const cornerColors = [0x40e0bd,0xec579e,0xf4be39,0x895de0];
const rgb = value => [value >> 16, (value >> 8)&255, value&255];

async function readImage(path) {
  if (process.platform === 'darwin') {
    const profile = execFileSync('/usr/bin/sips',['-g','profile',path],{encoding:'utf8'}).trim().split('\n').at(-1);
    if (!/sRGB|<nil>|^\s*profile: none/i.test(profile)) {
      const temp = await mkdtemp(join(tmpdir(),'egret-screen-color-'));
      try {
        const out = join(temp,'screen.png');
        execFileSync('/usr/bin/sips',['--matchTo','/System/Library/ColorSync/Profiles/sRGB Profile.icc',path,'--out',out]);
        return PNG.sync.read(await readFile(out));
      } finally { await rm(temp,{recursive:true,force:true}); }
    }
  }
  return PNG.sync.read(await readFile(path));
}

function locate(image, color) {
  const [r,g,b] = rgb(color);
  let sx=0,sy=0,n=0,minX=image.width,minY=image.height,maxX=-1,maxY=-1;
  for (let y=0; y<image.height; y++) {
    for (let x=0; x<image.width; x++) {
      const i=(y*image.width+x)*4, data=image.data;
      if (Math.abs(data[i]-r)>5 || Math.abs(data[i+1]-g)>5 || Math.abs(data[i+2]-b)>5) continue;
      sx+=x; sy+=y; n++;
      minX=Math.min(minX,x); minY=Math.min(minY,y); maxX=Math.max(maxX,x); maxY=Math.max(maxY,y);
    }
  }
  if (n<4 || n<0.85*(maxX-minX+1)*(maxY-minY+1)) throw Error('Missing or ambiguous stage corner #'+color.toString(16));
  return [sx/n,sy/n];
}

export async function checkScreen(panel,path) {
  if (!Object.hasOwn(panels,panel)) throw Error('Unknown panel: '+panel);
  const image = await readImage(path);
  const [tl,tr,bl,br] = cornerColors.map(color=>locate(image,color));
  // Corners are centered at (6,6), (122,6), (6,90), (122,90).
  const locatePoint=(x,y)=>[0,1].map(i=>tl[i]+(x-6)/116*(tr[i]-tl[i])+(y-6)/84*(bl[i]-tl[i]));
  const delta = (a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  if (delta(locatePoint(122,90),br)>2 || delta(tl,tr)<58 || delta(tl,bl)<42)
    throw Error('Inconsistent stage corners');
  const index = Object.keys(panels).indexOf(panel);
  const probes = [...panels[panel]];
  // The selected step identifies the panel even if two states share part of an image.
  for (let i=0;i<7;i++) probes.push([28+i*12,83,i===index ? 0xe2edee : 0x34485b]);
  for (const [x,y,expected] of probes) {
    const [px,py] = locatePoint(x,y).map(Math.round);
    const offset=(py*image.width+px)*4, actual=[...image.data.subarray(offset,offset+4)];
    const wanted=rgb(expected);
    if (actual.length!==4 || actual[3]!==255 || wanted.some((v,i)=>Math.abs(v-actual[i])>6)) {
      throw Error(panel+' ('+x+','+y+') at screenshot ('+px+','+py+') expected '+wanted+'; got '+actual);
    }
  }
  return {panel,width:image.width,height:image.height,artworkProbes:panels[panel].length,stepProbes:7};
}

if (import.meta.main) {
  if (process.argv.length!==4) throw Error('Usage: check-screen.mjs <panel> <screenshot.png>');
  console.log(JSON.stringify(await checkScreen(process.argv[2],process.argv[3])));
}
