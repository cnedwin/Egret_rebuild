# Engines and versions

## Choosing the Spine version

The default output is Spine JSON 4.3; `--spine 4.1` (or `"spine": "4.1"` in `job.json`) writes 4.1 for runtimes that need it. The version header names the Spine Core release the format was checked against (4.3.13 or 4.1.24), not an Editor version. MotionForge writes a subset both versions read alike: bones, slots, region and weighted mesh attachments, rotate, translate, scale and shear timelines, attachment and colour switches, deform keys, draw order and events. No constraints or physics.

## The official Spine runtime is the reference

MotionForge makes assets for the Spine pipeline; it is not a Spine runtime and does not replace Spine. Every build is loaded and played with the official Spine runtime of its version, and a candidate is released only after it passes. Its own evaluator only drives its offline preview and quick geometry checks, and must agree with the official runtime. Games that ship Spine animation use the official runtimes under the Spine licence, which asks every user of a product built on them to hold a Spine Editor licence: <https://esotericsoftware.com/spine-runtimes-license>. MotionForge is Apache-2.0, and the data it writes is yours.

## Egret Engine 7

- With a Spine licence, load the 4.3 output through `@egret/spine` (`createSpineContentLoader` / `createManifestSpineContentLoader`, then `createSpineInstance` and `createSpineDisplay`). Its loader admits 4.3 exports only.
- Egret Wing games play Spine 4.3 characters, MotionForge's included, with the official Spine Core 4.3.13; a game that carries it is released under the Spine licence. MotionForge's own player only previews a hero in Wing's workbench.

## Other engines

Any Spine 4.3 or 4.1 runtime reads the output. Check the engine's own Spine version first; a 4.2 runtime needs its own check. Verify a character in the target engine and on its devices before calling it accepted there.
