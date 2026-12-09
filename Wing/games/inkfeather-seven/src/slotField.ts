import {
  frustumIntersectsSphere, InstancedMesh3D, mat4Compose, mat4Multiply, Mesh3D, quatFromEuler,
  type Play3DGame, type PlayThing3D
} from '@egret/3d';
import type { WingContext } from '@egret/wing/runtime';
import { InstanceRows } from './instanceRows.ts';

type Game = Play3DGame;
type Wing = WingContext<Game>;
type Move = 'hit' | 'attack' | 'die' | 'idle';
const degrees = 180 / Math.PI;
const pageSize = 256;

/** Factory models are rigid shared kit meshes. Each slot material is drawn in
 * pages of 256; a body with several materials still has exactly one row/ID.
 * An assigned Wing model may have a skeleton and animation clips. Its own
 * per-entity slot then supplies both the drawing and the action player. */
export function slotField(g: Game, w: Wing, slot: string, make: () => PlayThing3D, alwaysActor = false) {
  const rows = new InstanceRows();
  const actors = new Map<number, PlayThing3D>();
  const free: PlayThing3D[] = [];
  const actorShadows = new WeakMap<PlayThing3D, { casters: Mesh3D[]; enabled: boolean }>();
  const parts: { mesh: Mesh3D; bind: Float32Array; identity: boolean; pages: InstancedMesh3D[] }[] = [];
  const pos = [0, 0, 0], quaternion = [0, 0, 0, 1], scale = [1, 1, 1];
  const modelMatrix = new Float32Array(16), partMatrix = new Float32Array(16);
  const sphere = [0, 0, 0, 0];
  const localCentre = [0, 0, 0];
  // A creator can supply either the named slot or its family model.
  const parentSlots = slot.split('-').slice(0, -1).map((_, i, names) => names.slice(0, i + 1).join('-'));
  let actorMode = alwaysActor, batches = 0, visibleActors = 0;
  let prototype: PlayThing3D | undefined;
  let radius = 0;

  function readFactory() {
    // The slot's fallback originates at (0,0,0). Bind transforms are copied once.
    // The kit owns the source geometry/material across all arenas.
    prototype = make();
    prototype.visible = false;
    prototype.node.traverse(node => {
      if (node !== prototype!.node && !node.visible) return false;
      if (!(node instanceof Mesh3D)) return;
      node.updateWorldMatrix();
      const bind = node.matrixWorld.slice();
      const identity = bind.every((n, i) => n === (i % 5 === 0 ? 1 : 0));
      parts.push({mesh: node, bind, identity, pages: []});
      const bounds = node.worldBoundingSphere;
      radius = Math.max(radius, Math.hypot(bounds[0], bounds[1], bounds[2]) + bounds[3]);
    });
  }

  function begin(slots = w.slots) {
    rows.begin();
    visibleActors = 0;
    actorMode = alwaysActor || !!slots[slot] || parentSlots.some(parent => !!slots[parent]);
  }

  // A ground actor's origin need not be its geometry centre. Use the radius
  // around its authored pivot, with room for its actual rotation and stride.
  function visible(x: number, y: number, z: number, size = 1) {
    if (!actorMode && !prototype) readFactory();
    if (actorMode) return true; // replacement bounds may extend beyond the stand-in
    sphere[0] = x; sphere[1] = y; sphere[2] = z; sphere[3] = radius * size + .28;
    return frustumIntersectsSphere(g.camera.node.frustum, sphere);
  }

  function place(id: number, x: number, y: number, z: number, pitch: number, yaw: number, roll: number,
    hor = 1, vert = hor, tone?: number) {
    const row = rows.claim(id);
    if (actorMode) {
      let actor = actors.get(id);
      if (!actor) {
        actor = free.pop() ?? make();
        w.act(actor, 'idle');
        actors.set(id, actor);
      }
      actor.visible = true;
      actor.x = x; actor.y = y; actor.z = z;
      actor.rotationX = pitch * degrees; actor.rotationY = yaw * degrees; actor.rotationZ = roll * degrees;
      actor.scaleX = actor.scaleZ = hor; actor.scaleY = vert;
      // Wing fits an external model to the slot's own box. Rotate the box
      // centre with the actor; a beak or tail can extend beyond its pivot.
      localCentre[0] = actor.middleX; localCentre[1] = actor.middleY; localCentre[2] = actor.middleZ;
      actor.node.localToWorld(sphere, localCentre);
      sphere[3] = Math.hypot(actor.halfX * hor, actor.halfY * vert, actor.halfZ * hor) + .12;
      if (frustumIntersectsSphere(g.camera.node.frustum, sphere)) visibleActors++;
      return actor;
    }
    pos[0] = x; pos[1] = y; pos[2] = z;
    scale[0] = scale[2] = hor; scale[1] = vert;
    quatFromEuler(quaternion, pitch, yaw, roll);
    mat4Compose(modelMatrix, pos, quaternion, scale);
    const index = row % pageSize, pageNo = Math.floor(row / pageSize);
    for (const part of parts) {
      let page = part.pages[pageNo];
      if (!page) {
        page = new InstancedMesh3D(part.mesh.geometry, part.mesh.material, pageSize);
        page.name = 'Inkfeather instances · ' + slot;
        page.count = 0;
        page.frustumCulled = page.pickable = false;
        page.castShadow = part.mesh.castShadow;
        page.receiveShadow = part.mesh.receiveShadow;
        part.pages.push(g.scene.addChild(page));
      }
      if (!part.identity) mat4Multiply(partMatrix, modelMatrix, part.bind);
      // One revision per page/frame in finish(), instead of per individual.
      page.instanceMatrices.set(part.identity ? modelMatrix : partMatrix, index * 16);
      if (tone !== undefined) {
        // Tone travels with the individual when visibility compacts the page.
        const colors = page.instanceColors ??= new Float32Array(pageSize * 3).fill(1);
        colors.fill(tone, index * 3, index * 3 + 3);
      }
    }
    return undefined;
  }

  function finish(cast = false) {
    batches = 0;
    for (const part of parts) {
      for (let i = 0; i < part.pages.length; i++) {
        const page = part.pages[i];
        page.count = actorMode ? 0 : Math.max(0, Math.min(pageSize, rows.byId.size - i * pageSize));
        page.visible = page.count > 0;
        page.castShadow = cast && part.mesh.castShadow;
        if (page.visible) { page.instanceVersion++; batches++; }
      }
    }
    for (const [id, actor] of actors) {
      if (actorMode && rows.byId.has(id)) {
        let shadow = actorShadows.get(actor);
        if (!shadow) {
          const casters: Mesh3D[] = [];
          actor.node.traverse(n => { if (n instanceof Mesh3D && n.castShadow) casters.push(n); });
          shadow = {casters, enabled: true};
          actorShadows.set(actor, shadow);
        }
        if (shadow.enabled !== cast) {
          for (const caster of shadow.casters) caster.castShadow = cast;
          shadow.enabled = cast;
        }
        continue;
      }
      actor.visible = false;
      actors.delete(id);
      free.push(actor);
    }
  }
  w.scenes.scope.use({dispose() {
    for (const part of parts) for (const page of part.pages) page.removeFromParent();
    for (const actor of actors.values()) g.remove(actor);
    for (const actor of free) g.remove(actor);
    if (prototype) g.remove(prototype);
    rows.begin(); actors.clear(); free.length = parts.length = 0;
  }});

  return {
    begin, visible, place, finish,
    actor(id: number) { return actors.get(id); },
    act(id: number, move: Move) { const actor = actors.get(id); if (actor) w.act(actor, move); },
    get visibleCount() { return actorMode ? visibleActors : rows.byId.size; },
    get batches() { return batches; }
  };
}
