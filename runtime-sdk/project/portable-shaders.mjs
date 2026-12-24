// SPDX-License-Identifier: Apache-2.0
// The shaders of a game that its player has: each program of the engine under a number, with what the player says of it.
// A program is asked for when a frame first draws with it. Until the player has built it, and where it cannot, what it
// colours is drawn without it, so no frame waits.
import {SHADER_BLENDS} from '../scene/project-shaders.mjs';

const PENDING = 0, READY = 1, FAILED = 2;
// So many programs stay with the player. Beyond them those go that were not drawn for so many frames.
const KEPT = 64, UNSEEN = 300, NUMBERS = 65535;
const STAGES = ['compile', 'link', 'device'];

/** What a host has for the custom shaders of its game. */
export const SHADER_SERVICES = Object.freeze(['projectShaderVersion', 'shader2dLanguage', 'shader2d', 'shader2dState', 'shader2dLog', 'releaseShader2d']);

/** Whether a player draws custom shaders: it names the language that it builds, and takes, tells of and gives back programs. */
export function hasPlayerShaders(bridge) {
  return SHADER_SERVICES.every(name => typeof bridge?.[name] === 'function') && bridge.projectShaderVersion() >= 1;
}

/** `softened` tells of a page whether its opacities are those for linear light: see `wing-blend.mjs`. */
export function createPlayerShaders(bridge, signal, softened = () => false) {
  const language = bridge.shader2dLanguage(), programs = new Map(), numbers = new Set();
  let turn = 0, last = 0, isOff = false, onRefused;

  /** Not every player knows which function is wrong, for a driver often does not say. Then there is no `part`. */
  function fail(entry, {stage = 'compile', part, log = '', line} = {}) {
    if (entry.state === FAILED) return 0;
    entry.state = FAILED;
    entry.shader.report(host, Object.freeze({stage:STAGES.includes(stage) ? stage : 'compile', target:language,
      ...((part === 'vertex' || part === 'fragment') && {part}), log:String(log), ...(Number.isInteger(line) && line > 0 && {line})}));
    return 0;
  }
  function numberOf() {
    for (let i = 0; i < NUMBERS; i++) {
      last = last % NUMBERS + 1;
      if (!numbers.has(last)) return last;
    }
    return 0;
  }
  /** Gives the player the program. One whose text is not printed in its language yet has it printed first. */
  function register(entry) {
    const {shader} = entry, fragment = shader.text(language), vertex = shader.vertex ? shader.text(language, 'vertex') : undefined;
    if (fragment === undefined || (shader.vertex && vertex === undefined)) {
      // It settles without an error, and whether it was of use the next look tells.
      if (entry.printing === undefined) entry.printing = shader.prepare(language).then(() => { entry.isPrinted = true; });
      else if (entry.isPrinted) fail(entry, {log:'This source cannot be said in ' + language});
      return entry.printing;
    }
    const number = numberOf(), {id, name, drawing, alpha, appliesTint, rowVectors, usesTime, usesLocal, usesScreen, reach, grid, textures} = shader;
    const said = JSON.stringify({id, name, drawing, alpha, appliesTint, rowVectors, usesTime, usesLocal:usesLocal || shader.vertex, usesScreen,
      reach, grid, textures:textures.map(({kind, wrap, filter}) => ({kind, wrap, filter})), fragment:fragment.text, bridge:fragment.bridge,
      ...(vertex && {vertex:vertex.text, vertexBridge:vertex.bridge})});
    if (number === 0 || bridge.shader2d(number, said) !== true) return void fail(entry, {stage:'device', log:'The player takes no more shaders'});
    numbers.add(entry.number = number);
    if (programs.size > KEPT) for (const [id, old] of programs) if (turn - old.used > UNSEEN) forget(id, old);
  }
  function forget(id, entry) {
    programs.delete(id);
    if (entry.number === 0) return;
    numbers.delete(entry.number);
    bridge.releaseShader2d(entry.number);
  }
  /** What the player says of a program with one of its blends. It is asked once in a frame, and no more once it is ready. */
  function look(shader, blend) {
    let entry = programs.get(shader.id);
    if (entry === undefined) programs.set(shader.id, entry = {shader, number:0, state:PENDING, blends:new Map(), used:turn, asked:new Map()});
    // Another object of the same source may be the one that has listeners now.
    entry.shader = shader;
    entry.used = turn;
    if (entry.state === FAILED) return entry;
    if (entry.number === 0 && entry.asked.get('text') !== turn) {
      entry.asked.set('text', turn);
      register(entry);
    }
    if (entry.number === 0 || entry.blends.get(blend) === READY || entry.asked.get(blend) === turn) return entry;
    entry.asked.set(blend, turn);
    const state = bridge.shader2dState(entry.number, blend);
    if (state === FAILED) {
      let said;
      try { said = JSON.parse(bridge.shader2dLog(entry.number)); } catch { /* The program failed, whatever is said of it. */ }
      fail(entry, said ?? {});
    } else if (state === READY) {
      entry.blends.set(blend, READY);
      if (entry.state !== READY) {
        entry.state = READY;
        shader.compiled(host);
      }
    }
    return entry;
  }
  const programsOf = {
    /** The number under which the player has a program ready for this blend, or 0. */
    number(shader, blend, isFilter) {
      if (isOff) {
        programsOf.refused(shader, 'surface');
        return 0;
      }
      if ((shader.drawing === 'offscreen') !== isFilter) return 0;
      const entry = look(shader, blend);
      return entry.state !== FAILED && entry.blends.get(blend) === READY ? entry.number : 0;
    },
    softened,
    refused(shader, reason) { onRefused?.(reason, shader.name); }
  };
  /** What compiled a program is told by, and what a game has its shaders compiled with before it shows them. */
  const host = {
    async prepareShaders2D(shaders) {
      for (const shader of shaders) {
        const blend = shader.drawing === 'offscreen' ? SHADER_BLENDS.filter : SHADER_BLENDS.normal;
        for (;;) {
          if (signal.aborted) return;
          turn++;
          const entry = look(shader, blend);
          if (entry.state === FAILED || entry.blends.get(blend) === READY) break;
          if (entry.number === 0 && !entry.isPrinted) await entry.printing;
          else await new Promise(resolve => setTimeout(resolve, 4));
        }
      }
    },
    /** Hears why a frame draws something without its shader: `parameters`, `programs`, `corners`, `picture` or `surface`. */
    set onRefused(listener) { onRefused = listener; }
  };
  return {
    host, programs:programsOf,
    /** Begins a frame. `isPlain` tells that its surface has no custom shaders: its draws are plain ones. */
    begin(isPlain) {
      turn++;
      isOff = isPlain;
    },
    clear() {
      for (const [id, entry] of programs) forget(id, entry);
      onRefused = undefined;
    }
  };
}
