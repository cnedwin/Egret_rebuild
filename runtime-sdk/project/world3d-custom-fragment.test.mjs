// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPortableFragmentRegistry, encodeWorldFx, PORTABLE_FRAGMENT_LIMITS } from './world3d-custom-fragment.mjs';

const mix = 'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return vec4(mix(c.rgb, uCustom[0].rgb, uv.x), c.a); }';
const other = 'vec4 customFragment(vec4 c, vec3 p, vec3 n, vec2 uv) { return vec4(c.rg, uv.x, c.a); }';
const shader = (key, glsl = mix) => ({ key, glsl, uniforms: new Float32Array(16) });
const material = (shader, shading = 'standard') => ({ shading, shader });
const view = bytes => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const magic = (bytes, value) => assert.equal(String.fromCharCode(...bytes.subarray(0,4)),value);

test('exact source and variant identity share programs, while uniforms are independent frame snapshots', () => {
  const a=shader('first'),b=shader('second');
  const registry=createPortableFragmentRegistry([{shader:a,variants:[0,1]},{shader:b,variants:[0]}]);
  a.uniforms[0]=0.5;b.uniforms[0]=0.75;
  const catalog=registry.catalog();magic(catalog,'S3D1');assert.equal(view(catalog).getUint32(4,true),2);
  assert.equal(view(catalog).getUint32(16,true),1);assert.equal(view(catalog).getUint32(20,true),0);
  catalog.fill(0);
  assert.equal(view(registry.catalog()).getUint32(4,true),2,'caller cannot mutate the admitted catalog');
  const bytes=registry.draws(5,0,[{index:1,material:material(a)},{index:3,material:material(b)}]);
  magic(bytes,'C3D1');const data=view(bytes);assert.deepEqual([data.getUint32(4,true),data.getUint32(8,true)],[5,2]);
  assert.deepEqual([data.getUint32(16,true),data.getUint32(20,true),data.getFloat32(24,true)],[1,1,0.5]);
  assert.deepEqual([data.getUint32(88,true),data.getUint32(92,true),data.getFloat32(96,true)],[3,1,0.75]);
  a.uniforms.fill(1);assert.equal(data.getFloat32(24,true),0.5);
  assert.equal(view(registry.draws(1,1,[{index:0,material:material(a)}])).getUint32(20,true),2);
  assert.throws(()=>registry.draws(1,1,[{index:0,material:material(b)}]),/variant/);
});

test('a source cannot change behind an admitted identifier or substitute a different hook stage', () => {
  const a=shader('first'), registry=createPortableFragmentRegistry([{shader:a,variants:[0]}]);
  const draw=value=>registry.draws(1,0,[{index:0,material:material(value)}]);
  assert.throws(()=>createPortableFragmentRegistry([{shader:a,variants:[0]},{shader:shader('first',other),variants:[0]}]),/conflicting/);
  assert.throws(()=>draw(shader('unknown')),/not prepared/);
  assert.throws(()=>draw({...a,glsl:other}),/changed/);
  assert.throws(()=>draw({...a,glslNormal:'normal hook'}),/fragment only/);
  assert.throws(()=>draw({...a,wgslVertex:'vertex hook'}),/fragment only/);
  assert.throws(()=>registry.draws(1,0,[{index:0,material:material(a,'unlit')}]),/standard/);
  assert.throws(()=>createPortableFragmentRegistry([{shader:{key:'only-wgsl',wgsl:'fn x() {}',uniforms:new Float32Array(16)},variants:[0]}]),/GLSL/);
  assert.doesNotThrow(()=>createPortableFragmentRegistry([{shader:{...a,wgsl:'browser alternate fragment'},variants:[0]}]));
});

test('the opt-in registry validates source structure, bounds and the sparse draw table before producing bytes', () => {
  for (const source of [
    '#define X 1\n'+mix, 'uniform float injected; '+mix, 'void main(){} '+mix,
    'vec4 customFragment(vec3 a) { return vec4(a,1.); }', mix+' /*unterminated',
    mix.replace('c.a','gl_FragCoord.x'), mix.replace('c.a','texture(sampler2D(0),uv).a'), mix+'\0', mix+'\u{1f600}',
  ]) assert.throws(()=>createPortableFragmentRegistry([{shader:shader('broken',source),variants:[0]}]));
  assert.doesNotThrow(()=>createPortableFragmentRegistry([{shader:shader('comments','// #version main uniform\n/* #reserved */\n'+mix),variants:[0]}]));
  assert.throws(()=>createPortableFragmentRegistry([{shader:shader('large',mix+' '.repeat(PORTABLE_FRAGMENT_LIMITS.sourceBytes)),variants:[0]}]),/source/);
  assert.throws(()=>createPortableFragmentRegistry([{shader:shader('invalid-variant'),variants:[4]}]),/variant/);
  assert.throws(()=>createPortableFragmentRegistry([{shader:shader('duplicate'),variants:[0,0]}]),/variant/);
  assert.throws(()=>createPortableFragmentRegistry(Array.from({length:17},(_,i)=>({shader:shader('s'+i,mix+'\n//'+i),variants:[0]}))),/program/);
  const a=shader('first'),r=createPortableFragmentRegistry([{shader:a,variants:[3]}]);
  const item={index:0,material:material(a)};
  assert.throws(()=>r.draws(2,3,[item,item]),/order/);
  assert.throws(()=>r.draws(1,3,[{...item,index:1}]),/index/);
  assert.throws(()=>r.draws(4097,3,[]),/draw count/);
  a.uniforms[15]=Infinity;assert.throws(()=>r.draws(1,3,[item]),/uniform/);
});

test('WFX1 packages canonical typed blocks without widening the enclosing E3D8 auxiliary region', () => {
  const a=shader('first'),registry=createPortableFragmentRegistry([{shader:a,variants:[3]}]);
  const lighting=new Uint8Array(128);view(lighting).setUint32(0,0x3154494c,true);
  const catalog=registry.catalog(),fragments=registry.draws(1,3,[{index:0,material:material(a)}]);
  const bytes=encodeWorldFx({lighting,catalog,fragments});magic(bytes,'WFX1');const data=view(bytes);
  assert.deepEqual([data.getUint32(4,true),data.getUint32(8,true),data.getUint32(12,true)],[bytes.length,3,0]);
  let offset=16;
  for(const expected of [lighting,catalog,fragments]) {
    assert.equal(data.getUint32(offset,true),view(expected).getUint32(0,true));
    assert.equal(data.getUint32(offset+4,true),expected.length);
    assert.deepEqual(bytes.subarray(offset+8,offset+8+expected.length),expected);offset+=8+expected.length;
  }
  assert.equal(offset,bytes.length);
  assert.throws(()=>encodeWorldFx({catalog:fragments}),/block/);
  assert.throws(()=>encodeWorldFx({reflection:new Uint8Array(4)}),/unsupported/);
  const excess=new Uint8Array(65520);view(excess).setUint32(0,0x31443343,true);
  assert.throws(()=>encodeWorldFx({fragments:excess}),/auxiliary/);
  assert.equal(encodeWorldFx({}).length,16);
});
