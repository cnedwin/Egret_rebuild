// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {metalSources, shaderSource2D} from './metal-libraries.mjs';

const world = readFileSync(new URL('./app/World.metal',import.meta.url),'utf8');
const quad = readFileSync(new URL('./app/Quad.metal',import.meta.url),'utf8');
const name = source => 'Egret-' + createHash('sha256').update(source).digest('hex');
const msl = 'float4 customFragment(float4 c,float3 p,float3 n,float2 uv,constant float4* parameters){return c;}';
const mslNormal = 'float3 customNormal(float3 n,float3 p,float2 uv,constant float4* parameters){return n;}';
const mslVertex = 'float3 customVertex(float3 p,float3 o,float3 n,float2 uv,float4 c,constant float4* parameters){return p;}';
const post = 'float3 customPost(float3 c,float2 uv,constant float4* parameters,texture2d<float> scene,depth2d<float> depth,constant float4x4& inverseProjection){return c;}';
const shader = {key:'sample',msl,mslNormal,mslVertex};

test('fixed and declared libraries use the runtime stage order and exact raw source', () => {
  const sources = metalSources(quad,world,{materials:[{shader},{shader:{...shader,key:'alias'}}],post});
  assert.equal(sources.size,6);
  assert.equal(sources.get('Quad'),quad);
  assert.equal(sources.get('World'),world);
  const prefix = '#define EGRET_METAL_FRAGMENT_HOOK 1\n#define EGRET_METAL_NORMAL_HOOK 1\n#define EGRET_METAL_VERTEX_HOOK 1\n';
  for (const source of [
    '#define EGRET_METAL_WATER 1\n'+world, '#define EGRET_METAL_THIN_TRANSMISSION 1\n'+world,
    prefix+world.replace('/* EGRET_METAL_MATERIAL_SOURCE */',[msl,mslNormal,mslVertex,''].join('\n')),
    '#define EGRET_METAL_POST_HOOK 1\n'+world.replace('/* EGRET_METAL_POST_SOURCE */',post)
  ]) assert.equal(sources.get(name(source)),source);
  const changed = metalSources(quad,world,{materials:[{shader:{...shader,msl:msl+' '}}]});
  assert.equal([...changed.keys()].filter(key=>!sources.has(key)).length,1);
  assert.equal(metalSources(quad,world).size,4);
});

test('custom 2D shaders are the source that the player makes of their descriptions', () => {
  const template = readFileSync(new URL('./app/Shader2D.metal',import.meta.url),'utf8');
  const fragment = 'float4 s2d_fragment(float4 color, float2 uv) {\n    return color;\n}\n', vertex = 'float2 s2d_vertex(float2 position, float2 uv) { return position; }';
  const one = {drawing:'direct',alpha:'straight',usesLocal:false,textures:[],fragment};
  const two = {drawing:'direct',alpha:'premultiplied',appliesTint:true,usesLocal:true,fragment,vertex,
    textures:[{kind:'data',wrap:'clamp',filter:'linear'},{kind:'color',wrap:'repeat',filter:'linear'},{kind:'color',wrap:'repeat',filter:'nearest'}]};
  const [before,after] = template.split('/* EGRET_SHADER_2D_FUNCTIONS */');
  const defines = (...values) => ['HEAD','PREMULTIPLIED','TINTS','MOVES','FILTERS','DATA','REPEAT','SMOOTH'].map((key,i) => `#define S2D_${key} ${values[i]}\n`).join('');
  assert.equal(shaderSource2D(template,one),defines('0u',0,0,0,0,'0u','0u','0u')+before+fragment+'\n\n'+after);
  assert.equal(shaderSource2D(template,two),defines('2u',1,1,1,0,'1u','6u','3u')+before+fragment+'\n'+vertex+'\n'+after);
  const sources = metalSources(quad,world,{shaders2D:[one,{...one,name:'alias'},two]},template);
  assert.equal(sources.size,6);
  assert.equal(sources.get(name(shaderSource2D(template,two))),shaderSource2D(template,two));
  for (const wrong of [null,{},{...one,drawing:'other'},{...one,vertex},{...one,textures:Array(5).fill({})},{...one,fragment:1}])
    assert.throws(() => metalSources(quad,world,{shaders2D:[wrong]},template),/custom 2D shader/);
  assert.throws(() => metalSources(quad,world,{shaders2D:[one]}),/slot/);
});

test('the build refuses bad plans before handing sources to the compiler', () => {
  for (const plan of [null,[],{post:msl},{materials:[{shader:{...shader,msl:'#define X 1\n'+msl}}]},
    {materials:[{shader,variants:[4]}]},{materials:[{shader},{shader:{...shader,msl:msl+' '}}]},
    {materials:Array.from({length:17},()=>({shader}))},{material:[]}
  ]) {
    assert.throws(()=>metalSources(quad,world,plan));
  }
  assert.throws(()=>metalSources(quad,world+world,{post}),/slot/);
  assert.throws(()=>metalSources(quad,'',{materials:[{shader}]}),/slot/);
});
