# Character motion on top of clips

English | [简体中文](../../Cns/docs/world3d-character-motion.md)

A mixer plays and blends clips. Five optional steps adjust its result: the travel in a clip moves the character, differences such as a breath or a blow are added, the head follows a target, a hand stays on a weapon, and hair and cloth swing. Each is made on its own. A character without them costs nothing.

The example `examples/open-world/motion.mjs` shows all of them on one person, with a switch for each. Open `/examples/open-world/lab.html?name=motion` as the [examples guide](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md) says.

## The order of a frame

`createPoseStack3D(source, steps)` runs a mixer or a state machine, then the steps in the order given. Before that it undoes what the steps did to the last frame, last step first. A joint without a track in the clip would otherwise drift.

```js
import {
  FootIK3D, createAdditiveLayer3D, createLimbIK3D, createLookAt3D, createPoseStack3D, createRootMotion3D,
  createSpringBones3D
} from '@egret/engine/world3d';

const travel = createRootMotion3D(mixer, { bone: 'hips' });
const layer = createAdditiveLayer3D(character);
const look = createLookAt3D(character, {
  joints: [{ joint: 'chest', share: 0.1 }, { joint: 'neck', share: 0.3 }, { joint: 'head', share: 0.4 }],
  eyes: ['eyeL', 'eyeR']
});
const hand = createLimbIK3D(leftHand, { target: grip, pole: elbowHint, rotationWeight: 1 });
const foot = new FootIK3D(leftFoot);
const springs = createSpringBones3D(character, { chains, colliders });

const pose = createPoseStack3D(mixer, [
  { update: () => { travel.update(); travel.applyTo(character); }, restore() {} },
  layer,
  look,
  hand,
  { update: () => foot.apply(groundPoint, { soleHeight: 0.08 }), restore: () => foot.restore() },
  springs
]);
// Once a frame, then render.
pose.update(seconds);
```

| Order | Step | Why it is there |
| --- | --- | --- |
| 1 | Root motion | Everything after it works where the character now stands |
| 2 | Additive layers | They change the body that the rest aims with |
| 3 | Look-at | A turn of the chest moves the arms |
| 4 | Limb IK | The hand must end on the weapon after all of that |
| 5 | Foot IK | The same, for the ground |
| 6 | Spring bones | They hang from the finished pose and are pushed by it |

Make look-at and spring bones while the rig is in its rest pose. They read the directions and lengths of the joints from it.

## Root motion

`createRootMotion3D(mixer, { bone, horizontal, vertical, turn })` takes the travel and the turn of a clip off its root bone. By default it takes `horizontal` and `turn` and leaves the rise and fall, so the bob of a walk stays in the pose. `deltaPosition` and `deltaTurn` hold what the last update took, in the character's own axes.

- `applyTo(node)` moves and turns a node by it. `worldDelta(out)` gives the step in world space, for a character that a physics capsule moves.
- Clips blend by their weights. A masked overlay counts only when its mask holds the bone. Loops go on over their seam, at any frame rate and with several loops in one frame. Clips may run backwards.
- `setClipParts(clip, parts)` takes other parts from one clip, such as the rise of a jump.
- Nodes between the character and the bone must stay still. When the bone is the hips, their sway while walking counts as part of the heading. The picture is right, but the character node itself sways a little. Use a separate root bone when gameplay reads that heading.

## Additive layers

`createAdditiveClip3D(clip, { reference, time })` makes the difference of a clip from a reference pose: its own first frame, or a frame of another clip such as an aim straight ahead. `layer.clipAction(difference, mask)` returns an ordinary action, with `play`, `fadeIn`, `weight` and `loop`. The mask names joints and covers what hangs below them. Weights add up and may pass 1.

Differences are kept in the axes of each joint. An aim offset therefore turns with the pose below it.

## Limb IK

`createLimbIK3D(end, options)` brings a hand or a foot to a node or a world position. Two joints must lie above `end`.

- `pole` is where the elbow or knee points. Without one it bends as in the animation. The elbow turns over within a few frames instead of flipping when a pole crosses the arm. For a limb that the clips keep straight, give `hinge`, the axis its middle joint bends about; otherwise it is guessed from the first pose of a reach.
- `weight` and `rotationWeight` go from 0 to 1. The second one turns the end as the target is turned. A position as target needs `rotation` for that.
- Out of reach the limb straightens smoothly. `gap` says how far the end stayed away, so a game can let go of a hold.
- A grip on a weapon is a node under the other hand. A target that hangs from the limb itself is refused.

## Look-at

`createLookAt3D(root, { joints, eyes })` turns the joints by their shares, and the eyes take the rest. `maxYaw`, `maxPitch` and `maxEye` limit the turn, and `smoothTime` slows it. A target further round than `behind` lets the look go, and it returns to the animation. It then takes the target up again only when that is 0.25 radians nearer. Set `target` to undefined to stop looking, and call `reset()` after a cut.

## Spring bones

A chain is a row of joints below `root`. `stiffness` pulls it back to the animated pose, `damping` calms it, `drag` makes it trail and follow the `wind`, and `maxAngle` limits each link. `tune(chain, values)` changes them later.

```js
const skull = { joint: 'head', radius: 0.1, start: [0, 0.1, 0] };
const thigh = { joint: 'thighL', radius: 0.09, end: [0, -0.42, 0] };
// Three strips stand for the whole skirt here.
const springs = createSpringBones3D(character, {
  colliders: [skull, thigh],
  chains: [
    { root: 'ponytail', colliders: [skull], stiffness: 15, radius: 0.015 },
    { root: 'skirt0', beside: 'skirt1', colliders: [thigh], stiffness: 25, radius: 0.025 },
    { root: 'skirt1', beside: 'skirt2', colliders: [thigh], stiffness: 25, radius: 0.025 },
    { root: 'skirt2', beside: 'skirt0', colliders: [thigh], stiffness: 25, radius: 0.025 }
  ],
  wind: [2, 0, 0]
});
```

- Colliders are spheres and capsules on joints. Chains are kept out at the ends of their links, not along them, so keep links shorter than the body part they lie on. A link that rests inside a collider at the root of a chain may stay as deep as that.
- `beside` names the next strip of one cloth. The strips then keep their order, and a leg cannot come out between them. Give a skirt at least ten strips.
- Between two colliders that close on each other there is no room, and the chain ends inside one of them. A capsule on the hips between the thighs keeps cloth out of that gap.
- Steps have a fixed length, 60 a second by default, and the result does not depend on the frame rate. A long frame runs at most `maxSteps` and carries the chains over the rest.
- A move further than `teleportDistance` in one update takes the chains along at rest. Call `reset()` after a cut, and `shiftOrigin(x, y, z)` when the game moves the origin of its world.
- For characters far away set `rate` to 30 or 20, or to 0, which holds each chain in the shape it has. Below 30, a leg that moves fast shows through the cloth for a moment. `weight` 0 costs nothing and shows the animation.

## Tap jump before landing

Set `jumpBufferTime: 0.1` on `createCharacterMotor3D` to remember a press for a tenth of a second. Pass the held state as the fourth argument to `motor.update` each step. A press can trigger one jump, even if released before landing. Holding the button through a landing does not repeat it. The window runs in simulation seconds. With the default zero the motor retains the original per-step request. The atelier example in `examples/open-world/atelier/locomotion-study.mjs` shows the landing and the visual foot adjustment separately.

## Cost and limits

Twelve characters took about 1 ms of JavaScript a frame in all on an Apple M4 Pro, in Node 26. Each had 160 bones, two blended clips, one difference, a look, one arm, two feet and 40 chains of six links against 16 colliders. Spring bones took most of that. At 30 frames a second, with two steps in each, it was about 1.3 ms.

The steps make no objects while they run. A character may have 1024 chains, 8192 links and 64 colliders. Joints need positive uniform scale. Colliders are spheres and capsules only, chains do not push the body, and chains that are not `beside` each other pass through one another.
