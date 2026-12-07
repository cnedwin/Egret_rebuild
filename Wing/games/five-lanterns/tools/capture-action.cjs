// Run from the game root with Wing serving the project. WING_STAGE_URL,
// PLAYWRIGHT_CORE and WING_BROWSER_EXE may override the local defaults.
const {chromium}=require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const fs=require('node:fs/promises');
const path=require('node:path');
const assert=require('node:assert/strict');
const url=process.env.WING_STAGE_URL || 'http://127.0.0.1:63560/stage.html?project=studio-e73a33d4-9bd';
const out=path.resolve('.wing/studio/playtest/review-action');

// Locate a naturally reached save immediately before a player attack that
// strips a shield and crits. The sampler never edits a fighter or a board.
async function criticalSave() {
  const {state}=await import('../src/state.ts');
  const {chooseAction,chooseReward}=await import('../src/policy.ts');
  const r=await import('../src/rules.ts');
  r.startRun(3);
  r.swap(45,37); r.castCard(state.player.hand.indexOf('spark'));
  while(state.outcome==='playing') {
    if(r.currentScene()==='reward') {r.claimReward(chooseReward());continue;}
    const a=chooseAction(state.active);
    if(a.type==='swap') r.swap(a.a,a.b);
    else if(a.type==='end') r.endTurn();
    else {
      if(state.active==='player' && r.previewCard(a.index).critical)
        return {save:r.snapshot(), action:a};
      r.castCard(a.index,a.targets);
    }
  }
  throw Error('No naturally reached critical attack in this journey');
}

function recordBuses() {
  const AC=window.AudioContext, connect=AudioNode.prototype.connect;
  const ctx=new AC(), output=ctx.createMediaStreamDestination(), meter=ctx.createAnalyser();
  const sfxMeter=ctx.createAnalyser(), links=new Map();
  meter.fftSize=sfxMeter.fftSize=1024;
  const mix=ctx.createGain(),fx=ctx.createGain();
  connect.call(mix,output);connect.call(mix,meter);connect.call(fx,mix);connect.call(fx,sfxMeter);
  // Tap the actual Web Audio hardware output without changing its gain.
  AudioNode.prototype.connect=function(target,...args) {
    const result=connect.call(this,target,...args);
    if(target===this.context.destination && this.context!==ctx) {
      let tap=links.get(this.context);
      if(!tap) {
        tap=this.context.createMediaStreamDestination();
        const source=ctx.createMediaStreamSource(tap.stream);
        connect.call(source,fx);
        links.set(this.context,tap);
      }
      connect.call(this,tap,args[0]??0);
    }
    return result;
  };
  // The score uses an HTML media element. Send its existing, volume-controlled
  // output both to the speakers and to the recorder.
  document.addEventListener('playing',event=>{
    const el=event.target;
    if(!(el instanceof HTMLAudioElement) || el.reviewConnected) return;
    el.reviewConnected=true;
    const source=ctx.createMediaElementSource(el);
    connect.call(source,mix); connect.call(source,ctx.destination);
  },true);
  const OriginalAudio=window.Audio;
  window.Audio=new Proxy(OriginalAudio,{construct(target,args){
    const el=Reflect.construct(target,args);
    el.addEventListener('playing',()=>{
      if(el.reviewConnected) return;
      el.reviewConnected=true;
      const source=ctx.createMediaElementSource(el);
      connect.call(source,/theme-/.test(el.currentSrc)?mix:fx);connect.call(source,ctx.destination);
    });
    return el;
  }});
  let started=0,timer,recorder,blobs=[];
  const cues=[],levels=[];
  const ms=()=>Math.round(performance.now()-started);
  const rms=analyser=>{
    const data=new Float32Array(analyser.fftSize);
    analyser.getFloatTimeDomainData(data);
    return +Math.sqrt(data.reduce((s,x)=>s+x*x,0)/data.length).toFixed(5);
  };
  window.reviewCue=(name,played,pitch,volume)=>{
    if(started) cues.push({ms:ms(),name,played,pitch,volume});
  };
  window.reviewStart=async()=>{
    await ctx.resume();
    const canvas=window.__wingController.runtime.rawGame.canvas;
    const video=canvas.captureStream(30);
    const stream=new MediaStream([...video.getVideoTracks(),...output.stream.getAudioTracks()]);
    recorder=new MediaRecorder(stream,{mimeType:'video/webm;codecs=vp8,opus',videoBitsPerSecond:3300000,audioBitsPerSecond:128000});
    recorder.ondataavailable=e=>{if(e.data.size) blobs.push(e.data);};
    started=performance.now(); recorder.start(160);
    timer=setInterval(()=>levels.push({ms:ms(),mix:rms(meter),sfx:rms(sfxMeter)}),40);
  };
  window.reviewStop=()=>new Promise(resolve=>{
    clearInterval(timer);
    recorder.onstop=async()=>{
      const blob=new Blob(blobs,{type:'video/webm'});
      const reader=new FileReader();
      reader.onload=()=>resolve({video:reader.result.split(',')[1],cues,levels,tracks:recorder.stream.getTracks().map(t=>t.kind)});
      reader.readAsDataURL(blob);
    };
    recorder.stop();
  });
}

async function ready(page,scene) {
  await page.waitForFunction(scene=>window.__wingController?.runtime.latestState?.scene===scene,scene);
  await page.evaluate(async()=>{
    const source=name=>performance.getEntriesByType('resource').find(r=>r.name.includes('/'+name+'.ts?')).name;
    const battle=await import(source('scenes/battle'));
    const {state,report}=await import(source('state'));
    const w=window.__wingController;
    window.actionReview={battle,state,report,ctrl:w,game:w.runtime.wrappedGame,wing:w.wing};
  });
  await page.waitForFunction(()=>!actionReview.battle.isArenaBusy());
}

async function record(browser,id,fixture) {
  const page=await browser.newPage({viewport:{width:450,height:800}});
  const errors=[];
  page.on('pageerror',error=>errors.push(String(error)));
  await page.addInitScript(recordBuses);
  // Mark requested and admitted events in the inspector only. The game
  // executes the same arbitration, recipes and real audio backend.
  await page.route('**/src/sound.ts*',async route=>{
    const res=await route.fetch();
    const body=(await res.text()).replace('if(now<protectedUntil && (rank<priority || name===lastCue)) return;',
      'if(now<protectedUntil && (rank<priority || name===lastCue)) {window.reviewCue(name,false,pitch,0);return;}')
      .replace('game.sfx.play(name, {pitch,volume});','window.reviewCue(name,true,pitch,volume);game.sfx.play(name, {pitch,volume});');
    assert.ok(body.includes('reviewCue(name,false'));
    await route.fulfill({response:res,body});
  });
  try {
    await page.goto(url);
    await ready(page,'title');
    if(fixture) {
      await page.evaluate(save=>{
        actionReview.wing.progress.save('auto',save);
      },fixture.save);
      await page.reload(); await ready(page,'title');
    }
    await page.keyboard.down('Enter'); await page.waitForTimeout(80); await page.keyboard.up('Enter');
    await ready(page,'battle');
    // Let the entrance line clear the portrait before filming the gesture.
    await page.waitForTimeout(2550);
    const readState=()=>page.evaluate(()=>({
      ...actionReview.report(), foeBlock:actionReview.state.foe.block,
      speed:actionReview.ctrl.runtime.rawGame.timeScale,
      scene:actionReview.ctrl.runtime.latestState.scene
    }));
    const before=await readState();
    assert.equal(before.speed,1);
    await page.evaluate(()=>reviewStart());
    await page.waitForTimeout(170);
    if(!fixture) {
      await page.evaluate(()=>{
        const a=actionReview;
        if(!a.battle.performAction(a.game,a.wing,{type:'swap',a:45,b:37})) throw Error('Opening swap was rejected');
      });
      await page.waitForFunction(()=>!actionReview.battle.isArenaBusy());
      await page.waitForTimeout(210);
    }
    const paid=await page.evaluate(index=>{
      const a=actionReview;
      const action={type:'play',index:index??a.state.player.hand.indexOf('spark')};
      return a.battle.performAction(a.game,a.wing,action);
    },fixture?.action.index);
    assert.equal(paid,true);
    await page.waitForFunction(()=>!actionReview.battle.isArenaBusy());
    await page.waitForTimeout(430);
    const after=await readState();
    assert.equal(after.speed,1);
    const {video,...audio}=await page.evaluate(()=>reviewStop());
    assert.ok(audio.levels.some(s=>s.sfx>.001),'Recorded action audio is silent');
    assert.deepEqual(errors,[]);
    await fs.writeFile(path.join(out,id+'.webm'),Buffer.from(video,'base64'));
    const admission=audio.cues.filter(e=>e.played);
    const get=(name,n=0)=>admission.filter(e=>e.name===name)[n].ms;
    const frames=fixture
      ? [['举剑',get('cast')+85],['破甲',get('break')+85],['暴击',get('break')+260],['受击后退',get('hit')+120],['恢复站姿',get('hit')+540]]
      : [['换珠',get('swap')+65],['第一波消除',get('match')+72],['连消掉牌',get('drop')+100],['付费举灯',get('cast')+80],['敌方后退',get('hit')+115],['恢复站姿',get('hit')+540]];
    const {sheet,playback}=await page.evaluate(async({video,frames})=>{
      const media=document.createElement('video');
      media.muted=true;
      media.src=URL.createObjectURL(await (await fetch('data:video/webm;base64,'+video)).blob());
      await new Promise(resolve=>media.onloadedmetadata=resolve);
      const sheet=document.createElement('canvas'), cols=3;
      sheet.width=cols*225;sheet.height=Math.ceil(frames.length/cols)*429;
      const draw=sheet.getContext('2d');
      draw.fillStyle='#15191c';draw.fillRect(0,0,sheet.width,sheet.height);
      for(let i=0;i<frames.length;i++){
        const [label,t]=frames[i];
        const seek=new Promise(resolve=>media.onseeked=resolve);
        media.currentTime=t/1000; await seek;
        const x=i%cols*225,y=Math.floor(i/cols)*429;
        draw.drawImage(media,x,y,225,400);draw.fillStyle='#f1dfc0';draw.font='bold 13px Microsoft YaHei';
        draw.fillText(label+' · '+(t/1000).toFixed(2)+'s',x+8,y+419);
      }
      const data=sheet.toDataURL('image/png').split(',')[1];
      // Play the actual encoded Opus track through a fresh decoder and meter.
      const ctx=new AudioContext(),meter=ctx.createAnalyser();
      const wire=ctx.createMediaElementSource(media);
      wire.connect(meter);meter.connect(ctx.destination);
      await ctx.resume();media.currentTime=0;media.muted=false;
      const measurements=[],wave=new Float32Array(meter.fftSize);
      const sample=setInterval(()=>{
        meter.getFloatTimeDomainData(wave);
        measurements.push(Math.sqrt(wave.reduce((sum,x)=>sum+x*x,0)/wave.length));
      },40);
      const ended=new Promise(resolve=>media.onended=resolve);
      await media.play();await ended;
      clearInterval(sample);await ctx.close();
      return {sheet:data,playback:{samples:measurements.length,
        rmsPeak:Math.max(...measurements),seconds:media.currentTime}};
    },{video,frames});
    await fs.writeFile(path.join(out,id+'.png'),Buffer.from(sheet,'base64'));
    assert.ok(playback.rmsPeak>.001,'Encoded replay has no audible samples');
    const log={id,seed:3,speed:before.speed,scene:before.scene,before,after,frames,playback,...audio};
    await fs.writeFile(path.join(out,id+'.json'),JSON.stringify(log,null,2));
    console.log(id,JSON.stringify({frames,admission,sfxPeak:Math.max(...audio.levels.map(s=>s.sfx))}));
  } finally {await page.close();}
}

(async()=>{
  await fs.mkdir(out,{recursive:true});
  const browser=await chromium.launch({executablePath:process.env.WING_BROWSER_EXE,headless:true,
    args:['--autoplay-policy=no-user-gesture-required','--no-sandbox']});
  try {
    await record(browser,'opening',null);
    await record(browser,'armor-critical',await criticalSave());
    const p=await browser.newPage({viewport:{width:450,height:800}});
    await p.goto(url+'&autoplay=1');
    const start=Date.now();await p.waitForFunction(()=>window.__wingController?.runtime.latestState?.scene==='end',null,{timeout:90000});
    const book=await p.evaluate(()=>window.__wingController.runtime.latestState);
    await fs.writeFile(path.join(out,'autoplay.json'),JSON.stringify({seconds:(Date.now()-start)/1000,...book},null,2));
    console.log('autoplay',book.gatesCleared,book.outcome,(Date.now()-start)/1000);
  } finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
