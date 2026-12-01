// SPDX-License-Identifier: Apache-2.0
// DPT1: depth-based scene effects use the exact current camera projection.
import {validateMetalStage} from './world3d-metal-source.mjs';
import {mat4Invert} from '@egret/engine/world3d';
const refuse=reason=>{throw new RangeError('Native World3D depth post: '+reason);};
const identifier=/^[A-Za-z_][A-Za-z_0-9]*$/;
const unsupported=/^(?:main|discard|uniform|layout|buffer|shared|attribute|varying|precision|subroutine|[iu]?sampler\w*|[iu]?image\w*|texture\w*|texelFetch\w*|gl_\w*)$/;
const limits=Object.freeze({sourceBytes:8192,headerBytes:160});
function object(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!keys.includes(k)))refuse('invalid options');}
function scalar(value,min,max,label){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)refuse(label);return value;}
// Trusted bundled hooks are compiled by the owning GLES renderer, not evaluated
// by JavaScript. The structural gate forbids arbitrary external resource declarations.
function validateSource(text){
  if(typeof text!=='string'||!text.length||text.length>limits.sourceBytes||!(/^[\t\n\r\x20-\x7e]+$/).test(text))refuse('invalid GLSL post source');
  const body=text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ');
  if(body.includes('/*')||body.includes('*/')||body.includes('#'))refuse('unsupported preprocessor or comment');
  const tokens=body.match(/[A-Za-z_][A-Za-z_0-9]*|[^\s]/g)??[];
  if(tokens.some(t=>t!=='gl_FragCoord'&&unsupported.test(t)))refuse('unsupported external symbol');
  const stack=[];let entry=-1;
  for(let i=0;i<tokens.length;i++){
    const t=tokens[i];
    if(t==='customPost'){if(entry!==-1||stack.length)refuse('invalid post entry scope');entry=i;}
    if(['(','[','{'].includes(t))stack.push(t);
    else if(t===')'||t===']'||t==='}')if(stack.pop()!==({')':'(',']':'[','}':'{'}[t]))refuse('unbalanced source');
  }
  const signature=['vec3','customPost','(','vec3','',',','vec2','',')','{'];
  if(stack.length||entry<=0||!signature.every((t,i)=>t?tokens[entry-1+i]===t:identifier.test(tokens[entry-1+i]??'')))refuse('expected vec3 customPost(vec3 color,vec2 uv)');
}
export function encodeWorldDepthPost(camera,ssao,custom,{metal=false}={}){
  if(ssao===undefined&&custom===undefined)return undefined;
  let ao=[0,0,0];if(ssao!==undefined){object(ssao,['radius','intensity','bias']);ao=[scalar(ssao.radius??.5,.001,64,'SSAO radius'),scalar(ssao.intensity??1,0,4,'SSAO intensity'),scalar(ssao.bias??.025,0,1,'SSAO bias')];}
  const inverse=new Float32Array(16);if(!mat4Invert(inverse,camera.projectionMatrix)||!inverse.every(Number.isFinite))refuse('singular camera projection');
  let source='',uniforms=new Float32Array(16);
  if(custom!==undefined){
    if(!custom||typeof custom.key!=='string'||!custom.key.length||custom.key.length>128||/[^!-~]|[|/]/.test(custom.key)||
      !(custom.uniforms instanceof Float32Array)||custom.uniforms.length!==16||!custom.uniforms.every(Number.isFinite))refuse('invalid custom post');
    source=metal?custom.msl:custom.glsl;if(metal)validateMetalStage(source,'customPost');else validateSource(source);uniforms=new Float32Array(custom.uniforms);
  }
  const bytes=new Uint8Array(limits.headerBytes+((source.length+3)&~3)),v=new DataView(bytes.buffer);
  [0x31545044,bytes.length,(ssao!==undefined?1:0)|(custom!==undefined?(metal?6:2):0),source.length].forEach((n,i)=>v.setUint32(4*i,n,true));
  inverse.forEach((n,i)=>v.setFloat32(16+4*i,n,true));ao.forEach((n,i)=>v.setFloat32(80+4*i,n,true));
  uniforms.forEach((n,i)=>v.setFloat32(96+4*i,n,true));for(let i=0;i<source.length;i++)bytes[160+i]=source.charCodeAt(i);
  return bytes;
}
