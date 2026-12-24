import { frontispiece, brushAction } from '../frontispiece.ts';
import { horizontalBrand } from '../brand.ts';
import { roster } from '../roster.ts';
import { crystalCase } from '../crystalCase.ts';
import { artGallery, prepareGallery } from '../artGallery.ts';
import { galleryIllustrations } from '../illustration.ts';
import { groundWashUrl, localName, type Game, type Wing } from '../data.ts';
import { session, expedition, start, resume } from '../session.ts';
import { action, backdrop, confirmNewRun, coverArt, edgeLayer, glow, ink, jade, menuKeys, muted, night, onStage, paper, placeArt, words } from '../interface.ts';
import { music } from '../sound.ts';
import { menuPilot } from '../autoplay.ts';
import { examplePainting } from '../examplePainting.ts';
import { paintingReport } from '../paintingReport.ts';

type Frame = (dt: number) => void;
const utilityY = 482;
let finishedSheet = false;
let lastReadPainting: string | undefined;
export const reportVisible = () => finishedSheet;
let caseBack = 'title', caseFocus: string | undefined, scrollBack = 'end';
const go = (w: Wing, to: string) => { void w.scenes.goto(to); };
/** The shell's own front buttons, dressed as plain words on the shore. Undefined until the shell has put them there. */
function utilities(g: Game) {
  const buttons: ReturnType<Game['button']>[] = [];
  for (let i = 0; i < g.ui.numChildren; i++) {
    const child = g.ui.getChildAt(i);
    if (child.y === utilityY && 'label' in child) buttons.push(child as ReturnType<Game['button']>);
  }
  if (!buttons.length) return;
  buttons.sort((a,b) => a.x - b.x);
  // The main call to action already resumes unfinished journeys. Keep the two shell utility actions.
  if (buttons.length === 3) buttons.shift()!.visible = false;
  for (const b of buttons) {
    b.graphics.clear().beginFill(night, .002).drawRect(-76, -38, 152, 76).endFill();
    b.label.color = paper;
    b.label.size = 21;
    b.hitArea = { x: -76, y: -38, width: 152, height: 76 };
  }
  return buttons;
}

export function registerScreens(w: Wing) {
  let frame: Frame = () => {};
  const tick = (dt: number) => frame(dt);
  const controls = (name: string, human: () => void, actions: Record<string, () => void>): Frame =>
    w.autoplay ? menuPilot(name, actions) : human;
  const enterCase = (from: string, id?:string) => { caseBack = from; caseFocus = id; go(w,'case'); };
  const openScroll = (from: string) => {scrollBack=from;go(w,'scroll');};
  w.scenes.register('title', { label: w.text('title'), pause: false, front: { y: utilityY, resume },
    async setup(g) {
      frame = () => {};
      g.timeScale = 1;
      g.look('fog');
      music(g,'shore');
      const cn = w.language === 'zh';
      // Four groups hold to the edges of the safe part: the inscription, the shore at the foot, its left end and its
      // right end. The picture and the shore run on to the edges of the window.
      const lead = edgeLayer(g,w,-1,0), foot = edgeLayer(g,w,0,1);
      const wind = frontispiece(g, w, lead, foot);
      const crown = edgeLayer(g,w,-1,-1), left = edgeLayer(g,w,-1,1), right = edgeLayer(g,w,1,1);
      for (const layer of [lead,foot,crown,left,right]) g.ui.addChild(layer);
      // The bar of a phone lifts the buttons under the inscription, so the inscription makes room for them.
      onStage(g, w, () => { lead.y = foot.y * .6; });
      void horizontalBrand(g, w, cn ? 135 : 165, 52, cn ? 218 : 272, false, 80, crown);
      const voyage=expedition(session.run?.outcome==='playing' ? session.run : null);
      words(g,localName(w,voyage.map),52,449,23,paper,{bold:true,layer:left});
      words(g,w.text('runSpecs',{name:localName(w,voyage.normal)}),52,486,21,muted,{layer:left});
      let leaving = false, confirming = false;
      const continuing = session.run?.outcome === 'playing';
      const begin = () => {
        if (leaving || confirming) return;
        leaving = true;
        if (continuing) resume(g,w); else start(w);
      };
      const frontAction = (key: string, x: number, width: number, use: () => void, primary = false) => {
        const control = action(g, w, key, x, primary ? 480 : 382, width, use, primary ? 'primary' : 'secondary', primary ? right : left);
        brushAction(control, width, w.language, primary);
        return control;
      };
      const main = frontAction(continuing ? 'continue' : 'start', 795, 251, begin, true);
      const chart = frontAction('chart', 112, 147, () => go(w, 'chart'));
      const box = frontAction('case', 271, 139, () => enterCase('title'));
      const items = [main,chart,box];
      // Only a deliberate tap may request immersive mode. The stage stays
      // playable in its original bounds if the host or orientation API refuses.
      if (navigator.maxTouchPoints && document.fullscreenEnabled && window.top === window) {
        const wide = g.button(cn ? '横屏全屏' : 'Full screen',
          { x:858, y:46, width:148, height:50, color:night, textColor:glow, size:22, layer:edgeLayer(g,w,1,-1) }, () => {
            if (document.fullscreenElement) {
              void document.exitFullscreen().catch(() => {});
              return;
            }
            void document.documentElement.requestFullscreen().then(async () => {
              const device = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };
              await device?.lock?.('landscape');
            }).catch(() => {});
          });
        // A slip of ink that leaves the wing behind it in sight. A finger still has a full button to find.
        wide.graphics.clear().beginFill(night,.80).moveTo(-72,-22).lineTo(70,-25).lineTo(74,-9).lineTo(70,6)
          .lineTo(74,23).lineTo(-74,25).lineTo(-70,4).endFill();
        wide.hitArea = { x:-88, y:-42, width:176, height:84 };
        const sync = () => {
          wide.label.text = document.fullscreenElement
            ? (cn ? '退出全屏' : 'Exit full') : (cn ? '横屏全屏' : 'Full screen');
        };
        sync();
        document.addEventListener('fullscreenchange', sync);
        w.scenes.scope.use({ dispose:() => document.removeEventListener('fullscreenchange', sync) });
      }
      if (continuing) items.push(frontAction('newRun', 422, 130, async () => {
        if (confirming || leaving) return;
        confirming = true;
        try {
          if (await confirmNewRun(g,w)) {
            leaving = true;
            start(w);
          }
        } finally { confirming = false; }
      }));
      if (session.profile.lastPainting) {
        items.push(frontAction('islandScroll', continuing ? 573 : 422, 146, () => openScroll('title')));
      }
      // Settings and credits belong to the shell. Keep them in the same visible focus cycle.
      const focus = g.sprite(p => {
        p.beginFill(0xaafff2).moveTo(-9, 0).lineTo(0, -5).lineTo(9, 0).lineTo(0, 5).endFill();
      }, g.ui);
      focus.visible = focus.touchEnabled = false;
      const keys = menuKeys(g, [...items, {use:()=>w.settings.open()}, {use:()=>w.credits()}], undefined, i => {
        const item = items[i]?.sprite, home = i === 0 ? right : left;
        focus.x = item ? item.x + home.x : 385 + (i - items.length) * 170;
        focus.y = (item ? (i === 0 ? 528 : 413) : 511) + foot.y;
        focus.visible = true;
      });
      const player = controls('title', keys, { chart: chart.use });
      const prefetch = new AbortController();
      w.scenes.scope.use({dispose:() => prefetch.abort()});
      let time = 0, shell: ReturnType<typeof utilities>, warming = false;
      const dressShell = () => {
        shell ??= utilities(g);
        shell?.forEach((b,i) => { b.x = 385 + i * 170; b.y = utilityY + foot.y; });
      };
      onStage(g,w,dressShell);
      frame = dt => {
        if (!shell) dressShell();
        if (leaving || confirming) return;
        time += dt;
        if (!warming && time >= .25) {
          warming = true;
          void galleryIllustrations(g,w).prepare([voyage.map.chart, ...Object.values(session.content.characters).map(hero => hero.portrait)]);
          void fetch(groundWashUrl(w), {signal:prefetch.signal, priority:'low'})
            .then(response => response.arrayBuffer()).catch(() => {});
        }
        wind(time);
        player(dt);
      };
    }, update: tick });

  w.scenes.register('chart', { label:w.text('chart'), pause:false, async setup(g) {
    frame = () => {};
    music(g,'shore');
    coverArt(g,w,'report-paper');
    void horizontalBrand(g,w,133,27,184,false);
    const scope=w.scenes.scope, pictures=prepareGallery(g,w);
    const chart=roster(g,w,()=>go(w,'title'),()=>{void pictures.then(()=>{
      if(!scope.signal.aborted && w.scenes.current==='chart') go(w,'arts');
    });},id=>enterCase('chart',id));
    frame=controls('chart',chart.update,{arts:chart.arts,temple:chart.temple,enter:chart.enter});
  }, update: tick });

  w.scenes.register('arts', { label:w.text('artsPreview'), pause:false, async setup(g) {
    frame = () => {};
    music(g,'shore');
    coverArt(g,w,'report-paper');
    void horizontalBrand(g,w,133,27,184,false);
    const back=()=>go(w,'chart');
    const browse=artGallery(g,w,back);
    frame=controls('arts',browse,{back});
  }, update:tick });

  w.scenes.register('case', { label:w.text('case'), pause:false, async setup(g) {
    frame = () => {};
    music(g,'shore');
    backdrop(g,w,(p,s)=>p.beginFill(night).drawRect(s.x,s.y,s.width,s.height).endFill());
    coverArt(g,w,'case-lining');
    void horizontalBrand(g,w,133,27,184,true);
    const back=()=>go(w,caseBack);
    const shop=crystalCase(g,w,back,caseFocus);
    frame=w.autoplay ? menuPilot('case',{buy:shop.buyFirstAvailable,back}) : shop.update;
  }, update: tick });

  async function completedPainting() {
    const scope = w.scenes.scope;
    const previous = session.profile.lastPainting;
    const painting = previous ?? await examplePainting(session.content);
    if (scope.signal.aborted) return;
    return { painting, example: !previous };
  }

  function presentSheet(report:ReturnType<typeof paintingReport>, player:Frame) {
    const scope=w.scenes.scope;
    finishedSheet=false;
    scope.use({dispose() { finishedSheet=false; }});
    void report.ready.then(() => {
      if (!scope.signal.aborted) finishedSheet=true;
    });
    frame = dt => {
      report.update(dt);
      if (!w.autoplay || finishedSheet) player(dt);
    };
  }

  w.scenes.register('end', {
    label:w.text('report'), pause:false,
    async setup(g) {
      frame=()=>{};
      g.timeScale=1;
      const result = await completedPainting();
      if (!result) return;
      const {painting,example} = result;
      music(g,painting.outcome==='won'?'won':'lost');
      const report = paintingReport(g,w,session.content,painting,false,example,painting.id===lastReadPainting);
      backdrop(g,w,(p,s)=>p.beginFill(night,.96).drawRect(s.x,444,s.width,s.y+s.height-444).endFill());
      const home = action(g,w,'home',91,498,142,()=>go(w,'title'));
      const box = action(g,w,'case',245,498,148,()=>enterCase('end'));
      const scroll = action(g,w,'cleanPainting',448,498,225,()=>openScroll('end'));
      placeArt(g,w,'hud-clean',361,498,24,24);
      const continuing=session.run?.outcome==='playing';
      const retry=action(g,w,continuing?'continue':'retry',795,484,273,() => {
        if (continuing) resume(g,w);
        else start(w,painting);
      },'primary');
      const player=controls('end',menuKeys(g,[retry,scroll,box,home],home.use),{
        scroll:scroll.use, case:box.use
      });
      const scope=w.scenes.scope;
      void report.ready.then(() => {
        if (!scope.signal.aborted) lastReadPainting=painting.id;
      });
      presentSheet(report,player);
    },
    update:tick
  });

  w.scenes.register('scroll', {
    label:w.text('islandScroll'), pause:false,
    async setup(g) {
      frame=()=>{};
      g.timeScale=1;
      const result=await completedPainting();
      if (!result) return;
      const {painting,example}=result;
      music(g,painting.outcome==='won'?'won':'lost');
      const report=paintingReport(g,w,session.content,painting,true,example);
      let leaving=false, pointerArmed=false;
      function back() {
        if (leaving) return;
        leaving=true;
        g.sfx.play('tap');
        go(w,scrollBack);
      }
      // The photograph is itself the return control, with no visible chrome.
      const sheet=g.button(w.text('back'),{x:480,y:270,width:960,height:540},back);
      sheet.label.visible=false;
      onStage(g,w,() => {
        const s=g.screen, box={x:s.x-480,y:s.y-270,width:s.width,height:s.height};
        sheet.graphics.clear().beginFill(paper,0).drawRect(box.x,box.y,box.width,box.height).endFill();
        sheet.hitArea=box;
      });
      const player=controls('scroll',() => {
        const key=g.keys.pressed('b','pad:b','escape','backspace','enter','space','pad:a');
        if ((pointerArmed && g.pointer.pressed) || key) back();
        if (!g.pointer.down && !g.pointer.pressed) pointerArmed=true;
      },{back});
      presentSheet(report,player);
    },
    update:tick
  });
}
