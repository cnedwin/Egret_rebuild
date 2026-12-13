// SPDX-License-Identifier: Apache-2.0
import {Mesh3D,Texture3D,isTexturePixels3D} from '@egret/engine/world3d';

// The shared native player reserves at most 48 MiB for a world. Its GPU
// allocation includes mip levels and a second, linear view for data maps.
const views = ['map','emissiveMap','normalMap','metallicRoughnessMap','occlusionMap'];
const worldLimit = 48*1024*1024;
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

export function createWingTextures(report) {
  const cache=new WeakMap();
  let swaps=[];
  function apply(set) {
    for (const [material,key,texture] of swaps) set(material,key,texture);
  }
  function plan(scene,set) {
    swaps=[];
    const inputs=new Map();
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
          const texture=material[key];
          if (!texture) continue;
          if (!(texture instanceof Texture3D) || texture.isDisposed || !isTexturePixels3D(texture.source))
            throw TypeError('Wing world requires live native texture pixels');
          const source=texture.source;
          let item=inputs.get(source);
          if (!item) {
            item={source,width:source.width,height:source.height,level:0,refs:[]};
            inputs.set(source,item);
          }
          if (key==='map' || key==='emissiveMap') item.color=true;
          else item.linear=true;
          item.refs.push({material,key,texture});
        }
      }
    });
    if (inputs.size>95) throw RangeError('Wing world texture page budget reached');
    for (const item of inputs.values()) total+=bytes(item);
    while (total>worldLimit) {
      let best,charge=0;
      for (const item of inputs.values()) {
        if (item.width===1 && item.height===1) continue;
        const size=bytes(item);
        // Preserve color detail for longer than same-resolution data maps.
        const priority=item.color ? size/2 : size;
        if (priority>charge) {best=item;charge=priority;}
      }
      if (!best) throw RangeError('Wing world cannot fit its environment texture');
      total-=bytes(best);
      best.width=Math.max(1,best.width>>1);
      best.height=Math.max(1,best.height>>1);
      best.level++;
      total+=bytes(best);
    }
    for (const {source,level,refs} of inputs.values()) {
      if (!level) continue;
      report('texture-mip-budget');
      let held=cache.get(source);
      if (!held || held.level!==level || refs.some(({texture})=>held.versions.get(texture)!==texture.version)) {
        let pixels=source;
        for (let i=0; i<level; i++) pixels=half(pixels);
        held={level,pixels,copies:new WeakMap(),versions:new WeakMap()};
        cache.set(source,held);
      }
      for (const {material,key,texture} of refs) {
        let copy=held.copies.get(texture);
        if (!copy) {
          copy=new Texture3D(held.pixels,texture);
          held.copies.set(texture,copy);
          held.versions.set(texture,texture.version);
        }
        for (const field of ['wrapS','wrapT','minFilter','magFilter','anisotropy','mipmaps',
          'colorSpace','flipY','channel','rotation']) copy[field]=texture[field];
        copy.offset.set(texture.offset);
        copy.repeat.set(texture.repeat);
        swaps.push([material,key,copy]);
      }
    }
    apply(set);
  }
  return {plan,apply};
}
