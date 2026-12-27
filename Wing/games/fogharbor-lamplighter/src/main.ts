import { wingPlay, type WingContext } from '@egret/wing/runtime';
import { projectCatalog } from './catalog.ts';
import { W, H } from './stage.ts';
import { report, state } from './state.ts';
import { data, loadData } from './data.ts';
import { goto, loadSession, pendingDraftSave, saveGame } from './session.ts';
import { bindStick, configureInput, resetStick } from './input.ts';
import { prepareAudio, sfx } from './audio.ts';
import { bindMusic } from './music.ts';
import { harborTheme, warmHarbor } from './scenes/paper.ts';
import { fitShellViews } from './scenes/shellViews.ts';
import { registerScreens } from './scenes/screens.ts';
import { registerField } from './scenes/field.ts';
import { loadLampShaders } from './scenes/lampShaders.ts';

let sizePauseButton=false;
let pauseControl:import('@egret/2d').PlayButton | undefined;
let coveredPhase=false;
let loaded = false;
let cachedCatalog: Awaited<ReturnType<typeof projectCatalog>> | null = null;
let currentWing: WingContext;
let sceneLanguage: 'zh' | 'en';
/** The pause button stays in the corner of what the phone leaves free. */
function keepPauseInCorner({safe}: import('@egret/2d').PlayGame): void {
  if (!pauseControl || pauseControl.isDisposed) return;
  pauseControl.x = safe.x + safe.width - 48;
  pauseControl.y = safe.y + 43;
}
function suspend(): void {
  resetStick();
  if (currentWing && ['field', 'draft'].includes(currentWing.scenes.current ?? '')) saveGame(currentWing);
}

await wingPlay({
  // A window of another shape shows more of the harbor instead of dark bars. Every view keeps to `game.safe`.
  width: W, height: H, fit: 'expand', orientation: 'landscape', wholeWindow: true,
  background: 0x061723, uiScale: {min:1}, pauseButton: {x:912,y:43},
  async setup(game, wing) {
    sizePauseButton=true;pauseControl=undefined;coveredPhase=false;
    currentWing = wing;
    sceneLanguage = wing.language;
    if (!cachedCatalog) cachedCatalog = await projectCatalog();
    loadData(wing, cachedCatalog);
    if (!loaded) {
      const catalog = cachedCatalog;
      const refresh = () => {
        loadData(wing, catalog);
        configureInput(data.input.stickRadius, data.input.stickDeadZone);
      };
      for (const key of Object.keys(catalog.tuning)) wing.onTune(key, refresh);
      for (const id of Object.keys(catalog.tables)) wing.onTable(id, refresh);
      const emblem=wing.asset('icon');
      if(emblem && typeof document!=='undefined'){
        const icon=document.createElement('link');
        icon.rel='icon';icon.href=emblem;document.head.appendChild(icon);
        game.browser.scope.use({dispose:()=>icon.remove()});
      }
      loadSession(wing);
      // A drag starts on the title and keeps steering in the field until the same finger lifts.
      bindStick(game,()=>!wing.pause.paused && (wing.scenes.current==='title' ||
        wing.scenes.current==='field' && state.run?.phase==='field'));
      loaded = true;
      if (typeof document !== 'undefined') {
        const hide=()=>{ if (document.hidden) suspend(); };
        document.addEventListener('visibilitychange', hide);
        game.scope.use({dispose:()=>document.removeEventListener('visibilitychange', hide)});
      }
      if (typeof window !== 'undefined') {
        window.addEventListener('pagehide', suspend);
        game.scope.use({dispose:()=>window.removeEventListener('pagehide', suspend)});
      }
    }
    configureInput(data.input.stickRadius,data.input.stickDeadZone);
    wing.ui.theme(harborTheme);
    fitShellViews(game,wing.scenes.scope);
    prepareAudio(game);
    bindMusic(wing);
    if (wing.scenes.current !== 'departure-error') warmHarbor(game,wing);
    // The shell stops simulation updates while its pause panel owns input.
    let paused=wing.pause.paused;
    const shellSound=setInterval(()=>{
      if(paused===wing.pause.paused)return;
      paused=wing.pause.paused;
      sfx(game,paused?'pause':'resume');
      if(paused && wing.scenes.current==='field')saveGame(wing);
    },100);
    wing.scenes.scope.use({dispose:()=>clearInterval(shellSound)});
    const pauseItems=()=>wing.pause.items([{ text: wing.text('save'), tap: () => {
      const ok = saveGame(wing);
      sfx(game, ok ? 'save' : 'deny');
      game.toast(wing.text(ok ? 'saved' : 'saveFailed'));
    }}]);
    pauseItems();
    wing.scenes.scope.use({dispose:wing.settings.onChange((_values,change)=>{
      if(change.languageChanged)pauseItems();
    })});
    registerScreens(wing);
    registerField(wing);
    await wing.scenes.start('title', game);
    // They are compiled while the title stands, and the first voyage finds them ready.
    void loadLampShaders(game);
  },
  update(seconds, game, wing) {
    if(sizePauseButton){
      // The shell installs the pause control after scene setup.
      for(let i=game.ui.numChildren-1;i>=0;i--){
        const node=game.ui.getChildAt(i) as import('@egret/2d').PlayButton;
        if(node.x===912 && node.y===43 && node.label){
          pauseControl=node;
          node.scaleX=node.scaleY=76/48;
          keepPauseInCorner(game);
          wing.scenes.scope.use({dispose:game.browser.onScreenChange(()=>keepPauseInCorner(game))});
          node.graphics.clear().lineStyle(1.2,0xf9bd61,.9).beginRadialGradientFill(0,-6,30,[{offset:0,color:0x17465a,alpha:.96},
            {offset:1,color:0x071c29,alpha:.94}]).drawCircle(0,0,20).endFill().lineStyle().beginFill(0xffdb8b)
            .drawRoundRect(-6,-7,4,14,1).drawRoundRect(2,-7,4,14,1).endFill();
          node.label.visible=false;
          node.hitArea={x:-24,y:-24,width:48,height:48};
          break;
        }
      }
      sizePauseButton=false;
    }
    if (wing.scenes.current && sceneLanguage !== wing.language) {
      // Returning from settings via the pause menu keeps the live run, including a pending draft.
      sceneLanguage = wing.language;
      void goto(game, wing, wing.scenes.current);
      return;
    }
    wing.scenes.step(seconds, game);
    const phase = state.run && pendingDraftSave(state.run) ? 'draft' : state.run?.phase;
    const scene = wing.scenes.current === 'field' && (phase === 'draft' || phase === 'rescue') ? phase : wing.scenes.current;
    const covered=scene==='draft' || scene==='rescue';
    if(covered && !coveredPhase && pauseControl?.parent===game.ui){
      game.ui.setChildIndex(pauseControl,game.ui.numChildren-1);
    }
    coveredPhase=covered;
    const cut=scene==='field' && !!state.run?.evolutionScene;
    wing.state({ ...report(), scene:cut?'evolution':scene });
  }
});
