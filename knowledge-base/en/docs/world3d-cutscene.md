# Cutscenes, faces and lip sync

English | [简体中文](../../Cns/docs/world3d-cutscene.md)

A cutscene is one JSON document: shots of the camera, what actors do, their faces, objects, effects, sounds, subtitles and events over time. `parseCutscene3D` checks it and `createCutscenePlayer3D` plays it on a scene. A face is moved by `createFacePlayer3D`, and `tools/lip-sync.mjs` makes the mouth of a spoken line ahead of time. All of it runs without a browser, and a game that uses none of it is unchanged.

The scene `film` of the [open world examples](https://github.com/cnedwin/Egret_rebuild/blob/main/examples/open-world/README.md) is fifteen seconds of all of it, with a slider.

## Play one

```js
import { createCutscenePlayer3D, createParticleEffect3D, parseCutscene3D } from '@egret/engine/world3d';

const cutscene = parseCutscene3D(await (await fetch('letter.json')).text());
const player = createCutscenePlayer3D(cutscene, {
  camera,
  lens: renderer.postProcess, // for shots with a `focus`; postProcess.enabled must be true
  screenHeight: canvas.height,
  root: scene, // objects are found here by name
  actors: { hero: { root: hero, clips: gltf.animations } },
  faces: { hero: heroFace }, effects: { sparks: createParticleEffect3D(sparks) }, // heroFace: see Faces
  onSubtitle: line => (subtitle.textContent = line?.text ?? ''),
  onEvent: event => event.name === 'letter-given' && bag.add(event.data.item),
  onEnd: reason => controls.enable()
});
player.play();

// Each frame, after everything else that moves the scene:
player.update(deltaSeconds);
```

`pause()`, `play()`, `rate`, `seek(seconds)`, `skip()` and `stop()` do what they say. `state` is `ready`, `playing`, `paused` or `ended`. `seek` on a player that is not running begins it and stands still there, so a slider needs nothing else. With `holdAtEnd` the last picture stays until `stop` or `skip`.

## The document

```json
{
  "format": "egret-cutscene",
  "version": 1,
  "duration": 12,
  "poses": { "smile": { "mouthSmileLeft": 0.7, "mouthSmileRight": 0.7 } },
  "tracks": [
    { "type": "camera", "blendIn": 0.5, "blendOut": 0.8, "shots": [
      { "time": 0, "focalLength": 32, "lookAt": [0, 1.3, 0],
        "position": [{ "time": 0, "value": [2, 2, 8], "ease": "smooth" }, { "time": 4, "value": [1, 1.6, 5] }] },
      { "time": 4, "position": [-1, 1.7, 0.5], "lookAt": { "object": "heroHead", "offset": [0, 0.07, 0] },
        "focalLength": 58, "focus": { "object": "heroHead" }, "aperture": 1.8, "shake": { "seed": 3 } }
    ] },
    { "type": "animation", "actor": "hero", "clips": [
      { "clip": "stand", "time": 0, "duration": 12 },
      { "clip": "walk", "time": 0, "duration": 3.5, "fadeOut": 0.5 }
    ] },
    { "type": "face", "face": "hero", "layer": "expression", "cues": [
      { "pose": "smile", "time": 4, "duration": 3, "fadeIn": 0.4, "fadeOut": 0.4 }
    ] },
    { "type": "object", "object": "door", "keep": true,
      "rotation": [{ "time": 2, "value": [0, 0, 0] }, { "time": 3, "value": [0, 1.4, 0] }] },
    { "type": "effect", "cues": [{ "effect": "sparks", "time": 5, "duration": 2 }] },
    { "type": "sound", "cues": [{ "sound": "line-1", "time": 4.2, "duration": 1.6 }] },
    { "type": "subtitle", "cues": [{ "text": "You are here at last.", "id": "line-1", "time": 4.2, "duration": 2 }] },
    { "type": "event", "events": [{ "name": "letter-given", "time": 9, "catchUp": true, "data": { "item": "letter" } }] }
  ]
}
```

- Times are seconds, lengths are world units and angles are radians. Only the camera's `fov` is in degrees, as on `Camera3D`.
- A value that changes is a list of keys, `{ "time", "value", "ease" }`. An ease belongs to the key it starts from: `linear`, `step`, `smooth`, `in`, `out`, or `spline`, which passes through its keys without stopping.
- A shot lasts until the next one, which cuts in at once. It has a `position`, which `from` measures from an object; one of `lookAt`, `rotation` and `quaternion`; and `roll`, `fov` or `focalLength` in millimeters of a 24 mm high frame.
- `focus` is a distance or an object. The blur follows from the focal length, the `aperture` and the distance, and drives `dof`, `dofFocus`, `dofRange` and `dofRadius` of the renderer. That blur is one ramp with a largest radius of 24 pixels, so a very wide lens opening is only approached.
- `shake` is handheld movement from a `seed`, a whole number. It is the same every time.
- Later clips, and later tracks of one actor, play over earlier ones while they fade in and out. `mask` names nodes, and the track then moves only those and what is below them.
- An object track moves an object in the space of its parent. `keep` leaves it as the cutscene ends with it, such as an opened door.

A mistake is refused with the track, the key and the reason: `cutscene tracks[0] (camera "main").shots[1].time: is 3, earlier than shot 0 at 4`. Unknown fields, unknown shapes, overlapping lines and anything past the end are mistakes too. A name the stage does not have is refused when the player is made. What is only missing a listener is listed in `player.inactive`: `focus`, `sound`, `subtitle` or `event`.

## The same picture at the same time

Every picture is computed from the time and from what the camera, actors and objects were when the cutscene took them, never from the picture before. A jump therefore shows exactly what playing up to that moment shows. This includes the shake, the blinking and particles from `createParticleEffect3D`, which simulates in fixed steps of 1/60 second. Your own effects must follow the same rule: `show(seconds)` is given the time since the cue began, which may be earlier than the last one.

If the track continues past the end of a clip, a looping clip samples its first pose at each exact loop boundary. Set `loop: false` to hold the last pose instead. A clip that plays to the end of the cutscene, and ends a cycle there, ends in its last pose either way.

## Which events happen

| What is done | Ordinary events | Events with `catchUp` |
| --- | --- | --- |
| Playing through | Each once, at the first update that reaches its time | The same |
| `seek` forward | Those jumped over do not happen | Those before the new time that have not happened yet, in order, with `caughtUp: true` |
| `seek` back | Nothing happens; playing on delivers them again | Never a second time in one run |
| `skip` | The rest do not happen | Every one still to come, then the cutscene ends |
| `stop` | Nothing | Nothing |

An event at exactly the time jumped to happens when playback goes on. Beginning again with `play` or `seek` after the end is a new run, which delivers the events with `catchUp` once more: before giving an item, see whether the player has it. Give `catchUp` to whatever the game cannot do without: an item received, a door unlocked. Leave it off for footsteps and flashes.

Subtitles and sounds are not events. After any jump `onSubtitle` hears the line of the new time, or `undefined`, and the sound port is told to `stop` what is over and to `start` what should be heard, from where it should be.

## What is borrowed and given back

While it runs, a cutscene has the camera with its lens, its actors' bones, its faces and its objects. At the end, on `skip` and on `stop`, each goes back to what it was at the start, and `onEnd` is called after that. Only objects with `keep` stay, and not on `stop`. Two running cutscenes cannot have the same thing: the second is refused with the name of the first. A camera with `blendOut` moves back to the game's view before the end.

An `AnimationMixer3D` of yours that writes to the same bones should pause while the cutscene has them, or run before `player.update`.

## Faces

```js
const face = createFacePlayer3D(hero, {
  map: { jawOpen: 'Mouth_Open' }, // only for names that are not found by themselves
  idle: { seed: 7, blinkEvery: 4, gaze: 0.12 }
});
face.layer('expression').set({ mouthSmileLeft: 0.6, mouthSmileRight: 0.6 });
face.update(deltaSeconds);
```

`FACE_SHAPES_3D` is the list of 52 names most face rigs share, `eyeBlinkLeft` to `tongueOut`. Left is the character's left. A model's targets are found by name, ignoring case, prefixes and the `_L` way of writing a side. A model with one target for both sides takes half of it from each. `face.unmatched` lists the shapes the model does not have.

Layers add up without passing 1: two that half close an eye close it by three quarters. Shapes that contradict each other give way: a closed eye is not also wide, rounded lips are not also stretched. The `idle` layer blinks and moves the eyes a little; `idle: false` leaves it out. When a cutscene takes a face, its layers start empty and `idle` counts in full: for someone asleep or fallen, add an `idle` track with a weight of 0, or the eyes blink.

The renderers blend the **eight** strongest morph targets of a mesh, whatever the model has. The face fades the weaker ones out before they are cut, so nothing pops, and `face.leftOut` says how many are missing. Speaking and smiling together passes eight easily. Set `mesh.maxMorphInfluences`, up to 32, on the head of someone seen from near: see [more morph targets at once](world3d-morph-influences.md). For everyone else, give brows, eyes and teeth meshes of their own, and use one target for both sides where they always move together.

## Mouths from speech

```text
node tools/lip-sync.mjs line.wav --face hero --at 4.2 --out mouth.json
node tools/lip-sync.mjs line.json --face hero --at 4.2 --out mouth.json
node tools/lip-sync.mjs labels.txt --text --face hero --at 4.2 --out mouth.json
```

The answer is a face track to put among the tracks of a cutscene. Every line may have its own; tracks of one layer add up.

From a WAV of 16 kHz or more it finds loudness, pitch and the two lowest resonances of the mouth, and tells open, rounded, spread and shut lips and silence apart. There is no trained model behind it. From a table of times it knows more, such as lips that close on m, b and p: JSON entries `{ "start", "end", "sound" }` in ARPAbet or IPA, or with `text` for words or pinyin, or lines of `start end label`. For Han text the tool uses the first Mandarin reading of each character. Supply `pinyin` for the entire `text` entry to choose another reading. See the [timed Mandarin example](world3d-assembly.md).

Measured on **speech made in code**, as five voices at 16 and 48 kHz, 91 to 97 percent of the 10 ms frames get the right kind of mouth while room noise is at least 23 dB below the voice. With noise at 14 to 22 dB below it is 73 to 92 percent. The weakest is the vowel of "bed" of women's voices, which is often heard as open. **It has not been tried on recordings of people.** In sentences read by a computer voice it told most vowels apart, but an m between two vowels rarely shut the lips; use a table where they must meet. Music, several speakers at once and telephone sound are not supported.

## Cost and limits

The film of the example, with two people of 129 bones, two faces and all kinds of tracks, costs 0.015 ms of CPU a frame in Node on an Apple M4 Pro, and 0.03 ms in the browser. A face with all 52 targets costs under 0.001 ms. A jump costs as much as a frame, except into the middle of a long particle cue, which is simulated from its start.

- A document may last 10 hours and have 256 tracks, 16,384 cues in a track and 262,144 keys in a curve.
- A cutscene has one camera, and shots are cut, not dissolved into each other.
- There is no editor. The document is written by hand or by a script.
- Sounds, subtitles and their layout are the application's own.
