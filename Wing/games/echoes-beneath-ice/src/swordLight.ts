import { Mesh3D,createGeometry3D,createUnlitMaterial3D,type Play3DGame } from '@egret/3d';
import { bow,iceInk } from './lakeInk.ts';
import { catalog } from './data.ts';
/** 半月锋沿判定的150度扇面扫过，侧刃离地，冰上同时泛起第二条窄反光。 */
export function crossingNote(g:Play3DGame) {
 const art=catalog.playerMoves.find(m=>m.id==='ultimate')!,half=art.arc*Math.PI/360;
 const blade=iceInk('渡音 · 半月锋',[
   {path:bow(art.range*.94,-half,half,64),width:u=>.010+.13*Math.sin(Math.PI*u),color:0x4ad4d9},
   {path:bow(art.range*.94+.045,-half,half,64),width:u=>.006+.037*Math.sin(Math.PI*u),color:0xffe7a3},
   {path:bow(art.range*.84,-half*.92,half*.97,48),width:u=>.004+.046*Math.sin(Math.PI*u),color:0xa3ede1},
 ],0,true);
 const echo=iceInk('渡音 · 冰面回光',[{path:bow(art.range,-half,half,48),width:u=>.016+.044*Math.sin(Math.PI*u),color:0x92f6e5}],.069,true);
 g.scene.addChild(blade.mesh);g.scene.addChild(echo.mesh);blade.mesh.visible=echo.mesh.visible=false;
 return {draw(frame:number,active:boolean,quiet:boolean,x:number,z:number,yaw:number){
     const cut=frame-art.windup;
     blade.mesh.visible=echo.mesh.visible=active&&cut>0;
     if(!blade.mesh.visible)return;
     const sweep=Math.min(1,cut/art.active);
     const fade=1-Math.min(1,Math.max(0,(cut-art.active)/Math.max(1,art.recovery)));
     blade.mesh.setPosition(x,.75+sweep*.35,z);blade.mesh.setRotation(-.16,yaw,.02);
     echo.mesh.setPosition(x,0,z);echo.mesh.setRotation(0,yaw,0);
     blade.reveal(sweep);echo.reveal(Math.min(1,sweep*1.12));blade.material.opacity=fade*(quiet?.48:.92);echo.material.opacity=fade*.55;
   },dispose(){blade.dispose();echo.dispose();}};
}
/** 墨色接地影由三圈顶点色渐退，边缘不描圆，人物脚下保留贴地的深色。 */
export function contactInk(g:Play3DGame,radius:number){
 const positions:number[]=[],colors:number[]=[],indices:number[]=[];
 for(let band=0;band<4;band++)for(let i=0;i<=28;i++){
   const a=i*Math.PI/14,r=[0,.28,.65,1][band]*radius;
   positions.push(Math.sin(a)*r,0,Math.cos(a)*r*.76);
   const c=[.26,.39,.75,1][band];colors.push(c,c,c);
   if(band<3&&i<28){const k=band*29+i;indices.push(k,k+29,k+1,k+1,k+29,k+30);}
 }
 const geometry=createGeometry3D({positions,colors,indices}),mat=createUnlitMaterial3D({vertexColors:true,side:'double',alphaMode:'blend',blending:'multiply',depthWrite:false,toneMapped:false});
 const mesh=new Mesh3D(geometry,mat);mesh.name='脚底团墨';mesh.castShadow=false;mesh.receiveShadow=false;g.scene.addChild(mesh);
 return {mesh,dispose(){mesh.removeFromParent();geometry.dispose();mat.dispose();}};
}
