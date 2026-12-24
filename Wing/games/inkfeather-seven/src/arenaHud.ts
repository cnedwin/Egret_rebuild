import { mobilePresentation, phoneMedia } from './stage.ts';
import { passive } from './artStats.ts';
import { displayFont, onStage } from './interface.ts';
import { artUrl, localName } from './data.ts';
import { projectToViewport3D, type Play3DGame } from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import type { Content } from './content.ts';
import type { Run } from './state.ts';
import { xpNeeded } from './growth.ts';
import type { BossActor } from './bossPresentation.ts';
const deep = 0x0b141b, paper = 0xf2f7f7, pale = 0xbacac9, cyan = 0x65dcd1;
type Game = Play3DGame;
type Wing = WingContext<Game>;
type Sprite = ReturnType<Game['sprite']>;
/** A stroke of diluted ink behind the readings. The words carry an outline of their own, so the wash can be thin and
 * leave the island in sight. */
function background(g: Game, width: number, height: number) {
  // A loaded brush leaves a dense reading surface and separates into dry hairs at the right.
  return g.sprite(p => {
    p.smoothing = .5;
    const edge = width-6;
    p.beginFill(deep,.68).moveTo(1,2).lineTo(width*.68,0).lineTo(edge,2)
      .lineTo(width-2,height*.27).lineTo(edge-3,height*.47).lineTo(width,height*.63)
      .lineTo(edge-2,height-2).lineTo(width*.39,height).lineTo(0,height-1).endFill();
    const stride = mobilePresentation() ? 3 : 1;
    for(let i=0;i<8;i+=stride) {
      const y=height*(i+.7)/9;
      p.beginFill(deep,.46-i*.03).moveTo(edge-3,y-1.8).lineTo(width+3+(i*7%11),y-.9)
        .lineTo(edge-4,y+2.1).endFill();
    }
    p.beginFill(cyan,.85).moveTo(0,4).lineTo(2,2).lineTo(2,height*.72).lineTo(0,height-3).endFill();
  }, g.ui);
}
function label(g: Game, w: Wing, layer: Sprite, words: string, x: number, y: number, size: number, color: number, bold = false, align: 'left' | 'center' | 'right' = 'left') {
  return g.text(words, { layer, x, y, size: Math.max(21,size), color, bold, align, baseline: 'middle', retainLastText: true,
    fontFamily: bold ? displayFont(w.language) : undefined, stroke: 3, strokeColor: deep });
}
// A reading shows its last picture until the new words are drawn, and its width is that of the picture. So this is asked
// as the game goes on, not once when the words change.
function fit(words: ReturnType<typeof label>, room: number) {
  words.scaleX = 1;
  words.scaleX = Math.min(1, room/Math.max(1,words.width));
}
function clockText(w: Wing, seconds: number) {
  return w.text('timeValue', { m: Math.floor(seconds / 60), s: String(Math.floor(seconds % 60)).padStart(2, '0') });
}
async function attachArt(g: Game, w: Wing, layer: Sprite, url: string, x: number, y: number, size: number) {
  const signal = w.scenes.scope.signal;
  // An awaited decode can finish after a language switch or scene change. Check before attachment.
  const lease = await g.browser.loadTexture(url);
  try {
    if (!signal.aborted && !layer.isDisposed) {
      const bitmap = await g.image(url, { x, y, width: size, height: size, layer });
      if (signal.aborted || layer.isDisposed) {
        if (!bitmap.isDisposed)
          g.remove(bitmap);
      }
      else
        bitmap.touchEnabled = false;
    }
  }
  finally {
    lease.release();
  }
}
function waveClock(g:Game,w:Wing,c:Content,r:Run) {
  const clockWidth = 296;
  const clock = background(g, clockWidth, 65);
  const clockHeading = label(g,w,clock, '', 12, 16, 18, pale, true);
  const pressure = label(g,w,clock, '', clockWidth - 12, 16, 18, pale, false, 'right');
  const timer = label(g,w,clock, '', 12, 44, 28, paper, true);
  const kills = label(g,w,clock, '', clockWidth - 12, 43, 19, cyan, true, 'right');
  const clockInk = g.sprite(undefined, clock);
  let clockSecond=-1, lastTide=-1, lastPressure=-1;
  function updateClock(sec: number) {
    if (sec !== clockSecond || lastPressure !== r.pressurePerMinute) {
      clockSecond = sec;
      lastPressure = r.pressurePerMinute;
      const final = r.bossSpawnTicks[c.boss.id] !== undefined;
      timer.text = clockText(w, Math.min(c.boss.second, sec));
      const wave=c.waves[r.nextTide];
      pressure.text = final ? '' : w.text('tidePressure',{n:Math.round(r.pressurePerMinute)});
      clockHeading.text = final ? w.text('arenaFinal', { t: clockText(w, sec-c.boss.second) }) :
        w.text('tideHeading',{n:r.nextTide+1,max:c.waves.length,name:w.language==='en'?wave.en:wave.zh});
      const coming = c.bosses.find(b=>b.second>sec && b.second-sec<=5);
      if (coming) clockHeading.text = localName(w,c.species[coming.id])+'  ·  '+clockText(w,coming.second-sec);
      if (r.nextTide !== lastTide) {
        if (lastTide>=0 && !(g.reducedMotion||w.settings.values.calm)) {
          clockHeading.alpha=.46;
          g.tween(clockHeading).to({alpha:1},.36,'quadOut');
        }
        lastTide=r.nextTide;
      }
      const gr = clockInk.graphics;
      gr.clear();
      const cell=(clockWidth-14)/c.waves.length;
      for (let i = 0; i < c.waves.length; i++) {
        const start=c.waves[i].second, end=c.waves[i+1]?.second??c.boss.second;
        const t = Math.max(0, Math.min(1,(sec-start)/(end-start))), x = 7+i*cell;
        gr.beginFill(i===r.nextTide ? 0x657779 : 0x354547).drawRect(x, 61, cell-4, 3).endFill();
        if (t > 0)
          gr.beginFill(cyan).drawRect(x, 61, (cell-4) * t, 3).endFill();
      }
    }
    fit(clockHeading, clockWidth-36-pressure.width);
  }
  return {clock,clockWidth,kills,updateClock};
}

function comboDisplay(g:Game,w:Wing,c:Content,r:Run) {
  const comboPanel = background(g,146,34);
  const comboLabel = label(g,w,comboPanel,'',12,17,20,cyan,true);
  const comboLife = g.sprite(p=>p.beginFill(cyan).drawRect(0,30,138,2).endFill(),comboPanel);
  comboLife.x=4;
  comboPanel.visible=false;
  let lastCombo=-1, lastComboTier=0;
  function updateCombo() {
    comboPanel.visible = r.tick >= 4*c.rules.ticksPerSecond && !r.offers.length && r.combo > 1 && r.tick <= r.comboUntil;
    if (comboPanel.visible) {
      if (lastCombo !== r.combo) {
        comboLabel.text = w.text('arenaCombo',{n:r.combo});
        comboLabel.color = r.comboTier>=2 ? paper : cyan;
        if (r.comboTier > lastComboTier && !(g.reducedMotion || w.settings.values.calm)) {
          comboPanel.scaleX=1.09;
          g.tween(comboPanel).to({scaleX:1},.18,'quadOut');
        }
      }
      fit(comboLabel, 122);
      comboLife.scaleX = Math.min(1,Math.max(.001,(r.comboUntil-r.tick)/(c.rules.comboSeconds*c.rules.ticksPerSecond)));
    }
    lastCombo = comboPanel.visible ? r.combo : -1;
    lastComboTier = comboPanel.visible ? r.comboTier : 0;
  }
  return {comboPanel,updateCombo};
}

function threatDisplay(g:Game,w:Wing,c:Content,r:Run) {
  const bossPanel = background(g, 310, 69);
  const threatName = label(g,w,bossPanel, '', 12, 17, 21, paper, true);
  const bossHp = label(g,w,bossPanel, '', 298, 18, 18, pale, false, 'right');
  const bossTrack = g.sprite(p => p.beginFill(0x465259).drawRect(0, 0, 286, 5).endFill(), bossPanel);
  bossTrack.x = 12;
  bossTrack.y = 33;
  const bossBar = g.sprite(p => p.beginFill(paper).drawRect(0, 0, 286, 5).endFill(), bossTrack);
  const halfMark = g.sprite(p=>p.beginFill(0x4b555a).drawRect(-1,-2,2,9).endFill(),bossTrack);
  const tactic = label(g,w,bossPanel,'',12,53,18,pale);
  const bearing = g.sprite(p => {
    p.smoothing = .5;
    p.beginFill(0x152026,.88).drawCircle(0,0,13).endFill();
    p.beginFill(paper).moveTo(0,-10).lineTo(6,5).lineTo(0,2).lineTo(-6,5).lineTo(0,-10).endFill();
  },g.ui);
  bearing.touchEnabled = false;
  bearing.visible = false;
  bossPanel.visible = false;
  let focusId=-1, lastBoss=-1, announcedBoss='', announceUntil=0;
  function updateThreat(activeBoss?: BossActor) {
    const boss = activeBoss ?? r.enemies.find(e=>c.species[e.kind].behavior==='elite');
    bossPanel.visible = Boolean(boss);
    bearing.visible = false;
    if (activeBoss && !r.offers.length) {
      // The shoreline camera always looks north. Pin off-screen opponents to the
      // playable rectangle so a player can deliberately return for the counter.
      const s=g.safe, dx=activeBoss.x-r.x, dz=activeBoss.z-r.z;
      const projected=projectToViewport3D(g.camera.node,[activeBoss.x,1.3,activeBoss.z],g.screen.width,g.screen.height);
      if (!projected.onScreen && dx*dx+dz*dz>1) {
        const skew=dz*.66;
        const sx=(s.width/2-39)/Math.max(.001,Math.abs(dx));
        const sy=(s.height/2-(skew<0 ? 166 : 99))/Math.max(.001,Math.abs(skew));
        bearing.x=s.x+s.width/2+dx*Math.min(sx,sy);
        bearing.y=s.y+s.height/2+skew*Math.min(sx,sy);
        bearing.rotation=Math.atan2(dx,-skew)*180/Math.PI;
        bearing.visible=true;
      }
    }
    if (boss && (focusId !== boss.id || lastBoss !== boss.hp)) {
      if(focusId!==boss.id) {
        focusId=boss.id;
        const species=c.species[boss.kind];
        const order=activeBoss ? c.bosses.findIndex(b=>b.id===activeBoss.kind) : -1;
        threatName.text=(order>=0 ? (order < 12 ? String.fromCodePoint(0x2160 + order) : String(order + 1))+'  ' : '')+localName(w,species);
        if(!(g.reducedMotion||w.settings.values.calm)) {
          bossPanel.alpha=.40;
          g.tween(bossPanel).to({alpha:1},.24,'quadOut');
        }
      }
      lastBoss = boss.hp;
      bossHp.text = boss.hp + ' / ' + boss.maxHp;
      bossBar.scaleX = Math.max(.0001, boss.hp / boss.maxHp);
    }
    if(boss) {
      fit(threatName, 276-bossHp.width);
      const opening = !!activeBoss && r.tick < boss.recoverUntil && !boss.windup;
      const row = activeBoss && c.bossByKind[activeBoss.kind];
      const phaseKey=boss.id+'/'+(boss.bossPhase??1);
      if(row && announcedBoss!==phaseKey) {
        announcedBoss=phaseKey; announceUntil=performance.now()+1500;
      }
      const line = row && performance.now()<announceUntil ? localName(w,boss.bossPhase===2?row.change:row.arrival) : opening ? w.text('arenaTell') : row ?
        localName(w, boss.windup && boss.bossMove ? c.bossMoves[boss.bossMove] : boss.bossPhase === 2 ? row.change : row.arrival) :
        w.text('readEnvoy');
      if (line !== tactic.text) {
        tactic.text = line;
      }
      fit(tactic, 286);
      tactic.color = opening ? cyan : pale;
      halfMark.visible = !!activeBoss;
      if (row) halfMark.x = 286*row.phaseAt;
    }
  }
  return {bossPanel,updateThreat,tacticText: () => bossPanel.visible ? tactic.text : ''};
}

export function arenaHud(g: Game, w: Wing, c: Content, r: Run) {
  const nameplate = background(g, 250, 78);
  const portraitLayer = g.sprite(p => p.beginFill(0xdfe8e5).drawRect(0, 0, 62, 62).endFill(), nameplate);
  portraitLayer.x = 8;
  portraitLayer.y = 8;
  const character = c.characters[r.characterId];
  const portrait = artUrl(w,character.portrait);
  void attachArt(g, w, portraitLayer, portrait, 31, 31, 62).catch(() => { });
  label(g,w,nameplate, localName(w,character), 81, 21, 25, paper, true);
  const health = label(g,w,nameplate, '', 81, 47, 19, pale);
  const healthTrack = g.sprite(p => p.beginFill(0x3c4a50).drawRect(0, 0, 153, 6).endFill(), nameplate);
  healthTrack.x = 81;
  healthTrack.y = 64;
  // The bright stroke is exact. Only the vermilion trace remembers the last hit.
  const lostHp = g.sprite(p => p.beginFill(0xe78258).drawRect(0, 0, 153, 6).endFill(), healthTrack);
  const healthBar = g.sprite(p => p.beginFill(cyan).drawRect(0, 0, 153, 6).endFill(), healthTrack);
  g.sprite(p => {
    for (const x of [38, 76, 114]) p.beginFill(deep, .7).drawRect(x, 0, 1, 6).endFill();
  }, healthTrack);
  let shownIcon='',weaponLayer:Sprite|undefined;
  const {clock,clockWidth,kills,updateClock} = waveClock(g,w,c,r);
  const {comboPanel,updateCombo} = comboDisplay(g,w,c,r);
  const {bossPanel,tacticText,updateThreat} = threatDisplay(g,w,c,r);
  const chargePanel = background(g, 196, 38);
  const chargeLabel = label(g,w,chargePanel, '', 11, 19, 18, paper, true);
  const pips = g.sprite(undefined, chargePanel);
  pips.graphics.smoothing = .5;
  const growth = background(g,305,70);
  const level = label(g,w,growth,'',10,16,19,paper,true);
  level.size = 20;
  const exp = label(g,w,growth,'',125,16,18,pale);
  exp.size = 18;
  const sockets = c.wingNodes.map(node => {
    const slot = g.sprite(undefined,growth);
    slot.x = node.hudX;
    slot.y = node.hudY;
    slot.touchEnabled = false;
    slot.graphics.smoothing = .5;
    return { slot, icon: '', picture: undefined as Sprite | undefined };
  });
  void attachArt(g,w,growth,artUrl(w,'hud-feather'),188,49,20).catch(() => {});
  const rings = g.sprite(undefined,growth);
  let lastGrowth = '';
  const objective = background(g, w.language === 'en' ? 340 : 250, 37);
  const task = label(g,w,objective, w.text('quillIntro',{xp:c.rules.xpBase}), 13, 18, 18, paper);
  task.scaleX = Math.min(1,(w.language === 'en' ? 317 : 225)/task.width);
  const hintWidth = w.language === 'en' ? 835 : 560;
  const hintBacking = background(g,hintWidth,48);
  hintBacking.touchEnabled = false;
  let previousSafe = [NaN,NaN,NaN,NaN];
  const phone = matchMedia(phoneMedia);
  const touchLayout = () => navigator.maxTouchPoints > 0 || phone.matches;
  let touch = touchLayout();
  const hint = g.hints([{ action: w.text('arenaMove'), key: w.text(touch ? 'arenaTouch' : 'arenaKeys'), pad: w.text('arenaPad'), touch: w.text('arenaTouch') }]);
  let hintOpen = true, hintPhase = 'move', lastHp = -1, lastKills = -1, lastCharge = -1;
  let shownHp = r.hp, shownKills = r.defeated, lastMaxHp = -1;

  const stick = g.touchStick({ x: g.safe.x + 94, y: g.safe.y + g.safe.height - 111, radius: 55, always: true });
  const stickArt = w.asset('hud-stick') ?? new URL('../assets/hud-stick.png', import.meta.url).href;
  void attachArt(g, w, stick, stickArt, 0, 0, 94).catch(() => { });
  // Wing assigns a separate pointer owner to each touch control, even if the
  // left thumb never releases the stick. Modal menus release both held keys.
  function wingKey(id: 'wingDash'|'wingGlide', x: number, y: number, radius: number, icon: string, key: string) {
    const button = g.touchButton(w.text(id), {x, y, key, radius, color: cyan, always: true});
    const caption = button.getChildAt(0);
    caption.y = 19;
    if ('size' in caption) (caption as ReturnType<Game['text']>).size = 21;
    const disc = g.sprite(p => {
      p.smoothing = .5;
      p.beginFill(id === 'wingDash' ? 0x007174 : deep,.96).drawCircle(0,0,radius - 2).endFill();
      p.lineStyle(id === 'wingDash' ? 4 : 1.5,id === 'wingDash' ? cyan : pale,.94).drawCircle(0,0,radius - 4);
    }, button);
    disc.touchEnabled = false;
    button.setChildIndex(disc, 0);
    void attachArt(g,w,button,icon,0,-10,radius * .85).catch(() => {});
    return button;
  }
  const right = g.safe.x + g.safe.width, bottom = g.safe.y + g.safe.height;
  const dashDisc = wingKey('wingDash',right - 87,bottom - 104,53,
    w.asset('hud-dash') ?? new URL('../assets/hud-dash.png',import.meta.url).href,'shift');
  const glideDisc = wingKey('wingGlide',right - 204,bottom - 105,52,
    w.asset('hud-glide') ?? new URL('../assets/hud-glide.png',import.meta.url).href,'space');
  const movementControls = [stick,dashDisc,glideDisc];
  function showMovementControls() {
    if (!pauseButton) dressPauseButton();
    if (hintOpen && (r.offers.length || r.outcome !== 'playing') && hintPhase !== 'covered') {
      hintPhase = 'covered';
      hint.set([]);
      hintBacking.visible = false;
    }
    for (const control of movementControls) {
      control.visible = touch && !r.offers.length && r.outcome === 'playing';
      if (!control.visible) control.alpha = 0;
      else if (control === stick) control.alpha = 1;
    }
  }
  function applyInputMode() {
    showMovementControls();
    hintPhase = '';
  }
  function changeMode(next: boolean) {
    if (touch === next) return;
    touch = next;
    applyInputMode();
  }
  const inputScope = new AbortController();
  w.scenes.scope.use({dispose:()=>inputScope.abort()});
  const inputOptions = {capture:true, signal:inputScope.signal};
  window.addEventListener('pointerdown', e => changeMode(touchLayout() || e.pointerType === 'touch' || e.pointerType === 'pen'), inputOptions);
  window.addEventListener('keydown', () => changeMode(touchLayout()), inputOptions);
  phone.addEventListener('change', () => changeMode(touchLayout()), inputOptions);
  let pauseButton: ReturnType<Game['button']> | undefined;
  applyInputMode();
  function dressPauseButton() {
    // Keep the native pause action, focus and semantics, using the game's ink glyph on its face.
    for (let i = 0; i < g.ui.numChildren; i++) {
      const button = g.ui.getChildAt(i) as ReturnType<Game['button']>;
      if (button.label?.text !== 'II') continue;
      // One dab of the brush, as light as the panels. A finger still has 76 units to find.
      button.graphics.smoothing = .5;
      button.graphics.clear().beginFill(deep,.68).moveTo(-25,-22).lineTo(5,-26).lineTo(24,-23).lineTo(27,-4)
        .lineTo(23,21).lineTo(2,25).lineTo(-23,22).lineTo(-27,2).endFill()
        .beginFill(cyan,.85).moveTo(-24,24).lineTo(9,27).lineTo(24,24).lineTo(4,29).endFill();
      button.hitArea = {x:-38,y:-38,width:76,height:76};
      const signal = w.scenes.scope.signal;
      void attachArt(g,w,button,artUrl(w,'hud-pause'),0,0,26).then(() => {
        if (!signal.aborted && !button.isDisposed) button.label.visible = false;
      }).catch(() => {});
      pauseButton = button;
      previousSafe[0] = NaN;
      break;
    }
  }
  function layout() {
    if (!pauseButton) dressPauseButton();
    const s = g.safe, left = s.x + 14, top = s.y + 13, middle = s.x + s.width / 2;
    if (s.x === previousSafe[0] && s.y === previousSafe[1] && s.width === previousSafe[2] && s.height === previousSafe[3]) return;
    previousSafe = [s.x,s.y,s.width,s.height];
    const scale = 1;
    for (const panel of [nameplate,chargePanel,growth,objective,clock,bossPanel]) panel.scaleX = panel.scaleY = scale;
    nameplate.x = left;
    nameplate.y = top;
    clock.x = middle - scale * clockWidth / 2;
    clock.y = top;
    bossPanel.x = middle - scale * 155;
    bossPanel.y = top + scale * 72;
    objective.x = left;
    chargePanel.x = left;
    chargePanel.y = top + scale * 80;
    growth.x = left;
    growth.y = top + scale * 120;
    comboPanel.x = left;
    comboPanel.y = top + scale * 195;
    objective.y = comboPanel.y;
    // Keep hit regions aligned with both thumbs after a safe-area change.
    stick.x = s.x + 94;
    stick.y = s.y + s.height - 111;
    dashDisc.x = s.x + s.width - 87;
    dashDisc.y = s.y + s.height - 104;
    glideDisc.x = s.x + s.width - 204;
    glideDisc.y = s.y + s.height - 105;
    hintBacking.x = middle - hintWidth / 2;
    hintBacking.y = s.y + s.height - 50;
    if (pauseButton) {
      pauseButton.x = s.x + s.width - 49;
      pauseButton.y = s.y + 43;
    }
  }
  w.scenes.scope.use({ dispose() { if (hintOpen)
      hint.dispose(); } });
  // A window can change its shape while a hand of cards is open, too: the pause button above them moves at once.
  onStage(g,w,layout);
  function updateGrowth() {
    const forged=Object.keys(r.evolutions);
    const stamp = [r.level,r.xp,Object.entries(r.weapons).join(','),forged.join(',')].join('/');
    if (stamp !== lastGrowth) {
      lastGrowth = stamp;
      const evolved=c.evolutions[r.evolutions[character.weapon]];
      const icon=(evolved??c.weapons[character.weapon]).icon;
      if(shownIcon!==icon){
        if(weaponLayer) g.remove(weaponLayer);
        weaponLayer=g.sprite(undefined,nameplate);
        const url=artUrl(w,icon);
        void attachArt(g,w,weaponLayer,url,218,23,33).catch(()=>{});
        shownIcon=icon;
      }
      level.text = w.text('levelShort',{n:r.level});
      const need = xpNeeded(r,c);
      exp.text = w.text('featherXp',{xp:r.xp+' / '+need});
      // Each slot gets a permanent ring and changes its picture only on equip/evolution.
      const equipped = Object.keys(r.weapons);
      for (const [i,socket] of sockets.entries()) {
        const id = equipped[i];
        const row = id && (c.evolutions[r.evolutions[id]] ?? c.weapons[id]);
        const icon = row ? row.icon : '';
        if (socket.icon === icon && socket.slot.numChildren) continue;
        const rim = socket.slot.graphics.clear();
        rim.beginFill(icon ? 0x063e40 : deep).drawCircle(0,0,15).endFill();
        rim.lineStyle(icon ? 3 : 1.3,icon ? cyan : 0x617475).drawCircle(0,0,14);
        if (socket.picture) g.remove(socket.picture);
        socket.icon = icon;
        socket.picture = g.sprite(undefined,socket.slot);
        socket.picture.alpha = icon ? 1 : .45;
        void attachArt(g,w,socket.picture,artUrl(w,icon || 'hud-node'),0,0,icon ? 21 : 17).catch(() => {});
      }
      const gr = rings.graphics.clear();
      gr.beginFill(0x435758).drawRect(202,46,91,6).endFill();
      gr.beginFill(cyan).drawRect(202,46,91*Math.min(1,r.xp/need),6).endFill();
    }
  }
  let paintedCharges = -1, paintedProgress = -1;
  let lastRipostes = r.ripostes, counterUntil = 0, counterShown = false;
  function updateMobility() {
    const hz = c.rules.ticksPerSecond;
    if (lastRipostes !== r.ripostes) {
      lastRipostes = r.ripostes;
      counterUntil = r.tick + hz;
    }
    const counter = r.tick < counterUntil;
    if (lastCharge !== r.dashCharges || counterShown !== counter) {
      if (lastCharge >= 0 && lastCharge < r.dashCharges) g.sfx.play('recharge',
        {volume:.5,pitch:r.dashCharges === c.mobility.chargeCount ? 1.3 : 1});
      lastCharge = r.dashCharges;
      counterShown = counter;
      chargeLabel.color = counter ? cyan : paper;
      chargeLabel.text = counter ? localName(w,{zh:'回翎斩',en:'Riposte'}) :
        w.text('wingCharges',{n:r.dashCharges,max:c.mobility.chargeCount});
    }
    fit(chargeLabel, 105);
    // Empty feather wells refill in order. The leading edge is tied to the
    // battle clock, so serial recharge, save/continue and pause all agree.
    const recharge = c.mobility.rechargeSeconds + passive(r,c,'recharge');
    const progress = r.dashRechargeAt ? 1 - (r.dashRechargeAt - r.tick)/(hz*recharge) : 0;
    if (r.dashCharges !== paintedCharges || progress !== paintedProgress) {
      paintedCharges = r.dashCharges;
      paintedProgress = progress;
      const paint = pips.graphics;
      paint.clear();
      for (let i=0;i<c.mobility.chargeCount;i++) {
        const x = 122+i*32, f = i < r.dashCharges ? 1 : i === r.dashCharges ? Math.max(0,Math.min(1,progress)) : 0;
        paint.beginFill(0x536268).moveTo(x,26).lineTo(x+7,15).lineTo(x+29,10).lineTo(x+18,22).lineTo(x,26).endFill();
        if (f>0) paint.beginFill(i < r.dashCharges ? cyan : pale)
          .moveTo(x,26).lineTo(x+7*f,26-11*f).lineTo(x+29*f,26-16*f).lineTo(x+18*f,26-4*f).lineTo(x,26).endFill();
      }
    }
    if (dashDisc.visible) dashDisc.alpha = r.dashCharges && r.tick >= r.dashUntil ? 1 : .52;
    if (glideDisc.visible) glideDisc.alpha = r.glideActive || (r.tick >= Math.max(r.glideReadyAt,r.dashUntil) && !r.glideNeedsRelease) ? 1 : .52;
  }
  let nextCounterTick = 0;
  function updateVitals(dt: number) {
    const eased = 1 - Math.exp(-dt * 16);
    const calm = g.reducedMotion || w.settings.values.calm;
    shownHp = calm || r.hp >= shownHp ? r.hp : r.hp + (shownHp - r.hp) * Math.exp(-dt * 4.5);
    shownKills += (r.defeated - shownKills) * eased;
    const fraction = Math.max(0, Math.min(1, r.hp / r.maxHp));
    lostHp.visible = shownHp - r.hp > .25;
    lostHp.scaleX = Math.max(.0001, Math.min(1, shownHp / r.maxHp));
    healthBar.visible = fraction > 0;
    healthBar.scaleX = Math.max(.0001, fraction);
    // Keep the bar continuous. Coalesce intermediate text rasterizations on
    // the small HUD where a burst can change a counter on every simulation tick.
    if (touch && r.tick < nextCounterTick && r.outcome === 'playing') return;
    nextCounterTick = r.tick + c.rules.ticksPerSecond / 10;
    const hp = Math.round(r.hp), count = Math.round(shownKills);
    if (lastHp !== hp || lastMaxHp !== r.maxHp) {
      lastHp = hp;
      lastMaxHp = r.maxHp;
      health.color = fraction <= .25 ? 0xffad86 : pale;
      health.text = w.text('arenaHp', { hp, max: r.maxHp });
    }
    if (count !== lastKills) {
      lastKills = count;
      kills.text = w.text('arenaKills', { n: count });
    }
  }
  const openingTell = c.opening.find(row => row.rush)?.tellSeconds ?? 0;
  function updateTutorial(sec: number) {
    objective.visible = sec < 4;
    const cue = openingTell > 0 && !r.dashCount && r.tick < (openingTell + c.mobility.dashSeconds) * c.rules.ticksPerSecond;
    const phase = cue ? 'counter' : sec < 2 && r.travelMeters < 1 ? 'move' :
      (r.dashCount === 0 && sec < 6) ? 'dash' : 'glide';
    if (hintOpen && r.outcome === 'playing' && !r.offers.length && phase !== hintPhase) {
      hintBacking.visible = true;
      hintPhase = phase;
      const dash = cue || phase === 'dash';
      if (phase === 'move') hint.set([{action:w.text('arenaMove'),key:w.text(touch?'arenaTouch':'arenaKeys'),pad:w.text(touch?'arenaTouch':'arenaPad'),touch:w.text('arenaTouch')}]);
      else hint.set([{action:cue ? localName(w,{zh:'扑线变青时横闪，触发回翎斩',en:'Dash sideways on teal to counter'}) :
        w.text(dash ? 'dashHint':'glideHint'), key:w.text(touch ? (dash ? 'wingDash':'wingGlide') : (dash ? 'dashKey':'glideKey')),
        pad:touch?w.text(dash?'wingDash':'wingGlide'):w.text('padKey',{key:dash?'RB':'A'}),touch:w.text(dash ? 'wingDash':'wingGlide')}]);
    }
    if (hintOpen && (sec >= c.rules.tutorial.hintSeconds || (r.glideMeters > c.rules.tutorial.glideMeters && r.dashCount > 0 && sec > c.rules.tutorial.minimumSeconds))) {
      hint.dispose();
      hintBacking.visible = false;
      hintOpen = false;
    }
  }
  function update(dt: number, activeBoss?: BossActor) {
    const sec = Math.floor(r.tick / c.rules.ticksPerSecond);
    layout();
    showMovementControls();
    updateCombo();
    updateGrowth();
    updateMobility();
    updateVitals(dt);
    updateClock(sec);
    updateThreat(activeBoss);
    updateTutorial(sec);
  }
  return { update, showMovementControls, tacticText };
}
