// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {createCapturedProjectEncoder, encodeProjectFrame} from './project-frame.mjs';
import {SHADER_MAGIC, SHADER_WINDOW, asEgret5Drew, shaderBounds} from './project-shaders.mjs';

const image = {width:8, height:8}, noise = {width:4, height:4};
const pages = new Map([[image, 3], [noise, 9]]);
const material = blend => ({blend, light:[1, 1, 1, 1], dark:[0, 0, 0], filter:'linear', minFilter:'linear', magFilter:'linear',
  mipmapFilter:'none', addressU:'clamp-to-edge', addressV:'clamp-to-edge', mipLevel:0, maxAnisotropy:1, samplingDomain:'region'});
const at = (tx, ty) => ({a:1, b:0, c:0, d:1, tx, ty});
const shader = values => ({id:'s', name:'s', drawing:'direct', alpha:'straight', rowVectors:1, usesTime:false, usesLocal:false,
  usesScreen:false, vertex:false, reach:0, textures:[], ...values});
const picture = (x, y, shader) => ({kind:'image', matrix:at(x, y), rect:{x:0, y:0, width:8, height:8}, clips:[], opacity:1,
  materialIndex:0, regionIndex:0, ...(shader && {shader})});
const frame = (commands, more = {}) => ({profile:'egret.shared-frame2d/1', colorRecipe:'egret.linear-srgb-pma/1',
  targetRepresentation:'egret.srgb-pma8-target/1', outputAlpha:'opaque', clearAlpha:1, clearColor:0, width:64, height:32,
  materials:[material('normal'), material('erase')], geometries:[],
  regions:[{pageIndex:0, packed:{x:0, y:0, width:8, height:8}, logicalWidth:8, logicalHeight:8, trimX:0, trimY:0, quarterTurn:0}],
  pages:[{source:image}, {source:noise}], commands, ...more});
const ready = {number:() => 5};
const encode = (value, shaders = ready) => {
  const bytes = createCapturedProjectEncoder({affineClip:true, spineTintScreen:true, groupErase:true, shaders}).encode(value, 7, pages);
  return {bytes, view:new DataView(bytes.buffer)};
};
/** The end of a packet: its rows, its programs, and the time. */
function trailer({bytes, view}) {
  const end = bytes.length - 16, count = view.getUint16(end + 4, true), programs = view.getUint16(end + 6, true);
  const length = view.getUint32(end + 8, true), start = bytes.length - length;
  assert.equal(length, 16 + 8*programs + 16*count);
  return {start, time:view.getFloat32(end, true), rows:Array.from({length:4*count}, (_, i) => view.getFloat32(start + 4*i, true)),
    programs:Array.from({length:programs}, (_, i) => [...bytes.subarray(start + 16*count + 8*i, start + 16*count + 8*i + 8)])};
}

test('a frame in which no shader is used has the bytes that it had, whatever the player draws', () => {
  const plain = frame([picture(0, 0), picture(8, 0)]);
  const expected = encodeProjectFrame(plain, 7, pages);
  assert.equal(new DataView(expected.buffer).getUint32(0, true) & 0xffffff, 0x524745);
  assert.deepEqual(encode(plain).bytes, expected);
  const shaded = frame([picture(0, 0, {use:0, row:0}), picture(8, 0)], {shaders:[shader()], shaderUses:[{shaderIndex:0, pages:[]}], shaderRows:new Float32Array(4)});
  // Neither a player without them, nor one that has the program not ready yet, is given another packet.
  assert.deepEqual(encodeProjectFrame(shaded, 7, pages), expected);
  assert.deepEqual(encode(shaded, {number:() => 0}).bytes, expected);
});

test('a draw has its program, its row and its extra pictures at the end of its record', () => {
  const asked = [], one = shader({textures:[{name:'noise'}], usesTime:true, usesLocal:true}), rows = Float32Array.from({length:12}, (_, i) => i);
  const local = {a:2, b:0, c:0, d:2, tx:-1, ty:-3};
  const packet = encode(frame([picture(0, 0, {use:0, row:2, local}), picture(8, 0, {use:0, row:2, local:{...local}}), picture(16, 0), picture(24, 0, {use:0, row:1, local})],
    {shaders:[one], shaderUses:[{shaderIndex:0, pages:[1]}], shaderRows:rows, time:1.5}), {number(...all) { asked.push(all); return 0x1234; }});
  const {view, bytes} = packet, end = trailer(packet);
  assert.equal(view.getUint32(0, true), SHADER_MAGIC);
  assert.deepEqual([view.getUint32(24, true), view.getUint32(28, true)], [0, 8]);
  assert.deepEqual(asked[0], [one, 0, false]);
  assert.equal(end.time, 1.5);
  // The matrix goes first. The same row is there once.
  assert.deepEqual(end.rows, [2, 0, 0, 2, -1, -3, 0, 0, 8, 9, 10, 11, 2, 0, 0, 2, -1, -3, 0, 0, 4, 5, 6, 7]);
  assert.deepEqual(end.programs, [[0x34, 0x12, 3, 3, 1, 0, 0, 0]]);
  const starts = [32, 32 + 80, 32 + 160, 32 + 160 + 68];
  assert.deepEqual(starts.map(start => view.getUint32(start, true)), [8192 + 16, 8192 + 16, 16, 8192 + 16]);
  assert.deepEqual([...bytes.subarray(32 + 68, 32 + 80)], [0x34, 0x12, 0, 0, 9, 0, 0, 0, 0, 0, 0, 0]);
  assert.equal(view.getUint16(starts[3] + 68 + 2, true), 3);
  assert.equal(end.start, starts[3] + 80);
});

test('a row never lies across two windows, and a draw without room for its row is a plain one', () => {
  const refused = [], rows = new Float32Array(4 * 16 * 300);
  const commands = Array.from({length:300}, (_, i) => picture(0, 0, {use:0, row:16*i, local:at(0, 0)}));
  const packet = encode(frame(commands, {shaders:[shader({rowVectors:15, usesLocal:true})], shaderUses:[{shaderIndex:0, pages:[]}],
    shaderRows:rows}), {number:() => 5, refused:(...all) => refused.push(all[1])}), {view} = packet;
  // Sixty rows of seventeen vectors are in a window.
  const start = i => view.getUint16(32 + 80*i + 70, true);
  assert.deepEqual([0, 59, 60, 239].map(start), [0, 1003, SHADER_WINDOW, 3*SHADER_WINDOW + 1003]);
  assert.deepEqual([refused.length, refused[0], view.getUint32(32 + 80*240, true)], [60, 'parameters', 16]);
  assert.equal(trailer(packet).rows.length, 4*(3*SHADER_WINDOW + 1020));
});

test('what a frame says wrong of a shader is refused', () => {
  const uses = {shaders:[shader()], shaderUses:[{shaderIndex:0, pages:[]}], shaderRows:new Float32Array(4)};
  for (const wrong of [{use:1, row:0}, {use:0, row:1}, {use:0, row:-1}])
    assert.throws(() => encode(frame([picture(0, 0, wrong)], uses)), RangeError);
  assert.throws(() => encode(frame([picture(0, 0, {use:0, row:0})], {...uses, shaders:[shader({textures:[{name:'a'}]})]})), RangeError);
});

test('a group names its filters with the box that their uv runs over', () => {
  const filter = shader({drawing:'offscreen', rowVectors:0});
  const enter = {kind:'barrier', reason:'effect-enter', boundaryId:1, effect:{clips:[], blurRadius:0,
    shaders:[{use:0, row:0, padding:2}, {use:0, row:0, padding:1}]}};
  const exit = {kind:'barrier', reason:'effect-exit', boundaryId:1};
  // A part of it lies outside of the stage, and the box is that of all of it.
  const value = frame([enter, picture(-20, 4), picture(8, 10), exit], {shaders:[filter], shaderUses:[{shaderIndex:0, pages:[]}]});
  assert.deepEqual(shaderBounds(value).get(enter), [-20, 4, 16, 18]);
  const {view, bytes} = encode(value);
  assert.deepEqual([view.getUint32(32, true), view.getUint32(36, true)], [128, 32]);
  assert.equal(view.getUint32(56, true), 2);
  const floats = start => Array.from({length:4}, (_, i) => view.getFloat32(start + 4*i, true));
  assert.deepEqual([...bytes.subarray(60, 72)], [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([floats(72), floats(100)], [[-22, 2, 40, 18], [-23, 1, 42, 20]]);
  // Without a program the group is still one, as its other effects may need it.
  assert.equal(new DataView(encode(value, {number:() => 0}).bytes.buffer).getUint32(28, true), 2);
});

test('a source of Egret 5 draws a picture that is cut from an image as a mesh over all of the image', () => {
  const legacy = shader({drawing:'direct', alpha:'premultiplied', appliesTint:true, rowVectors:0});
  const sampled = {...material('normal'), filter:'linear-srgb', minFilter:'linear-srgb', magFilter:'linear-srgb', samplingDomain:'page'};
  const sheet = {width:32, height:16}, slots = new Map([[sheet, 4]]);
  const cut = quarterTurn => ({pageIndex:0, packed:{x:8, y:4, width:16, height:8}, logicalWidth:quarterTurn % 2 ? 8 : 16, logicalHeight:quarterTurn % 2 ? 16 : 8, trimX:0, trimY:0, quarterTurn});
  const whole = {pageIndex:0, packed:{x:0, y:0, width:32, height:16}, logicalWidth:32, logicalHeight:16, trimX:0, trimY:0, quarterTurn:0};
  const drawn = picture(8, 8, {use:0, row:0}), rect = quarterTurn => ({x:0, y:0, width:quarterTurn % 2 ? 8 : 16, height:quarterTurn % 2 ? 16 : 8});
  const shown = (region, command = drawn) => frame([command], {materials:[sampled], regions:[region], pages:[{source:sheet}], shaders:[legacy], shaderUses:[{shaderIndex:0, pages:[]}], shaderRows:new Float32Array(0)});
  // The corners go round from the top left. A turned picture begins at another corner of its place in the image.
  const places = [[.25, .25], [.75, .25], [.75, .75], [.25, .75]];
  for (const turn of [0, 1, 2, 3]) {
    const {commands:[mesh], geometries:[geometry], materials:[mixed]} = asEgret5Drew(shown(cut(turn), {...drawn, rect:rect(turn)}));
    assert.deepEqual([mesh.kind, mesh.shader, mesh.matrix], ['mesh', drawn.shader, drawn.matrix]);
    assert.deepEqual([...geometry.uvs], [0, 1, 2, 3].flatMap(corner => places[(corner + turn) % 4]), 'turned by ' + turn);
    assert.deepEqual([...geometry.positions], turn % 2 ? [0, 0, 8, 0, 8, 16, 0, 16] : [0, 0, 16, 0, 16, 8, 0, 8]);
    assert.deepEqual([mixed.filter, mixed.minFilter, mixed.magFilter, mixed.codeFilter], ['linear', 'linear', 'linear', true]);
  }
  // Its corners are the same from frame to frame, and a picture that is all of its image stays one.
  const again = shown(cut(0));
  assert.equal(asEgret5Drew(again).geometries[0], asEgret5Drew(shown(cut(0))).geometries[0]);
  assert.equal(asEgret5Drew(shown(whole)).commands[0], drawn);
  assert.equal(asEgret5Drew(frame([drawn], {shaders:[shader()]})).commands[0], drawn);
  const encoder = shaders => createCapturedProjectEncoder({affineClip:true, spineTintScreen:true, groupErase:true, shaders});
  // The use of the program is the end of its record: its flags say that codes are mixed.
  const packet = encoder(ready).encode(again, 7, slots), {start} = trailer({bytes:packet, view:new DataView(packet.buffer)});
  assert.equal(new DataView(packet.buffer).getUint32(start - 4, true) & 1, 1);
  // The same picture is drawn while the program is not ready, and by a player that has no shaders.
  const plain = encoder({number:() => 0}).encode(again, 7, slots);
  assert.equal(new DataView(plain.buffer).getUint32(0, true) & 0xffffff, 0x524745);
  assert.deepEqual(encoder(undefined).encode(again, 7, slots), plain);
});
