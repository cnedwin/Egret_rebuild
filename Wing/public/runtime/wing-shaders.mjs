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
    handles: type => ['shader-source', 'shader-params', 'shader-apply', 'shader-stats'].includes(type),
    async handle(message) {
      if (message.type === 'shader-source') await replace(message);
      else if (message.type === 'shader-params') change(message);
      else if (message.type === 'shader-apply') await apply(message);
      else post('shader-stats', stats());
    }
  };
  globalThis.__WING_SHADERS__ = studio;
  return studio;

  async function check(key, source) {
    const [path, name] = key.split('#');
    const reply = await fetch(`/games-live/${encodeURIComponent(projectId)}/shader-check`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ path, ...(source === undefined ? {} : { source }) })
    });
    const item = await reply.json();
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
    if (!item.stage) return say('failed', item.problems, { kept: true });
    const known = shaders.get(path);
    if (known === undefined) return say('ready', item.problems, { unused: true });
    if (known.shape !== undefined && known.shape !== item.shape)
      return say('ready', item.problems, { kept: true, reload: true });
    const { fragment, vertex, lines } = item.stage;
    let report;
    try {
      report = await known.shader.replaceSource({
        ...(fragment === undefined ? {} : { fragment }),
        ...(vertex === undefined ? {} : { vertex })
      });
    } catch (error) {
      return say('failed', [unknown(path, String(error?.cause?.message ?? error?.message ?? error))], { kept: true });
    }
    if (turns.get(path) !== turn) return;
    if (report.state === 'failed') {
      // The check found nothing: these are the words of this computer's graphics driver.
      const problems = report.messages.map(one => {
        const [line, column, file = path] = lines[one.part]?.[Math.max(0, one.line - 1)] ?? [1, 1];
        const text = [one.text, one.fix].filter(Boolean).join(' ');
        return { ...unknown(file, text), line, column: column + Math.max(0, one.column - 1), code: one.code };
      });
      return say('failed', problems, { kept: true });
    }
    // A default that was edited shows on the materials that still have the one before.
    const before = defaults.get(path) ?? {};
    defaults.set(path, Object.fromEntries(item.params.map(one => [one.name, one.value])));
    for (const { name, value } of item.params) {
      if (JSON.stringify(before[name] ?? known.shader.uniforms[name]?.value) === JSON.stringify(value)) continue;
      for (const owner of usesOf(known.shader)) setValue(owner, name, value);
    }
    redraw();
    say('ready', item.problems);
  }

  function change({ path, object, values }) {
    if (values === null || typeof values !== 'object') return;
    if (object !== undefined && object !== null) {
      const node = controller()?.nodeOf(object);
      for (const [name, value] of Object.entries(values))
        try {
          node?.setShaderParameter(name, value);
        } catch {}
    } else {
      live.set(path, { ...live.get(path), ...values });
      const known = shaders.get(path);
      if (known)
        for (const owner of usesOf(known.shader))
          for (const [name, value] of Object.entries(values)) setValue(owner, name, value);
    }
    redraw();
  }

  /** `at` is a point of the stage page, for a shader dropped there: the object under it wears it. */
  async function apply({ path, object: given, at, values, textures }) {
    const object = given ?? (at ? controller()?.pickEntity(at.x, at.y)?.id : undefined);
    const answer = (ok, problems = []) => post('shader-applied', { path, object, ok, problems, pictures: true });
    try {
      const layout = await controller().setEntityShader(object, path ?? null, values, textures);
      redraw();
      answer(true);
      post('layout-updated', { layout });
    } catch (error) {
      answer(false, error?.problems ?? [unknown(path ?? '', String(error?.cause?.message ?? error?.message ?? error))]);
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
