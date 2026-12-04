// Official Egret Engine 7.0.6 + Wing Commercial Runtime Ambient Declarations
// Enables full IntelliSense & tsc --noEmit verification in Cursor / VS Code

export interface EgretGraphics {
  clear(): EgretGraphics;
  beginFill(color: number, alpha?: number): EgretGraphics;
  beginLinearGradientFill(x0: number, y0: number, x1: number, y1: number, stops: Array<[number, number, number?]>): EgretGraphics;
  beginRadialGradientFill(x: number, y: number, radius: number, stops: Array<[number, number, number?]>): EgretGraphics;
  lineStyle(thickness: number, color?: number, alpha?: number): EgretGraphics;
  drawRect(x: number, y: number, width: number, height: number): EgretGraphics;
  drawRoundRect(x: number, y: number, width: number, height: number, rx: number, ry?: number): EgretGraphics;
  drawCircle(x: number, y: number, radius: number): EgretGraphics;
  drawEllipse(x: number, y: number, rx: number, ry: number): EgretGraphics;
  drawPolygon(points: number[]): EgretGraphics;
  moveTo(x: number, y: number): EgretGraphics;
  lineTo(x: number, y: number): EgretGraphics;
  quadraticCurveTo(cpx: number, cpy: number, x: number, y: number): EgretGraphics;
  bezierCurveTo(cp1x: number, cp1y: number, cp2x: number, cp2y: number, x: number, y: number): EgretGraphics;
  endFill(): EgretGraphics;
}

export interface EgretDisplayObject {
  x: number;
  y: number;
  scaleX: number;
  scaleY: number;
  rotation: number;
  alpha: number;
  visible: boolean;
  width?: number;
  height?: number;
  graphics?: EgretGraphics;
  addChild?(child: any): any;
  removeChild?(child: any): any;
  setPose?(pose: 'idle' | 'move' | 'action' | 'hit' | string): void;
  stepRig?(dt: number, opts?: { speed?: number; grounded?: boolean }): void;
  [key: string]: any;
}

export interface WingContext {
  tune<T = number>(key: string, fallback?: T): T;
  onTune(key: string, cb: (val: any) => void): () => void;
  table<T = Record<string, any>>(sheetName: string, fallbackRows?: T[]): T[];
  onTable(sheetName: string, cb: (rows: any[]) => void): () => void;
  save: {
    get<T = any>(key: string, fallback?: T): T;
    set(key: string, value: any): any;
    add(key: string, delta?: number, fallback?: number): number;
    reset(): void;
  };
  scenes: {
    register(id: string, def: { label?: string; icon?: string; setup?: (game: EgretGameHandle, wing: WingContext) => any; update?: (dt: number, game: EgretGameHandle, wing: WingContext) => void }): void;
    start(defaultSceneId: string, game?: EgretGameHandle): Promise<void>;
    goto(nextSceneId: string): Promise<void>;
    step(dt: number, game?: EgretGameHandle): void;
    readonly current: string | null;
  };
  commercial: {
    track(eventName: string, props?: Record<string, any>): void;
    rewardedAd(opts?: { placement?: string; rewardText?: string; onReward?: () => void; onSkip?: () => void }): void;
  };
  juice: {
    popup(x: number, y: number, text: string, opts?: { color?: number; size?: number }): void;
    banner(title: string, subtitle?: string, colorHex?: string, durationSec?: number): void;
    squash(node: any, sx?: number, sy?: number, durationSec?: number): void;
    trail(x: number, y: number, opts?: Record<string, any>): void;
    telegraphRing(x: number, y: number, radius: number, durationSec: number, onFire?: () => void): void;
    telegraphBeam(x1: number, y1: number, x2: number, y2: number, durationSec: number, onFire?: () => void): void;
    draftCards(title: string, cards: Array<{ id: string; icon?: string; title?: string; name?: string; desc: string }>, onPick: (picked: any, index?: number) => void): void;
    rankFromScore(score: number, parScore?: number, hpPct?: number): { rank: string; label: string; color: number };
  };
  slot2d(slotId: string, opts?: Record<string, any>): EgretDisplayObject;
  tag(node: any, meta?: Record<string, any>): any;
  emitEvent(kind: string, detail?: string): void;
  [key: string]: any;
}

export interface EgretGameHandle {
  width: number;
  height: number;
  time?: number;
  pointer: { x: number; y: number; down: boolean; pressed?: boolean };
  keys: { down(...names: string[]): boolean; pressed(...names: string[]): boolean; axis(): { x: number; y: number } };
  particles: { burst(x: number, y: number, opts?: Record<string, any>): void };
  music: { playPreset?(name: string): void; intensity: number };
  sfx: { play(name: string, opts?: Record<string, any>): void };
  shake(intensity?: number, duration?: number): void;
  hitStop?(seconds?: number): void;
  restart(): Promise<void>;
  [key: string]: any;
}

declare module '/runtime/wing-sdk.mjs' {
  export function wingPlay(options: {
    width?: number;
    height?: number;
    background?: number;
    seed?: string;
    setup?: (game: EgretGameHandle, wing: WingContext) => Promise<void> | void;
    update?: (dt: number, game: EgretGameHandle, wing: WingContext) => void;
    [key: string]: any;
  }): Promise<any>;
  export function wingPlay3d(options: Record<string, any>): Promise<any>;
}
