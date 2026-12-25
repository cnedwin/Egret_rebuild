// SPDX-License-Identifier: Apache-2.0
// Run on a Metal-capable Mac with Cargo and the Xcode command line tools.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync} from 'node:fs';
import {compileLibraries, shaderSource2D} from './metal-libraries.mjs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {createEngine, Sprite} from '@egret/engine';
import {captureHost} from '../scene/scene.mjs';
import {encodeProjectFrame} from '../scene/project-frame.mjs';
import {writeInstancedFixtures} from './instanced-metal-fixtures.mjs';
import {writeMixedFixtures} from './mixed-metal-fixtures.mjs';
import {writeComposableFixtures} from './composable-metal-fixtures.mjs';
import {writeMaskFixtures} from './mask-metal-fixtures.mjs';
import {writeLightingFixtures} from './lighting-metal-fixtures.mjs';
import {writeShadowFixtures} from './shadow-metal-fixtures.mjs';
import {writePbrMapFixtures} from './pbr-map-metal-fixtures.mjs';
import {writeEtc2Fixtures} from './etc2-metal-fixtures.mjs';
import {writeAstcFixtures} from './astc-metal-fixtures.mjs';
import {writeParticleFixtures} from './particle-metal-fixtures.mjs';
import {writeReflectionFixtures} from './reflection-metal-fixtures.mjs';
import {writeHdrPostFixtures} from './hdr-post-metal-fixtures.mjs';
import {writeSamplerFixtures} from './sampler-metal-fixtures.mjs';
import {writeComposedPipelineFixtures} from './composed-pipeline-metal-fixtures.mjs';
import {writeTransparencyFixtures} from './transparency-metal-fixtures.mjs';
import {writeTiledLightFixtures} from './tiled-light-metal-fixtures.mjs';
import {writeDepthPostFixtures} from './depth-post-metal-fixtures.mjs';
import {writeLargeInstanceFixtures} from './large-instance-metal-fixtures.mjs';
import {writeSegmentedFixtures} from './segmented-metal-fixtures.mjs';
import {writeAffineClipFixtures} from '../scene/project-affine-clip-fixtures.mjs';
import {writeIblFixtures} from '../project/world3d-ibl-fixtures.mjs';
import {writeWorldFogSkyFixtures} from '../project/world3d-fog-sky-fixtures.mjs';
import {writeAdvancedShadowFixtures} from '../project/world3d-advanced-shadow-fixtures.mjs';
import {writeWorldSurfaceFixtures} from '../project/world3d-surface-fixtures.mjs';
import {writeSpineTintFixtures} from '../scene/project-spine-tint-fixtures.mjs';
import {writeStaticLayerFixtures} from '../scene/project-static-layer-fixtures.mjs';
import {writeLayeredWorldFixtures,writeLayeredTintIntegrationFixtures} from '../scene/project-layer-worldhud-fixtures.mjs';
import {writeCodedColorFixtures} from '../scene/coded-color-fixtures.mjs';
import {fixtureMetalPlan, writeMetalHookFixtures} from '../project/world3d-metal-hook-fixtures.mjs';
import {writeMetalWaterFixtures} from './water-metal-fixtures.mjs';
import {writeShaderFixtures} from '../scene/project-shader-fixtures.mjs';
import {writeMetalThinFixtures} from './thin-metal-fixtures.mjs';

const transform = {a:1, b:0, c:0, d:1, tx:0, ty:0};
const material = {light:[1,1,1,1], dark:[0,0,0], blend:'normal', filter:'nearest',
  magFilter:'nearest', minFilter:'nearest', addressU:'clamp-to-edge', addressV:'clamp-to-edge',
  mipLevel:0, maxAnisotropy:1};
const rect = (x,y,width,height) => ({x,y,width,height});
const solid = (x,y,w,h,color,materialIndex=0,opacity=1) => ({kind:'rect',rect:rect(x,y,w,h),
  fillColor:color,fillAlpha:1,materialIndex,opacity,matrix:transform,clips:[]});
const image = {kind:'image',regionIndex:0,rect:rect(0,0,4,4),materialIndex:0,opacity:1,matrix:transform,clips:[]};
const mesh = {kind:'mesh',regionIndex:0,geometryIndex:0,materialIndex:0,opacity:1,matrix:transform,clips:[]};
const rgb = (x,y,r=0,g=0,b=0,t=0) => [x,y,r,g,b,t];
const enter = (boundaryId,effect={}) => ({kind:'barrier',reason:'effect-enter',boundaryId,
  effect:{clips:[],blurRadius:0,...effect}});
const exit = boundaryId => ({kind:'barrier',reason:'effect-exit',boundaryId});
const glow = {kind:'glow',color:0xff0000,alpha:1,strength:1,spread:1,offsetX:0,offsetY:0,inner:false,knockout:false};

export async function writeFixtures(dir) {
  const cases = [];
  const base = {profile:'egret.shared-frame2d/1', colorRecipe:'egret.linear-srgb-pma/1',
    targetRepresentation:'egret.srgb-pma8-target/1',outputAlpha:'opaque',width:8,height:8,clearColor:0,
    clearAlpha:1,pages:[],regions:[],materials:[material]};
  const add = (name,version,commands,overrides,probes,pages=[],physical,options) => {
    const frame = {...base,...overrides,commands};
    const slots = new Map(frame.pages.filter(p=>!p.builtin).map(({source},i)=>[source,pages[i].slot]));
    const packet = encodeProjectFrame(frame,cases.length,slots,options);
    assert.equal(Buffer.from(packet).toString('ascii',0,4),'EGR'+version,name);
    writeFileSync(join(dir,name+'.bin'),packet);
    cases.push({name,width:physical?.[0] ?? frame.width,height:physical?.[1] ?? frame.height,pages,probes});
  };
  add('baseline',2,[solid(1,1,2,2,0xffffff,0,.5)],{},[rgb(0,0),rgb(1,1,188,188,188,1)]);
  // The packed 2×2 cutout is surrounded by magenta guard texels.
  const atlas = {width:4,height:2};
  const region = {pageIndex:0,packed:rect(1,0,2,2),trimX:1,trimY:1,logicalWidth:4,logicalHeight:4,quarterTurn:0};
  const atlasPage = [{slot:1,w:4,h:2,file:'atlas.rgba'}];
  writeFileSync(join(dir,'atlas.rgba'),Buffer.from([255,0,255,255, 255,0,0,255, 0,255,0,255, 255,0,255,255,
    255,0,255,255, 0,0,255,255, 255,255,0,255, 255,0,255,255]));
  const linearMaterial = {...material,filter:'linear',magFilter:'linear',minFilter:'linear'};
  const colors = [[255,0,0],[0,255,0],[0,0,255],[255,255,0]];
  const orders = [[0,1,2,3],[1,3,0,2],[3,2,1,0],[2,0,3,1]];
  for (const [turn,order] of orders.entries()) {
    const probes = [rgb(0,1),rgb(2,0),rgb(3,2),rgb(1,3)];
    order.forEach((index,i)=>probes.push(rgb(1+i%2,1+(i>>1),...colors[index])));
    add('atlas-turn-'+turn,3,[image],{pages:[{source:atlas}],regions:[{...region,quarterTurn:turn}]},probes,atlasPage);
  }
  add('linear-rotated-trim',5,[{...image,rect:rect(0,0,8,8)}],
    {pages:[{source:atlas}],regions:[{...region,quarterTurn:1}],materials:[linearMaterial]},
    [rgb(0,0),rgb(2,2,0,198,0,1),rgb(3,3,165,225,71,1),rgb(7,7)],atlasPage);
  const triangle = {vertexCount:3,indexCount:3,triangleCount:1,positions:[0,8,0,0,8,0],
    uvs:[0,0,0,0,0,0],indices:[1,2,0],lightColors:Array(12).fill(1)};
  const plain = {...region,trimX:0,trimY:0,logicalWidth:2,logicalHeight:2};
  add('indexed-order',4,[solid(0,0,8,8,0x0000ff),mesh,solid(2,2,1,1,0x00ff00)],
    {pages:[{source:atlas}],regions:[plain],geometries:[triangle]},
    [rgb(0,0,255),rgb(2,2,0,255),rgb(6,6,0,0,255)],atlasPage);
  add('mapped-indexed',4,[mesh],{pages:[{source:atlas}],regions:[{...region,quarterTurn:2}],
    geometries:[{...triangle,positions:[0,4,0,0,4,0],uvs:[0,1,0,0,1,0]}]},
    [rgb(0,0),rgb(1,1,255,255),rgb(3,3)],atlasPage);
  const white = {source:{width:1,height:1},builtin:'solid-white'};
  const unit = {...plain,packed:rect(0,0,1,1),logicalWidth:1,logicalHeight:1};
  const lit = {...triangle,lightColors:[0,0,1,1, 1,0,0,1, 0,1,0,1]};
  add('interpolated-light',5,[mesh],{pages:[white],regions:[unit],geometries:[lit]},
    [rgb(1,1,207,120,120,1),rgb(6,6)]);
  const materials = [material,{...material,blend:'multiply-factor'},{...material,blend:'add-accumulate'}];
  add('multiply-add',5,[solid(0,0,8,8,0xff0000),solid(1,1,5,5,0x00ff00,1),
    solid(3,3,4,4,0x0000ff,2)],{materials},[rgb(0,0,255),rgb(2,2),rgb(3,3,0,0,255),rgb(6,6,255,0,255)]);
  // Halfway between an opaque red and a fully transparent green texel must stay red.
  const strip = {width:2,height:1};
  writeFileSync(join(dir,'strip.rgba'),Buffer.from([255,0,0,255,0,255,0,0]));
  add('linear-premultiplied',5,[{...image,rect:rect(0,0,4,1)}],
    {pages:[{source:strip}],regions:[{...unit,packed:rect(0,0,2,1),logicalWidth:2}],
      materials:[linearMaterial]},
    [rgb(0,0,255),rgb(1,0,225,0,0,1),rgb(2,0,137,0,0,1),rgb(3,0)],
    [{slot:2,w:2,h:1,file:'strip.rgba'}]);
  // At alpha 1/255, sRGB code 12 is the brightest premultiplied code which decodes below that alpha.
  // A threshold in straight display space distinguishes the stored value from an unquantized white.
  writeFileSync(join(dir,'faint.rgba'),Buffer.from([255,255,255,1,255,255,255,255]));
  const threshold = [100,0,0,0,-25245, 0,0,0,0,0, 0,0,0,0,0, 0,0,0,0,255];
  add('canonical-low-alpha',6,[enter(1,{colorMatrix:threshold}),{...image,rect:rect(0,0,2,1)},exit(1)],
    {pages:[{source:strip}],regions:[{...unit,packed:rect(0,0,2,1),logicalWidth:2}]},
    [rgb(0,0),rgb(1,0,255),rgb(2,0)],[{slot:2,w:2,h:1,file:'faint.rgba'}]);
  // Independent straight-to-premultiplied reference across every sRGB code and selected alpha rows.
  const alphaRows = [1,2,3,7,13,16,29,43,64,96,127,128,160,192,254,255];
  const decode = c => c<=0.04045 ? c/12.92 : ((c+0.055)/1.055)**2.4;
  const encode = c => c<=0.0031308 ? 12.92*c : 1.055*c**(1/2.4)-0.055;
  const ramp = {width:256,height:alphaRows.length};
  const pixels = Buffer.alloc(ramp.width*ramp.height*4), probes = [];
  for (const [y,alpha] of alphaRows.entries()) {
    let cap=255;
    while (decode(cap/255)>alpha/255) --cap;
    for (let x=0;x<ramp.width;++x) {
      const color=[x,(173*x+59)%256,255-x];
      pixels.set([...color,alpha],4*(y*ramp.width+x));
      const expected=color.map(c=>Math.min(cap,Math.round(255*encode(decode(c/255)*alpha/255))));
      probes.push(rgb(x,y,...expected,1));
    }
  }
  writeFileSync(join(dir,'color-ramp.rgba'),pixels);
  add('canonical-color-ramp',5,[{...image,rect:rect(0,0,ramp.width,ramp.height)}],
    {...ramp,pages:[{source:ramp}],materials:[linearMaterial],regions:[{...unit,packed:rect(0,0,ramp.width,ramp.height),
      logicalWidth:ramp.width,logicalHeight:ramp.height}]},probes,[{slot:2,w:ramp.width,h:ramp.height,file:'color-ramp.rgba'}]);
  const greenToBlue = [1,0,0,0,0, 0,0,0,0,0, 0,1,0,0,0, 0,0,0,1,0];
  const redToGreen = [0,0,0,0,0, 1,0,0,0,0, 0,0,0,0,0, 0,0,0,1,0];
  add('nested-clipped-matrix',6,[solid(0,0,8,8,0x00ff00),enter(1,{colorMatrix:greenToBlue}),
    enter(2,{colorMatrix:redToGreen,clips:[{matrix:transform,rect:rect(2,1,2,4)}]}),
    solid(1,1,4,4,0xff0000),exit(2),exit(1),solid(3,2,1,1,0xff00ff)],{},
    [rgb(1,1,0,255),rgb(2,1,0,0,255),rgb(3,2,255,0,255),rgb(2,4,0,0,255),rgb(2,5,0,255)]);
  // The group has one pixel, and the matrix makes every other one of its clip opaque.
  add('matrix-adds-opacity',6,[enter(1,{colorMatrix:[1,0,0,0,255, 0,1,0,0,0, 0,0,1,0,0, 0,0,0,0,255],
    clips:[{matrix:transform,rect:rect(1,1,6,6)}]}),solid(3,3,1,1,0x00ff00),exit(1)],{},
    [rgb(0,0),rgb(1,1,255),rgb(3,3,255,255),rgb(6,6,255),rgb(7,7)]);
  add('blur-single-texel',6,[enter(1,{blurRadius:1}),solid(3,3,1,1,0xffffff),exit(1)],{},
    [rgb(1,1),rgb(2,2,94,94,94,2),rgb(3,3,94,94,94,2),rgb(4,4,94,94,94,2),rgb(5,3)]);
  add('outer-glow',6,[enter(1,{glow}),solid(3,3,1,1,0xffffff),exit(1)],{},
    [rgb(1,1),rgb(2,2,94,0,0,2),rgb(3,3,255,255,255),rgb(4,4,94,0,0,2)]);
  add('offset-outline-knockout',6,[enter(1,{glow:{...glow,kind:'outline',offsetX:1,offsetY:2,knockout:true}}),
    solid(2,2,1,1,0xffffff),exit(1)],{},[rgb(2,2),rgb(2,3,255),rgb(4,5,255),rgb(2,6)]);
  add('inner-knockout',6,[enter(1,{glow:{...glow,inner:true,knockout:true}}),
    solid(2,2,3,3,0xffffff),exit(1)],{},[rgb(1,2),rgb(2,2,197,0,0,2),rgb(3,3),rgb(3,2,156,0,0,2)]);
  // Three horizontal and two vertical physical pixels per stage unit hit the 16-pixel kernel ceiling.
  const scaled = {width:32,height:24};
  add('maximum-blur',6,[enter(1,{blurRadius:8}),solid(0,0,16,24,0xffffff),exit(1)],scaled,
    [rgb(31,24,255,255,255),rgb(47,24,190,190,190,2),rgb(48,24,185,185,185,2),rgb(63,24,49,49,49,2),rgb(64,24)],[],[96,48]);
  add('maximum-outline',6,[enter(1,{glow:{...glow,kind:'outline',spread:16,knockout:true}}),
    solid(15,11,1,1,0xffffff),exit(1)],scaled,
    [rgb(28,6),rgb(29,6,255),rgb(46,22),rgb(63,39,255),rgb(64,39),rgb(29,40)],[],[96,48]);
  // What erases leaves a part of its group, and shows as much of what is under the group: red under blue, by a rectangle,
  // a faint one, a picture, a mesh from corner to corner, and a material whose colours have no part in it.
  const byte = light => Math.round(255*encode(light)), left = part => [byte(part),0,byte(1-part)];
  const wiping = [material,{...material,blend:'erase'},{...material,blend:'erase',light:[1,1,1,.5],dark:[.25,.5,.75]}];
  writeFileSync(join(dir,'wipe.rgba'),Buffer.from([0,0,0,64,255,255,255,192]));
  const corner = {...triangle,lightColors:[0,0,0,0, 0,0,0,1, 0,0,0,0]}, erase = {spineTintScreen:true,groupErase:true};
  add('group-erase',8,[solid(0,0,8,8,0xff0000),enter(1),solid(0,0,8,8,0x0000ff),solid(1,1,2,2,0x00ff00,1),solid(4,1,2,2,0x00ff00,1,.5),
    solid(2,2,1,1,0x00ff00),solid(1,5,2,2,0xffffff,2),{...image,rect:rect(5,5,2,1),materialIndex:1},exit(1)],
    {pages:[{source:strip}],regions:[{...unit,packed:rect(0,0,2,1),logicalWidth:2}],materials:wiping},
    [rgb(0,0,0,0,255),rgb(1,1,255),rgb(2,2,0,255),rgb(4,1,...left(.5),1),rgb(1,5,...left(.5),1),rgb(5,5,...left(64/255),1),rgb(6,5,...left(192/255),1),
      rgb(7,7,0,0,255)],[{slot:2,w:2,h:1,file:'wipe.rgba'}],undefined,erase);
  add('group-erase-mesh',8,[solid(0,0,8,8,0xff0000),enter(1),solid(0,0,8,8,0x0000ff),{...mesh,materialIndex:1},exit(1)],
    {pages:[white],regions:[unit],geometries:[corner],materials:wiping},
    [rgb(0,0,...left(.875),1),rgb(1,1,...left(.625),1),rgb(2,3,...left(.25),1),rgb(7,7,0,0,255)],[],undefined,erase);
  // Each group loses what is erased from it alone, and then its effect is made of what it has left.
  add('nested-group-erase',8,[solid(0,0,8,8,0xff0000),enter(1),solid(0,0,8,8,0xffffff),enter(2,{colorMatrix:greenToBlue}),solid(0,0,8,8,0x00ff00),
    solid(2,2,4,4,0,1),exit(2),solid(3,3,1,1,0,1),exit(1)],{materials:wiping},
    [rgb(0,0,0,0,255),rgb(2,2,255,255,255),rgb(3,3,255),rgb(5,5,255,255,255),rgb(6,6,0,0,255)],[],undefined,erase);
  // Drive the public display list through two captures; the parent's offset shadow samples the child's blurred alpha.
  const engine = await createEngine({host:captureHost()}), scope = engine.createScope();
  try {
    const outer = engine.stage.addChild(scope.use(new Sprite()));
    const inner = outer.addChild(scope.use(new Sprite()));
    inner.graphics.beginFill(0xff0000).drawRect(2,2,1,1).endFill();
    inner.renderEffect = {blurRadius:1,colorMatrix:redToGreen};
    outer.renderEffect = {glow:{color:0xff0000,alpha:1,strength:1,blur:0,offsetX:2,offsetY:1}};
    for (const x of [0,1]) {
      inner.x = x;
      const frame = engine.captureSharedFrame({width:8,height:8,clearColor:0,clearAlpha:1,outputAlpha:'opaque'});
      add('public-nested-frame-'+x,6,frame.commands,frame,
        [rgb(x,0),rgb(1+x,1,0,94,0,2),rgb(3+x,2,88,94,0,2),rgb(5+x,4,94,0,0,2),rgb(6+x,4)]);
    }
  } finally { scope.dispose(); await engine.dispose(); }
  writeFileSync(join(dir,'cases.json'),JSON.stringify(cases));
}

// Fixture filenames are local to a corpus, not global identifiers. In
// particular, the static and mixed-world tests deliberately both bake "a1".
export async function writeIndependentLayerCorpora(dir) {
  for (const [name,write] of [
    ['static-layers',writeStaticLayerFixtures],
    ['layered-world',writeLayeredWorldFixtures],
    ['layered-tint',writeLayeredTintIntegrationFixtures],
    ['coded-color',writeCodedColorFixtures],
  ]) {
    const corpus=join(dir,name);
    mkdirSync(corpus);
    await write(corpus);
  }
}

// The original reflection corpus and the fog/sky corpus also deliberately
// use "mirror-reuse". Keep all new native world corpora independent.
export function writeIndependentAdvancedCorpora(dir) {
  for (const [name,write] of [
    ['fog-sky',writeWorldFogSkyFixtures],
    ['metal-hooks',writeMetalHookFixtures],
    ['metal-water',writeMetalWaterFixtures],
    ['metal-thin',writeMetalThinFixtures],
  ]) {
    const corpus=join(dir,name);
    mkdirSync(corpus);
    write(corpus);
  }
}

if (import.meta.main) {
  const root = resolve(import.meta.dirname,'../..');
  const dir = mkdtempSync(join(tmpdir(),'egret-metal-project-'));
  try {
    await writeFixtures(dir);
    writeInstancedFixtures(dir);
    writeMixedFixtures(dir);
    writeComposableFixtures(dir);
    await writeMaskFixtures(dir);
    writeLightingFixtures(dir);
    writeShadowFixtures(dir);
    writePbrMapFixtures(dir);
    writeEtc2Fixtures(dir);
    writeParticleFixtures(dir);
    writeReflectionFixtures(dir);
    writeHdrPostFixtures(dir);
    writeSamplerFixtures(dir);
    writeComposedPipelineFixtures(dir);
    writeTransparencyFixtures(dir);
    writeTiledLightFixtures(dir);
    writeDepthPostFixtures(dir);
    writeLargeInstanceFixtures(dir);
    writeSegmentedFixtures(dir);
    await writeAffineClipFixtures(dir);
    writeIblFixtures(dir);
    writeAdvancedShadowFixtures(dir);
    writeWorldSurfaceFixtures(dir);
    writeIndependentAdvancedCorpora(dir);
    // EGR7 and EGR8 each have effect/world-hud case names. Keep their
    // actual independent packets and probes in separate corpus directories.
    const spineTintDir=join(dir,'spine-tint');
    mkdirSync(spineTintDir); await writeSpineTintFixtures(spineTintDir);
    await writeIndependentLayerCorpora(dir);
    const shaderDir=join(dir,'custom-shaders');
    mkdirSync(shaderDir);
    const shaderCases=await writeShaderFixtures(shaderDir);
    const app = join(dir,'MetalCheck.app','Contents');
    mkdirSync(join(app,'MacOS'),{recursive:true});
    mkdirSync(join(app,'Resources'),{recursive:true});
    await writeAstcFixtures(dir,join(app,'Resources'));
    for (const name of ['Quad','World','Shader2D']) copyFileSync(join(root,'runtime-sdk/ios/app',name+'.metal'),
      join(app,'Resources',name+'.metal.txt'));
    execFileSync('cargo',['build','--locked','--offline','--features','metal-host-tests',
      '--manifest-path','runtime-sdk/native/Cargo.toml','--target-dir',join(dir,'rust')],{cwd:root,stdio:'inherit'});
    const bin = join(app,'MacOS','MetalCheck');
    execFileSync('xcrun',['--sdk','macosx','clang','-fobjc-arc','-Iruntime-sdk/native/include',
      'runtime-sdk/ios/test-metal-project.m',...['MetalFrame','MetalWorld','MetalProject2D','MetalShaders2D','FrameBuffers'].map(n=>'runtime-sdk/ios/app/'+n+'.m'),
      join(dir,'rust/debug/libegret_runtime_native.a'),'-framework','Foundation','-framework','Metal',
      '-framework','MetalKit','-framework','JavaScriptCore','-framework','QuartzCore','-o',bin],{cwd:root,stdio:'inherit'});
    const env = {...process.env};
    delete env.EGRET_TEST_OFFLINE_METAL;
    execFileSync(bin,[dir],{stdio:'inherit',env});
    const resources = join(app,'Resources');
    const shaders2D = shaderCases.flatMap(one=>one.programs.msl).map(one=>JSON.parse(one.text));
    writeFileSync(join(resources,'metal-plan.json'),JSON.stringify({...fixtureMetalPlan,shaders2D}));
    const template = readFileSync(join(resources,'Shader2D.metal.txt'),'utf8');
    const ahead = new Set(shaders2D.map(description=>shaderSource2D(template,description))).size;
    const libraries = compileLibraries('macosx', resources, join(dir,'offline'));
    const files = readdirSync(libraries);
    if (files.length) {
      assert.equal(files.length,6+ahead);
      for (const file of files) copyFileSync(join(libraries,file),join(resources,file));
      execFileSync(bin,[dir],{stdio:'inherit',env:{...env,EGRET_TEST_OFFLINE_METAL:'1'}});
    }
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
