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
// Black that thins out to the edge darkens the ice as a multiplied ink would, and every platform draws it.
export function contactInk(g:Play3DGame,radius:number){
 const positions:number[]=[],colors:number[]=[],indices:number[]=[];
 for(let band=0;band<4;band++)for(let i=0;i<=28;i++){
   const a=i*Math.PI/14,r=[0,.28,.65,1][band]*radius;
   positions.push(Math.sin(a)*r,0,Math.cos(a)*r*.76);
   // Black that fades out. Installed apps cannot multiply: they would lay a white disc on the ice.
   colors.push(0,0,0,[.453,.342,.119,0][band]);
   if(band<3&&i<28){const k=band*29+i;indices.push(k,k+29,k+1,k+1,k+29,k+30);}
 }
 const geometry=createGeometry3D({positions,colors,indices}),mat=createUnlitMaterial3D({vertexColors:true,side:'double',alphaMode:'blend',depthWrite:false,fog:false,toneMapped:false});
 const mesh=new Mesh3D(geometry,mat);mesh.name='脚底团墨';mesh.castShadow=false;mesh.receiveShadow=false;g.scene.addChild(mesh);
 return {mesh,dispose(){mesh.removeFromParent();geometry.dispose();mat.dispose();}};
}

// One short-lived, camera-facing spray and a ground echo. Update transforms only on contact.
export function iceImpact(g:Play3DGame) {
 const positions:number[]=[],colors:number[]=[];
 for(let j=0;j<17;j++){
   const a=j*2.39996,dx=Math.cos(a),dy=Math.sin(a);
   const reach=j%4===0?.68:j%3===0?.43:.28+Math.sin(j*24)*.12;
   const stem=.014+(j%4)*.016,half=j%4===0?.021:.012;
   positions.push(dx*stem-dy*half,dy*stem+dx*half,0,dx*reach,dy*reach,0,
                  dx*stem+dy*half,dy*stem-dx*half,0);
   colors.push(1,.91,.58,.95,.29,.046,1,.76,.33);
 }
 const geometry=createGeometry3D({positions,colors});
 const material=createUnlitMaterial3D({vertexColors:true,side:'double',alphaMode:'blend',
   depthWrite:false,blending:'additive',toneMapped:false});
 const spark=new Mesh3D(geometry,material);
 spark.castShadow=spark.receiveShadow=false;
 spark.name='交锋 · 飞金';
 const echo=iceInk('交锋 · 碎玉',Array.from({length:7},(_,i)=>({
   path:bow(1,i*.898+.08,i*.898+.67,9),width:(u:number)=>.014+.042*Math.sin(Math.PI*u),
   color:i%2?0x7addfb:0xffe1a0
 })),.04);
 spark.visible=echo.mesh.visible=false;
 g.scene.addChild(spark);g.scene.addChild(echo.mesh);
 let age=1,power=1,life=.22;
 return {
   nodes:[spark,echo.mesh],
   start(x:number,y:number,z:number,strength:number){
     age=0;power=strength;life=.16+strength*.055;
     spark.setPosition(x,y,z);echo.mesh.setPosition(x,0,z);
   },
   update(dt:number,quiet:boolean){
     if(quiet)age=1;
     const u=age/life;
     spark.visible=u<.79;echo.mesh.visible=u<1;
     if(u>=1)return;
     const p=spark.position;
     spark.setRotation(0,Math.atan2(g.camera.x-p[0],g.camera.z-p[2]),.35+u*.27);
     spark.setScale(power*(.54+Math.sin(u*2.6)*.57));
     material.opacity=Math.max(0,1-u*1.35);
     echo.mesh.setScale(power*(.23+u*(1.6-u*.6)),1,power*(.23+u*(1.6-u*.6)));
     echo.material.opacity=.82*(1-u);
     age+=dt;
   },
   dispose(){spark.removeFromParent();geometry.dispose();material.dispose();echo.dispose();}
 };
}
