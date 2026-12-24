import { picture } from '../art.ts';
import type { Play3DGame, PlayText, Sprite } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { session, setLoadout, getStats, startNew, equipRibbon, selectedTrack } from '../session.ts';
import type { Stats } from '../defaults.ts';
import { createKart, enableDuskShadows, hangKartSilk } from '../world.ts';
import { paintSky, quayFloor } from '../landscape.ts';
import { worldLook } from '../kit/model3d.ts';
import { gridLoadouts } from '../state.ts';
import { buildCourse, clamp } from '../course.ts';
import { dockModel, gateModel, shedModel, willowModel } from '../models.ts';
import { playMood } from '../audio.ts';
import { beyond, corner, edged, forButtons } from '../screen.ts';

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

/** Frame the hero kart large and crisp in the open right-hand 3D bay while keeping left UI clear. */
function frameKart(game:Game){
  const cx=4.12, cy=2.2, cz=5.8;
  const ax=-2.38, ay=-.18, az=2.1;
  game.camera.x=cx;game.camera.y=cy;game.camera.z=cz;game.camera.fov=54;
  game.camera.lookAt(ax,ay,az);
  game.camera.node.setPosition(cx,cy,cz);
  game.camera.node.lookAt(ax,ay,az);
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
  // The silk of the kart on show, and of the seven that wait behind it.
  let previewSilk:ReturnType<typeof hangKartSilk> | undefined, waitingSilk:typeof previewSilk;
  let focused=0, padDirection=0, confirmHeld=false, backHeld=false, ready=false;
  let wheelInput=0, tapDirection=0, tapTime=0, maxTurn=0;
  let displayTime=0;
  let changeRibbon:(()=>void)|undefined, ribbonHeld=false, viewingTail=false;
  let readAngle:PlayText;
  const displayYaw=-.075;
  /** The draught of the shed, and how fast it meets each kart head on: its silk streams out behind it at every turn. */
  const draught=[1.5,1.1,-.6] as const, bow=3.6;
  let viewYaw=displayYaw;
  let highlight:Sprite;
  wing.scenes.register('garage',{
    label:wing.text('garage.pick'), pause:false,
    async setup(game,w) {
      const screen=w.scenes.scope.signal;
      ready=false; stepSelection=undefined; launch=undefined; testWheel=undefined;
      changeRibbon=undefined;viewingTail=!!session.profile.equippedRibbon;ribbonHeld=Boolean(game.keys.gamepad()?.value(3));
      focused=0; padDirection=0; wheelInput=0; tapDirection=0; tapTime=0;displayTime=0;viewYaw=displayYaw;
      confirmHeld=Boolean(game.keys.gamepad()?.value(0)); backHeld=Boolean(game.keys.gamepad()?.value(1));
      playMood(game,'shed');
      game.look({ background:0xd37a42,sky:0xfff2da,ground:0x586879,light:1.04,sun:0xffd098,sunFrom:[-3,4,4],sunIntensity:1.65,fog:.018 });
      worldLook(game,{bloom:.13,occlusion:.36,vignette:.07,saturation:1.03,contrast:1.04,
        rim:{from:[4,2,-3],color:0xc6ebff,intensity:.92}});
      enableDuskShadows(game);
      game.camera.node.far=580;
      w.scenes.scope.use({dispose(){previewSilk?.dispose();waitingSilk?.dispose();previewSilk=waitingSilk=undefined;}});
      const sky=paintSky(session.course ?? buildCourse(session.data.tracks[0]!));
      sky.mesh.setRotation(0,.38,0);
      game.scene.addChild(sky.mesh);
      w.scenes.scope.use({dispose(){sky.mesh.removeFromParent();sky.dispose();}});
      const floor=quayFloor(true);
      game.scene.addChild(floor.mesh);
      w.scenes.scope.use({dispose(){floor.mesh.removeFromParent();floor.dispose();}});
      const gate=w.slot3d('gate-sails',{width:11.8,height:4.8,depth:.78,fallback:()=>gateModel.add(game)});
      gate.x=-14;gate.z=-18;gate.rotationY=35;
      const shed=w.slot3d('shed-silk',{width:7.45,height:5.14,depth:4.73,fallback:()=>shedModel.add(game)});
      shed.x=-9.8;shed.z=-4.8;shed.rotationY=35;
      const dock=w.slot3d('dock-house',{width:7.45,height:5.14,depth:4.73,fallback:()=>dockModel.add(game)});
      dock.x=3.8;dock.z=-14.5;dock.rotationY=-18;
      const willow=w.slot3d('tree-willow',{width:3.25,height:3.5,depth:2.7,fallback:()=>willowModel.add(game)});
      willow.x=-5.4;willow.z=-10;willow.scale=1.45;
      frameKart(game);

      // The loadout keeps to the left edge of the screen and the readings to the right, which opens the bay between
      // them on a long phone. The grounds run on past the design, to every edge of the glass.
      const bar=game.sprite(pen=>{
        pen.beginFill(deep,.94).drawRect(-480,456,1920,84+beyond).endFill();
        pen.lineStyle(1,garageGold,.32).moveTo(-480,456).lineTo(1440,456);
      },game.ui);
      const left=corner(game,w,{x:'left'}),right=corner(game,w,{x:'right'});
      function panel(layer:Sprite,x:number,y:number,width:number,height:number,color:number,alpha=1) {
        const p=game.rect(x+width/2,y+height/2,width,height,color,layer);
        p.alpha=alpha;
        return p;
      }
      function text(layer:Sprite,value:string,x:number,y:number,size:number,color=garagePaper,bold=false,align:'left'|'right'|'center'='left') {
        return edged(game,value,x,y,size,{color,bold,align,layer});
      }

      // Keep the rider portrait and comparison panel clear of the kart.
      const chrome=game.sprite(pen=>{
        // Left loadout column backdrop
        pen.beginFill(deep,.92).drawRect(-480,-beyond,906,456+beyond).endFill();
        pen.lineStyle(1.5,garageGold,.35).moveTo(426,-beyond).lineTo(426,456);

        // Prominent Guofeng Driver Half-Body Portrait Showcase Frame (top-center-right, x=442..608, y=14..184)!
        pen.lineStyle().beginFill(0x0e232a,.84).drawRoundRect(442,14,166,172,16).endFill();
        pen.lineStyle(1.8,garageGold,.72).drawRoundRect(442,14,166,172,16);
        pen.lineStyle(1,0x7da29c,.32).drawRoundRect(447,19,156,162,13);
      },left);
      // Leave the middle of the right panel open for the rotating vehicle.
      const sheet=game.sprite(pen=>{
        pen.beginFill(0x0e242b,.82).drawRoundRect(442,344,504,102,14).endFill();
        pen.lineStyle(1.4,garageGold,.48).drawRoundRect(442,344,504,102,14);
      },right);
      bar.touchEnabled=chrome.touchEnabled=sheet.touchEnabled=false;

      panel(left,22,20,4,34,garageGold);
      text(left,w.text('garage.pick'),36,18,29,garagePaper,true);
      text(left,w.text('race.limit',{s:selectedTrack().timeLimitS}),230,25,18,garageGold);

      const heroDriverName=text(left,'',525,156,19,garageGold,true,'center');
      const heroPortraits=new Map<string,Sprite>();

      const values:PlayText[]=[];
      const counters:PlayText[]=[];
      let difficultyLabel:PlayText;
      const pictures=new Map<string,Sprite>();
      const loads:Promise<void>[]=[];
      let previous:Stats=getStats(session.data,session.loadout);

      for(let i=0;i<fields.length;i++) {
        const field=fields[i]!,y=70+i*94;
        panel(left,15,y,396,82,garageInk,.95);
        const label=field==='difficultyId'?'':w.text('garage.'+field.slice(0,-2));
        const caption=text(left,label,field==='difficultyId'?95:156,y+8,field==='difficultyId'&&w.language==='en'?17:18,garageMuted);
        if(field==='difficultyId')difficultyLabel=caption;
        counters.push(text(left,'',336,y+8,18,garageGold,false,'right'));
        values.push(text(left,'',156,y+36,22,garagePaper,true));
        for(const dir of [-1,1]) {
          w.ui.button(w.text(dir<0?'garage.prev':'garage.next'),{
            x:dir<0?51:375,y:y+41,width:64,height:68,role:'secondary',size:28,layer:forButtons(left)
          },()=>garageStep(field,dir));
        }
        const rows=session.data[tables[field]];
        for(const row of rows) {
          const url=field==='driverId'?picture(w,'portrait-'+row['art']):
            field==='vehicleId'?picture(w,'card-'+row['art']):field==='partId'?picture(w,'badge-'+row['art']):undefined;
          if(!url)continue;
          const thumbSize=field==='driverId'?72:62;
          loads.push(game.image(url,{x:117,y:y+41,width:thumbSize,height:thumbSize,layer:left}).then(node=>{
            node.visible=session.loadout[field]===row.id;
            pictures.set(row.id,node);
          }).catch(()=>{}));
          if(field==='driverId'){
            loads.push(game.image(url,{x:525,y:86,width:136,height:136,layer:left}).then(node=>{
              node.visible=session.loadout.driverId===row.id;
              node.name=row[w.language];
              heroPortraits.set(row.id,node);
            }).catch(()=>{}));
          }
        }
      }
      highlight=panel(left,15,70,4,82,garageGold);

      // Centre the steering angle between the two buttons in both languages.
      w.ui.button(w.text('turnLeft'),{x:671,y:48,width:102,height:64,role:'secondary',size:19,layer:forButtons(right)},()=>garageSteer(-1));
      w.ui.button(w.text('turnRight'),{x:893,y:48,width:102,height:64,role:'secondary',size:19,layer:forButtons(right)},()=>garageSteer(1));
      panel(right,727,16,110,64,0x0e242b,.88);
      text(right,w.text('grid.rotate'),782,22,16,garageMuted,false,'center');
      readAngle=text(right,'0°',782,45,21,garageGold,true,'center');

      text(right,w.text('garage.compare'),458,351,19,garageGold,true);
      text(right,w.text('garage.before')+' → '+w.text('garage.after'),706,352,17,garageMuted);
      const comparison=statKeys.map((key,i)=>{
        const x=456+(i%2)*234,y=379+Math.floor(i/2)*32;
        const english=w.language==='en';
        text(right,w.text('grid.'+key),x,y,english?15:17,garageMuted);
        return text(right,'',x+(english?95:86),y,english?16:18,0xffe2a3,true);
      });

      if(!session.profile.ribbons.length)text(left,w.text('garage.controls'),236,486,18,garageMuted);
      w.ui.button(w.text('grid.back'),{x:112,y:496,width:188,height:64,role:'secondary',layer:forButtons(left)},()=>{
        if(!ready)return;
        ready=false;game.sfx.play('silk-tap');void w.scenes.goto('title');
      });
      const startButton=w.ui.button(w.text('grid.start'),{x:833,y:495,width:202,height:68,role:'primary',layer:forButtons(right)},()=>startFromGarage());

      const waiting:{id:string;kart:ReturnType<typeof createKart>}[]=[];
      function paint(rebuild:boolean) {
        const loadout=session.loadout;
        pictures.forEach((node,id)=>{node.visible=fields.some(field=>loadout[field]===id);});
        heroPortraits.forEach((node,id)=>{node.visible=loadout.driverId===id;});
        const driverRow=session.data.drivers.find(d=>d.id===loadout.driverId);
        heroDriverName.text=driverRow?.[w.language]??'';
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
          previewSilk?.dispose();preview?.dispose();
          preview=createKart(game,w,loadout.driverId,loadout.vehicleId,loadout.partId,true);
          preview.pose(.15,0,.35,displayYaw,0,0,0,-wheelInput*maxTurn,[0,0,0,0],0,0);
          previewSilk=hangKartSilk(game,[preview],draught,bow);previewSilk.update(0);
          let arrived=false;
          gridLoadouts(session.data,loadout).slice(1).forEach((kit,i)=>{
            if(waiting[i]?.id===kit.driverId)return;
            waiting[i]?.kart.dispose();
            const kart=createKart(game,w,kit.driverId,kit.vehicleId,kit.partId);
            const side=(i%2===0?-1:1)*4.8,back=14+Math.floor(i/2)*3.6;
            kart.pose(side*.8-back*.6,0,-side*.6-back*.8,.64);
            waiting[i]={id:kit.driverId,kart};arrived=true;
          });
          if(arrived){
            waitingSilk?.dispose();
            waitingSilk=hangKartSilk(game,waiting.map(({kart})=>kart),draught,bow);waitingSilk.update(0);
          }
        }
      }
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
        focused=fields.indexOf(field);viewingTail=false;highlight.y=111+94*focused;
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
      await Promise.all(loads);
      if(!screen.aborted)ready=true;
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
      highlight.y=111+94*focused;
      if(game.keys.pressed('left','a') || edge===3)garageStep(fields[focused]!,-1);
      if(game.keys.pressed('right','d') || edge===4)garageStep(fields[focused]!,1);
      tapTime=Math.max(0,tapTime-dt);
      const held=Number(game.keys.down('e')||Boolean(pad?.value(5)))-Number(game.keys.down('q')||Boolean(pad?.value(4)));
      const target=held || (tapTime>0?tapDirection:0);
      wheelInput+=clamp(target-wheelInput,-dt*5,dt*5);
      const degrees=Math.round(wheelInput*maxTurn);
      readAngle.text=(degrees<0?'‹ ':degrees>0?'› ':'')+Math.abs(degrees)+'°';
      if(!game.reducedMotion && target===0 && wheelInput===0)displayTime+=dt;
      const viewTarget=(viewingTail||focused===2) && !target && !wheelInput?-2.233:displayYaw;
      viewYaw+=(viewTarget-viewYaw)*(game.reducedMotion?1:1-Math.exp(-dt*7));
      preview?.pose(.15,0,.35,viewYaw+.11*Math.sin(displayTime*.45),0,0,0,-wheelInput*maxTurn,undefined,displayTime);
      previewSilk?.update(dt);waitingSilk?.update(dt);
    }
  });
}
