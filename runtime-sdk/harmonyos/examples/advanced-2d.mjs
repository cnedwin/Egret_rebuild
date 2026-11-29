// SPDX-License-Identifier: Apache-2.0
import {
  Bitmap, Mesh2D, Sprite, copyImageData2DPixels, createAssetRef, createAssetType,
  createEngine, createImageData2D, createSharedGeometry2D, createTexture,
  createTextureView, isTexture
} from '@egret/engine';

// Authored atlas pixels and genuine display captures require no image decoder.
export async function openGame(host) {
  const width = 128, height = 96;
  const engine = await createEngine({ host });
  const scope = engine.createScope();
  let closed;
  function close() {
    return closed ??= (async () => {
      try { scope.dispose(); } finally { await engine.dispose(); }
    })();
  }
  try {
    const colors = [[255,0,0],[0,255,0],[0,0,255],[255,255,0]];
    function page(replacement) {
      const pixels = new Uint8Array(4*4*4);
      for(let y=0;y<4;y++){
        for(let x=0;x<4;x++){
          const index=(y>>1)*2+(x>>1);
          const rgb=replacement && index===0 ? [0,255,255] : colors[index];
          pixels.set([...rgb,255],(y*4+x)*4);
        }
      }
      const source=createImageData2D({width:4,height:4,pixels});
      return Object.freeze({slot:1,source,width:4,height:4,pixels:()=>copyImageData2DPixels(source)});
    }
    const original=page(false), replacement=page(true);
    const snapshots=[[original],[replacement],[],[],[original]].map(list=>Object.freeze(list));
    const type=createAssetType('harmony-advanced-2d',isTexture);
    engine.assets.register(type,{
      load(ref){
        if(ref.id==='turn')return createTextureView(original.source,{
          packed:{x:0,y:0,width:4,height:4},logicalWidth:6,logicalHeight:6,trimX:1,trimY:1,quarterTurn:1
        });
        return createTexture(ref.id==='mesh' ? replacement.source : original.source);
      },
      dispose(texture){texture.dispose();}
    });
    const [turnLease,meshLease,ordinaryLease]=await engine.createAssetGroup(scope,
      ['turn','mesh','ordinary'].map(id=>createAssetRef(type,id))).ready;
    const sprite=(parent=engine.stage)=>parent.addChild(scope.use(new Sprite()));
    function rect(parent,x,y,w,h,color){
      const node=sprite(parent);
      node.graphics.beginFill(color).drawRect(x,y,w,h).endFill();
      return node;
    }
    function bitmap(parent,lease,x,y,scale){
      const node=parent.addChild(scope.use(new Bitmap(lease)));
      node.x=x;node.y=y;node.scaleX=node.scaleY=scale;
      return node;
    }
    const scene=sprite();
    rect(scene,12,20,104,56,0x182430);
    // Distinct corner markers register the logical stage against a screenshot.
    rect(scene,4,4,4,4,0x40e0bd);rect(scene,120,4,4,4,0xec579e);
    rect(scene,4,88,4,4,0xf4be39);rect(scene,120,88,4,4,0x895de0);
    const atlas=sprite();
    bitmap(atlas,turnLease,40,20,8);

    const mesh=sprite(), clipped=sprite(mesh);
    clipped.clipRect={x:22,y:22,width:82,height:48};
    const poses=Array.from({length:3},(_,i)=>createSharedGeometry2D({
      positions:new Float32Array([24,61,27,26,97,28+i*3]),
      uvs:new Float32Array(6).fill(0.125),lightColors:new Float32Array(12).fill(1),
      darkColors:new Float32Array(9),indices:new Uint16Array([1,2,0])
    }));
    const animated=scope.use(Mesh2D.createBinding(meshLease,poses[0]));
    clipped.addChild(animated.node);
    rect(mesh,42,35,12,9,0x00ff00); // UI follows the mesh in paint order.
    let previousPose=0;
    const material=sprite();
    rect(material,22,27,48,38,0xff0000);
    rect(material,32,36,51,18,0x00ff00).blendMode='multiply';
    rect(material,48,45,42,18,0x0000ff).blendMode='add';

    const effects=sprite(), outer=sprite(effects), inner=sprite(outer);
    outer.clipRect={x:30,y:28,width:25,height:30};
    outer.renderEffect={colorMatrix:[1,0,0,0,0, 0,0,0,0,0, 0,1,0,0,0, 0,0,0,1,0]};
    inner.renderEffect={colorMatrix:[0,0,0,0,0, 1,0,0,0,0, 0,0,0,0,0, 0,0,0,1,0]};
    rect(inner,20,22,44,43,0xff0000);
    rect(effects,40,38,8,8,0x00ff00);
    const halo=sprite(effects);
    halo.renderEffect={glow:{color:0xff0000,blur:2,strength:1,offsetX:14,offsetY:6,knockout:true}};
    rect(halo,70,32,12,16,0xffffff);

    const ordinary=sprite();
    bitmap(ordinary,ordinaryLease,40,26,10);
    const panels=[atlas,mesh,material,effects,ordinary], indicators=sprite();
    let panel,contact;
    function select(index){
      panel=index;panels.forEach((node,i)=>{node.visible=i===panel;});
      indicators.graphics.clear();
      for(let i=0;i<panels.length;i++)
        indicators.graphics.beginFill(i===panel ? 0xe2edee : 0x34485b).drawRect(35+i*12,82,10,2).endFill();
    }
    select(0);
    return {
      width,height,pages:snapshots[0],currentPages:()=>snapshots[panel],
      input(event){
        if(event.type==='down' && contact===undefined)contact=event.id;
        if(event.id!==contact || (event.type!=='up' && event.type!=='cancel'))return;
        contact=undefined;
        if(event.type==='up')select((panel+1)%panels.length);
      },
      capture(tick){
        if(panel===1){
          const pose=Math.floor(tick/12)%poses.length;
          if(pose!==previousPose){
            animated.prepare(meshLease,poses[pose]).commit();
            previousPose=pose;
          }
        }
        return engine.captureSharedFrame({width,height,clearColor:0x111924,clearAlpha:1,outputAlpha:'opaque'});
      },
      close
    };
  }catch(error){await close();throw error;}
}
