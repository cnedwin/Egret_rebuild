// SPDX-License-Identifier: Apache-2.0
// Trusted packaged Metal hook source. Structural validation protects the stage
// contract; it is not a sandbox or a GLSL translator.
const identifier=/^[A-Za-z_][A-Za-z_0-9]*$/;
const parameters=['constant','float4','*','parameters'];
const signatures={
  customFragment:['float4','customFragment','(','float4',null,',','float3',null,',','float3',null,',','float2',null,',',...parameters,')','{'],
  customSurface:['float4','customSurface','(','float4',null,',','float3',null,',','float3',null,',','float2',null,',','float4',null,',','float3',null,',',...parameters,')','{'],
  customNormal:['float3','customNormal','(','float3',null,',','float3',null,',','float2',null,',',...parameters,')','{'],
  customVertex:['float3','customVertex','(','float3',null,',','float3',null,',','float3',null,',','float2',null,',','float4',null,',',...parameters,')','{'],
  customPost:['float3','customPost','(','float3',null,',','float2',null,',',...parameters,',','texture2d','<','float','>','scene',',','depth2d','<','float','>','depth',',','constant','float4x4','&','inverseProjection',')','{']
};
const resources=/^(?:main|vertex|fragment|kernel|device|threadgroup|threadgroup_imageblock|ray_data|object_data|texture\w*|depth\d\w*|sampler|buffer|argument_buffer|atomic\w*)$/;
const refuse=reason=>{throw new RangeError('Composable native Metal hook: '+reason);};
export function validateMetalStage(text,hook){
  if(typeof text!=='string'||!text.length||text.length>16384||!/^[\t\n\r\x20-\x7e]+$/.test(text))refuse('invalid source');
  const body=text.replace(/\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g,' ');
  if(body.includes('/*')||body.includes('*/')||body.includes('#')||/\[\s*\[/.test(body))refuse('unsupported source directives');
  const tokens=body.match(/[A-Za-z_][A-Za-z_0-9]*|[^\s]/g)??[],stack=[];
  // A surface occupies the existing fragment slot. Only its function name
  // outside comments can select the longer form and larger byte budget.
  const surface=hook==='customFragment'&&tokens.some((t,i)=>t==='customSurface'&&tokens[i+1]==='(');
  if(!surface&&text.length>8192)refuse('invalid source');
  const entry=surface?'customSurface':hook;
  const sig=signatures[entry];if(!sig)refuse('unknown stage');
  const found=tokens.flatMap((token,i)=>token===entry?[i]:[]);
  if(found.length!==1)refuse('exact stage definition required');
  const index=found[0],begin=index-1,open=begin+sig.length-1;
  if(begin<0||sig.some((word,i)=>word===null?!identifier.test(tokens[begin+i]??''):tokens[begin+i]!==word))refuse('invalid hook signature');
  let end=-1;const discards=[];
  for(let i=0;i<tokens.length;i++){
    const token=tokens[i],inSignature=i>=begin&&i<open;
    if(Object.hasOwn(signatures,token)&&(token!=='customSurface'||tokens[i+1]==='(')&&i!==index)refuse('duplicate or different stage');
    if(i===index&&stack.length!==0)refuse('top-level stage required');
    if(!inSignature&&resources.test(token))refuse('unsupported external shader symbol');
    if(!inSignature&&token==='constant')refuse('unsupported external parameter');
    if(!inSignature&&token==='parameters'&&!(tokens[i+1]==='['&&/^[0-3]$/.test(tokens[i+2])&&tokens[i+3]===']'))refuse('expected parameters[0..3]');
    if(token==='discard_fragment')discards.push(i);
    if(!inSignature&&hook==='customPost'&&['sample','read','get_width','get_height','write'].includes(token))refuse('use sceneColor or sceneDepth helper');
    if('([{'.includes(token))stack.push(token);
    else if(')]}'.includes(token)){
      if(stack.pop()!=='([{'[')]}'.indexOf(token)])refuse('unbalanced delimiters');
      if(token==='}'&&!stack.length&&i>open&&end<0)end=i;
    }
  }
  if(stack.length||end<=open)refuse('incomplete hook');
  if(discards.some(i=>hook!=='customFragment'||i<=open||i>=end))refuse('discard only inside fragment hook');
  return text;
}
