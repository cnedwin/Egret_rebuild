// The ranking of friends in WeChat and Douyin. A small program beside the game draws it, the open data domain, onto a
// canvas that the game may put on the screen and do nothing else with: it can neither read it nor copy it to a canvas of
// its own. The engine reads what it makes a picture of, so this canvas is drawn here, over each frame of the engine.
import { Bitmap, Matrix, type DisplayObject, type PlayGame, type SkinPart } from '@egret/2d';
import { densityOf } from './effects.ts';
import { look, type Art } from './picture.ts';

type Source = HTMLCanvasElement | OffscreenCanvas;
/** What WeChat and Douyin give a game for it. */
interface Platform {
  getOpenDataContext?(): { readonly canvas?: Source };
}
declare const wx: Platform, tt: Platform;
const platform = (): Platform | undefined => (typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : undefined);

/** Where the ranking is shown, and what stays free of it. */
export interface SharedCanvasOptions {
  /** The part of the interface that it lies on. It moves, grows and fades with that, is hidden with it and ends with it. */
  readonly in: SkinPart;
  /** Its place on the part, in the units of that: all of it unless given. */
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  /**
   * Parts that are seen above it, such as the button that closes it. Where the corners of one are round, say how round:
   * `{ part: btnClose, radius: 40 }`. Half of its size makes a circle.
   */
  readonly free?: readonly (SkinPart | { readonly part: SkinPart; readonly radius: number })[];
  /** The canvas: that of the platform unless given. A browser has none, and any other canvas can stand in for it there. */
  readonly canvas?: Source | null;
}
/** What is drawn after a frame: the canvas, its place on its part, and where that and the parts above it are on the stage. */
interface Board {
  readonly canvas: Source;
  readonly box: readonly [x: number, y: number, width: number, height: number];
  readonly at: Matrix;
  readonly alpha: number;
  readonly free: readonly { readonly at: Matrix; readonly width: number; readonly height: number; readonly radius: number }[];
}
/** One way to draw it. It is asked after every frame, without a board while there is nothing to see. */
interface Painter {
  draw(board: Board | undefined): void;
  end(): void;
}

const shown = new Set<() => void>();
let told = false;
/**
 * Shows the ranking on a part of the interface: `const board = showSharedCanvas(game, { in: box, free: [btnClose] })`.
 * `board.dispose()` ends it sooner than the part. What it shows is asked for as before, with
 * `wx.getOpenDataContext().postMessage(…)`.
 *
 * It lies over the whole game: whatever else is in its place is covered, also what comes there later. Hide the part before
 * a window or a toast opens above it. Nothing cuts it off either, as a scroll area does with what it holds. Without such a
 * canvas, or where the platform will not have it drawn, the game goes on, and the console says so once.
 */
export function showSharedCanvas(game: PlayGame, options: SharedCanvasOptions): { dispose(): void } {
  const { in: part, x = 0, y = 0, free = [] } = options;
  let painter: Painter | undefined;
  const end = (): void => {
      shown.delete(draw);
      painter?.end();
      painter = undefined;
    },
    fail = (reason: unknown): void => {
      end();
      if (!told) console.warn('The canvas of the open data domain is not shown.', reason);
      told = true;
    },
    boardOf = (canvas: Source): Board | undefined => {
      const seen = canvas.width > 0 && canvas.height > 0 ? standing(part) : undefined;
      if (seen === undefined) return undefined;
      const { width = part.area.width - x, height = part.area.height - y } = options,
        above = free.flatMap(one => {
          const { part, radius } = 'area' in one ? { part: one, radius: 0 } : one,
            { width, height } = part.area,
            at = standing(part)?.at;
          return at === undefined ? [] : [{ at, width, height, radius: Math.min(radius, width / 2, height / 2) }];
        });
      return width > 0 && height > 0 ? { canvas, ...seen, box: [x, y, width, height], free: above } : undefined;
    };
  let draw = (): void => {};
  try {
    const canvas = options.canvas ?? platform()?.getOpenDataContext?.().canvas,
      // In a mini game the first canvas of the page is the one on the screen, and the game may draw on another.
      screen = platform()?.getOpenDataContext === undefined ? null : document.querySelector('canvas');
    if (!canvas) throw new Error('The platform gives none.');
    painter =
      screen !== null && screen !== game.canvas
        ? onScreen(game, screen, fail)
        : game.browser.backend === 'webgl2'
          ? withWebGL(game, free.length)
          : withEngine(game, fail);
    draw = () => {
      try {
        painter?.draw(boardOf(canvas));
      } catch (error) {
        fail(error);
      }
    };
    shown.add(draw);
    part.own(end);
  } catch (error) {
    fail(error);
  }
  return { dispose: end };
}
/**
 * Draws the ranking over the frame that the engine has just drawn: `src/main.ts` hands it to the engine as
 * `onFrameTiming`. When the engine left a frame out, the canvas is empty, or has the last one with the ranking in it.
 */
export function drawSharedCanvas({ outcome }: { readonly outcome: string }): void {
  if (outcome === 'submitted') for (const draw of [...shown]) draw();
}

/** Where a part is on the stage, from its own units, and how strongly it is seen; nothing while it is not seen at all. */
function standing(part: SkinPart): { readonly at: Matrix; readonly alpha: number } | undefined {
  if (part.isDisposed || !part.isShown) return undefined;
  let alpha = 1;
  for (let node: DisplayObject | undefined = part; node !== undefined; node = node.parent) alpha *= node.visible ? node.alpha : 0;
  const [corner, right, below] = [part.localToGlobal(0, 0), part.localToGlobal(1, 0), part.localToGlobal(0, 1)],
    at = new Matrix(right.x - corner.x, right.y - corner.y, below.x - corner.x, below.y - corner.y, corner.x, corner.y);
  return alpha > 0 && at.a * at.d !== at.b * at.c ? { at, alpha } : undefined;
}
/** How much of the stage its canvas shows, across and down: all of it, and the rest of the last pixel. */
function reachOf(game: PlayGame): readonly [across: number, down: number] {
  const { width, height } = game.browser.frame,
    density = densityOf(game),
    whole = (units: number): number => Math.ceil(units * density - 0.01) / density;
  return [whole(width), whole(height)];
}
/** Draws a board with the pen of a 2D canvas that is measured in units of the stage. */
function paint(pen: CanvasRenderingContext2D, { canvas, box, at, free }: Board): void {
  const go = ({ a, b, c, d, tx, ty }: Matrix): void => pen.transform(a, b, c, d, tx, ty);
  for (const { at, width, height, radius } of free) {
    pen.beginPath();
    pen.rect(-1e5, -1e5, 2e5, 2e5);
    pen.save();
    go(at);
    pen.moveTo(radius, 0);
    pen.arcTo(width, 0, width, height, radius);
    pen.arcTo(width, height, 0, height, radius);
    pen.arcTo(0, height, 0, 0, radius);
    pen.arcTo(0, 0, width, 0, radius);
    pen.closePath();
    pen.restore();
    // Everywhere but in that part.
    pen.clip('evenodd');
  }
  go(at);
  pen.drawImage(canvas, ...box);
}

/**
 * In the packages that Wing makes for WeChat and Douyin, the game draws on a canvas beside the screen, and the package
 * copies that to the one on the screen, where alone the ranking may go. So it follows each time that the game is copied.
 */
function onScreen(game: PlayGame, screen: HTMLCanvasElement, fail: (reason: unknown) => void): Painter {
  const pen = screen.getContext('2d')!,
    copy = pen.drawImage as (...given: unknown[]) => void;
  let board: Board | undefined;
  const copyBoth = (...given: unknown[]): void => {
    copy.apply(pen, given);
    const [image, x, y, width, height] = given as [unknown, number, number, number, number];
    if (image !== game.canvas || board === undefined) return;
    const [across, down] = reachOf(game);
    pen.save();
    try {
      pen.beginPath();
      pen.rect(x, y, width, height);
      pen.clip();
      pen.translate(x, y);
      pen.scale(width / across, height / down);
      pen.globalAlpha = board.alpha;
      pen.imageSmoothingEnabled = true;
      paint(pen, board);
    } catch (error) {
      fail(error);
    } finally {
      pen.restore();
    }
  };
  pen.drawImage = copyBoth;
  return {
    draw: next => void (board = next),
    end() {
      board = undefined;
      if (pen.drawImage === copyBoth) pen.drawImage = copy;
    }
  };
}

/**
 * Where the engine draws with WebGPU, as only browsers can, it shows a picture of the canvas over everything, and gets a
 * new one five times a second.
 */
function withEngine(game: PlayGame, fail: (reason: unknown) => void): Painter {
  const copy = document.createElement('canvas'),
    pen = copy.getContext('2d', { willReadFrequently: true })!;
  let view: Bitmap | undefined,
    last: Art | undefined,
    due = 0,
    ended = false;
  const show = (art: Art): void => {
    if (ended) return art.release();
    if (view !== undefined) view.textureLease = art;
    else {
      view = game.browser.stage.addChild(new Bitmap(art));
      view.sharedMaterial = look();
      // It is put in its place after the next frame.
      view.visible = false;
    }
    last?.release();
    last = art;
    due = performance.now() + 200;
  };
  return {
    draw(board) {
      if (view !== undefined) view.visible = board !== undefined;
      if (board === undefined) return;
      const { canvas, box, at, alpha } = board,
        [x, y, width, height] = box,
        isDue = performance.now() >= due;
      if (isDue) {
        const share = Math.min(1, 2048 / Math.max(canvas.width, canvas.height));
        copy.width = Math.ceil(canvas.width * share);
        copy.height = Math.ceil(canvas.height * share);
      }
      // From the pixels of the picture to the stage.
      const place = new Matrix(width / copy.width, 0, 0, height / copy.height, x, y);
      place.concat(at);
      const { a, b, c, d, tx, ty } = place,
        degrees = (down: number, across: number): number => (Math.atan2(down, across) * 180) / Math.PI;
      if (view !== undefined)
        Object.assign(view, {
          ...{ x: tx, y: ty, alpha, scaleX: Math.hypot(a, b), scaleY: Math.hypot(c, d) },
          ...{ skewX: degrees(-c, d), skewY: degrees(b, a) }
        });
      if (!isDue) return;
      due = Infinity;
      place.invert();
      pen.transform(place.a, place.b, place.c, place.d, place.tx, place.ty);
      paint(pen, board);
      game.browser.textureFromCanvas(copy).then(show).catch(fail);
    },
    end() {
      ended = true;
      view?.dispose();
      last?.release();
    }
  };
}

const VERTEX = `#version 300 es
uniform mat3 at;
uniform vec4 box;
uniform vec2 stage;
out vec2 texel, spot;
void main() {
  // The corners of the board, from its top left. WebGL counts the screen from below.
  texel = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  spot = (at * vec3(box.xy + texel * box.zw, 1.0)).xy;
  gl_Position = vec4(spot.x / stage.x * 2.0 - 1.0, 1.0 - spot.y / stage.y * 2.0, 0.0, 1.0);
}`,
  FRAGMENT = (free: number): string => `#version 300 es
precision highp float;
uniform sampler2D board;
uniform float alpha;
uniform int count;
uniform mat3 into[${free}];
uniform vec4 shape[${free}];
in vec2 texel, spot;
out vec4 color;
void main() {
  color = texture(board, texel) * alpha;
  // How far outside of each part above it this is, in pixels. The edge of the part is as soft as half a pixel on each side.
  for (int i = 0; i < count; i++) {
    vec2 far = abs((into[i] * vec3(spot, 1.0)).xy) - shape[i].xy + shape[i].z;
    color *= clamp((length(max(far, 0.0)) + min(max(far.x, far.y), 0.0) - shape[i].z) * shape[i].w + 0.5, 0.0, 1.0);
  }
}`,
  columns = ({ a, b, c, d, tx, ty }: Matrix): number[] => [a, b, 0, c, d, 0, tx, ty, 1];
/** Where the engine draws with WebGL 2 on the canvas that is on the screen, the ranking is drawn there after it. */
function withWebGL(game: PlayGame, most: number): Painter {
  const gl = game.canvas.getContext('webgl2')!;
  let made: ReturnType<typeof make> | undefined;
  return {
    draw(board) {
      if (board === undefined || gl.isContextLost()) return;
      const putBack = setUp(gl);
      try {
        // A context that was lost and came back has nothing of it any more.
        if (made === undefined || !gl.isProgram(made.program)) made = make(gl, most);
        const { program, texture, corners } = made,
          { canvas, box, at, alpha, free } = board,
          { drawingBufferWidth: width, drawingBufferHeight: height } = gl,
          stage = reachOf(game),
          of = (name: string) => gl.getUniformLocation(program, name);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
        gl.viewport(0, 0, width, height);
        gl.useProgram(program);
        gl.uniformMatrix3fv(of('at'), false, columns(at));
        gl.uniform4f(of('box'), ...box);
        gl.uniform2f(of('stage'), ...stage);
        gl.uniform1f(of('alpha'), alpha);
        gl.uniform1i(of('count'), free.length);
        free.forEach(({ at, width: wide, height: high, radius }, i) => {
          const into = at.clone(),
            pixels = (Math.sqrt(Math.abs(at.a * at.d - at.b * at.c)) * width) / stage[0];
          into.invert();
          into.translate(-wide / 2, -high / 2);
          gl.uniformMatrix3fv(of(`into[${i}]`), false, columns(into));
          gl.uniform4f(of(`shape[${i}]`), wide / 2, high / 2, radius, pixels);
        });
        gl.bindVertexArray(corners);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        const error = gl.getError();
        if (error !== gl.NO_ERROR) throw new Error(`WebGL refuses it with ${error}.`);
      } catch (error) {
        if (!gl.isContextLost()) throw error;
      } finally {
        putBack();
      }
    },
    end() {
      gl.deleteProgram(made?.program ?? null);
      gl.deleteTexture(made?.texture ?? null);
      gl.deleteVertexArray(made?.corners ?? null);
    }
  };
}
function make(gl: WebGL2RenderingContext, most: number) {
  const program = gl.createProgram(),
    texture = gl.createTexture(),
    corners = gl.createVertexArray();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT(Math.max(1, most))]
  ] as const) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, text);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) ?? '');
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { program, texture, corners };
}
/**
 * Sets WebGL up to lay a canvas over the frame, and gives back what puts everything back. The engine remembers how it left
 * WebGL: with any of it changed, its next frame would come out wrong.
 */
function setUp(gl: WebGL2RenderingContext): () => void {
  const get = (name: number) => gl.getParameter(name),
    program = get(gl.CURRENT_PROGRAM),
    corners = get(gl.VERTEX_ARRAY_BINDING),
    frame = get(gl.DRAW_FRAMEBUFFER_BINDING),
    pixels = get(gl.PIXEL_UNPACK_BUFFER_BINDING),
    [x, y, width, height] = get(gl.VIEWPORT),
    [red, green, blue, alpha] = get(gl.COLOR_WRITEMASK),
    [fromColor, toColor, fromAlpha, toAlpha] = [gl.BLEND_SRC_RGB, gl.BLEND_DST_RGB, gl.BLEND_SRC_ALPHA, gl.BLEND_DST_ALPHA].map(get),
    [colorSum, alphaSum] = [gl.BLEND_EQUATION_RGB, gl.BLEND_EQUATION_ALPHA].map(get),
    switches = [gl.BLEND, gl.CULL_FACE, gl.DEPTH_TEST, gl.SCISSOR_TEST, gl.STENCIL_TEST].map(name => [name, gl.isEnabled(name)] as const),
    // The canvas is taken whole, from its first row on, its colours multiplied by their alpha, as the screen has them.
    unpack = [
      [gl.UNPACK_FLIP_Y_WEBGL, 0],
      [gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1],
      [gl.UNPACK_ROW_LENGTH, 0],
      [gl.UNPACK_SKIP_PIXELS, 0],
      [gl.UNPACK_SKIP_ROWS, 0]
    ].map(([name, wanted]) => [name!, Number(get(name!)), wanted!] as const),
    unit = get(gl.ACTIVE_TEXTURE);
  gl.activeTexture(gl.TEXTURE0);
  const texture = get(gl.TEXTURE_BINDING_2D),
    sampler = get(gl.SAMPLER_BINDING);
  gl.bindSampler(0, null);
  gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
  for (const [name, , wanted] of unpack) gl.pixelStorei(name, wanted);
  for (const [name] of switches) gl.disable(name);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.colorMask(true, true, true, true);
  return () => {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.bindSampler(0, sampler);
    gl.activeTexture(unit);
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, pixels);
    for (const [name, was] of unpack) gl.pixelStorei(name, was);
    for (const [name, was] of switches) if (was) gl.enable(name);
    else gl.disable(name);
    gl.blendEquationSeparate(colorSum, alphaSum);
    gl.blendFuncSeparate(fromColor, toColor, fromAlpha, toAlpha);
    gl.colorMask(red, green, blue, alpha);
    gl.viewport(x, y, width, height);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame);
    gl.bindVertexArray(corners);
    gl.useProgram(program);
  };
}
