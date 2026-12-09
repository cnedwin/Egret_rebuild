# Motion

A motion brief lists the clips the game needs. There is no built-in set of clips: a platformer may need `run`, `jump_up`, `jump_fall` and `land`; a card game `flip` and `cheer`; a fighting game `guard`, `strike` and `evade`. Write each clip from the game's timing — the windows gameplay listens for, contacts, what the camera sees.

## The brief

```json
{
  "roles": { "body": "torso", "head": "head", "arm": "arm_front", "wrist": "front_hand" },
  "events": { "hit": {} },
  "clips": [
    { "name": "idle", "preset": "idle", "loop": true },
    {
      "name": "strike",
      "duration": 0.7,
      "keys": [
        { "at": 0.3, "pose": { "body": { "rotate": 4, "x": -0.02 }, "arm": { "rotate": 35 } }, "ease": "out" },
        { "at": 0.42, "pose": { "body": { "rotate": -6, "x": 0.03 }, "arm": { "rotate": -70 } }, "ease": "sharp", "events": ["hit"] },
        { "at": 0.75, "pose": { "arm": { "rotate": -20 } } }
      ]
    },
    { "name": "cheer", "duration": 1.2, "keys": [{ "at": 0.4, "pose": { "body": { "y": 0.04 } } }],
      "slots": { "face": [{ "at": 0.2, "attachment": "grin" }, { "at": 1, "attachment": "face" }] } }
  ]
}
```

| Field | Meaning |
| --- | --- |
| `roles` | Names you pose by, mapped to bones. Poses may also name bones directly. |
| `facing` | `1` when the character faces right in the art, `-1` when left; rotations and `x` mirror with it. Estimated from the arm when omitted. |
| `height` | World height that `x`/`y` fractions multiply; measured from the art when omitted. |
| `clips[].name` | The name the game plays. Unique, 1–64 characters. |
| `duration` | Seconds, 0.05–600. |
| `loop` | A loop ends where it starts; its seam is smoothed. |
| `settle` | `true` (default): a one-shot returns to rest. `false`: it holds its last pose (falls, deaths, poses that hand over to another clip). |
| `startsAtRest` | `false` when a clip deliberately begins away from rest (a run cycle starting mid-stride). |
| `intensity` | Scales every offset of the clip, above 0 and at most 4. |
| `units` | `height` (default): `x`/`y` are fractions of the height. `world`: world units. |
| `preset` | Starts from a preset's keys; the clip's own keys are added after them. |
| `keys[]` | `at` (0–1 of the duration) or `time` (seconds); `pose` of roles or bones; `ease`; `events`. |
| `pose` channels | `rotate` (degrees, counter-clockwise as Spine shows it), `x`, `y`, `scale`, `scaleX`, `scaleY` (offsets from 1). |
| `ease` | Shapes the way into the key: `smooth` (default), `linear`, `stepped`, `in`, `out`, `sharp`. |
| `slots` | Attachment switches: `{slot: [{at, attachment}]}`; `null` hides the slot. |
| `events` | Event names used by keys; undefined names are defined for you. |
| `headYaw` | A small head turn without new art (see below). |

Each channel is its own timeline: a key writes only the channels it names, so a key that moves `x` leaves `y` to its own keys. A channel starts at rest unless its first key says otherwise. Smooth keys keep their tangents continuous through passing keys and flat where motion turns back, so nothing overshoots.

## Writing poses

Block each clip in its extremes first — contact, compression, release, apex — at the timing gameplay needs, then add anticipation before and follow-through after. Hair, cloth and held items trail the body by a few frames and settle with a smaller rebound. Keep elbows and knees bending the way they can, and planted feet planted. Check the most recognisable frame of each clip side by side at the camera's distance: if two clips read alike, push their poses apart.

## Presets

`node scripts/bin/motionforge.mjs presets` lists them. Each is data — `{description, roles, duration, loop?, keys}` — written on the roles `body`, `head`, `arm` and `wrist`; a role the rig does not map is skipped. They are starting points to copy and change.

## Small head turns

`headYaw` projects the head's pixels onto a shallow surface to turn a few degrees without new art: `slots`, `center`, `radii`, `depth`, `nose` (`center`, `radii`, `depth`), `focalLength`, `neckFade` `[start, end]`, `grid`, `inspectionAngle`, and `angles` per clip as `[[time, degrees], …]` starting and ending at 0. Coordinates are those of the art. Turns that reveal a new side need new art as a variant.

## Writing Spine timelines directly

A `motion-plan.json` with `animations` (Spine 4.x JSON timelines) is used as written. Times are seconds, rotations degrees, y up; curves are `"stepped"` or four numbers per channel (`cx1, cy1, cx2, cy2`, absolute time and value). The build counts keys per track and flags dense, evenly spaced, curve-less tracks: baked motion is hard to change.
