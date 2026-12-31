# Changing clothes and equipment in World3D

English | [简体中文](../../Cns/docs/world3d-assembly.md)

Use `createCharacterAssembly3D(root, skeleton)` to change parts while a character keeps playing its [animation](world3d-character-motion.md). Keep every bone under `root`. The assembly borrows the character and its skeleton. Open `/examples/open-world/lab.html?name=wardrobe`. Toggle the brocade coat, crown and bracers as the guard walks. Check that the stride continues and compare the loaded and released counts.

## Build every mesh in code

This sample generates the body and skeleton in `kit/figure.mjs`, the face in `film/head.mjs`, and motion and the spear in `motion/walker.mjs`. The cut, weave, crown, bracers, lanterns and gallery come from `wardrobe.mjs`. No model or picture files are required. The glTF checks below apply only when importing other assets.

For a whole game, save the generator version, seed, recipe and edits. Share meshes and materials by proportions, outfit and detail level. Instance repeated scenery. Show the coarse version first and prepare costly geometry and textures in stages. Ship only the entries and code the game uses. Leave generated assets, debug samples and the offline pronunciation table out of the package.

Check the final resource list and compressed bytes. Measure the first frame, peak swap cost, resident GPU memory and disposal separately. Large inline arrays can hide in code, and a smaller download can still have the same runtime vertex and texture costs.

## Assemble a complete character

The character atelier sample in `examples/open-world/atelier/README.md` builds faces, hair, ears, body proportions and clothing from four adult portraits. Generate a cast by seed and index, save edits as recipes and try actions, props and speech. The modules ship in the sample source and use public engine APIs.

The single loader shows a proxy during the first close-up request. With the roster, request `far` first if you need a stand-in. The proxy has no detailed expressions. A worker can prepare head geometry, morphs and textures for the scene thread to upload. Swapping a coat preserves the rig. Changing detail replaces the actor, so the game should reapply actions and equipment.

In the sample, `choose` keeps head and body in one study. Lock individual features, undo edits and compare the result. Save with `writeIdentity(recipe, { pinRevision: true })` for version 2. Read old saves with `readIdentity`. Use `actions.hold` for two grips, `actions.setGround` for small local offsets and `options.speechWeight` for articulation.

For a crowd, call `createActorRoster` and update it once per frame. Pass `prepareBody` and `prepareOutfit` to a matching worker to move body, robe and atlas generation off the scene thread. Fit and prewarm in `stage` before a synchronous `commit`. Opt into `splitAssembly` for incremental binding and allow extra frames before publication. The frame quota counts operations. Measure binding, first draw and total wait independently.

## Put on a coat and draw a sword

The game provides the rig, a shirt part and a detached sword node. Its `acquire(slot)` loads a coat and returns a detached mesh, the names of its joints in asset order and a method to release its resources. Here the game retains ownership of the sword.

```js
import { createCharacterAssembly3D } from '@egret/engine/world3d';

const wardrobe = createCharacterAssembly3D(root, skeleton);
await wardrobe.equip('shirt', shirt);

const changed = await wardrobe.apply({
  coat: async ({ slot, cancelled }) => {
    const item = await acquire(slot);
    if (cancelled()) {
      item.release();
      return null;
    }
    return {
      node: item.mesh,
      skin: true,
      jointNames: item.jointNames,
      hide: ['shirt'],
      release: () => item.release()
    };
  },
  sword: { node: sword, joint: 'hand.R' }
});

function takeOffCoat() {
  return wardrobe.equip('coat', null);
}
```

The shirt stays visible while the coat loads. The coat and sword appear together. Call `takeOffCoat()` later to reveal the shirt. `get(slot)` returns the installed node even when hidden, or `undefined` for an empty slot.

- Give each part a fresh `node` without a parent. A rigid item can name a unique bone with `joint`. Position the grip in that bone's local space. Without a joint the item attaches to the root.
- For `skin: true`, pass a single `Mesh3D` with joint indices and weights. Pass the optional `jointNames` in asset order to check that the bones match. Each vertex needs four valid indices, even for zero weights, and nonnegative weights summing to one. The assembly reuses the skeleton and the mesh's `bindMatrix` unless the part supplies a finite, invertible 4 × 4 matrix. It does not retarget clothing. Choose either `skin` or `joint`.
- `hide` lists whole slots. Split the body into separate parts to cover just the torso. A hidden part no longer hides other parts. Cycles are rejected. Allow up to 128 active slots, 128 entries per change and 128 names per hide list. Names have at most 256 UTF-16 code units.

## Load in stages

1. Install the base outfit first. Group pieces that must match in one `apply`. Use separate `equip` calls for independent items. Pass `null` to take an item off.
2. Check `cancelled()` before expensive work and after each wait. A newer request for any slot in a pending set supersedes the whole set. Unrelated requests can finish independently. Loading or validation errors reject the promise and keep the previous outfit. A successful change resolves to `true`. A superseded request or one still pending at disposal resolves to `false`.
3. Release anything the loader acquires but never hands over. For a returned part, provide `release()` to return its lease when removed or discarded, including late arrivals. Keep `release()` synchronous and avoid throwing. By the time the old part is released, the replacement is already installed. Keep shared textures alive for other owners. Call `wardrobe.dispose()` synchronously when retiring the character. It invalidates pending requests. It detaches parts and restores their original bindings. The game remains responsible for the rig.

Each part with a release hook is a single lease. When reusing a pooled node, supply a fresh descriptor. A thrown release error is available as `lastReleaseError`. It does not undo a committed swap or prevent the remaining releases.

## Import faces and check weights

Two meshes can share the same glTF morph data and give it different meanings in `extras.targetNames`. Each keeps its own names. Matching geometry with the same effective names still shares a cache entry. After replacing the head, bind the face player to the new targets and update the [head materials](world3d-characters.md).

To reject incompatible assets, pass `{ strictFourInfluences: true }` to `loadGltf3D` or the browser's `loadGltfFromUrl3D`. Both reject extra joint or weight sets and an unpaired `JOINTS_0` or `WEIGHTS_0`. The default still reads only the first set. Reduce weights to four per vertex and normalize them before export.

## Time Mandarin mouth movements

Save the timed words below as `line.json`. The times are seconds within the line. Insert the resulting face track into a [cutscene](world3d-cutscene.md) with a face named `hero`.

```json
[
  { "start": 0, "end": 0.5, "text": "妈妈" },
  { "start": 0.5, "end": 1.1, "text": "银行", "pinyin": "yin2 hang2" }
]
```

```sh
node tools/lip-sync.mjs line.json --face hero --at 4.2 --out mouth.json
```

For Han characters the offline tool uses the first `kMandarin` reading per character, without tone. For a word with several readings, supply space-separated `pinyin` for the entire entry. Here 行 is pronounced háng. Unknown characters use a neutral mouth movement. The tool estimates mouth shapes from the supplied timing. It does not align text to audio.

Readings come from [Unicode 17.0.0 Unihan](https://www.unicode.org/Public/17.0.0/ucd/Unihan.zip), © 2025 Unicode®, Inc. See `tools/lip-sync/mandarin.txt` for the Unicode-3.0 license.
