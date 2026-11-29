// SPDX-License-Identifier: Apache-2.0
import {Bitmap, Sprite, copyImageData2DPixels, createAssetRef, createAssetType, createEngine,
  createImageData2D, createTexture, isTexture} from '@egret/engine';

export async function openGame(host) {
  const width=256, height=144;
  const encoded=await host.assets.readBytes('tile.png',host.signal);
  const decoded=host.images.decode(encoded,host.signal);
  const file=await host.raster.loadPng('tile.png',4,4,host.signal);
  const original=copyImageData2DPixels(decoded), loaded=copyImageData2DPixels(file);
  if(original.length!==64||!loaded.every((value,i)=>value===original[i])||
      original[0]!==255||original[3]!==255||original[11]!==128)
    throw Error('Harmony native PNG decode did not preserve the authored image');

  const runs=[{text:'Egret 你好',size:20,weight:600}];
  const widths=host.raster.measureText(runs);
  const measures=host.raster.measureTextInk(runs);
  if(widths[0]<=0||measures[0].width!==widths[0]||measures[0].right<=measures[0].left)
    throw Error('Harmony native text metrics are invalid');
  const text=host.raster.drawText(196,36,[{...runs[0],x:3,y:0,maxWidth:190,color:'#f2dfb5',
    strokeWidth:1,strokeColor:'#406080'}]);
  if(!copyImageData2DPixels(text).some((value,i)=>i%4===3&&value))throw Error('Harmony text is empty');
  const atlas=host.text.rasterizeGlyphs('A中',32,22);
  for(let cell=0;cell<2;cell++){
    let visible=false;
    for(let row=0;row<32;row++)
      for(let x=cell*32;x<(cell+1)*32;x++)visible ||= atlas.alpha[row*atlas.width+x]>0;
    if(!atlas.advances[cell]||!visible)throw Error('Harmony glyph is empty');
  }
  const glyphPixels=new Uint8Array(atlas.width*atlas.height*4);
  for(let i=0;i<atlas.alpha.length;i++)glyphPixels.set([255,255,255,atlas.alpha[i]],i*4);
  const glyph=createImageData2D({width:atlas.width,height:atlas.height,pixels:glyphPixels});
  const sources=[decoded,text,glyph];
  const pages=sources.map((source,i)=>host.images.page(i+1,source));
  const engine=await createEngine({host}),scope=engine.createScope();
  const type=createAssetType('harmony-native-raster-panel',isTexture);
  async function close(){try{scope.dispose();}finally{await engine.dispose();}}
  try{
    engine.assets.register(type,{
      load(ref){return createTexture(sources[Number(ref.id)]);},
      dispose(texture){texture.dispose();}
    });
    const leases=await engine.createAssetGroup(scope,sources.map((_,i)=>createAssetRef(type,String(i)))).ready;
    const sprite=scope.use(new Sprite());
    sprite.graphics.beginFill(0x28354b).drawRect(12,12,232,120).endFill();
    engine.stage.addChild(sprite);
    const tile=scope.use(new Bitmap(leases[0]));tile.x=24;tile.y=25;tile.scaleX=tile.scaleY=12;
    const label=scope.use(new Bitmap(leases[1]));label.x=30;label.y=88;
    const cells=scope.use(new Bitmap(leases[2]));cells.x=112;cells.y=24;cells.scaleX=cells.scaleY=1.5;
    engine.stage.addChild(tile);engine.stage.addChild(label);engine.stage.addChild(cells);
    let contact;
    return {
      width,height,pages,
      input(event){
        if(event.type==='down'&&contact===undefined)contact=event.id;
        if(contact!==event.id||(event.type!=='up'&&event.type!=='cancel'))return;
        contact=undefined;
        if(event.type==='up')tile.x=tile.x===24?40:24;
      },
      capture:()=>engine.captureSharedFrame({width,height,clearColor:0x111924,clearAlpha:1,outputAlpha:'opaque'}),
      close
    };
  }catch(error){await close();throw error;}
}
