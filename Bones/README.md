# Egret Bones 7 · 龙骨 7

English · [简体中文](README.zh-CN.md)

Play skeletal animations exported by Egret Wing in any ESM project. The player works without the editor, a DOM or an engine. The optional adapter renders through Egret Engine 7 using its existing texture leases and Mesh2D.

```sh
npm install @egret/bones@7.1.2
node --input-type=module -e "import { sampleKite } from '@egret/bones/examples/kite'; console.log(sampleKite())"
```

For the GitHub mirror, add `@cnedwin:registry=https://npm.pkg.github.com` to your project’s `.npmrc` and sign in to GitHub Packages with read access. Leave `@egret` on public npm. Install `@cnedwin/egret-bones@7.1.2` and use that name in imports, including subpaths. Both registries ship the same player.

The kite reaches height 12 and raises the `crest` event after half a second. This example generates a pose without fetching an image.

```js
import { createBonesRig, createBonesPlayer } from '@egret/bones';
import { skeleton, atlasText } from '@egret/bones/examples/kite';

const rig = createBonesRig(skeleton, atlasText);
const actor = createBonesPlayer(rig);
try {
  actor.play('rise');
  const events = actor.update(0.5);
  console.log(actor.pose().bones[1].worldY, events[0].name);
} finally {
  actor.dispose();
}
```

See [Author a first clip](guide/animate.md) to change timing, keyframes and events.

## Add the character to a game

For a new game, run `npm install @egret/engine@7.4.0 @egret/bones@7.1.2`. If you already use Egret Engine 7.2.6 or a later 7.x release, install only Bones. Supply your running engine, a parent on its stage, the parsed `egret.bones/1` JSON, the atlas text and a map of page names to approved image URLs. Use the [playback guide](guide/playback.md) for a complete mount example, timing and cleanup. Agents can start at [llms.txt](llms.txt).

## Installation in 7.1.2

The standalone player still works without Wing or the engine. The Mesh2D examples now pair Bones with Engine 7.4.0. When using the GitHub mirror, route only the `@cnedwin` scope to GitHub Packages so npm can fetch the engine from the public registry. Playback code and type declarations are unchanged from 7.1.1.

## New in 7.1.1

The `@egret/bones/egret` declarations now include `idleBounds()`. After `const mount = prepareBones(skeleton, atlasText)`, use `mount.idleBounds()` to size a character without counting effects that appear only during attacks. It returns a frozen rectangle in skeleton coordinates or `null` when no usable idle pose exists. See [Fit a character to its idle pose](guide/playback.md#fit-a-character-to-its-idle-pose). You can still call `mount(host)` directly.

## New in 7.1

When several characters share a rig, `createBonesPoseCache` can reuse geometry for matching poses. Each player keeps its own time and events. Custom renderers can request single-bone region bindings with `rig.renderPose(options, { regionBindings: true })`. Check each draw for a binding and fall back to CPU positions when needed. See the [renderer examples](guide/playback.md). Existing exports and ordinary playback need no changes.

## Distribution

The runtime version is independent of the engine and Wing. This package contains the same playback sources as Wing at its recorded commit. Existing Wing exports need no changes. For DragonBones 5.x, convert skeleton JSON, atlas JSON and a single PNG in Wing first. The importer covers one armature with local transforms, a default skin and image attachments. Keep originals. Binary data, editor projects, nested rigs, constraints and mesh deformation fall outside the importer. Raw DragonBones and Spine documents are outside this entry point. Bring your own authorized artwork.

### Maintainers

Run `node Bones/pack.mjs <new-directory>` to inspect a build from a clean checkout. To release, push a `bones-vX.Y.Z` tag matching `Bones/manifest.json` on a commit merged into `main`. Once the tested archive and `bones-release.json` are verified on GitHub, the release job starts `npm-publish.yml` on `main` and waits for its result.

The trusted publisher publishes `@egret/bones` under `latest`. A separate job installs it without a version in an empty project, checks the version and source commit and runs the kite example. Then the workflow updates a missing or older `next` and reads back both tags. It preserves a newer preview. For recovery, follow the [release guide](https://github.com/cnedwin/Egret_rebuild/blob/main/knowledge-base/en/docs/release-archives.md).

Apache-2.0. See LICENSE and NOTICE.
