// SPDX-License-Identifier: Apache-2.0
// A strict consumer of the browser game entry: what it may write, and what it may not.
import {createBrowserGame,createBrowserStatsPanel} from '@egret/engine/web/game';
import type {BrowserGame,BrowserGameBackend,BrowserGameFit,BrowserGameFrameTiming,BrowserGameLabel,BrowserGameLabelOptions,BrowserGameOptions,BrowserStatsPanel,BrowserStatsPanelOptions,BrowserStatsSample,BrowserStatsSnapshot} from '@egret/engine/web/game';
import {animate,Bitmap,Sprite} from '@egret/engine';
import type {Motion} from '@egret/engine';
declare const canvas:HTMLCanvasElement;
const options:BrowserGameOptions={canvas,width:480,height:270,backend:'auto',staticLayers:true,pixelRatio:1.5,clearColor:0x1b1f2a,clearAlpha:1,update(seconds:number){void seconds;},onError(error:unknown){void error;},pointer:true,keyboard:false,stats:true,fit:'contain',fitTo:canvas.parentElement??undefined as never,autoStart:false,measureSharedFrames:true,afterFrame(){},onFrameTiming(sample:BrowserGameFrameTiming){const outcome:BrowserGameFrameTiming['outcome']=sample.outcome;void outcome;const after:number|undefined=sample.afterFrameMs;void after;
// @ts-expect-error timing samples are immutable
sample.outcome='submitted';
}};
const game:BrowserGame=await createBrowserGame(options);
const backend:BrowserGameBackend=game.backend,fit:BrowserGameFit='cover';void backend;void fit;
const hero=game.stage.addChild(game.scope.use(new Sprite()));
hero.name='hero';hero.skewX=10;hero.width=40;const wide:number=hero.width+hero.height;void wide;
const found=game.stage.getChildByName('hero');void found;
// A tap is one listener, and a motion is one chain.
if(game.pointer!==undefined)hero.on(game.pointer.events.tap,event=>{const x:number=event.payload.globalX;void x;});
const motion:Motion<Sprite>=animate(game.engine,game.scope,hero).to({x:100,alpha:0.5},0.5,'quadOut').wait(0.2).call(()=>{}).loop(2).onFinish(()=>{}).start();
motion.pause();motion.resume();motion.stop();
// An image and a line of text, each from one call.
const picture=new Bitmap(await game.loadTexture('/image.png'));void picture;
const labelOptions:BrowserGameLabelOptions={text:'金币 0',fontSize:14,color:0xf0c030,locale:'zh'};
const label:BrowserGameLabel=await game.createLabel(labelOptions);
label.text='金币 1';await label.ready;game.stage.addChild(label.display);label.set({color:0xffffff});
// Width-constrained paragraphs and fixed glyph pages are opt-in; old labels retain literal names.
const para:import('@egret/engine/web/game').BrowserGameParagraphLabel=await game.createParagraphLabel({width:120,text:'中文 English',fontFamilies:['Arial','sans-serif'],locale:'zh',maxLines:2});
await para.ready;const wrapped:number|undefined=para.metrics?.height;void wrapped;
para.set({width:160,maxLines:undefined});game.stage.addChild(para.display);
const glyphs:import('@egret/engine/web/game').BrowserGameGlyphFont=await game.createGlyphFont({characters:'0123456789:/',fontSize:32,fontFamilies:['Arial','sans-serif']});
const glyphAdvance:number|undefined=glyphs.font.glyph(48)?.xAdvance;void glyphAdvance;
glyphs.dispose();para.dispose();
// @ts-expect-error a measured paragraph needs its width
game.createParagraphLabel({text:'Hello'});
// @ts-expect-error font candidates are individual names in an array
game.createGlyphFont({characters:'0123',fontFamilies:'Arial, sans-serif'});
const place:{x:number;y:number}=game.toStage(10,20);void place;
const pending:number=game.host.getStatus().pendingFrames;void pending;
// Optional retained WebGL2 backgrounds need no backend-private import.
const cache=game.staticLayers;
if(cache){
  const layer=cache.createLayer();
  await layer.update(game.engine.captureSharedFrame({width:8,height:8,clearAlpha:0}));
  cache.setPlacements([{layer,x:0,y:0,width:8,height:8}]);
  const retained:number=cache.getStatus().residentBytes;void retained;
  cache.setPlacements([]);layer.dispose();
}
game.loop.start();
// The most frames a second, given or left out, read and set.
const slower:BrowserGameOptions={...options,frameRate:30},unlimited:BrowserGameOptions={...options,frameRate:undefined};void slower;void unlimited;
const rate:number|undefined=game.frameRate;game.frameRate=60;game.frameRate=undefined;game.loop.frameRate=rate;
// The panel, by the game or by hand.
const panelOptions:BrowserStatsPanelOptions={canvas,label:'mine',intervalMs:250};
const panel:BrowserStatsPanel=game.stats??createBrowserStatsPanel(panelOptions);
const sample:BrowserStatsSample={now:1,pendingFrames:0,frames:1,skipped:0};panel.sample(sample);
const numbers:BrowserStatsSnapshot=panel.snapshot(),fps:number=numbers.fps+numbers.commands;void fps;
await game.dispose();
// @ts-expect-error a game needs its canvas and the size of its stage
createBrowserGame({canvas});
// @ts-expect-error a backend is one of three words
createBrowserGame({canvas,width:1,height:1,backend:'canvas'});
// @ts-expect-error a limit is a number of frames a second
createBrowserGame({canvas,width:1,height:1,frameRate:'30'});
// @ts-expect-error a fit is one of four words
createBrowserGame({canvas,width:1,height:1,fit:'fill'});
// An orientation is one of three words, for a 2D game: a 3D picture is not turned.
const held:BrowserGameOptions={canvas,width:1280,height:720,fit:'expand',orientation:'landscape',portrait:{width:720,height:1280}};void held;
const flat:import('@egret/engine/play').PlayOptions={width:720,height:1280,orientation:'portrait'};void flat;
// @ts-expect-error an orientation is one of three words
createBrowserGame({canvas,width:1,height:1,fit:'contain',orientation:'square'});
// @ts-expect-error a 3D game takes no orientation
const deep:import('@egret/engine/webgl2/world3d').Play3DOptions={width:1280,height:720,orientation:'landscape'};void deep;
// @ts-expect-error what the game made is read, not replaced
game.backend='webgl2';
// @ts-expect-error a motion moves numbers the object has
animate(game.engine,game.scope,hero).to({speed:1},1);
// @ts-expect-error an easing is a name the motion knows, or a function
animate(game.engine,game.scope,hero).to({x:1},1,'fast');
// @ts-expect-error a snapshot is read, not written
numbers.fps=60;

// @ts-expect-error the frame-end hook is callable
createBrowserGame({canvas,width:1,height:1,afterFrame:1});

const staticRoot=game.scope.use(new Sprite());
staticRoot.graphics.beginFill(0x113355).drawCircle(10,10,5).endFill();
const staticOptions:import('@egret/engine/web/game').StaticGraphicsTextureOptions={width:100,height:40,density:1.5,signal:new AbortController().signal};
const staticTexture=await game.textureFromStaticGraphics(staticRoot,staticOptions);
const staticBitmap=new Bitmap(staticTexture);void staticBitmap;
staticTexture.release();
// @ts-expect-error an explicit logical height is required
game.textureFromStaticGraphics(staticRoot,{width:8});
// @ts-expect-error an arbitrary object is not a display node
game.textureFromStaticGraphics({}, {width:8,height:8});

// A 7.3 Host or typed test double need not implement compressed page support.
type LegacyCompatible<T> = Omit<T, 'compressedPageFormats'> extends T ? true : false;
const legacyGameHost: LegacyCompatible<BrowserGame['host']> = true;
// The calls that the guides of textures and custom shaders show.
const drawnBytes: number | undefined = game.host.getTextureStatus?.().bytes.drawn,
  screenCopies: number | undefined = game.host.getSharedStatus?.().resources.shaders?.screenCopies;
void [drawnBytes, screenCopies];
const legacyGLHost: LegacyCompatible<import('@egret/engine/webgl2').SharedWebGL2Host> = true;
const legacyGPUHost: LegacyCompatible<import('@egret/engine/webgpu').SharedWebGPUHost> = true;
void legacyGameHost; void legacyGLHost; void legacyGPUHost;

// A 7.3.1 loader implementation can still return just the byte source and PNG provider.
type LoaderStatus = ReturnType<import('@egret/engine/web/resources').ManifestContentLoader['getStatus']>;
declare const previousStatus: Pick<LoaderStatus, 'source' | 'provider'>;
const loaderStatus: LoaderStatus = previousStatus;
const ktx2Jobs: number | undefined = loaderStatus.ktx2?.current.jobs;
void ktx2Jobs;

// A game of play takes the most frames a second as well. One of play3d does not: its world is drawn in every frame.
const paced: import('@egret/engine/play').PlayOptions = { width: 1, height: 1, frameRate: 30 };
declare const played: import('@egret/engine/play').PlayGame;
const kept: number | undefined = (played.frameRate = paced.frameRate);
played.frameRate = undefined;
void kept;
// @ts-expect-error play3d has no such option
const unpaced: import('@egret/engine/webgl2/world3d').Play3DOptions = { width: 1, height: 1, frameRate: 30 };
void unpaced;
declare const world: import('@egret/engine/webgl2/world3d').Play3DGame;
// @ts-expect-error and its game no such setting
world.frameRate = 30;
const attached: Partial<import('@egret/engine/webgl2/world3d').Play3DAttachedOptions> = { frameRate: 30 };
void attached;
const hud: import('@egret/engine/play').PlayOptions = {width:800,height:480,transparent:true,passThroughTo:canvas};
void hud;
// @ts-expect-error the underlying surface must be a canvas
const badTarget: import('@egret/engine/play').PlayOptions['passThroughTo'] = 'scene';
void badTarget;
// @ts-expect-error the combined 3D entry owns its own input
const offscreen3d: Partial<import('@egret/engine/webgl2/world3d').Play3DOptions> = {passThroughTo:canvas};
// @ts-expect-error the attached entry owns its own input
const attachedInput: Partial<import('@egret/engine/webgl2/world3d').Play3DAttachedOptions> = {passThroughTo:canvas};
void offscreen3d;void attachedInput;

const onePending: BrowserGameOptions = { ...options, webgl2MaxPendingFrames: 1 };
const twoPending: BrowserGameOptions = { ...options, webgl2MaxPendingFrames: 2 };
// @ts-expect-error the automatic loop cannot exceed the Host's two-frame queue
const threePending: BrowserGameOptions = { ...options, webgl2MaxPendingFrames: 3 };
void [onePending, twoPending, threePending];
