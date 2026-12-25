// SPDX-License-Identifier: Apache-2.0
/**
 * Custom 2D shaders on the workbench's stage: swaps the source of a shader while the game runs, changes its values, puts
 * it on an object and tells what drawing it takes. The messages are written down in `server/shader-check.mjs`.
 *
 * The stage serves a game's modules with each shader, material and filter told to `globalThis.__WING_SHADERS__.made`
 * (`stageShaderModule`). An exported game has none of this.
 *
 * What is wrong with a shader is told by `shader-state` alone. It is never an error of the game: that would ask an agent
 * to repair the game and spend the user's credit.
 */
export function installWingShaders({
  projectId,
  post,
  /** Lets a preview that draws slowly rest while the server is asked, and answers with what wakes it again. */
  rest = () => () => {},
  controller = () => globalThis.__wingController,
  fetch = globalThis.fetch.bind(globalThis)
}) {
  /** By key (`src/shaders/<name>.ts`): the shader of the game, the shape it was loaded with, and what is known of it. */
  const shaders = new Map();
  /** Materials and filters of the game, held weakly: the game ends them. */
  let uses = [];
  /** Values set from the workbench since the stage started. A material made later takes them over too. */
  const live = new Map();
  const defaults = new Map();
  const turns = new Map();
  const applying = new Map();
  let compileMs = 0,
    watched;

  const usesOf = shader =>
    (uses = uses.filter(one => one.deref() !== undefined)).map(one => one.deref()).filter(one => one.shader === shader);
  function setValue(owner, name, value) {
    try {
      owner.uniforms[name] = value;
      return true;
    } catch {
      return false;
    }
  }
  /** A paused game draws again, so that a change is seen at once. */
  function redraw() {
    const game = controller()?.runtime?.rawGame;
    try {
      (game?.browser ?? game)?.invalidate?.();
    } catch {}
  }

  const studio = {
    /**
     * Makes a shader of the game. One whose declaration the engine refuses is told as a mistake of the shader, and a
     * plain one with the names that are right stands in: the game starts and draws as if it had none.
     */
    declare(make, options, file, what, shape) {
      try {
        return studio.made(make(options), file, what, shape);
      } catch {
        void check(file).then(
          item => post('shader-state', { path: file, state: 'failed', problems: item.problems, compileMs: 0 }),
          () => {}
        );
        // Its shape matches no other, so the repaired one asks for a fresh start of the stage.
        return studio.made(make(plain(make, options)), file, what, 'refused');
      }
    },
    made(object, file, what, shape) {
      if (object === null || typeof object !== 'object') return object;
      if (what === 'createShaderMaterial2D' || what === 'createShaderFilter2D') {
        uses.push(new WeakRef(object));
        const key = [...shaders].find(([, one]) => one.shader === object.shader)?.[0];
        for (const [name, value] of Object.entries(live.get(key) ?? {})) setValue(object, name, value);
      } else {
        const key = shaders.has(file) && shaders.get(file).what !== what ? `${file}#${what}` : file;
        shaders.set(key, { shader: object, what, shape });
      }
      return object;
    },
    /** The shader of a key for an object that wears it: the game's own, or one made from the saved file. */
    async shaderOf(key) {
      const item = await check(key);
      if (!item?.stage) throw Object.assign(new Error('The shader has a mistake'), { problems: item?.problems ?? [] });
      let known = shaders.get(key);
      if (known === undefined) {
        const engine = controller()?.kit;
        const { lines: _lines, ...options } = item.stage;
        const uniforms = Object.fromEntries(
          Object.entries(options.uniforms).map(([name, one]) => [
            name,
            { ...one, value: item.params.find(param => param.name === name)?.value ?? one.value }
          ])
        );
        shaders.set(key, (known = { shader: engine.createShader2D({ ...options, uniforms }), shape: item.shape }));
      }
      return { shader: known.shader, textures: item.textures, kind: item.kind };
    },
    handles: type =>
      ['shader-source', 'shader-params', 'shader-apply', 'shader-stats', 'shader-picture'].includes(type),
    async handle(message) {
      if (message.type === 'shader-source') await replace(message);
      else if (message.type === 'shader-params') change(message);
      else if (message.type === 'shader-apply') await apply(message);
      else if (message.type === 'shader-picture') await samplePicture(message);
      else post('shader-stats', stats());
    }
  };
  globalThis.__WING_SHADERS__ = studio;
  return studio;

  /** What stands in for a refused declaration: each parameter and picture that is right by itself, and no effect. */
  function plain(make, options) {
    const made = { name: 'plain', fragment: 'vec4 customFragment(vec4 color, vec2 uv) { return color; }' };
    for (const field of ['uniforms', 'textures'])
      for (const [name, one] of Object.entries(options?.[field] ?? {})) {
        const more = { ...made, [field]: { ...made[field], [name]: one } };
        try {
          make(more);
          made[field] = more[field];
        } catch {}
      }
    return made;
  }
  async function check(key, source) {
    const [path, name] = key.split('#');
    const wake = rest();
    let reply, item;
    try {
      reply = await fetch(`/games-live/${encodeURIComponent(projectId)}/shader-check`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path, ...(source === undefined ? {} : { source }) })
      });
      item = await reply.json();
    } finally {
      wake();
    }
    if (!reply.ok) throw new Error(item?.error?.message ?? item?.message ?? item?.error ?? `HTTP ${reply.status}`);
    return name === undefined ? item : ((item.items ?? []).find(one => one.key === key) ?? item);
  }
  function unknown(path, text) {
    return {
      path: String(path).split('#')[0],
      line: 1,
      column: 1,
      severity: 'error',
      code: 'SHADER_STAGE',
      message: { en: text, zh: text }
    };
  }

  /** `path` is a file; every shader in it is swapped. */
  async function replace({ path, source, requestId }) {
    const turn = (turns.get(path) ?? 0) + 1;
    turns.set(path, turn);
    const started = performance.now();
    const say = (state, problems, more = {}) => {
      // A later version of the same file has its own answer.
      if (turns.get(path) !== turn) return;
      compileMs = performance.now() - started;
      post('shader-state', {
        path,
        state,
        problems,
        compileMs: Math.round(compileMs * 10) / 10,
        ...(requestId === undefined ? {} : { requestId }),
        ...more
      });
    };
    say('compiling', []);
    let item;
    try {
      item = await check(path, String(source));
    } catch (error) {
      return say('failed', [unknown(path, String(error?.message ?? error))], { kept: true });
    }
    if (turns.get(path) !== turn) return;
    const items = item.items ?? [item];
    const problems = items.flatMap(one => one.problems);
    if (items.some(one => !one.stage)) return say('failed', problems, { kept: true });
    const pairs = items.map(one => ({ one, known: shaders.get(one.key) })).filter(({ known }) => known !== undefined);
    if (pairs.length === 0) return say('ready', problems, { unused: true });
    if (pairs.some(({ one, known }) => known.shape !== undefined && known.shape !== one.shape))
      return say('ready', problems, { kept: true, reload: true });
    for (const { one, known } of pairs) {
      const failed = await swap(one, known, path);
      if (turns.get(path) !== turn) return;
      if (failed) return say('failed', failed, { kept: true });
    }
    redraw();
    say('ready', problems);
  }
  /** Gives a shader of the game its new functions, and answers with the problems if it kept the ones before. */
  async function swap(item, known, path) {
    const { fragment, vertex, lines } = item.stage;
    let report;
    try {
      report = await known.shader.replaceSource({
        ...(fragment === undefined ? {} : { fragment }),
        ...(vertex === undefined ? {} : { vertex })
      });
    } catch (error) {
      return [unknown(path, String(error?.cause?.message ?? error?.message ?? error))];
    }
    if (report.state === 'failed') {
      // The check found nothing: these are the words of this computer's graphics driver.
      return report.messages.map(one => {
        const [line, column, file = path] = lines[one.part]?.[Math.max(0, one.line - 1)] ?? [1, 1];
        const text = [one.text, one.fix].filter(Boolean).join(' ');
        return { ...unknown(file, text), line, column: column + Math.max(0, one.column - 1), code: one.code };
      });
    }
    // A default that was edited shows on the materials that still have the one before.
    const before = defaults.get(item.key) ?? {};
    defaults.set(item.key, Object.fromEntries(item.params.map(one => [one.name, one.value])));
    for (const { name, value } of item.params) {
      if (JSON.stringify(before[name] ?? known.shader.uniforms[name]?.value) === JSON.stringify(value)) continue;
      for (const owner of usesOf(known.shader)) setValue(owner, name, value);
    }
    return null;
  }

  function change({ path, object, values }) {
    if (values === null || typeof values !== 'object') return;
    if (object !== undefined && object !== null) {
      controller()?.tuneEntityShader(object, values);
    } else {
      live.set(path, { ...live.get(path), ...values });
      const known = shaders.get(path);
      if (known)
        for (const owner of usesOf(known.shader))
          for (const [name, value] of Object.entries(values)) setValue(owner, name, value);
    }
    redraw();
  }

  /**
   * `at` is a point of the stage page, for a shader dropped there: the object under it wears it. `place` comes back from
   * a panel that asks once more because its stage started anew.
   */
  async function apply({ requestId, path, object: given, at, values, textures, place }) {
    const found = given === undefined && at ? controller()?.pickEntity(at.x, at.y) : undefined;
    const object = given ?? found?.id;
    const about = { ...(found ? { label: found.label } : {}), place: controller()?.shaderPlace?.(object) };
    // Reading and compiling the shader may take a while. The panel knows at once that the stage is at it.
    post('shader-applying', { requestId, path, object, ...about });
    const answer = (ok, problems = [], lasts = ok, seen = true) =>
      post('shader-applied', { requestId, path, object, ...about, ok, problems, pictures: true, lasts, seen });
    // Keep the layout in edit order even when the first shader needs to load pictures.
    // Each object has its own queue. A failed edit must let the next one run.
    const previous = applying.get(object) ?? Promise.resolve();
    const current = previous.then(commit);
    applying.set(object, current);
    try {
      await current;
    } finally {
      if (applying.get(object) === current) applying.delete(object);
    }
    async function commit() {
      try {
        const { layout, lasts, seen } = await controller().setEntityShader(
          object,
          path ?? null,
          values,
          textures,
          place
        );
        redraw();
        answer(true, [], lasts, seen);
        post('layout-updated', { layout });
      } catch (error) {
        answer(
          false,
          error?.problems ?? [unknown(path ?? '', String(error?.cause?.message ?? error?.message ?? error))]
        );
      }
    }
  }

  // Only the stage can read its project's pictures. Reply on a private port with bounded
  // pixels, never the asset bytes, a readable URL or a drawing context of the game.
  async function samplePicture({ requestId, port, url }) {
    if (!(port instanceof MessagePort)) return;
    let objectUrl;
    try {
      const prefix = '/games-live/' + encodeURIComponent(projectId) + '/assets/';
      // Match the complete registered URL, then read only the local file without cache parameters.
      if (typeof url !== 'string' || !Object.values(controller()?.wing?.slots ?? {}).includes(url)) throw Error();
      const file = url.split('?', 1)[0];
      if (
        !file.startsWith(prefix) ||
        !/\.(png|jpe?g|webp|svg)$/i.test(file) ||
        file
          .slice(prefix.length)
          .split('/')
          .some(part => !part || part === '.' || part === '..' || /[\\%?#\x00-\x1f]/.test(part))
      )
        throw Error();
      const response = await fetch(file, { mode: 'same-origin', redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw Error();
      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.byteLength;
        if (bytes > 8 * 1024 * 1024) throw Error();
        chunks.push(chunk);
      }
      const image = new Image();
      objectUrl = URL.createObjectURL(new Blob(chunks, { type: response.headers.get('Content-Type') }));
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = objectUrl;
      });
      const { naturalWidth: w, naturalHeight: h } = image;
      if (!w || !h || Math.max(w, h) > 8192 || w * h > 16777216) throw Error();
      const scale = Math.min(1, 512 / Math.max(w, h));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const { width, height } = canvas;
      const context = canvas.getContext('2d');
      context.drawImage(image, 0, 0, width, height);
      const pixels = context.getImageData(0, 0, width, height).data.buffer;
      port.postMessage({ requestId, width, height, pixels }, [pixels]);
    } catch {
      port.postMessage({ requestId });
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      port.close();
    }
  }

  function stats() {
    const ctrl = controller(),
      game = ctrl?.runtime?.rawGame,
      host = (game?.browser ?? game?.app?.browser ?? game)?.host;
    let draws = 0,
      batches,
      known;
    try {
      draws = host?.getFrameDrawCalls?.() ?? 0;
      known = host?.getSharedStatus?.().resources?.shaders;
      // Asked for once: from then on the Host counts the batches of each frame.
      if (host && watched?.host !== host) watched = { host, read: host.observeSharedPreparation?.() };
      batches = watched?.read?.()?.batches ?? draws;
    } catch {}
    return {
      draws,
      // Batches of 2D objects; draws hold the passes of effects as well.
      batches: batches ?? draws,
      programs: known?.programs ?? 0,
      compiling: known?.compiling ?? 0,
      refused: known?.refused ?? 0,
      screenCopies: known?.screenCopies ?? 0,
      screenCopiesSkipped: known?.screenCopiesSkipped ?? 0,
      compileMs: Math.round(compileMs * 10) / 10
    };
  }
}
