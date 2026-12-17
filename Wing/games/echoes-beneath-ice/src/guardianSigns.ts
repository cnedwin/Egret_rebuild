import { Mesh3D, createGeometry3D, createTrail3D, createUnlitMaterial3D, type Play3DGame } from '@egret/3d';
import { catalog, enemyMove, windupFor, chargeBeatFrames } from './data.ts';
import type { GameState } from './state.ts';
import { crossedRuler, cupLanding } from './keeper.ts';
import { bow, clamp01, dangerEdge, iceInk, type IcePoint, type IceStroke } from './lakeInk.ts';

type Mark=ReturnType<typeof iceInk>;
type Move=(typeof catalog.bossMoves)[number];
const copper=0xe79550, gold=0xffdd8d, red=0xed795f, pale=0xffebc2;
const stroke=(path:IcePoint[],width=.021,color=copper):IceStroke=>({path,width,color});
const radial=(angle:number,r:number):IcePoint=>[Math.sin(angle)*r,Math.cos(angle)*r];
const timeStroke=(path:IcePoint[],color=0xffc04e):IceStroke[]=>[
  {path,width:.098,color:0x512b1b,joined:true},{path,width:.054,color,joined:true}
];
// 实线界限不动。空心箭齿只报时，最后一齿的尖端在接触帧抵达实线。
function timingTeeth(r:number,half:number,circle:boolean):IceStroke[]{
  const lines:IceStroke[]=[],count=circle?8:5;
  for(let i=0;i<count;i++){
    const a=circle?2*Math.PI*i/count:half*((i+.5)*2/count-1);
    const spread=.17/Math.max(.3,r),low=circle?r+.21:r-.21;
    const path=[radial(a-spread,low),radial(a,r),radial(a+spread,low)];
    lines.push(...timeStroke(path));
  }
  return lines;
}
function makeMark(game:Play3DGame,name:string,lines:IceStroke[],height=.044){
  const ink=iceInk(name,lines,height);
  game.scene.addChild(ink.mesh);ink.mesh.visible=false;
  return ink;
}
function familyInk(game:Play3DGame,m:Move,beat=-1){
  const part=m.beats?.[beat],r=part?.range??m.range,half=(part?.arc??m.arc)*Math.PI/360,w=(part?.width??m.width)*.5;
  const lines:IceStroke[]=[],moving:IceStroke[]=[],stages:Mark[]=[];
  const shape=part?.shape??catalog.moveFamilies.find(f=>f.id===m.family)?.shape;
  const edgeColor=part?.blockable===false||m.family==='grab'?0xffafa2:0xffeac6;
  if(shape==='fan'||shape==='hook'){
    // The brush widens along the sweep. Leave a fine outline at both feet.
    // Reuse the existing strips, junctions and true centreline, including the closing join.
    const edge:IcePoint[]=[[0,0],...bow(r,-half,half,56),[0,0]];
    const swell=(t:number)=>Math.sin(Math.PI*t)**2;
    lines.push(
      {path:edge,joined:true,color:0x192b39,width:t=>.065+.045*swell(t)},
      {path:edge,joined:true,color:edgeColor,width:t=>.027+.022*swell(t)}
    );
  }else if(shape==='circle'){
    lines.push(...dangerEdge(bow(r,0,Math.PI*2,64),part?0xc8fcf1:edgeColor));
  }else if(shape==='line'||shape==='grab'||shape==='projectile'){
    lines.push(...dangerEdge([[-w,0],[-w,r],[w,r],[w,0],[-w,0]],edgeColor));
  }
  switch(m.family){
    case 'sweep':
      moving.push(...timingTeeth(r,half,false));
      break;
    case 'thrust':
      moving.push(...timeStroke([[-w*.62,-.23],[0,0],[w*.62,-.23]]));
      break;
    case 'leap':
      moving.push(...timingTeeth(r,Math.PI,true));
      break;
    case 'charge':
      for(let j=0;j<3;j++){
        const radius=r*(.48+j*.20);
        stages.push(makeMark(game,'压舷 · 第'+(j+1)+'刻',[
          stroke(bow(radius,-half*.69,half*.69),.034,j===2?pale:gold),
          stroke([[0,radius-.10],[0,radius+.11]],.04,gold)
        ],.050));
      }
      break;
    case 'shot':
      for(let z=.48;z<r;z+=.56)lines.push(stroke([[0,z],[0,Math.min(r,z+.29)]],.021,0xf2c585));
      for(const side of [-1,1])moving.push(stroke([[side*(w+.13),.22],[side*w,.51],[0,.78]],.037,gold));
      break;
    case 'signature':{
      const dye=part?.blockable===false?red:0xa8e7e0;
      if(part?.shape==='circle'){
        moving.push(...timingTeeth(r,Math.PI,true));
      }else if(part?.shape==='fan'){
        moving.push(...timingTeeth(r,half,false));
      }else{
        moving.push(...timeStroke([[-w*.63,-.25],[0,0],[w*.63,-.25]],part?.shape==='grab'?red:undefined));
        if(part?.shape==='grab'){
          for(let j=0;j<4;j++)lines.push(stroke([[-w,r*(j+.1)/5],[w,r*(j+1.4)/5]],.028,red),stroke([[w,r*(j+.1)/5],[-w,r*(j+1.4)/5]],.028,red));
          // 网沿被钳根牵住，绳腹从两边向中心下垂，随地纹一起绷到表中的宽度。
          const cords:IceStroke[]=[];
          for(let j=0;j<3;j++){
            const z=r*(.26+j*.30);
            cords.push(stroke([[-w,z],[0,z-.18],[w,z]],.024,0xd3a16a));
          }
          for(let i=-2;i<=2;i++)cords.push(stroke([[i*w/2,.15],[i*w*.43,r*.54],[i*w/2,r*.9]],.018,0xc18d5f));
          stages.push(makeMark(game,'收空网 · 双钳绳腹',cords));
        }
      }
      for(let j=0;j<=beat;j++){const z=r*(.49+j*.11);lines.push(stroke([[-.14,z-.065],[0,z+.05],[.14,z-.065]],.034,pale));}
      if(m.motion === 'crossedThrust'){
        for(let n=1;n<12;n++){
          const z=r*n/12;
          lines.push(stroke([[-w,z],[-w+w*(n%3===0?.87:.38),z]],.023,dye));
        }
      }
      break;
    }    case 'grab':
      // 外圈显示抓投距离；成对的反钩向同一个缺口闭合，红色双钩只用于不可格挡的动作。
      for(const sign of [-1,1]){
        const hook:IcePoint[]=[[.28,.56],[.52,.92],[.62,1.39],[.54,r-.20],[.39,r],[.22,r-.05],[.17,r-.22]];
        stages.push(makeMark(game,'挽客 · 双钩',[stroke(hook.map(([x,z])=>[x*sign,z]),.046,0xff9475)],.056));
      }
      break;
  }
  const fixed=makeMark(game,m.nameZh,lines);
  const pointer=moving.length?makeMark(game,m.nameZh+' · 收势线',moving,.057):undefined;
  return {m,beat,fixed,pointer,stages};
}

function flyingReed(game:Play3DGame){
  const positions:number[]=[],colors:number[]=[];
  const rings=[[-.50,.012],[-.24,.047],[.06,.038],[.16,.072],[.49,.002]];
  for(let j=1;j<rings.length;j++)for(let i=0;i<5;i++){
    const point=(j:number,i:number)=>[rings[j][1]*Math.cos(i*Math.PI*2/5),rings[j][1]*Math.sin(i*Math.PI*2/5),rings[j][0]];
    const a=point(j-1,i),b=point(j-1,i+1),c=point(j,i+1),d=point(j,i);
    positions.push(...a,...b,...c,...a,...c,...d);
    const tint=j<3?[.54,.35,.15]:[.89,1,.87];
    for(let k=0;k<6;k++)colors.push(...tint);
  }
  const geometry=createGeometry3D({positions,colors}),material=createUnlitMaterial3D({vertexColors:true,side:'double'});
  const dart=new Mesh3D(geometry,material);dart.name='飞苇 · 飞行中的苇签';dart.visible=false;game.scene.addChild(dart);
  const trail=createTrail3D({lifetime:.12,points:17,minDistance:.04,width:.08,endWidth:.012,color:0xffdf9a,endColor:0x9ab7b8,endOpacity:0});
  game.scene.addChild(trail);
  return {update(s:GameState,dt:number,show:boolean){
    if(s.shotMoveId&&show){
      if(!dart.visible)trail.clear();
      dart.visible=true;dart.setPosition(s.shotX,1.17,s.shotZ);dart.setRotation(0,Math.atan2(s.shotDirX,s.shotDirZ),0);
      trail.push(s.shotX,1.17,s.shotZ);
    }else dart.visible=false;
    trail.update(dt);
  },dispose(){dart.removeFromParent();geometry.dispose();material.dispose();trail.removeFromParent();trail.dispose();}};
}

export function keeperSigns(game:Play3DGame,bossId='pole'){
  const moves=catalog.bossMoves.filter(m=>m.bossId===bossId);
  const signs=moves.flatMap(m=>m.beats?.length?m.beats.map((_,i)=>familyInk(game,m,i)):[familyInk(game,m)]);
  const dart=flyingReed(game);
  const prints=Array.from({length:Math.max(0,...moves.map(m=>m.beats?.length??0))},(_,i)=>({
    mark:makeMark(game,'独招 · 触冰印',[
      stroke(bow(.40,.15,Math.PI*1.82),.018,0xa3e3de),
      stroke(bow(.29,Math.PI*.96,Math.PI*2.16),.024,i?gold:pale)
    ],.068),age:Infinity
  }));
  // 破瓷保留釉面、灰胎与金色断口。在当前实落点上方翻扣，冰圈负责给出准确边界。
  const shardGeometry=moves.some(m=>m.motion==='fixedLandings')?createGeometry3D({
    positions:[-.31,.07,.12,.26,.11,.18,.17,-.14,-.12, -.31,.07,.12,.17,-.14,-.12,-.12,-.16,-.27,
      -.31,.07,.12,.26,.11,.18,.24,.065,.18, -.31,.07,.12,.24,.065,.18,-.30,.021,.12],
    colors:[.32,.66,.57,.78,.86,.70,.16,.41,.39, .32,.66,.57,.16,.41,.39,.26,.48,.45,
      .96,.75,.42,.98,.88,.63,.51,.36,.23, .96,.75,.42,.51,.36,.23,.65,.47,.28]
  }):undefined;
  const glaze=shardGeometry?createUnlitMaterial3D({vertexColors:true,side:'double'}):undefined;
  const shard=shardGeometry?new Mesh3D(shardGeometry,glaze!):undefined;
  if(shard){shard.visible=false;game.scene.addChild(shard);}
  function tap(point:{x:number;z:number;beat:number}){
    const print=prints[point.beat];
    if(!print)return;
    print.mark.mesh.setPosition(point.x,0,point.z);
    print.age=0;
  }
  function update(s:GameState,dt:number,show:boolean){
    dart.update(s,dt,show);
    if(shard){
      shard.visible=show&&enemyMove(s.bossMoveId)?.motion === 'fixedLandings'&&s.bossStage==='windup';
      if(shard.visible){
        const p=clamp01(s.bossActionFrame/windupFor(s.bossMoveId,s.bossPhase,s.signatureBeat));
        shard.setPosition(s.bossTargetX,.12+2.25*(1-p*p),s.bossTargetZ);
        shard.setRotation(p*2.8,s.bossYaw+s.signatureBeat*.67,1.1-p*.8);
      }
    }
    for(const print of prints){
      print.age+=dt;
      const life=clamp01(print.age/.46);
      print.mark.mesh.visible=show&&life<1;
      if(print.mark.mesh.visible){
        const spread=.34+life*1.48;
        print.mark.mesh.setScale(spread,1,spread);
        print.mark.material.opacity=(1-life)*.93;
      }
    }
    for(const {m,beat,fixed,pointer,stages} of signs){
      const cross=m.motion === 'crossedThrust'&&m.id===s.bossMoveId;
      const imprint=cross&&s.signatureBeat===1&&(beat===0||s.bossStage==='recover');
      const swept=m.motion === 'opposedSweeps' && beat===0 && s.signatureBeat===1;
      const nextCup=m.motion === 'fixedLandings' && beat>s.signatureBeat;
      const visible=show&&m.id===s.bossMoveId&&((beat<0||beat===s.signatureBeat)&&(s.bossStage==='windup'||s.bossStage==='active')||
        imprint&&['windup','active','recover'].includes(s.bossStage)||(nextCup||swept)&&(s.bossStage==='windup'||s.bossStage==='active'));
      const all=pointer?[fixed,pointer,...stages]:[fixed,...stages];
      for(const mark of all)mark.mesh.visible=visible;
      if(!visible)continue;
      const p=s.bossStage==='active'?1:clamp01(s.bossActionFrame/windupFor(m.id,s.bossPhase,s.signatureBeat));
      const shape=m.beats?.[beat]?.shape,target=m.family==='leap'||shape==='circle';
      const line=cross&&(s.signatureBeat===1||s.bossStage==='active')?crossedRuler(s,beat):undefined;
      const center=nextCup?cupLanding(s,beat):undefined;
      const yaw=swept?s.bossYaw+(m.beats[0].yawOffsetDeg-m.beats[1].yawOffsetDeg)*Math.PI/180:
        line?.yaw??Math.atan2(s.bossAimX,s.bossAimZ);
      const x=center?.x??line?.x??(target?s.bossTargetX:s.bossX);
      const z=center?.z??line?.z??(target?s.bossTargetZ:s.bossZ);
      for(const mark of all){mark.mesh.setPosition(x,0,z);mark.mesh.setRotation(0,yaw,0);}
      if(nextCup||swept){
        fixed.material.opacity=swept?.22:.33;
        if(pointer)pointer.mesh.visible=false;
        continue;
      }
      if(imprint){
        fixed.material.opacity=s.bossStage==='recover'?.42*(1-s.bossActionFrame/m.recovery):.38;
        if(pointer)pointer.mesh.visible=false;
        continue;
      }
      fixed.material.opacity=1;
      if(pointer){
        switch(m.family){
          case 'sweep':pointer.mesh.setScale(.64+.36*p,1,.64+.36*p);break;
          case 'signature': if(shape==='fan'||shape==='circle'){const r=shape==='circle'?1.4-.4*p:.62+.38*p;pointer.mesh.setScale(r,1,r);break;}
          case 'thrust':{
            const length=(m.beats?.[beat]?.range??m.range)*(.12+.88*p);
            pointer.mesh.setPosition(x+Math.sin(yaw)*length,0,z+Math.cos(yaw)*length);break;
          }
          case 'leap':pointer.mesh.setScale(1.48-.48*p,1,1.48-.48*p);break;
          case 'shot':{
            const d=(m.range-.8)*p;pointer.mesh.setPosition(x+s.bossAimX*d,0,z+s.bossAimZ*d);break;
          }
        }
      }
      if(shape==='grab' && beat>=0){
        const net=stages[0].mesh;
        net.setPosition(x,.13+.52*(1-p),z);
        net.setScale(.6+.4*p,1,.25+.75*p);
      }
      if(m.family==='charge'){
        const beats=chargeBeatFrames(m.id,s.bossPhase);
        stages.forEach((stage,i)=>stage.mesh.visible=s.bossStage==='active'||s.bossActionFrame>=beats[i]);
      }
      if(m.family==='grab')stages.forEach((stage,i)=>{
        const offset=(i===0?-1:1)*(.34*(1-p)-.12*p);
        stage.mesh.setPosition(x+Math.cos(yaw)*offset,0,z-Math.sin(yaw)*offset);
      });
    }
  }
  const onIce=signs.flatMap(s=>[s.fixed,...(s.pointer?[s.pointer]:[]),...s.stages].map(mark=>mark.mesh));
  onIce.push(...prints.map(p=>p.mark.mesh));
  return {update,tap,onIce,dispose(){for(const sig of signs){sig.fixed.dispose();sig.pointer?.dispose();sig.stages.forEach(m=>m.dispose());}prints.forEach(p=>p.mark.dispose());dart.dispose();
    shard?.removeFromParent();shardGeometry?.dispose();glaze?.dispose();}};
}
