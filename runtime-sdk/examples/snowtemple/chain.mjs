// SPDX-License-Identifier: Apache-2.0
import { Mesh3D, createBoxGeometry3D, createStandardMaterial3D } from '@egret/engine/world3d';
import { createFigure, foePose, pose } from './original/figures.mjs';
import { BONES, YARD_BONES } from './original/rig.mjs';
import { BOONS } from './original/rules/boons.mjs';
import { bodyParts } from './original/body.mjs';
import { equipment } from './original/equipment.mjs';
import { WIDTH, HEIGHT, DT, createActorStage, paletteHash, poseLinChong, poseRate } from './actors.mjs';
import { createEncounters } from './encounters.mjs';

export const controls = [
  ['Restart', 384, 26, 150], ['Single thrust', 192, 398, 180],
  ['Stand', 384, 398, 140], ['Fight party', 576, 398, 180]
];
const messages = ['Ready', 'Party 1', 'Choose a lesson', 'Party 2', 'Defeat', 'Yard cleared'];
const kinds = ['hero', 'blade', 'bow', 'shield'];
const weapons = ['spear', 'spearEdge', 'sabre', 'sabreEdge', 'short', 'shortEdge', 'rattan', 'longbow'];
const troop = (game, foe) => foe !== game.boss;

export async function openScene({ glb, bytes, shield, yardSave }, temple) {
  const parts = {}, gear = {}, figures = new Map(), arrows = new Map();
  const run = createEncounters({ throughGate: Boolean(temple), initialRound: yardSave?.saved?.round, onControl: yardSave?.control }), { scene, camera } = createActorStage({ defaultLights: !temple?.createLighting });
  let lighting;
  const arrow = createBoxGeometry3D({ width: 0.045, height: 0.045, depth: 0.85 });
  const arrowMaterial = createStandardMaterial3D({ color: 0xf1d7a5 });
  const floor = createBoxGeometry3D({ width: 38, height: 0.06, depth: temple ? 92 : 62 });
  const floorMaterial = createStandardMaterial3D({ color: 0x647480, roughness: 1 });
  if (!temple?.createLighting) scene.addChild(new Mesh3D(floor, floorMaterial)).setPosition(0, -0.045, temple ? 0 : 13);
  const gateway = temple?.createGateway(scene);
  const visibleFoe = (game, foe) => troop(game, foe) || (temple && ['gate', 'boss', 'done'].includes(game.stage));
  const travels = new Map();
  let awaitingCommand = false;
  let pending = 0, paused = false, poseSequence = 0, sampledTick = -1, heroHash;
  const heroKey = 'lin';
  const hidden = new Set(), pendingJobs = new Set();
  let pendingShield, preparedShield, shieldGroup, queuedCommand, loadError, lastRound;
  let retiredActors = 0, cancelledLoads = 0;
  // A live actor owns its pose and material instances. Models and weapon
  // geometry remain shared between all actors of that role.
  function bind(key, actor, kind) {
    if (figures.has(key)) return figures.get(key);
    const figure = createFigure(kind, gear, 'low', parts[kind]);
    if (kind === 'hero') figure.metal.emissive.set([0.45, 0.75, 1]);
    figures.set(key, figure);
    travels.set(key, { x: actor.x, z: actor.z, distance: 0 });
    scene.addChild(figure.root);
    return figure;
  }
  function travel(key, actor) {
    const track = travels.get(key);
    track.distance += Math.hypot(actor.x - track.x, actor.z - track.z);
    track.x = actor.x; track.z = actor.z;
    return track.distance;
  }
  function clearRound() {
    for (const figure of figures.values()) figure.dispose();
    for (const mesh of arrows.values()) mesh.removeFromParent();
    arrows.clear(); figures.clear(); travels.clear(); hidden.clear();
    sampledTick = -1; pending = 0; lighting?.reset();
  }
  function releaseShield() {
    if (pendingShield) { pendingShield.abort(); pendingShield=undefined; cancelledLoads++; }
    if (preparedShield) { preparedShield.group.dispose(); preparedShield=undefined; }
    queuedCommand=loadError=undefined;
    if (!shieldGroup) return;
    delete parts.shield;
    for (const name of Object.keys(shieldGroup.gear)) delete gear[name];
    shieldGroup.dispose();
    shieldGroup=undefined;
  }
  function commitShield(group,pick) {
    try {
      parts.shield = bodyParts(group.model.scene,YARD_BONES);
      Object.assign(gear, group.gear);
      shieldGroup = group;
      group.publish();
      next(pick);
      if (queuedCommand !== undefined) run.command(queuedCommand);
    } catch (error) {
      delete parts.shield;
      for (const name of Object.keys(group.gear)) delete gear[name];
      shieldGroup = undefined;
      group.dispose();
      loadError = error;
    } finally { queuedCommand=undefined; }
  }
  function prepareShield(pick) {
    const controller = new AbortController();
    pendingShield = controller;
    loadError = undefined;
    const job = shield.load(controller.signal).then(group => {
      if (controller.signal.aborted || pendingShield !== controller) { group.dispose(); return; }
      if (paused) preparedShield = {group,pick};
      else commitShield(group,pick);
    }).catch(error => {
      if (!controller.signal.aborted) { loadError = error; queuedCommand=undefined; }
    }).finally(() => {
      if (pendingShield === controller) pendingShield = undefined;
      pendingJobs.delete(job);
    });
    pendingJobs.add(job);
  }
  function close() {
    clearRound(); releaseShield(); scene.removeChildren();
    for (const geometry of Object.values(gear)) geometry.dispose();
    gateway?.close(); lighting?.close();
    floor.dispose(); floorMaterial.dispose(); arrow.dispose(); arrowMaterial.dispose();
  }
  function updateView(events = []) {
    const g = run.game, h = g.hero;
    poseLinChong(bind(heroKey, h, 'hero'), g, travel(heroKey, h), true);
    gateway?.update(g.bars);
    lighting?.update(g, events, run.tick ? DT : 0);
    for (const f of g.foes) {
      if (!visibleFoe(g, f) || hidden.has(f.id)) continue;
      const figure = bind(f.id, f, f.kind);
      const [target, rate] = foePose(f, g.time, travel(f.id, f), figure.gait, DT);
      if (shield) {
        // Match the chapter view: the dead remain in its roster. Their fall
        // stays visible until they have sunk completely below the terrain.
        figure.sink = f.state === 'dead' && f.t > 2.6 ? Math.min(1.4,figure.sink+DT*0.5) : 0;
        if (figure.sink >= 1.4) {
          figure.dispose(); figures.delete(f.id); travels.delete(f.id);
          hidden.add(f.id); retiredActors++;
          continue;
        }
      }
      figure.root.setPosition(f.x, -figure.sink, f.z).setRotation(0, f.face, 0);
      pose(figure, target, poseRate(f, rate, true), DT);
      if (events.some(e => e.type === 'hit' && e.id === f.id)) figure.flash = 1;
      figure.flash = Math.max(0, figure.flash - DT * 7);
      const [r, green, b] = figure.look.fill;
      figure.tintBody(r + figure.flash, green + figure.flash * 0.9, b + figure.flash * 0.8);
    }
    for (const shot of g.shots) {
      if (!arrows.has(shot.id)) arrows.set(shot.id, scene.addChild(new Mesh3D(arrow, arrowMaterial)));
      arrows.get(shot.id).setPosition(shot.x, 1.15, shot.z).setRotation(0, shot.face, 0);
    }
    for (const [id, mesh] of arrows) {
      if (!g.shots.some(shot => shot.id === id)) { mesh.removeFromParent(); arrows.delete(id); }
    }
    // Keep an opponent entering from either side visible. On the long approach
    // the camera follows Lin Chong instead of making both parties tiny.
    if (temple?.frameMeet(camera, g)) return;
    const active = g.foes.filter(f => visibleFoe(g, f) && f.state !== 'dead' && Math.hypot(f.x - h.x, f.z - h.z) <= 20);
    let minX=h.x,maxX=h.x,minZ=h.z,maxZ=h.z;
    for(const f of active){minX=Math.min(minX,f.x);maxX=Math.max(maxX,f.x);minZ=Math.min(minZ,f.z);maxZ=Math.max(maxZ,f.z);}
    const x=(minX+maxX)/2,z=(minZ+maxZ)/2,span=Math.max(6,(maxX-minX)*1.05,(maxZ-minZ)*1.7);
    camera.setPosition(x + span * 0.40, span * 0.85 + 1.2, z + span * 1.25).lookAt(x, 0.75, z);
  }
  function next(pick) {
    const events = run.advance(pick);
    if (!events) return;
    updateView(events);
    yardSave?.step(run, events);
  }
  function update(dt) {
    if (awaitingCommand || paused || pendingShield || lighting?.held(run.tick) || !['fighting','settling'].includes(run.phase)) return;
    pending += Math.max(0, Math.min(0.1,dt));
    while (pending >= DT && !lighting?.held(run.tick) && ['fighting','settling'].includes(run.phase)) { next(); pending -= DT; }
    if (lighting?.held(run.tick)) pending = 0;
    if (!['fighting','settling'].includes(run.phase)) pending = 0;
  }
  function input({ type, x, y }) {
    if (paused || type !== 'down' || x < 0 || x >= WIDTH || y < 0 || y >= HEIGHT) return;
    if (lighting?.diagnostic(x, y, run)) return;
    if (Math.abs(x-384) <= 75 && Math.abs(y-26) <= 18) {
      if (shield) lastRound=state();
      awaitingCommand = false;
      yardSave?.restart();
      clearRound(); releaseShield(); run.reset(); updateView(); return;
    }
    const button = controls.slice(1).findIndex(([,cx,cy,width]) => Math.abs(cx-x) <= width/2 && Math.abs(cy-y) <= 18);
    if (button >= 0) {
      awaitingCommand = false;
      activate(button);
    }
  }
  function activate(button) {
    if (pendingShield || preparedShield) { queuedCommand=button; return; }
    if (run.phase === 'choice' && shield && !shieldGroup) prepareShield(button);
    else if (run.phase === 'choice') next(button);
    else run.command(button);
  }
  function checkpoint() {
    const g=run.game, foe=run.target() ?? g.foes.filter(f=>troop(g,f)).at(-1);
    return {tick:run.tick, round:run.round, awaitingCommand, phase:run.phase, party:g.party, heroHp:g.hero.hp, lesson:g.boons[0], enemyHp:foe?.hp??0,
      loading:Boolean(pendingShield || preparedShield), stagedShield:Boolean(preparedShield), loadError:loadError?.message, liveActors:figures.size, retiredActors,cancelledLoads,
      message:loadError ? 'Retry lesson' : pendingShield || preparedShield ? 'Loading shield' : run.caption(), choices:g.choice?.options};
  }
  function state() {
    const g = run.game, h = g.hero, foes = g.foes.filter(f => troop(g, f));
    const foe = (temple && g.stage === 'boss' ? g.boss : run.target()) ?? foes[foes.length - 1];
    const encounter = run.state();
    const caption = temple?.caption(g, encounter);
    if (caption) encounter.message = caption;
    if (sampledTick !== run.tick) { heroHash=paletteHash(figures.get(heroKey),poseSequence++);sampledTick=run.tick; }
    return { mode:temple ? 'temple-gate' : 'encounters', tick:run.tick, paused, ...(lighting ? { lighting: lighting.state() } : {}),
      hero:{x:h.x,z:h.z,hp:h.hp,state:h.state,paletteHash:heroHash,stamina:h.stamina,will:h.will,gourd:h.gourd},
      enemy:{id:foe.id,kind:foe.kind,x:foe.x,z:foe.z,hp:foe.hp,state:foe.state},
      encounter };
  }
  try {
    for (const [i,kind] of (temple ? [...kinds, 'lu'] : kinds).entries()) {
      if (shield && kind==='shield') continue;
      const model = await glb(kind + '-low.glb',200+i*8);
      parts[kind] = bodyParts(model.scene, kind === 'hero' || kind === 'lu' ? BONES : YARD_BONES);
    }
    for (const name of (temple ? [...weapons, 'glaive', 'glaiveEdge'] : weapons)) {
      if (shield && shield.weapons.includes(name)) continue;
      gear[name] = equipment(name,await bytes(name+'.bin'));
    }
    if (temple?.createLighting) lighting = await temple.createLighting(scene, bytes);
    camera.far = 100;
    camera.updateProjectionMatrix();
    updateView();
    if (yardSave?.saved) {
      // Restore through the same scene actions, including the shield load and all actor poses.
      // The save store already replayed the rules and checked the exact second-party boundary.
      const saved = yardSave.saved;
      async function advanceTo(tick) {
        while (run.tick < tick) {
          next();
          if (run.tick % 180 === 0) await yardSave.yieldTurn();
        }
      }
      for (const [at, button] of saved.inputs) {
        await advanceTo(at);
        activate(button);
        if (pendingJobs.size) await Promise.all([...pendingJobs]);
        if (loadError) throw loadError;
      }
      await advanceTo(saved.tick);
      awaitingCommand = true;
    }
    return { scene, camera, input, update, state, close, checkpoint, get lastRound(){return lastRound;},
      settle:()=>Promise.all([...pendingJobs]),shadows: lighting?.shadows, probeControls: lighting?.controls, messages:temple ? [...messages, ...temple.messages] : messages, choiceLabels:Object.values(BOONS).map(b=>b.name),
      pause(){paused=true;pending=0;}, resume(){
        paused=false;pending=0;
        if (preparedShield) {
          const {group,pick}=preparedShield;
          preparedShield=undefined;
          commitShield(group,pick);
        }
      } };
  } catch(error) { close(); throw error; }
}
