// SPDX-License-Identifier: Apache-2.0
// Immutable, trusted project GLSL hooks. These structural checks are not a GPU sandbox.
import {validateMetalStage} from './world3d-metal-source.mjs';
export const HOOK_CATALOG=0x31534b48,HOOK_DRAWS=0x31444b48;
const HEADER=16,ENTRY=20,ROW=72,MAX_SOURCES=16,MAX_VARIANTS=32,MAX_SOURCE=8192,MAX_BYTES=65532,MAX_DRAWS=4096;
const align=n=>(n+3)&~3;
const identifier=/^[A-Za-z_][A-Za-z_0-9]*$/;
const hookNames=new Set(['customFragment','customNormal','customVertex']);
const signatures={
  customFragment:['vec4','customFragment','(','vec4',null,',','vec3',null,',','vec3',null,',','vec2',null,')','{'],
  customNormal:['vec3','customNormal','(','vec3',null,',','vec3',null,',','vec2',null,')','{'],
  customVertex:['vec3','customVertex','(','vec3',null,',','vec3',null,',','vec3',null,',','vec2',null,',','vec4',null,')','{']
};
const forbidden=/^(?:main|uniform|layout|buffer|shared|attribute|varying|precision|subroutine|[iu]?sampler\w*|[iu]?image\w*|texture\w*|texelFetch\w*|gl_\w*)$/;
function refuse(reason){throw new RangeError('Composable native GLSL hook: '+reason);}
function stage(text,hook){
  if(text===undefined)return '';
  if(typeof text!=='string'||!text.length||text.length>MAX_SOURCE||!/^[\t\n\r\x20-\x7e]+$/.test(text))refuse('invalid or oversized ASCII shader source');
  const body=text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ');
  if(body.includes('/*')||body.includes('*/')||body.includes('#'))refuse('invalid comment or preprocessor in hook');
  const tokens=body.match(/[A-Za-z_][A-Za-z_0-9]*|[^\s]/g)??[],stack=[];
  let definition=-1,open=-1,end=-1;const discards=[];
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(forbidden.test(t)||(!stack.length&&['in','out','inout'].includes(t)))refuse('unsupported external shader symbol');
    if(t==='uCustom'&&!(tokens[i+1]==='['&&/^[0-3]$/.test(tokens[i+2])&&tokens[i+3]===']'))refuse('expected declared uCustom[0..3] lane');
    if(hookNames.has(t)){
      if(t!==hook||definition!==-1||stack.length!==0)refuse('exactly one matching top-level hook definition required');
      definition=i;const signature=signatures[hook];open=i+signature.length-2;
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
function shaderStages(shader,admit,metal){
  if(!shader||typeof shader.key!=='string'||!shader.key.length||shader.key.length>128||/[^!-~]|[|/]/.test(shader.key))refuse('invalid shader key');
  const raw=metal?[shader.msl,shader.mslNormal,shader.mslVertex]:[shader.glsl,shader.glslNormal,shader.glslVertex];
  const names=['customFragment','customNormal','customVertex'];
  const stages=raw.map((source,index)=>source===undefined?'':!admit?source:metal?validateMetalStage(source,names[index]):stage(source,names[index]));
  if(!stages.some(Boolean))refuse(metal?'native Metal source required':'native GLSL source required');return stages;
}
/** Explicitly predeclare shader sources and color variants (0 ordinary,1 ordinary LIT,2 instances,3 instances LIT). */
export function createComposableGlslRegistry(declarations){return createRegistry(declarations,false);}
export function createComposableMetalRegistry(declarations){return createRegistry(declarations,true);}
function createRegistry(declarations,metal){
  if(!Array.isArray(declarations)||!declarations.length||declarations.length>MAX_SOURCES)refuse('expected bounded explicit shader declarations');
  const keys=new Map(),bySource=new Map(),programs=[];
  for(const row of declarations){
    const {shader,variants=[0,1,2,3]}=row??{},stages=shaderStages(shader,true,metal),identity=JSON.stringify(stages);
    if(!Array.isArray(variants)||!variants.length||new Set(variants).size!==variants.length||variants.some(v=>!Number.isInteger(v)||v<0||v>3))refuse('invalid shader variants');
    const old=keys.get(shader.key);if(old&&old.identity!==identity)refuse('conflicting shader key source');
    let program=bySource.get(identity);if(!program){program={id:programs.length+1,identity,stages,mask:0};programs.push(program);bySource.set(identity,program);}
    for(const variant of variants)program.mask|=1<<variant;keys.set(shader.key,program);
  }
  const total=programs.reduce((n,p)=>n+ENTRY+p.stages.reduce((b,t)=>b+align(t.length),0),HEADER);
  const variants=programs.reduce((n,p)=>n+[0,1,2,3].filter(v=>p.mask&(1<<v)).length,0);
  if(total>MAX_BYTES||variants>MAX_VARIANTS)refuse('shader catalog byte or variant budget');
  const catalog=new Uint8Array(total),cv=new DataView(catalog.buffer);[HOOK_CATALOG,programs.length,total,Number(metal)].forEach((n,i)=>cv.setUint32(i*4,n,true));
  let at=HEADER;
  for(const p of programs){[p.id,p.mask,...p.stages.map(s=>s.length)].forEach((n,i)=>cv.setUint32(at+i*4,n,true));at+=ENTRY;
    for(const s of p.stages){for(let i=0;i<s.length;i++)catalog[at+i]=s.charCodeAt(i);at+=align(s.length);}}
  return Object.freeze({
    catalog:()=>catalog.slice(),
    draws(drawCount,lit,records){
      if(!Number.isInteger(drawCount)||drawCount<0||drawCount>MAX_DRAWS||typeof lit!=='boolean'||!Array.isArray(records)||records.length>drawCount||HEADER+ROW*records.length>MAX_BYTES)refuse('invalid hook draw bounds');
      const data=new Uint8Array(HEADER+ROW*records.length),v=new DataView(data.buffer);[HOOK_DRAWS,drawCount,records.length,0].forEach((n,i)=>v.setUint32(i*4,n,true));
      let last=-1,at=HEADER;
      for(const {index,material,instance} of records){
        if(!Number.isInteger(index)||index<=last||index>=drawCount||typeof instance!=='boolean')refuse('hook draws require exact painter order');
        const shader=material?.shader,stages=shaderStages(shader,false,metal),p=keys.get(shader.key),variant=Number(lit)+2*Number(instance);
        if(!p||p.identity!==JSON.stringify(stages))refuse('shader source was not declared or changed');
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
