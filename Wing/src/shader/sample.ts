// SPDX-License-Identifier: Apache-2.0
/**
 * One picture with one shader, drawn by the engine Wing ships in a canvas of the workbench. It shows a draft that no
 * object of the game wears yet, and the same draft on WebGL2 and on WebGPU.
 */
import type { ShaderItem, Stage, Value } from './model';
import { say } from './text.ts';

const ENGINE = '/vendor/egret/egret2d.mjs';
const SIZE = 240;
export type Backend = 'webgl2' | 'webgpu';
export type SamplePicture = { width: number; height: number; url?: string };

/** A figure with soft edges, a cape and a hole between arm and body: enough for outlines, flashes and dissolves. */
export function paintFigure() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const paint = canvas.getContext('2d')!;
  paint.lineWidth = 6;
  paint.strokeStyle = '#1c2731';
  paint.lineJoin = 'round';
  const shape = (fill: string | [string, string], d: string) => {
    const path = new Path2D(d);
    if (typeof fill === 'string') paint.fillStyle = fill;
    else {
      const blend = paint.createLinearGradient(70, 40, 190, 240);
      blend.addColorStop(0, fill[0]);
      blend.addColorStop(1, fill[1]);
      paint.fillStyle = blend;
    }
    paint.fill(path);
    paint.stroke(path);
  };
  shape(
    ['#1fa79f', '#0b4f5c'],
    'M100 96C62 128 48 186 36 232Q72 216 98 234Q128 216 160 236Q190 220 214 230C204 178 186 124 156 96Z'
  );
  shape('#2c3b49', 'M104 186H124V240H104ZM134 186H154V240H134Z');
  shape(['#f7f1e3', '#c9b48a'], 'M96 108Q128 94 162 108L158 192H100Z');
  shape('#d9553f', 'M98 150H160V164H98Z');
  shape(['#ffe0c4', '#d59b76'], 'M128 28A38 38 0 1 1 127.9 28Z');
  shape('#33424f', 'M90 62Q92 20 130 22Q168 22 168 64Q150 46 128 50Q108 50 90 62Z');
  shape(['#fdf3c4', '#d9a441'], 'M176 166L216 58L228 46L228 64L188 172Z');
  paint.fillStyle = '#1c2731';
  for (const x of [115, 142]) paint.fill(new Path2D(`M${x} 66a4 7 0 1 0 .1 0Z`));
  return canvas;
}

/** Soft noise that repeats, for an extra picture nobody chose yet. */
function noisePixels(size: number) {
  const pixels = new Uint8Array(4 * size * size);
  const at = (x: number, y: number, n: number, seed: number) => {
    const v = Math.sin((x % n) * 127.1 + (y % n) * 311.7 + n + seed * 57) * 43758.5453;
    return v - Math.floor(v);
  };
  const ease = (v: number) => v * v * (3 - 2 * v);
  for (let i = 0; i < size * size; i++)
    for (let channel = 0; channel < 4; channel++) {
      let sum = 0;
      for (const [n, part] of [
        [4, 0.5],
        [8, 0.3],
        [16, 0.2]
      ]) {
        const u = ((i % size) * n) / size;
        const v = (Math.floor(i / size) * n) / size;
        const [x, y] = [Math.floor(u), Math.floor(v)];
        const [p, q] = [ease(u - x), ease(v - y)];
        const top = at(x, y, n, channel) * (1 - p) + at(x + 1, y, n, channel) * p;
        const bottom = at(x, y + 1, n, channel) * (1 - p) + at(x + 1, y + 1, n, channel) * p;
        sum += part * (top * (1 - q) + bottom * q);
      }
      pixels[4 * i + channel] = channel === 3 ? 255 : Math.round(255 * sum);
    }
  return pixels;
}

export type SampleStage = { frame: React.RefObject<HTMLIFrameElement | null>; origin: string };
type Pixels = { width: number; height: number; pixels: ArrayBuffer };

// Only the target frame at the preview origin receives the reply port. One port
// per request also keeps a late picture out of another editor or project.
export async function requestPicture({ frame, origin }: SampleStage, url: string, signal: AbortSignal) {
  const target = frame.current?.contentWindow;
  const failure = Error(
    say({
      zh: '无法读取这张预览图，请检查素材后重试。',
      en: 'Could not load the preview picture. Check the asset and try again.'
    })
  );
  if (!target || signal.aborted) throw failure;
  let cleanup: () => void = () => {};
  try {
    return await new Promise<Pixels>((resolve, reject) => {
      let reply: MessagePort | undefined;
      let timer: number | undefined;
      const cancel = () => reject(failure);
      const ask = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(cancel, 10000);
        reply?.close();
        const { port1, port2 } = new MessageChannel();
        reply = port1;
        const requestId = crypto.randomUUID();
        port1.onmessageerror = () => {
          if (reply === port1) cancel();
        };
        port1.onmessage = ({ data }) => {
          if (reply !== port1) return;
          const { width, height, pixels } = data ?? {};
          const valid = (n: number) => Number.isInteger(n) && n > 0 && n <= 512;
          if (
            target !== frame.current?.contentWindow ||
            data?.requestId !== requestId ||
            !valid(width) ||
            !valid(height) ||
            !(pixels instanceof ArrayBuffer) ||
            pixels.byteLength !== 4 * width * height
          )
            return cancel();
          resolve({ width, height, pixels });
        };
        try {
          target.postMessage(
            { target: 'egret-wing-stage', type: 'shader-picture', url, requestId, port: port2 },
            origin,
            [port2]
          );
        } catch {
          port2.close();
          cancel();
        }
      };
      // Navigation discards the original port. Give the one retry its own fetch and decode budget.
      const ready = (event: MessageEvent) => {
        if (
          event.origin !== origin ||
          event.source !== target ||
          target !== frame.current?.contentWindow ||
          event.data?.source !== 'egret-wing-stage' ||
          event.data?.type !== 'ready'
        )
          return;
        window.removeEventListener('message', ready);
        ask();
      };
      cleanup = () => {
        window.clearTimeout(timer);
        window.removeEventListener('message', ready);
        signal.removeEventListener('abort', cancel);
        reply?.close();
      };
      window.addEventListener('message', ready);
      signal.addEventListener('abort', cancel, { once: true });
      ask();
    });
  } finally {
    cleanup();
  }
}

/**
 * When a picture that moves all the time may be drawn again. Without a graphics card the processor draws it, and the page
 * stands still until a frame is there: its panels answer in what is left between two frames. So a frame is followed by a
 * rest as long as the page stood still for it. With a graphics card that is over before the next refresh of the screen.
 */
function framePace() {
  const { port1, port2 } = new MessageChannel();
  let next = 0;
  // The page takes a message when it is done with the frame, the picture of its canvas included.
  port1.onmessage = ({ data: began }) => {
    const now = performance.now();
    next = now + (now - began);
  };
  return {
    due: () => performance.now() >= next,
    drew(began: number) {
      next = Infinity;
      port2.postMessage(began);
    },
    close: () => port1.close()
  };
}

export async function openSample(
  canvas: HTMLCanvasElement,
  backend: Backend,
  stageHost: SampleStage,
  onError: (message: string) => void
) {
  const kit: any = await import(/* @vite-ignore */ ENGINE);
  if (typeof kit.createShader2D !== 'function') throw Error('No custom shaders in this engine');
  const failed = (error: unknown) => onError(String((error as Error)?.message ?? error));
  const game = await kit.createBrowserGame({
    canvas,
    width: SIZE,
    height: SIZE,
    backend,
    blendSpace: 'srgb',
    effects: true,
    pixelRatio: Math.min(2, window.devicePixelRatio || 1),
    autoStart: false,
    onWarning: () => {},
    onError: failed
  });
  const pace = framePace();
  // Nobody sees a sample that its panel has scrolled away.
  let seen = true;
  const view = new IntersectionObserver(entries => {
    seen = entries.at(-1)!.isIntersecting;
  });
  // Time goes on at every refresh of the screen; what is drawn is up to the pace. The loop of the game leaves no such
  // choice: it draws a picture that reads the time at every refresh, also on demand.
  const loop = kit.createBrowserFrameLoop({
    engine: {
      clock: game.engine.clock,
      advanceTime: (seconds: number) => game.engine.advanceTime(seconds),
      renderSharedFrame: (frame: unknown) => game.drawFrame(frame)
    },
    host: game.host,
    frame: () => game.frame,
    shouldRender: () => seen && pace.due(),
    onFrameTiming: ({ callbackStartMs, outcome }: { callbackStartMs: number; outcome: string }) => {
      if (outcome === 'rendered') pace.drew(callbackStartMs);
    },
    onError: failed
  });
  const { scope } = game;
  const holder = scope.use(new kit.Sprite());
  holder.sharedMaterial = kit.createSharedMaterial2D({ filter: 'linear', mipmapFilter: 'linear' });
  // A checkered ground, so that a shader which bends the screen has something to bend.
  const tiles = new Uint8Array(4 * 24 * 24);
  for (let i = 0; i < 576; i++) {
    const light = (((i % 24) >> 1) + (Math.floor(i / 24) >> 1)) % 2 ? 26 : 0;
    tiles.set([28 + light, 44 + light, 56 + light, 255], 4 * i);
  }
  const ground = scope.use(new kit.Bitmap(await game.textureFromPixels(24, 24, tiles)));
  ground.scaleX = ground.scaleY = SIZE / 24;
  game.stage.addChild(ground);
  game.stage.addChild(holder);
  view.observe(canvas);
  loop.start();
  const lifetime = new AbortController();
  const loadPicture = async (url: string) => {
    const { width, height, pixels } = await requestPicture(stageHost, url, lifetime.signal);
    if (!lifetime.signal.aborted) return game.textureFromPixels(width, height, new Uint8Array(pixels));
  };
  const pictures = new Map<string, Promise<any>>();
  const pictureOf = (url: string) => {
    let known = pictures.get(url);
    if (!known) {
      known =
        url === ''
          ? Promise.resolve(game.textureFromCanvas(paintFigure()))
          : url === 'noise'
            ? game.textureFromPixels(64, 64, noisePixels(64))
            : loadPicture(url);
      known!.catch(() => pictures.delete(url));
      pictures.set(url, known!);
    }
    return known!;
  };
  let node: any;
  let shape = '';
  let made: { shader: any; owner: any; filter: boolean } | undefined;
  let turn = 0;
  let subject = 0;
  let closed = false;
  let measuring: number | undefined;
  let rested = false;
  const put = (owner: any, filter: boolean) => {
    holder.filters = filter ? [owner] : null;
    holder.material = filter ? null : owner;
  };
  return {
    canvas,
    async picture(url: string) {
      const mine = ++subject;
      const texture = await pictureOf(url);
      if (closed || mine !== subject) return;
      const next = scope.use(new kit.Bitmap(texture));
      const scale = Math.min(176 / next.naturalWidth, 176 / next.naturalHeight);
      next.scaleX = next.scaleY = scale;
      holder.x = (SIZE - next.naturalWidth * scale) / 2;
      holder.y = (SIZE - next.naturalHeight * scale) / 2;
      node?.dispose();
      holder.addChild((node = next));
    },
    /** Draws with this source from now on. The words of the driver when it refuses it: what was drawn before stays. */
    async shader(item: ShaderItem, stage: Stage, values: Record<string, Value>, textures: Record<string, string>) {
      const mine = ++turn;
      const { lines: _lines, ...options } = stage;
      const nextShape = JSON.stringify([item.shape, item.kind, textures]);
      if (made && nextShape === shape) {
        const report = await made.shader.replaceSource({
          ...(stage.fragment === undefined ? {} : { fragment: stage.fragment }),
          ...(stage.vertex === undefined ? {} : { vertex: stage.vertex })
        });
        if (report?.state === 'failed') return String(report.messages?.[0]?.text ?? 'failed');
        if (mine === turn) this.values(values);
        return;
      }
      const loaded: Record<string, any> = {};
      for (const { name } of item.textures) loaded[name] = await pictureOf(textures[name] || 'noise');
      if (closed || mine !== turn) return;
      const shader = kit.createShader2D(options);
      const filter = item.kind === 'filter';
      const owner = (filter ? kit.createShaderFilter2D : kit.createShaderMaterial2D)(scope, {
        shader,
        uniforms: values,
        ...(item.textures.length ? { textures: loaded } : {}),
        ...(filter ? { padding: 24 } : {})
      });
      const [report] = await kit.prepareShaders2D(game, [owner]);
      if (closed) return;
      if (report?.state === 'failed' || mine !== turn) {
        owner.dispose();
        return report?.state === 'failed' ? String(report.messages?.[0]?.text ?? 'failed') : undefined;
      }
      put(owner, filter);
      made?.owner.dispose();
      made = { shader, owner, filter };
      shape = nextShape;
    },
    values(values: Record<string, Value>) {
      if (!made) return;
      for (const [name, value] of Object.entries(values))
        try {
          made.owner.uniforms[name] = value;
        } catch {
          // The draft no longer declares this one.
        }
    },
    /** While an answer is waited for, a sample that draws slowly leaves the processor to whoever works on it. */
    rest(on: boolean) {
      window.clearTimeout(measuring);
      if (!on) {
        if (rested && !closed) loop.start();
        rested = false;
        canvas.removeAttribute('data-rests');
        return;
      }
      if (closed || rested) return;
      const started = performance.now();
      const { frames } = loop.snapshot();
      measuring = window.setTimeout(() => {
        const drawn = loop.snapshot().frames - frames;
        if (closed || loop.state !== 'running' || drawn * 1000 >= (performance.now() - started) * 45) return;
        loop.stop();
        rested = true;
        canvas.setAttribute('data-rests', '');
      }, 600);
    },
    close() {
      closed = true;
      lifetime.abort();
      window.clearTimeout(measuring);
      view.disconnect();
      loop.stop();
      pace.close();
      game.dispose();
    }
  };
}
export type Sample = Awaited<ReturnType<typeof openSample>>;
