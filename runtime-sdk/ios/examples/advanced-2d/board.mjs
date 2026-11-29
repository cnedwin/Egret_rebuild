// SPDX-License-Identifier: Apache-2.0
import {
  Bitmap, Mesh2D, Sprite, createAssetRef, createAssetType, createEngine,
  createSharedGeometry2D, createTexture, createTextureView, isTexture
} from '@egret/engine';

const names = ['atlas','mesh','material','effects','png','patch','jpeg'];
const saveKey = 'advanced-2d-panel';
const options = {width:128,height:96,clearColor:0x111924,clearAlpha:1,outputAlpha:'opaque'};
const glyphs = {
  A:'010101111101101', C:'111100100100111', E:'111100110100111', F:'111100110100100',
  G:'111100101101111', H:'101101111101101', I:'111010010010111', J:'001001001101111',
  L:'100100100100111', M:'101111111101101', N:'101111111111101', P:'110101110100100',
  R:'110101110101101', S:'111100111001111', T:'111010010010010'
};
function label(graphics, text) {
  graphics.clear().beginFill(0xe2edee);
  for (let i=0; i<text.length; ++i) {
    const glyph = glyphs[text[i]];
    for (let j=0; j<15; ++j) {
      if (glyph[j] === '1') graphics.drawRect(13 + i*5 + j%3, 8 + Math.floor(j/3), 1, 1);
    }
  }
  graphics.endFill();
}

export async function openGame(host) {
  const saved = host.storage.getItem(saveKey);
  const decode = async name => host.images.decode(await host.assets.readBytes(name,host.signal),host.signal);
  const tiles = host.images.page(1, await decode('tiles.png'));
  const patched = host.images.updateRegion(tiles,1,1,await decode('patch.png'));
  const wide = host.images.page(1, await decode('wide.jpg'));
  const snapshots = [tiles, patched, wide].map(page => Object.freeze([page]));
  const engine = await createEngine({host});
  const scope = engine.createScope();
  async function close() {
    try {scope.dispose();} finally {await engine.dispose();}
  }
  try {
    const type = createAssetType('advanced-panel-texture',isTexture);
    const sources = {tiles:tiles.source, patched:patched.source, wide:wide.source};
    engine.assets.register(type,{
      load(ref) {
        if (ref.id === 'turn') return createTextureView(tiles.source,{
          packed:{x:0,y:0,width:4,height:4},logicalWidth:6,logicalHeight:6,trimX:1,trimY:1,quarterTurn:1
        });
        return createTexture(sources[ref.id]);
      },
      dispose(texture) { texture.dispose(); }
    });
    const [regular,atlasLease,patchLease,jpegLease] = await engine.createAssetGroup(scope,
      ['tiles','turn','patched','wide'].map(key => createAssetRef(type,key))).ready;
    const sprite = (parent=engine.stage) => parent.addChild(scope.use(new Sprite()));
    function rect(parent,x,y,w,h,color) {
      const node = sprite(parent);
      node.graphics.beginFill(color).drawRect(x,y,w,h).endFill();
      return node;
    }
    function bitmap(parent,lease,x,y,scale) {
      const node = parent.addChild(scope.use(new Bitmap(lease)));
      node.x=x; node.y=y; node.scaleX=scale; node.scaleY=scale;
      return node;
    }
    const backing = sprite();
    rect(backing,12,20,104,56,0x182430);
    // Each corner has a unique ink for screenshot-to-stage registration, including rotated captures.
    rect(backing,4,4,4,4,0x40e0bd); rect(backing,120,4,4,4,0xec579e);
    rect(backing,4,88,4,4,0xf4be39); rect(backing,120,88,4,4,0x895de0);
    const heading = sprite(), steps = sprite();
    const atlas = sprite();
    bitmap(atlas,atlasLease,40,20,8);

    const mesh = sprite();
    const triangle = createSharedGeometry2D({
      positions:new Float32Array([25,62,25,26,99,26]), uvs:new Float32Array(6).fill(0.125),
      lightColors:new Float32Array(12).fill(1),darkColors:new Float32Array(9),indices:new Uint16Array([1,2,0])
    });
    mesh.addChild(scope.use(new Mesh2D(regular,triangle)));
    rect(mesh,42,35,12,9,0x00ff00);

    const material = sprite();
    rect(material,22,27,48,38,0xff0000);
    rect(material,32,36,51,18,0x00ff00).blendMode='multiply';
    rect(material,48,45,42,18,0x0000ff).blendMode='add';

    const effects = sprite();
    const outer = sprite(effects), inner = sprite(outer);
    outer.clipRect = {x:30,y:28,width:25,height:30};
    outer.renderEffect = {colorMatrix:[1,0,0,0,0, 0,0,0,0,0, 0,1,0,0,0, 0,0,0,1,0]};
    inner.renderEffect = {colorMatrix:[0,0,0,0,0, 1,0,0,0,0, 0,0,0,0,0, 0,0,0,1,0]};
    rect(inner,20,22,44,43,0xff0000);
    rect(effects,40,38,8,8,0x00ff00);
    const halo = sprite(effects);
    halo.renderEffect = {glow:{color:0xff0000,blur:2,strength:1,offsetX:14,offsetY:6,knockout:true}};
    rect(halo,70,32,12,16,0xffffff);

    const image = sprite(), changing = bitmap(image,regular,40,26,10);
    const panels = [atlas,mesh,material,effects,image,image,image];
    let panel, pages, contact;
    function select(index) {
      panel = index;
      panels.forEach(node=>{node.visible=false;});
      panels[panel].visible=true;
      const revision = Math.max(0, panel-4);
      changing.textureLease = [regular,patchLease,jpegLease][revision];
      pages = snapshots[revision];
      label(heading.graphics,names[index].toUpperCase());
      steps.graphics.clear();
      for (let i=0; i<names.length; i++)
        steps.graphics.beginFill(i===panel ? 0xe2edee : 0x34485b).drawRect(23+i*12,82,10,2).endFill();
    }
    select(Math.max(0,names.indexOf(saved)));
    return {
      width:128,height:96,pages,currentPages:()=>pages,
      input(event) {
        if (event.type==='down' && contact===undefined) contact=event.id;
        if (event.id!==contact || (event.type!=='up' && event.type!=='cancel')) return;
        contact=undefined;
        if (event.type==='up') {
          select((panel+1)%names.length);
          host.storage.setItem(saveKey,names[panel]);
        }
      },
      capture:()=>engine.captureSharedFrame(options),close
    };
  } catch (error) {await close();throw error;}
}
