import type { Play3DGame, Sprite } from '@egret/3d';
import type { WingContext, WingUiButton } from '@egret/wing/runtime';
import {raceShowcase} from '../showcase.ts';
import { session, recordLessons, saveRace, settleRace } from '../session.ts';
import { stepRace,coastAfterRace,raceReplay,type Drive } from '../rules.ts';
import { predictLakeLanding } from '../race-features.ts';
import { createItemWorld } from '../item-view.ts';
import { createRaceWorld } from '../world.ts';
import { createVehicleContactProvider } from '../physics.ts';
import { manualSteer,thumbTrim } from '../touch-driving.ts';
import { createControls } from '../controls.ts';
import { createHud } from '../hud.ts';
import { approachingLakeLip, automaticFinishDelay, finalLapApproach, selfDrive, selfPlayStepTime, showingFirstBank, showingFirstCharge, enteringFirstFork, showingWindBox } from '../autoplay.ts';
import { startCourseMusic } from '../course-music.ts';
import { featuresFor } from '../course-features.ts';
import { ensureItems } from '../items.ts';
import { corner, forButtons, pinPause } from '../screen.ts';

export function registerRoad(wing: WingContext<Play3DGame>) {
  let world:ReturnType<typeof createRaceWorld>;
  let tools:ReturnType<typeof createItemWorld>;
  let score:ReturnType<typeof startCourseMusic>;
  let record:((input:Drive&{look?:number})=>void)|undefined;
  const idle={throttle:0,brake:0,steer:0};
  let finishAge=0, pendingUse=false;
  let contacts:ReturnType<typeof createVehicleContactProvider>;
  let controls:ReturnType<typeof createControls>;
  let hud:ReturnType<typeof createHud>;
  let motor:ReturnType<Play3DGame['sfx']['loop']>;
  let skid:ReturnType<Play3DGame['sfx']['loop']>|undefined;
  let silkWind:ReturnType<Play3DGame['sfx']['loop']>|undefined;
  let remainder=0, cleared=false, fastFinish=false, braking=false;
  let skipButton:WingUiButton|undefined,aside:Sprite;
  let displayedRemaining=-1,learnedCount=0,pinned=false;
  function updateFinishStatus(w:WingContext<Play3DGame>) {
    const remaining=session.race.cars.filter(c=>c.finishMs===null).length;
    if(skipButton && remaining!==displayedRemaining) {
      displayedRemaining=remaining;
      skipButton.text=w.text('resolvingFinish',{n:remaining});
      skipButton.disable(skipButton.text);
    }
  }
  function requestResults(w:WingContext<Play3DGame>) {
    if(!skipButton || cleared || fastFinish)return;
    fastFinish=true;
    updateFinishStatus(w);
  }
  function offerResults(w:WingContext<Play3DGame>) {
    if(skipButton || session.race.cars[0].finishMs===null)return;
    // Wide enough for "Resolving · 7 still racing", which replaces the words once pressed.
    skipButton=w.ui.button(w.text('pressToSkip'),{x:760,y:376,role:'secondary',width:300,size:20,layer:forButtons(aside)},()=>requestResults(w));
  }
  function openResults(game:Play3DGame,w:WingContext<Play3DGame>) {
    settleRace(w);cleanup();w.pause.items([]);game.timeScale=1;void w.scenes.goto('end');
  }
  function cleanup() {
    if (cleared) return;
    cleared=true;record=undefined;
    // A restart that comes while the race is still being set up has taken some of these off the stage already; each
    // is taken down on its own.
    for(const end of [()=>score?.dispose(),()=>skipButton?.remove(),()=>hud?.dispose(),()=>controls?.dispose(),
      ()=>tools?.dispose(),()=>world?.dispose(),()=>motor?.stop(0.08),()=>silkWind?.stop(.08),()=>skid?.stop(.08)]){
      try{end();}catch{/* already removed */}
    }
    skipButton=undefined;displayedRemaining=-1;silkWind=undefined;skid=undefined;
  }
  wing.scenes.register('road',{
    label:wing.text('race.title'),icon:'🏁',
    async setup(game,w) {
      finishAge=0;pendingUse=false;remainder=0;cleared=false;fastFinish=false;braking=false;
      // The race ends with its screen. Wing sets the whole game up again on every change of screen and on a restart
      // (a change of language, a jump between screens in the editor): it ends the screen's scope first, and its
      // restart then takes away what the game made through `game` and the nodes the race added to the scene itself,
      // disposing none of them. The race disposes its meshes, water, trails, music, loops and listeners here.
      w.scenes.scope.use({dispose:cleanup});
      const r=session.race;
      world=createRaceWorld(game,w,session.course,r.cars);
      if(r.cars[0].finishMs!==null)world.finish(0);
      tools=createItemWorld(game,w,session.course,session.data);
      ensureItems(r,session.course,session.data);
      contacts=createVehicleContactProvider(session.course,session.data);
      controls=createControls(game,w);learnedCount=0;pinned=false;
      hud=createHud(game,w);
      aside=corner(game,w,{x:'right'});
      game.app.renderer.postProcess.bloomIntensity=w.tune('lakeBloom',session.tuning.lakeBloom);
      const landing=predictLakeLanding(r.cars[0],session.course,session.data,r.items?.seats[0]?.pendingSpin,contacts.tyreRay);
      hud.draw(r,controls,0,true,landing);
      world.render(r.cars,0,0,0,landing);
      tools.render(r,world.hiddenRivals);
      score=startCourseMusic(game,w,session.course.track);
      motor=game.sfx.loop('silk-motor',{volume:0.12,pitch:0.60,fadeIn:0.25});
      if(r.cars[0].finishMs!==null)offerResults(w);
      function menu() {
        w.pause.items([
          {text:w.text('saveExit'),leave:true,tap:()=>{
            if(saveRace(w)){game.sfx.play('silk-save');w.pause.close();cleanup();void w.scenes.goto('title');}
          }},
          {text:w.text('autoThrottle',{mode:w.text(controls.automatic?'on':'off')}),tap:()=>{
            controls.toggle();menu();w.pause.close();
          }}
        ]);
      }
      menu();
      // The race steps once the HUD's pictures are in, so none is left loading when Wing sets a scene up again.
      await hud.ready;
      if(!cleared&&!w.autoplay&&w.replay){
        const replay=raceReplay(r,session.course,session.data,()=>createVehicleContactProvider(session.course,session.data));
        const draw=({race,contacts}:ReturnType<typeof replay.restore>,dt:number,look:number)=>{
          const landing=predictLakeLanding(race.cars[0],session.course,session.data,race.items?.seats[0]?.pendingSpin,contacts.tyreRay);
          world.render(race.cars,dt,dt,look,landing,race);
          tools.render(race,world.hiddenRivals);hud.draw(race,controls,dt,world.showingFinish,landing);
        };
        record=w.replay.bind({...replay,draw,finish(){
          if(cleared)return;
          controls.reset();draw({race:r,contacts},0,0);
        }});
      }
    },
    update(dt,game,w) {
      if(cleared) return;
      if(!pinned){pinned=true;hud.dressPause(pinPause(game));}
      if(w.pause.paused) {controls.reset();return;}
      const race=session.race, car=race.cars[0];
      const step=session.data.raceRules[0].fixedStepS;
      if(fastFinish) {
        // Run the live field to its last crossing or the official time limit, yielding every frame.
        const deadline=performance.now()+8;
        while(race.phase!=='finished') {
          record?.(idle);
          stepRace(race,session.course,session.data,idle,step,contacts);
          if(performance.now()>=deadline)break;
        }
        if(race.phase==='finished')openResults(game,w);
        else updateFinishStatus(w);
        return;
      }
      const oldCount=Math.ceil(race.countdownS/0.5), oldLap=car.completedLaps;
      const startStation=car.stationM,expectedGate=car.nextGate;
      const gates=car.gatesPassed, walls=car.wallHits, bumps=car.bodyHits;
      const rescues=car.rescues, previousFinish=car.finishMs;
      let impactSide=0,impactSpeed=0,bankPaid=false;
      const manual=controls.input(dt);pendingUse ||= manual.item;
      const autoStart=controls.touch&&controls.automatic&&!controls.learned.steer&&!manual.brake;
      const before=car.feature, oldTier=before.driftTier, oldRelease=before.driftReleased,oldStrip=before.lastStrip;
      const oldLand=before.landingCount, wasAir=before.gliding, oldBroken=race.brokenObstacles.length;
      const oldSpread=before.wingOpen;
      const seat=race.items?.seats[0], oldPick=seat?.pickups??0, oldBlocks=seat?.blocks??0,oldHits=seat?.hits??0;
      const oldCasts=race.cars.map((_,i)=>race.items?.seats[i]?.lastUseSerial??0);
      const previousHits=race.cars.map((_,i)=>race.items?.seats[i]?.hits??0);

      if(manual.brake>0.3 && !braking && car.speedMps>2 && !w.autoplay) game.sfx.play('silk-brake');
      braking=manual.brake>0.3;
      remainder+=w.autoplay?selfPlayStepTime(dt,game.timeScale):Math.min(dt,1);
      if(race.phase==='finished'){
        while(remainder+1e-9>=step){
          record?.(idle);
          coastAfterRace(race,session.course,session.data,step);remainder-=step;
        }
      }
      while(remainder+1e-9>=step && race.phase!=='finished') {
        const threshold=session.data.raceRules[0].driftSteer;
        const input:Drive=w.autoplay?selfDrive():{...manual,item:pendingUse,
          steer:manualSteer(car,session.course,manual.steer,manual.drift,threshold,autoStart)};
        if(!w.autoplay&&manual.drift&&thumbTrim(manual.steer,input.steer,car.feature.driftSide,threshold)){
          input.trim=true;
        }
        const previousSpeed=car.speedMps,previousYaw=car.yaw,previousReleases=car.feature.driftReleased;
        const airborneBeforeStep=car.feature.gliding,finishedBeforeStep=car.finishMs!==null;
        const landingsBefore=car.feature.landingCount,wallBefore=car.wallHits,bodyBefore=car.bodyHits;
        const sideBefore=car.sideSpeed;
        const approaching=w.autoplay && game.timeScale===8 && finalLapApproach();
        const noTarget=race.items?.seats[0]?.noTargetSerial??0;
        const warnings=race.items?.seats[0]?.warningSerial??0;
        const cast=race.items?.seats[0]?.lastUseSerial??0;
        const resultBefore=new Set(race.items?.seats[0]?.results?.map(r=>r.serial));
        record?.(input);
        stepRace(race,session.course,session.data,input,step,contacts);pendingUse=false;
        if(car.wallHits>wallBefore || (car.bodyHits>bodyBefore && car.wallHits===walls)){
          // Use the contact step. The rebound may already have cleared the rail by draw time.
          const impulse=sideBefore-car.sideSpeed;
          impactSide=car.wallHits>wallBefore?car.wallSide:Math.abs(impulse)>.55?Math.sign(impulse):0;
          impactSpeed=previousSpeed;
        }
        if(car.feature.landingCount>landingsBefore&&car.feature.tailwindLanding)bankPaid=true;
        const warned=race.items?.seats[0];
        if((warned?.noTargetSerial??0)>noTarget){
          w.ui.toast(w.text('seekerKept'));game.sfx.play('silk-kiteWait');
        }
        if(warned?.lastUseSerial && warned.lastUseSerial!==cast)hud.learnedCast(warned.lastUseId);
        for(const result of warned?.results??[]){
          if(resultBefore.has(result.serial))continue;
          const name=session.data.items.find(r=>r.id===result.id)?.[w.language]??w.text('tool');
          game.sfx.play(result.result==='hit'?'silk-confirmHit':'silk-confirmBlock');
          w.ui.toast(w.text(result.result==='hit'?'castHit':'castBlocked',{name}));
        }
        if((warned?.warningSerial??0)>warnings){
          for(const marker of warned.warnings)if(marker.first)game.sfx.play('silk-warning',{pan:marker.side*.72});
        }
        if(car.speedMps>1 && input.throttle>.1 && car.speedMps>previousSpeed)controls.learned.throttle=true;
        if(car.speedMps>1 && Math.abs(manual.steer)>.18 && car.yaw!==previousYaw)controls.learned.steer=true;
        if(input.brake>.1 && previousSpeed>1 && previousSpeed>car.speedMps)controls.learned.brake=true;
        if(car.feature.driftReleased>previousReleases)controls.learned.drift=true;
        remainder-=step;
        // 批量快进恰好停在开翼、三级放火或冲线的物理步，让下一帧从动作起点展示。
        if(w.autoplay && game.timeScale===8 && !session.run?.rounds.length &&
          (enteringFirstFork() || showingFirstCharge() || showingWindBox() || showingFirstBank() || approachingLakeLip() || (!approaching && finalLapApproach()) || (!airborneBeforeStep && car.feature.gliding && car.feature.lake) ||
           (!session.run?.rounds.length && car.feature.driftReleased>previousReleases && car.feature.lastTier===3) ||
           (!finishedBeforeStep && car.finishMs!==null))){
          remainder=0;break;
        }
      }
      if(car.completedLaps>oldLap && car.completedLaps===race.lapGoal-1)hud.lastLap();
      if(car.finishMs!==null&&previousFinish===null)world.finish(0);
      const landing=predictLakeLanding(car,session.course,session.data,race.items?.seats[0]?.pendingSpin,contacts.tyreRay);
      const finalLap=car.completedLaps===race.lapGoal-1;
      const toLip=featuresFor(session.course).ramp-(car.stationM%session.course.lengthM);
      const overLake = (toLip>=0 && toLip<car.speedMps*120/session.course.track.tempo)
        || (car.feature.gliding && car.feature.lake);
      score.mix(finalLap, finalLap && overLake, race.countdownS>0 || race.elapsedS<.24);
      if(car.wallHits>walls||car.bodyHits>bumps)hud.impact(impactSide,car.wallHits>walls);
      world.render(race.cars,dt,dt/Math.max(.1,game.timeScale),manual.look,landing);
      tools.render(race,world.hiddenRivals);hud.draw(race,controls,dt/Math.max(.1,game.timeScale),world.showingFinish,landing);
      const post=race.items?.seats[0];
      if((post?.pickups??0)>oldPick)game.sfx.play('silk-box');
      race.items?.seats.forEach((s,i)=>{
        const caster=race.cars[i];
        if(s.hits>previousHits[i])world.hit(i);
        if(s.lastUseSerial===oldCasts[i])return;
        world.cast(i);
        const distance=Math.hypot(caster.x-car.x,caster.z-car.z);
        if(i===0||distance<34){
          const side=(caster.x-car.x)*Math.cos(car.yaw)-(caster.z-car.z)*Math.sin(car.yaw);
          game.sfx.play('silk-'+session.data.items.find(row=>row.id===s.lastUseId)?.art,{volume:i===0?1:.55*(1-distance/34),pan:Math.max(-.8,Math.min(.8,side/8))});
        }
        if(i===0)controls.learned.item=true;
      });
      const countLearned=Object.values(controls.learned).filter(Boolean).length;
      if(countLearned!==learnedCount){recordLessons(w,controls.learned);learnedCount=countLearned;}
      if((post?.blocks??0)>oldBlocks){game.sfx.play('silk-block');w.ui.toast(w.text(session.data.items.find(row=>row.id===post.lastBlockId)?.effect==='decoy'?'decoyWorked':'blocked'));}
      if((post?.hits??0)>oldHits){game.sfx.play('silk-item-hit');game.shake(game.reducedMotion ? .02 : .16,.18);w.emitEvent('hit','wind-item');}
      if(car.feature.chargeS>0 && !car.feature.gliding && car.finishMs===null){
        skid??=game.sfx.loop('silk-drift',{volume:.18,fadeIn:.08});
      }else if(skid){skid.stop(.09);skid=undefined;}
      if(car.feature.driftTier>oldTier)game.sfx.play(car.feature.driftTier===3?'silk-chargeThree':car.feature.driftTier===2?'silk-chargeTwo':'silk-charge');
      if(bankPaid)game.sfx.play('silk-strip',{pitch:1.18});
      else if(car.feature.lastStrip!==oldStrip)game.sfx.play('silk-strip');
      if(car.feature.driftReleased>oldRelease){
        game.sfx.play('silk-boost');w.emitEvent('milestone','drift',{tier:car.feature.lastTier});
        if(!w.save.get('drift-learned',false)){
          w.save.set('drift-learned',true);w.commercial.track('tutorial_step',{step:'release_drift',tier:car.feature.lastTier,level:session.data.tracks.findIndex(row=>row.id===race.trackId)+1,seconds:race.elapsedS});
        }
      }
      if(!wasAir&&car.feature.gliding){
        game.sfx.play('silk-glide',{pitch:car.feature.bankWind?1.22:1});
        w.emitEvent('milestone',car.feature.lake?'lake-glide':'bank-glide');
      }
      if(raceShowcase(race,game.reducedMotion).flight && oldSpread<1 && car.feature.wingOpen===1){
        w.emitEvent('milestone','lake-kite-open',{airS:car.feature.airS,metres:car.feature.glideDistanceM});
      }
      if(car.feature.gliding){
        silkWind??=game.sfx.loop('silk-airflow',{volume:.22,fadeIn:.18});
        silkWind.pitch=.7+.5*car.speedMps/car.top;
      }else if(silkWind){silkWind.stop(.12);silkWind=undefined;}
      if(car.feature.landingCount>oldLand){
        game.sfx.play('silk-land');if(car.feature.lastLakeLap===car.completedLaps)game.sfx.play('silk-spray');
        w.emitEvent('milestone','kite-landed',{metres:car.feature.glideDistanceM});
      }
      if(race.brokenObstacles.length>oldBroken)game.sfx.play('silk-splinter');
      motor.pitch=0.58+Math.max(0,car.speedMps)/car.top*1.32;
      if(oldCount!==Math.ceil(race.countdownS/0.5)) game.sfx.play(race.countdownS>0?'silk-count':'silk-go');
      if(car.wallHits>walls || car.bodyHits>bumps) {
        const wall=car.wallHits>walls,force=Math.min(1,impactSpeed/20);
        world.hit(0);
        game.sfx.play(wall?'silk-wall':'silk-body',{pan:impactSide*.72,pitch:1.12-.25*force});
        if(!game.reducedMotion){
          const rim=impactSide*1.12;
          game.burst(-car.x-rim*Math.cos(car.yaw),car.y+.58,car.z-rim*Math.sin(car.yaw),
            {color:wall?0xffae46:0xffedbc,count:wall?12:6,life:.24,speed:2.1+force*1.8,size:.105});
          game.shake(w.tune('impactShake',session.tuning.impactShake)*(.25+.75*force)*(wall?1:.6),.15);
          if(wall)game.hitStop(.025+.02*force);
        }
        w.emitEvent('hit',car.wallHits>walls?'wall':'kart');
      }
      if(car.rescues>rescues) {game.sfx.play('silk-retrieve');w.ui.toast(w.text('resetRace'));}
      const length=session.course.lengthM;
      const expected=(Math.floor((startStation+.0001)/length)+session.course.track.gates[expectedGate])*length;
      if(gates===car.gatesPassed && car.finishMs===null && startStation<expected && car.stationM>=expected){
        game.sfx.play('silk-missedGate');w.emitEvent('miss','gate',{gate:expectedGate});
      }
      if(car.gatesPassed>gates){
        game.sfx.play(car.completedLaps>oldLap?'silk-lap':'silk-gate');
        w.emitEvent('milestone','gate',{gate:car.nextGate,lap:car.completedLaps});
      }
      if(car.completedLaps>oldLap) {
        if(race.phase!=='finished') saveRace(w);

      }
      if(car.finishMs!==null && previousFinish===null) {
        game.sfx.play('silk-finish');

        offerResults(w);
      }
      if(car.finishMs!==null)finishAge+=dt/Math.max(.1,game.timeScale);
      if(w.autoplay && skipButton && finishAge>=automaticFinishDelay()){
        requestResults(w);
        return;
      }
      const stripeClear=race.phase==='finished' && race.cars.every(c=>c.finishMs===null || c.stationM>=race.lapGoal*session.course.lengthM+4);
      if(stripeClear && (car.finishMs===null || finishAge>session.data.raceRules[0].finishShotS)) {
        openResults(game,w);
      }
    }
  });
}
