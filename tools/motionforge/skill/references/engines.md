# Engines and versions

## Choosing the Spine version

The default output is Spine JSON 4.3; `--spine 4.1` (or `"spine": "4.1"` in `job.json`) writes 4.1 for runtimes that need it. The version header names the Spine Core release the format was checked against (4.3.13 or 4.1.24), not an Editor version. MotionForge writes a subset both versions read alike: bones, slots, region and weighted mesh attachments, rotate, translate, scale and shear timelines, attachment and colour switches, deform keys, draw order and events. No constraints or physics.

## Licences

MotionForge is Apache-2.0 and so are its preview and its checks, which use its own evaluator. Playing the output with an official Spine runtime is governed by the Spine Runtimes licence, which asks every user of a product built on those runtimes to hold a Spine Editor licence. Read it before shipping a game on an official runtime: <https://esotericsoftware.com/spine-runtimes-license>. The data MotionForge writes is yours.

## Egret Engine 7

- With a Spine licence, load the 4.3 output through `@egret/spine` (`createSpineContentLoader` / `createManifestSpineContentLoader`, then `createSpineInstance` and `createSpineDisplay`). Its loader admits 4.3 exports only.
- Egret Wing plays MotionForge characters in its games with MotionForge's own player, which draws through Egret's `Mesh2D` and needs no Spine runtime.

## Other engines

Any Spine 4.3 or 4.1 runtime reads the output. Check the engine's own Spine version first; a 4.2 runtime needs its own check. Verify a character in the target engine and on its devices before calling it accepted there.
