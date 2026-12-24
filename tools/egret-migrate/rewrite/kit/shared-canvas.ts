// The ranking of friends in WeChat and Douyin. A small program beside the game draws it, the open data domain, onto a
// canvas that the game may put on the screen and do nothing else with: it can neither read it nor copy it to a canvas of
// its own. The engine reads what it makes a picture of, so this canvas is drawn here, over each frame of the engine.
import {
  Bitmap,
  Matrix,
  createSharedMaterial2D,
  type AssetLease,
  type DisplayObject,
  type PlayGame,
  type Texture
} from '@egret/2d';

type Source = HTMLCanvasElement | OffscreenCanvas;
/** What WeChat and Douyin give a game for it. */
interface Platform {
  getOpenDataContext?(): { readonly canvas?: Source; postMessage?(message: unknown): void };
}
declare const wx: Platform, tt: Platform;
const platform = (): Platform | undefined => (typeof wx !== 'undefined' ? wx : typeof tt !== 'undefined' ? tt : undefined);
/**
 * Tells the program that draws the ranking something, whether the ranking is shown or not: what it has to hear before that,
 * such as `{ command: 'loadRes' }`, at which the one of Egret 5's template loads its pictures. Nobody hears it in a browser.
 */
export function postToSharedCanvas(message: unknown): void {
  platform()?.getOpenDataContext?.().postMessage?.(message);
}

/** What it takes of a game, in 2D or in 3D. */
type Game = Pick<PlayGame, 'browser' | 'canvas' | 'screen' | 'ui'>;
/** A part of the interface, as those of a skin are, or any other node that says how large it is. */
export type SharedCanvasPart = DisplayObject & {
  readonly area: { readonly width: number; readonly height: number };
  readonly isShown?: boolean;
  own?(end: () => void): void;
};
/** Where the ranking is shown, what has it drawn, and what stays free of it. */
export interface SharedCanvasOptions {
  /**
   * The part of the interface that it lies on. It moves, grows and fades with that part, and is hidden and removed with it.
   * Without one it lies on the screen until it is taken away.
   */
  readonly in?: SharedCanvasPart;
  /**
   * What the program is told to have it draw the ranking, such as `{ command: 'open' }`. It is told so as soon as the canvas
   * has its size, and again whenever the window or the part gives that another size, for a new size empties the canvas.
   */
  readonly message?: unknown;
  /** Its place on the part, in the units of the part, or on the screen, in those of `game.ui`: all of it unless given. */
  readonly x?: number;
  readonly y?: number;
  readonly width?: number;
  readonly height?: number;
  /**
   * Parts that are seen above it, such as the button that closes it. Where a part has round corners, say how round:
   * `{ part: btnClose, radius: 40 }`. Half the size of the part makes a circle.
   */
  readonly free?: readonly (SharedCanvasPart | { readonly part: SharedCanvasPart; readonly radius: number })[];
  /**
   * The canvas: that of the platform unless given. A browser has none, and any other canvas can stand in for it there. A
   * canvas given here keeps its size.
   */
  readonly canvas?: Source | null;
}
/** A ranking that is shown. */
export interface SharedCanvasBoard {
  /** Tells the program that draws it something else, such as `{ command: 'next' }`, as `postToSharedCanvas` does. */
  post(message: unknown): void;
  /** Takes it away, sooner than its part. */
  dispose(): void;
}
/** What is drawn after a frame: the canvas, its place on its part, and where that part and those above it are on the stage. */
interface Board {
  readonly canvas: Source;
  readonly box: readonly [x: number, y: number, width: number, height: number];
  readonly at: Matrix;
  readonly alpha: number;
  readonly free: readonly { readonly at: Matrix; readonly width: number; readonly height: number; readonly radius: number }[];
}
/** One way to draw a board. It is called after every frame, without a board while there is nothing to see. */
interface Painter {
  draw(board: Board | undefined): void;
  end(): void;
}

/** How long a new size has to last, in milliseconds, before the canvas has it: a window is often pulled for a while. */
const SETTLED = 150;
const shown = new Set<{ isSeen(): boolean; draw(isFirst: boolean, isDrawn: boolean): void }>();
let told = false,
  /** The ranking that the program was last asked for. */
  asked: object | undefined,
  /** Whether the engine tells of its frames. */
  heard = false;
/**
 * Shows the ranking on a part of the interface, and has it drawn:
 * `const board = showSharedCanvas(game, { in: box, message: { command: 'open' }, free: [btnClose] })`.
 *
 * The canvas gets the pixels that its place has on the screen, and `message` goes to the program that draws the ranking. When
 * the window or the part changes its size, the canvas follows and the program is told once more, so it has to draw by the size
 * that `sharedCanvas` has at each message. Until then, and without a `message`, the last picture is shown whole and never
 * stretched. Any other message that has something drawn comes after this call.
 *
 * It lies over the whole game. Whatever else is in its place is covered, also what comes there later: hide the part before a
 * window or a toast opens above it. A scroll area does not cut it off either. There is one canvas: of two rankings that are
 * seen, the one shown last has it. Where there is no such canvas, or the platform refuses to draw it, the game goes on, and
 * the console says so once.
 */
export function showSharedCanvas(game: Game, options: SharedCanvasOptions): SharedCanvasBoard {
  const { message } = options;
  let canvas: Source | null | undefined,
    painter: Painter | undefined,
    // The size that was given to the canvas, the one that its place asks for, and since when.
    given = '',
    next = '',
    since = 0;
  /** Gives the canvas of the platform the size of its place, and has it drawn anew where that is another one. */
  const follow = (): void => {
      const [width, height] = placeOf(game, options).pixels,
        now = performance.now();
      if (options.canvas || width * height === 0) return;
      if (next !== `${width} ${height}`) [next, since] = [`${width} ${height}`, now];
      // Without a message nobody would draw on a canvas that is emptied later.
      if (given !== '' && message === undefined) return;
      if (given !== '' && asked === board && (given === next || now - since < SETTLED)) return;
      [asked, given] = [board, next];
      if (canvas!.width !== width) canvas!.width = width;
      if (canvas!.height !== height) canvas!.height = height;
      if (message !== undefined) board.post(message);
    },
    board = {
      isSeen: () => standing(options.in ?? game.ui) !== undefined,
      draw(isFirst: boolean, isDrawn: boolean): void {
        try {
          if (isFirst) follow();
          if (isDrawn) painter?.draw(boardOf(game, canvas!, options));
        } catch (error) {
          fail(error);
        }
      },
      post: postToSharedCanvas,
      dispose(): void {
        shown.delete(board);
        painter?.end();
        painter = undefined;
      }
    },
    fail = (reason: unknown): void => {
      board.dispose();
      if (!told) console.warn('The canvas of the open data domain is not shown.', reason);
      told = true;
    },
    listen = (): void => {
      if (heard) return;
      if (game.browser.loop.snapshot().frames > 0) throw new Error('Give wingPlay `onFrameTiming: drawSharedCanvas`.');
    },
    /** `setup` comes before the first frame, so a ranking that is shown there has to look again. */
    listenOn = (): void => {
      if (heard || !shown.has(board) || game.browser.loop.state === 'closed') return;
      try {
        listen();
        setTimeout(listenOn, 50);
      } catch (error) {
        fail(error);
      }
    };
  try {
    listen();
    canvas = options.canvas ?? platform()?.getOpenDataContext?.().canvas;
    if (!canvas) throw new Error('The platform gives none.');
    follow();
    // In a mini game the first canvas is the one on the screen, and the game may draw on another.
    const screen = platform()?.getOpenDataContext === undefined ? null : document.querySelector('canvas');
    if (screen !== null && screen !== game.canvas) painter = onScreen(game, screen, fail);
    else painter = game.browser.backend === 'webgl2' ? withWebGL(game, options.free?.length ?? 0) : withEngine(game, fail);
    shown.add(board);
    options.in?.own?.(() => board.dispose());
    listenOn();
  } catch (error) {
    fail(error);
  }
  return board;
}
/**
 * Draws the ranking over the frame that the engine has just drawn. `src/main.ts` gives it to the engine as `onFrameTiming`.
 * When the engine left a frame out, the screen still shows the last one, with the ranking in it.
 */
export function drawSharedCanvas({ outcome }: { readonly outcome: string }): void {
  heard = true;
  const boards = [...shown],
    first = boards.filter(board => board.isSeen()).at(-1);
  for (const board of boards) board.draw(board === first, outcome === 'submitted');
}

/** What the ranking lies on, its box there, the pixels that this has on the screen, and how large one of them is there. */
function placeOf(game: Game, { in: part, ...given }: SharedCanvasOptions) {
  const whole = part === undefined ? game.screen : { x: 0, y: 0, width: part.area.width, height: part.area.height },
    { x = whole.x, y = whole.y } = given,
    { width = whole.x + whole.width - x, height = whole.y + whole.height - y } = given,
    // No phone makes a canvas that is much larger.
    density = Math.min(densityOf(game), 4096 / Math.max(width, height, 1)),
    [across, down] = [width, height].map(units => Math.max(0, Math.ceil(units * density - 0.01))) as [number, number];
  return { on: part ?? game.ui, x, y, width, height, pixels: [across, down] as const, pixel: 1 / density };
}
/** What there is to draw now; nothing while the part, or what holds it, is hidden or the canvas is empty. */
function boardOf(game: Game, canvas: Source, options: SharedCanvasOptions): Board | undefined {
  const { on, x, y, width, height, pixels, pixel } = placeOf(game, options),
    seen = standing(on);
  if (seen === undefined || Math.min(width, height, canvas.width, canvas.height) <= 0) return undefined;
  const above = (options.free ?? []).flatMap(one => {
      const { part, radius } = 'area' in one ? { part: one, radius: 0 } : one,
        { width, height } = part.area,
        at = standing(part)?.at;
      return at === undefined ? [] : [{ at, width, height, radius: Math.min(radius, width / 2, height / 2) }];
    }),
    // Pixel for pixel, or as large as it goes in the middle of its place while the canvas has another size.
    isExact = canvas.width === pixels[0] && canvas.height === pixels[1],
    unit = isExact ? pixel : Math.min(width / canvas.width, height / canvas.height),
    [wide, high] = [canvas.width * unit, canvas.height * unit],
    middle = (room: number): number => Math.max(0, room / 2);
  return { canvas, ...seen, box: [x + middle(width - wide), y + middle(height - high), wide, high], free: above };
}
/** Pixels of the canvas of the game to a unit of the stage, as they are now. */
function densityOf(game: Game): number {
  const { browser, canvas } = game,
    { stage, frame } = browser;
  // A game draws only after `setup`, and its canvas has no size of its own until then: an empty frame gives it one.
  if (browser.getStartupTiming().firstSubmitMs === undefined) {
    const { visible } = stage;
    stage.visible = false;
    try {
      browser.drawFrame(frame);
    } finally {
      stage.visible = visible;
    }
  }
  // The canvas is rounded up to whole pixels, so the usual ratios are tried before it is measured.
  const { width, height } = frame,
    measured = Math.min(canvas.width / width, canvas.height / height),
    fits = (ratio: number): boolean => Math.ceil(width * ratio) === canvas.width && Math.ceil(height * ratio) === canvas.height;
  return [Math.min(globalThis.devicePixelRatio, 2), Math.round(measured)].find(fits) ?? measured;
}
/** Where a node is on the stage, from its own units, and how strongly it is seen; nothing while it is not seen at all. */
function standing(part: DisplayObject): { readonly at: Matrix; readonly alpha: number } | undefined {
  if (part.isDisposed || (part as Partial<SharedCanvasPart>).isShown === false) return undefined;
  let alpha = 1;
  for (let node: DisplayObject | undefined = part; node !== undefined; node = node.parent) alpha *= node.visible ? node.alpha : 0;
  const [corner, right, below] = [part.localToGlobal(0, 0), part.localToGlobal(1, 0), part.localToGlobal(0, 1)],
    at = new Matrix(right.x - corner.x, right.y - corner.y, below.x - corner.x, below.y - corner.y, corner.x, corner.y);
  return alpha > 0 && at.a * at.d !== at.b * at.c ? { at, alpha } : undefined;
}
/** How much of the stage its canvas shows, across and down: all of it, and the rest of the last pixel. */
function reachOf(game: Game): readonly [across: number, down: number] {
  const { width, height } = game.browser.frame,
    density = densityOf(game),
    whole = (units: number): number => Math.ceil(units * density - 0.01) / density;
  return [whole(width), whole(height)];
}
/** Draws a board with the pen of a 2D canvas that counts in units of the stage. */
function paint(pen: CanvasRenderingContext2D, { canvas, box, at, free }: Board): void {
  const go = ({ a, b, c, d, tx, ty }: Matrix): void => pen.transform(a, b, c, d, tx, ty);
  for (const { at, width, height, radius } of free) {
    // Everywhere but in that part. Its outline runs the other way round than that of everywhere, so that no rule fills it.
    pen.beginPath();
    pen.rect(-1e5, -1e5, 2e5, 2e5);
    pen.save();
    go(at);
    pen.moveTo(radius, 0);
    pen.arcTo(0, 0, 0, height, radius);
    pen.arcTo(0, height, width, height, radius);
    pen.arcTo(width, height, width, 0, radius);
    pen.arcTo(width, 0, 0, 0, radius);
    pen.closePath();
    pen.restore();
    pen.clip('evenodd');
  }
  go(at);
  pen.drawImage(canvas, ...box);
}

/**
 * In the packages that Wing makes for WeChat and Douyin, the game draws on a canvas beside the screen, and the package copies
 * that to the canvas on the screen, the only one that the ranking may be drawn to. So it is drawn after each of those copies.
 */
function onScreen(game: Game, screen: HTMLCanvasElement, fail: (reason: unknown) => void): Painter {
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
 * Where the engine draws with WebGPU, as only browsers can, the engine shows a picture of the canvas over everything else and
 * is given a new one five times a second.
 */
function withEngine(game: Game, fail: (reason: unknown) => void): Painter {
  const copy = document.createElement('canvas'),
    pen = copy.getContext('2d', { willReadFrequently: true })!;
  let view: Bitmap | undefined,
    last: AssetLease<Texture> | undefined,
    due = 0,
    ended = false;
  const show = (art: AssetLease<Texture>): void => {
    if (ended) return art.release();
    if (view !== undefined) view.textureLease = art;
    else {
      view = game.browser.stage.addChild(new Bitmap(art));
      view.sharedMaterial = createSharedMaterial2D({ filter: 'linear-srgb', light: [1, 1, 1, 1], blend: 'normal' });
      // The next call of `draw` puts it in its place.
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
      const { a, b, c, d, tx, ty } = place;
      if (view !== undefined) {
        const degrees = (down: number, across: number): number => (Math.atan2(down, across) * 180) / Math.PI,
          [scaleX, scaleY, skewX, skewY] = [Math.hypot(a, b), Math.hypot(c, d), degrees(-c, d), degrees(b, a)];
        Object.assign(view, { x: tx, y: ty, scaleX, scaleY, skewX, skewY, alpha });
      }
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
  // How far outside of each part above it this is, in pixels: from half a pixel inside its edge to half a pixel outside, the
  // board begins.
  for (int i = 0; i < count; i++) {
    vec2 far = abs((into[i] * vec3(spot, 1.0)).xy) - shape[i].xy + shape[i].z;
    color *= clamp((length(max(far, 0.0)) + min(max(far.x, far.y), 0.0) - shape[i].z) * shape[i].w + 0.5, 0.0, 1.0);
  }
}`,
  columns = ({ a, b, c, d, tx, ty }: Matrix): number[] => [a, b, 0, c, d, 0, tx, ty, 1];
/** Where the engine draws with WebGL 2 on the canvas that is on the screen, the ranking is drawn there after each frame. */
function withWebGL(game: Game, most: number): Painter {
  const gl = game.canvas.getContext('webgl2')!;
  let made: ReturnType<typeof make> | undefined;
  return {
    draw(board) {
      if (board === undefined || gl.isContextLost()) return;
      const putBack = setUp(gl);
      try {
        // A context that was lost and has come back holds nothing that was made before.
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
 * Sets WebGL up to lay a canvas over the frame, and returns the function that puts everything back. The engine remembers how
 * it left WebGL: with any of that changed, its next frame would come out wrong.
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
