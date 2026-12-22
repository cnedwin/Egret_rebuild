// SPDX-License-Identifier: Apache-2.0
// Immutable, trusted project GLSL hooks. These structural checks are not a GPU sandbox.
import {validateMetalStage} from './world3d-metal-source.mjs';
export const HOOK_CATALOG=0x31534b48,HOOK_DRAWS=0x31444b48;
const HEADER=16,ENTRY=20,ROW=72,MAX_PLAIN=16,MAX_SOURCES=28,MAX_EXPANDED=96*1024,MAX_VARIANTS=32,MAX_SOURCE=8192,MAX_SURFACE=16384,MAX_BYTES=65532,MAX_DRAWS=4096;
const align=n=>(n+3)&~3;
const identifier=/^[A-Za-z_][A-Za-z_0-9]*$/;
const signatures={
  customFragment:['vec4','customFragment','(','vec4',null,',','vec3',null,',','vec3',null,',','vec2',null,')','{'],
  customSurface:['vec4','customSurface','(','vec4',null,',','vec3',null,',','vec3',null,',','vec2',null,',','vec4',null,',','vec3',null,')','{'],
  customNormal:['vec3','customNormal','(','vec3',null,',','vec3',null,',','vec2',null,')','{'],
  customVertex:['vec3','customVertex','(','vec3',null,',','vec3',null,',','vec3',null,',','vec2',null,',','vec4',null,')','{']
};
const forbidden=/^(?:main|uniform|layout|buffer|shared|attribute|varying|precision|subroutine|[iu]?sampler\w*|[iu]?image\w*|texture\w*|texelFetch\w*|gl_\w*)$/;
function refuse(reason){throw new RangeError('Composable native GLSL hook: '+reason);}
function stage(text,hook){
  if(text===undefined)return '';
  if(typeof text!=='string'||!text.length||text.length>MAX_SURFACE||!/^[\t\n\r\x20-\x7e]+$/.test(text))refuse('invalid or oversized ASCII shader source');
  const body=text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ');
  if(body.includes('/*')||body.includes('*/')||body.includes('#'))refuse('invalid comment or preprocessor in hook');
  const tokens=body.match(/[A-Za-z_][A-Za-z_0-9]*|[^\s]/g)??[],stack=[];
  const surface=hook==='customFragment'&&tokens.some((t,i)=>t==='customSurface'&&tokens[i+1]==='(');
  if(!surface&&text.length>MAX_SOURCE)refuse('oversized ASCII shader source');
  const entry=surface?'customSurface':hook;
  let definition=-1,open=-1,end=-1;const discards=[];
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(forbidden.test(t)||(!stack.length&&['in','out','inout'].includes(t)))refuse('unsupported external shader symbol');
    if(t==='uCustom'&&!(tokens[i+1]==='['&&/^[0-3]$/.test(tokens[i+2])&&tokens[i+3]===']'))refuse('expected declared uCustom[0..3] lane');
    if(Object.hasOwn(signatures,t)&&(t!=='customSurface'||tokens[i+1]==='(')){
      if(t!==entry||definition!==-1||stack.length!==0)refuse('exactly one matching top-level hook definition required');
      definition=i;const signature=signatures[entry];open=i+signature.length-2;
      if(i<1||signature.some((expected,n)=>expected===null?!identifier.test(tokens[i-1+n]??''):tokens[i-1+n]!==expected))refuse('invalid hook signature');
    }
    if(t==='discard')discards.push(i);
    if('([{'.includes(t))stack.push(t);
    else if(')]}'.includes(t)){
      if(stack.pop()!=='([{'[')]}'.indexOf(t)])refuse('unbalanced hook delimiters');
      if(t==='}'&&!stack.length&&i>open&&definition!==-1&&end===-1)end=i;
    }
  }
  if(stack.length||definition<1||end<=open)refuse('incomplete hook definition');
  if(discards.some(i=>hook!=='customFragment'||i<=open||i>=end))refuse('discard must be inside the fragment hook body');
  return text;
}
function shaderStages(shader,metal){
  if(!shader||typeof shader.key!=='string'||!shader.key.length||shader.key.length>128||/[^!-~]|[|/]/.test(shader.key))refuse('invalid shader key');
  if(shader.objectSpace)refuse('objectSpace hooks run in the browser renderers only');
  const raw=metal?[shader.msl,shader.mslNormal,shader.mslVertex]:[shader.glsl,shader.glslNormal,shader.glslVertex];
  const names=['customFragment','customNormal','customVertex'];
  const stages=raw.map((source,index)=>source===undefined?'':metal?validateMetalStage(source,names[index]):stage(source,names[index]));
  if(!stages.some(Boolean))refuse(metal?'native Metal source required':'native GLSL source required');return stages;
}
// The registry already validated these sources. Compare each stage directly
// to retain byte identity without serializing kilobytes for every draw.
function matchesStages([fragment,normal,vertex],f='',n='',v=''){
  return fragment===f&&normal===n&&vertex===v;
}
// HKS1 catalogs above 16 programs carry one LZH1 block after the ordinary
// header. Compress once per registry. A bounded search keeps construction
// linear and a fixed output buffer enforces the original wire budget.
function packCatalog(raw){
  const src=raw.subarray(HEADER),out=new Uint8Array(MAX_BYTES),view=new DataView(out.buffer);
  const last=new Int32Array(16384).fill(-1),previous=new Uint16Array(src.length);
  let at=28,start=0;
  function insert(p){
    const key=src[p]|(src[p+1]<<8)|(src[p+2]<<16)|(src[p+3]<<24);
    const slot=Math.imul(key,0x9e3779b1)>>>18,prior=last[slot];
    last[slot]=p;
    if(prior>=0&&p-prior<=65535)previous[p]=p-prior;
  }
  function literals(end){
    while(start<end){
      const length=Math.min(128,end-start);
      if(at+1+length>MAX_BYTES)refuse('packed shader catalog byte budget');
      out[at++]=length-1;out.set(src.subarray(start,start+length),at);
      at+=length;start+=length;
    }
  }
  for(let p=0;p+4<=src.length;){
    insert(p);
    const limit=Math.min(131,src.length-p);
    let length=3,distance=0;
    for(let q=p,tries=0;tries<12&&previous[q];tries++){
      q-=previous[q];
      if(p-q>65535)break;
      let n=0;while(n<limit&&src[p+n]===src[q+n])n++;
      if(n>length){length=n;distance=p-q;if(n===limit)break;}
    }
    if(!distance){p++;continue;}
    literals(p);
    if(at+3>MAX_BYTES)refuse('packed shader catalog byte budget');
    out[at++]=128+length-4;view.setUint16(at,distance,true);at+=2;
    const end=p+length;
    for(p++;p<end&&p+4<=src.length;p++)insert(p);
    start=p=end;
  }
  literals(src.length);
  out.set(raw.subarray(0,HEADER));view.setUint32(8,align(at),true);
  view.setUint32(16,0x31485a4c,true);view.setUint32(20,src.length,true);view.setUint32(24,at-28,true);
  return out.slice(0,align(at));
}
/** Explicitly predeclare shader sources and color variants (0 ordinary,1 ordinary LIT,2 instances,3 instances LIT). */
export function createComposableGlslRegistry(declarations){return createRegistry(declarations,false);}
export function createComposableMetalRegistry(declarations){return createRegistry(declarations,true);}
function createRegistry(declarations,metal){
  if(!Array.isArray(declarations)||!declarations.length||declarations.length>MAX_SOURCES)refuse('expected bounded explicit shader declarations');
  const keys=new Map(),bySource=new Map(),programs=[];
  for(const row of declarations){
    const {shader,variants=[0,1,2,3]}=row??{},stages=shaderStages(shader,metal),identity=JSON.stringify(stages);
    if(!Array.isArray(variants)||!variants.length||new Set(variants).size!==variants.length||variants.some(v=>!Number.isInteger(v)||v<0||v>3))refuse('invalid shader variants');
    const old=keys.get(shader.key);if(old&&old.identity!==identity)refuse('conflicting shader key source');
    let program=bySource.get(identity);if(!program){program={id:programs.length+1,identity,stages,mask:0};programs.push(program);bySource.set(identity,program);}
    for(const variant of variants)program.mask|=1<<variant;keys.set(shader.key,program);
  }
  const total=programs.reduce((n,p)=>n+ENTRY+p.stages.reduce((b,t)=>b+align(t.length),0),HEADER);
  const variants=programs.reduce((n,p)=>n+[0,1,2,3].filter(v=>p.mask&(1<<v)).length,0);
  const packed=programs.length>MAX_PLAIN;
  if(declarations.length>MAX_PLAIN&&(!packed||!programs.some(p=>/\bcustomSurface\s*\(/.test(p.stages[0].replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ')))))refuse('large catalogs require surface programs');
  if((packed?total-HEADER>MAX_EXPANDED:total>MAX_BYTES)||variants>MAX_VARIANTS)refuse('shader catalog byte or variant budget');
  const raw=new Uint8Array(total),cv=new DataView(raw.buffer);[HOOK_CATALOG,programs.length,total,Number(metal)].forEach((n,i)=>cv.setUint32(i*4,n,true));
  let at=HEADER;
  for(const p of programs){[p.id,p.mask,...p.stages.map(s=>s.length)].forEach((n,i)=>cv.setUint32(at+i*4,n,true));at+=ENTRY;
    for(const s of p.stages){for(let i=0;i<s.length;i++)raw[at+i]=s.charCodeAt(i);at+=align(s.length);}}
  const catalog=packed?packCatalog(raw):raw;
  return Object.freeze({
    catalog:()=>catalog.slice(),
    draws(drawCount,lit,records){
      if(!Number.isInteger(drawCount)||drawCount<0||drawCount>MAX_DRAWS||typeof lit!=='boolean'||!Array.isArray(records)||records.length>drawCount||HEADER+ROW*records.length>MAX_BYTES)refuse('invalid hook draw bounds');
      const data=new Uint8Array(HEADER+ROW*records.length),v=new DataView(data.buffer);[HOOK_DRAWS,drawCount,records.length,0].forEach((n,i)=>v.setUint32(i*4,n,true));
      let last=-1,at=HEADER;
      for(const {index,material,instance} of records){
        if(!Number.isInteger(index)||index<=last||index>=drawCount||typeof instance!=='boolean')refuse('hook draws require exact painter order');
        const shader=material?.shader,p=keys.get(shader?.key),variant=Number(lit)+2*Number(instance);
        if(!p||!(metal?matchesStages(p.stages,shader.msl,shader.mslNormal,shader.mslVertex)
                     :matchesStages(p.stages,shader.glsl,shader.glslNormal,shader.glslVertex)))refuse('shader source was not declared or changed');
        if(!(p.mask&(1<<variant)))refuse('shader variant was not prepared');
        if(!['standard','unlit'].includes(material.shading))refuse('unsupported hooked material shading');
        if(!(shader.uniforms instanceof Float32Array)||shader.uniforms.length!==16||!shader.uniforms.every(Number.isFinite))refuse('expected sixteen finite uniforms');
        v.setUint32(at,index,true);v.setUint32(at+4,p.id,true);for(let i=0;i<16;i++)v.setFloat32(at+8+i*4,shader.uniforms[i],true);
        at+=ROW;last=index;
      }
      return data;
    }
  });
}
