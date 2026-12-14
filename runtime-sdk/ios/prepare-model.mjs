// SPDX-License-Identifier: Apache-2.0
import {createHash} from 'node:crypto';
import {MAX_GLB_BYTES} from '../project/glb-container.mjs';

// This optional build step never resolves a URI. Only a single ordinary GLB
// buffer with isolated, tightly packed views can be rewritten. All ownership
// and ranges are checked before a new accessor or output is allocated.
const align = n => Math.ceil(n/4)*4;
const natural = n => Number.isSafeInteger(n)&&n>=0;
const skip = Symbol('retain original GLB');
function check(ok) { if(!ok)throw skip; }
function only(value,keys) {
  check(value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).every(k=>keys.includes(k)));
}
function read(input) {
  check(input.length>=28&&input.length<=MAX_GLB_BYTES&&input.readUInt32LE()===0x46546c67&&
    input.readUInt32LE(4)===2&&input.readUInt32LE(8)===input.length&&input.readUInt32LE(16)===0x4e4f534a);
  const end=20+input.readUInt32LE(12),start=end+8;
  check(end%4===0&&end<=512*1024&&start<input.length&&input.readUInt32LE(end)===input.length-start&&
    input.readUInt32LE(end+4)===0x004e4942);
  let doc;
  try {
    doc=JSON.parse(new TextDecoder('utf8',{fatal:true}).decode(input.subarray(20,end)),(key,value)=>{
      check(!['extensions','extensionsUsed','extensionsRequired','uri','__proto__'].includes(key));
      if(key==='extras'){only(value,['name']);check(typeof value.name==='string');}
      if(typeof value==='number')check(Number.isFinite(value));
      return value;
    });
  } catch { throw skip; }
  only(doc,['asset','scene','scenes','nodes','meshes','skins','animations','materials','images',
    'samplers','textures','accessors','buffers','bufferViews']);
  check(doc.asset?.version==='2.0'&&Array.isArray(doc.buffers)&&doc.buffers.length===1&&
    Array.isArray(doc.meshes)&&doc.meshes.length>0&&Array.isArray(doc.accessors)&&
    Array.isArray(doc.bufferViews)&&doc.bufferViews.length<=4096);
  only(doc.asset,['version','generator','copyright','minVersion']);
  only(doc.buffers[0],['name','byteLength']);
  const size=doc.buffers[0].byteLength;
  check(natural(size)&&align(size)===input.length-start);
  let cursor=0;
  const chunks=doc.bufferViews.map(view=>{
    only(view,['buffer','byteOffset','byteLength','target','name']);
    const offset=view.byteOffset===undefined?0:view.byteOffset,len=view.byteLength;
    check(view.buffer===0&&natural(offset)&&offset===align(cursor)&&natural(len)&&len>0&&len<=size-offset);
    for(let i=cursor;i<offset;i++)check(input[start+i]===0);
    cursor=offset+len;
    return input.subarray(start+offset,start+cursor);
  });
  check(cursor<=size&&size<=align(cursor));
  return {doc,chunks};
}

function inspect(doc,chunks) {
  const occupied=new Set();
  function claim(index) {
    check(natural(index)&&index<chunks.length&&!occupied.has(index));
    occupied.add(index);
  }
  for(const key of ['images','skins','animations','nodes','scenes','textures','materials','samplers'])
    check(doc[key]===undefined||Array.isArray(doc[key]));
  for(const image of doc.images??[]) {
    only(image,['name','mimeType','bufferView']);
    check(['image/jpeg','image/png'].includes(image.mimeType));
    claim(image.bufferView);
  }
  const entries=doc.accessors.map(a=>{
    only(a,['name','bufferView','byteOffset','type','componentType','count','min','max','normalized']);
    claim(a.bufferView);
    check(typeof a.type==='string'&&Number.isInteger(a.componentType)&&
      (a.normalized===undefined||typeof a.normalized==='boolean')&&(!a.normalized||[5121,5123].includes(a.componentType)));
    const width={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}[a.type];
    const unit={5121:1,5123:2,5125:4,5126:4}[a.componentType];
    check(natural(a.count)&&a.count&&(a.byteOffset===undefined||a.byteOffset===0)&&
      width*unit*a.count===chunks[a.bufferView].length);
    for(const bound of [a.min,a.max])if(bound!==undefined)
      check(Array.isArray(bound)&&bound.length===width&&bound.every(Number.isFinite));
    return {a,uses:0};
  });
  check(occupied.size===chunks.length);
  function use(index,role) {
    check(natural(index)&&index<entries.length);
    const entry=entries[index];
    check(!entry.uses||entry.role===role);
    entry.role=role;entry.uses++;
    return entry;
  }
  for(const mesh of doc.meshes) {
    only(mesh,['name','primitives','extras']);
    check(Array.isArray(mesh.primitives)&&mesh.primitives.length>0);
    for(const p of mesh.primitives) {
      only(p,['attributes','indices','material','mode']);
      only(p.attributes,['POSITION','NORMAL','TANGENT','TEXCOORD_0','TEXCOORD_1','COLOR_0','JOINTS_0','WEIGHTS_0']);
      check(natural(p.attributes.POSITION));
      const vertices=entries[p.attributes.POSITION]?.a.count;
      check(vertices&&((p.attributes.JOINTS_0===undefined)===(p.attributes.WEIGHTS_0===undefined)));
      for(const [role,index] of Object.entries(p.attributes))check(use(index,role).a.count===vertices);
      if(p.indices!==undefined){
        const entry=use(p.indices,'indices');
        entry.limit=Math.min(entry.limit??vertices,vertices);
      }
    }
  }
  for(const skin of doc.skins??[]) {
    only(skin,['name','inverseBindMatrices','skeleton','joints']);
    if(skin.inverseBindMatrices!==undefined)use(skin.inverseBindMatrices,'skin');
  }
  const samplers=[];
  for(const clip of doc.animations??[]) {
    only(clip,['name','samplers','channels']);
    check(Array.isArray(clip.samplers)&&Array.isArray(clip.channels));
    const tracks=clip.samplers.map(s=>{
      only(s,['input','output','interpolation']);
      return {input:use(s.input,'time'),output:use(s.output,'track'),mode:s.interpolation??'LINEAR',paths:[]};
    });
    for(const channel of clip.channels) {
      only(channel,['sampler','target']);
      only(channel.target,['node','path']);
      check(natural(channel.sampler)&&tracks[channel.sampler]);
      tracks[channel.sampler].paths.push(channel.target.path);
    }
    samplers.push(...tracks);
  }
  check(entries.every(e=>e.uses));
  return {entries,samplers};
}

// Round UVs to the nearest UNORM16 value. Largest-remainder rounding keeps
// each four-weight row at a sum of exactly 65535 without changing joint
// order or giving a zero influence a positive weight.
function quantize(a,data,weights) {
  const width=weights?4:2;
  const result=Buffer.alloc(data.length/2),min=Array(width).fill(65535),max=Array(width).fill(0);
  const row=Array(width),fraction=Array(width);
  for(let i=0;i<a.count;i++){
    let sum=0;
    for(let c=0;c<width;c++){
      const value=data.readFloatLE((i*width+c)*4);
      if(!(value>=0&&value<=1))return data; // Never clamp a tiled UV.
      row[c]=value;sum+=value;
    }
    if(weights){
      if(Math.abs(sum-1)>1e-6)return data;
      let left=65535;
      for(let c=0;c<4;c++){
        const exact=row[c]*65535/sum;
        row[c]=Math.floor(exact);fraction[c]=exact-row[c];left-=row[c];
      }
      for(;left>0;left--){
        const c=fraction.indexOf(Math.max(...fraction));
        row[c]++;fraction[c]=-1;
      }
    }else for(let c=0;c<width;c++)row[c]=Math.round(row[c]*65535);
    for(let c=0;c<width;c++){
      result.writeUInt16LE(row[c],(i*width+c)*2);
      min[c]=Math.min(min[c],row[c]);max[c]=Math.max(max[c],row[c]);
    }
  }
  a.componentType=5123;a.normalized=true;
  if(a.min)a.min=min;
  if(a.max)a.max=max;
  return result;
}

function pack({a,role,limit},data) {
  if(a.normalized!==undefined&&a.normalized!==false)return data;
  if(role==='indices'&&a.type==='SCALAR'&&a.componentType===5125){
    const result=Buffer.alloc(data.length/2);
    for(let i=0;i<a.count;i++){
      const value=data.readUInt32LE(4*i);
      check(value<limit);
      if(value>=65535)return data; // 65535 is reserved for restart.
      result.writeUInt16LE(value,2*i);
    }
    a.componentType=5123;
    return result;
  }
  if(a.componentType===5126){
    if((role==='TEXCOORD_0'||role==='TEXCOORD_1')&&a.type==='VEC2')return quantize(a,data,false);
    if(role==='WEIGHTS_0'&&a.type==='VEC4')return quantize(a,data,true);
  }
  return data;
}

// Remove only redundant constant samples. Keep the first and last timestamp,
// both ends of linear plateaus, shared channels, rotations and spline tangents.
function trim({input,output,mode,paths},chunks) {
  const t=input.a,v=output.a;
  if(input.uses!==1||output.uses!==1||paths.length!==1||!['translation','scale'].includes(paths[0])||
     !['LINEAR','STEP'].includes(mode)||t.count<3||t.count!==v.count||t.type!=='SCALAR'||v.type!=='VEC3'||
     t.componentType!==5126||v.componentType!==5126||t.normalized||v.normalized)return;
  const times=chunks[t.bufferView],values=chunks[v.bufferView];
  const same=(i,j)=>values.subarray(12*i,12*i+12).equals(values.subarray(12*j,12*j+12));
  let count=0,previous=-1;
  const keep=new Uint8Array(t.count);
  for(let i=0;i<t.count;i++){
    const time=times.readFloatLE(4*i);
    if(!Number.isFinite(time)||time<0||time<=previous)return;
    previous=time;
    if(i&&i+1<t.count&&same(i,i-1)&&(mode==='STEP'||same(i,i+1)))continue;
    keep[i]=1;count++;
  }
  if(count===t.count)return;
  for(const [a,width] of [[t,4],[v,12]]){
    const result=Buffer.alloc(width*count),source=chunks[a.bufferView];
    let offset=0;
    for(let i=0;i<a.count;i++)if(keep[i]){
      source.copy(result,offset,i*width,(i+1)*width);offset+=width;
    }
    chunks[a.bufferView]=result;a.count=count;
  }
}

function rewrite(input) {
  const {doc,chunks}=read(input);
  const {entries,samplers}=inspect(doc,chunks);
  for(const entry of entries){
    const i=entry.a.bufferView;
    chunks[i]=pack(entry,chunks[i]);
  }
  for(const sampler of samplers)trim(sampler,chunks);
  const byDigest=new Map();
  let size=0;
  for(const [i,data] of chunks.entries()){
    const key=createHash('sha256').update(data).digest('hex'),prior=byDigest.get(key);
    const view=doc.bufferViews[i];
    view.byteLength=data.length;
    if(prior){
      check(data.equals(prior.data));
      view.byteOffset=prior.offset;
    }else{
      view.byteOffset=size;
      byDigest.set(key,{offset:size,data});
      size+=align(data.length);
    }
  }
  if(size>=doc.buffers[0].byteLength)return input;
  doc.buffers[0].byteLength=size;
  const text=Buffer.from(JSON.stringify(doc)),end=20+align(text.length),length=end+8+size;
  if(length>=input.length)return input;
  const result=Buffer.alloc(length);
  input.copy(result,0,0,20);result.writeUInt32LE(length,8);result.writeUInt32LE(end-20,12);
  result.fill(32,20,end);text.copy(result,20);
  result.writeUInt32LE(size,end);result.writeUInt32LE(0x004e4942,end+4);
  for(const {offset,data} of byDigest.values())data.copy(result,end+8+offset);
  return result;
}

export function optimizeModel(input) {
  if(!Buffer.isBuffer(input))return input;
  try { return rewrite(input); }
  catch(error) {
    if(error===skip||error instanceof RangeError)return input;
    throw error;
  }
}
