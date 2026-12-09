# Motion

A motion brief lists the clips the game needs. There is no built-in set of clips: a platformer may need `run`, `jump_up`, `jump_fall` and `land`; a card game `flip` and `cheer`; a fighting game `guard`, `strike` and `evade`. Write each clip from the game's timing — the windows gameplay listens for, contacts, what the camera sees.

## The brief

```json
{
  "roles": { "body": "torso", "head": "head", "arm": "arm_front", "wrist": "front_hand", "item": "sword" },
  "events": { "hit": {} },
  "clips": [
    { "name": "idle", "preset": "idle", "loop": true },
    {
      "name": "strike",
      "duration": 0.6,
      "keys": [
        { "at": 0.35, "pose": { "body": { "rotate": 4, "x": -0.02 }, "arm": { "rotate": 130 }, "item": { "rotate": 20 } }, "ease": "out" },
        { "at": 0.5, "pose": { "body": { "rotate": -6, "x": 0.03 }, "arm": { "rotate": 30 }, "item": { "rotate": -110 } }, "ease": "sharp", "events": ["hit"] },
        { "at": 0.78, "pose": { "arm": { "rotate": 15 }, "item": { "rotate": -60 } } }
      ]
    },
    { "name": "cheer", "duration": 1.2, "keys": [{ "at": 0.4, "pose": { "body": { "y": 0.04 } } }],
      "slots": { "face": [{ "at": 0.2, "attachment": "grin" }, { "at": 1, "attachment": "face" }] } }
  ]
}
```

The `strike` above is for a character facing right: the sword rises behind the shoulder and comes down in front, and the sword's own bone aims it.

| Field | Meaning |
| --- | --- |
| `roles` | Names you pose by, mapped to bones. Poses may also name bones directly. |
| `facing` | `1` when the character faces right in the art, `-1` when left; rotations and `x` mirror with it. Estimated from the arm when omitted. |
| `height` | World height that `x`/`y` fractions multiply; measured from the art when omitted. |
| `clips[].name` | The name the game plays. Unique, 1–64 characters. The rest clip is `idle` unless the job names another (`new --idle`). |
| `duration` | Seconds, 0.05–600. |
| `loop` | A loop ends where it starts; its seam is smoothed. |
| `settle` | `true` (default): a one-shot returns to rest. `false`: it holds its last pose (falls, deaths, poses that hand over to another clip). |
| `startsAtRest` | `false` when a clip deliberately begins away from rest (a run cycle starting mid-stride). |
| `intensity` | Scales every offset of the clip, above 0 and at most 4. |
| `units` | `height` (default): `x`/`y` are fractions of the height. `world`: world units. |
| `preset` | Starts from a preset's keys; the clip's own keys are added after them. |
| `keys[]` | `at` (0–1 of the duration) or `time` (seconds); `pose` of roles or bones; `ease`; `events`, a list of names. |
| `pose` channels | `rotate` (degrees, counter-clockwise as Spine shows it), `x`, `y`, `scale`, `scaleX`, `scaleY` (offsets from 1). |
| `ease` | Shapes the way into the key: `smooth` (default), `linear`, `stepped`, `in`, `out`, `sharp`. |
| `slots` | Attachment switches inside the clip's length: `{slot: [{at, attachment}]}`; `null` hides the slot. |
| `events` | Event names used by keys; undefined names are defined for you. |
| `headYaw` | A small head turn without new art (see below). |

Each channel is its own timeline: a key writes only the channels it names, so a key that moves `x` leaves `y` to its own keys. A channel starts at rest at 0 s and moves toward its first key from there; key it at rest at the moment it should start to move. Smooth keys keep their tangents continuous through passing keys and flat where motion turns back, so nothing overshoots.

## Directions and limits

- For a character facing right, a positive `rotate` turns counter-clockwise as Spine shows it: a hanging arm or leg swings forward and up, and the body leans back. A negative one swings back and leans forward. With `facing: -1` everything mirrors.
- A held item turns with the hand. Aim it with its own bone, mapped as a role such as `item`: turning a rigid piece bends no mesh. When an arm rises far, turn the item back so it keeps its angle.
- A weighted joint folds when bent too far. About 130° at a shoulder and 60° at a wrist usually hold; beyond that, the geometry check names the clip, time and part where a mesh turns over.
- Legs hang from the body, so moving or turning the body moves the feet. To keep feet planted, turn the legs against the body: a body `rotate` of 8 wants legs at about −8. Or move the root instead of the body.
- Travel across the screen belongs to the game or to the root bone: a walk or run cycle stays in place.
- A fall turns the whole figure about its feet with the root bone (`root` in a pose), so it lands on the ground.

## A game clip, worked through

A jump that waits in a crouch, then pushes off, flies and lands, with events for the game:

```json
{
  "name": "jump", "duration": 0.9,
  "keys": [
    { "at": 0.05, "pose": { "front_leg": { "rotate": 0 }, "back_leg": { "rotate": 0 } } },
    { "at": 0.2, "pose": { "body": { "y": -0.05 }, "front_leg": { "rotate": 18 }, "back_leg": { "rotate": -18 } }, "ease": "out", "events": ["takeoff"] },
    { "at": 0.5, "pose": { "body": { "y": 0.18 }, "front_leg": { "rotate": -20 }, "back_leg": { "rotate": 20 }, "arm": { "rotate": 45 } }, "ease": "out" },
    { "at": 0.8, "pose": { "body": { "y": -0.03 }, "front_leg": { "rotate": 10 }, "back_leg": { "rotate": -10 } }, "ease": "in", "events": ["land"] }
  ]
}
```

The first key holds the legs at rest until 0.05 s; without it they would start opening at 0 s. The body carries the legs up with it. The clip settles back to rest after the landing.

## Writing poses

Block each clip in its extremes first — contact, compression, release, apex — at the timing gameplay needs, then add anticipation before and follow-through after. Hair, cloth and held items trail the body by a few frames and settle with a smaller rebound. Keep elbows and knees bending the way they can, and planted feet planted. Check the most recognisable frame of each clip side by side at the camera's distance: if two clips read alike, push their poses apart.

## Presets

`motionforge presets` lists them with what each does. Each is data — `{description, roles, duration, loop?, keys}` — written on the roles `body`, `head`, `arm` and `wrist`; a role the rig does not map is skipped. They are starting points to copy and change.

## Small head turns

`headYaw` projects the head's pixels onto a shallow surface to turn a few degrees without new art: `slots`, `center`, `radii`, `depth`, `nose` (`center`, `radii`, `depth`), `focalLength`, `neckFade` `[start, end]`, `grid`, `inspectionAngle`, and `angles` per clip as `[[time, degrees], …]` starting and ending at 0, within the clip's length. Coordinates are those of the art. Turns that reveal a new side need new art as a variant.

## Writing Spine timelines directly

A `motion-plan.json` in the job with `animations` (Spine 4.x JSON timelines) is used as written, in place of the brief. Times are seconds, rotations degrees, y up; curves are `"stepped"` or four numbers per channel (`cx1, cy1, cx2, cy2`, absolute time and value). Every clip starts and ends at rest, except those named in `"holds": [...]`, which keep their last pose, and in `"startsAway": [...]`, which begin away from rest. The build counts keys per track and flags dense, evenly spaced, curve-less tracks: baked motion is hard to change.
