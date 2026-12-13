// SPDX-License-Identifier: Apache-2.0
import {Mesh3D,Texture3D,TEXTURE3D_LIMITS,isTexturePixels3D,linearToSrgb} from '@egret/engine/world3d';

// The shared native player reserves at most 48 MiB for a world. Its GPU
// allocation includes mip levels and a second, linear view for data maps.
const views = ['map','emissiveMap','normalMap','metallicRoughnessMap','occlusionMap'];
const worldLimit = 48*1024*1024;
// Match createNativeWorldPageRegistry before allocating converted pixels.
const pageLimit = 16*1024*1024;
function reduce(item) {
  item.width=Math.max(1,item.width>>1);
  item.height=Math.max(1,item.height>>1);
  item.level++;
}
function bytes({width,height,linear,color}) {
  const base=width*height*4;
  let mip=base;
  while (width>1 || height>1) {
    width=Math.max(1,width>>1);
    height=Math.max(1,height>>1);
    mip+=width*height*4;
  }
  return (color ? mip : base) + (linear ? mip : 0);
}

// Select a lower mip without resizing or mutating a game's live textures.
// Cache per source so references shared by GLB clones retain one GPU page.
function half({width:w,height:h,data}) {
  const width=Math.max(1,w>>1),height=Math.max(1,h>>1);
  const pixels=new Uint8Array(width*height*4);
  for (let y=0; y<height; y++) {
    const row=y*2*w, next=Math.min(h-1,y*2+1)*w;
    for (let x=0; x<width; x++) {
      const left=2*x,right=Math.min(w-1,left+1);
      const a=(row+left)*4,b=(row+right)*4,c=(next+left)*4,d=(next+right)*4;
      const offset=(y*width+x)*4;
      for (let j=0; j<4; j++) pixels[offset+j]=(data[a+j]+data[b+j]+data[c+j]+data[d+j]+2)>>2;
    }
  }
  return {width,height,data:pixels};
}

function copySampler(copy,texture) {
  for (const field of ['wrapS','wrapT','minFilter','magFilter','anisotropy','mipmaps',
    'flipY','channel','rotation']) copy[field]=texture[field];
  copy.offset.set(texture.offset);
  copy.repeat.set(texture.repeat);
}

// A color lane samples sRGB on native renderers. Convert the RGB channels of
// linear color images once per authored revision and leave straight alpha
// alone. A normal or material data lane sharing the source needs the raw bytes.
const srgb=Uint8Array.from({length:256},(_,value)=>Math.round(255*linearToSrgb(value/255)));
function encodeColor({width,height,data},pixels) {
  pixels ??= {width,height,data:new Uint8Array(data.length)};
  const output=pixels.data;
  for (let i=0; i<data.length; i+=4) {
    output[i]=srgb[data[i]];
    output[i+1]=srgb[data[i+1]];
    output[i+2]=srgb[data[i+2]];
    output[i+3]=data[i+3];
  }
  return pixels;
}

export function createWingTextures(report) {
  const rawCache=new WeakMap(),colorCache=new WeakMap();
  let swaps=[];
  function publish({source,level,refs,convert}) {
    const cache=convert ? colorCache : rawCache;
    let held=cache.get(source);
    if (level) report('texture-mip-budget');
    if (!held || held.level!==level || refs.some(({texture})=>held.versions.get(texture)!==texture.version)) {
      let pixels=source;
      for (let i=0; i<level; i++) pixels=half(pixels);
      if (convert) {
        report('linear-color-to-srgb');
        // A reduced mip is private. Convert it in place after linear filtering.
        const output=level ? pixels : held?.level===0 ? held.pixels : undefined;
        pixels=encodeColor(pixels,output);
      }
      if (held?.pixels!==pixels)
        held={level,pixels,srgb:new WeakMap(),linear:new WeakMap(),versions:new WeakMap()};
      for (const {texture} of refs) {
        if (held.versions.get(texture)===texture.version) continue;
        held.versions.set(texture,texture.version);
        held.srgb.get(texture)?.touch();
        held.linear.get(texture)?.touch();
      }
      cache.set(source,held);
    }
    for (const {material,key,texture,role} of refs) {
      if (held.pixels===source && texture.colorSpace===role) continue;
      let copy=held[role].get(texture);
      if (!copy) {
        copy=new Texture3D(held.pixels,texture);
        copy.colorSpace=role;
        held[role].set(texture,copy);
      }
      copySampler(copy,texture);
      swaps.push([material,key,copy]);
    }
  }
  function apply(set) {
    for (const [material,key,texture] of swaps) set(material,key,texture);
  }
  function plan(scene,set) {
    swaps=[];
    const inputs=[],rawPages=new Map(),convertedPages=new Map();
    let total=0;
    for (const face of scene.environment?.faces ?? []) {
      // Include a conservatively sized copy for the assembled cubemap.
      total+=2*bytes({...face,color:true,linear:false});
    }
    const seen=new Set();
    scene.traverse(node=>{
      if (!(node instanceof Mesh3D)) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        if (seen.has(material)) continue;
        seen.add(material);
        for (const key of views) {
          const original=material[key];
          if (!original) continue;
          if (!(original instanceof Texture3D) || original.isDisposed || !isTexturePixels3D(original.source))
            throw TypeError('Wing world requires live native texture pixels');
          const {source}=original,{width,height,data}=source;
          if (!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||
              width>TEXTURE3D_LIMITS.maxEdge||height>TEXTURE3D_LIMITS.maxEdge||
              data.byteLength!==width*height*4)
            throw TypeError('Wing world requires bounded RGBA texture pixels');
          const color=key==='map' || key==='emissiveMap';
          const convert=color && original.colorSpace==='linear';
          const pages=convert ? convertedPages : rawPages;
          let item=pages.get(source);
          if (!item) {
            item={source,width,height,convert,level:0,refs:[]};
            while (item.width>4096 || item.height>4096 || item.width*item.height*4>pageLimit) reduce(item);
            pages.set(source,item);
            inputs.push(item);
          }
          if (color) item.color=true;
          else item.linear=true;
          item.refs.push({material,key,texture:original,role:color?'srgb':'linear'});
        }
      }
    });
    if (inputs.length>95) throw RangeError('Wing world texture page budget reached');
    for (const item of inputs) total+=bytes(item);
    while (total>worldLimit) {
      let best,charge=0;
      for (const item of inputs) {
        if (item.width===1 && item.height===1) continue;
        const size=bytes(item);
        // Preserve color detail for longer than same-resolution data maps.
        const priority=item.color ? size/2 : size;
        if (priority>charge) {best=item;charge=priority;}
      }
      if (!best) throw RangeError('Wing world cannot fit its environment texture');
      total-=bytes(best);
      reduce(best);
      total+=bytes(best);
    }
    for (const item of inputs) publish(item);
    apply(set);
  }
  return {plan,apply};
}
