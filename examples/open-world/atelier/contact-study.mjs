// SPDX-License-Identifier: Apache-2.0
// Four short fittings on the standard atelier body. These are example marks
// and tolerances, not an outfit or interaction policy for a particular game.
import { atelierRig, createFigure } from '../kit/figure.mjs';
import { createActions } from './actions.mjs';
import { createContactCheck } from './contact.mjs';
import { palm } from './grip.mjs';

const clips = ['seal', 'staff', 'tube', 'return'];
const fps = 30;
const right = [-0.13, 0, 0],
  left = [0.13, 0, 0];

function props(W) {
  const part = (geometry, color) => new W.Mesh3D(geometry, W.createStandardMaterial3D({ color }));
  const cylinder = (radius, height, color) =>
    part(W.createCylinderGeometry3D({ radiusTop: radius, radiusBottom: radius, height }), color);
  const seal = new W.Object3D(),
    staff = new W.Object3D(),
    tube = new W.Object3D();
  seal.addChild(part(W.createBoxGeometry3D(), 0xb6975a)).setScale(0.06, 0.06, 0.016).setPosition(0.03, 0.03, 0.008);
  seal
    .addChild(cylinder(0.005, 0.002, 0xd2250e))
    .setPosition(0.043, 0.043, 0.017)
    .setRotation(Math.PI / 2, 0, 0);
  staff.addChild(cylinder(0.0128, 1.32, 0x79522d)).setPosition(0, -0.46, 0);
  tube.addChild(cylinder(0.0128, 0.42, 0xb78e59)).setRotation(0, 0, Math.PI / 2);
  return { seal, staff, tube };
}

// Select a cuff vertex in the bind pose once. Keep the same material point,
// including on the frame where a fitting experiment moves the edge inwards.
function cuffPoint(W, { bones, meshes, skeleton }) {
  const mesh = meshes.coat,
    p = mesh.geometry.getAttribute('position').data,
    j = mesh.geometry.getAttribute('joints').data,
    w = mesh.geometry.getAttribute('weights').data,
    uv = mesh.geometry.getAttribute('uv').data;
  const at = skeleton.bones.indexOf(bones.handR) * 16;
  const bind = [];
  if (!W.mat4Invert(bind, skeleton.inverseBindMatrices.subarray(at, at + 16))) throw new Error('Invalid wrist bind');
  const hand = bind.slice(12, 15);
  let vertex = -1,
    best = Infinity;
  for (let i = 0; i < j.length; i++) {
    if (skeleton.bones[j[i]] !== bones.foreArmR || w[i] < 0.9) continue;
    const v = Math.floor(i / 4);
    if (uv[v * 2 + 1] < 1.99) continue;
    const d = Math.hypot(p[v * 3] - hand[0], p[v * 3 + 1] - hand[1], p[v * 3 + 2] - hand[2]);
    if (d < best) {
      vertex = v;
      best = d;
    }
  }
  if (vertex < 0) throw new Error('Missing cuff');
  return { mesh, vertex, restWrist: hand };
}

// Add object to a scene if desired. Each pose() advances one authored step.
// Call check.sample(step) *after* any additional pose edits, then draw.
// Camera positions and targets are figure-local metres.
// The lab can supply a complete actor of the same dimensions and transfers ownership.
export function createContactStudy(W, { debug = false, actor, loop = false } = {}) {
  const figure = actor?.figure ?? createFigure(W, { cloth: {} }, atelierRig);
  const { object, bones } = figure;
  const cuff = cuffPoint(W, figure);
  const actions = actor?.actions ?? createActions(W, figure);
  const { seal, staff, tube } = props(W);
  actions.set('slash');
  const sword = actions.prop;
  actions.set('idle');
  const cameras = {
    seal: { eye: [0.146, 1.233, 0.48], target: [0.181, 1.177, 0.28] },
    staff: { eye: [-0.42, 1.28, 0.57], target: [-0.22, 1.12, 0.27] },
    tube: { eye: [0, 1.355, 0.59], target: [0, 1.12, 0.27] },
    return: { eye: [-0.85, 1.43, 1.31], target: [-0.26, 1.2, 0.28] }
  };
  const cover = { action: 'seal', a: 'thumb', b: 'dot', space: seal, end: 0.4, camera: 'seal' };
  const release = { ...cover, start: 0.7, end: 1 };
  const grip = (action, a, b) => ({
    action,
    camera: action,
    id: action + '-' + a,
    a,
    b,
    space: object,
    max: 0.001,
    contact: 0.001
  });
  const check = createContactCheck(W, {
    debugRoot: debug ? object : null,
    points: {
      thumb: { node: bones.finger02L },
      dot: { node: seal, offset: [0.043, 0.043, 0.018] },
      right: { node: bones.handR, offset: palm },
      left: { node: bones.handL, offset: [-palm[0], palm[1], palm[2]] },
      staff: { node: staff },
      tubeRight: { node: tube, offset: right },
      tubeLeft: { node: tube, offset: left },
      sword: { node: sword },
      wrist: { node: bones.handR, offset: [0, -0.005, 0] },
      cuff
    },
    rules: [
      // The red mark sits 18 mm above the base. Allow the finger pad to
      // compress by 2 mm. The 6 mm contact test includes depth as well as XY.
      { ...cover, id: 'cover', max: 0.006, contact: 0.006 },
      { ...cover, id: 'depth', metric: 'z', overlap: 0.002, max: 0.009 },
      { ...release, id: 'release', metric: 'xy', min: 0.02, contact: 0.006 },
      { ...release, id: 'right-of-dot', metric: 'x', min: 0.019 },
      { ...release, id: 'below-dot', metric: 'y', a: 'dot', b: 'thumb', min: 0.037 },
      { ...release, id: 'off-face', metric: 'z' },
      grip('staff', 'right', 'staff'),
      grip('tube', 'left', 'tubeLeft'),
      grip('tube', 'right', 'tubeRight'),
      grip('return', 'right', 'sword'),
      ...clips.map(action => ({
        action,
        camera: action,
        id: action + '-cuff',
        a: 'cuff',
        b: 'wrist',
        space: object,
        radius: 0.026,
        overlap: 0.003,
        max: 0.02
      }))
    ]
  });
  let tick = 0,
    mount;
  function begin(action) {
    actions.hold(null);
    if (action === 'seal') {
      actions.hold(seal, {
        position: [0.14, 1.15, 0.27],
        primary: { hand: 'L', position: [0.0681, 0.0549, -0.0034], rotation: [Math.PI / 3, 0, 0] }
      });
    } else if (action === 'staff') {
      actions.hold(staff, { position: [-0.21, 1.12, 0.27], primary: { rotation: [-1.4, 0.2, 0] } });
      actions.set('walk');
    } else if (action === 'tube') {
      mount = actions.hold(tube, {
        position: [0, 1.12, 0.27],
        primary: { position: right, rotation: [-1.1, 0.23, -0.29] },
        secondary: { position: left, rotation: [-1.02, -0.19, 0.25] }
      });
    } else {
      actions.set('slash');
      actions.update(0.5);
      actions.set('hold');
    }
  }
  function pose() {
    if (loop && tick === clips.length * fps) {
      tick = 0;
      actions.set('idle');
      check.reset();
    }
    const action = clips[Math.floor(tick / fps)];
    if (!action) return null;
    const frame = tick++ % fps,
      time = frame / fps;
    if (!frame) begin(action);
    if (action === 'tube') mount.setPosition(0, 1.12 + 0.01 * Math.sin(time * Math.PI * 2), 0.27);
    (actor ?? actions).update(1 / fps);
    if (action === 'seal') {
      // Authored release, independent of all measurements and tolerances.
      const open = Math.max(0, Math.min(1, (time - 0.4) / 0.3));
      bones.finger00L.setRotation(0.27 - open, -0.36, -0.42 + open);
    }
    return { action, frame, time };
  }
  return {
    object,
    check,
    pose,
    cuff,
    cameras,
    dispose() {
      check.dispose();
      (actor ?? actions).dispose();
      for (const node of [seal, staff, tube]) W.disposeSubtree3D(node);
      if (!actor) W.disposeSubtree3D(object);
    }
  };
}
