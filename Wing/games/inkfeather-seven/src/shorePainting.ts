import { Mesh3D, Object3D, Texture3D, createGeometry3D, createUnlitMaterial3D, loadTexture3D, type Geometry3D, type Material3D, type Play3DGame } from '@egret/3d';
import { mountainWashes } from './landPigment.ts';
import { paintedHeadlands } from './paintedHeadlands.ts';

type Color = readonly [number, number, number];

/** The modelling kit supplies flat faces. A river-worn rock retains its
 * fissures but shares part of its diffuse normal across each rounded edge.
 * Only the studio fallback receives this treatment, once per shared mesh. */
export function weatheredStone(paper:Texture3D) {
  const stones=new Map<Geometry3D,{geometry:Geometry3D;material:Material3D}>();
  function finish(node:Object3D) {
    node.traverse(child=>{
      if(!(child instanceof Mesh3D)||Array.isArray(child.material))return;
      const original=child.geometry;
      let skin=stones.get(original);
      if(!skin) {
        const p=original.getAttribute('position')?.data, n=original.getAttribute('normal')?.data;
        const color=original.getAttribute('color')?.data;
        if(!p||!n||!color)return;
        const directions=new Map<string,[number,number,number]>(), keys:string[]=[];
        const uvs:number[]=[],normals:number[]=[];
        for(let i=0;i<p.length;i+=3) {
          const key=[p[i],p[i+1],p[i+2]].map(v=>Math.round(v*10000)).join(',');
          keys.push(key);
          const sum=directions.get(key)??[0,0,0];
          for(let axis=0;axis<3;axis++)sum[axis]+=n[i+axis];
          directions.set(key,sum);
          uvs.push(p[i]*.56+p[i+1]*.21,p[i+2]*.52+p[i+1]*.63);
        }
        for(let i=0;i<n.length;i+=3) {
          const s=directions.get(keys[i/3])!,length=Math.hypot(...s)||1;
          const x=n[i]*.25+.75*s[0]/length,y=n[i+1]*.25+.75*s[1]/length,z=n[i+2]*.25+.75*s[2]/length;
          const result=Math.hypot(x,y,z)||1;
          normals.push(x/result,y/result,z/result);
        }
        const geometry=createGeometry3D({positions:p,normals,colors:color,uvs});
        const material=child.material.clone();material.map=paper;
        skin={geometry,material};stones.set(original,skin);
      }
      child.geometry=skin.geometry;child.material=skin.material;
    });
  }
  return {finish,dispose(){for(const s of stones.values()){s.geometry.dispose();s.material.dispose();}stones.clear();}};
}

/** Colors on this geometry go directly into the renderer's linear vertex-color channel. */
function wash(value: number): Color {
  const linear = (c: number) => Math.pow((Math.min(255, Math.max(0, c)) / 255 + .055) / 1.055, 2.4);
  return [linear(value + 2), linear(value + .8), linear(value)];
}

/** Broad ink is interrupted by sharp, mostly vertical "axe-cut" strokes. Painting
 * this tile once lets the same far geometry keep its fine marks on low-poly devices. */
function cliffPigment() {
  const size = 256, bytes = new Uint8Array(size * size * 4);
  let seed = 85931;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  function dot(x: number, y: number, v: number) {
    const ix = (Math.floor(x) + size * 2) % size, iy = (Math.floor(y) + size * 2) % size;
    const i = (iy * size + ix) * 4;
    bytes[i] = bytes[i + 1] = bytes[i + 2] = Math.min(bytes[i], v);
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
      const rough = Math.sin(3 * u - 2 * v + 1.6 * Math.cos(4 * u + v)) * Math.sin(4 * u + 3 * v);
      const grey = 238 + 13 * rough + 15 * random();
      const i = (y * size + x) * 4;
      bytes[i] = bytes[i + 1] = bytes[i + 2] = Math.min(255, grey); bytes[i + 3] = 255;
    }
  }
  for (let i = 0; i < 1200; i++) {
    const x = random() * size, y = random() * size;
    const length = 2 + 29 * random() ** 2, slope = .12 + .72 * random();
    const width = 1 + 1.9 * random(), ink = 104 + 107 * random();
    for (let j = 0; j < length; j++) {
      const t = j / length, tip = Math.ceil(width * Math.sin(Math.PI * t));
      for (let k = -tip; k <= tip; k++)
        if (random() > .18 + .4 * t) dot(x + k + j * slope + 1.5 * t * t, y + j, ink + t * 27 + 20 * random());
    }
  }
  return new Texture3D({ width: size, height: size, data: bytes }, { name: '皴笔', colorSpace: 'srgb', wrapS: 'repeat',
    wrapT: 'repeat', minFilter: 'linear', magFilter: 'linear', mipmaps: true });
}

/** Three physical ridges, from the pale wash at the back to the broken shore bluffs.
 * Distinct rolls of summits form the composition as the camera moves along the banks.
 * The watered foot and dry streaks are vertex pigment, so the three layers share one draw. */
export function paintRidges(game: Play3DGame, northBank: number) {
  const positions: number[] = [], colors: number[] = [], indices: number[] = [], uvs: number[] = [];
  const peaks = [[-122, 14, .60], [-100, 8, .78], [-94, 14, .93], [-71, 13, .6], [-49, 15, .84], [-32, 9, .98],
    [-19, 12, .5], [-9, 9, .69], [15, 17, .81], [26, 8, 1], [51, 16, .64], [68, 8, .86], [84, 11, .78], [111, 20, .80], [135, 11, .51]];
  for (const range of mountainWashes) {
    const base = positions.length / 3, columns = 212, rows = 9;
    for (let col = 0; col <= columns; col++) {
      const x = (col / columns - .5) * 294, p = x + range.shift;
      let crest = .13;
      for (const [summit, width, height] of peaks) {
        const d = (p - summit) / width;
        crest += height * Math.exp(-Math.pow(Math.abs(d), 1.37) * 1.82);
      }
      const serration = Math.sin(p * .81) * .26 + Math.sin(p * 2.83 + 1.28) * .17;
      for (let row = 0; row <= rows; row++) {
        const t = row / rows;
        const channel = Math.sin(p * .89 + 1.94 * t + .96 * Math.sin(p * .18 - t * 3));
        const crag = .63 * Math.cos(p * .34 + t * 1.75) + .35 * channel;
        const height = -2.5 + t * (range.height * crest + serration + 2.5);
        const depth = northBank - range.distance + (1 - t) * range.depth
          + (1.6 + .94 * Math.cos(p * .32)) * Math.sin(p * .17) + (1 - t) * crag * 1.4;
        positions.push(x + (1 - t) * Math.sin(p * .19) * .58, height, depth);
        uvs.push(x / 14 + t * .045, height / 11);
        const mist = Math.exp(-Math.pow((height - .12) / 1.86, 2));
        const ink = range.grey + 13 * Math.sin(p * .19 + .3) + 15 * crag + 18 * Math.max(0, channel) ** 5;
        colors.push(...wash(ink * (1 - mist) + range.foothill * mist));
        if (row && col) {
          const point = base + col * (rows + 1) + row;
          indices.push(point - rows - 2, point - 1, point, point - rows - 2, point, point - rows - 1);
        }
      }
    }
  }
  const pigment = cliffPigment();
  const geometry = createGeometry3D({ positions, colors, indices, uvs });
  const material = createUnlitMaterial3D({ side: 'double', vertexColors: true, map: pigment });
  const mesh = new Mesh3D(geometry, material);
  mesh.name = '烟岚三叠';
  mesh.castShadow = mesh.receiveShadow = mesh.pickable = false;
  const landscape=new Object3D();
  landscape.name='远山长卷'; landscape.addChild(mesh);game.scene.addChild(landscape);
  const request = new AbortController();
  let removePanorama: (() => void) | undefined;
  return {
    async panorama(url: string | null, ridgeUrl:string, upland=false) {
      if (!url) return;
      // The lake is playable immediately. The painted range travels through the ordinary
      // reflection pass once its image arrives; the relief above is its offline fallback.
      let image: Texture3D;
      try {
        const response = await fetch(url, {signal:request.signal});
        if (!response.ok) return;
        const bitmap = await createImageBitmap(await response.blob());
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const ctx = canvas.getContext('2d')!;
        try { ctx.drawImage(bitmap, 0, 0); } finally { bitmap.close(); }
        // Let the upper wash disappear into the actual scene clear colour.
        // Leave a transparent margin for mip filtering at the top of the scroll.
        const fade = ctx.createLinearGradient(0, 0, 0, canvas.height * .32);
        fade.addColorStop(0, 'transparent');
        fade.addColorStop(.13, 'transparent');
        fade.addColorStop(1, 'black');
        ctx.globalCompositeOperation = 'destination-in';
        ctx.fillStyle = fade;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        image = new Texture3D(canvas, {flipY:false, colorSpace:'srgb', wrapS:'mirror', mipmaps:true});
      }
      catch { return; }
      if (request.signal.aborted) { image.dispose(); return; }
      const skyPos: number[] = [], skyUv: number[] = [], skyIndex: number[] = [], skyColor: number[] = [];
      for (let i = 0; i <= 20; i++) {
        const u = i / 20, angle = (u - .5) * 2.54;
        const px = 141 * Math.sin(angle), pz = northBank - 99 * Math.cos(angle);
        // The painting's lower fifth is water. Match its waterline to the lake
        // and put the tallest ink pinnacle in the open area to the right of the clock.
        const scrollX = upland ? .37 + (u-.5)*1.18 : 1 - (.59 + (u - .5) * 1.65);
        const levels = [[-5, upland ? .176 : .04, 236], [7, .48, 255],
          [upland ? 27 : 22, .99, 251]];
        for (const [height, v, grey] of levels) {
          skyPos.push(px, height, pz); skyUv.push(scrollX, 1 - v);
          const tone=wash(grey+2*Math.cos(angle));
          const air=Math.max(0,Math.min(1,(height+5)/48));
          skyColor.push(tone[0]*(.986+.015*air),tone[1]*.995,tone[2]*(.995-.029*air));
        }
        if (i) for (let level = 0; level < levels.length - 1; level++) {
          const j = i * levels.length + level;
          const previous = j - levels.length;
          skyIndex.push(previous,j,previous+1, previous+1,j,j+1);
        }
      }
      const skyGeom = createGeometry3D({ positions: skyPos, uvs: skyUv, indices: skyIndex, colors: skyColor });
      const skyMat = createUnlitMaterial3D({ map: image, vertexColors: true, alphaMode:'blend', depthWrite:false, side: 'double', fog: false });
      const sky = new Mesh3D(skyGeom, skyMat);
      sky.name = upland ? '雪岭高处远岫' : '墨湖远山长卷'; sky.castShadow = sky.receiveShadow = sky.pickable = false;
      landscape.addChild(sky);
      let ridge:Texture3D|undefined;
      try {
        ridge=await loadTexture3D(ridgeUrl,{signal:request.signal,colorSpace:'srgb',wrapS:'mirror',mipmaps:true});
      } catch { /* Keep the three procedural ranges when the painting cannot load. */ }
      if(request.signal.aborted) {
        sky.removeFromParent();skyGeom.dispose();skyMat.dispose();image.dispose();ridge?.dispose();return;
      }
      const removeHeadlands=ridge && paintedHeadlands(landscape,ridge,northBank,upland);
      if(removeHeadlands) mesh.visible=false;
      removePanorama=()=>{
        removeHeadlands?.();ridge?.dispose();sky.removeFromParent();skyGeom.dispose();skyMat.dispose();image.dispose();
      };
    },
    dispose() {
      request.abort(); removePanorama?.();
      landscape.removeFromParent(); mesh.removeFromParent(); geometry.dispose(); material.dispose(); pigment.dispose();
    }
  };
}

/** Dry brush scumbles in chains beside the running lanes, printed in one transparent
 * mesh under the players' ink. Their narrow broken tips expose the paper between them. */
export function paintShingle(game: Play3DGame, rx: number, rz: number, lakeX: number, lakeZ: number) {
  const positions: number[] = [], colors: number[] = [];
  let state = 59107;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  function mark(x: number, z: number, length: number, radius: number, angle: number, value: number) {
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const point = (t: number, w: number) => [x + dx * length * t - dz * radius * w, -.008, z + dz * length * t + dx * radius * w];
    const a = point(-.56, 0), b = point(-.14, .83), c = point(.22, .45), d = point(.51, -.23), e = point(.04, -.80);
    positions.push(...a, ...b, ...e, ...e, ...b, ...c, ...e, ...c, ...d);
    const color = wash(value);
    for (let i = 0; i < 9; i++) colors.push(...color);
  }
  // Sediment settles beside the water and along the beds of the five named landmarks.
  for (let band = 0; band < 3; band++) {
    const count = band === 0 ? 145 : 100;
    for (let i = 0; i < count; i++) {
      let x: number, z: number, angle: number;
      if (!band) {
        const a = i * 2 * Math.PI / count;
        const ring = 1.05 + .21 * random();
        x = lakeX * ring * Math.cos(a); z = lakeZ * ring * Math.sin(a);
        angle = Math.atan2(lakeZ * Math.cos(a), -lakeX * Math.sin(a)) + .18 * Math.sin(7 * a);
      } else {
        x = (random() * 2 - 1) * (rx - 2);
        angle = band === 1 ? -.21 : .19;
        z = (band === 1 ? -7.2 : 8.5) + Math.sin(x * .31) * 1.5 + Math.sin(x * .11) * 2.5 + (random() - .5) * 2.6;
      }
      if (Math.abs(z) >= rz - .5 || Math.hypot(x / lakeX, z / lakeZ) < 1.02) continue;
      const len = .20 + 1.38 * random() ** 2, width = .026 + len * .067;
      const tonal = 88 + random() * 87;
      mark(x, z, len, width, angle, tonal);
      for (let j = 0; j < 3; j++) {
        mark(x + (random() - .5) * len, z + (random() - .5) * width * 4.5, len * (.23 + .38 * random()),
          width * (.11 + .19 * random()), angle + .05 * (random() - .5), tonal + 13);
      }
    }
  }
  const geo = createGeometry3D({ positions, colors });
  const mat = createUnlitMaterial3D({ side: 'double', vertexColors: true, opacity: .22, alphaMode: 'blend', depthWrite: false });
  const mesh = new Mesh3D(geo, mat);
  mesh.castShadow = mesh.receiveShadow = mesh.pickable = false;
  mesh.name = '岸石枯笔';
  game.scene.addChild(mesh);
  // A broken tide line, pooled at the wetted edge and wicking outward in
  // channels. Its elevation follows the same submerged cuff as the terrain.
  const width=256,height=32,data=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const u=x/width*2*Math.PI,v=y/(height-1);
    const bed=.32+.07*Math.sin(5*u)+.08*Math.sin(10*u+.7*Math.sin(7*u));
    const edge=Math.exp(-(((v-bed)/.11)**2));
    const broken=.15+.85*(.5+.5*Math.cos(u*3+1.7*Math.sin(4*u)));
    const grey=69+38*random()+15*Math.sin(u*6+v);
    const at=4*(y*width+x);
    data[at]=grey;data[at+1]=grey+4;data[at+2]=grey+4;
    data[at+3]=255*Math.sin(v*Math.PI)*broken*(.15+.71*edge);
  }
  const tideTex=new Texture3D({width,height,data},{name:'岸脚水痕',wrapS:'repeat',colorSpace:'srgb',mipmaps:true});
  const shorePos:number[]=[],uvs:number[]=[],indices:number[]=[];
  for(let i=0;i<=168;i++){
    const a=i/168*2*Math.PI, lip=1-.020-.011*Math.sin(7*a)-.009*Math.cos(11*a);
    const spread=.073+.056*(1+Math.sin(5*a+.8*Math.cos(3*a)));
    for(const d of [-.013,.0,spread]){
      const r=lip+d, level=d<0?-.021+d*6.5:-.017;
      shorePos.push(Math.cos(a)*r*lakeX,level,Math.sin(a)*r*lakeZ);
      uvs.push(i/168*5,d<0?0:d===0?.24:1);
    }
    if(i)for(let j=0;j<2;j++){
      const at=3*i+j;
      indices.push(at-3,at,at-2,at-2,at,at+1);
    }
  }
  const cuff=createGeometry3D({positions:shorePos,uvs,indices});
  const stain=createUnlitMaterial3D({map:tideTex,alphaMode:'blend',side:'double',depthWrite:false,opacity:.75});
  const wetBank=new Mesh3D(cuff,stain);wetBank.name='湿岸破墨';
  wetBank.castShadow=wetBank.receiveShadow=wetBank.pickable=false;game.scene.addChild(wetBank);
  return { dispose() { mesh.removeFromParent(); geo.dispose(); mat.dispose();
    wetBank.removeFromParent();cuff.dispose();stain.dispose();tideTex.dispose(); } };
}

/** Pale, dry impressions from the original hand-painted atlas. Four uneven
 * banks of silt follow the lake; on the other island the snow blows across the
 * flagstones. All impressions share one static draw beneath the combat ink. */
export function paintGroundStrokes(game:Play3DGame,url:string | null,rx:number,rz:number,lakeX:number,lakeZ:number,
  bamboo: ReadonlyArray<readonly [number, number, number, number]> = []) {
  const snow = lakeX === 0, positions:number[]=[], uvs:number[]=[], indices:number[]=[];
  let seed = snow ? 92163 : 84613;
  const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0; return seed/4294967296;};
  const dry = (x:number,z:number) => Math.abs(x)<rx+.35 && Math.abs(z)<rz+.35 &&
    (snow || Math.hypot(x/lakeX,z/lakeZ)>1.005);
  function impression(x:number,z:number,length:number,width:number,theta:number,cell:number) {
    const ux=Math.cos(theta)*length/2, uz=Math.sin(theta)*length/2;
    const vx=-Math.sin(theta)*width/2, vz=Math.cos(theta)*width/2;
    const corners=[[x-ux-vx,z-uz-vz],[x+ux-vx,z+uz-vz],[x+ux+vx,z+uz+vz],[x-ux+vx,z-uz+vz]];
    if (!corners.every(([cx,cz])=>dry(cx,cz))) return;
    const base=positions.length/3;
    for(const [cx,cz] of corners) positions.push(cx,snow?-.019:-.015,cz);
    const u=cell%5/5, v=1-Math.floor(cell/5)/2;
    uvs.push(u+.003,v-.006,u+.197,v-.006,u+.197,v-.494,u+.003,v-.494);
    indices.push(base,base+2,base+1,base,base+3,base+2);
  }
  for(let i=0;i<150;i++) {
    let x:number,z:number,angle:number;
    if(!snow && i<64) {
      const a=random()*2*Math.PI, distance=1.1+random()*.45;
      x=Math.cos(a)*lakeX*distance; z=Math.sin(a)*lakeZ*distance;
      angle=Math.atan2(lakeZ*Math.cos(a),-lakeX*Math.sin(a));
    }else{
      x=(random()*2-1)*rx;
      z=rz*((i%4-1.5)*.47)+2.7*Math.sin(x*.13+.73*(i%3))+(random()-.5)*3.2;
      angle=(snow?-.31:.28)+.27*Math.cos(.21*x+.16*z);
    }
    angle+=(random()-.5)*.45;
    const span=1.4+4.3*random()**1.4;
    if(i%3===0) impression(x,z,span,span*(.15+.31*random()),angle+(i%2)*Math.PI,8+i%2);
    if(i%2===0) impression(x+.4,z-.2,span*1.7,span*.69,angle,i%5);
  }
  // Anchor each stand to the sand. Stems and leaf fans follow the key light
  // in world space and share the shore atlas, including on shadowless phones.
  for (const [x, z, size, angle] of bamboo) {
    impression(x, z, size * 2.4, size * 1.1, .08, 1);
    impression(x, z, size * 1.8, size * .72, -.13, 3);
    for (const stem of [-1, 0, 1]) {
      const length = size * (4.6 - Math.abs(stem) * .85);
      const theta = -.49 + stem * .14 + Math.sin(angle * Math.PI / 180) * .08;
      const dx = Math.cos(theta) * length, dz = Math.sin(theta) * length;
      impression(x + dx * .5, z + dz * .5, length, size * .28, theta, 8);
      impression(x + dx * .86, z + dz * .86, size * 2, size * 1.16, theta + stem, 2 + stem);
    }
  }
  const geo=createGeometry3D({positions,uvs,indices});
  const mat=createUnlitMaterial3D({side:'double',alphaMode:'blend',depthWrite:false,opacity:snow?.27:.38});
  const mesh=new Mesh3D(geo,mat),request=new AbortController();
  mesh.name=snow?'雪庭 · 顺风飞白':'湖岸 · 积墨与擦笔';
  mesh.visible=false; mesh.castShadow=mesh.receiveShadow=mesh.pickable=false;
  game.scene.addChild(mesh);
  let texture:Texture3D|undefined;
  if (url) void loadTexture3D(url,{signal:request.signal,colorSpace:'srgb',mipmaps:true}).then(map=>{
    if(request.signal.aborted){map.dispose();return;}
    texture=map; mat.map=map; mesh.visible=true;
  }).catch(()=>{ /* The terrain retains its interwoven fibre and broad ink washes. */ });
  return {dispose(){request.abort();mesh.removeFromParent();geo.dispose();mat.dispose();texture?.dispose();}};
}

/** Low, broken washes of water vapour sit between the far painting, the headlands
 * and the north bamboo. Only these two layers use the alpha texture. */
export function bankMist(game: Play3DGame, northBank: number) {
  const width = 192, height = 48, pixels = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const u = x / (width - 1), v = y / (height - 1), theta = u * Math.PI * 2;
    const center = .46 + .10 * Math.sin(5 * theta) + .046 * Math.sin(11 * theta + 1);
    const thickness = .15 + .09 * (.5 + .5 * Math.sin(3 * theta + .8));
    const mist = Math.exp(-((v - center) ** 2) / thickness ** 2);
    const gap = .34 + .66 * (.5 + .5 * Math.sin(4 * theta + 1.2 * Math.sin(3 * theta)));
    const i = (y * width + x) * 4;
    pixels[i] = 216; pixels[i + 1] = 223; pixels[i + 2] = 221;
    pixels[i + 3] = Math.round(187 * mist * gap * Math.sin(v * Math.PI) ** .5);
  }
  const map = new Texture3D({ width, height, data: pixels }, {name:'隔岸烟气', colorSpace:'srgb', minFilter:'linear', magFilter:'linear'});
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  for (const [range, tall, phase, spread] of [[42,5,.5,146], [11,3.4,1.9,117]]) {
    const base = positions.length / 3;
    for (let i = 0; i <= 20; i++) {
      const u = i / 20, x = (u - .5) * 2 * spread;
      const z = northBank - range + 6 * Math.sin(u * 7 + phase);
      const bottom = -.85 + .44 * Math.sin(u * 11 + phase);
      positions.push(x,bottom,z, x,bottom+tall,z);
      const s = range > 20 ? u : 1 - u;
      uvs.push(s,0,s,1);
      if (i) { const j = base + i * 2; indices.push(j-2,j,j-1, j-1,j,j+1); }
    }
  }
  const geo = createGeometry3D({ positions, uvs, indices });
  const mat = createUnlitMaterial3D({ map, side:'double', alphaMode:'blend', depthWrite:false, fog:false, opacity:.71 });
  const mist = new Mesh3D(geo, mat);
  mist.name = '隔岸双层烟气'; mist.castShadow = mist.receiveShadow = mist.pickable = false;
  game.scene.addChild(mist);
  return { dispose() { mist.removeFromParent(); geo.dispose(); mat.dispose(); map.dispose(); } };
}
