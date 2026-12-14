// SPDX-License-Identifier: Apache-2.0
import {Mesh3D,Texture3D,isTexturePixels3D} from '@egret/engine/world3d';
import {validateIblCube} from './world3d-ibl.mjs';
import {materialColorPages} from './world-texture-residency.mjs';

const COLOR = ['map','emissiveMap'];
const DATA = ['normalMap','metallicRoughnessMap','occlusionMap'];

/**
 * Snapshot the pixel resources actually referenced by a live scene, without
 * owning or rewriting its materials. The outer portable scene remains the GPU
 * publication/recovery owner. One CPU identity may need both native views.
 */
export function createNativeWorldPageRegistry({firstSlot=1,lastSlot=191,maxBytes=48*1024*1024,signal,exclusiveWorld=false}={}) {
  if(!Number.isInteger(firstSlot)||!Number.isInteger(lastSlot)||firstSlot<1||lastSlot>255||firstSlot>lastSlot||
      !Number.isSafeInteger(maxBytes)||maxBytes<4||maxBytes>64*1024*1024)
    throw RangeError('Invalid native world page registry limits');
  let entries=new Map(),pages=Object.freeze([]),closed=false,bytes=0;
  function check() {
    if(signal?.aborted) throw signal.reason;
    if(closed) throw Error('Native world page registry closed');
  }
  function dispose() {
    if(closed)return;closed=true;entries.clear();pages=Object.freeze([]);bytes=0;
    signal?.removeEventListener('abort',dispose);
  }
  check();signal?.addEventListener('abort',dispose,{once:true});

  function collect(scene) {
    if(!scene||typeof scene.traverse!=='function')throw TypeError('Expected a native World3D scene');
    const used=new Map();
    let total=0;
    function add(texture,role,base=false) {
      if(texture===undefined)return;
      if(!(texture instanceof Texture3D)||texture.isDisposed||texture.colorSpace!==role)
        throw TypeError('Native world texture must be live with its declared color space');
      addSource(texture.source,texture,role,base);
    }
    function addSource(source,owner,role,base=false){
      if(!isTexturePixels3D(source)||!Number.isInteger(source.width)||!Number.isInteger(source.height)||
          source.width<1||source.height<1||source.width>4096||source.height>4096||
          source.data.byteLength!==source.width*source.height*4||source.data.byteLength>16*1024*1024)
        throw TypeError('Native world texture requires bounded straight CPU RGBA bytes');
      let item=used.get(source);
      if(!item) {
        total+=source.data.byteLength;
        if(total>maxBytes)throw RangeError('Native world page byte budget reached');
        if(used.size>=lastSlot-firstSlot+1)throw RangeError('Native world page slot budget reached');
        used.set(source,item={source,width:source.width,height:source.height,pixels:source.data,
          worldColor:false,worldData:false,materialColor:exclusiveWorld===true,versions:new Map()});
      }
      item.versions.set(owner,owner.version);
      if(!base)item.materialColor=false;
      if(role==='srgb')item.worldColor=true;else item.worldData=true;
    }
    if(scene.environment!==undefined){
      const cube=scene.environment,{faces,colorSpace}=validateIblCube(cube);
      for(const face of faces)addSource(face,cube,colorSpace);
    }
    scene.traverse(node=>{
      check();
      if(!(node instanceof Mesh3D))return;
      for(const material of Array.isArray(node.material)?node.material:[node.material]) {
        if(material?.isDisposed)throw Error('A disposed native material remains bound to a mesh');
        for(const slot of COLOR)add(material?.[slot],'srgb',slot==='map'&&material?.alphaMode==='opaque');
        for(const slot of DATA)add(material?.[slot],'linear');
        // Reflection targets and unsupported material samplers retain their
        // independent render contracts; IBL above owns only the authored cube faces.
      }
    });
    return {used,total};
  }

  function capture(scene) {
    check();
    const {used,total}=collect(scene),next=new Map(),occupied=new Set();
    for(const source of used.keys()) {
      const old=entries.get(source);
      if(old)occupied.add(old.page.slot);
    }
    function allocate() {
      for(let slot=firstSlot;slot<=lastSlot;slot++)if(!occupied.has(slot)) {occupied.add(slot);return slot;}
      throw RangeError('Native world page slot budget reached');
    }
    for(const [source,item] of used) {
      check();
      const old=entries.get(source);
      const slot=old?.page.slot??allocate();
      const viewsChanged=!old||old.page.worldColor!==item.worldColor||old.page.worldData!==item.worldData||
        materialColorPages.has(old.page)!==item.materialColor;
      const contentChanged=!old||old.page.width!==item.width||old.page.height!==item.height||
        [...item.versions].some(([texture,version])=>!old.versions.has(texture)||old.versions.get(texture)!==version);
      const pixelChanged=contentChanged&&(!old||old.pixels.byteLength!==item.pixels.byteLength||
        !old.pixels.every((value,index)=>value===item.pixels[index]));
      const dimensionsChanged=!old||old.page.width!==item.width||old.page.height!==item.height;
      const pixels=pixelChanged||!old?item.pixels.slice():old.pixels;
      const page=viewsChanged||pixelChanged||dimensionsChanged?Object.freeze({
        slot,source,width:item.width,height:item.height,worldColor:item.worldColor,worldData:item.worldData,
        // The bridge may transfer a buffer. Keep the retained recovery source
        // immutable even when a caller writes to its copy.
        pixels(){check();return pixels.slice();}
      }):old.page;
      if(item.materialColor && page!==old?.page)materialColorPages.add(page);
      next.set(source,{page,pixels,versions:item.versions});
    }
    check();
    const result=[...next.values()].map(entry=>entry.page).sort((a,b)=>a.slot-b.slot);
    // Install only after all material/source/limits and allocations succeeded.
    entries=next;bytes=total;
    if(result.length!==pages.length||result.some((page,index)=>page!==pages[index]))pages=Object.freeze(result);
    return pages;
  }
  return Object.freeze({capture,dispose,get pages(){return pages;},snapshot:()=>Object.freeze({pages:pages.length,bytes,closed})});
}
