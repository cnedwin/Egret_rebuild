import { horizontalBrand } from '../brand.ts';
import { roster } from '../roster.ts';
import { crystalCase } from '../crystalCase.ts';
import { artGallery, prepareGallery } from '../artGallery.ts';
import { galleryIllustrations } from '../illustration.ts';
import { groundWashUrl, localName, type Game, type Wing } from '../data.ts';
import { session, expedition, start, resume } from '../session.ts';
import { action, block, confirmNewRun, glow, ink, jade, menuKeys, muted, night, paper, placeArt, words } from '../interface.ts';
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
function utilities(g: Game) {
  const buttons: ReturnType<Game['button']>[] = [];
  for (let i = 0; i < g.ui.numChildren; i++) {
    const child = g.ui.getChildAt(i);
    if (child.y === utilityY && 'label' in child) buttons.push(child as ReturnType<Game['button']>);
  }
  buttons.sort((a,b) => a.x - b.x);
  // The main call to action already resumes unfinished journeys. Keep the two shell utility actions.
  if (buttons.length === 3) buttons.shift()!.visible = false;
  buttons.forEach((b,i) => {
    b.x = 385 + i * 170;
    b.graphics.clear().beginFill(0x243238).drawRoundRect(-76,-38,152,76,8).endFill();
    b.label.color = paper;
    b.label.size = 21;
    b.hitArea = { x: -76, y: -38, width: 152, height: 76 };
  });
  return buttons.length > 0;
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
      const cover = placeArt(g,w,'front-wash',480,270,972,548);
      void horizontalBrand(g,w,164,57,300,false,112);
      const cn = w.language === 'zh';
      words(g, w.text('title'), 41, cn ? 122 : 135, cn ? 76 : 49, ink, { bold: true, serif:w.language, width: 398 });
      words(g, w.text('otherTitle'), 48, 220, 20, jade, { bold: true });
      block(g, 34, 248, 478, 93, paper, .86);
      block(g, 48, 253, 57, 3, jade);
      words(g,w.text('titleLead'),48,265,cn ? 25 : 22,ink,{serif:w.language,bold:true,width:413});
      const goal=w.text('titleGoal');
      const sentences=cn ? [goal] : goal.split(/(?<=\.)\s+/);
      sentences.forEach((line,i)=>words(g,line,48,cn?303:292+i*23,21,ink,{width:450}));
      block(g,0,431,960,109,night,.96);
      const voyage=expedition(session.run?.outcome==='playing' ? session.run : null);
      words(g,localName(w,voyage.map),42,451,21,paper,{bold:true});
      words(g,w.text('runSpecs',{name:localName(w,voyage.normal)}),42,486,21,muted);
      let leaving = false, confirming = false;
      const continuing = session.run?.outcome === 'playing';
      const begin = () => {
        if (leaving || confirming) return;
        leaving = true;
        if (continuing) resume(g,w); else start(w);
      };
      const main = action(g,w,continuing?'continue':'start',795,480,251,begin,'primary');
      const chart = action(g,w,'chart',112,382,147,()=>go(w,'chart'));
      const box = action(g,w,'case',271,382,139,()=>enterCase('title'));
      const items = [main,chart,box];
      // Only a deliberate tap may request immersive mode. The stage stays
      // playable in its original bounds if the host or orientation API refuses.
      if (navigator.maxTouchPoints && document.fullscreenEnabled && window.top === window) {
        const wide = g.button(cn ? '横屏全屏' : 'Full screen',
          { x:836, y:66, width:192, height:94, color:night, textColor:glow, size:24 }, () => {
            if (document.fullscreenElement) {
              void document.exitFullscreen().catch(() => {});
              return;
            }
            void document.documentElement.requestFullscreen().then(async () => {
              const device = screen.orientation as ScreenOrientation & { lock?: (mode: 'landscape') => Promise<void> };
              await device?.lock?.('landscape');
            }).catch(() => {});
          });
        const sync = () => {
          wide.label.text = document.fullscreenElement
            ? (cn ? '退出全屏' : 'Exit full') : (cn ? '横屏全屏' : 'Full screen');
        };
        sync();
        document.addEventListener('fullscreenchange', sync);
        w.scenes.scope.use({ dispose:() => document.removeEventListener('fullscreenchange', sync) });
      }
      if (continuing) items.push(action(g,w,'newRun',422,382,130,async()=>{
        if (confirming || leaving) return;
        confirming = true;
        try {
          if (await confirmNewRun(g,w)) {
            leaving = true;
            start(w);
          }
        } finally { confirming = false; }
      }));
      if(session.profile.lastPainting)items.push(action(g,w,'islandScroll',continuing?573:422,382,146,()=>openScroll('title')));
      const keys = menuKeys(g,[...items,{use:()=>w.settings.open()},{use:()=>w.credits()}]);
      const player = controls('title', keys, { chart: chart.use });
      const prefetch = new AbortController();
      w.scenes.scope.use({dispose:() => prefetch.abort()});
      let time = 0, shellReady = false, warming = false;
      frame = dt => {
        if (!shellReady) shellReady = utilities(g);
        if (leaving || confirming) return;
        time += dt;
        if (!warming && time >= .25) {
          warming = true;
          void galleryIllustrations(g,w).prepare([voyage.map.chart, ...Object.values(session.content.characters).map(hero => hero.portrait)]);
          void fetch(groundWashUrl(w), {signal:prefetch.signal, priority:'low'})
            .then(response => response.arrayBuffer()).catch(() => {});
        }
        if (!g.reducedMotion) {
          cover.x = Math.sin(time*.29)*3;
          cover.y = Math.sin(time*.24)*1.5;
        }
        player(dt);
      };
    }, update: tick });

  w.scenes.register('chart', { label:w.text('chart'), pause:false, async setup(g) {
    frame = () => {};
    music(g,'shore');
    placeArt(g,w,'report-paper',480,270,960,540);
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
    placeArt(g,w,'report-paper',480,270,960,540);
    void horizontalBrand(g,w,133,27,184,false);
    const back=()=>go(w,'chart');
    const browse=artGallery(g,w,back);
    frame=controls('arts',browse,{back});
  }, update:tick });

  w.scenes.register('case', { label:w.text('case'), pause:false, async setup(g) {
    frame = () => {};
    music(g,'shore');
    block(g,0,0,960,540,night);
    placeArt(g,w,'case-lining',480,270,960,540);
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
      block(g,0,444,960,96,night,.96);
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
      sheet.graphics.clear().beginFill(paper,0).drawRect(-480,-270,960,540).endFill();
      sheet.label.visible=false;
      sheet.hitArea={x:-480,y:-270,width:960,height:540};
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
