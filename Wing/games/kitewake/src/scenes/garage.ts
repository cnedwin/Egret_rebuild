import { picture, placePicture, screenSetup } from '../art.ts';
import type { Play3DGame, PlayText, Sprite } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { session, setLoadout, getStats, startNew, equipRibbon, selectedTrack } from '../session.ts';
import type { Stats } from '../defaults.ts';
import { createKart } from '../world.ts';
import { gridLoadouts } from '../state.ts';
import { clamp } from '../course.ts';
import { gateModel, shedModel, willowModel } from '../models.ts';
import { playMood } from '../audio.ts';

type Game = Play3DGame;
type Wing = WingContext<Game>;
const fields = ['driverId','vehicleId','partId','difficultyId'] as const;
type Field = typeof fields[number];
const tables = { driverId:'drivers', vehicleId:'vehicles', partId:'parts', difficultyId:'difficulties' } as const;
const statKeys = ['top','accel','turn','mass'] as const;
const units = ['m/s','m/s²','°','kg'];
const garageGold=0xffcf76, garagePaper=0xfff2d9, garageMuted=0xc2d1cb, garageInk=0x112c32, deep=0x102427;
let stepSelection: ((field:Field, direction:number)=>boolean) | undefined;
let launch: (()=>boolean) | undefined;
let testWheel: ((direction:number)=>boolean) | undefined;

function frameKart(game:Game){
  game.camera.x=3.31;game.camera.y=2.23;game.camera.z=5.19;game.camera.fov=67;
  game.camera.lookAt(-2.68,-2.07,1.65);
  game.camera.node.setPosition(3.31,2.23,5.19);
  game.camera.node.lookAt(-2.68,-2.07,1.65);
}

export function openGarage(w:Wing) { void w.scenes.goto('garage'); }
export function garageStep(field:string, direction:number):boolean {
  const key=fields.find(id=>id===field || id.slice(0,-2)===field);
  return key && direction ? stepSelection?.(key, Math.sign(direction)) ?? false : false;
}
export function startFromGarage():boolean { return launch?.() ?? false; }
export function garageSteer(direction:number):boolean { return testWheel?.(Math.sign(direction)) ?? false; }

export function registerGarage(wing:Wing) {
  let preview:ReturnType<typeof createKart> | undefined;
  let focused=0, padDirection=0, confirmHeld=false, backHeld=false, ready=false;
  let wheelInput=0, tapDirection=0, tapTime=0, maxTurn=0;
  let displayTime=0;
  let changeRibbon:(()=>void)|undefined, ribbonHeld=false, viewingTail=false;
  let readAngle:PlayText;
  const displayYaw=-.15;
  let viewYaw=displayYaw;
  let highlight:Sprite;
  wing.scenes.register('garage',{
    label:wing.text('garage.pick'), pause:false,
    async setup(game,w) {
      const live=screenSetup(w);
      ready=false; stepSelection=undefined; launch=undefined; testWheel=undefined;
      changeRibbon=undefined;viewingTail=!!session.profile.equippedRibbon;ribbonHeld=Boolean(game.keys.gamepad()?.value(3));
      focused=0; padDirection=0; wheelInput=0; tapDirection=0; tapTime=0;displayTime=0;viewYaw=displayYaw;
      confirmHeld=Boolean(game.keys.gamepad()?.value(0)); backHeld=Boolean(game.keys.gamepad()?.value(1));
      playMood(game,'shed');
      game.look({ background:0x61787a,sky:0xffe2bd,ground:0x344b55,light:.76,sun:0xffc98e,sunFrom:[-4,5,4],sunIntensity:1.36,fog:.012 });
      game.ground(160,0x746655);
      const gate=w.slot3d('gate-sails',{width:11.8,height:4.8,depth:.78,fallback:()=>gateModel.add(game)});
      gate.x=-15;gate.z=-20;gate.rotationY=37;
      const shed=w.slot3d('shed-silk',{width:7.45,height:5.14,depth:4.73,fallback:()=>shedModel.add(game)});
      shed.x=-12;shed.z=-4;shed.rotationY=37;
      const willow=w.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)});
      willow.x=-4;willow.z=-18;willow.scale=1.8;
      frameKart(game);

      function panel(x:number,y:number,width:number,height:number,color:number) {
        return game.rect(x+width/2,y+height/2,width,height,color,game.ui);
      }
      function text(value:string,x:number,y:number,size:number,color=garagePaper,bold=false) {
        return game.text(value,{x,y,size,color,bold,retainLastText:true});
      }
      panel(0,0,435,540,deep);
      panel(435,315,525,140,garageInk);
      panel(0,455,960,85,deep);
      panel(24,22,4,35,garageGold);
      text(w.text('garage.pick'),40,20,30,garagePaper,true);
      text(w.text('race.limit',{s:selectedTrack().timeLimitS}),235,27,18,garageGold);
      const values:PlayText[]=[];
      const counters:PlayText[]=[];
      let difficultyLabel:PlayText;
      const pictures=new Map<string,Sprite>();
      const loads:Promise<void>[]=[];
      let previous:Stats=getStats(session.data,session.loadout);
      for(let i=0;i<fields.length;i++) {
        const field=fields[i]!,y=74+i*92;
        panel(17,y,402,80,garageInk);
        const label=field==='difficultyId'?'':w.text('garage.'+field.slice(0,-2));
        // The difficulty's caption starts further left and, in English, a size smaller, to end before its counter.
        const caption=text(label,field==='difficultyId'?97:151,y+8,field==='difficultyId'&&w.language==='en'?16:18,garageMuted);
        if(field==='difficultyId')difficultyLabel=caption;
        counters.push(game.text('',{x:342,y:y+8,size:19,color:garageGold,align:'right',retainLastText:true}));
        values.push(text('',151,y+35,22,garagePaper,true));
        for(const dir of [-1,1]) {
          w.ui.button(w.text(dir<0?'garage.prev':'garage.next'),{
            x:dir<0?54:381,y:y+40,width:64,height:68,role:'secondary',size:30
          },()=>garageStep(field,dir));
        }
        const rows=session.data[tables[field]];
        for(const row of rows) {
          const url=field==='driverId'?picture(w,'portrait-'+row['art']):
            field==='vehicleId'?picture(w,'card-'+row['art']):field==='partId'?picture(w,'badge-'+row['art']):undefined;
          if(!url)continue;
          loads.push(placePicture(game,live,url,{x:118,y:y+40,width:58,height:58,layer:game.ui}).then(node=>{
            if(!node)return;
            node.visible=session.loadout[field]===row.id;
            pictures.set(row.id,node);
          }).catch(()=>{}));
        }
      }
      highlight=panel(17,74,4,80,garageGold);
      panel(435,251,525,64,deep).alpha=.94;
      w.ui.button(w.text('turnLeft'),{x:508,y:283,width:116,height:64,role:'secondary',size:20},()=>garageSteer(-1));
      w.ui.button(w.text('turnRight'),{x:887,y:283,width:116,height:64,role:'secondary',size:20},()=>garageSteer(1));
      text(w.text('grid.rotate'),588,272,19,garagePaper);
      readAngle=text('0°',748,270,23,garageGold,true);
      text(w.text('garage.compare'),453,322,20,garageGold,true);
      text(w.text('garage.before')+' → '+w.text('garage.after'),710,325,18,garageMuted);
      const comparison=statKeys.map((key,i)=>{
        const x=453+(i%2)*249,y=359+Math.floor(i/2)*43;
        text(w.text('grid.'+key),x,y,18,garageMuted);
        return text('',x,y+18,20,garagePaper,true);
      });
      if(!session.profile.ribbons.length)text(w.text('garage.controls'),236,484,18,garageMuted);
      w.ui.button(w.text('grid.back'),{x:112,y:496,width:188,height:64,role:'secondary'},()=>{
        if(!ready)return;
        ready=false;game.sfx.play('silk-tap');void w.scenes.goto('title');
      });
      const startButton=w.ui.button(w.text('grid.start'),{x:833,y:495,width:202,height:68,role:'primary'},()=>startFromGarage());

      const waiting:{id:string;kart:ReturnType<typeof createKart>}[]=[];
      function paint(rebuild:boolean) {
        const loadout=session.loadout;
        pictures.forEach((node,id)=>{node.visible=fields.some(field=>loadout[field]===id);});
        fields.forEach((field,i)=>{
          const rows=session.data[tables[field]];
          const index=rows.findIndex(row=>row.id===loadout[field]);
          values[i]!.text=rows[index]?.[w.language] ?? '';
          counters[i]!.text=(index+1)+' / '+rows.length;
        });
        const current=getStats(session.data,loadout);
        const wind=session.data.difficulties.find(row=>row.id===loadout.difficultyId)!;
        difficultyLabel.text=w.text('garage.difficulty',{bonus:Math.round(wind.catchupMax*100)});
        maxTurn=current.turn;
        statKeys.forEach((key,i)=>{
          const format=(v:number)=>String(Number(v.toFixed(2)));
          const unit=units[i]==='°'?'°':' '+units[i];
          comparison[i]!.text=format(previous[key])+' → '+format(current[key])+unit;
        });
        if(rebuild) {
          preview?.dispose();
          preview=createKart(game,w,loadout.driverId,loadout.vehicleId,loadout.partId,true);
          preview.pose(0,0,0,displayYaw,0,0,0,-wheelInput*maxTurn);
          gridLoadouts(session.data,loadout).slice(1).forEach((kit,i)=>{
            if(waiting[i]?.id===kit.driverId)return;
            waiting[i]?.kart.dispose();
            const kart=createKart(game,w,kit.driverId,kit.vehicleId,kit.partId);
            const side=(i%2===0?-1:1)*4.8,back=16+Math.floor(i/2)*3.6;
            kart.pose(side*.8-back*.6,0,-side*.6-back*.8,.64);
            waiting[i]={id:kit.driverId,kart};
          });
        }
      }
      // Scene transitions clear the previous scene's actor registry.
      preview=undefined;paint(true);
      const ribbons=session.data.cupRewards.filter(r=>session.profile.ribbons.includes(r.id));
      if(ribbons.length){
        const ribbonCaption=()=>w.text('cup.tailChoice',{name:ribbons.find(r=>r.id===session.profile.equippedRibbon)?.[w.language]??w.text('cup.unbound')});
        const selector=w.ui.button(ribbonCaption(),{x:470,y:495,width:390,height:64,role:'secondary',size:20},()=>changeRibbon?.());
        changeRibbon=()=>{
          if(!ready||game.asking)return;
          const choices=['',...ribbons.map(r=>r.id)],current=choices.indexOf(session.profile.equippedRibbon);
          equipRibbon(w,choices[(current+1)%choices.length]);
          selector.text=ribbonCaption();viewingTail=true;game.sfx.play('silk-fit');paint(true);
        };
      }
      testWheel=direction=>{
        if(!ready || w.scenes.current!=='garage' || game.asking)return false;
        tapDirection=direction;tapTime=.85;game.sfx.play('silk-tap');return true;
      };
      stepSelection=(field,direction)=>{
        if(!ready || w.scenes.current!=='garage' || game.asking)return false;
        const rows=session.data[tables[field]];
        if(rows.length<2)return false;
        if(field!=='difficultyId') previous=getStats(session.data,session.loadout);
        const i=rows.findIndex(r=>r.id===session.loadout[field]);
        setLoadout(w,{[field]:rows[(i+direction+rows.length)%rows.length]!.id});
        focused=fields.indexOf(field);viewingTail=false;highlight.y=114+92*focused;
        game.sfx.play(field==='difficultyId'?'silk-tap':'silk-fit');paint(field!=='difficultyId');return true;
      };
      let retryStart=false;
      const race=()=>{
        if(w.scenes.current!=='garage')return;
        game.sfx.play('silk-tap');
        if(!startNew(w)){
          retryStart=true;ready=true;startButton.text=w.text('grid.retryStart');return;
        }
        void w.scenes.goto('road');
      };
      launch=()=>{
        if(!ready || w.scenes.current!=='garage' || game.asking)return false;
        ready=false;
        if(!retryStart && w.progress.has('auto')) {
          void game.confirm(w.text('grid.replace'),{yes:w.text('grid.restart'),no:w.text('grid.keep')}).then(yes=>{if(yes)race();else ready=true;});
        } else race();
        return true;
      };
      frameKart(game);
      // The garage takes input once its pictures are in: a screen left while they load would get them afterwards.
      await Promise.all(loads);
      if(live())ready=true;
    },
    update(dt,game,w) {
      frameKart(game);
      if(!ready || game.asking)return;
      const pad=game.keys.gamepad();
      const cycle=Boolean(pad?.value(3));
      if(game.keys.pressed('r') || (cycle&&!ribbonHeld))changeRibbon?.();
      ribbonHeld=cycle;
      const px=pad?.axis(0)??0,py=pad?.axis(1)??0;
      const dir=(pad?.value(12) || py<-.55)?1:(pad?.value(13) || py>.55)?2:
        (pad?.value(14) || px<-.55)?3:(pad?.value(15) || px>.55)?4:0;
      const edge=dir!==padDirection?dir:0;padDirection=dir;
      const confirm=Boolean(pad?.value(0)),back=Boolean(pad?.value(1));
      const goRace=confirm&&!confirmHeld,goBack=back&&!backHeld;confirmHeld=confirm;backHeld=back;
      if(game.keys.pressed('escape') || goBack){ready=false;void w.scenes.goto('title');return;}
      if(game.keys.pressed('enter','space') || goRace){startFromGarage();return;}
      if(game.keys.pressed('up','w') || edge===1)focused=(focused+3)%4;
      if(game.keys.pressed('down','s') || edge===2)focused=(focused+1)%4;
      highlight.y=114+92*focused;
      if(game.keys.pressed('left','a') || edge===3)garageStep(fields[focused]!,-1);
      if(game.keys.pressed('right','d') || edge===4)garageStep(fields[focused]!,1);
      tapTime=Math.max(0,tapTime-dt);
      const held=Number(game.keys.down('e')||Boolean(pad?.value(5)))-Number(game.keys.down('q')||Boolean(pad?.value(4)));
      const target=held || (tapTime>0?tapDirection:0);
      wheelInput+=clamp(target-wheelInput,-dt*5,dt*5);
      const degrees=Math.round(wheelInput*maxTurn);
      readAngle.text=(degrees<0?'‹ ':degrees>0?'› ':'')+Math.abs(degrees)+'°';
      if(!game.reducedMotion && target===0 && wheelInput===0)displayTime+=dt;
      const viewTarget=(viewingTail||focused===2) && !target && !wheelInput?2.80:displayYaw;
      viewYaw+=(viewTarget-viewYaw)*(game.reducedMotion?1:1-Math.exp(-dt*7));
      preview?.pose(0,0,0,viewYaw+.10*Math.sin(displayTime*.4),0,0,0,-wheelInput*maxTurn);
    }
  });
}
